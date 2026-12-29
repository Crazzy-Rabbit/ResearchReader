"""Page-relative markup, revision checking and PDF interchange."""
import json
import uuid
from flask import request, jsonify


PALETTE = {
    'yellow': ['重要结论', 'findings'],
    'blue': ['研究方法', 'methods'],
    'green': ['研究启发', 'insight'],
    'red': ['疑问与局限性', 'question'],
    'purple': ['公式与统计模型', 'methods'],
}


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS pdf_marks (
                id INTEGER PRIMARY KEY AUTOINCREMENT, digest TEXT NOT NULL,
                page INTEGER NOT NULL, style TEXT NOT NULL, tint TEXT NOT NULL,
                rects TEXT NOT NULL, quote TEXT NOT NULL, note TEXT NOT NULL,
                rev INTEGER NOT NULL DEFAULT 1)""")
    db.execute("CREATE INDEX IF NOT EXISTS pdf_mark_page ON pdf_marks(digest,page)")


def _values(body):
    page, style, tint = (body.get(k) for k in ('page', 'style', 'tint'))
    if type(page) is not int or not 1 <= page <= 1000000:
        raise ValueError('批注页码无效')
    if style not in ('highlight', 'underline', 'line') or not isinstance(tint,str) or tint not in PALETTE:
        raise ValueError('批注样式无效')
    rects = body.get('rects')
    if not isinstance(rects, list) or not 1 <= len(rects) <= 5000:
        raise ValueError('请选择一段文字或画线。选区过长时请分段标注。')
    for r in rects:
        if (not isinstance(r, list) or len(r) != 4 or
                not all(type(c) in (float, int) and 0 <= c <= 1 for c in r) or
                (style != 'line' and (r[2] <= r[0] or r[3] <= r[1]))):
            raise ValueError('批注位置无效')
    quote, note = body.get('quote', ''), body.get('note', '')
    if not all(isinstance(c, str) and len(c) <= 100000 for c in (quote, note)):
        raise ValueError('批注内容过长')
    return page, style, tint, json.dumps(rects, separators=(',', ':')), quote, note


def _selection(body, path):
    """Validate one contiguous selection before creating any per-page PDF mark."""
    import pikepdf
    pages = body['pages']
    if (not isinstance(pages, list) or not 2 <= len(pages) <= 80 or
            body.get('style') not in ('highlight', 'underline') or
            any(k in body for k in ('id', 'delete', 'history'))):
        raise ValueError('请选择连续页面里的文字。')
    values = []
    for part in pages:
        if not isinstance(part, dict) or set(part) != {'page', 'quote', 'rects'}:
            raise ValueError('跨页批注内容无效。')
        # A comment belongs to the beginning of a quotation. Do not repeat it on each page.
        item = _values(dict(part, style=body['style'], tint=body.get('tint'),
                            note='' if values else body.get('note', '')))
        if not item[4].strip() or (values and item[0] <= values[-1][0]):
            raise ValueError('跨页批注的顺序或内容无效。')
        values.append(item)
    if values[-1][0] - values[0][0] >= 80:
        raise ValueError('一次最多标注 80 页，请分段选择。')
    try:
        with pikepdf.Pdf.open(path) as doc:
            count = len(doc.pages)
    except (pikepdf.PdfError, OSError, pikepdf.PasswordError) as exc:
        raise ValueError('无法核对原文页码，请重新打开 PDF。') from exc
    if values[-1][0] > count:
        raise ValueError('页码超出了当前 PDF。')
    return values


def register(app):
    from reader import storage as s

    @app.get('/api/thumbnail-flags/<digest>')
    def thumbnail_flags(digest):
        # The viewer already has this paper's marks. Only load the missing page flags.
        with s.connect() as db:
            source = db.execute("""SELECT p.id FROM papers f JOIN papers p
                ON p.id=coalesce(f.parent_id,f.id) WHERE f.digest=? AND
                f.trashed='' AND p.trashed=''""", (digest,)).fetchone()
            if not source:
                raise ValueError('对应 PDF 已移除，请重新打开文献。')
            figures = db.execute("""SELECT page,count(*) FROM figure_saves
                WHERE paper=? AND digest=? AND page>0 GROUP BY page ORDER BY page""",
                (source[0], digest)).fetchall()
            solved = db.execute("""SELECT m.id FROM pdf_marks m JOIN solved_marks a ON a.mark=m.id
                WHERE m.digest=? AND m.tint='red'""", (digest,))
            return jsonify(figures=[list(r) for r in figures], solved=[r[0] for r in solved])

    @app.route('/api/mark-palette', methods=['GET','POST'])
    def palette():
        with s.connect() as db:
            if request.method=='POST':
                db.execute('BEGIN IMMEDIATE')
            saved=db.execute("SELECT value FROM meta WHERE key='mark-palette'").fetchone()
            data=json.loads(saved[0]) if saved else dict(rev=0, colors=PALETTE)
            if request.method=='POST':
                body=request.get_json()
                s.check_epoch(db,body)
                if body.get('rev')!=data['rev']:
                    raise s.Conflict('颜色设置已经变更，请关闭设置后重新打开。')
                colors=body.get('colors')
                if not isinstance(colors,dict) or set(colors)!=set(PALETTE):
                    raise ValueError('请保留五种高亮颜色。')
                for pair in colors.values():
                    if not isinstance(pair,list) or len(pair)!=2 or pair[1] not in ('question','methods','findings','insight'):
                        raise ValueError('请选择对应笔记栏目。')
                    if not isinstance(pair[0],str) or not 1<=len(pair[0].strip())<=24:
                        raise ValueError('颜色含义需要填写 1 到 24 个字符。')
                    pair[0]=pair[0].strip()
                data=dict(rev=data['rev']+1,colors=colors)
                db.execute("INSERT OR REPLACE INTO meta(key,value) VALUES('mark-palette',?)",
                           (json.dumps(data,ensure_ascii=False),))
            return jsonify(**data, defaults=PALETTE)

    @app.route('/api/annotations/<int:num>', methods=['GET', 'POST'])
    def annotations_for_paper(num):
        from reader.pdf import mark_sync
        with mark_sync.gate:
            with s.connect() as db:
                s.paper(db,num)
                files=[x[0] for x in db.execute("SELECT digest FROM papers WHERE (id=? OR parent_id=?) AND digest!=''",(num,num))]
                if request.method=='POST':
                    body=request.get_json()
                    s.check_epoch(db,body)
                    if body.get('digest') not in files:raise s.Conflict('对应 PDF 已变化。')
                    files=[body['digest']]
            for digest in files:
                mark_sync.reconcile(digest)
            result=modify_or_list(num,mark_sync)
            if request.method=='POST':
                mark_sync.reconcile(files[0])
            return result

    def modify_or_list(num,mark_sync):
        with s.connect() as db:
            if request.method == 'POST':
                db.execute('BEGIN IMMEDIATE')
                body = request.get_json()
                s.check_epoch(db, body)
                s.paper(db, num)
                digest = body.get('digest')
                file = db.execute("""SELECT id,pdf FROM papers WHERE digest=? AND digest!=''
                                     AND (id=? OR parent_id=?)""", (digest, num, num)).fetchone()
                if not file:
                    raise s.Conflict('对应 PDF 已更换，请重新打开文章')
                mark_id = body.get('id')
                if 'pages' in body:
                    from reader.workspace import trail
                    batch = uuid.uuid4().hex
                    for values in _selection(body, s.PDF / file['pdf']):
                        mark = db.execute("""INSERT INTO pdf_marks(digest,page,style,tint,rects,quote,note)
                                          VALUES(?,?,?,?,?,?,?)""", (digest, *values)).lastrowid
                        kind = 'highlight' if values[1] == 'highlight' else 'mark'
                        trail.record(db,num,digest,values[0],kind,mark)
                        mark_sync.log(db,mark,digest,None,batch=batch)
                elif body.get('history') in ('undo','redo'):
                    mark_sync.undo(db,digest,body['history']=='redo')
                else:
                    previous=mark_sync.snapshot(db,mark_id) if mark_id else None
                    if not mark_id and body.get('delete'):raise ValueError('请选择要删除的批注。')
                    if mark_id:
                        match = (mark_id, digest, body.get('rev'))
                        if body.get('delete'):
                            action = db.execute('DELETE FROM pdf_marks WHERE id=? AND digest=? AND rev=?', match)
                        else:
                            action = db.execute("""UPDATE pdf_marks SET page=?,style=?,tint=?,rects=?,quote=?,note=?,rev=rev+1
                                                  WHERE id=? AND digest=? AND rev=?""", (*_values(body), *match))
                        if not action.rowcount:
                            raise s.Conflict('批注已在其他窗口变更，请重新打开文章')
                    elif not body.get('delete'):
                        action=db.execute("""INSERT INTO pdf_marks(digest,page,style,tint,rects,quote,note)
                                      VALUES(?,?,?,?,?,?,?)""", (digest, *_values(body)))
                    if not body.get('delete'):
                        from reader.workspace import trail
                        kind='change' if mark_id else ('highlight' if body.get('style')=='highlight' else 'mark')
                        trail.record(db,num,digest,int(body['page']),kind,mark_id or action.lastrowid)
                    mark_sync.log(db,mark_id or action.lastrowid,digest,previous)
            else:
                s.paper(db, num)
            marks = db.execute("""SELECT m.*,coalesce(t.topic,'') topic,s.solved_at
                                 FROM pdf_marks m JOIN papers p ON p.digest=m.digest
                                 LEFT JOIN mark_topics t ON t.mark=m.id
                                 LEFT JOIN solved_marks s ON s.mark=m.id
                                 WHERE p.id=? OR p.parent_id=? ORDER BY p.parent_id,p.id,m.page,m.id""", (num, num))
            return jsonify([dict(dict(r), rects=json.loads(r['rects'])) for r in marks])
