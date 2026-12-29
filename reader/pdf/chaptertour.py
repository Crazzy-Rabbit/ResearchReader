"""Read-only chapter destinations for a selected, ordered set of library papers."""
import json
import re
import sqlite3
from contextlib import closing
from pathlib import Path

from reader.pdf import engine as pdfengine
from flask import jsonify, request

from reader.pdf.crossref import scan_lock
from reader.pdf.pdf_index import HEADER, normal
from reader.pdf.sectionsearch import NUMBER, SIM, SUPP
from reader import storage as s


def chapter(title, extra):
    title=NUMBER.sub('',normal(title)).strip(' .:：|')
    if len(title)>260:return ''
    if SUPP.fullmatch(title):return 'suppmethods'
    if SIM.fullmatch(title):return 'simulation'
    match=HEADER.fullmatch(title)
    name=match.lastgroup if match else ''
    if not name and re.fullmatch(r'(?:material and )?method|method details|methods overview|研究设计与方法',title,re.I):
        name='methods'
    if extra:return 'suppmethods' if name=='methods' else ''
    return name if name in ('abstract','intro','methods','results','discussion','conclusions') else ''


def page_hints(digests):
    # Read just the first page of each indexed section, then locate the line on that page.
    path=s.DATA/'search.sqlite3'
    if not path.is_file():return {}
    hints={}
    try:
        with closing(sqlite3.connect(path.as_uri()+'?mode=ro',uri=True,timeout=1)) as db:
            for sha in digests:
                if not db.execute("SELECT 1 FROM passage_files WHERE sha=? AND version=1",(sha,)).fetchone():
                    continue
                seen=set()
                dest=set()
                for n,raw in db.execute('SELECT num,parts FROM passage_pages WHERE sha=? ORDER BY num',(sha,)):
                    for _,major,minor,cap in json.loads(raw):
                        if cap:continue
                        for key in (major,minor):
                            if key and key not in ('other','references') and key not in seen:
                                dest.add(n)
                                seen.add(key)
                hints[sha]=dest
    except (sqlite3.Error,ValueError,TypeError):
        pass  # A rebuildable index may not yet be ready.
    return hints


def destinations(row,hints,manual,ocr):
    sha=row['digest']
    extra=row['parent_id'] is not None
    name=row['pdf']
    if not name or Path(name).name!=name or not name.lower().endswith('.pdf'):return {}
    items={}
    def add(title,n,origin,anchor=None):
        key=chapter(title,extra)
        if key and 1<=n<=doc.page_count and key not in items:
            items[key]=dict(source=dict(**(anchor or {}),page=n,digest=sha),origin=origin)
    with scan_lock,pdfengine.open(s.PDF/name) as doc:
        if doc.needs_pass:return {}
        for x in manual:
            add(x['title'],x['page'],'自定义目录',json.loads(x['anchor']))
        try:
            toc=doc.get_toc()
        except (RuntimeError,ValueError):
            toc=[]
        by_page={}
        for _,title,page in toc:
            key=chapter(title,extra)
            if key and 1<=page<=doc.page_count:
                by_page.setdefault(key,page)
        # A document bookmark has priority over a table-of-contents reference on page 1.
        candidates=sorted(hints[sha] | set(by_page.values()) | {1}) if sha in hints else range(1,doc.page_count+1)
        for n in candidates:
            if not 1<=n<=doc.page_count:continue
            pg=doc[n-1]
            try:
                blocks=pg.get_text('dict',flags=pdfengine.TEXTFLAGS_TEXT)['blocks']
            except (RuntimeError,ValueError):
                continue
            for block in blocks:
                for line in block.get('lines',[]):
                    title=''.join(v['text'] for v in line['spans'])
                    key=chapter(title,extra)
                    if not key or key in items or by_page.get(key,n)!=n:continue
                    rect=pdfengine.Rect(line['bbox'])*pg.rotation_matrix
                    side=int(rect.x0>pg.rect.width*.47)
                    dy=round(max(0,min(.97,rect.y0/pg.rect.height-.045)),6)
                    add(title,n,'章节标题',dict(dy=dy,prefs={'columnSide':side}))
        for _,title,n in toc:
            add(title,n,'PDF 目录')
        for x in ocr:
            for line in x['text'].splitlines():
                add(line,x['page'],'本地 OCR')
    return items


def register(app):
    @app.post('/api/chapter-tour')
    def chapter_tour():
        b=request.get_json()
        ids=b.get('ids')
        if not isinstance(ids,list) or not 1<=len(ids)<=100 or any(type(i)!=int or not 0<i<2**63 for i in ids):
            raise ValueError('请选择要按章节阅读的文献。')
        work=[]
        with s.connect() as db:
            s.check_epoch(db,b)
            epoch=s.epoch(db)
            for i in dict.fromkeys(ids):
                rows=db.execute("""SELECT id,parent_id,pdf,digest FROM papers WHERE trashed='' AND
                    ((parent_id IS NULL AND id=?) OR (parent_id=? AND kind='补充材料')) ORDER BY parent_id IS NOT NULL,id""",(i,i)).fetchall()
                if not rows or rows[0]['id']!=i or not rows[0]['digest']:
                    continue
                for row in rows:
                    args=(row['digest'],)
                    manual=db.execute('SELECT title,page,anchor FROM outline_nodes WHERE digest=? ORDER BY page,id',args).fetchall()
                    ocr=db.execute('SELECT page,text FROM ocr_pages WHERE digest=? ORDER BY page',args).fetchall()
                    work.append((i,row,manual,ocr))
        hints=page_hints({x[1]['digest'] for x in work})
        papers={i:{} for i in ids}
        for i,row,manual,ocr in work:
            try:
                found=destinations(row,hints,manual,ocr)
            except (OSError,RuntimeError,ValueError,pdfengine.FileDataError):
                continue
            for key,item in found.items():
                if key not in papers[i] or (key=='suppmethods' and row['parent_id'] and papers[i][key]['file']==i):
                    papers[i][key]=dict(item,file=row['id'])
        return jsonify(epoch=epoch,items=[dict(id=i,chapters=cs) for i,cs in papers.items()])
