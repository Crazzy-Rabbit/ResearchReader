"""Personal bookmarks and question flags attached to immutable local PDF digests."""
import json
import math
from flask import jsonify, request
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS page_bookmarks(
        id INTEGER PRIMARY KEY AUTOINCREMENT,digest TEXT NOT NULL,page INTEGER NOT NULL,
        title TEXT NOT NULL,position TEXT NOT NULL,rev INTEGER NOT NULL DEFAULT 1,
        UNIQUE(digest,page,title))""")
    db.execute("CREATE TABLE IF NOT EXISTS solved_marks(mark INTEGER PRIMARY KEY, solved_at TEXT NOT NULL)")
    db.execute("""CREATE TRIGGER IF NOT EXISTS clear_solved AFTER DELETE ON pdf_marks
        BEGIN DELETE FROM solved_marks WHERE mark=old.id; END""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS reset_solved AFTER UPDATE OF tint ON pdf_marks
        WHEN new.tint!=old.tint BEGIN DELETE FROM solved_marks WHERE mark=old.id; END""")


def location(data):
    page=data.get("page")
    if type(page)!=int or not 1<=page<=1000000:
        raise ValueError("页码无效，请等待文献载入完成。")
    values={}
    for key,lo,hi in [('dx',-20,20),('dy',-20,20),('zoom',0.05,5)]:
        x=data.get(key,1 if key=='zoom' else 0)
        if type(x) not in (float,int) or not math.isfinite(x) or not lo<=x<=hi:
            raise ValueError("阅读位置无效，请重新定位。")
        values[key]=x
    prefs=data.get('prefs') or {}
    if not isinstance(prefs,dict):
        raise ValueError('无效的视图设置。')
    values['prefs']={k:prefs[k] for k,opts in {
        'tone':('white','cream','night'),'columns':(1,2),'continuous':(True,False),
        'fitPage':(True,False),'columnMode':('normal','column','crop','auto'),'columnSide':range(96) if prefs.get('columnMode')=='auto' else (0,1)
    }.items() if k in prefs and prefs[k] in opts}
    return page,json.dumps(values)


def bookmarks(db,paper=0):
    rows=db.execute("""SELECT b.*,p.id paper FROM page_bookmarks b JOIN papers f ON b.digest=f.digest
        JOIN papers p ON p.id=coalesce(f.parent_id,f.id) WHERE p.trashed='' AND (?=0 OR p.id=?)
        ORDER BY b.id DESC""",(paper,paper))
    return [dict(dict(x),position=json.loads(x['position'])) for x in rows]


def register(app):
    @app.get('/api/study')
    def overview():
        with s.connect() as db:
            rows=db.execute("""SELECT m.*,p.id paper,s.solved_at,coalesce(t.topic,'') topic FROM pdf_marks m
                LEFT JOIN mark_topics t ON t.mark=m.id
                JOIN papers f ON f.digest=m.digest JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
                LEFT JOIN solved_marks s ON m.id=s.mark WHERE p.trashed='' ORDER BY m.id DESC""")
            from reader.workspace.focus import CATEGORIES
            return jsonify(topics=CATEGORIES,marks=[dict(dict(x),rects=json.loads(x['rects'])) for x in rows],
                           bookmarks=bookmarks(db),epoch=s.epoch(db))

    @app.post('/api/question/<int:mark>')
    def resolve(mark):
        b=request.get_json()
        with s.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            row=db.execute("""SELECT m.rev,m.tint,s.solved_at FROM pdf_marks m
                JOIN papers f ON f.digest=m.digest JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
                LEFT JOIN solved_marks s ON m.id=s.mark WHERE m.id=? AND p.trashed=''""",(mark,)).fetchone()
            if not row or row['rev']!=b.get('rev') or row['tint']!='red' or row['solved_at']!=b.get('previous'):
                raise s.Conflict('批注已变化，请刷新后再试。')
            if b.get('solved') is True:
                now=s.now_stamp()
                db.execute('INSERT INTO solved_marks VALUES(?,?)',(mark,now))
            else:
                now=None
                db.execute('DELETE FROM solved_marks WHERE mark=?',(mark,))
            return jsonify(solved_at=now)

    @app.route('/api/bookmarks/<int:paper>',methods=['GET','POST'])
    def bookmark(paper):
        with s.connect() as db:
            if request.method=='GET':
                s.paper(db,paper)
                return jsonify(bookmarks(db,paper))
            db.execute('BEGIN IMMEDIATE')
            b=request.get_json()
            s.check_epoch(db,b)
            rec=s.paper(db,paper)
            digest=b.get('digest')
            if not digest or not any(f['digest']==digest for f in [rec,*rec['files']]):
                raise s.Conflict('此 PDF 已变更，请重新打开文献。')
            title=str(b.get('title','')).strip()
            if not b.get('delete') and not 1<=len(title)<=120:
                raise ValueError('请填写 1 至 120 字的书签名。')
            if b.get('id'):
                args=(b['id'],b.get('rev'),digest)
                if b.get('delete'):
                    r=db.execute('DELETE FROM page_bookmarks WHERE id=? AND rev=? AND digest=?',args)
                else:
                    r=db.execute('UPDATE OR IGNORE page_bookmarks SET title=?,rev=rev+1 WHERE id=? AND rev=? AND digest=?',(title,*args))
                if not r.rowcount:
                    raise s.Conflict('已有同名书签或书签已变更，请检查后重试。')
            elif not b.get('delete'):
                page,pos=location(b)
                db.execute('INSERT OR IGNORE INTO page_bookmarks(digest,page,title,position) VALUES(?,?,?,?)',
                           (digest,page,title,pos))
            return jsonify(bookmarks(db,paper))
