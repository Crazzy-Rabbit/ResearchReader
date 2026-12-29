"""Read nearby text and candidate mentions using the current article's local PDF text."""
import re
from flask import request, jsonify
from reader import storage as s
from reader.pdf import crossref, lens

# Require an explicit reference, so "(2)" alone is not mistaken for a citation.
KINDS={'E':r'(?:eq(?:uation)?s?\.?|formulas?|公式|式)',
       'F':r'(?:fig(?:ure)?s?\.?|图)','T':r'(?:tab(?:le)?s?\.?|表)'}
NUMBER=r'[a-z]?[0-9]{1,5}(?:[.\-][0-9]{1,4}){0,3}[a-z]?'
PREFIX=r'(?:(extended\s*data|supplementary|supplemental|supp\.?|补充|附)\s*)?'
FOLLOW=re.compile(r'\s*(?:[,，、]?\s*(?:and|or|和|以及|及)|[,，、;；])\s*\(?\s*('+NUMBER+r')\)?(?![a-z0-9]|[.\-][0-9])',re.I)


def matches(text,rx,kind,number,scope):
    for match in rx.finditer(text):
        prefix=(match[1] or '').lower()
        # "Eqs. (1), (2) and (3)" and "Figs. S1, S2".
        last=match
        for i in range(25):
            value=last[2 if i==0 else 1].upper()
            group='extended' if prefix.startswith('extended') else 'sup' if prefix or value.startswith('S') else 'main'
            if kind!='E':
                value=value.removeprefix('S').rstrip('ABCDEFGHIJKLMNOPQRSTUVWXYZ')
            if group in scope and (value==number or group=='sup' and value.removeprefix('S')==number.removeprefix('S')):
                return text[match.start():last.end()].strip()
            last=FOLLOW.match(text,last.end())
            if not last:break
    return ''


def paragraphs(rows,n,anchor=None):
    # Separate columns before joining consecutive lines. Retain the target coordinates.
    left=lambda r:r[2]<.535
    right=lambda r:r[0]>.465
    columns=(sum(left(b) and len(x)>18 for x,b in rows)>=3 and
             sum(right(b) and len(x)>18 for x,b in rows)>=3)
    ordered=[]
    pending=[]
    for t,b in sorted(rows,key=lambda row:(row[1][1],row[1][0])):
        if b[1]>.92 and re.fullmatch(r'(?:page\s*)?[a-z]?\d+(?:\s*/\s*\d+)?',t,re.I):continue
        if columns and (left(b) or right(b)):
            pending.append((t,b))
        else:
            ordered.extend(sorted(pending,key=lambda row:row[1][0]>.465))
            pending.clear()
            ordered.append((t,b))
    ordered.extend(sorted(pending,key=lambda row:row[1][0]>.465))
    groups=[]
    prev=None
    for text,b in ordered:
        # Isolate the selected row before joining prose. A tight line spacing must not
        # cause the adjacent sentence to be dropped with the display equation.
        if anchor:
            x,y,u,v=anchor
            if b[0]<u and b[2]>x and y<=(b[1]+b[3])/2<=v:
                prev=None
                continue
        h=b[3]-b[1]
        if prev:
            delta=b[1]-prev[3]
            same_line=abs(b[1]-prev[1])<.4*h and -.01<b[0]-prev[2]<.04
            continuation=(-.36*h<=delta<.92*h and abs(b[0]-prev[0])<.07 and
                          .68*h<prev[3]-prev[1]<1.38*h and
                          not (delta>.52*h and groups[-1]['text'].endswith(('.','?','!','。','？'))))
        if prev and (same_line or continuation) and len(groups[-1]['text'])<950:
            row=groups[-1]
            row['text']+=' '+text
            a=row['rect']
            row['rect']=[min(a[0],b[0]),min(a[1],b[1]),max(a[2],b[2]),max(a[3],b[3])]
        else:
            groups.append(dict(page=n,rect=list(b),text=text))
        prev=b
    return groups


def passages(pages,page,rect,kind,number,scope,local):
    rx=re.compile(r'(?<![a-z])'+PREFIX+KINDS[kind]+r'\s*\(?\s*('+NUMBER+r')\)?(?![a-z0-9]|[.\-][0-9])',re.I)
    left,top,right,bottom=rect
    before,after,hits=[],[],[]
    truncated=False
    for n,rows in enumerate(pages,1):
        nearby=local and abs(n-page)<=1
        if not nearby and (not number or truncated):continue
        for row in paragraphs(rows,n,rect if local and n==page else None):
            x,y,u,v=row['rect']
            text=row['text']
            mark=matches(text,rx,kind,number,scope) if number else ''
            if mark:
                if len(hits)<400:hits.append(dict(row,match=mark))
                else:truncated=True
            if not nearby or not re.search(r'[a-zA-Z]{3,}|\w[\u3400-\u9fff]',text) or len(text)<10:continue
            # Skip isolated legends, axes and running headers rather than treating them as prose.
            if (y<.079 or y>.923) and not re.search(r'[。！？.!?]$',text):continue
            if len(text.split())<8 and not re.search(r'[。！？.!?]$|[\u3400-\u9fff]{6}',text):continue
            if n==page and (u<=left or x>=right):continue
            if n<page or n==page and (y+v)/2<top:before.append(row)
            if n>page or n==page and (y+v)/2>bottom:after.append(row)
    return dict(before=before[-3:],after=after[:3],hits=hits,truncated=truncated)


def register(app):
    @app.post('/api/around/<int:paper>')
    def around(paper):
        b=request.get_json()
        if not isinstance(b,dict):raise ValueError('请选择一处公式或图表。')
        digest,source=b.get('digest'),b.get('source')
        page,rect=b.get('page'),b.get('rect')
        number,kind,group=b.get('number',''),b.get('kind'),b.get('group','main')
        if (type(page)!=int or page<1 or not isinstance(rect,list) or len(rect)!=4 or
            any(type(x) not in (int,float) or not 0<=x<=1 for x in rect) or rect[0]>=rect[2] or rect[1]>=rect[3] or
            not isinstance(number,str) or not isinstance(kind,str) or kind not in KINDS or
            number and not re.fullmatch(NUMBER,number,re.I) or group not in ('main','sup','extended')):
            raise ValueError('请重新选择公式、图表或编号。')
        with s.connect() as db:
            s.check_epoch(db,b)
            docs=crossref.files(db,paper)
            files={d:(d==source or role in ('补充材料','正文') or parent is None,parent) for d,role,parent in
                   db.execute("SELECT digest,kind,parent_id FROM papers WHERE coalesce(parent_id,id)=? AND trashed=''",(paper,))}
            if any(not isinstance(d,str) or d not in docs or not files.get(d,(False,))[0] for d in (source,digest)):
                raise ValueError('这份文件不在本篇论文中，请重新打开。')
            path=docs[digest]
            ocr=dict(db.execute('SELECT page,text FROM ocr_pages WHERE digest=?',(digest,)))
        try:
            pages=lens.lines(str(path),path.stat().st_mtime_ns,digest)
        except (OSError,RuntimeError,ValueError):
            raise ValueError('这份文件暂时读不到，请核对原件。') from None
        if digest==source and page>len(pages):raise ValueError('页码已变化，请重新选择。')
        if ocr:
            pages=[rows or ([(lens.normalized(ocr[i]),[.02,.02,.98,.98])] if i in ocr else []) for i,rows in enumerate(pages,1)]
        scope={group}
        if files[source][1] and group=='main':
            # An unprefixed label inside an attachment is normally cited as S1 in the main paper.
            scope={'sup'} if not files[digest][1] else {'main','sup'}
        if kind=='E' and number.upper().startswith('S'):scope={'sup'}
        return jsonify(passages(pages,page,rect,kind,number.upper(),scope,digest==source))
