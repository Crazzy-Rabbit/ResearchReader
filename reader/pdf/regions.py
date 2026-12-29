"""Per-page reading order in the displayed page's normalized coordinates."""
import json
from pathlib import Path

from reader.pdf import engine as pdfengine
from flask import jsonify, request

from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS reading_regions(
        digest TEXT NOT NULL, page INTEGER NOT NULL, revision INTEGER NOT NULL,
        boxes TEXT NOT NULL, PRIMARY KEY(digest,page))""")


def validated(boxes):
    if not isinstance(boxes,list) or not 1<=len(boxes)<=32:
        raise ValueError('每页可以保留 1 到 32 个区域。')
    clean=[]
    for box in boxes:
        if not isinstance(box,list) or len(box)!=4 or not all(
                type(v) in (float,int) and 0<=v<=1 for v in box):
            raise ValueError('请在本页范围内框选。')
        x,y,right,bottom=[round(v,6) for v in box]
        if right-x<.099999 or bottom-y<.024999:
            raise ValueError('阅读区域太小，请扩大选框。')
        clean.append([x,y,right,bottom])
    return clean


def register(app):
    @app.post('/api/reading-regions')
    def reading_regions():
        data=request.get_json()
        digest=data.get('digest')
        op=data.get('op')
        if op not in ('list','save','clear') or not isinstance(digest,str) or not digest:
            raise ValueError('请打开要调整的 PDF。')
        with s.connect() as db:
            if op!='list':
                db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,data)
            row=db.execute("""SELECT f.pdf FROM papers f JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
                WHERE f.digest=? AND f.trashed='' AND p.trashed=''""",(digest,)).fetchone()
            if not row or not row[0] or Path(row[0]).name!=row[0]:
                raise ValueError('该文献已变更，请重新打开。')
            if op=='list':
                rows=db.execute('SELECT page,revision,boxes FROM reading_regions WHERE digest=?',(digest,))
                return jsonify(pages={n:dict(revision=r,boxes=json.loads(b)) for n,r,b in rows})
            page=data.get('page')
            with pdfengine.open(s.PDF/row[0]) as pdf:
                if type(page)!=int or not 1<=page<=len(pdf):
                    raise ValueError('页码超出原文范围。')
            current=db.execute('SELECT revision FROM reading_regions WHERE digest=? AND page=?',
                               (digest,page)).fetchone()
            revision=current[0] if current else 0
            if type(data.get('revision'))!=int or revision!=data['revision']:
                raise s.Conflict('这页已在另一处更新，请重新打开再调整。')
            boxes=validated(data.get('boxes')) if op=='save' else []
            # Keep the revision when reverting to automatic layout to reject stale editors.
            db.execute("""INSERT INTO reading_regions VALUES(?,?,?,?) ON CONFLICT(digest,page)
                       DO UPDATE SET revision=excluded.revision,boxes=excluded.boxes""",
                       (digest,page,revision+1,json.dumps(boxes)))
            return jsonify(revision=revision+1,boxes=boxes)
