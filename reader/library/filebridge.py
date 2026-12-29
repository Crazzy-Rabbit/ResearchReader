"""Local PDF handoff. File paths come only from Explorer or the managed database."""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import uuid

from flask import request, jsonify, send_file
from reader import storage as s
from reader.pdf.crossref import scan_lock


def checked_path(raw):
    path = Path(raw)
    def allowed(p):
        if not p.is_absolute() or p.suffix.lower() != '.pdf':
            return False
        if os.name != 'nt':
            return True
        return bool(re.fullmatch(r'[A-Za-z]:', p.drive) and ':' not in str(p)[2:]
                    and ctypes.windll.kernel32.GetDriveTypeW(p.anchor) in (2,3,5,6))
    # Reject UNC, URL, mapped network drives, alternate streams and redirected paths.
    if not allowed(path):
        raise ValueError('请选择本机磁盘上的 PDF 文件。')
    try:
        actual = path.resolve(strict=True)
        if allowed(actual) and actual.is_file():
            return actual
    except (ValueError,OSError,RuntimeError):
        pass
    raise ValueError('原始 PDF 不在此位置。请检查文件是否移动，或重新同步文献。')


def pdf_hash(stream):
    if b'%PDF-' not in stream.read(1024):
        raise ValueError('无法识别该 PDF。')
    stream.seek(0)
    sha = hashlib.file_digest(stream, 'sha256').hexdigest()
    stream.seek(0)
    return sha


def enqueue(raw):
    """Only called from the local native launcher, never exposed as an HTTP method."""
    path = checked_path(raw)
    with path.open('rb') as f:
        sha = pdf_hash(f)
    directory = s.DATA / 'handoff'
    directory.mkdir(exist_ok=True)
    key = uuid.uuid4().hex
    tmp = directory / (key+'.tmp')
    try:
        tmp.write_text(json.dumps(dict(path=str(path),digest=sha)),encoding='utf-8')
        tmp.replace(directory / (key+'.new'))
    finally:
        tmp.unlink(missing_ok=True)
    return key


def activate():
    """Bring the existing standalone app out of the taskbar when possible."""
    if os.name!='nt':
        return False
    from ctypes import wintypes
    ui = ctypes.windll.user32
    ui.FindWindowW.argtypes=[wintypes.LPCWSTR,wintypes.LPCWSTR]
    ui.FindWindowW.restype=wintypes.HWND
    win = ui.FindWindowW('Chrome_WidgetWin_1','科研文献管理')
    if not win:
        return False
    handle = wintypes.HWND(win)
    if ui.IsIconic(handle):
        ui.ShowWindow(handle,9)
    ui.SetForegroundWindow(handle)
    return True


def lookup(db,sha):
    row=db.execute("""SELECT f.id, p.id AS paper, p.trashed FROM papers f
        JOIN papers p ON p.id=coalesce(f.parent_id,f.id) LEFT JOIN pdf_sources v ON v.digest=f.digest
        WHERE f.digest=? OR v.actual=? ORDER BY f.digest=? DESC LIMIT 1""",(sha,sha,sha)).fetchone()
    if not row:
        return None
    if row['trashed']:
        raise ValueError('这份 PDF 已存在于回收站。请先恢复对应文献。')
    return dict(id=row['paper'],file=row['id'],digest=sha)


def next_file():
    directory = s.DATA/'handoff'
    if not directory.is_dir():
        return {}
    # Atomic ticket claim makes this work with more than one app window.
    with s.LOCK:
        files=[]
        for f in directory.iterdir():
            if not re.fullmatch(r'[a-f0-9]{32}\.(new|ready|tmp)',f.name):
                continue
            try:
                t=f.stat().st_mtime
            except FileNotFoundError:
                continue
            if time.time()-t>600:
                f.unlink(missing_ok=True)
            elif f.suffix=='.new':
                files.append((t,f))
        if not files:
            return {}
        f=min(files)[1]
        ticket=f.with_suffix('.ready')
        f.replace(ticket)
        data=json.loads(ticket.read_text(encoding='utf-8'))
        with s.connect() as db:
            try:
                result=lookup(db,data['digest'])
            except ValueError:
                ticket.unlink(missing_ok=True)
                raise
            if result:
                ticket.unlink(missing_ok=True)
                return dict(result,epoch=s.epoch(db))
            return dict(ticket=ticket.stem,name=Path(data['path']).name,epoch=s.epoch(db))


def add_pdf(path,name,sha,source,epoch):
    from reader.library.import_library import metadata
    from reader.library import inbox
    from reader.pdf import research
    try:
        with scan_lock:
            title,journal=metadata(path,{})
    except Exception as err:
        raise ValueError('无法读取 PDF，请检查是否已损坏或受密码保护。') from err
    if not title or title==path.stem:
        title=Path(name).stem
    with s.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        s.check_epoch(db,{'epoch':epoch})
        found=lookup(db,sha)
        if found:
            return dict(found,epoch=epoch)
        stamp=s.now_stamp()
        category,tags=s.catalog.classify(title,sha,source,'','')
        num=db.execute("""INSERT INTO papers(title,journal,category,tags,source,digest,added_at)
            VALUES (?,?,?,?,?,?,?)""",(title,journal,category,tags,source,sha,stamp)).lastrowid
        filename=s.filename(num,dict(title=title,journal=journal),sha)
        s.copy_verified(path,s.PDF/filename,sha)
        db.execute("UPDATE papers SET pdf=? WHERE id=?",(filename,num))
        inbox.received(db,[sha],stamp)
        record=s.paper(db,num)
    result=dict(id=num,file=num,digest=sha,epoch=epoch,created=True,record=record)
    try:
        research.ensure_index()
    except OSError:
        result['warning']='已加入文献库。全文索引暂时未能启动，可稍后重新检查。'
    return result


def take_ticket(body, keep=False):
    key=body.get('ticket','')
    if not isinstance(key,str) or not re.fullmatch('[a-f0-9]{32}',key):
        raise ValueError('请重新选择文件。')
    f=s.DATA/'handoff'/(key+'.ready')
    with s.LOCK:
        if not f.is_file() or time.time()-f.stat().st_mtime>600:
            f.unlink(missing_ok=True)
            if body['op']=='cancel':
                return {}
            raise ValueError('打开请求已过期，请重新选择文件。')
        if keep:
            with s.connect() as db:
                s.check_epoch(db,body)
            # The launcher owns this one-use path. Renew only while the preview is open.
            data=json.loads(f.read_text(encoding='utf-8'))
            os.utime(f,None)
            return data
        try:
            data=json.loads(f.read_text(encoding='utf-8'))
        finally:
            f.unlink(missing_ok=True)
    if body['op']=='cancel':
        return {}
    path=checked_path(data['path'])
    if s.digest(path)!=data['digest']:
        raise ValueError('原始 PDF 已发生变化，请重新选择。')
    return add_pdf(path,path.name,data['digest'],str(path),body.get('epoch'))


def preview(body):
    data=take_ticket(body,keep=True)
    if body['op']=='renew':
        return jsonify(ok=True)
    path=checked_path(data['path'])
    stream=path.open('rb')
    try:
        if pdf_hash(stream)!=data['digest']:
            raise ValueError('原始 PDF 已发生变化，请重新选择。')
        # Reuse the verified open file. No PDF, path or token goes into browser history.
        result=send_file(stream,mimetype='application/pdf',conditional=False)
        result.content_length=os.fstat(stream.fileno()).st_size
        return result
    except Exception:
        stream.close()
        raise


def dropped():
    file=request.files['file']
    name=re.split(r'[\\/]',file.filename or '')[-1]
    if not re.fullmatch(r'[^<>:"|?*\x00-\x1f]+\.pdf',name,re.I):
        raise ValueError('请选择 PDF 文件。')
    sha=pdf_hash(file.stream)
    with s.connect() as db:
        s.check_epoch(db,request.form)
        found=lookup(db,sha)
        if found:
            return dict(found,epoch=s.epoch(db))
        if request.form.get('op')!='add':
            return dict(name=name,digest=sha,epoch=s.epoch(db))
    if sha!=request.form.get('digest'):
        raise ValueError('文件已发生变化，请重新拖入。')
    # Browser File objects deliberately omit full paths. Retain the display name only.
    with tempfile.TemporaryDirectory(dir=s.PENDING) as temp:
        path=Path(temp)/'input.pdf'
        file.save(path)
        return add_pdf(path,name,sha,name,request.form.get('epoch'))


def locate(body):
    i,n=body.get('file'),body.get('index')
    if type(i)!=int or type(n)!=int or n<0:
        raise ValueError('请选择实际文件。')
    with s.connect() as db:
        s.check_epoch(db,body)
        row=db.execute("""SELECT f.source,f.pdf,f.digest FROM papers f JOIN papers p
             ON p.id=coalesce(f.parent_id,f.id) WHERE f.id=? AND p.trashed=''""",(i,)).fetchone()
        if not row or row['digest']!=body.get('digest'):
            raise ValueError('文件信息已变化，请刷新页面。')
        if body.get('managed'):
            if not row['pdf'] or row['pdf']!=Path(row['pdf']).name:
                raise ValueError('没有归档副本。')
            path=checked_path(s.PDF/row['pdf'])
        else:
            sources=row['source'].splitlines()
            if n>=len(sources):
                raise ValueError('原始文件已变化，请重新同步。')
            path=checked_path(sources[n])
    if os.name!='nt':
        subprocess.Popen(['/usr/bin/open','-R',str(path)])
        return dict(ok=True)
    # No shell or URL handler, and the file itself is only selected.
    explorer=Path(os.environ['SystemRoot'])/'explorer.exe'
    subprocess.Popen([str(explorer),'/select,',str(path)])
    return dict(ok=True)


def register(app):
    @app.post('/api/file-bridge')
    def bridge():
        if 'file' in request.files:
            return jsonify(dropped())
        b=request.get_json()
        if b.get('op')=='next':
            return jsonify(next_file())
        if b.get('op')=='match':
            sha=b.get('digest')
            if not isinstance(sha,str) or not re.fullmatch('[a-f0-9]{64}',sha):
                raise ValueError('请选择有效 PDF。')
            with s.connect() as db:
                s.check_epoch(db,b)
                return jsonify(epoch=s.epoch(db),**(lookup(db,sha) or {'digest':sha}))
        if b.get('op') in ('preview','renew'):
            return preview(b)
        if b.get('op') in ('cancel','add'):
            return jsonify(take_ticket(b))
        if b.get('op')=='locate':
            return jsonify(locate(b))
        raise ValueError('未知的文献操作。')
