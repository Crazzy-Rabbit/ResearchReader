"""Create offline bundles from the public source tree. No local user data is packaged."""
import hashlib
from io import BytesIO
import json
from pathlib import Path
import plistlib
from stat import S_IFREG, S_IFLNK
import sys
import tarfile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from PIL import Image
from fetch import BASE, CACHE, TARGETS

VERSION=(BASE/'standalone.flag').read_text().strip()
LOCK=json.loads((BASE/'packaging/wheels.json').read_text())
OUT=BASE/'dist'

def put(z,path,data,mode=0o644,link=False):
    info=ZipInfo(path,(2026,12,1,0,0,0))
    info.create_system=3
    info.external_attr=((S_IFLNK if link else S_IFREG)|mode)<<16
    z.writestr(info,data,compress_type=ZIP_DEFLATED,compresslevel=3)

def bundle(key):
    system=key.startswith('Windows')
    base='ResearchReader/' if system else 'ResearchReader.app/Contents/Resources/'
    root=CACHE/key
    arc=root/'runtime.tar.gz'
    if hashlib.sha256(arc.read_bytes()).hexdigest()!=TARGETS[key]['sha256']:
        raise ValueError('Runtime integrity error')
    for name in ('pdf.min.mjs','pdf.worker.min.mjs'):
        if not (BASE/'static/pdfjs/build'/name).is_file():
            raise FileNotFoundError('Missing PDF.js component: '+name)
    dst=OUT/f'ResearchReader-{VERSION}-{key}.zip'
    with ZipFile(dst,'w') as z:
        with tarfile.open(arc) as t:
            for entry in t:
                if not entry.name.startswith('python/') or '..' in entry.name.split('/'):
                    if entry.isdir():continue
                    raise ValueError('Archive path')
                if entry.issym():
                    put(z,base+entry.name,entry.linkname,0o777,True)
                elif entry.isfile() or entry.islnk():
                    put(z,base+entry.name,t.extractfile(entry).read(),entry.mode&0o777)
        packages=base+'python/'+('Lib/site-packages/' if system else 'lib/python3.12/site-packages/')
        for filename,sha in LOCK[key].items():
            wheel=root/'wheels'/filename
            if hashlib.sha256(wheel.read_bytes()).hexdigest()!=sha:
                raise ValueError('Dependency changed '+filename)
            with ZipFile(wheel) as dep:
                for member in dep.infolist():
                    path=member.filename
                    if member.is_dir():continue
                    if '.data/' in path:
                        kind,_,path=path.split('.data/',1)[1].partition('/')
                        if kind not in ('purelib','platlib'):continue
                    put(z,packages+path,dep.read(member),0o755 if path.endswith(('.so','.dylib','.pyd','.dll')) else 0o644)
        for name in ['reader','static','docs','README.md','LICENSE','THIRD_PARTY.md','requirements.txt','launch.pyw','standalone.flag']:
            f=BASE/name
            for p in sorted(f.rglob('*')) if f.is_dir() else [f]:
                if p.is_dir() or '__pycache__' in p.parts or p.suffix=='.pyc':continue
                if p.suffix.lower() in {'.csv','.db','.sqlite3','.pdf','.log','.lnk','.env'} or p.is_symlink():
                    raise ValueError('Unexpected file '+str(p))
                put(z,base+'app/'+p.relative_to(BASE).as_posix(),p.read_bytes())
        if system:
            put(z,base+'Install.cmd','@echo off\r\ncd /d "%~dp0"\r\n"python\\python.exe" -E -s -B -X utf8 "install.py"\r\nif errorlevel 1 pause\r\n')
            put(z,base+'install.py',(BASE/'packaging/install.py').read_bytes())
            put(z,base+'Start.cmd','@echo off\r\ncd /d "%~dp0"\r\nstart "" "python\\pythonw.exe" -E -s -B -X utf8 "app\\launch.pyw"\r\n')
        else:
            props=dict(CFBundleName='ResearchReader',CFBundleDisplayName='科研文献管理',
                       CFBundleIdentifier='io.github.crazzy-rabbit.researchreader',
                       CFBundleVersion=VERSION,CFBundleShortVersionString=VERSION,
                       CFBundlePackageType='APPL',CFBundleInfoDictionaryVersion='6.0',
                       LSMinimumSystemVersion='14.0',CFBundleIconFile='Journal.icns',
                       CFBundleExecutable='ResearchReader',NSHighResolutionCapable=True)
            put(z,'ResearchReader.app/Contents/Info.plist',plistlib.dumps(props))
            put(z,'ResearchReader.app/Contents/MacOS/ResearchReader',
                '#!/bin/sh\nset -eu\ncd "$(dirname "$0")/../Resources"\nexec "$PWD/python/bin/python3.12" -E -s -B -X utf8 "$PWD/app/launch.pyw"\n',0o755)
            icon=BytesIO()
            Image.open(BASE/'static/journal.ico').save(icon,format='ICNS')
            put(z,base+'Journal.icns',icon.getvalue())
    print(key,dst.stat().st_size,hashlib.sha256(dst.read_bytes()).hexdigest(),flush=True)

if __name__=='__main__':
    OUT.mkdir(exist_ok=True)
    for k in (sys.argv[1:] or TARGETS):
        bundle(k)
