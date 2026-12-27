//! Immutable, encrypted revision pages. The atomically replaced YM manifest
//! commits a generation only after SQLite has committed all of its pages.
use serde_json::{json, Value};
use std::{
    ffi::{c_char, c_int, c_void, CStr, CString},
    ptr,
    sync::Mutex,
};
type Db = *mut c_void;
type Callback = unsafe extern "C" fn(Db, c_int, *mut *mut c_char, *mut *mut c_char) -> c_int;
#[link(name = "winsqlite3")]
extern "C" {
    fn sqlite3_open16(name: *const u16, db: *mut Db) -> c_int;
    fn sqlite3_close(db: Db) -> c_int;
    fn sqlite3_exec(
        db: Db,
        sql: *const c_char,
        cb: Option<Callback>,
        ctx: Db,
        err: *mut *mut c_char,
    ) -> c_int;
}
static LOCK: Mutex<()> = Mutex::new(());
struct Connection(Db);
impl Drop for Connection {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                sqlite3_close(self.0);
            }
        }
    }
}
unsafe extern "C" fn collect(
    ctx: Db,
    n: c_int,
    cols: *mut *mut c_char,
    _: *mut *mut c_char,
) -> c_int {
    if n != 2 || cols.is_null() || (*cols).is_null() || (*cols.add(1)).is_null() {
        return 1;
    }
    let out = &mut *(ctx as *mut Vec<(String, String)>);
    let read = |i| CStr::from_ptr(*cols.add(i)).to_string_lossy().into_owned();
    out.push((read(0), read(1)));
    0
}
impl Connection {
    fn run(&self, sql: &str) -> Result<Vec<(String, String)>, String> {
        let sql = CString::new(sql).map_err(|_| "无效存储请求")?;
        let mut result = Vec::new();
        // SQLite invokes the callback synchronously, before the Vec goes out of scope.
        let rc = unsafe {
            sqlite3_exec(
                self.0,
                sql.as_ptr(),
                Some(collect),
                (&mut result as *mut Vec<(String, String)>).cast(),
                ptr::null_mut(),
            )
        };
        if rc != 0 {
            return Err(format!("书库读写失败 ({rc})"));
        }
        Ok(result)
    }
}
// These archives remain readable even if the SQLite database is unavailable.
fn archive(root: &std::path::Path, op: &str, items: &[Value]) -> Result<Value, String> {
    use std::{fs, io::Write};
    let dir = root.join("Daily");
    fs::create_dir_all(&dir).map_err(|_| "无法打开自动备份目录")?;
    let valid = |s: &str| s.len() == 8 && s.bytes().all(|b| b.is_ascii_digit());
    let mut days = fs::read_dir(&dir)
        .map_err(|_| "自动备份目录不可用")?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|k| k.is_file()))
        .filter_map(|e| {
            e.file_name()
                .to_str()?
                .strip_suffix(".ym")
                .filter(|x| valid(x))
                .map(String::from)
        })
        .collect::<Vec<_>>();
    days.sort_unstable();
    days.reverse();
    if op == "list" {
        return Ok(json!(days));
    }
    let day = items
        .first()
        .and_then(Value::as_str)
        .filter(|s| valid(s))
        .ok_or("日期无效")?;
    let path = dir.join(format!("{day}.ym"));
    if op == "restore" {
        if !days.iter().any(|d| d == day) {
            return Err("恢复文件不存在".into());
        }
        return fs::read_to_string(path)
            .map(Value::String)
            .map_err(|_| "自动备份不可用".into());
    }
    let raw = items.get(1).and_then(Value::as_str).ok_or("备份不可用")?;
    if !path.exists() {
        let tmp = dir.join(format!("{day}.ym.part"));
        let mut file = fs::File::create(&tmp).map_err(|_| "无法自动备份")?;
        file.write_all(raw.as_bytes())
            .and_then(|_| file.sync_all())
            .map_err(|_| "无法写入自动备份")?;
        drop(file);
        crate::vault::publish_new(&tmp, &path).map_err(|_| "无法完成自动备份")?;
        for old in days.iter().skip(6) {
            let _ = fs::remove_file(dir.join(format!("{old}.ym")));
        }
    }
    Ok(json!(true))
}
pub fn handle(folder: &std::path::Path, args: &[Value]) -> Result<Value, String> {
    let _guard = LOCK.lock().map_err(|_| "书库正忙")?;
    let op = args.first().and_then(Value::as_str).ok_or("缺少操作")?;
    let items = args.get(1).and_then(Value::as_array).ok_or("缺少记录")?;
    if matches!(op, "daily" | "restore" | "list") {
        return archive(folder, op, items);
    }
    let id = |v: &Value| {
        v.as_str()
            .filter(|s| s.len() == 32 && s.bytes().all(|c| c.is_ascii_hexdigit()))
            .map(|x| format!("'{x}'"))
            .ok_or("无效版本号")
    };
    std::fs::create_dir_all(folder).map_err(|_| "书库目录不可用")?;
    let path: Vec<u16> = folder
        .join("revisions.sqlite")
        .to_string_lossy()
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let mut db = Connection(ptr::null_mut());
    if unsafe { sqlite3_open16(path.as_ptr(), &mut db.0) } != 0 {
        return Err("无法打开版本库".into());
    }
    db.run("CREATE TABLE IF NOT EXISTS pages(id TEXT PRIMARY KEY,body TEXT NOT NULL);")?;
    match op {
        "get" | "sweep" => {
            if items.is_empty() {
                return Ok(json!([]));
            }
            let ids = items
                .iter()
                .map(id)
                .collect::<Result<Vec<_>, _>>()?
                .join(",");
            if op == "get" {
                return Ok(json!(
                    db.run(&format!("SELECT id,body FROM pages WHERE id IN ({ids})"))?
                ));
            }
            db.run(&format!("DELETE FROM pages WHERE id NOT IN ({ids})"))?;
        }
        "put" => {
            db.run("BEGIN IMMEDIATE")?;
            for pair in items {
                let k = id(&pair[0])?;
                // Both arguments have fixed, quote-free alphabets.
                let body = pair[1]
                    .as_str()
                    .filter(|x| {
                        !x.is_empty()
                            && x.bytes()
                                .all(|c| c.is_ascii_alphanumeric() || b"+/=.".contains(&c))
                    })
                    .ok_or("无效加密记录")?;
                db.run(&format!("INSERT INTO pages VALUES({k},'{body}')"))?;
            }
            db.run("COMMIT")?;
        }
        _ => return Err("无效存储操作".into()),
    }
    Ok(json!(true))
}
