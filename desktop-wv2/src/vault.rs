use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use std::env;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{ERROR_CANCELLED, HWND};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
    COINIT_APARTMENTTHREADED,
};
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{
    FOLDERID_Documents, FileSaveDialog, IFileSaveDialog, IShellItem, SHCreateItemFromParsingName,
    SHGetKnownFolderPath, FOS_FORCEFILESYSTEM, FOS_OVERWRITEPROMPT, FOS_PATHMUSTEXIST,
    KF_FLAG_DEFAULT, SIGDN_FILESYSPATH,
};

const MAX_VAULT_RAW: usize = 34 * 1024 * 1024;

pub fn data_folder() -> PathBuf {
    let base = env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("YinmoWriter")
}

pub fn vault_path() -> PathBuf {
    data_folder().join("library.ym")
}

fn prev_path(vault: &Path) -> PathBuf {
    let mut s = vault.as_os_str().to_os_string();
    s.push(".prev");
    PathBuf::from(s)
}

fn suffixed(vault: &Path, suffix: &str) -> PathBuf {
    let mut s = vault.as_os_str().to_os_string();
    s.push(suffix);
    PathBuf::from(s)
}

pub fn load_vault(previous: bool) -> Result<Option<String>, String> {
    let vault = vault_path();
    let target = if previous { prev_path(&vault) } else { vault.clone() };
    match fs::read_to_string(&target) {
        Ok(content) => Ok(Some(content)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if !previous {
                match fs::read_to_string(prev_path(&vault)) {
                    Ok(content) => return Ok(Some(content)),
                    Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                    Err(err) => return Err(err.to_string()),
                }
            }
            Ok(None)
        }
        Err(e) => Err(e.to_string()),
    }
}

pub fn save_vault(raw: &str, recover: bool) -> Result<(), String> {
    if raw.len() > MAX_VAULT_RAW {
        return Err("size".to_string());
    }
    let folder = data_folder();
    let vault = vault_path();
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;

    let tmp_new = suffixed(&vault, ".new");
    {
        let mut f = File::create(&tmp_new).map_err(|e| e.to_string())?;
        f.write_all(raw.as_bytes()).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
    }

    if !recover {
        let prev_new = suffixed(&vault, ".prev.new");
        let prev = prev_path(&vault);
        match fs::copy(&vault, &prev_new) {
            Ok(_) => {
                fs::rename(&prev_new, &prev).map_err(|e| e.to_string())?;
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.to_string()),
        }
    }

    fs::rename(&tmp_new, &vault).map_err(|e| e.to_string())?;
    Ok(())
}

fn is_valid_export_name(name: &str) -> bool {
    if name.is_empty()
        || name
            .chars()
            .any(|c| matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
    {
        return false;
    }
    matches!(
        Path::new(name).extension().and_then(|e| e.to_str()),
        Some("txt" | "png" | "zip" | "ym")
    )
}

fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn documents_folder() -> Option<PathBuf> {
    unsafe {
        let ptr: PWSTR = SHGetKnownFolderPath(&FOLDERID_Documents, KF_FLAG_DEFAULT, None).ok()?;
        let s = ptr.to_string().ok();
        CoTaskMemFree(Some(ptr.0 as *const _));
        s.map(PathBuf::from)
    }
}

fn show_save_dialog(hwnd: isize, default_name: &str) -> Result<Option<PathBuf>, String> {
    unsafe {
        let hr_init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let should_uninit = hr_init.is_ok();
        let res = (|| -> Result<Option<PathBuf>, String> {
            let dialog: IFileSaveDialog =
                CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)
                    .map_err(|e| format!("无法打开保存对话框: {e}"))?;

            let opts = dialog.GetOptions().map_err(|e| e.to_string())?;
            dialog
                .SetOptions(opts | FOS_FORCEFILESYSTEM | FOS_OVERWRITEPROMPT | FOS_PATHMUSTEXIST)
                .map_err(|e| e.to_string())?;

            let ext = Path::new(default_name)
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("txt");
            let (label, pattern) = match ext {
                "txt" => ("纯文本 (*.txt)", "*.txt"),
                "png" => ("PNG 长图 (*.png)", "*.png"),
                "zip" => ("ZIP 压缩包 (*.zip)", "*.zip"),
                "ym" => ("加密备份 (*.ym)", "*.ym"),
                _ => ("所有文件 (*.*)", "*.*"),
            };
            let label_w = to_wide(label);
            let pattern_w = to_wide(pattern);
            let all_label_w = to_wide("所有文件 (*.*)");
            let all_pat_w = to_wide("*.*");
            let specs = [
                COMDLG_FILTERSPEC {
                    pszName: PCWSTR(label_w.as_ptr()),
                    pszSpec: PCWSTR(pattern_w.as_ptr()),
                },
                COMDLG_FILTERSPEC {
                    pszName: PCWSTR(all_label_w.as_ptr()),
                    pszSpec: PCWSTR(all_pat_w.as_ptr()),
                },
            ];
            let _ = dialog.SetFileTypes(&specs);
            let _ = dialog.SetFileTypeIndex(1);

            let ext_w = to_wide(ext);
            let _ = dialog.SetDefaultExtension(PCWSTR(ext_w.as_ptr()));
            let name_w = to_wide(default_name);
            let _ = dialog.SetFileName(PCWSTR(name_w.as_ptr()));

            if let Some(docs) = documents_folder() {
                let docs_w = to_wide(&docs.to_string_lossy());
                if let Ok(folder_item) =
                    SHCreateItemFromParsingName::<_, _, IShellItem>(PCWSTR(docs_w.as_ptr()), None)
                {
                    let _ = dialog.SetFolder(&folder_item);
                }
            }

            let owner = if hwnd != 0 {
                Some(HWND(hwnd as *mut _))
            } else {
                None
            };
            match dialog.Show(owner) {
                Ok(()) => {}
                Err(e) if e.code() == ERROR_CANCELLED.to_hresult() => return Ok(None),
                Err(e) => return Err(e.to_string()),
            }

            let item = dialog.GetResult().map_err(|e| e.to_string())?;
            let path_pwstr = item
                .GetDisplayName(SIGDN_FILESYSPATH)
                .map_err(|e| e.to_string())?;
            let path_str = path_pwstr.to_string().map_err(|e| e.to_string())?;
            CoTaskMemFree(Some(path_pwstr.0 as *const _));
            Ok(Some(PathBuf::from(path_str)))
        })();
        if should_uninit {
            CoUninitialize();
        }
        res
    }
}

pub fn export_file(hwnd: isize, name: &str, data_b64: &str) -> Result<bool, String> {
    if !is_valid_export_name(name) {
        return Err("filename".to_string());
    }
    let bytes = BASE64
        .decode(data_b64)
        .map_err(|_| "invalid base64".to_string())?;

    let target = if let Ok(test_dir) = env::var("YINMO_TEST_EXPORT_DIR") {
        if !test_dir.is_empty() {
            let p = PathBuf::from(test_dir);
            fs::create_dir_all(&p).map_err(|e| e.to_string())?;
            Some(p.join(name))
        } else {
            show_save_dialog(hwnd, name)?
        }
    } else {
        show_save_dialog(hwnd, name)?
    };

    let Some(out_path) = target else {
        return Ok(false);
    };

    let vault_lower = vault_path().to_string_lossy().to_lowercase();
    let out_lower = out_path.to_string_lossy().to_lowercase();
    if out_lower.starts_with(&vault_lower) {
        return Err("vault".to_string());
    }

    fs::write(&out_path, &bytes).map_err(|e| e.to_string())?;
    Ok(true)
}


fn reveal_file(path: &Path) -> bool {
    use windows::Win32::UI::Shell::{ILCreateFromPathW, ILFree, SHOpenFolderAndSelectItems};
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<_> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe {
        if CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_err() {
            return false;
        }
        let item = ILCreateFromPathW(PCWSTR(wide.as_ptr()));
        let selected = !item.is_null() && SHOpenFolderAndSelectItems(item, None, 0).is_ok();
        if !item.is_null() {
            ILFree(Some(item));
        }
        CoUninitialize();
        selected
    }
}

pub fn backup_zip(stamp: &str, data: &str) -> Result<serde_json::Value, String> {
    if stamp.len()!=15 || stamp.as_bytes()[8]!=b'-' ||
        !stamp.bytes().enumerate().all(|(i,b)| i==8 || b.is_ascii_digit()) {
        return Err("备份日期无效".into());
    }
    let bytes = BASE64.decode(data).map_err(|_| "压缩包数据无效")?;
    if !bytes.starts_with(b"PK\x03\x04") || bytes.len()<22 ||
        !bytes[bytes.len()-22..].starts_with(b"PK\x05\x06") {
        return Err("压缩包不完整".into());
    }
    save_copy("Backups", &format!("想要写作-全部存稿-{stamp}"), "zip", &bytes)
}

pub fn reveal_chapter(title: &str, text: &str) -> Result<serde_json::Value, String> {
    if text.is_empty() || text.len() > MAX_VAULT_RAW {
        return Err("章节内容无效".into());
    }
    let name: String = title.chars().take(60).map(|c| {
        if c.is_control() || r#"\/:*?"<>|"#.contains(c) { '_' } else { c }
    }).collect();
    save_copy("Chapters", &format!("章节-{name}"), "txt", text.as_bytes())
}

fn save_copy(folder: &str, stem: &str, ext: &str, bytes: &[u8]) -> Result<serde_json::Value, String> {
    let dir = data_folder().join(folder);
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建目录：{e}"))?;
    for i in 0..1000 {
        let suffix = if i==0 { String::new() } else {format!("-{i}")};
        let path = dir.join(format!("{stem}{suffix}.{ext}"));
        if path.exists() {continue;}
        let tmp = path.with_extension("part");
        let mut file = match File::options().create_new(true).write(true).open(&tmp) {
            Ok(file) => file,
            Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("无法创建文件：{e}")),
        };
        let written = file.write_all(bytes).and_then(|_|file.sync_all());
        drop(file);
        let result = written.and_then(|_| {
            // Publish the complete copy without replacing any existing file.
            #[link(name = "kernel32")]
            unsafe extern "system" {
                fn MoveFileW(from: *const u16, to: *const u16) -> i32;
            }
            use std::os::windows::ffi::OsStrExt;
            let wide = |p: &Path| p.as_os_str().encode_wide().chain(Some(0)).collect::<Vec<_>>();
            if unsafe { MoveFileW(wide(&tmp).as_ptr(), wide(&path).as_ptr()) } == 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
        let _ = fs::remove_file(&tmp);
        result.map_err(|e|format!("保存失败：{e}"))?;
        return Ok(serde_json::json!({"path":path,"selected":reveal_file(&path)}));
    }
    Err("文件重名次数过多，请先整理目录".into())
}
