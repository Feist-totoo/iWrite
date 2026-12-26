use std::env;
use std::fs;
use std::path::Path;

fn is_allowed_asset(name: &str) -> Option<&'static str> {
    let dot = name.rfind('.')?;
    let stem = &name[..dot];
    let ext = &name[dot + 1..];
    if stem.is_empty()
        || !stem
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return None;
    }
    match ext {
        "html" => Some("text/html; charset=utf-8"),
        "css" => Some("text/css; charset=utf-8"),
        "mjs" => Some("text/javascript; charset=utf-8"),
        "svg" => Some("image/svg+xml"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

fn main() {
    let manifest_dir = env::var("CARGO_MANIFEST_DIR").unwrap();
    let web_dir = Path::new(&manifest_dir).join("..").join("web");
    println!("cargo:rerun-if-changed={}", web_dir.display());

    let mut entries: Vec<(String, String, &'static str)> = Vec::new();
    for entry in fs::read_dir(&web_dir).expect("failed to read ../web directory") {
        let entry = entry.expect("failed to read entry");
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if let Some(mime) = is_allowed_asset(&name) {
            println!("cargo:rerun-if-changed={}", path.display());
            let abs = fs::canonicalize(&path).expect("canonicalize asset");
            entries.push((name, abs.to_string_lossy().into_owned(), mime));
        }
    }
    entries.sort_by(|a, b| a.0.cmp(&b.0));

    let mut code = String::from(
        "pub fn get_asset(name: &str) -> Option<(&'static [u8], &'static str)> {\n    match name {\n",
    );
    for (name, abs, mime) in &entries {
        code.push_str(&format!(
            "        {name:?} => Some((include_bytes!({abs:?}), {mime:?})),\n"
        ));
    }
    code.push_str("        _ => None,\n    }\n}\n");

    let out_dir = env::var("OUT_DIR").unwrap();
    fs::write(Path::new(&out_dir).join("embedded_assets.rs"), code)
        .expect("failed to write embedded_assets.rs");

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let ico = Path::new(&manifest_dir).join("resources").join("app.ico");
        let manifest = Path::new(&manifest_dir)
            .join("resources")
            .join("app.manifest");
        println!("cargo:rerun-if-changed={}", ico.display());
        println!("cargo:rerun-if-changed={}", manifest.display());

        let mut res = winresource::WindowsResource::new();
        res.set_icon(ico.to_str().unwrap());
        res.set_manifest_file(manifest.to_str().unwrap());
        res.set("ProductName", "想要写作");
        res.set("FileDescription", "想要写作 · 私密写作");
        res.set("CompanyName", "Yinmo");
        res.set("InternalName", "Yinmo");
        res.set("OriginalFilename", "想要写作.exe");
        res.set("LegalCopyright", "Yinmo 2026");
        res.set_version_info(winresource::VersionInfo::FILEVERSION, 0x0001_0007_0002_0000);
        res.set_version_info(
            winresource::VersionInfo::PRODUCTVERSION,
            0x0001_0007_0002_0000,
        );
        res.compile().expect("failed to compile Windows resources");
    }
}
