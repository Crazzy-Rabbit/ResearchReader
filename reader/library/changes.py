"""Reviewable events from local PDF synchronization. Nothing is removed from the library."""
from pathlib import Path
import re
from flask import jsonify,request
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS file_changes(
        id INTEGER PRIMARY KEY, stamp TEXT NOT NULL, digest TEXT NOT NULL,
        kind TEXT NOT NULL, note TEXT NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0)""")
    db.execute('CREATE INDEX IF NOT EXISTS changes_unseen ON file_changes(reviewed,id)')


def count(db):
    return db.execute('SELECT count(*) FROM file_changes WHERE reviewed=0').fetchone()[0]


def add(db,digest,kind,note=''):
    db.execute('INSERT INTO file_changes(stamp,digest,kind,note) VALUES(?,?,?,?)',
               (s.now_stamp(),digest,kind,str(note)[:700]))


def received(db,imported):
    if not imported:return
    seen={}
    keys=set(imported)
    for p in db.execute("SELECT id,digest,title,source,parent_id FROM papers WHERE trashed='' ORDER BY id"):
        name=Path(p['source'].split('\n')[0]).name
        title=re.sub(r'[\W_]+','',p['title'].casefold())
        if p['digest'] in keys:
            add(db,p['digest'],'attachment' if p['parent_id'] else 'new',name)
            if len(title)>=15 and title in seen and not p['parent_id']:
                add(db,p['digest'],'similar',f"题名与 L{seen[title]:03d} 相同，文件内容不同。")
        if not p['parent_id'] and title:seen.setdefault(title,p['id'])


def register(app):
    @app.post('/api/file-changes')
    def file_change_events():
        b=request.get_json()
        with s.connect() as db:
            if b.get('review'):db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            through=b.get('review')
            kind=b.get('kind','')
            if not isinstance(kind,str):raise ValueError('请选择变动类型。')
            if through:
                if type(through)!=int or through<=0:raise ValueError('无效记录。')
                if b.get('one'):db.execute('UPDATE file_changes SET reviewed=1 WHERE id=?',(through,))
                else:db.execute("UPDATE file_changes SET reviewed=1 WHERE id<=? AND (?='' OR kind=?)",(through,kind,kind))
            before=b.get('before',0)
            if type(before)!=int or before<0:raise ValueError('无效位置。')
            result=db.execute("""SELECT c.*,f.id AS file,coalesce(f.parent_id,f.id) AS paper,
                         f.title, f.kind AS role FROM file_changes c
                         LEFT JOIN papers f ON f.digest=c.digest AND f.trashed=''
                         WHERE (?=0 OR c.id<?) AND (?='' OR c.kind=?) AND (?=0 OR c.reviewed=0)
                         ORDER BY c.id DESC LIMIT 81""",(before,before,kind,kind,int(bool(b.get('unseen'))))).fetchall()
            return jsonify(rows=[dict(r) for r in result[:80]],more=len(result)>80,pending=count(db))
