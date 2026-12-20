use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde::Serialize;
use std::fs;
use std::path::Path;
use std::ptr;
use windows::Win32::Foundation::{HLOCAL, LocalFree};
use windows::Win32::Security::Cryptography::{
    CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
};

const DPV1_PREFIX: &[u8] = b"dpv1";
const V10_PREFIX: &[u8] = b"v10";
const DPAPI_PREFIX: &[u8] = b"DPAPI";
const KEY_HEADER: &str = "writing-v2:";

#[derive(Serialize)]
pub struct LocalKeyResult {
    pub secret: String,
    pub wrapped: String,
}

pub(crate) fn dpapi_protect(plaintext: &[u8]) -> Result<Vec<u8>, String> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: plaintext.len() as u32,
        pbData: plaintext.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptProtectData(
            &input,
            None,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
        .map_err(|_| "系统密钥不可用".to_string())?;
        let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
        let result = slice.to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut _)));
        Ok(result)
    }
}

pub(crate) fn dpapi_unprotect(ciphertext: &[u8]) -> Result<Vec<u8>, String> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: ciphertext.len() as u32,
        pbData: ciphertext.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptUnprotectData(
            &input,
            Some(ptr::null_mut()),
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
        .map_err(|_| "系统密钥解密失败".to_string())?;
        let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
        let result = slice.to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut _)));
        Ok(result)
    }
}

fn random_hex_32() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| "无法生成安全随机密钥".to_string())?;
    let mut hex = String::with_capacity(64);
    for b in bytes {
        hex.push_str(&format!("{b:02x}"));
    }
    Ok(hex)
}

fn validate_secret_payload(plain: &[u8]) -> Result<String, String> {
    let text = std::str::from_utf8(plain).map_err(|_| "密钥无效".to_string())?;
    if !text.starts_with(KEY_HEADER) {
        return Err("密钥无效".to_string());
    }
    let hex = &text[KEY_HEADER.len()..];
    if hex.len() != 64 || !hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return Err("密钥无效".to_string());
    }
    Ok(hex.to_string())
}

/// Decrypt legacy Electron safeStorage (Chromium OSCrypt v10) wrapped key using
/// `%LOCALAPPDATA%\YinmoWriter\profile\Local State` (`os_crypt.encrypted_key`).
fn decrypt_electron_v10(folder: &Path, raw: &[u8]) -> Result<Vec<u8>, String> {
    // Format: "v10" (3 bytes) + nonce (12 bytes) + ciphertext + gcm tag (16 bytes)
    if raw.len() < 3 + 12 + 16 {
        return Err("密钥无效".to_string());
    }
    let local_state_path = folder.join("profile").join("Local State");
    let state_text = fs::read_to_string(&local_state_path)
        .map_err(|_| "未找到旧版密钥配置 (profile/Local State)".to_string())?;
    let state_json: serde_json::Value =
        serde_json::from_str(&state_text).map_err(|_| "旧版密钥配置损坏".to_string())?;
    let enc_key_b64 = state_json
        .get("os_crypt")
        .and_then(|v| v.get("encrypted_key"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| "旧版密钥配置缺少 encrypted_key".to_string())?;
    let enc_key_bytes = BASE64
        .decode(enc_key_b64)
        .map_err(|_| "旧版密钥编码无效".to_string())?;
    if !enc_key_bytes.starts_with(DPAPI_PREFIX) {
        return Err("不支持的旧版密钥格式".to_string());
    }
    let aes_key = dpapi_unprotect(&enc_key_bytes[DPAPI_PREFIX.len()..])?;
    if aes_key.len() != 32 {
        return Err("旧版主密钥长度异常".to_string());
    }
    let cipher = Aes256Gcm::new_from_slice(&aes_key).map_err(|_| "初始化解密器失败".to_string())?;
    let nonce = Nonce::from_slice(&raw[3..15]);
    cipher
        .decrypt(nonce, &raw[15..])
        .map_err(|_| "旧版书库密钥解密失败".to_string())
}

pub fn handle_local_key(folder: &Path, wrapped: &str) -> Result<LocalKeyResult, String> {
    if wrapped.is_empty() {
        let secret = random_hex_32()?;
        let payload = format!("{KEY_HEADER}{secret}");
        let protected = dpapi_protect(payload.as_bytes())?;
        let mut blob = Vec::with_capacity(DPV1_PREFIX.len() + protected.len());
        blob.extend_from_slice(DPV1_PREFIX);
        blob.extend_from_slice(&protected);
        return Ok(LocalKeyResult {
            secret,
            wrapped: BASE64.encode(&blob),
        });
    }

    let raw = BASE64
        .decode(wrapped)
        .map_err(|_| "密钥无效".to_string())?;

    let plain = if raw.starts_with(DPV1_PREFIX) {
        dpapi_unprotect(&raw[DPV1_PREFIX.len()..])?
    } else if raw.starts_with(V10_PREFIX) {
        decrypt_electron_v10(folder, &raw)?
    } else {
        // Fallback: try raw DPAPI blob directly
        dpapi_unprotect(&raw)?
    };

    let secret = validate_secret_payload(&plain)?;
    Ok(LocalKeyResult {
        secret,
        wrapped: wrapped.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn dpapi_round_trip_and_invalid_rejected() {
        let dir = PathBuf::from(".");
        let created = handle_local_key(&dir, "").expect("create dpv1 key");
        assert_eq!(created.secret.len(), 64);
        assert!(created.secret.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')));
        let raw = BASE64.decode(&created.wrapped).unwrap();
        assert!(raw.starts_with(DPV1_PREFIX));

        let reopened = handle_local_key(&dir, &created.wrapped).expect("reopen dpv1 key");
        assert_eq!(reopened.secret, created.secret);
        assert_eq!(reopened.wrapped, created.wrapped);

        assert!(handle_local_key(&dir, "not-valid-base64!!!").is_err());
        assert!(handle_local_key(&dir, &BASE64.encode(b"dpv1corrupt")).is_err());
    }
}
