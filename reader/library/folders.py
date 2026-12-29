"""Per-installation folder choices. Paths stay on this machine, outside portable backups."""
import ctypes
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from flask import jsonify, request
from reader import storage as s


def config():
    file = s.DATA/'folders.json'
    if file.exists():
        return json.loads(file.read_text(encoding='utf-8-sig'))
    initial = os.environ.get('READER_REFERENCE')
    return {'roots': [{'path': initial, 'folders': False}] if initial else []}


def save(settings):
    file = s.DATA/'folders.json'
    temp = file.with_suffix('.tmp')
    temp.write_text(json.dumps(settings, ensure_ascii=False, indent=2), encoding='utf8')
    temp.replace(file)


def start_folder():
    roots = config()['roots']
    return Path(roots[0]['path']) if roots else s.DATA/'Reference'


def public():
    settings=config()
    return dict(roots=settings['roots'], skip=bool(settings.get('skip')))


def pick():
    if sys.platform=='darwin':
        cmd=['/usr/bin/osascript','-e','POSIX path of (choose folder with prompt "选择文献目录")']
    elif os.name=='nt':
        exe=Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
        cmd=[str(exe),'-NoProfile','-NonInteractive','-STA','-Command',
             "[Console]::OutputEncoding=[Text.UTF8Encoding]::new();"
             "$o=New-Object -ComObject Shell.Application;"
             "$f=$o.BrowseForFolder(0,'Choose PDF folder',81);if($f){$f.Self.Path}"]
    else:
        raise ValueError('请粘贴文件夹绝对路径。')
    try:
        res=subprocess.run(cmd,capture_output=True,timeout=240,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if res.returncode and b'-128' not in res.stderr:
            raise OSError
        return res.stdout.decode('utf-8-sig').strip()
    except (OSError,UnicodeError,subprocess.TimeoutExpired):
        raise ValueError('无法打开系统选择器，请粘贴文件夹路径。') from None


def validate(raw,items):
    raw=str(raw).strip().strip('"')
    if not raw or '\n' in raw or '\r' in raw or raw.startswith(('\\\\','//')):
        raise ValueError('请指定本机文献文件夹的完整路径。')
    path=Path(raw).expanduser()
    if os.name=='nt' and (not re.fullmatch('[a-zA-Z]:',path.drive) or
                         ctypes.windll.kernel32.GetDriveTypeW(path.anchor) not in (2,3,5,6)):
        raise ValueError('请选择本机磁盘或移动硬盘。')
    if not path.is_absolute() or not path.is_dir():
        raise ValueError('找不到这个文件夹，请检查路径和读取权限。')
    path=path.resolve()
    if path.parent==path or path==Path.home().resolve():
        raise ValueError('请选择存放文献的具体目录。')
    protected=[s.DATA,s.ROOT,s.second_drive()]
    if any(p and (path.is_relative_to(p) or p.is_relative_to(path)) for p in protected):
        raise ValueError('所选目录与应用或备份目录重叠，请另选文献目录。')
    for item in items:
        old=Path(item['path'])
        if path.is_relative_to(old) or old.is_relative_to(path):
            raise ValueError('此目录或它的上、下级目录已在同步列表中。')
    return path


def walk(root,failed=None):
    for folder,dirs,names in os.walk(root,onerror=failed):
        base=Path(folder)
        dirs[:]=[n for n in dirs if not n.startswith('.') and not (base/n).is_symlink()
                 and not (base/n).is_junction() and (base/n).resolve()!=s.DATA]
        for name in names:
            path=base/name
            if not name.startswith('.') and path.suffix.lower()=='.pdf' and not path.is_symlink() and path.is_file():
                yield path


def preview(root):
    groups={}
    errors=[]
    for p in walk(root,errors.append):
        parts=p.parent.relative_to(root).parts
        k=parts[0] if parts else root.name
        groups[k]=groups.get(k,0)+1
    if errors:
        raise ValueError('有目录无法读取，请检查访问权限或选择更具体的子目录。')
    if not groups:
        raise ValueError('未发现 PDF。请选择含有 PDF 的文件夹或其上级目录。')
    return dict(path=str(root),count=sum(groups.values()),groups=sorted(groups.items()))


def sync_all():
    from reader.library.sync_library import sync
    total=dict(papers=0,files=0,duplicates=0,moved=0,errors=[],warning='')
    with s.LOCK:
        for item in config()['roots']:
            report=sync(Path(item['path']),by_folder=item['folders'])
            for k in ('papers','files','duplicates','moved','errors'):
                total[k]+=report[k]
            if report['warning']:
                total['warning']+=report['warning']+' '
    return total


def register(app):
    @app.post('/api/folders')
    def manage():
        b=request.get_json()
        op=b.get('op')
        if op=='pick':
            return jsonify(path=pick())
        with s.LOCK:
            with s.connect() as db:
                s.check_epoch(db,b)
            current=config()
            items=current['roots']
            if op in ('preview','add'):
                path=validate(b.get('path',''),items)
                result=preview(path)
                if op=='preview':
                    return jsonify(result)
                if b.get('count')!=result['count']:
                    raise ValueError('目录内容已有变化，请重新预览。')
                items.append(dict(path=str(path),folders=b.get('folders') is True))
            elif op=='remove':
                current['roots']=[i for i in items if i['path']!=b.get('path')]
            elif op!='skip':
                raise ValueError('未知目录操作。')
            current['skip']=True
            save(current)
            return jsonify(public())
