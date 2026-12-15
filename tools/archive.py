from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

out = Path('dist')
app = out / 'Writing'
assert (app / '想要写作.exe').is_file()
with ZipFile(out / 'Writing-Windows-x64.zip', 'w', ZIP_DEFLATED, compresslevel=6) as bundle:
    for path in sorted(app.rglob('*')):
        if path.is_file():
            bundle.write(path, path.relative_to(out).as_posix())
with ZipFile(out / 'Writing-Windows-x64.zip') as bundle:
    assert bundle.testzip() is None
    assert bundle.read('Writing/resources/hello.node') == Path('build/hello.node').read_bytes()
    assert 'Writing/想要写作.exe' in bundle.namelist()
    assert 'Writing/使用说明.md' in bundle.namelist()
    assert bundle.read('Writing/resources/app.asar') == (app / 'resources/app.asar').read_bytes()
    print('Verified ZIP, UTF-8 names and packaged application')
