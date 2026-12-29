"""Browsing and deliberate section marks are separate from a paper's reading record."""
import json
from flask import jsonify,request
from reader import storage as s


def init(db):
    # Each half-page carries 24 vertical bands. No page text is saved.
    db.execute('''CREATE TABLE IF NOT EXISTS chapter_views(
        digest TEXT, page INTEGER, l INTEGER, r INTEGER, PRIMARY KEY(digest,page))''')
    db.execute('''CREATE TABLE IF NOT EXISTS chapter_marks(
        digest TEXT, section TEXT, state TEXT, rev INTEGER, PRIMARY KEY(digest,section))''')
    if db.execute("SELECT 1 FROM sqlite_master WHERE name='reading_trail'").fetchone():
        db.execute("""CREATE INDEX IF NOT EXISTS chapter_pauses ON reading_trail(digest,page,stamp)
                      WHERE kind='read'""")


def pauses(db,digest):
    """Reuse the latest reading position per page. Ignore figure previews and edits."""
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='reading_trail'").fetchone():
        return []
    rows=db.execute("""SELECT pos,MAX(stamp) AS latest FROM reading_trail
                       WHERE digest=? AND kind='read' GROUP BY page ORDER BY latest""",(digest,))
    return [json.loads(pos) for pos,_ in rows]


def register(app):
    @app.route('/api/chapter-progress/<digest>',methods=['GET','POST'])
    def chapter_progress(digest):
        with s.connect() as db:
            if request.method=='POST':
                db.execute('BEGIN IMMEDIATE')
                body=request.get_json()
                s.check_epoch(db,body)
            if not db.execute("""SELECT 1 FROM papers f JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
                WHERE f.digest=? AND p.trashed='' AND f.trashed=''""",(digest,)).fetchone():
                raise ValueError('文件已移除，请重新打开文献。')
            if request.method=='GET':
                views=db.execute('SELECT page,l,r FROM chapter_views WHERE digest=?',(digest,)).fetchall()
                marks=db.execute('SELECT section,state,rev FROM chapter_marks WHERE digest=?',(digest,))
                return jsonify(views=[list(row) for row in views],marks=[list(row) for row in marks],
                               pauses=pauses(db,digest),epoch=s.epoch(db))
            if body.get('op')=='visit':
                visits=body.get('visits')
                if not isinstance(visits,list) or not 1<=len(visits)<=100:
                    raise ValueError('请检查阅读位置。')
                for item in visits:
                    if (not isinstance(item,list) or len(item)!=3 or not all(type(v)==int for v in item)
                            or not 1<=item[0]<=1000000 or not 0<=item[1]<2**24 or not 0<=item[2]<2**24):
                        raise ValueError('请检查阅读位置。')
                    db.execute('''INSERT INTO chapter_views(digest,page,l,r) VALUES(?,?,?,?)
                          ON CONFLICT(digest,page) DO UPDATE SET l=l|excluded.l, r=r|excluded.r''',(digest,*item))
                return jsonify(ok=True)
            key=body.get('section')
            state=body.get('state')
            rev=body.get('rev')
            if (body.get('op')!='mark' or not isinstance(key,str) or not 1<=len(key)<=512
                    or state not in ('','unread','reading','finished','understood','review') or type(rev)!=int):
                raise ValueError('请核对章节和标记。')
            prior=db.execute('SELECT rev FROM chapter_marks WHERE digest=? AND section=?',(digest,key)).fetchone()
            if rev!=(prior[0] if prior else 0):
                raise s.Conflict('该章节标记已在其他窗口更改，已重新读取进度。')
            db.execute('INSERT OR REPLACE INTO chapter_marks VALUES(?,?,?,?)',(digest,key,state,rev+1))
            return jsonify(state=state,rev=rev+1)
