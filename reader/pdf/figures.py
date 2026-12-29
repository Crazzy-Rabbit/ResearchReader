"""Local figure bookmarks reuse immutable screenshots and original PDF digests."""
import json
from flask import jsonify, request


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS figure_saves(
        id INTEGER PRIMARY KEY AUTOINCREMENT, paper INTEGER NOT NULL,
        sha TEXT NOT NULL, digest TEXT NOT NULL, page INTEGER NOT NULL,
        kind TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 1, UNIQUE(paper,sha,digest,page))""")
    if 'method' not in {r[1] for r in db.execute("PRAGMA table_info(figure_saves)")}:
        db.execute("ALTER TABLE figure_saves ADD COLUMN method TEXT DEFAULT ''")
    if 'rects' not in {r[1] for r in db.execute("PRAGMA table_info(figure_saves)")}:
        db.execute("ALTER TABLE figure_saves ADD COLUMN rects TEXT DEFAULT '[]'")


def decoded(row):
    return dict(row,rects=json.loads(row['rects']))


def register(app):
    from reader import storage as s

    @app.get('/api/figures')
    def figures():
        with s.connect() as db:
            return jsonify([decoded(r) for r in db.execute("""
                SELECT f.* FROM figure_saves f JOIN papers p ON p.id=f.paper
                WHERE p.trashed='' ORDER BY f.id DESC""")])

    @app.post('/api/figures/<int:num>')
    def save_figure(num):
        body=request.get_json()
        with s.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,body)
            paper=s.paper(db,num)
            entry=body.get('id')
            if entry:
                saved=db.execute("SELECT * FROM figure_saves WHERE id=? AND paper=? AND rev=?",
                                 (entry,num,body.get('rev'))).fetchone()
                if not saved:
                    raise s.Conflict('这项收藏已经更改，请重新打开图表收藏。')
                if body.get('remove'):
                    db.execute('DELETE FROM figure_saves WHERE id=?',(entry,))
                    return jsonify(removed=entry)
            kind,title,note=body.get('kind'),body.get('title',''),body.get('note','')
            method=body.get('method',saved['method'] if entry else '')
            if not isinstance(method,str) or len(method)>300:
                raise ValueError('方法标签不能超过 300 个字符。')
            if kind not in ('图','表','补充图','补充表','公式','其他') or not isinstance(title,str) or not isinstance(note,str):
                raise ValueError('请填写有效的图表信息。')
            if len(title)>240 or len(note)>20000:
                raise ValueError('标题或备注太长，请精简后重试。')
            if entry:
                db.execute("UPDATE figure_saves SET kind=?,title=?,note=?,method=?,rev=rev+1 WHERE id=?",
                           (kind,title.strip(),note,method.strip(),entry))
            else:
                sha,digest,page=body.get('sha'),body.get('digest',''),body.get('page',0)
                if not isinstance(sha,str) or not db.execute("SELECT 1 FROM shots WHERE sha=?",(sha,)).fetchone():
                    raise ValueError('未找到截图，请重新选择。')
                if type(page)!=int or not 0<=page<=1000000 or not isinstance(digest,str) or bool(digest)!=bool(page):
                    raise ValueError('图表来源或页码无效。')
                if digest and not any(f['digest']==digest for f in [paper,*paper['files']]):
                    raise s.Conflict('来源 PDF 已更换，请重新框选。')
                if not digest and not any(im['sha']==sha for im in paper['images']):
                    raise ValueError('无页码的图片必须来自此文献笔记。')
                rects=body.get('rects') or []
                if not isinstance(rects,list) or len(rects)>5000 or (rects and not digest):
                    raise ValueError('截图位置无效。')
                for rect in rects:
                    if (not isinstance(rect,list) or len(rect)!=4 or
                        not all(type(v) in (int,float) and 0<=v<=1 for v in rect) or
                        rect[0]>=rect[2] or rect[1]>=rect[3]):
                        raise ValueError('截图位置无效。')
                same=db.execute("SELECT id FROM figure_saves WHERE paper=? AND sha=? AND digest=? AND page=?",
                                (num,sha,digest,page)).fetchone()
                if same:
                    raise s.Conflict('这张截图已收藏，请在「知识摘录 → 图表收藏」中编辑。')
                entry=db.execute("""INSERT INTO figure_saves(paper,sha,digest,page,kind,title,note,method,rects)
                    VALUES(?,?,?,?,?,?,?,?,?)""",(num,sha,digest,page,kind,title.strip(),note,method.strip(),json.dumps(rects))).lastrowid
            return jsonify(decoded(db.execute("SELECT * FROM figure_saves WHERE id=?",(entry,)).fetchone()))
