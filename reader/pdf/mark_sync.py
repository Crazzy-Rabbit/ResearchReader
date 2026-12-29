"""Synchronize standard markup while retaining the immutable archived document and stable ID."""
from datetime import datetime
import json
import logging
import os
from pathlib import Path
import shutil
import tempfile
import threading
import uuid

from flask import request, jsonify, send_file
from reader import storage as s
from reader.pdf import native,mark_history
from reader.library import folders
from reader.library.versions import local_file

gate=threading.RLock()
serial=0


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS pdf_sources(
        digest TEXT PRIMARY KEY, actual TEXT, stamp TEXT DEFAULT '', error TEXT DEFAULT '')""")
    db.execute("""CREATE TABLE IF NOT EXISTS pdf_native_links(
        digest TEXT, mark INTEGER PRIMARY KEY, ident TEXT, pending INTEGER DEFAULT 0,
        UNIQUE(digest,ident))""")
    db.execute("""CREATE TABLE IF NOT EXISTS pdf_actions(
        id INTEGER PRIMARY KEY AUTOINCREMENT,digest TEXT,mark INTEGER,prev TEXT,next TEXT,
        undone INTEGER DEFAULT 0)""")
    db.execute('CREATE INDEX IF NOT EXISTS pdf_action_stack ON pdf_actions(digest,undone,id)')


    mark_history.init(db)


def enabled():
    return (s.DATA/'write-annotations').is_file()


def owner(db,sha):
    f=db.execute("""SELECT f.* FROM papers f JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
                 WHERE f.digest=? AND f.trashed='' AND p.trashed=''""",(sha,)).fetchone()
    return dict(f) if f and f['pdf'] and Path(f['pdf']).name==f['pdf'] else None


def target(f,roots=None):
    """Only a verified source under a configured root may be modified."""
    if roots is None: roots=[Path(x['path']) for x in folders.config()['roots']]
    for raw in f['source'].splitlines():
        p=Path(raw)
        if p.is_absolute() and any(p.is_relative_to(r) and '..' not in p.parts for r in roots):
            if local_file(p) and p.resolve()==p and p.is_file():
                return p,True
    return s.DATA/'annotated'/(str(f['id'])+'-'+f['digest'][:12]+'.pdf'),False


def stat(path):
    q=path.stat()
    return f'{q.st_mtime_ns}-{q.st_size}-{q.st_ino}'


def snapshot(db,i):
    row=db.execute("""SELECT m.*,t.topic,a.solved_at FROM pdf_marks m LEFT JOIN mark_topics t
        ON t.mark=m.id LEFT JOIN solved_marks a ON a.mark=m.id WHERE m.id=?""",(i,)).fetchone()
    return dict(row) if row else None


def pending(db,i,sha):
    db.execute("""INSERT INTO pdf_native_links(digest,mark,ident,pending) VALUES(?,?,?,1)
        ON CONFLICT(mark) DO UPDATE SET pending=1""",(sha,i,'rr-'+uuid.uuid4().hex))


def log(db,i,sha,previous,batch=None,kind=''):
    db.execute("DELETE FROM pdf_actions WHERE digest=? AND undone=1",(sha,))
    current=snapshot(db,i)
    action=db.execute("INSERT INTO pdf_actions(digest,mark,prev,next) VALUES(?,?,?,?)",
               (sha,i,json.dumps(previous,ensure_ascii=False),json.dumps(current,ensure_ascii=False))).lastrowid
    mark_history.record(db,sha,i,previous,current,kind,batch,action)
    mark_history.trim(db,sha)
    pending(db,i,sha)


def undo(db,sha,redo=False):
    group=uuid.uuid4().hex
    for row in mark_history.group(db,sha,redo):
        expected=json.loads(row['prev' if redo else 'next'])
        saved=json.loads(row['next' if redo else 'prev'])
        i=row['mark']
        cur=snapshot(db,i)
        if bool(cur)!=bool(expected) or cur and any(cur[k]!=expected[k] for k in mark_history.KEYS):
            raise s.Conflict('这条批注已更改，未覆盖其他操作。')
        replace_mark(db,sha,i,cur,saved,row['id'])
        db.execute('UPDATE pdf_actions SET undone=? WHERE id=?',(int(not redo),row['id']))
        mark_history.record(db,sha,i,cur,snapshot(db,i),'重做' if redo else '撤销',group)
        pending(db,i,sha)


def replace_mark(db,sha,i,cur,saved,seq):
    keys=mark_history.KEYS
    db.execute('DELETE FROM pdf_marks WHERE id=? AND digest=?',(i,sha))
    if saved:
        rev=max(cur['rev'] if cur else 0,saved['rev'],seq)+1
        db.execute('INSERT INTO pdf_marks(id,digest,style,page,tint,rects,note,quote,rev) VALUES(?,?,?,?,?,?,?,?,?)',
                   [i,*[saved[k] for k in keys],rev])
        if saved['topic']:db.execute('INSERT OR REPLACE INTO mark_topics VALUES(?,?)',(i,saved['topic']))
        if saved['solved_at']:db.execute('INSERT OR REPLACE INTO solved_marks VALUES(?,?)',(i,saved['solved_at']))
def text_of(archive,entry):
    if entry['style']=='line':return ''
    try:
        from reader.pdf import engine as pdfengine
        with pdfengine.open(archive) as doc:
            page=doc[entry['page']-1]
            dims=(page.rect.width,page.rect.height)*2
            layer=page.get_textpage()
            words=[]
            for box in entry['rects']:
                area=pdfengine.Rect([c*d for c,d in zip(box,dims)])*page.derotation_matrix
                words.append(page.get_textbox(area,textpage=layer).strip())
            return ' '.join(words)[:100000]
    except Exception:
        return ''


def import_items(db,sha,archive,items):
    links={r['ident']:r for r in db.execute('SELECT * FROM pdf_native_links WHERE digest=?',(sha,))}
    changed=False
    for key,m in items.items():
        link=links.get(key)
        if link and link['pending']:continue
        old=snapshot(db,link['mark']) if link else None
        rects=json.dumps(m['rects'],separators=(',',':'))
        coords=bool(old and old['page']==m['page'] and old['style']==m['style'] and
                    len(json.loads(old['rects']))==len(m['rects']) and all(
                        abs(a-b)<.00005 for p,q in zip(json.loads(old['rects']),m['rects']) for a,b in zip(p,q)))
        if coords and all(m[k]==old[k] for k in ('note','tint')):continue
        quote=old['quote'] if coords else text_of(archive,m)
        vals=(m['page'],m['style'],m['tint'],rects,quote,m['note'])
        if old:
            db.execute('UPDATE pdf_marks SET page=?,style=?,tint=?,rects=?,quote=?,note=?,rev=rev+1 WHERE id=?',
                       (*vals,old['id']))
            i=old['id']
            mark_history.invalidate(db,i)
        else:
            i=db.execute('INSERT INTO pdf_marks(digest,page,style,tint,rects,quote,note) VALUES(?,?,?,?,?,?,?)',
                         (sha,*vals)).lastrowid
            db.execute('INSERT OR REPLACE INTO pdf_native_links(digest,mark,ident) VALUES(?,?,?)',(sha,i,key))
        mark_history.record(db,sha,i,old,snapshot(db,i),'外部修改' if old else '从 PDF 读入')
        changed=True
    for key,link in links.items():
        if key not in items and not link['pending']:
            i=link['mark']
            prev=snapshot(db,i)
            if db.execute('DELETE FROM pdf_marks WHERE id=? AND digest=?',(i,sha)).rowcount:
                mark_history.invalidate(db,i)
                mark_history.record(db,sha,i,prev,None,'外部删除')
                changed=True
            db.execute('DELETE FROM pdf_native_links WHERE mark=?',(i,))
    return changed


def backup_file(path,sha,actual):
    root=s.DATA/'annotation-backups'/sha[:24]
    root.mkdir(parents=True,exist_ok=True)
    # Preserve the first state of each day plus the exact state before the most recent edit.
    daily=root/(datetime.now().strftime('%Y%m%d')+'.pdf')
    prior=root/'last.pdf'
    if not daily.exists():
        s.copy_verified(path,daily,actual)
    s.copy_verified(path,prior,actual)


def write_file(path,src,sha,actual,changes):
    path.parent.mkdir(parents=True,exist_ok=True)
    before=stat(src)
    tmp=None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent,prefix='.rr-',suffix='.part',delete=False) as out:
            tmp=Path(out.name)
        native.write(src,tmp,changes)
        backup_file(src,sha,actual)
        updated=s.digest(tmp)
        shutil.copymode(src,tmp)
        if (src!=path and path.exists()) or stat(src)!=before or s.digest(src)!=actual:
            raise ValueError('保存期间文件发生了变化。')
        os.replace(tmp,path)
        return updated
    finally:
        if tmp:tmp.unlink(missing_ok=True)


def state(db,sha):
    row=db.execute('SELECT * FROM pdf_sources WHERE digest=?',(sha,)).fetchone()
    return dict(row) if row else dict(actual=sha,stamp='',error='')


def report(sha):
    with s.connect() as db:
        record=owner(db,sha)
        if not record:raise ValueError('当前文件不可用。')
        info=state(db,sha)
        path,source=target(record)
        count=db.execute('SELECT COUNT(*) FROM pdf_native_links WHERE digest=? AND pending=1',(sha,)).fetchone()[0]
        return dict(enabled=enabled(),error=info['error'],name=path.name,source=source,pending=count,
                    available=path.is_file(),serial=serial)


def reconcile(sha,*,force=False,allow_version=False,merge=False):
    """Read saved external changes first, process a durable local queue, never blindly overwrite."""
    global serial
    if len(sha)!=64:return
    with gate:
        with s.connect() as db:
            f=owner(db,sha)
            if not f:return
            info=state(db,sha)
            actions=list(db.execute('SELECT * FROM pdf_native_links WHERE digest=? AND pending=1',(sha,)))
        archive=s.PDF/f['pdf']
        path,source=target(f)
        src=path if path.is_file() else archive
        if not src.is_file():return
        try:
            when=stat(src)
            if not force and when==info['stamp'] and (not actions or not enabled()):return
            actual=s.digest(src)
            seen=bool(info['stamp'])
            different=actual!=info['actual']
            if src==archive and different and seen:
                raise ValueError('原同步文件已离线，请恢复原路径后再同步。')
            if different and actual!=sha and native.signature(src)!=native.signature(archive):
                if allow_version and source and not actions:
                    from reader.library.watch import keep_revision
                    keep_revision(f,src,actual)
                    serial+=1
                    return
                raise ValueError('检测到正文变化。旧版本已保留，请同步后核对新版本。')
            changed=False
            if different and actions and seen and not merge:
                raise ValueError('PDF 和库内批注均已变动，保留两份修改。请检查后选择合并外部批注。')
            if different or not seen:
                incoming=native.marks(src)
                if when!=stat(src):raise ValueError('文件正在保存，请稍后刷新。')
                with s.connect() as db:
                    changed=import_items(db,sha,archive,incoming)
                    if changed and (seen or actual!=sha):
                        from reader.library import changes as events
                        events.add(db,sha,'external',src.name)
            if actions and enabled():
                edits={}
                with s.connect() as db:
                    for a in actions:
                        row=snapshot(db,a['mark'])
                        if row:row['rects']=json.loads(row['rects'])
                        edits[a['ident']]=row
                actual=write_file(path,src,sha,actual,edits)
                when=stat(path)
                changed=True
            with s.connect() as db:
                if actions and enabled():
                    db.executemany('UPDATE pdf_native_links SET pending=0 WHERE mark=?',[(x['mark'],) for x in actions])
                db.execute('INSERT OR REPLACE INTO pdf_sources(digest,actual,stamp) VALUES(?,?,?)',(sha,actual,when))
            if changed or info['error']:serial+=1
        except Exception as e:
            logging.warning('PDF sync %s: %s',sha[:8],type(e).__name__)
            message=str(e) if type(e) is ValueError else '文件可能被占用、加密、损坏或不可写，请关闭占用程序后重试。'
            if info['error']!=message:
                with s.connect() as db:
                    db.execute('INSERT OR REPLACE INTO pdf_sources VALUES(?,?,?,?)',(sha,info['actual'],info['stamp'],message))
                serial+=1


def register(app):
    @app.post('/api/pdf-sync')
    def controls():
        global serial
        body=request.get_json()
        op=body.get('op')
        sha=body.get('digest','')
        with gate:
            if op=='restore':
                with s.connect() as db:
                    s.check_epoch(db,body)
                    if body.get('confirm') is not True or not owner(db,sha):raise ValueError('请确认恢复。')
                reconcile(sha,force=True)
            with s.connect() as db:
                if op=='restore':db.execute('BEGIN IMMEDIATE')
                s.check_epoch(db,body)
                if op=='enable':
                    flag=s.DATA/'write-annotations'
                    if body.get('enabled') is True:flag.touch()
                    else:flag.unlink(missing_ok=True)
                    serial+=1
                    return jsonify(enabled=enabled())
                f=owner(db,sha)
                if not f:raise ValueError('请选择已归档的 PDF。')
                if op=='timeline':
                    return jsonify(mark_history.timeline(db,sha,body.get('before')))
                if op=='restore':
                    mark_history.restore(db,sha,body)
                    serial+=1
                elif op=='backup':
                    root=s.DATA/'annotation-backups'/sha[:24]
                    if not root.is_dir():raise ValueError('该文件还没有写入前备份。')
                    s.open_folder(root)
                elif op=='locate':
                    p,_=target(f)
                    if not p.exists():raise ValueError('尚未生成带批注的本地 PDF。')
                    s.open_folder(p.parent)
                elif op=='export':
                    for row in db.execute('SELECT id FROM pdf_marks WHERE digest=?',(sha,)):
                        pending(db,row[0],sha)
                elif op not in ('status','refresh','merge'):raise ValueError('无效同步操作。')
            if op in ('refresh','export','merge','restore'):reconcile(sha,force=True,merge=op=='merge')
            return jsonify(report(sha))

    @app.get('/api/annotated/<int:num>')
    def download(num):
        with s.connect() as db:
            row=db.execute("SELECT digest FROM papers WHERE id=? AND trashed='' AND pdf!=''",(num,)).fetchone()
            f=owner(db,row[0]) if row else None
            actual=state(db,row[0])['actual'] if f else None
        if not f:raise ValueError('未找到对应的 PDF。')
        path,_=target(f)
        if not path.is_file() or s.digest(path)!=actual:path=s.PDF/f['pdf']
        return send_file(path,mimetype='application/pdf',conditional=True)
