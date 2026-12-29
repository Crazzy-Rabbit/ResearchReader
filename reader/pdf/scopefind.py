"""Named keyword sets and offline, paper- and topic-scoped section search."""
from contextlib import closing
import json
from pathlib import Path
import re
import sqlite3
import unicodedata

from flask import jsonify, request
from reader.pdf import engine as pdfengine

from reader import storage as s
from reader.pdf import pdf_index, sectionsearch
from reader.workspace import topicqueue


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS keyword_sets(
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, topic TEXT NOT NULL,
        words TEXT NOT NULL, stamp TEXT NOT NULL, UNIQUE(topic,name))""")
    db.execute("""CREATE TABLE IF NOT EXISTS keyword_set_options(
        id INTEGER PRIMARY KEY, options TEXT NOT NULL)""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS drop_set_options AFTER DELETE ON keyword_sets
        BEGIN DELETE FROM keyword_set_options WHERE id=old.id; END""")


def normalize(text,case=False):
    raw=unicodedata.normalize('NFKC',text)
    return re.sub('[‐‑–—−]', '-', raw if case else raw.lower())


def fold(text,case=False,hyphens=False):
    value=re.sub(r'[\s\u00ad\u200b\ufeff]', '', normalize(text,case))
    return value.replace('-','') if hyphens else value


def keywords(values,options=None):
    options=options or {}
    if not isinstance(values,list) or not 1 <= len(values) <= 6:
        raise ValueError('请填写 1 至 6 组关键词或短语。')
    result = {}
    for value in values:
        if (not isinstance(value,str) or len(value)>300 or re.search(r'[\r\n;\x00；]',value)):
            raise ValueError('每组关键词请控制在 300 字以内，并用分号分隔。')
        keys=tuple(fold(v,options.get('case'),options.get('hyphens')) for v in value.split('|'))
        if not all(keys) or len(keys)>8:
            raise ValueError('每组可用 | 分隔 1 至 8 个非空同义词。')
        result.setdefault(keys,value.strip())
    return list(result.values())


def filters(b):
    raw=b.get('options',{})
    if not isinstance(raw,dict):
        raise ValueError('请检查检索选项。')
    opts={k:True for k in ('case','whole','hyphens','all') if raw.get(k) is True}
    if b.get('all') is True:
        opts['all']=True
    if raw.get('exclude'):
        opts['exclude']=keywords(raw['exclude'],opts)
    return opts


def variants(group,opts):
    return [(fold(v,opts.get('case'),opts.get('hyphens')),
             bool(re.fullmatch('[A-Z][A-Z0-9]{1,9}',v)))
            for word in group.split('|') if (v:=word.strip())]


def occurrences(chunk,groups,opts):
    """Return non-overlapping hits per synonym group, with original character offsets."""
    raw=normalize(chunk,opts.get('case'))
    skip=r'[\s\u00ad\u200b\ufeff-]' if opts.get('hyphens') else r'[\s\u00ad\u200b\ufeff]'
    value=re.sub(skip,'',raw)
    if not any(word in value for group in groups for word,_ in group):
        return []
    # Indexed text is already NFKC. Keep boundaries in the spaced text even when
    # matching condensed phrases, e.g. LD score must not supply the acronym LDSC.
    positions=[m.start() for m in re.finditer('[^'+skip[1:],raw)]
    found=[]
    for i,group in enumerate(groups):
        candidates=[]
        for word,abbr in group:
            start=0
            while (at:=value.find(word,start))!=-1:
                start=at+1
                lo,hi=positions[at],positions[at+len(word)-1]+1
                if opts.get('whole') or abbr:
                    if re.search('[a-zA-Z0-9]',raw[max(0,lo-1):lo]+raw[hi:hi+1]):
                        continue
                if abbr and re.search(r'\s',raw[lo:hi]) and '-' not in raw[lo:hi]:
                    continue
                candidates.append((lo,-hi))
                start=at+len(word)
        end=0
        for lo,neg in sorted(candidates):
            if lo>=end:
                end=-neg
                found.append((lo,end,i))
    return sorted(found)


def schemes(db,b):
    topics = {}
    for uid, raw in db.execute('SELECT id,layout FROM folio_groups ORDER BY rowid DESC'):
        tabs = json.loads(raw).get('tabs')
        if tabs:
            topics[uid] = (tabs[0].get('group') or {}).get('name') or '未命名专题'
    op = b['op']
    key = (b.get('id'),b.get('stamp'))
    if op == 'remove':
        if not db.execute('DELETE FROM keyword_sets WHERE id=? AND stamp=?',key).rowcount:
            raise s.Conflict('方案已变更，请重新打开后核对。')
    if op == 'save':
        name, topic = b.get('name'), b.get('topic','')
        if not isinstance(name,str) or not 1 <= len(name.strip()) <= 50:
            raise ValueError('请填写 1 至 50 字的方案名称。')
        if topic and topic not in topics:
            raise ValueError('原专题不存在，请选择其他专题或设为通用。')
        opts=filters(b)
        data = (name.strip(),topic,json.dumps(keywords(b.get('words'),opts),ensure_ascii=False),s.now_stamp())
        try:
            if b.get('id') is None:
                uid=db.execute('INSERT INTO keyword_sets(name,topic,words,stamp) VALUES(?,?,?,?)',data).lastrowid
            elif not db.execute('''UPDATE keyword_sets SET name=?,topic=?,words=?,stamp=?
                        WHERE id=? AND stamp=?''',(*data,*key)).rowcount:
                raise s.Conflict('方案已变更，请重新打开后核对。')
            else:
                uid=key[0]
            db.execute('INSERT OR REPLACE INTO keyword_set_options VALUES(?,?)',
                       (uid,json.dumps(opts,ensure_ascii=False)))
        except sqlite3.IntegrityError:
            raise ValueError('此范围下已有同名方案，请改名或编辑已有方案。') from None
    rows=db.execute("""SELECT k.*,o.options FROM keyword_sets k
        LEFT JOIN keyword_set_options o ON k.id=o.id ORDER BY stamp DESC""")
    return dict(topics=topics,items=[dict(dict(x),words=json.loads(x['words']),
        options=json.loads(x['options'] or '{}')) for x in rows])


def indexed(files):
    path=s.DATA/'search.sqlite3'
    if not path.is_file():
        return
    placeholders=','.join('?' for _ in files)
    try:
        with closing(sqlite3.connect(path.as_uri()+'?mode=ro',uri=True,timeout=2)) as cache:
            for sha,num,text,parts in cache.execute(f"""SELECT p.sha,p.num,p.content,b.parts
                    FROM pages p LEFT JOIN passage_pages b ON p.sha=b.sha AND p.num=b.num
                    WHERE p.sha IN ({placeholders}) ORDER BY p.sha,p.num""",tuple(files)):
                yield sha,num,text,json.loads(parts or '[]')
    except sqlite3.Error:
        # A new library may still be building its local text index.
        return


def unindexed(filename):
    if not filename or Path(filename).name!=filename:
        return
    try:
        with pdfengine.open(s.PDF/filename) as doc:
            if doc.needs_pass:
                return
            context=('','')
            for n,page in enumerate(doc,1):
                raw=page.get_text()
                text=pdf_index.normal(raw)
                parts,context=sectionsearch.passages(text,[raw],context)
                if text:
                    yield n,text,parts
    except (RuntimeError, OSError, pdfengine.FileDataError):
        return


def page_matches(text,parts,terms,supp,opts,exclude,topic):
    if exclude and occurrences(text,exclude,opts):
        return []
    counts=[0]*len(terms)
    results=[]
    for chunk,section,caption in sectionsearch.spans(text,parts,'',False,supp):
        hits=occurrences(chunk,terms,opts)
        if not hits:
            continue
        # Keep the old one-result-per-section view in single-paper mode. For
        # topic reading, group neighbouring hits into short passages in order.
        start=0
        while start<len(hits):
            lo,hi,i=hits[start]
            end=start+1
            while end<len(hits) and (not topic or hits[end][0]-lo<=140):
                end+=1
            local=[0]*len(terms)
            for _,_,k in hits[start:end]:
                local[k]+=1
            right=max(x[1] for x in hits[start:end])+150 if topic else hi+86
            results.append(dict(section=section or 'other',caption=caption,term=i,ordinal=counts[i],
                before=chunk[max(0,lo-(128 if topic else 52)):lo],hit=chunk[lo:hi],
                after=chunk[hi:right],counts=local))
            counts=[a+b for a,b in zip(counts,local)]
            start=end
    return [] if opts.get('all') and not all(counts) else results


def unified(b):
    opts=filters(b)
    words=keywords(b.get('words'),opts)
    terms=[variants(v,opts) for v in words]
    exclude=[variants(v,opts) for v in opts.get('exclude',[])]
    topic=b.get('topic')
    with s.connect() as db:
        s.check_epoch(db,b)
        if topic:
            order=topicqueue.queue(db,dict(id=topic,op='list'))['order']
            picked=b.get('papers',order)
            if not isinstance(picked,list) or any(type(i)!=int or i not in order for i in picked):
                raise ValueError('请仅选择该专题内的文献。')
            papers=[i for i in order if i in picked]
            if not papers:
                raise ValueError('请先选择专题中的文献。')
        else:
            papers=[b.get('paper')]
        files={}
        for paper in papers:
            for row in db.execute("""SELECT id,parent_id,digest,pdf FROM papers
                    WHERE (id=? OR parent_id=?) AND trashed='' AND digest!='' AND pdf!=''
                    ORDER BY parent_id IS NOT NULL,id""",(paper,paper)):
                if not row['parent_id'] or (row['parent_id']==paper and b.get('attachments') is not False):
                    files[row['digest']]=row
        if not topic and not any(f['id']==paper and not f['parent_id'] for f in files.values()):
            raise ValueError('正文已变更，请重新打开文献。')
        ocr=[tuple(r) for r in db.execute('SELECT digest,page,text FROM ocr_pages WHERE digest IN ('+
            ','.join('?' for _ in files)+') ORDER BY page',tuple(files))]
    data={sha:dict(digest=sha,paper=f['parent_id'] or f['id'],pages=[],readable=0) for sha,f in files.items()}
    seen=set()

    def scan(sha,n,text,parts,recognized=False):
        if (sha,n) in seen or not text.strip():
            return
        seen.add((sha,n))
        data[sha]['readable']+=1
        rows=page_matches(text,parts,terms,bool(files[sha]['parent_id']),opts,exclude,topic)
        if rows:
            data[sha]['pages'].append(dict(page=n,sections=rows,ocr=recognized))

    for args in indexed(files):
        scan(*args)
    for sha,f in files.items():
        if not data[sha]['readable']:
            for args in unindexed(f['pdf']):
                scan(sha,*args)
    for sha,n,text in ocr:
        text=pdf_index.normal(text)
        scan(sha,n,text,[],True)
    for row in data.values():
        row['pages'].sort(key=lambda x:x['page'])
    return dict(words=words,options=opts,papers=papers,files=list(data.values()))


def register(app):
    @app.post('/api/scope-find')
    def scope_find():
        b=request.get_json()
        op=b.get('op')
        if op=='search':
            return jsonify(unified(b))
        if op not in ('list','save','remove'):
            raise ValueError('请选择关键词操作。')
        with s.connect() as db:
            if op!='list':
                db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            return jsonify(schemes(db,b))
