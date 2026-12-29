"""Document-local definitions, original passages and foreground reading time."""
import json
import re
import unicodedata
from functools import lru_cache
from pathlib import Path
import uuid
from reader.pdf import engine as pdfengine
from flask import jsonify, request

from reader import storage as s
from reader.pdf.crossref import scan_lock
from reader.pdf.annotations import _values


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS lens_clips(
        id TEXT PRIMARY KEY, digest TEXT NOT NULL, page INTEGER NOT NULL,
        last_page INTEGER NOT NULL, quote TEXT NOT NULL, rects TEXT NOT NULL,
        created TEXT NOT NULL, UNIQUE(digest,page,quote,rects))""")
    db.execute("""CREATE TABLE IF NOT EXISTS page_atlas(
        digest TEXT PRIMARY KEY, revision INTEGER NOT NULL, ranges TEXT NOT NULL, overrides TEXT NOT NULL)""")
    db.execute("""CREATE TABLE IF NOT EXISTS lens_dwell(
        digest TEXT NOT NULL, page INTEGER NOT NULL, seconds INTEGER NOT NULL,
        PRIMARY KEY(digest,page))""")


def normalized(t):
    return ' '.join(unicodedata.normalize('NFKC',t).replace('\xad','').split())


def pattern(term):
    q=normalized(term)
    if not q or len(q)>64:raise ValueError('请输入 1 至 64 个字符的缩写或符号。')
    # Keep the case of the paper's variables, including Greek letters.
    key=re.sub(r'[\s_^{}]','',q)
    if not key:raise ValueError('请输入缩写或变量名。')
    if len(key)<=12 and re.fullmatch(r'[\wα-ωΑ-Ω]+',key):
        mid=r'[ _^{}]{0,3}'.join(map(re.escape,key))
    else:
        mid=re.escape(q).replace(r'\ ',r'\s+')
    return re.compile(r'(?<![a-zA-Z0-9α-ωΑ-Ω])'+mid+r'(?![a-zA-Z0-9α-ωΑ-Ω])')


def definition(before,after,term):
    # Require either a definitional phrase or a plausible parenthetical expansion.
    if re.search(r'(?:\blet|\bdefine(?:d)?|\bdenote|\bwhere|\bhere|\bwith|\bby|令|定义|其中|设)\s*(?:the\s+)?$',before,re.I):
        return '定义措辞'
    if re.match(r'\s*(?:is\b|are\b|denotes?\b|represents?\b|stands for\b|refers? to\b|measures?\b|is defined as\b|表示|代表|定义为|指的是|为)',after,re.I):
        return '定义措辞'
    letters=re.sub('[^a-zA-Z]','',term).lower()
    if len(letters)>=2:
        if before.rstrip().endswith('(') and after.lstrip().startswith(')'):
            text=before.rstrip()[:-1]
        elif re.match(r'\s*\(',after) and ')' in after:
            text=after.split('(',1)[1].split(')',1)[0]
        else:return ''
        words=[w for w in re.findall('[A-Za-z]+',text) if w.lower() not in ('of','the','and','for','in','to','by')]
        initials=''.join(w[0].lower() for w in words[-len(letters):])
        if initials==letters or (len(words)>1 and len(letters)>=3 and initials and initials[-1]==letters[-1] and initials[0]==letters[0] and term.isupper()):
            return '括号释义'
    return ''


@lru_cache(maxsize=6)
def lines(path,stamp,digest):
    pages=[]
    with scan_lock,pdfengine.open(path) as doc:
        if doc.needs_pass:raise ValueError('该 PDF 需要密码。')
        for page in doc:
            flags=pdfengine.TEXTFLAGS_DICT & ~pdfengine.TEXT_PRESERVE_IMAGES
            rows=[]
            for block in page.get_text('dict',flags=flags)['blocks']:
                for line in block.get('lines',[]):
                    t=normalized(''.join(span['text'] for span in line['spans']))
                    if not t:continue
                    b=(pdfengine.Rect(line['bbox'])*page.rotation_matrix)&page.rect
                    if not b.is_empty:
                        rows.append((t,[round(v/d,6) for v,d in zip(b,(page.rect.width,page.rect.height)*2)]))
            pages.append(rows)
    return pages


def lookup(path,digest,term,ocr):
    rx=pattern(term)
    pages=lines(str(path),path.stat().st_mtime_ns,digest)
    results=[]
    for page,rows in enumerate(pages,1):
        scanned=page in ocr and not any(rx.search(line) for line,_ in rows)
        if scanned:rows=[(normalized(line),None) for line in ocr[page].splitlines()]
        for i,(t,rect) in enumerate(rows):
            hit=rx.search(t)
            if not hit:continue
            lead=' '.join(x for x,_ in rows[max(i-2,0):i])
            tail=' '.join(x for x,_ in rows[i+1:i+3])
            left=(lead+' '+t[:hit.start()])[-145:]
            right=(t[hit.end():]+' '+tail)[:230]
            results.append(dict(page=page,rect=rect,before=left,word=hit[0],after=right,
                                tag=definition(left,right,term),ocr=scanned))
    return results


def clips(db):
    return [dict(dict(x),rects=json.loads(x['rects'])) for x in db.execute("""
        SELECT c.*,coalesce(f.parent_id,f.id) AS paper,f.kind FROM lens_clips c
        JOIN papers f ON f.digest=c.digest JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
        WHERE f.trashed='' AND p.trashed='' ORDER BY c.rowid""")]


def atlas(db,digest,path,b):
    row=db.execute("SELECT revision,ranges,overrides FROM page_atlas WHERE digest=?",(digest,)).fetchone()
    rev,ranges,states=(row[0],json.loads(row[1]),json.loads(row[2])) if row else (0,[],{})
    if b['op']=='atlas-save':
        if rev!=b.get('revision'):
            raise s.Conflict('另一处已更新页码或阅读状态，请重新打开后核对。')
        with pdfengine.open(path) as doc:
            total=len(doc)
        page=b.get('page')
        if type(page)!=int or not 1<=page<=total:
            raise ValueError('页码超出原文范围。')
        if 'state' in b:
            status=b['state']
            if status not in ('skim','deep','unseen','auto'):
                raise ValueError('请选择页面状态。')
            if status=='auto':states.pop(str(page),None)
            else:states[str(page)]=status
        else:
            replace=b.get('replace',page)
            if type(replace)!=int or not 1<=replace<=total:
                raise ValueError('请核对要调整的刊页范围。')
            ranges=[x for x in ranges if x['page']!=replace]
            if not b.get('remove'):
                label=b.get('label')
                end=b.get('end')
                if (type(end)!=int or not page<=end<=total or not isinstance(label,str)
                        or not re.fullmatch(r'[A-Za-z]{0,5}[-.]?[0-9]{1,7}',label,re.ASCII)
                        or not label[0].isalnum()):
                    raise ValueError('请核对 PDF 页码范围和刊页，例如 1356 或 S1。')
                if any(x['page']<=end and x['end']>=page for x in ranges):
                    raise ValueError('和现有页码范围重叠，请先编辑已有范围。')
                ranges.append(dict(page=page,end=end,label=label))
                ranges.sort(key=lambda x:x['page'])
        rev+=1
        db.execute("""INSERT INTO page_atlas VALUES(?,?,?,?) ON CONFLICT(digest) DO UPDATE SET
            revision=excluded.revision,ranges=excluded.ranges,overrides=excluded.overrides""",
            (digest,rev,json.dumps(ranges),json.dumps(states)))
    return dict(revision=rev,ranges=ranges,overrides=states)


def register(app):
    @app.post('/api/lens')
    def lens():
        b=request.get_json()
        op=b.get('op')
        digest=b.get('digest','')
        with s.connect() as db:
            if op in ('add','remove','time','atlas-save'):db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            if op=='remove':
                db.execute('DELETE FROM lens_clips WHERE id=?',(b['id'],))
            if op in ('remove','clips'):return jsonify(items=clips(db))
            file=db.execute("""SELECT f.pdf,p.id FROM papers f JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
                WHERE f.digest=? AND f.digest!='' AND f.trashed='' AND p.trashed=''""",(digest,)).fetchone()
            if not file or Path(file['pdf']).name!=file['pdf']:raise ValueError('该文献已变更，请重新打开。')
            path=s.PDF/file['pdf']
            if op in ('atlas','atlas-save'):
                return jsonify(atlas(db,digest,path,b))
            if op=='add':
                quote=b.get('quote','').strip()
                n,_,_,rects,_,_=_values(dict(page=b.get('page'),style='highlight',tint='yellow',
                    rects=b.get('rects') or [[0,0,1,1]],quote=quote,note=''))
                end=b.get('last') or n
                if type(end)!=int or not n<=end<=1000000 or not quote:raise ValueError('请重新选择原文。')
                added=db.execute("INSERT OR IGNORE INTO lens_clips VALUES(?,?,?,?,?,?,?)",
                    (uuid.uuid4().hex,digest,n,end,quote,rects if b.get('rects') else '[]',s.now_stamp())).rowcount
                return jsonify(items=clips(db),added=added)
            if op=='time':
                for page,seconds in b['visits']:
                    if type(page)!=int or type(seconds)!=int or not 1<=page<=1000000 or not 1<=seconds<=180:
                        raise ValueError('无效的浏览时间。')
                    db.execute("""INSERT INTO studio_visits VALUES(?,?,?,?) ON CONFLICT(digest,minute,page)
                        DO UPDATE SET seconds=seconds+excluded.seconds""",(digest,page,s.now_stamp()[:16],seconds))
                    db.execute("""INSERT INTO lens_dwell VALUES(?,?,?) ON CONFLICT(digest,page)
                        DO UPDATE SET seconds=seconds+excluded.seconds""",(digest,page,seconds))
                return jsonify(ok=True)
            if op=='times':
                data=dict(db.execute('SELECT page,seconds FROM lens_dwell WHERE digest=?',(digest,)))
                for page, in db.execute('SELECT page FROM chapter_views WHERE digest=?',(digest,)):data.setdefault(page,0)
                return jsonify(seconds=data)
            if op!='lookup':raise ValueError('无效操作。')
            term=b['term'].strip()
            rx=pattern(term)
            ocr=dict(db.execute('SELECT page,text FROM ocr_pages WHERE digest=?',(digest,)))
            notes=[dict(page=p,note=note) for p,quote,note in db.execute(
                "SELECT page,quote,note FROM pdf_marks WHERE digest=? AND note!='' ORDER BY page",(digest,))
                   if rx.search(normalized(quote+' '+note))]
            memo=db.execute("SELECT question,methods,findings,insight FROM papers WHERE id=?",(file['id'],)).fetchone()
            excerpts=[]
            for label,field in zip(('科学问题','数据与研究方法','核心发现','研究启发'),memo):
                text=normalized(field or '')
                m=rx.search(text)
                if m:excerpts.append(dict(label=label,text=text[max(0,m.start()-90):m.end()+140]))
            definitions=[dict(t) for t in db.execute('SELECT term,full,meaning FROM reader_terms')
                         if normalized(term) in (normalized(t['term']),normalized(t['full']))]
        try:items=lookup(path,digest,term,ocr)
        except (OSError,RuntimeError,pdfengine.FileDataError):raise ValueError('无法读取本机 PDF 文字层。') from None
        return jsonify(items=items,notes=notes,terms=definitions,excerpts=excerpts)
