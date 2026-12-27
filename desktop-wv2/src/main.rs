#![windows_subsystem = "windows"]

mod assets;
mod assistant;
mod crypto_key;
mod drafts;
mod hello;
mod pages;
mod sync_server;
mod vault;

use http::header::{CACHE_CONTROL, CONTENT_TYPE};
use http::{Response, StatusCode};
use serde::Deserialize;
use serde_json::{json, Value};
use std::borrow::Cow;
use std::env;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use sync_server::SyncManager;
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::platform::windows::WindowExtWindows;
use tao::window::WindowBuilder;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Settings, ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
};
use windows::core::{Interface, PCWSTR};
use windows::Win32::Foundation::{
    ERROR_ALREADY_EXISTS, GetLastError, HWND, LPARAM, LRESULT, WPARAM,
};
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_ROUND,
};
use windows::Win32::System::RemoteDesktop::{
    WTSRegisterSessionNotification, WTSUnRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION,
};
use windows::Win32::System::Threading::CreateMutexW;
use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowW, SetForegroundWindow, ShowWindow, PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND,
    PBT_APMSUSPEND, SW_RESTORE, WM_POWERBROADCAST, WM_WTSSESSION_CHANGE, WTS_SESSION_LOCK,
    WTS_SESSION_UNLOCK,
};
use wry::{WebContext, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows};

const ENTRY_URL: &str = "yinmo://localhost/index.html";
const HTTPS_ENTRY_URL: &str = "https://yinmo.localhost/index.html";
const SUBCLASS_ID: usize = 0x594D_0001;

#[derive(Debug)]
enum UserEvent {
    IpcMessage(String),
    ResolveInvoke {
        id: u64,
        ok: bool,
        payload: Value,
    },
    DispatchIncoming {
        nonce: String,
        box_data: String,
    },
    SystemLock,
    SystemResume,
    CloseTimeout,
}

#[derive(Deserialize)]
#[serde(tag = "kind")]
enum IpcInbound {
    #[serde(rename = "invoke")]
    Invoke {
        id: u64,
        method: String,
        #[serde(default)]
        args: Vec<Value>,
    },
    #[serde(rename = "win")]
    Win { cmd: String },
    #[serde(rename = "ready_close")]
    ReadyClose { ok: bool },
    #[serde(rename = "sync_return")]
    SyncReturn {
        nonce: String,
        result: Option<String>,
    },
    #[serde(rename = "ready")]
    Ready,
}

struct SubclassContext {
    proxy: EventLoopProxy<UserEvent>,
    lock_epoch: Arc<AtomicU64>,
    sync: Arc<SyncManager>,
}

unsafe extern "system" fn window_subclass_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _uid: usize,
    ref_data: usize,
) -> LRESULT {
    if ref_data != 0 {
        let ctx = &*(ref_data as *const SubclassContext);
        match msg {
            WM_WTSSESSION_CHANGE => match wparam.0 as u32 {
                WTS_SESSION_LOCK => {
                    ctx.lock_epoch.fetch_add(1, Ordering::SeqCst);
                    let sync = ctx.sync.clone();
                    thread::spawn(move || sync.stop());
                    let _ = ctx.proxy.send_event(UserEvent::SystemLock);
                }
                WTS_SESSION_UNLOCK => {
                    let _ = ctx.proxy.send_event(UserEvent::SystemResume);
                }
                _ => {}
            },
            WM_POWERBROADCAST => match wparam.0 as u32 {
                PBT_APMSUSPEND => {
                    ctx.lock_epoch.fetch_add(1, Ordering::SeqCst);
                    let sync = ctx.sync.clone();
                    thread::spawn(move || sync.stop());
                    let _ = ctx.proxy.send_event(UserEvent::SystemLock);
                }
                PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMESUSPEND => {
                    let _ = ctx.proxy.send_event(UserEvent::SystemResume);
                }
                _ => {}
            },
            _ => {}
        }
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn fnv1a_hex(s: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn acquire_single_instance(data_dir: &PathBuf) -> Option<windows::Win32::Foundation::HANDLE> {
    let key = fnv1a_hex(&data_dir.to_string_lossy().to_lowercase());
    let name = to_wide(&format!("Local\\YinmoWriterInstance_{key}"));
    unsafe {
        let handle = CreateMutexW(None, true, PCWSTR(name.as_ptr())).ok()?;
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let title = to_wide("想要写作");
            if let Ok(existing) = FindWindowW(None, PCWSTR(title.as_ptr())) {
                if !existing.0.is_null() {
                    let _ = ShowWindow(existing, SW_RESTORE);
                    let _ = SetForegroundWindow(existing);
                }
            }
            return None;
        }
        Some(handle)
    }
}

fn apply_dwm_chrome(hwnd_raw: isize) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let dark: i32 = 1;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            &dark as *const _ as *const _,
            std::mem::size_of::<i32>() as u32,
        );
        let corner = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &corner as *const _ as *const _,
            std::mem::size_of_val(&corner) as u32,
        );
    }
}

fn build_browser_args() -> String {
    let mut args = vec![
        "--disable-features=msEdgeAccountConsistency,msEdgeSmartScreen,Translate,OptimizationHints,MediaRouter,CalculateNativeWinOcclusion,SpareRendererForSitePerProcess,BackForwardCache,Prerender2,PreloadMediaEngagementData,msEdgeCollections,msEdgeSidebar,msEdgeWorkspaces,msEdgeShopping".to_string(),
        "--disable-background-networking".to_string(),
        "--disable-component-update".to_string(),
        "--disable-sync".to_string(),
        "--disable-extensions".to_string(),
        "--no-first-run".to_string(),
        "--renderer-process-limit=1".to_string(),
        "--disable-site-isolation-trials".to_string(),
        "--disable-gpu-shader-disk-cache".to_string(),
        "--disk-cache-size=1048576".to_string(),
        "--js-flags=--max-old-space-size=128".to_string(),
        "--autoplay-policy=no-user-gesture-required".to_string(),
    ];
    if let Ok(port) = env::var("YINMO_CDP_PORT") {
        let p = port.trim();
        if !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()) {
            args.push(format!("--remote-debugging-port={p}"));
        }
    }
    args.join(" ")
}

fn set_memory_usage_low(webview: &wry::WebView, low: bool) {
    unsafe {
        if let Ok(core) = webview.controller().CoreWebView2() {
            if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                let level = if low {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                } else {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                };
                let _ = core19.SetMemoryUsageTargetLevel(level);
            }
        }
    }
}

fn configure_webview2_settings(webview: &wry::WebView, devtools: bool) {
    unsafe {
        if let Ok(core) = webview.controller().CoreWebView2() {
            if let Ok(settings) = core.Settings() {
                let s: ICoreWebView2Settings = settings;
                let _ = s.SetAreDevToolsEnabled(devtools);
                let _ = s.SetIsStatusBarEnabled(false);
                let _ = s.SetIsZoomControlEnabled(false);
                let _ = s.SetAreDefaultContextMenusEnabled(true);
                let _ = s.SetIsBuiltInErrorPageEnabled(false);
            }
        }
    }
}

fn main() {
    let data_dir = vault::data_folder();
    let _single_instance_guard = match acquire_single_instance(&data_dir) {
        Some(h) => h,
        None => return,
    };

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let window = WindowBuilder::new()
        .with_title("想要写作")
        .with_inner_size(LogicalSize::new(1340.0, 870.0))
        .with_min_inner_size(LogicalSize::new(820.0, 570.0))
        .with_decorations(false)
        .with_visible(false)
        .build(&event_loop)
        .expect("failed to build window");

    let hwnd_raw = window.hwnd();
    apply_dwm_chrome(hwnd_raw);

    let lock_epoch = Arc::new(AtomicU64::new(0));
    let sync_proxy = proxy.clone();
    let sync_mgr = Arc::new(SyncManager::new(Arc::new(move |nonce, box_data| {
        let _ = sync_proxy.send_event(UserEvent::DispatchIncoming { nonce, box_data });
    })));

    // Install WTS lock/unlock + power suspend/resume Win32 subclass hook
    let subclass_ctx = Box::into_raw(Box::new(SubclassContext {
        proxy: proxy.clone(),
        lock_epoch: lock_epoch.clone(),
        sync: sync_mgr.clone(),
    }));
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut _);
        let _ = SetWindowSubclass(hwnd, Some(window_subclass_proc), SUBCLASS_ID, subclass_ctx as usize);
        let _ = WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION);
    }

    let wv2_dir = data_dir.join("webview2");
    let _ = std::fs::create_dir_all(&wv2_dir);
    let mut web_context = WebContext::new(Some(wv2_dir));

    let devtools = env::var("YINMO_DEVTOOLS").as_deref() == Ok("1");
    let browser_args = build_browser_args();
    let ipc_proxy = proxy.clone();

    let webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_https_scheme(true)
        .with_background_color((28, 29, 31, 255))
        .with_devtools(devtools)
        .with_browser_accelerator_keys(false)
        .with_additional_browser_args(&browser_args)
        .with_initialization_script(include_str!("bridge.js"))
        .with_custom_protocol("yinmo".to_string(), |_webview_id, request| {
            let path = request.uri().path().trim_start_matches('/');
            let valid_scheme = matches!(
                request.uri().scheme_str(),
                Some("yinmo") | Some("https") | Some("http")
            );
            if !valid_scheme {
                return Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(Cow::Borrowed(&[][..]))
                    .unwrap();
            }
            if let Some((bytes, mime)) = assets::get_asset(path) {
                Response::builder()
                    .status(StatusCode::OK)
                    .header(CONTENT_TYPE, mime)
                    .header(CACHE_CONTROL, "no-store")
                    .body(Cow::Borrowed(bytes))
                    .unwrap()
            } else {
                Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(Cow::Borrowed(&[][..]))
                    .unwrap()
            }
        })
        .with_navigation_handler(|url| url == HTTPS_ENTRY_URL || url == ENTRY_URL)
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_ipc_handler(move |req| {
            let _ = ipc_proxy.send_event(UserEvent::IpcMessage(req.into_body()));
        })
        .with_url(ENTRY_URL)
        .build(&window)
        .expect("failed to build WebView2");

    configure_webview2_settings(&webview, devtools);

    let shown = Arc::new(AtomicBool::new(false));
    let mut allow_close = false;
    let mut closing = false;

    // Fallback safety timer in case DOM ready signal is delayed
    {
        let fallback_proxy = proxy.clone();
        let shown_flag = shown.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(800));
            if !shown_flag.load(Ordering::SeqCst) {
                let _ = fallback_proxy.send_event(UserEvent::IpcMessage(
                    r#"{"kind":"ready"}"#.to_string(),
                ));
            }
        });
    }

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if allow_close {
                    sync_mgr.stop();
                    *control_flow = ControlFlow::Exit;
                    return;
                }
                if !closing {
                    closing = true;
                    let _ = webview.evaluate_script("window.__iwriteEvent('closing')");
                    let timeout_proxy = proxy.clone();
                    thread::spawn(move || {
                        thread::sleep(Duration::from_secs(5));
                        let _ = timeout_proxy.send_event(UserEvent::CloseTimeout);
                    });
                }
            }

            Event::WindowEvent {
                event: WindowEvent::Focused(focused),
                ..
            } => {
                if focused {
                    set_memory_usage_low(&webview, false);
                } else if window.is_minimized() {
                    set_memory_usage_low(&webview, true);
                }
            }

            Event::UserEvent(UserEvent::CloseTimeout) => {
                closing = false;
            }

            Event::UserEvent(UserEvent::SystemLock) => {
                set_memory_usage_low(&webview, true);
                let _ = webview.evaluate_script("window.__iwriteEvent('lock')");
            }

            Event::UserEvent(UserEvent::SystemResume) => {
                set_memory_usage_low(&webview, false);
                let _ = webview.evaluate_script("window.__iwriteEvent('resume')");
            }

            Event::UserEvent(UserEvent::DispatchIncoming { nonce, box_data }) => {
                let payload = json!({ "nonce": nonce, "box": box_data });
                if let Ok(js_arg) = serde_json::to_string(&payload) {
                    let script = format!("window.__iwriteEvent('incoming',{js_arg})");
                    let _ = webview.evaluate_script(&script);
                }
            }

            Event::UserEvent(UserEvent::ResolveInvoke { id, ok, payload }) => {
                if let Ok(js_val) = serde_json::to_string(&payload) {
                    let ok_lit = if ok { "true" } else { "false" };
                    let script = format!("window.__iwriteResolve({id},{ok_lit},{js_val})");
                    let _ = webview.evaluate_script(&script);
                }
            }

            Event::UserEvent(UserEvent::IpcMessage(raw_msg)) => {
                let Ok(msg) = serde_json::from_str::<IpcInbound>(&raw_msg) else {
                    return;
                };
                match msg {
                    IpcInbound::Ready => {
                        if !shown.swap(true, Ordering::SeqCst) {
                            window.set_visible(true);
                            window.set_focus();
                        }
                    }
                    IpcInbound::Win { cmd } => match cmd.as_str() {
                        "min" => {
                            window.set_minimized(true);
                            set_memory_usage_low(&webview, true);
                        }
                        "max" => window.set_maximized(!window.is_maximized()),
                        "drag" => {
                            let _ = window.drag_window();
                        }
                        "close" => {
                            if allow_close {
                                sync_mgr.stop();
                                *control_flow = ControlFlow::Exit;
                            } else if !closing {
                                closing = true;
                                let _ = webview.evaluate_script("window.__iwriteEvent('closing')");
                                let timeout_proxy = proxy.clone();
                                thread::spawn(move || {
                                    thread::sleep(Duration::from_secs(5));
                                    let _ = timeout_proxy.send_event(UserEvent::CloseTimeout);
                                });
                            }
                        }
                        _ => {}
                    },
                    IpcInbound::ReadyClose { ok } => {
                        closing = false;
                        if ok {
                            allow_close = true;
                            sync_mgr.stop();
                            *control_flow = ControlFlow::Exit;
                        }
                    }
                    IpcInbound::SyncReturn { nonce, result } => {
                        sync_mgr.resolve_return(&nonce, result);
                    }
                    IpcInbound::Invoke { id, method, args } => {
                        let tx_proxy = proxy.clone();
                        let sync_ref = sync_mgr.clone();
                        let epoch_ref = lock_epoch.clone();
                        let folder = data_dir.clone();

                        thread::spawn(move || {
                            let res: Result<Value, String> = match method.as_str() {
                                "load" => {
                                    let prev =
                                        args.first().and_then(|v| v.as_bool()).unwrap_or(false);
                                    vault::load_vault(prev)
                                        .map(|opt| opt.map(Value::String).unwrap_or(Value::Null))
                                }
                                "save" => {
                                    let raw = args
                                        .first()
                                        .and_then(|v| v.as_str())
                                        .ok_or_else(|| "invalid raw".to_string());
                                    let recover =
                                        args.get(1).and_then(|v| v.as_bool()).unwrap_or(false);
                                    raw.and_then(|r| vault::save_vault(r, recover))
                                        .map(|_| Value::Null)
                                }
                                "pages" => pages::handle(&folder, &args),
                                "assistant" => assistant::invoke(&folder, &args),
                                "localKey" => {
                                    let wrapped =
                                        args.first().and_then(|v| v.as_str()).unwrap_or("");
                                    crypto_key::handle_local_key(&folder, wrapped)
                                        .and_then(|k| serde_json::to_value(k).map_err(|e| e.to_string()))
                                }
                                "backupZip" => vault::backup_zip(
                                    args.first().and_then(Value::as_str).unwrap_or(""),
                                    args.get(1).and_then(Value::as_str).unwrap_or(""),
                                ),
                                "readDrafts" => serde_json::from_value(args.first().cloned().unwrap_or_default())
                                    .map_err(|_| "章节索引无效".to_string())
                                    .and_then(drafts::changes),
                                "saveDrafts" => serde_json::from_value(args.get(1).cloned().unwrap_or_default())
                                    .map_err(|_| "章节列表无效".to_string())
                                    .and_then(|ops| {
                                        let raw = args.first().and_then(Value::as_str).ok_or("缺少恢复快照")?;
                                        drafts::save(raw, ops, args.get(2)==Some(&Value::Bool(true)),
                                            args.get(3)==Some(&Value::Bool(true))).map(|_| Value::Null)
                                    }),
                                "revealDraft" => drafts::reveal(args.first().and_then(Value::as_str)),
                                "export" => {
                                    let name = args
                                        .first()
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("");
                                    let data = args
                                        .get(1)
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("");
                                    vault::export_file(hwnd_raw, name, data).map(Value::Bool)
                                }
                                "hello" => {
                                    let verify =
                                        args.first().and_then(|v| v.as_bool()).unwrap_or(false);
                                    Ok(json!(hello::check_hello(verify, hwnd_raw, &epoch_ref)))
                                }
                                "host" => {
                                    let salt_opt = match args.first() {
                                        Some(Value::String(s)) => Some(s.clone()),
                                        _ => None,
                                    };
                                    let mode_opt = args
                                        .get(1)
                                        .and_then(|v| v.as_str())
                                        .map(|s| s.to_string());
                                    let resp = sync_ref.host(salt_opt, mode_opt);
                                    serde_json::to_value(resp).map_err(|e| e.to_string())
                                }
                                _ => Err(format!("unknown method: {method}")),
                            };

                            let (ok, payload) = match res {
                                Ok(v) => (true, v),
                                Err(e) => (false, Value::String(e)),
                            };
                            let _ = tx_proxy.send_event(UserEvent::ResolveInvoke {
                                id,
                                ok,
                                payload,
                            });
                        });
                    }
                }
            }

            Event::LoopDestroyed => {
                sync_mgr.stop();
                unsafe {
                    let hwnd = HWND(hwnd_raw as *mut _);
                    let _ = WTSUnRegisterSessionNotification(hwnd);
                    let _ = RemoveWindowSubclass(hwnd, Some(window_subclass_proc), SUBCLASS_ID);
                    drop(Box::from_raw(subclass_ctx));
                }
            }

            _ => {}
        }
    });
}
