"""Local-only full-text search, excerpts, supporting files and pair notes."""
import hashlib
import json
import re
import sqlite3
import subprocess
import sys
import threading
from io import BytesIO
from pathlib import Path
from flask import request,jsonify,send_file
from reader import storage as s
from reader.pdf import pdf_index

lock=threading.Lock()
worker=None
queued_worker=None
extensions={'.doc','.docx','.xls','.xlsx','.ppt','.pptx','.zip','.csv','.tsv','.txt','.png','.jpeg','.jpg','.odt','.ods','.rtf','.gz','.rar','.7z'}


def init(db):
    columns={r[1] for r in db.execute("PRAGMA table_info(papers)")}
    if 'rich_notes' not in columns:
        db.execute("ALTER TABLE papers ADD COLUMN rich_notes TEXT NOT NULL DEFAULT '{}'")
    if 'template' not in columns:
        db.execute("ALTER TABLE papers ADD COLUMN template TEXT NOT NULL DEFAULT '{}'")
    if 'edition_name' not in columns:
        db.execute("ALTER TABLE papers ADD COLUMN edition_name TEXT NOT NULL DEFAULT ''")
    db.execute("CREATE TABLE IF NOT EXISTS pair_notes(a INTEGER,b INTEGER,note TEXT,tick INTEGER, PRIMARY KEY(a,b))")
    if 'formatting' not in {r[1] for r in db.execute("PRAGMA table_info(pair_notes)")}:
        db.execute("ALTER TABLE pair_notes ADD COLUMN formatting TEXT NOT NULL DEFAULT '[]'")
    db.execute("CREATE TABLE IF NOT EXISTS clip_tags(paper INTEGER,source TEXT,tag TEXT, PRIMARY KEY(paper,source))")
    db.execute("""CREATE TABLE IF NOT EXISTS extra_files(id INTEGER PRIMARY KEY AUTOINCREMENT,paper INTEGER,
               name TEXT,sha TEXT,content BLOB, UNIQUE(paper,sha))""")
    db.execute("CREATE TABLE IF NOT EXISTS viewed_articles(ref TEXT PRIMARY KEY)")


def cache():
    return s.DATA/'search.sqlite3'


def index_status():
    with s.connect() as db:
        existing={r[0] for r in db.execute("SELECT digest FROM papers WHERE digest!=''")}
    ready=pages=empty=classified=0
    if cache().exists():
        try:
            db=sqlite3.connect(cache().as_uri()+'?mode=ro',uri=True)
            for sha,count,n in db.execute('SELECT * FROM indexed'):
                if sha in existing:
                    ready+=1
                    pages+=n
                    empty+=not n
            classified=sum(1 for sha, in db.execute('SELECT sha FROM passage_files WHERE version=1') if sha in existing)
        except sqlite3.Error:
            pass
        finally:
            if 'db' in locals():
                db.close()
    return dict(total=len(existing),indexed=ready,pages=pages,empty=empty,classified=classified,
                busy=worker is not None and worker.poll() is None)


def follow_index(prior,data):
    # A second import can arrive after the subprocess has already taken its snapshot.
    prior.wait()
    if s.DATA==data and worker is prior:
        ensure_index()


def ensure_index(force=False):
    global worker,queued_worker
    with lock:
        info=index_status()
        if info['busy']:
            if queued_worker is not worker:
                queued_worker=worker
                threading.Thread(target=follow_index,args=(worker,s.DATA),daemon=True).start()
            return
        if not force and info['total']<=info['classified']:
            return
        with (s.DATA/'index.log').open('ab') as log:
            worker=subprocess.Popen([sys.executable,'-B','-X','utf8','-m','reader.pdf.pdf_index',str(s.DATA),str(cache())],
                cwd=s.ROOT,stdin=subprocess.DEVNULL,stdout=log,stderr=log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))


def library_search(b):
    from reader.pdf import findtext
    return findtext.search(b,cache())


def register(app):
    @app.get('/api/index-status')
    def index_info():
        return jsonify(index_status())

    @app.post('/api/index-refresh')
    def index_again():
        ensure_index(True)
        return jsonify(index_status())

    @app.post('/api/fulltext')
    def search_pages():
        return jsonify(library_search(request.get_json()))

    @app.route('/api/compare/<int:left>/<int:right>',methods=['GET','POST'])
    def compare_note(left,right):
        pair=sorted([left,right])
        with s.connect() as db:
            s.paper(db,left)
            s.paper(db,right)
            if request.method=='POST':
                b=request.get_json()
                s.check_epoch(db,b)
                from reader.knowledge import writing
                rich=writing.clean_ops(b.get('rich',[]),str(b['note']))
                db.execute("""INSERT INTO pair_notes(a,b,note,tick,formatting) VALUES(?,?,?,?,?) ON CONFLICT(a,b) DO UPDATE SET
                 note=excluded.note,tick=excluded.tick,formatting=excluded.formatting WHERE excluded.tick>pair_notes.tick""",
                 (*pair,str(b['note']),int(b['tick']),json.dumps(rich,ensure_ascii=False)))
            r=db.execute("SELECT note,tick,formatting FROM pair_notes WHERE a=? AND b=?",pair).fetchone()
            return jsonify(note=r['note'],tick=r['tick'],rich=json.loads(r['formatting'])) if r else jsonify(note='',tick=0,rich=[])

    @app.route('/api/excerpts',methods=['GET','POST'])
    def excerpts():
        with s.connect() as db:
            if request.method=='POST':
                b=request.get_json()
                s.check_epoch(db,b)
                s.paper(db,int(b['id']))
                db.execute('INSERT OR REPLACE INTO clip_tags VALUES(?,?,?)',(int(b['id']),b['source'][:160],b['tag'][:50]))
                return jsonify(ok=True)
            return jsonify(marks=[dict(x) for x in db.execute("""SELECT m.id,m.digest,m.page,m.style,m.tint,m.quote,m.note,m.rects,
                  coalesce(p.parent_id,p.id) paper,p.kind,p.edition_name FROM pdf_marks m JOIN papers p ON p.digest=m.digest""")],
                labels={str(n)+':'+k:t for n,k,t in db.execute("SELECT * FROM clip_tags")},
                pairs=[dict(a=r['a'],b=r['b'],note=r['note'],rich=json.loads(r['formatting'])) for r in db.execute("SELECT * FROM pair_notes WHERE note!=''")])

    @app.route('/api/files/<int:num>',methods=['GET','POST'])
    def extra_files(num):
        with s.connect() as db:
            s.paper(db,num)
            if request.method=='POST':
                s.check_epoch(db,request.form)
                f=request.files['file']
                name=Path(f.filename).name
                if Path(name).suffix.lower() not in extensions:
                    raise ValueError('请选择 Office、表格、图片、文本或压缩包')
                content=f.read(100*1024*1024+1)
                if not content or len(content)>100*1024*1024:
                    raise ValueError('附件为空或超过 100 MB')
                sha=hashlib.sha256(content).hexdigest()
                db.execute('INSERT OR IGNORE INTO extra_files(paper,name,sha,content) VALUES(?,?,?,?)',(num,name,sha,content))
            return jsonify([dict(r) for r in db.execute('SELECT id,name,length(content) AS size FROM extra_files WHERE paper=?',(num,))])

    @app.get('/api/file/<int:num>')
    def read_extra(num):
        with s.connect() as db:
            r=db.execute('SELECT * FROM extra_files WHERE id=?',(num,)).fetchone()
            if not r:
                raise ValueError('没有找到附件')
            s.paper(db,r['paper'])
            return send_file(BytesIO(r['content']),download_name=r['name'],as_attachment=True,mimetype='application/octet-stream')

    @app.post('/api/edition/<int:num>')
    def edition(num):
        b=request.get_json()
        with s.connect() as db:
            s.check_epoch(db,b)
            s.paper(db,num)
            db.execute("UPDATE papers SET edition_name=? WHERE id=? AND (id=? OR parent_id=?)",
                (str(b['name']).strip()[:65],b['file'],num,num))
            return jsonify(s.paper(db,num))
