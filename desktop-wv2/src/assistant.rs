use crate::crypto_key::{dpapi_protect, dpapi_unprotect};
use serde_json::{json, Value};
use std::{ffi::c_void, fs, io::Write, path::Path, ptr};
use windows::{
    core::{w, PCWSTR},
    Win32::Networking::WinHttp::*,
};

struct Internet(*mut c_void);
impl Internet {
    fn check(handle: *mut c_void) -> Result<Self, String> {
        if handle.is_null() {
            Err("network".into())
        } else {
            Ok(Self(handle))
        }
    }
}
impl Drop for Internet {
    fn drop(&mut self) {
        unsafe {
            let _ = WinHttpCloseHandle(self.0);
        }
    }
}

// No user or model-controlled host, path, redirect, or header fields.
fn chat(key: &str, body: &str) -> Result<Value, String> {
    if body.len() > 1024 * 1024 || !valid(key) {
        return Err("invalid".into());
    }
    let bytes = body.as_bytes();
    let n = bytes.len() as u32;
    let headers: Vec<u16> =
        format!("Authorization: Bearer {key}\r\nContent-Type: application/json\r\n")
            .encode_utf16()
            .collect();
    let fail = |_| "network".to_string();
    unsafe {
        let session = Internet::check(WinHttpOpen(
            w!("iWrite/1.7"),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            PCWSTR::null(),
            PCWSTR::null(),
            0,
        ))?;
        WinHttpSetTimeouts(session.0, 10000, 15000, 20000, 90000).map_err(fail)?;
        let host = Internet::check(WinHttpConnect(session.0, w!("api.deepseek.com"), 443, 0))?;
        let req = Internet::check(WinHttpOpenRequest(
            host.0,
            w!("POST"),
            w!("/chat/completions"),
            PCWSTR::null(),
            PCWSTR::null(),
            ptr::null(),
            WINHTTP_FLAG_SECURE,
        ))?;
        WinHttpSetOption(
            Some(req.0),
            WINHTTP_OPTION_DISABLE_FEATURE,
            Some(&WINHTTP_DISABLE_REDIRECTS.to_ne_bytes()),
        )
        .map_err(fail)?;
        WinHttpSendRequest(req.0, Some(&headers), Some(bytes.as_ptr().cast()), n, n, 0)
            .map_err(fail)?;
        WinHttpReceiveResponse(req.0, ptr::null_mut()).map_err(fail)?;
        let mut status = 0u32;
        let mut size = 4;
        WinHttpQueryHeaders(
            req.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            PCWSTR::null(),
            Some((&mut status as *mut u32).cast()),
            &mut size,
            ptr::null_mut(),
        )
        .map_err(fail)?;
        if status != 200 {
            return Err(status.to_string());
        }
        let start = std::time::Instant::now();
        let mut data = Vec::new();
        let mut buffer = [0u8; 8192];
        loop {
            let mut got = 0;
            WinHttpReadData(
                req.0,
                buffer.as_mut_ptr().cast(),
                buffer.len() as u32,
                &mut got,
            )
            .map_err(fail)?;
            if got == 0 {
                break;
            }
            data.extend_from_slice(&buffer[..got as usize]);
            if data.len() > 2 * 1024 * 1024 || start.elapsed().as_secs() > 120 {
                return Err("network".into());
            }
        }
        let response: Value = serde_json::from_slice(&data).map_err(|_| "response")?;
        Ok(json!(response["choices"][0]))
    }
}
fn valid(key: &str) -> bool {
    (12..=256).contains(&key.len())
        && key.starts_with("sk-")
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn store(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("new");
    let mut f = fs::File::create(&tmp)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    drop(f);
    fs::rename(tmp, path)
}
pub fn invoke(folder: &Path, args: &[Value]) -> Result<Value, String> {
    let field = |i: usize| args.get(i).and_then(Value::as_str).unwrap_or("");
    let (op, id, value) = (field(0), field(1), field(2));
    if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("invalid".into());
    }
    let key = folder.join(format!("api-{id}.bin"));
    let log = folder.join(format!("chat-{id}.bin"));
    match op {
        "has" => Ok(json!(key.is_file())),
        "key" if valid(value) => {
            store(&key, &dpapi_protect(value.as_bytes()).map_err(|_| "key")?)
                .map_err(|_| "store")?;
            Ok(json!(true))
        }
        "forget" => {
            if key.exists() {
                fs::remove_file(key).map_err(|_| "store")?;
            }
            Ok(json!(true))
        }
        "load" => match fs::read_to_string(log) {
            Ok(text) => Ok(json!(text)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!("")),
            _ => Err("store".into()),
        },
        "save" if value.len() <= 12 * 1024 * 1024 => {
            store(&log, value.as_bytes()).map_err(|_| "store")?;
            Ok(json!(true))
        }
        "request" => {
            let plain = dpapi_unprotect(&fs::read(key).map_err(|_| "key")?).map_err(|_| "key")?;
            chat(std::str::from_utf8(&plain).map_err(|_| "key")?, value)
        }
        _ => Err("invalid".into()),
    }
}
