//! Working manuscript files. Only generated paths under the local manuscript
//! directory are accepted from the WebView. No generic filesystem bridge.
use crate::vault;
use serde::Deserialize;
use serde_json::{json, Value};
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const LIMIT: u64 = 24 * 1024 * 1024;
const REPARSE: u32 = 0x400;
static ACCESS: Mutex<()> = Mutex::new(());

fn directory(dir: &Path, create: bool) -> Result<(), String> {
    if create && !dir.exists() {
        fs::create_dir(dir).map_err(|_| "无法创建书稿目录")?;
    }
    match dir.symlink_metadata() {
        Ok(m) if m.is_dir() && m.file_attributes() & REPARSE == 0 => Ok(()),
        Err(e) if !create && e.kind() == ErrorKind::NotFound => Ok(()),
        _ => Err("书稿目录不可用，请检查权限或链接".into()),
    }
}

fn root() -> Result<PathBuf, String> {
    let base = vault::data_folder();
    fs::create_dir_all(&base).map_err(|_| "无法创建本地书库")?;
    let dir = base.join("书稿");
    directory(&dir, true)?;
    Ok(dir)
}

fn resolve(root: &Path, relative: &str, create: bool) -> Result<PathBuf, String> {
    let parts: Vec<_> = relative.split('/').collect();
    if parts.len() != 3 || !relative.ends_with(".txt") {
        return Err("章节路径无效".into());
    }
    let mut target = root.to_owned();
    for (i, part) in parts.iter().enumerate() {
        let (number, title) = part.split_once(' ').ok_or("章节路径无效")?;
        if !(4..=6).contains(&number.len())
            || !number.bytes().all(|b| b.is_ascii_digit())
            || title.is_empty()
            || part.encode_utf16().count() > 80
            || part.ends_with([' ', '.'])
            || part.chars().any(|c| c < ' ' || r#"\/:*?"<>|"#.contains(c))
        {
            return Err("章节路径无效".into());
        }
        target.push(part);
        if i < 2 {
            directory(&target, create)?;
        }
    }
    Ok(target)
}

fn normalize(s: &str) -> String {
    s.strip_prefix('\u{feff}')
        .unwrap_or(s)
        .replace("\r\n", "\n")
        .replace('\r', "\n")
}

// Deny concurrent writers while checking and replacing a document.
fn read(path: &Path) -> Result<Option<(File, String)>, String> {
    let mut file = match OpenOptions::new()
        .read(true)
        .share_mode(1 | 4)
        .custom_flags(0x00200000)
        .open(path)
    {
        Ok(f) => f,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("无法读取 TXT，请关闭占用文件的程序后重试".into()),
    };
    let meta = file.metadata().map_err(|_| "无法读取 TXT 属性")?;
    if !meta.is_file() || meta.file_attributes() & REPARSE != 0 {
        return Err("章节文件不能是链接或目录".into());
    }
    if meta.len() > LIMIT {
        return Err("单章 TXT 超过 24 MB".into());
    }
    let mut text = String::new();
    file.read_to_string(&mut text)
        .map_err(|_| "无法读取章节，请将 TXT 保存为 UTF-8")?;
    Ok(Some((file, normalize(&text))))
}

#[derive(Deserialize)]
pub struct Known {
    path: String,
    text: String,
}

pub fn changes(known: Vec<Known>) -> Result<Value, String> {
    let _lock = ACCESS.lock().map_err(|_| "书稿目录正忙")?;
    let dir = root()?;
    let mut changes = Vec::new();
    let mut total = 0;
    for k in known {
        let path = resolve(&dir, &k.path, false)?;
        let current = read(&path)?.map(|(_, s)| s);
        if current.as_deref() != Some(&normalize(&k.text)) {
            total += current.as_ref().map_or(0, String::len);
            if total as u64 > LIMIT {
                return Err("外部 TXT 修改超过 24 MB".into());
            }
            changes.push(json!({"path":k.path,"text":current}));
        }
    }
    Ok(Value::Array(changes))
}

#[derive(Deserialize)]
pub struct Change {
    path: String,
    before: Option<String>,
    after: Option<String>,
}

fn check(path: &Path, op: &Change) -> Result<Option<File>, String> {
    let Some((file, text)) = read(path)? else {
        return Ok(None);
    };
    if op.before.as_deref().map(normalize).as_deref() != Some(&text)
        && op.after.as_deref().map(normalize).as_deref() != Some(&text)
    {
        if op.before.is_none() {
            return Err(format!("同名 TXT 已存在，请移走后重试：{}", op.path));
        }
        return Err("TXT_CHANGED".into());
    }
    Ok(Some(file))
}

fn write(path: &Path, text: &str, existing: bool) -> Result<(), String> {
    let mut random = [0; 8];
    getrandom::fill(&mut random).map_err(|_| "无法生成临时文件名")?;
    let temp = path.with_extension(format!("{:016x}.tmp", u64::from_ne_bytes(random)));
    let mut out = File::options()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|_| "无法创建临时书稿文件")?;
    let written = out.write_all(text.as_bytes()).and_then(|_| out.sync_all());
    drop(out);
    let result = written.and_then(|_| {
        if existing {
            fs::rename(&temp, path)
        } else {
            vault::publish_new(&temp, path)
        }
    });
    if let Err(e) = result {
        let _ = fs::remove_file(&temp);
        return Err(format!("无法写入章节 TXT：{e}"));
    }
    Ok(())
}

pub fn save(raw: &str, ops: Vec<Change>, recovery: bool, migrating: bool) -> Result<(), String> {
    let _lock = ACCESS.lock().map_err(|_| "书稿目录正忙")?;
    let dir = root()?;
    if migrating {
        let original = vault::vault_path();
        let backup = vault::data_folder().join("library.before-txt.ym");
        if original.exists() && !backup.exists() {
            let old = fs::read_to_string(original).map_err(|_| "读取迁移前书库失败")?;
            write(&backup, &old, false)?;
        }
    }
    // Preflight the whole batch before making changes (e.g. a book rename).
    let mut updates = Vec::new();
    for op in ops {
        let path = resolve(&dir, &op.path, op.after.is_some())?;
        let handle = check(&path, &op)?;
        updates.push((path, op, handle));
    }
    for (path, op, handle) in &updates {
        if let Some(text) = &op.after {
            write(path, text, handle.is_some())?;
        }
    }
    vault::save_vault(raw, recovery).map_err(|_| "无法保存书库索引和恢复快照")?;
    // Only retire known, unchanged files after the new files and snapshot exist.
    for (path, op, handle) in updates {
        if op.after.is_some() || handle.is_none() {
            continue;
        }
        if fs::remove_file(&path).is_err() {
            return Err(format!("无法移除旧章节，请关闭占用程序并重试：{}", op.path));
        }
        drop(handle);
        for parent in path.ancestors().skip(1).take(2) {
            if fs::remove_dir(parent).is_err() {
                break;
            }
        }
    }
    Ok(())
}

pub fn reveal(relative: Option<&str>) -> Result<Value, String> {
    let dir = root()?;
    let (path, selected) = if let Some(name) = relative {
        let path = resolve(&dir, name, false)?;
        if read(&path)?.is_none() {
            return Err("找不到章节 TXT".into());
        }
        let selected = vault::reveal_file(&path);
        (path, selected)
    } else {
        let opened = std::process::Command::new("explorer.exe")
            .arg(&dir)
            .spawn()
            .is_ok();
        (dir, opened)
    };
    Ok(json!({"path":path,"selected":selected}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_manuscript_paths() {
        let tmp = std::env::temp_dir();
        for bad in [
            "../0001 卷/0001 章.txt",
            "0001 书/0001 卷/../0001 章.txt",
            "0001 书/0001 卷/0001 章.txt:副本.txt",
            "0001 书/0001 卷/0001 章.exe",
            "0001 书/0001 卷/0001 章\\子.txt",
            "C:/0001 卷/0001 章.txt",
        ] {
            assert!(resolve(&tmp, bad, false).is_err());
        }
        assert!(resolve(&tmp, "0001 书/0001 卷/0001 第 1 章.txt", false).is_ok());
        assert_eq!(normalize("\u{feff}甲\r\n乙\r"), "甲\n乙\n");
    }
}
