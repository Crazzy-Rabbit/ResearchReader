"""Named, bidirectional positions within a paper and its PDF attachments."""
import json
from pathlib import Path

from reader.pdf import engine as pdfengine
from flask import jsonify, request
from reader.pdf.crossref import scan_lock
from reader.workspace import scenes
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS pair_points(
        id INTEGER PRIMARY KEY AUTOINCREMENT, paper INTEGER NOT NULL,
        origin TEXT NOT NULL, digest TEXT NOT NULL, title TEXT NOT NULL,
        body_pos TEXT NOT NULL, file_pos TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1,
        UNIQUE(paper,body_pos,file_pos))""")


def position(raw):
    # Reuse the reading scene whitelist. Do not store the whole editor or selection.
    if not isinstance(raw,dict) or type(raw.get('page')) is not int:
        raise ValueError('请等待两侧 PDF 打开。')
    try:
        pos=scenes.position(raw)
    except (KeyError,AttributeError,TypeError,OverflowError):
        raise ValueError('阅读位置无效，请重新打开 PDF。') from None
    return pos


def verify_page(filename,pos):
    if not filename or Path(filename).name!=filename or not filename.lower().endswith('.pdf'):
        raise ValueError('找不到配对的 PDF。')
    try:
        with scan_lock,pdfengine.open(s.PDF/filename) as doc:
            if doc.needs_pass or pos['page']>doc.page_count:
                raise ValueError('请检查文件和页码。')
    except (OSError,RuntimeError,pdfengine.FileDataError):
        raise ValueError('无法读取 PDF，请检查原文与附件。') from None


def linked_files(db,paper,left,right):
    files=db.execute("""SELECT p.pdf,f.pdf FROM papers p JOIN papers f ON f.parent_id=p.id
        WHERE p.id=? AND p.parent_id IS NULL AND p.digest=? AND f.digest=?
        AND p.trashed='' AND f.trashed=''""",(paper,left['digest'],right['digest'])).fetchone()
    if not files:
        raise ValueError('正文或附件归属已变化，请重新打开文献。')
    return tuple(files)


def register(app):
    @app.route('/api/pair-points/<int:paper>',methods=['GET','POST'])
    def pair_points(paper):
        if not 0<paper<2**63:
            raise ValueError('文献编号无效。')
        if request.method=='POST':
            data=request.get_json()
            if not isinstance(data,dict):
                raise ValueError('配对请求无效。')
            op=data.get('op')
            if op=='add' or (op=='edit' and ('left' in data or 'right' in data)):
                left,right=position(data.get('left')),position(data.get('right'))
                with s.connect() as db:
                    s.check_epoch(db,data)
                    paths=linked_files(db,paper,left,right)
                # Avoid holding the database lock while a PDF scan is active.
                verify_page(paths[0],left)
                verify_page(paths[1],right)
        with s.connect() as db:
            if request.method=='POST':
                db.execute('BEGIN IMMEDIATE')
                s.check_epoch(db,data)
            doc=db.execute("""SELECT digest,pdf FROM papers WHERE id=? AND parent_id IS NULL
                    AND trashed='' AND digest!=''""",(paper,)).fetchone()
            if not doc:
                raise ValueError('文献已移除，请重新打开。')
            if request.method!='POST':
                items=[dict(id=r['id'],rev=r['rev'],title=r['title'],
                            left=json.loads(r['body_pos']),right=json.loads(r['file_pos']))
                       for r in db.execute('SELECT * FROM pair_points WHERE paper=? ORDER BY id DESC',(paper,))]
                return jsonify(items=items,epoch=s.epoch(db))

            if op not in ('add','edit','delete'):
                raise ValueError('请确认配对操作。')
            uid=None
            if op!='add':
                uid,rev=data.get('id'),data.get('rev')
                if type(uid)!=int or type(rev)!=int or not 0<uid<2**63 or not 0<rev<2**63:
                    raise ValueError('请选择已有配对。')
                if not db.execute('SELECT 1 FROM pair_points WHERE paper=? AND id=? AND rev=?',
                                  (paper,uid,rev)).fetchone():
                    raise s.Conflict('配对已在另一窗口修改或删除，请重新打开配对列表。')
                if op=='delete':
                    if type(data.get('confirm'))!=int or data['confirm']!=uid:
                        raise ValueError('请先确认删除该配对。')
                    db.execute('DELETE FROM pair_points WHERE id=?',(uid,))
                    return jsonify(ok=True)

            name=data.get('title')
            if not isinstance(name,str) or not 1<=len(name.strip())<=100:
                raise ValueError('配对名称需为 1 至 100 个字符。')
            if op=='edit' and 'left' not in data and 'right' not in data:
                db.execute('UPDATE pair_points SET title=?,rev=rev+1 WHERE id=?',(name.strip(),uid))
                return jsonify(id=uid)

            if linked_files(db,paper,left,right)!=paths:
                raise s.Conflict('文件已变化，请重新打开文献。')
            a,b=(json.dumps(p,sort_keys=True,separators=(',',':')) for p in (left,right))
            duplicate=db.execute('SELECT id FROM pair_points WHERE paper=? AND body_pos=? AND file_pos=?',
                                 (paper,a,b)).fetchone()
            if duplicate and duplicate['id']!=uid:
                raise ValueError('这两个位置已经配对，请在列表中编辑原配对。')
            fields=(left['digest'],right['digest'],name.strip(),a,b)
            if op=='add':
                uid=db.execute("""INSERT INTO pair_points(paper,origin,digest,title,body_pos,file_pos)
                    VALUES(?,?,?,?,?,?)""",(paper,*fields)).lastrowid
            else:
                db.execute("""UPDATE pair_points SET origin=?,digest=?,title=?,body_pos=?,file_pos=?,
                    rev=rev+1 WHERE id=?""",(*fields,uid))
            return jsonify(id=uid)
