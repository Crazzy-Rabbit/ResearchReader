"""Local resumption notes and named groups of PDF viewport coordinates."""
import json
from pathlib import Path

from reader.pdf import engine as pdfengine
from flask import jsonify, request, Response

from reader import storage as s
from reader.workspace import scenes


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS reading_stops(
        digest TEXT PRIMARY KEY, note TEXT NOT NULL, position TEXT NOT NULL, stamp TEXT NOT NULL)""")
    db.execute("""CREATE TABLE IF NOT EXISTS section_stops(
        digest TEXT NOT NULL, section TEXT NOT NULL, note TEXT NOT NULL, position TEXT NOT NULL,
        stamp TEXT NOT NULL, PRIMARY KEY(digest,section))""")
    db.execute("""CREATE TABLE IF NOT EXISTS spot_boards(
        id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, items TEXT NOT NULL,
        layout TEXT NOT NULL, stamp TEXT NOT NULL)""")


def source(db, paper, digest):
    row = db.execute("""SELECT f.pdf FROM papers f JOIN papers r ON coalesce(f.parent_id,f.id)=r.id
        WHERE r.id=? AND f.digest=? AND f.digest!='' AND f.trashed='' AND r.trashed=''""",
        (paper,digest)).fetchone()
    if not row or not row[0] or Path(row[0]).name != row[0]:
        raise ValueError('原文件已更换或移入回收站，请核对原文。')
    return s.PDF / row[0]


def change_stop(db,b):
    try:
        pos = scenes.position(b['position'])
        digest = pos['digest']
    except (KeyError, TypeError, AttributeError, OverflowError):
        raise ValueError('请等待 PDF 打开后再留断点。') from None
    source(db,b.get('paper'),digest)
    section = b.get('section','')
    if (not isinstance(section,str) or len(section)>120 or section!=section.strip()
            or any(ord(ch)<32 for ch in section)):
        raise ValueError('章节名称请使用不超过 120 字的单行文字。')
    # Keep the original per-file record intact and independent from named sections.
    if section:
        old = db.execute('SELECT stamp FROM section_stops WHERE digest=? AND section=?',
                         (digest,section)).fetchone()
    else:
        old = db.execute('SELECT stamp FROM reading_stops WHERE digest=?',(digest,)).fetchone()
    if b.get('previous') != (old[0] if old else None):
        raise s.Conflict('阅读断点已在其他窗口更新，请重新打开后核对。')
    if b['op'] == 'finish':
        if section:
            db.execute('DELETE FROM section_stops WHERE digest=? AND section=?',(digest,section))
        else:
            db.execute('DELETE FROM reading_stops WHERE digest=?',(digest,))
        return
    note = b.get('note')
    if not isinstance(note,str) or not 1 <= len(note.strip()) <= 500:
        raise ValueError('请填写 1 至 500 字的断点备注。')
    values = (digest,note.strip(),json.dumps(pos),s.now_stamp())
    if section:
        db.execute("""INSERT OR REPLACE INTO section_stops(digest,note,position,stamp,section)
                      VALUES(?,?,?,?,?)""",(*values,section))
    else:
        db.execute('INSERT OR REPLACE INTO reading_stops VALUES(?,?,?,?)',values)


def save_board(db,b):
    from reader.workspace import focus
    ids = b.get('ids')
    if (not isinstance(ids,list) or not 2 <= len(ids) <= 4
            or any(type(x) is not int for x in ids) or len(set(ids)) != len(ids)
            or b.get('layout') not in ('auto','row','column')):
        raise ValueError('请选择 2 至 4 个不同快照。')
    # Freeze the coordinates so that reorganizing the shelf never breaks a saved comparison.
    items = []
    for i in ids:
        if i < 0:
            drafts=b.get('frames',{})
            frame=drafts.get(str(i)) if isinstance(drafts,dict) else None
            if not isinstance(frame,dict) or frame.get('kind')!='spot':
                raise ValueError('请选择有效的框选区域。')
            view,rect=focus.checked_view(db,frame)
            items.append(dict(paper=view['id'],title=scenes.name(frame.get('title')),view=view,rect=rect))
            continue
        row = db.execute("SELECT paper,title,view,rect FROM focus_saves WHERE id=? AND kind='spot'",(i,)).fetchone()
        if not row:
            raise s.Conflict('快照已移除，请重新选择。')
        view = json.loads(row['view'])
        source(db,row['paper'],view['sources'][0]['digest'])
        items.append(dict(paper=row['paper'],title=row['title'],view=view,rect=json.loads(row['rect'])))
    db.execute('INSERT INTO spot_boards(title,items,layout,stamp) VALUES(?,?,?,?)',
               (scenes.name(b.get('title')),json.dumps(items,ensure_ascii=False),b['layout'],s.now_stamp()))


def register(app):
    @app.post('/api/reading-stops')
    def stops():
        b = request.get_json()
        with s.connect() as db:
            if b.get('op') != 'list':
                db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            if b.get('op') in ('save','finish'):
                change_stop(db,b)
            elif b.get('op') != 'list':
                raise ValueError('无效的断点操作。')
            rows = db.execute("""SELECT x.*,r.id paper FROM (
                 SELECT digest,note,position,stamp,'' section FROM reading_stops
                 UNION ALL SELECT digest,note,position,stamp,section FROM section_stops) x
                 JOIN papers f ON f.digest=x.digest JOIN papers r ON coalesce(f.parent_id,f.id)=r.id
                 WHERE r.trashed='' AND f.trashed='' ORDER BY x.stamp DESC""")
            return jsonify(items=[dict(dict(x),position=json.loads(x['position'])) for x in rows])

    @app.post('/api/spot-boards')
    def boards():
        b = request.get_json()
        with s.connect() as db:
            if b.get('op') != 'list':
                db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            if b.get('op') == 'save':
                save_board(db,b)
            elif b.get('op') == 'remove':
                if not db.execute('DELETE FROM spot_boards WHERE id=? AND stamp=?',
                        (b.get('id'),b.get('stamp'))).rowcount:
                    raise s.Conflict('收藏已变更，请重新打开。')
            elif b.get('op') != 'list':
                raise ValueError('无效的对照操作。')
            rows = db.execute('SELECT * FROM spot_boards ORDER BY stamp DESC')
            return jsonify(items=[dict(dict(x),items=json.loads(x['items'])) for x in rows])

    @app.post('/api/spot-image')
    def spot_image():
        b = request.get_json()
        rect = b.get('rect')
        n = b.get('page')
        if (not isinstance(rect,list) or len(rect)!=4 or type(n)!=int or n<1):
            raise ValueError('快照位置无效。')
        l,t,r,bottom = (scenes.number(x,0,1) for x in rect)
        if l>=r or t>=bottom:
            raise ValueError('无效的快照范围。')
        with s.connect() as db:
            s.check_epoch(db,b)
            path = source(db,b.get('paper'),scenes.sha(b.get('digest')))
        try:
            with pdfengine.open(path) as doc:
                if doc.needs_pass or n>len(doc):
                    raise ValueError('请核对页码和文件。')
                page = doc[n-1]
                w,h = page.rect.width,page.rect.height
                clip = pdfengine.Rect(l*w,t*h,r*w,bottom*h)
                if clip.is_empty:
                    raise ValueError('无效的页面尺寸。')
                scale = min(10,2600/max(clip.width,clip.height))
                pix = page.get_pixmap(matrix=pdfengine.Matrix(scale,scale),clip=clip,alpha=False)
                return Response(pix.tobytes('jpeg',jpg_quality=94),mimetype='image/jpeg')
        except (OSError,RuntimeError,pdfengine.FileDataError):
            raise ValueError('无法读取快照，请核对本地 PDF。') from None
