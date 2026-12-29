"""Local navigation log. No copies of selected text, PDF bytes or notes."""
import json
import sqlite3
from flask import request,jsonify
from reader import storage as s
from reader.workspace import scenes, reading_log


def init(db):
    reading_log.init(db)
    db.execute("""CREATE TABLE IF NOT EXISTS reading_trail(
       day TEXT, paper INTEGER, digest TEXT, page INTEGER, kind TEXT,
       tag TEXT, stamp TEXT NOT NULL, pos TEXT NOT NULL,
       PRIMARY KEY(day,paper,digest,page,kind,tag))""")
    db.execute("CREATE INDEX IF NOT EXISTS trail_order ON reading_trail(stamp DESC)")


def record(db,paper,digest,page,kind,tag='',position=None,scene=None):
    reading_log.record(db,paper,digest,page,kind,tag,position,scene)
    now=s.now_stamp()
    db.execute("""INSERT INTO reading_trail VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(day,paper,digest,page,kind,tag)
        DO UPDATE SET stamp=excluded.stamp,pos=excluded.pos""",
        (now[:10],paper,digest,page,kind,str(tag),now,json.dumps(position or {},separators=(',',':'))))


def sections(items):
    """Look up the section covering the saved position, when an index is present."""
    path=s.DATA/'search.sqlite3'
    if not path.is_file():return
    try:
        idx=sqlite3.connect(path.as_uri()+'?mode=ro',uri=True,timeout=.25)
        try:
            pages={}
            for e in items:
                if e['kind']!='read':continue
                k=(e['digest'],e['page'])
                if k not in pages:
                    v=idx.execute('SELECT parts FROM passage_pages WHERE sha=? AND num=?',k).fetchone()
                    pages[k]=json.loads(v[0]) if v else []
                parts=pages[k]
                if not parts:continue
                labels=[]
                for row in parts:
                    if len(row)>=3:
                        name=row[2] or row[1]
                        if name and name not in labels:labels.append(name)
                e['sections']=labels[:6]
        finally:idx.close()
    except (sqlite3.Error,ValueError,TypeError):pass


def register(app):
    @app.route('/api/trail',methods=['GET','POST'])
    def events():
        with s.connect() as db:
            if request.method=='POST':
                b=request.get_json()
                db.execute('BEGIN IMMEDIATE')
                s.check_epoch(db,b)
                try:pos=scenes.position(b['position'])
                except (KeyError,TypeError,AttributeError):raise ValueError('阅读位置无效。') from None
                if not pos or type(b.get('id')) is not int:raise ValueError('无效的文献。')
                paper=b['id']
                if not db.execute("""SELECT 1 FROM papers p JOIN papers f ON COALESCE(f.parent_id,f.id)=p.id
                   WHERE f.digest=? AND p.id=? AND f.trashed='' AND p.trashed=''""",(pos['digest'],paper)).fetchone():
                    raise ValueError('文献或附件已更换。')
                tag=b.get('figure','')
                if not isinstance(tag,str) or len(tag)>100:raise ValueError('无效的图表编号。')
                scene=None
                if b.get('scene'):
                    try:scene=scenes.tab(b['scene'])
                    except (ValueError,TypeError,KeyError,AttributeError):scene=None
                record(db,paper,pos['digest'],pos['page'],'figure' if tag else 'read',tag,pos,scene)
                return jsonify(ok=True)
            stamp=s.epoch(db)
            # Retrieve only navigation metadata; check that each PDF still belongs to its paper.
            items=[]
            for row in db.execute("""SELECT t.*,f.parent_id IS NOT NULL AS extra
                 FROM reading_trail t JOIN papers p ON p.id=t.paper
                 JOIN papers f ON f.digest=t.digest AND coalesce(f.parent_id,f.id)=p.id
                 WHERE p.trashed='' AND f.trashed='' ORDER BY stamp DESC"""):
                e=dict(row)
                e['pos']=json.loads(e['pos'])
                items.append(e)
            for row in db.execute("""SELECT a,b,MAX(saved) stamp,COUNT(*) AS n FROM note_versions
                JOIN papers ON papers.id=note_versions.a WHERE papers.trashed=''
                GROUP BY a,b,substr(saved,1,10)"""):
                items.append(dict(paper=row['a'],other=row['b'],kind='note',stamp=row['stamp'],
                    day=row['stamp'][:10],extra=row['a']==row['b'],count=row['n']))
        sections(items)
        return jsonify(epoch=stamp,items=sorted(items,key=lambda x:x['stamp'],reverse=True))
