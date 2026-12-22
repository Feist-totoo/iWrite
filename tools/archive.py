from pathlib import Path
import json
import sys
from zipfile import ZIP_DEFLATED, ZipFile

out = Path('dist')
version = json.loads(Path('package.json').read_text(encoding='utf8'))['version'] if '--versioned' in sys.argv else None
app = out / (f'Writing-{version}' if version else 'Writing')
exe = app / '想要写作.exe'
assert exe.is_file(), f'Missing packaged binary: {exe}'

zip_path = out / (f'iWrite-v{version}-Windows-x64.zip' if version else 'Writing-Windows-x64.zip')
with ZipFile(zip_path, 'w', ZIP_DEFLATED, compresslevel=9) as bundle:
    # WebView2 application with embedded assets. Exclude staging files and installers.
    bundle.write(exe, 'Writing/想要写作.exe')

with ZipFile(zip_path) as bundle:
    assert bundle.testzip() is None
    assert bundle.namelist() == ['Writing/想要写作.exe']
    assert bundle.read('Writing/想要写作.exe') == exe.read_bytes()
    size_mb = zip_path.stat().st_size / (1024 * 1024)
    print(f'Verified ZIP ({size_mb:.2f} MB), UTF-8 names and WebView2 packaged application')
