"""Local caption and numbered-reference extraction. No PDF is changed or sent out."""
from functools import lru_cache
from pathlib import Path
import re
import threading
import unicodedata

from reader.pdf import engine as pdfengine
from flask import jsonify, request, Response
from reader.knowledge import connections
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS xref_targets(
        paper INTEGER NOT NULL, origin TEXT NOT NULL, label TEXT NOT NULL,
        digest TEXT NOT NULL, page INTEGER NOT NULL, revision TEXT NOT NULL,
        PRIMARY KEY(paper,origin,label))""")


caption = re.compile(
    r'^(?:(supplementary|supplemental|supp\.?|extended\s*data|补充|附)\s*)?'
    r'(figures?|figs?\.?|tables?|tabs?\.?|notes?|methods?|图|表|说明|注|方法)\s*'
    r'([sS]?)\s*(\d{1,4}(?:[-‐‑]\d{1,3})?)([a-z]?)(?![a-z0-9])', re.I)
refhead = re.compile(r'^(?:\d+\.?\s*)?(?:references?(?:\s+and\s+notes)?|bibliography|literature cited|参考文献|引用文献|参考资料)\s*[:.]?$',re.I)
refnum = re.compile(r'^(?:\[(\d{1,4})\]|\((\d{1,4})\)|(\d{1,4})[.)、](?!\d)|(\d{1,4})(?=\s+[A-Z\u3400-\u9fff]|$))\s*(.*)')
endref = re.compile(r'^(?:supplementary (?:material|information)|extended data|acknowled[g]?e?ments?|author contributions?|competing interests?|publisher.s note|data availability|appendix|致谢|附录|补充材料)\s*[:.]?$',re.I)
doi_pattern = re.compile(r'\b10\.\d{4,9}/[-_.;()/:A-Za-z0-9+]+',re.I)
heading=re.compile(r'^(?:\d+(?:\.\d+)*[.)]?\s*)?(?:abstract|introduction|background|summary|'
                   r'(?:supplementary |supplemental |online |materials and |statistical )?(?:methods|results|figures|tables|notes)|'
                   r'discussion|conclusions?|references|参考文献|摘要|研究背景|研究方法|统计方法|补充方法|结果|讨论|结论|附录)\s*[:.]?$',re.I)
scan_lock=threading.Lock()


division=re.compile(
    r'^(?:(supplementary|supplemental|supp\.?|补充)\s*)?'
    r'(appendix|app\.|附录|section|sec\.|章节|节|note|说明)\s*(?:[（(]\s*)?'
    r'(?P<no>[A-Z]?\d{1,4}(?:[.-]\d{1,3}){0,3}[a-z]?|[A-Z](?:\.\d{1,3}){0,3})(?![a-z0-9])(?:[)）])?',re.I)
short_heading=re.compile(r'^(S\d{1,4}(?:[.-]\d{1,3}){0,3})\s*[.、:：–—\-]?\s+(?=[A-Z\u3400-\u9fff])')
def division_target(line):
    m=division.match(line)
    if not m:
        short=short_heading.match(line)
        if not short:return
        num=short[1];prefix='S';kind='section';tail=line[short.end():]
        raw=short[1]
    else:
        prefix,kind,num=m.groups()
        tail=line[m.end():].strip()
        raw=m[0]
    if len(line)>210 or re.match(r'^(?:contains?|shows?|is|are|in|of|for|and|or|provides?|describes?|lists?|presents?|summari[zs]es?|from|to|was|were|will|gives?|details? the)\b|^[),，;]|^(?:见|给出|中|描述|为|所示|和|与)',tail,re.I):
        return
    ident='A' if kind.lower() in ('appendix','app.','附录') else 'N' if kind.lower() in ('note','说明') else 'S'
    if ident=='S' and not (prefix or num.upper().startswith('S') or kind in ('节','章节')) and not num[0].isdigit():
        return
    num=num.upper()
    if num.startswith('S') and len(num)>1 and num[1].isdigit():
        if ident!='A':num=num[1:]
        prefix='S'
    # Named headings in a supplement may omit the word "Supplementary".
    confidence=4 if re.match(r'[.:|：–—\-]',tail) else 3 if not tail or re.match(r'[A-Z\u3400-\u9fff]',tail) else 1
    if re.search(r'\.{3,}\s*\d+$',tail):confidence=0
    return dict(key=ident+num,part='',supplement='sup' if prefix else '',
                title=line,confidence=confidence,raw=raw)

def find_caption(line):
    if re.fullmatch(r'(?:(?:supplementary|supplemental|supp\.?)\s+notes?|补充说明)\s*[:.]?',line,re.I):
        return dict(key='N0',part='',supplement='sup',confidence=4,title=line,raw=line)
    if re.fullmatch(r'(?:(?:[A-Z]?\d+[.)]?)\s+)?(?:(?:supplementary|supplemental|supp\.?)\s+)?(?:(?:materials and |statistical )?methods?|补充方法|研究方法)\s*[:.]?',line,re.I):
        return dict(key='M0',part='',supplement='sup' if re.search(r'supp|补充',line,re.I) else '',confidence=4,title=line,raw=line)
    match=caption.match(line)
    if not match:
        return division_target(line)
    prefix,kind,extra,num,part=match.groups()
    group='extended' if prefix and prefix.casefold().startswith('extended') else 'sup' if prefix or extra else ''
    letter={'t':'T','表':'T','f':'F','图':'F','m':'M','方':'M'}.get(kind[0].casefold(),'N')
    tail=line[match.end():].strip()
    if re.match(r'^(?:shows?|presents?|illustrates?|describes?|depicts?|provides?|lists?|contains?|summari[zs]es?|is|was|and|in|of|from|to|for|we|that)\b|^(?:所示|显示|可见|中|和|与|及)|^[),，;]',tail,re.I):
        return
    # Contents pages and running text are lower-quality than real legends.
    confidence=4 if re.match(r'^[.:|：．–—\-]',tail) else 3 if not tail or re.match(r'^[A-Z\u3400-\u9fff]',tail) else 1
    if re.search(r'\.{3,}\s*\d+$',tail):
        confidence=0
    return dict(key=letter+re.sub('[‐‑]','-',num),part=part.lower(),supplement=group,
                confidence=confidence,title=line[:230],raw=match[0])


def extract_lines(doc):
    # Use PDF block ordering so two-column reference lists are not interleaved.
    for page in doc:
        rect=page.rect
        page_dict=page.get_text('dict',flags=pdfengine.TEXTFLAGS_DICT & ~pdfengine.TEXT_PRESERVE_IMAGES)
        for block in page_dict['blocks']:
            for line in block.get('lines',[]):
                raw=''.join(span['text'] for span in line['spans'])
                text=' '.join(unicodedata.normalize('NFKC',raw).replace('\xad','').split())
                if not text:
                    continue
                bbox=pdfengine.Rect(line['bbox'])*page.rotation_matrix
                coords=[round(min(1,max(0,a/b)),5) for a,b in zip(bbox,(rect.width,rect.height)*2)]
                yield text,page.number+1,coords


def parse(lines,outline=None):
    captions=[]
    refs={}
    inside=False
    current=None
    for text,page,rect in lines:
        if outline is not None and heading.fullmatch(text) and len(outline)<2500:
            if not outline or (outline[-1]['title'],outline[-1]['page'])!=(text,page):
                outline.append(dict(title=text,page=page,rect=rect))
        anchor=find_caption(text)
        if anchor and len(captions)<12000:
            captions.append(dict(**anchor,page=page,rect=rect))
        if refhead.fullmatch(text):
            inside=True
            current=None
            continue
        if inside and endref.fullmatch(text):
            inside=False
            current=None
        if not inside:
            continue
        m=refnum.match(text)
        if m:
            number=int(next(x for x in m.groups()[:4] if x))
            trail=m[5].strip()
            if number and (not trail or re.match(r'^[^\d]',trail)) and (trail or number==len(refs)+1):
                if number in refs:
                    current=None
                    continue
                current=dict(number=number,text=trail,page=page,rect=rect)
                refs[number]=current
                continue
        # Author–date lists often have no numeric labels. Keep a negative internal id
        # so these entries cannot accidentally satisfy a numeric in-text citation.
        if not any(n>0 for n in refs) and re.match(r"^[A-ZÀ-Þ][^\s,]{1,45}(?:,?\s+[A-Z]\.?[,.\s]|,\s+[A-Z][a-z]+|\s+et al\.|\s+\(?[12]\d{3})",text):
            if current is None or re.search(r'\b(?:19|20)\d{2}',text[:160]) or re.search(r'\b(?:19|20)\d{2}',current['text']):
                current=dict(number=-len(refs)-1,text=text,page=page,rect=rect)
                refs[current['number']]=current
                continue
        if current and len(current['text'])<1300 and not text.isdigit() and page-current['page']<=1:
            before=current['text']
            current['text']=(before.rstrip('-')+('' if before.endswith('-') else ' ')+text).strip()
    return captions,[r for n,r in sorted(refs.items(),key=lambda x:abs(x[0])) if len(r['text'])>=10]


@lru_cache(maxsize=20)
def scan(path,digest,size,mtime_ns):
    with pdfengine.open(path) as doc:
        if doc.needs_pass:
            raise ValueError('此文件有密码，无法提取文内链接。')
        outline=[]
        captions,refs=parse(extract_lines(doc),outline)
        bookmarks=[dict(title=title,page=n) for level,title,n in doc.get_toc() if 1<=n<=len(doc)]
        for row in bookmarks:
            anchor=find_caption(row['title'].strip())
            if anchor and anchor['key'][0] in 'ASN' and not any(
                    x['key']==anchor['key'] and x['page']==row['page'] for x in captions):
                captions.append(dict(**anchor,page=row['page'],rect=None))
        return dict(total=len(doc),captions=[c for c in captions if c['key']!='M0'],
                    methods=[c for c in captions if c['key']=='M0'],refs=refs,outline=bookmarks or outline)


def local_matches(refs,library,paper):
    by_doi={}
    titles={}
    for num,item in library.items():
        if paper==num:
            continue
        if item['doi']:
            by_doi.setdefault(item['doi'].casefold(),set()).add(num)
        for value in (item['title'],item['raw']):
            key=connections.norm(value)
            if len(key)>=22 or len(re.findall('[\u3400-\u9fff]',key))>=8:
                titles.setdefault(key,set()).add((num,item['doi'].casefold()))
    output=[]
    for ref in refs:
        match=doi_pattern.search(ref['text'])
        doi=match[0].casefold().rstrip('.,;') if match else ''
        if doi.endswith(')') and doi.count('(')<doi.count(')'):
            doi=doi[:-1]
        hits=by_doi.get(doi,set())
        method='DOI'
        if not hits:
            text=connections.norm(ref['text'])
            hits={n for key,items in titles.items() if key in text for n,d in items if not doi or not d or doi==d}
            method='题名'
        output.append(dict(**ref,matches=sorted(hits),method=method if hits else ''))
    return output


def files(db,paper):
    rows=db.execute("""SELECT f.digest,f.pdf FROM papers f JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
         WHERE p.id=? AND p.trashed='' AND f.digest!=''""",(paper,))
    return {d:s.PDF/p for d,p in rows if p and Path(p).name==p and p.lower().endswith('.pdf')}


def mapping(db,paper,origin):
    return {r['label']:dict(r) for r in db.execute(
        'SELECT label,digest,page,revision FROM xref_targets WHERE paper=? AND origin=?',(paper,origin))}


def register(app):
    @app.post('/api/crossref/<int:paper>')
    def crossref(paper):
        data=request.get_json()
        op=data.get('op','index')
        origin=data.get('origin','')
        target=data.get('digest','')
        with s.connect() as db:
            s.check_epoch(db,data)
            documents=files(db,paper)
            if origin not in documents or target not in documents:
                raise ValueError('找不到原 PDF，请重新打开文献。')
            path=documents[target]
        if op=='follow':
            from reader.pdf.companion import catalogue, related
            if target==origin:raise ValueError('请选择正文与另一份附件。')
            try:
                def read(sha,supplement):
                    p=documents[sha]
                    return catalogue(str(p),p.stat().st_mtime_ns,sha,supplement)
                return jsonify(pairs=related(read(origin,False),read(target,True)))
            except (OSError,RuntimeError,pdfengine.FileDataError):
                raise ValueError('这份 PDF 的文字暂时无法读取。') from None
        if op=='magnify':
            page=data.get('page')
            try:
                with scan_lock,pdfengine.open(path) as doc:
                    if doc.needs_pass or type(page) is not int or not 1<=page<=doc.page_count:
                        raise ValueError('无法放大，请核对文件和页码。')
                    pg=doc[page-1]
                    scale=min(8,3600/max(pg.rect.width,pg.rect.height))
                    raster=pg.get_pixmap(matrix=pdfengine.Matrix(scale,scale),alpha=False)
                    return Response(raster.tobytes('jpeg',jpg_quality=94),mimetype='image/jpeg')
            except (OSError,RuntimeError,pdfengine.FileDataError):
                raise ValueError('图像渲染失败，请稍后重试。') from None
        if op=='index':
            try:
                stat=path.stat()
                with scan_lock:
                    result=scan(path,target,stat.st_size,stat.st_mtime_ns)
            except (OSError,RuntimeError,pdfengine.FileDataError):
                raise ValueError('本机无法解析此文件，可手动输入页码。') from None
            with s.connect() as db:
                s.check_epoch(db,data)
                refs=local_matches(result['refs'],connections.library(db),paper) if result['refs'] else []
                return jsonify(**{**result,'refs':refs},saved=mapping(db,paper,origin))
        if op not in ('pin','remove'):
            raise ValueError('不支持的定位操作。')
        key=data.get('label','')
        if not isinstance(key,str) or not re.fullmatch(r'(?:sup|extended|main):(?:[FTNM]\d{1,4}(?:-\d{1,3})?[a-z]?|[ASN](?:[A-Z]?\d{1,4}|[A-Z])(?:[.-]\d{1,3}){0,3}[A-Z]?)',key):
            raise ValueError('请选择有效的图表或补充说明编号。')
        page=data.get('page')
        if op=='pin':
            try:
                with scan_lock,pdfengine.open(path) as doc:
                    valid=not doc.needs_pass and type(page) is int and 1<=page<=doc.page_count
            except (OSError,RuntimeError,pdfengine.FileDataError):
                valid=False
            if not valid:
                raise ValueError('请核对目标文件和页码。')
        with s.connect() as db:
            s.check_epoch(db,data)
            if files(db,paper)!=documents:
                raise ValueError('附件已变化，请重新打开文献。')
            old=mapping(db,paper,origin).get(key,{})
            if old.get('revision','')!=data.get('revision',''):
                raise s.Conflict('另一个窗口已调整此链接，请重开阅读器核对。')
            if op=='remove':
                db.execute('DELETE FROM xref_targets WHERE paper=? AND origin=? AND label=?',(paper,origin,key))
            else:
                db.execute('INSERT OR REPLACE INTO xref_targets VALUES(?,?,?,?,?,?)',
                           (paper,origin,key,target,page,s.now_stamp()))
            return jsonify(saved=mapping(db,paper,origin))
