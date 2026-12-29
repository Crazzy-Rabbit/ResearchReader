"""Fetch and verify the pinned CPython builds, then download platform wheels."""
from pathlib import Path
import concurrent.futures, hashlib, json, shutil, subprocess, sys, urllib.request

BASE = Path(__file__).resolve().parents[1]
TARGETS = json.loads((BASE / 'packaging/platforms.json').read_text())
CACHE = BASE / 'build/cache'

def fetch(key):
    info = TARGETS[key]
    root = CACHE / key
    root.mkdir(parents=True, exist_ok=True)
    archive = root/'runtime.tar.gz'
    def digest(path):
        with path.open('rb') as f:
            return hashlib.file_digest(f, 'sha256').hexdigest()
    if not archive.exists() or digest(archive) != info['sha256']:
        temp = root/'download.part'
        with urllib.request.urlopen(info['url'],timeout=120) as r, temp.open('wb') as f:
            shutil.copyfileobj(r, f)
        if digest(temp) != info['sha256']:
            raise RuntimeError('CPython integrity error '+key)
        temp.replace(archive)
    print('CPython verified', key,flush=True)
    subprocess.run([sys.executable,'-m','pip','download','--disable-pip-version-check','-q',
        '--platform', info['wheel'],'--implementation','cp','--abi','cp312','--python-version','3.12',
        '--only-binary=:all:', '--no-deps', '-r',str(BASE/'requirements.txt'),'-d',str(root/'wheels')],check=True)
    print('wheels ready',key,flush=True)

if __name__ == '__main__':
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for done in concurrent.futures.as_completed([pool.submit(fetch,k) for k in (sys.argv[1:] or TARGETS)]):
            if done.exception():
                print('error',done.exception(),flush=True)
                raise done.exception()
