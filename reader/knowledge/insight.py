"""Handmade outlines, paper relationships and source references, kept in the reader database."""
import json
from flask import request,jsonify
from reader import storage as s
from reader.knowledge import study

KINDS=['原始方法 → 改进方法','方法开发 → 实际应用','相同数据集','相似研究问题','结论相互支持','结论存在分歧','其他关联']


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS outline_nodes(
      id INTEGER PRIMARY KEY AUTOINCREMENT,digest TEXT NOT NULL,page INTEGER NOT NULL,
      title TEXT NOT NULL,depth INTEGER NOT NULL,anchor TEXT NOT NULL,rev INTEGER DEFAULT 1,
      UNIQUE(digest,page,title))""")
    db.execute("""CREATE TABLE IF NOT EXISTS paper_edges(
      id INTEGER PRIMARY KEY AUTOINCREMENT,a INTEGER,b INTEGER,kind TEXT,note TEXT,rev INTEGER DEFAULT 1,
      UNIQUE(a,b,kind))""")
    db.execute("""CREATE TABLE IF NOT EXISTS reader_summaries(
      id INTEGER PRIMARY KEY AUTOINCREMENT,fingerprint TEXT UNIQUE,kind TEXT,card INTEGER,
      title TEXT,body TEXT,sources TEXT,added TEXT,origin TEXT)""")


def nodes(db,digest):
    return [dict(dict(x),anchor=json.loads(x['anchor'])) for x in db.execute(
      'SELECT * FROM outline_nodes WHERE digest=? ORDER BY page,id',(digest,))]


def relationships(db,num):
    return [dict(x) for x in db.execute("""SELECT e.* FROM paper_edges e
         JOIN papers p ON p.id=e.a JOIN papers q ON q.id=e.b
         WHERE p.trashed='' AND q.trashed='' AND (a=? OR b=?) ORDER BY e.id DESC""",(num,num))]


def register(app):
    @app.route('/api/outline/<digest>',methods=['GET','POST'])
    def outline(digest):
        with s.connect() as db:
            if request.method=='POST':db.execute('BEGIN IMMEDIATE')
            if not db.execute("""SELECT 1 FROM papers f JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
                   WHERE f.digest=? AND p.trashed='' AND f.trashed=''""",(digest,)).fetchone():
                raise ValueError('原文件已变更。')
            if request.method=='POST':
                b=request.get_json()
                s.check_epoch(db,b)
                title=str(b.get('title','')).strip()
                level=b.get('depth',0)
                if not b.get('delete') and (not 0<len(title)<=170 or level not in [0,1,2]):
                    raise ValueError('请填写目录标题并选择层级。')
                if b.get('id'):
                    where=(digest,b['id'],b.get('rev'))
                    if b.get('delete'):
                        change=db.execute('DELETE FROM outline_nodes WHERE digest=? AND id=? AND rev=?',where)
                    else:
                        change=db.execute('UPDATE OR IGNORE outline_nodes SET title=?,depth=?,rev=rev+1 WHERE digest=? AND id=? AND rev=?',
                                        (title,level,*where))
                    if not change.rowcount:raise s.Conflict('节点已变更或同页有同名标题，请检查后再试。')
                elif not b.get('delete'):
                    page,anchor=study.location(b)
                    db.execute('INSERT OR IGNORE INTO outline_nodes(digest,page,title,depth,anchor) VALUES(?,?,?,?,?)',
                               (digest,page,title,level,anchor))
            return jsonify(nodes(db,digest))

    @app.route('/api/relationships/<int:num>',methods=['GET','POST'])
    def connect_papers(num):
        with s.connect() as db:
            if request.method=='POST':db.execute('BEGIN IMMEDIATE')
            s.paper(db,num)
            if request.method=='POST':
                b=request.get_json()
                s.check_epoch(db,b)
                if b.get('delete'):
                    change=db.execute('DELETE FROM paper_edges WHERE id=? AND rev=? AND (a=? OR b=?)',
                                      (b['id'],b['rev'],num,num))
                    if not change.rowcount:raise s.Conflict('关联已变更。')
                else:
                    other=b.get('other')
                    kind=b.get('kind')
                    note=str(b.get('note','')).strip()
                    if kind not in KINDS or type(other)!=int or other==num or len(note)>3000:
                        raise ValueError('请选择另一篇文献和关联类型，备注限 3000 字。')
                    s.paper(db,other)
                    a,c=(other,num) if b.get('reverse') else (num,other)
                    if kind not in KINDS[:2]:a,c=sorted([a,c])
                    if b.get('id'):
                        change=db.execute("""UPDATE OR IGNORE paper_edges SET a=?,b=?,kind=?,note=?,rev=rev+1
                                  WHERE id=? AND rev=? AND (a=? OR b=?)""",(a,c,kind,note,b['id'],b['rev'],num,num))
                    else:
                        change=db.execute("INSERT OR IGNORE INTO paper_edges(a,b,kind,note) VALUES(?,?,?,?)",(a,c,kind,note))
                    if not change.rowcount:raise s.Conflict('该关系已存在或记录已变更。')
            return jsonify(kinds=KINDS,items=relationships(db,num))

    @app.get('/api/reading-summaries')
    def summaries():
        with s.connect() as db:
            return jsonify([dict(dict(r),sources=json.loads(r['sources'])) for r in db.execute(
              'SELECT * FROM reader_summaries ORDER BY id DESC')])
