"""Page favorites are independent of paper stars and existing text bookmarks."""
import json

from flask import jsonify, request

from reader import storage as s
from reader.knowledge import study


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS favorite_pages(
        id INTEGER PRIMARY KEY AUTOINCREMENT, digest TEXT NOT NULL, page INTEGER NOT NULL,
        kind TEXT NOT NULL, title TEXT NOT NULL, position TEXT NOT NULL, saved TEXT NOT NULL,
        UNIQUE(digest,page))""")


def list_pages(db):
    return [dict(dict(row),position=json.loads(row['position'])) for row in db.execute("""
        SELECT b.*,p.id paper FROM favorite_pages b JOIN papers f ON b.digest=f.digest
        JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
        WHERE p.trashed='' AND f.trashed='' ORDER BY b.saved DESC,b.id DESC""")]


def register(app):
    @app.post('/api/favorite-pages')
    def pages():
        b=request.get_json()
        with s.connect() as db:
            op=b.get('op','list')
            if op!='list':db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            if op in ('save','remove'):
                digest=b.get('digest')
                file=db.execute("""SELECT f.id FROM papers f JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
                  WHERE p.id=? AND f.digest=? AND f.digest!='' AND p.trashed='' AND f.trashed=''""",
                  (b.get('paper'),digest)).fetchone()
                if not file:raise ValueError('原件已更换或移除。')
                page,pos=study.location(b)
                old=db.execute('SELECT saved FROM favorite_pages WHERE digest=? AND page=?',(digest,page)).fetchone()
                if (old[0] if old else None)!=b.get('saved'):
                    raise s.Conflict('此页收藏已更改，请重新打开。')
                if op=='remove':
                    db.execute('DELETE FROM favorite_pages WHERE digest=? AND page=?',(digest,page))
                else:
                    title=b.get('title','')
                    if not isinstance(title,str) or len(title)>140 or b.get('kind') not in ('公式','方法','图表','结果','其他'):
                        raise ValueError('请检查分类和页面名称。')
                    db.execute("""INSERT INTO favorite_pages(digest,page,kind,title,position,saved) VALUES(?,?,?,?,?,?)
                        ON CONFLICT(digest,page) DO UPDATE SET kind=excluded.kind,title=excluded.title,
                        position=excluded.position,saved=excluded.saved""",(digest,page,b['kind'],title.strip(),pos,s.now_stamp()))
            elif op!='list':
                raise ValueError('不支持的页面操作。')
            return jsonify(items=list_pages(db))
