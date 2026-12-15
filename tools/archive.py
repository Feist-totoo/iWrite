from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

out = Path('dist')
app = out / 'Writing'
exe = app / '想要写作.exe'
assert exe.is_file(), f'Missing packaged binary: {exe}'

zip_path = out / 'Writing-Windows-x64.zip'
with ZipFile(zip_path, 'w', ZIP_DEFLATED, compresslevel=9) as bundle:
    for path in sorted(app.rglob('*')):
        if path.is_file():
            bundle.write(path, path.relative_to(out).as_posix())

with ZipFile(zip_path) as bundle:
    assert bundle.testzip() is None
    assert 'Writing/想要写作.exe' in bundle.namelist()
    assert 'Writing/使用说明.md' in bundle.namelist()
    assert bundle.read('Writing/想要写作.exe') == exe.read_bytes()
    size_mb = zip_path.stat().st_size / (1024 * 1024)
    print(f'Verified ZIP ({size_mb:.2f} MB), UTF-8 names and WebView2 packaged application')
