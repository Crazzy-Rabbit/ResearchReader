"""Read-only, paragraph-level comparison of two managed local PDFs."""
from collections import Counter, defaultdict
from difflib import SequenceMatcher
import re

from reader.pdf import engine as pdfengine
from flask import request, jsonify

from reader import storage as s
from reader.pdf.pdf_index import HEADER
from reader.pdf.sectionsearch import NUMBER, SIM, SUPP, SUB
from reader.library.versions import file_rows, verified
from reader.pdf.crossref import scan_lock


def heading(line):
    if len(line)>240:return ''
    label=NUMBER.sub('',line)
    if SUPP.fullmatch(label):return 'suppmethods'
    if SIM.fullmatch(label):return 'simulation'
    if SUB.fullmatch(label):return 'application'
    match=HEADER.fullmatch(label)
    return match.lastgroup if match else ''


def text_parts(lines):
    # Reflow line breaks while preserving superscripts, mathematical signs and case.
    text='\n'.join(lines).replace('\xad','')
    text=re.sub(r'(?<=[a-z])-\n(?=[a-z])','',text)
    text=re.sub(r'(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])','',text)
    return ' '.join(text.split())


def paragraphs(blocks,page_height):
    """Respect column boundaries even if neighboring columns share a PDF block."""
    lines=[]
    previous=None
    for block in blocks:
        for i,line in enumerate(block.get('lines',[])):
            text=''.join(t['text'] for t in line['spans']).strip()
            if not text:continue
            box=pdfengine.Rect(line['bbox'])
            if (box.y1<page_height*.08 or box.y0>page_height*.92) and re.fullmatch(r'(?:page\s*)?\d+(?:\s*(?:of|/)\s*\d+)?',text,re.I):
                continue
            label=heading(text)
            if lines:
                # Some publishers store each wrapped line as a separate block.
                h=max(previous.height,box.height,1)
                continuation=(abs(previous.x0-box.x0)<h and 0<box.y0-previous.y0<1.3*h
                              and previous.width>8*h and not re.search(r'[.!?。！？]$',lines[-1]))
                new_column=box.x0>previous.x1+h or box.x1<previous.x0-h or box.y1<previous.y0
                if label or new_column or (i==0 and not continuation) or len(lines)>55:
                    yield '',text_parts(lines),rect
                    lines=[]
            if label:
                yield label,text,box
            else:
                rect=(rect|box) if lines else box
                lines.append(text)
                previous=box
    if lines:yield '',text_parts(lines),rect


def extract(path):
    groups=defaultdict(list)
    section='front'
    skipped=0
    size=0
    try:
        doc=pdfengine.open(path)
    except Exception:
        raise ValueError('无法读取 PDF，请检查文件。') from None
    with doc:
        if doc.needs_pass:raise ValueError('文件需要密码，暂时无法比较。')
        for n,page in enumerate(doc,1):
            page_text=False
            try:
                blocks=page.get_text('dict',flags=pdfengine.TEXTFLAGS_TEXT & ~pdfengine.TEXT_PRESERVE_LIGATURES)['blocks']
            except Exception:
                skipped+=1
                continue
            for label,text,rect in paragraphs(blocks,page.cropbox.height):
                page_text=True
                size+=len(text)
                if size>1800000:
                    raise ValueError('这份文献的文字量过大，建议先选取单篇 PDF。')
                if label:section=label
                p=rect*page.rotation_matrix
                dims=(page.rect.width,page.rect.height)*2
                r=[round(min(1,max(0,x/w)),6) for x,w in zip(p,dims)]
                groups[section].append(dict(page=n,text=text,rect=r))
            if not page_text:skipped+=1
        if not groups:raise ValueError('有一份 PDF 没有可提取的文字层。请改用带文字层的版本。')
        return groups,skipped


TOKEN=re.compile(r'[\u3400-\u9fff]|[^\W\d_\u3400-\u9fff]+|\d+|_|\S')


def changed(a,b):
    """Character ranges, computed over word tokens. JS receives strings, not UTF-16 offsets."""
    parts=[]
    for row in (a,b):
        words=list(TOKEN.finditer(row['text']))
        parts.append(words)
        row['chunks']=[]
    matcher=SequenceMatcher(None,*[[x[0] for x in words] for words in parts])
    for op,i,j,k,l in matcher.get_opcodes():
        for row,words,start,end in ((a,parts[0],i,j),(b,parts[1],k,l)):
            if start==end:continue
            text=row['text']
            low=words[start].start()
            high=words[end].start() if end<len(words) else len(text)
            row['chunks'].append([op!='equal',text[low:high]])


def matching_pairs(a,b):
    """Maximum-weight ordered matching on sparse candidate pairs."""
    postings=defaultdict(list)
    counters=[]
    for y,text in enumerate(b):
        words=Counter(TOKEN.findall(text.casefold()))
        counters.append(words)
        for t in words:postings[t].append(y)
    # Prefix maxima let multiple simultaneous edits compete for a paragraph.
    # Never reuse a line on either side. Visit candidate columns in reverse.
    best=[(0,None)]*(len(b)+1)
    def prefix(end):
        top=(0,None)
        while end:
            if best[end][0]>top[0]:top=best[end]
            end-=end&-end
        return top
    for x,text in enumerate(a):
        words=Counter(TOKEN.findall(text.casefold()))
        center=x*len(b)//len(a)
        candidates=set(range(max(center-4,0),min(center+5,len(b))))
        for t in words:
            if len(postings[t])<=10:candidates.update(postings[t])
        for y in sorted(candidates,reverse=True):
            other=counters[y]
            score=2*sum((words&other).values())/max(1,sum(words.values())+sum(other.values()))
            if score<=.53:continue
            value,prev=prefix(y)
            proposal=(value+score-.53,(x,y,prev))
            after=y+1
            while after<=len(b):
                if best[after][0]<proposal[0]:best[after]=proposal
                after+=after&-after
    chain=prefix(len(b))[1]
    pairs=[]
    while chain:
        x,y,chain=chain
        pairs.append((x,y))
    return reversed(pairs)


def align(left,right):
    """Use exact anchors first. Within changed spans match by shared words, in order."""
    a=[p['text'] for p in left]
    b=[p['text'] for p in right]
    for op,i,j,k,l in SequenceMatcher(None,a,b,autojunk=len(b)>1500).get_opcodes():
        if op=='equal':
            yield from (('same',left[x],right[y]) for x,y in zip(range(i,j),range(k,l)))
            continue
        if op=='replace':
            start_a,start_b=i,k
            for u,v in matching_pairs(a[i:j],b[k:l]):
                x,y=start_a+u,start_b+v
                yield from (('del',left[r],None) for r in range(i,x))
                yield from (('add',None,right[r]) for r in range(k,y))
                if a[x]==b[y]:
                    yield 'same',left[x],right[y]
                else:
                    changed(left[x],right[y])
                    yield 'edit',left[x],right[y]
                i,k=x+1,y+1
        yield from (('del',left[r],None) for r in range(i,j))
        yield from (('add',None,right[r]) for r in range(k,l))


def compare(a,b):
    with scan_lock:
        left,skipa=extract(a)
        right,skipb=extract(b)
    rows=[]
    for section in dict.fromkeys([*left,*right]):
        for kind,first,second in align(left[section],right[section]):
            rows.append(dict(section=section,kind=kind,sides=[first,second]))
    return dict(rows=rows,skipped=[skipa,skipb])


def register(app):
    @app.post('/api/version-diff')
    def version_diff():
        body=request.get_json()
        ids=body.get('src'),body.get('dst')
        if any(type(x)!=int for x in ids) or ids[0]==ids[1]:
            raise ValueError('请选择两份不同的 PDF。')
        with s.connect() as db:
            s.check_epoch(db,body)
            files={r['id']:r for r in file_rows(db) if r['root']==r['id'] or r['kind']=='其他版本'}
            if not all(i in files for i in ids):raise ValueError('只支持有效的正文和其他版本。')
            a,b=[files[i] for i in ids]
            if body.get('digests')!=[a['digest'],b['digest']]:
                raise ValueError('所选文件已变更，请刷新后重试。')
            if a['digest']==b['digest']:raise ValueError('两份 PDF 的文件内容相同。')
        return jsonify(compare(verified(a),verified(b)))
