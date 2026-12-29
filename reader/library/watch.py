"""Watch selected local folders; never remove records when a disk is disconnected."""
import logging
from pathlib import Path
import threading
import time
from flask import jsonify,request
from reader import storage as s
from reader.library import folders
from reader.pdf import mark_sync as mirror

wakeup=threading.Event()
index_lock=threading.Lock()
library_serial=0
message=''
reread=False


def keep_revision(f,path,sha):
    """Archive a new edition alongside the prior one. Prior marks and reading positions stay put."""
    global library_serial,message
    from reader.library.import_library import metadata
    title,journal=metadata(path,{})
    with s.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        old=mirror.owner(db,f['digest'])
        if not old or str(path) not in old['source'].splitlines():
            raise ValueError('原文位置已变化，请重新同步。')
        if db.execute('SELECT 1 FROM papers WHERE digest=?',(sha,)).fetchone():
            raise ValueError('修改后的内容已在库中，请核对重复与版本。')
        root=f['parent_id'] or f['id']
        stamp=s.now_stamp()
        name='外部更新 '+stamp[:16]
        new=db.execute("""INSERT INTO papers(title,journal,category,source,digest,parent_id,kind,edition_name,added_at)
            VALUES(?,?,?,?,?,?,?,?,?)""",(title or f['title'],journal,f['category'],str(path),sha,
            root,'其他版本' if not f['parent_id'] else f['kind'],name,stamp)).lastrowid
        pdf=s.filename(new,dict(title=title or path.stem,journal=journal),sha)
        s.copy_verified(path,s.PDF/pdf,sha)
        db.execute('UPDATE papers SET pdf=? WHERE id=?',(pdf,new))
        sources=[x for x in old['source'].splitlines() if x!=str(path)]
        db.execute('UPDATE papers SET source=? WHERE id=?',('\n'.join(sources) or path.name,f['id']))
        db.execute("UPDATE pdf_sources SET error='',actual=digest,stamp='' WHERE digest=?",(f['digest'],))
        from reader.library import changes
        changes.add(db,sha,'version',path.name)
    library_serial+=1
    message=f'L{root:03d} 已保留旧版，修改后的 PDF 已加入版本与附件。'


def scan(known,unstable,*,manual=False):
    global message,library_serial
    with s.connect() as db:
        rows=[dict(r) for r in db.execute("""SELECT f.source,f.digest,f.id,v.actual,v.stamp,v.error
            FROM papers f JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
            LEFT JOIN pdf_sources v ON f.digest=v.digest WHERE f.digest!='' AND f.trashed='' AND p.trashed=''""")]
        pending={r[0] for r in db.execute('SELECT digest FROM pdf_native_links WHERE pending=1')}
    paths={Path(name) for row in rows for name in row['source'].splitlines() if Path(name).is_absolute()}
    roots=[Path(x['path']) for x in folders.config()['roots']]
    # Forget paths that were moved out, even if an unchanged file later returns.
    for key in known.keys() | unstable.keys():
        path=Path(key)
        if not path.is_file():
            known.pop(key,None)
            unstable.pop(key,None)
    incoming=False
    total=library_serial
    def stable(path,stamp):
        key=str(path)
        if manual or unstable.get(key)==stamp:return True
        unstable[key]=stamp
        return False

    for root in roots:
        if not root.is_dir():continue
        for path in folders.walk(root):
            if path not in paths:
                try:
                    stamp=mirror.stat(path)
                    if known.get(str(path))!=stamp and stable(path,stamp):
                        incoming=True
                        known[str(path)]=stamp
                except OSError:continue
    if incoming:
        report=folders.sync_all()
        if report['errors']:
            for k in list(known):
                if Path(k).name in report['errors']:known.pop(k,None)
        if report['files'] or report['moved'] or report['duplicates']:
            library_serial+=1
            message=f"已同步 {report['files']} 份新 PDF，更新 {report['moved']} 个位置。"
        elif report['errors']:message='有文件尚未导入，请检查同步目录。'
    for row in rows:
        sha=row['digest']
        try:
            path,origin=mirror.target(row,roots)
            if not path.is_file():continue
            stamp=mirror.stat(path)
            retry=sha in pending and mirror.enabled()
            if not retry and not manual and (stamp==row['stamp'] or known.get(str(path))==stamp):continue
            if not stable(path,stamp):continue
            if not row['stamp'] and not retry and s.digest(path)==sha:
                # Native marks on unchanged, unopened documents are loaded on first use.
                known[str(path)]=stamp
                continue
            mirror.reconcile(sha,force=manual,allow_version=True)
            known[str(path)]=stamp
        except OSError:
            continue
    if total!=library_serial:
        from reader.pdf import research
        from reader import app
        if not incoming:s.backup('sync')
        app.backup_wakeup.set()
        research.ensure_index()


def run():
    global reread,message
    known,unstable={},{}
    while True:
        wakeup.wait(7)
        wakeup.clear()
        force=reread
        reread=False
        try:
            with index_lock:
                scan(known,unstable,manual=force)
        except Exception:
            logging.exception('Background PDF scan')
            message='后台同步未完成，请检查目录后手动同步。'


def register(app):
    @app.get('/api/library-watch')
    def changes():
        from reader.library import changes
        with s.connect() as db:pending=changes.count(db)
        return jsonify(library=library_serial,marks=mirror.serial,text=message,pending=pending)

    @app.post('/api/library-watch')
    def check():
        global reread
        with s.connect() as db:s.check_epoch(db,request.get_json())
        reread=True
        wakeup.set()
        return jsonify(ok=True)
