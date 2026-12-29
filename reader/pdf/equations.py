"""Local equation previews, symbol candidates and user-confirmed PDF anchors."""
from functools import lru_cache
import json
import math
import re
import unicodedata

from flask import request, jsonify, Response
from reader.pdf import engine as pdfengine

from reader.pdf.crossref import files, scan_lock
from reader import storage as s


LABEL = re.compile(r'\(\s*([A-Za-z]?\s*\d{1,3}(?:[.\-]\d{1,3}){0,2}[a-zA-Z]?)\s*\)[.,]?\s*$')
OPERATOR = re.compile(r'[=+∑∫∝×±≈≥≤≠∼↦→≡∈∏√∞∣∂∇∧∩⊂∥∓~]')
MENTION = re.compile(r'(?:\beq(?:uation)?s?\.?|\bformulas?|公式|式)\s*$',re.I)


def clean(t):
    return ' '.join(unicodedata.normalize('NFKC',t).replace('\xad','').split())


def coords(page,box):
    rect=page.rect
    vals=pdfengine.Rect(box)*page.rotation_matrix
    return [round(min(1,max(0,x/u)),6) for x,u in zip(vals,(rect.width,rect.height)*2)]


def locate(page,lines):
    """A typeset label can occupy its own block. Match on the same baseline within its column."""
    width=page.cropbox.width
    two_columns=(sum(b.x1<width*.54 and len(t)>12 for t,b in lines)>=3 and
                 sum(b.x0>width*.46 and len(t)>12 for t,b in lines)>=3)
    for text,box in lines:
        m=LABEL.search(text)
        if not m:continue
        before=text[:m.start()].strip()
        if MENTION.search(before) or (before and not OPERATOR.search(before)):continue
        area=pdfengine.Rect(box)
        h=max(box.height,6)
        middle=(box.y0+box.y1)/2
        left=width*.46 if two_columns and box.x0>width*.64 and not before else 0
        nearby=[]
        if not before:
            # Separate right-hand tags, e.g. (3), with the equation 1–2 lines high.
            for phrase,b in lines:
                if b.x1>box.x0+3 or b.x1<=left or abs((b.y1+b.y0)/2-middle)>h*1.5:continue
                if len(re.findall(r'[a-zA-Z]{4,}',phrase))>4:continue
                nearby.append((phrase,b))
            if not any(OPERATOR.search(t) for t,_ in nearby):
                if not (width*.36<box.x1<width*.55 or box.x1>width*.79):continue
                # Some PDFs draw all math as paths and leave just the number selectable.
                area.x0=left or width*.04
            for _,b in nearby:area.include_rect(b)
        # Include stacked fractions, displayed limits and subscripts above/below the tag.
        area.x0=max(0,area.x0-8)
        area.x1+=6
        top,bottom=area.y0,area.y1
        area.y0=max(0,top-h*1.35)
        area.y1=bottom+h*1.35
        # Keep room for stacked notation but stop in the gap before neighboring prose.
        for phrase,b in lines:
            if b.x1<area.x0 or b.x0>area.x1 or len(phrase)<18:continue
            if area.y0<b.y1<=top:area.y0=(top+b.y1)/2
            if bottom<=b.y0<area.y1:area.y1=(bottom+b.y0)/2
        rect=coords(page,area)
        if rect[2]<=rect[0] or rect[3]<=rect[1]:continue
        yield dict(number=m[1].replace(' ',''),page=page.number+1,rect=rect)


@lru_cache(maxsize=4)
def scan(path,digest,size,mtime_ns):
    equations=[]
    paragraphs=[]
    with pdfengine.open(path) as doc:
        if doc.needs_pass:raise ValueError('此 PDF 有密码，暂时无法读取。')
        for page in doc:
            lines=[]
            for block in page.get_text('dict',flags=pdfengine.TEXTFLAGS_DICT & ~pdfengine.TEXT_PRESERVE_IMAGES)['blocks']:
                group=[]
                for line in block.get('lines',[]):
                    text=clean(''.join(sp['text'] for sp in line['spans']))
                    if not text:continue
                    group.append(text)
                    lines.append((text,pdfengine.Rect(line['bbox'])))
                if group:
                    paragraphs.append((' '.join(group),page.number+1,coords(page,block['bbox'])))
            if len(equations)<2500:equations.extend(locate(page,lines))
    return equations,paragraphs


def passages(paragraphs,symbol):
    # Keep case and token boundaries: X is distinct from x and from X1.
    sym=r'(?<![a-zA-Zα-ωΑ-Ω0-9])'+re.escape(symbol)+r'(?![a-zA-Zα-ωΑ-Ω0-9])'
    match=re.compile(sym)
    definition=re.compile(r'(?:(?i:\blet|\bdefine|\bdenote|\bwhere|\bhere|\bwith|设|令|其中|定义)\s*(?:the\s+)?'+sym+
                    r'|'+sym+r'\s*(?i:is\b|are\b|stands for\b|represents?\b|denotes?\b|measures?\b|refers? to\b|equals?\b|表示|代表|为|定义为|指))')
    first=[]
    other=[]
    for text,page,rect in paragraphs:
        hit=match.search(text)
        if not hit:continue
        candidate=definition.search(text)
        group=first if candidate else other
        if len(group)>=80:continue
        center=(candidate or hit).start()
        a=max(0,center-95);b=center+215
        snippet=('…' if a else '')+text[a:b]+('…' if b<len(text) else '')
        group.append(dict(page=page,rect=rect,text=snippet,likely=bool(candidate)))
    return (first+other)[:80]


def render(path,n,rect):
    if type(n) is not int or not isinstance(rect,list) or len(rect)!=4 or not all(
            type(v) in (float,int) and 0<=v<=1 and math.isfinite(v) for v in rect):
        raise ValueError('请重新选择公式区域。')
    with pdfengine.open(path) as doc:
        if doc.needs_pass or not 1<=n<=len(doc):raise ValueError('请检查页码。')
        page=doc[n-1]
        clip=pdfengine.Rect([v*k for v,k in zip(rect,(page.rect.width,page.rect.height)*2)])
        if clip.width<1 or clip.height<1:raise ValueError('选区太小，请重新框选。')
        scale=min(4,1600/clip.width,1100/clip.height)
        image=page.get_pixmap(matrix=pdfengine.Matrix(scale,scale),clip=clip,alpha=False)
        return Response(image.tobytes('png'),mimetype='image/png',headers={'Cache-Control':'no-store'})


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS symbol_definitions(
        id INTEGER PRIMARY KEY AUTOINCREMENT, paper INTEGER NOT NULL,
        symbol TEXT NOT NULL, digest TEXT NOT NULL, page INTEGER NOT NULL,
        rects TEXT NOT NULL, quote TEXT NOT NULL,
        UNIQUE(paper,symbol,digest,page,rects,quote))""")


def definitions(paper,body):
    """Keep confirmed anchors separate from the PDF, annotations and heuristic matches."""
    from reader.pdf import lens, annotations

    digest=body.get('digest')
    op=body.get('op')
    term=body.get('symbol','')
    if not isinstance(term,str):
        raise ValueError('请输入符号。')
    term=clean(term)
    if op in ('bind','scan'):
        lens.pattern(term)
    with s.connect() as db:
        s.check_epoch(db,body)
        docs={k:v for k,v in files(db,paper).items() if db.execute(
            "SELECT 1 FROM papers WHERE digest=? AND trashed=''",(k,)).fetchone()}
        if not isinstance(digest,str) or digest not in docs:
            raise ValueError('原文已变化，请重新打开。')
        if op=='scan':
            ocr={k:dict(db.execute("SELECT page,text FROM ocr_pages WHERE digest=?",(k,)))
                 for k in docs if k!=digest}
        elif op=='bind':
            page,_,_,rects,quote,_=annotations._values(dict(body,style='highlight',tint='yellow'))
            if not quote.strip() or len(quote)>12000:
                raise ValueError('请选中一段简短原文。')
            try:
                with scan_lock,pdfengine.open(docs[digest]) as doc:
                    if doc.needs_pass or page>len(doc):
                        raise ValueError('该页不可用，请重新定位。')
            except (OSError,RuntimeError,pdfengine.FileDataError):
                raise ValueError('暂时无法打开对应 PDF。') from None
            db.execute("""INSERT OR IGNORE INTO symbol_definitions
                (paper,symbol,digest,page,rects,quote) VALUES(?,?,?,?,?,?)""",
                (paper,term,digest,page,rects,quote.strip()))
        elif op=='unlink':
            if type(body.get('id')) is not int:
                raise ValueError('请选择要解除的关联。')
            db.execute("DELETE FROM symbol_definitions WHERE paper=? AND id=? AND digest=?",
                       (paper,body['id'],digest))
        elif op!='links':
            raise ValueError('未知的符号操作。')
        if op!='scan':
            rows=db.execute("""SELECT * FROM symbol_definitions WHERE paper=?
                ORDER BY id DESC""",(paper,))
            return [dict(dict(x),rects=json.loads(x['rects'])) for x in rows if x['digest'] in docs]

    # The open file has already been queried by the local lookup panel.
    # Release the database lock before walking any long supplements.
    matches=[]
    skipped=0
    for sha,pages in ocr.items():
        try:
            hits=lens.lookup(docs[sha],sha,term,pages)
        except (ValueError,OSError,RuntimeError,pdfengine.FileDataError):
            skipped+=1
            continue
        if hits:
            candidates=[x for x in hits if x['tag']]
            selected=candidates[:12] if candidates else [hits[0]]
            matches.extend(dict(x,digest=sha) for x in selected)
    return dict(items=matches,skipped=skipped)


def register(app):
    @app.post('/api/symbols/<int:paper>')
    def symbols(paper):
        return jsonify(definitions(paper,request.get_json()))

    @app.post('/api/equations/<int:paper>')
    def equations(paper):
        body=request.get_json()
        with s.connect() as db:
            s.check_epoch(db,body)
            digest=body.get('digest')
            docs=files(db,paper)
            if not isinstance(digest,str) or digest not in docs:raise ValueError('原文件已变化，请重新打开文献。')
            path=docs[digest]
        op=body.get('op','list')
        if op not in ('list','symbol','image'):raise ValueError('请选择公式预览或符号查询。')
        try:
            with scan_lock:
                if op=='image':return render(path,body.get('page'),body.get('rect'))
                stat=path.stat()
                items,paragraphs=scan(path,digest,stat.st_size,stat.st_mtime_ns)
            if op=='symbol':
                raw=body.get('symbol')
                if not isinstance(raw,str) or not 1<=len(clean(raw))<=40:raise ValueError('请选中一个符号或输入不超过 40 个字符。')
                return jsonify(items=passages(paragraphs,clean(raw)))
            return jsonify(items=items)
        except (OSError,RuntimeError,pdfengine.FileDataError):
            raise ValueError('无法读取此 PDF，可用框选固定公式。') from None
