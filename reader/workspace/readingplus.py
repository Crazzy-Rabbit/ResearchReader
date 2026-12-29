"""Local-only citation contexts, text-layer inspection and library diagnostics."""
import re
import sqlite3
import unicodedata
from pathlib import Path
from collections import defaultdict
from functools import lru_cache

from reader.pdf import engine as pdfengine
from flask import jsonify,request
from reader.knowledge import connections
from reader.pdf import crossref
from reader.library import versions
from reader import storage as s

NUM=re.compile(r'\[\s*\d{1,4}(?:\s*[,，;；–—−-]\s*\d{1,4})*\s*\]|\(\s*\d{1,3}(?:\s*[,，;；–—−-]\s*\d{1,3})*\s*\)')
YEAR=re.compile(r'\b(?:19|20)\d{2}[a-z]?\b',re.I)
AUTHOR=re.compile(r"\b([A-ZÀ-Þ][^\W\d_]*(?:['’-]\w+)*)(?:\s+et\s+al\.?|\s+(?:and|&)\s+[A-Z][\w'-]+)?[,\s(]+((?:19|20)\d{2}[a-z]?)\b")
def numbers(label):
    for part in re.split('[,，;；]',label):
        nums=[int(n) for n in re.findall(r'\d+',part)]
        if nums and nums[-1]-nums[0]<=100:
            yield from range(nums[0],nums[-1]+1)

def shortlist(db,paper):
    lib=connections.library(db,num=paper)
    if not lib:raise ValueError('未找到这篇文献。')
    item=lib[paper]
    probes=set()
    if item['doi']:probes.add(item['doi'].split('/')[-1][:28])
    for name in (item['title'],item['raw']):
        words=re.findall(r'[^\W_]{3,}',name.casefold())
        probes.update(w[:9] for w in sorted(words,key=len,reverse=True)[:3])
    path=s.DATA/'search.sqlite3'
    if not path.exists():raise ValueError('请等待本地全文索引完成。')
    files={f['digest']:f for f in versions.file_rows(db) if f['root']!=paper}
    cache=sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)
    found=set()
    try:
        known={x[0] for x in cache.execute("SELECT sha FROM indexed WHERE readable>0")}
        if probes:
            terms=' OR '.join('"'+p.replace('"','""')+'"' for p in probes if len(p)>=3)
            titles={connections.norm(t) for t in (item['title'],item['raw']) if t}
            if terms:
                for sha,content in cache.execute('SELECT sha,content FROM pages WHERE pages MATCH ?',(terms,)):
                    if sha not in files or sha in found:continue
                    if item['doi'] and item['doi'].lower() in content.lower().replace(' ',''):
                        found.add(sha)
                        continue
                    text=connections.norm(content)
                    # Include split references that continue on the next page.
                    if any(len(t)>=8 and (t[:max(15,len(t)//2)] in text or t[-max(15,len(t)//2):] in text) for t in titles):
                        found.add(sha)
    finally:cache.close()
    return dict(files=[f['id'] for sha,f in files.items() if sha in found],indexed=len(known & files.keys()),total=len(files))

@lru_cache(maxsize=8)
def read_lines(path,digest,stamp):
    rows=[]
    with crossref.scan_lock,pdfengine.open(path) as doc:
        for page in doc:
            flags=pdfengine.TEXTFLAGS_DICT & ~pdfengine.TEXT_PRESERVE_IMAGES
            for block in page.get_text('dict',flags=flags)['blocks']:
                for line in block.get('lines',[]):
                    parts=[]
                    for span in line['spans']:
                        t=unicodedata.normalize('NFKC',span['text']).replace('\xad','')
                        if span['flags']&1 and re.fullmatch(r'\d{1,3}(?:[,–−-]\d{1,3})*',t.strip()):
                            t='['+t.strip()+']'
                        parts.append(t)
                    text=' '.join(''.join(parts).split())
                    if not text:continue
                    b=pdfengine.Rect(line['bbox'])*page.rotation_matrix
                    rect=[round(min(1,max(0,x/y)),6) for x,y in zip(b,(page.rect.width,page.rect.height)*2)]
                    rows.append((text,page.number+1,rect))
    return rows

def contexts(rows,lib):
    start=next((i for i,r in enumerate(rows) if crossref.refhead.fullmatch(r[0])),None)
    if start is None:
        start=next((i for i,r in enumerate(rows) if i>len(rows)//4 and re.match(r'^(?:\[1\]|1[.)])\s*[A-Z][^\s]*,?\s+[A-Z]',r[0])),None)
        if start is None:return []
        section=[('References',0,[])]+rows[start:]
    else:section=rows[start:]
    refs=crossref.local_matches(crossref.parse(section)[1],lib,None)
    hits=[r for r in refs if r['matches']]
    if not hits:return []
    ids={h['number']:h for h in hits if h['number']>0}
    authors=defaultdict(list)
    for ref in refs:
        name=re.match(r"^[^\W\d_]+(?:['’-]\w+)*",ref['text'])
        year=YEAR.search(ref['text'])
        if name and year:authors[name[0].lower(),year[0].lower()].append(ref)
    result=[]
    for i,(line,page,rect) in enumerate(rows[:start]):
        matches={}
        for m in NUM.finditer(line):
            if m[0].startswith('(') and (not line[:m.start()].strip() or re.search(r'(?:eq\.?|equation|fig\.?|table|=)\s*$',line[:m.start()],re.I)):continue
            for num in numbers(m[0]):
                if num in ids:matches[m[0]]=ids[num]
        for m in AUTHOR.finditer(line):
            refs_here=authors[m[1].lower(),m[2].lower()]
            if len(refs_here)==1 and refs_here[0]['matches']:matches[m[0]]=refs_here[0]
        for label,ref in matches.items():
            before=' '.join(t for t,p,_ in rows[max(0,i-2):i] if p==page)[-155:]
            after=' '.join(t for t,p,_ in rows[i+1:min(start,i+3)] if p==page)[:155]
            result.append(dict(page=page,rect=rect,quote=line,before=before,after=after,label=label,
                               ref=ref['text'],method=ref['method'],bibliography=False))
    if not result:
        result=[dict(page=h['page'],rect=h['rect'],quote=h['text'],before='',after='',label='',ref='',method=h['method'],bibliography=True) for h in hits]
    return result

def inspect(db):
    lib=connections.library(db)
    states={(a,b):k for a,b,k in db.execute('SELECT * FROM edition_pairs')}
    issues=[]
    for x in connections.duplicate_list(lib,states):
        if x['state']=='candidate':
            issues.append(dict(id=x['a'],other=x['b'],type='similar',hint='、'.join(x['labels'])))
    for num,r in lib.items():
        fields=[]
        if not r['title'].strip() or re.fullmatch(r'(?i)(?:untitled|无标题|未命名|.*\.pdf)',r['title'].strip()):fields.append('题名')
        if not re.sub(r'[\W\d_]+','',r['journal']):fields.append('期刊')
        if not YEAR.search(r['journal']):fields.append('年份')
        if fields:issues.append(dict(id=num,type='meta',hint='请核对'+'、'.join(fields)))
        if versions.SUPP.search(r['title']) or any(versions.SUPP.search(Path(x).stem) for x in r['source'].splitlines()):
            issues.append(dict(id=num,type='supp',hint='独立记录的题名或文件名像补充材料，请核对归属'))
    return issues

def register(app):
    @app.post('/api/reading-plus')
    def plus():
        b=request.get_json()
        op=b.get('op')
        with s.connect() as db:
            s.check_epoch(db,b)
            if op=='health':return jsonify(items=inspect(db))
            if op=='shortlist':return jsonify(shortlist(db,b['paper']))
            files=versions.file_rows(db)
            if op=='citations':
                lib=connections.library(db,num=b['paper'])
                if not lib:raise ValueError('请重新打开文献。')
                picked=[f for f in files if f['id'] in b['ids'] and f['root'] not in lib][:4]
            elif op=='layers':
                file=next((f for f in files if f['digest']==b['digest']),None)
                if not file:raise ValueError('PDF 已变更。')
                saved={n for n, in db.execute('SELECT page FROM ocr_pages WHERE digest=?',(b['digest'],))}
            else:raise ValueError('无效请求。')
        if op=='layers':
            first,last=b['first'],b['last']
            todo=[]
            with pdfengine.open(versions.verified(file)) as doc:
                if not 1<=first<=last<=len(doc):raise ValueError('请核对起止页。')
                for n in range(first,last+1):
                    if n not in saved and (not b.get('blank') or not doc[n-1].get_text().strip()):todo.append(n)
            return jsonify(pages=todo)
        items=[];skipped=0
        for f in picked:
            try:
                path=s.PDF/Path(f['pdf']).name
                lines=read_lines(str(path),f['digest'],path.stat().st_mtime_ns)
                for h in contexts(lines,lib):
                    items.append(dict(h,paper=f['root'],digest=f['digest'],kind='正文' if f['id']==f['root'] else f['kind']))
            except (OSError,RuntimeError,ValueError,pdfengine.FileDataError):skipped+=1
        return jsonify(items=items,skipped=skipped)
