"""Local phrase, all-term and any-term search across notes, marks and PDF sections."""
import json
import re
import sqlite3
from reader.pdf import pdf_index
from reader import storage as s
from reader.pdf import sectionsearch


def terms(query,mode):
    q=pdf_index.normal(str(query))[:250]
    if mode=='phrase':
        return [q] if q else []
    parts=re.findall(r'"([^"]+)"|“([^”]+)”|([^\s"“”]+)',q)
    words=list(dict.fromkeys(''.join(p).strip() for p in parts if ''.join(p).strip()))
    if len(words)>18:
        raise ValueError('请减少关键词，或选择「完整短语」。')
    return words


def snippet(text,words,any_term):
    folded=text.lower()
    points=[(folded.find(w.lower()),w) for w in words]
    found=sorted((i,w) for i,w in points if i>=0)
    if not found or (not any_term and len(found)!=len(points)):
        return None
    ranges=[]
    for at,w in found:
        a=max(0,at-120);b=min(len(text),at+len(w)+170)
        if ranges and ranges[-1][1]>=a:
            ranges[-1][1]=max(b,ranges[-1][1])
        else:
            ranges.append([a,b])
    summary=' … '.join(text[a:b] for a,b in ranges)
    return ('… '+summary if ranges[0][0] else summary)+(' …' if ranges[-1][1]<len(text) else ''),found[0][1]


def page_rows(path,words,any_term):
    db=sqlite3.connect(path.as_uri()+'?mode=ro',uri=True)
    try:
        tables={name for name, in db.execute("SELECT name FROM sqlite_master WHERE name IN ('passage_pages','section_pages')")}
        sql="SELECT sha,num,content FROM pages"
        params=()
        long=[w for w in words if len(w)>=3]
        if long and (not any_term or len(long)==len(words)):
            sep=' OR ' if any_term else ' AND '
            sql+=' WHERE pages MATCH ?'
            params=(sep.join('"'+w.replace('"','""')+'"' for w in long),)
        for digest,num,text in db.execute(sql,params):
            row=None
            if 'passage_pages' in tables:
                row=db.execute("SELECT parts FROM passage_pages WHERE sha=? AND num=?",(digest,num)).fetchone()
            if not row and 'section_pages' in tables:
                row=db.execute("SELECT parts FROM section_pages WHERE sha=? AND num=?",(digest,num)).fetchone()
            yield digest,int(num),text,json.loads(row[0]) if row else []
    finally:
        db.close()


def method_hits(db,ranks,limited,words,either,paragraph):
    from reader.knowledge import methods
    labels={**methods.CRITERIA,**methods.SIMULATION,**{a['key']:a['label'] for a in methods.axes(db)}}
    extras={}
    for card,body in db.execute("SELECT card,body FROM reader_summaries WHERE kind='method' AND origin='Codex'"):
        extras.setdefault(card,[]).append(('补充解读',body))
    for row in db.execute("SELECT * FROM method_cards WHERE archived=0 ORDER BY changed DESC,id DESC"):
        m=methods.card(row)
        linked=[i for i in m['papers'] if i in ranks]
        if not linked and (limited or m['papers']):continue
        fields=[('名称与分类',m['name']+' '+m['series'])]
        fields.extend((labels[k],v) for k,v in m['fields'].items() if k in labels and k not in ('path','inspiration'))
        fields.extend(extras.get(m['id'],[]))
        pieces=[(k,pdf_index.normal(v)) for k,v in fields if v]
        # Prefer a single matching dimension over a hit stitched from multiple fields.
        if not paragraph:pieces.append(('多项内容',' '.join(v for _,v in pieces)))
        for label,value in pieces:
            match=snippet(value,words,either)
            if match:
                yield dict(id=linked[0] if linked else 0,card=m['id'],title=m['name'],label='方法卡 · '+label,
                           text=match[0],page=None,section='',digest='',proof=None,query=match[1])
                break


def search(b,cache):
    mode=b.get('mode','phrase')
    words=terms(b.get('q',''),mode)
    if not words:return dict(total=0,papers=0,terms=[],items=[])
    either=mode=='any'
    paragraph=mode=='paragraph'
    scope=b.get('scope','all')
    section=b.get('section','')
    if section:scope='pdf'
    page=max(1,int(b.get('page',1)))
    group=str(b.get('project') or '')
    category=b.get('category')
    hits=[];files={};supplements=set()
    with s.connect() as db:
        data={x['paper']:json.loads(x['data']) for x in db.execute("SELECT paper,data FROM bibliography")}
        records=[r for r in s.records(db) if (not group or group in map(str,r['projects'])) and
                 (not category or category in [r['category'],r['section'],*(f['category'] for f in r['files']),*re.split(r'[,;，；、]\s*',r['tags'])])]
        ranks={r['id']:i for i,r in enumerate(records)}
        def collect(num,label,text,digest='',p=None,area='',rects=None,caption='',full=''):
            pair=snippet(text if full else pdf_index.normal(text or ''),words,either)
            if num not in ranks or not pair:return
            excerpt,needle=pair
            # The reader initially highlights the first occurrence on the page.
            # Qualify repeated words with nearby text inside the selected passage.
            if full and len(needle)<55 and full.lower().count(needle.lower())>1 and text!=full:
                at=text.lower().find(needle.lower())
                needle=text[max(0,at-18):at+len(needle)+22].strip()
            hits.append(dict(id=num,label=label,text=excerpt,query=needle,digest=digest,page=p,
                             section=area,caption=caption,proof=rects,is_pdf=bool(full)))
        def collect_page(i,label,text,digest,n,parts):
            supplement=digest in supplements
            if section or paragraph:
                for chunk,key,cap in sectionsearch.spans(text,parts,section,paragraph,supplement):
                    if chunk:collect(i,label,chunk,digest,n,key,caption=cap,full=text)
                return
            area=cap=''
            if parts:
                first=min((pos for w in words if (pos:=text.lower().find(w.lower()))>=0),default=0)
                row=next((x for x in reversed(parts) if x[0]<=first),[0,''])
                area=row[1]
                if area=='methods' and supplement:area='suppmethods'
                if len(row)>2:
                    cap=row[3]
                    area='captions' if cap else row[2] or area
            collect(i,label,text,digest,n,area,caption=cap,full=text)
        for r in records:
            i=r['id'];m=data.get(i,{})
            for x in [r]+r['files']:
                if x['digest']:
                    files[x['digest']]=(i,x['edition_name'] or x['kind'] or '正文')
                    if x['kind']=='补充材料':supplements.add(x['digest'])
            if scope in ('all','meta'):
                collect(i,'书目',' '.join([f'L{i:03d}',r['title'],r['alias'],r['journal'],r['category'],r['tags'],
                        r['project_names'],*(str(m.get(k) or '') for k in ['title','authors','doi','pmid','journal'])]))
                collect(i,'摘要',m.get('abstract'))
            if scope in ('all','note','notes'):
                for k,label in [('question','科学问题'),('methods','数据与研究方法'),('findings','核心发现'),('insight','研究启发')]:
                    collect(i,label,r[k])
                fields=r['template'].get('fields',{})
                if paragraph:
                    for x in fields.values():collect(i,'模板笔记',str(x))
                else:collect(i,'模板笔记',' '.join(str(x) for x in fields.values()))
        if scope in ('all','methods'):
            hits.extend(method_hits(db,ranks,group or category,words,either,paragraph))
        if scope in ('all','note','marks'):
            for mark in db.execute('SELECT * FROM pdf_marks'):
                if mark['digest'] in files:
                    i,label=files[mark['digest']]
                    collect(i,label+' · 批注',mark['quote']+' '+mark['note'],mark['digest'],mark['page'],rects=json.loads(mark['rects']))
        if scope in ('all','note','notes'):
            for a,c,note in db.execute("SELECT a,b,note FROM pair_notes"):
                if a in ranks and c in ranks:
                    collect(a,f'对读 L{c:03d}',note)
        if scope in ('all','pdf'):
            for digest,n,text in db.execute('SELECT digest,page,text FROM ocr_pages'):
                if digest in files:
                    i,label=files[digest]
                    content=pdf_index.normal(text)
                    parts,_=sectionsearch.passages(content,re.split(r'\n\s*\n',text))
                    collect_page(i,label+' · OCR',content,digest,n,parts)
    if scope in ('all','pdf') and cache.is_file():
        try:
            for digest,n,text,parts in page_rows(cache,words,either):
                if digest not in files:continue
                i,label=files[digest]
                collect_page(i,label,text,digest,n,parts)
        except sqlite3.OperationalError as ex:
            if 'no such table' not in str(ex):raise
    hits.sort(key=lambda x:(ranks.get(x['id'],len(ranks)),x['page'] or 0))
    # PDF positions are independent of the interleaved metadata, method and note hits.
    pdf_count=0
    for hit in hits:
        if hit.pop('is_pdf',False):
            hit['pdf_index']=pdf_count
            pdf_count+=1
    return dict(total=len(hits),terms=words,pdf_count=pdf_count,papers=len({h['id'] for h in hits if h['id'] and not h.get('card')}),
                cards=sum('card' in h for h in hits),items=hits[(page-1)*30:page*30])
