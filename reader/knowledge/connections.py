"""Reversible local version groups and a one-hop literature network.

Only the explicit 'fetch' operation can make a network request. It derives the
public identifier from the chosen local paper, never from the search box.
"""
from collections import defaultdict
from difflib import SequenceMatcher
from itertools import combinations
import json
from pathlib import Path
import re
import sqlite3
import unicodedata

from flask import jsonify,request
from reader.library import identifiers
from reader.library import online
from reader.library import sources
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS edition_pairs(
        a INTEGER, b INTEGER, action TEXT, PRIMARY KEY(a,b), CHECK(a<b))""")
    db.execute("CREATE TABLE IF NOT EXISTS resolved_pmids(doi TEXT PRIMARY KEY, pmid TEXT)")


def pmid(value):
    value=str(value or '').strip()
    return value if re.fullmatch('[1-9][0-9]{0,8}',value) else ''


def library(db, *, notes=False, num=None):
    result={}
    note_fields='p.question,p.methods,p.findings,p.insight,p.template,' if notes else ''
    rows=db.execute(f"""SELECT p.id,p.title,p.journal,p.source,p.digest,{note_fields}
        b.data,b.ident,b.private,b.proposal,c.changes
        FROM papers p LEFT JOIN bibliography b ON p.id=b.paper
        LEFT JOIN citation_edits c ON p.id=c.paper
        WHERE p.trashed='' AND p.parent_id IS NULL AND (? IS NULL OR p.id=?)
        ORDER BY p.added_at DESC,p.id DESC""",(num,num))
    resolved=dict(db.execute('SELECT doi,pmid FROM resolved_pmids'))
    for row in rows:
        info=json.loads(row['data'] or '{}')
        edits=json.loads(row['changes'] or '{}')
        ident=row['ident'] if not json.loads(row['proposal'] or '{}') else ''
        doi=sources.normalize_doi(edits.get('doi',info.get('doi') or ident))
        med=pmid(edits.get('pmid',info.get('pmid') or ident)) or resolved.get(doi,'')
        refs=set()
        if notes:
            note=' '.join((row[k] or '') for k in ('question','methods','findings','insight'))
            note+=' '+' '.join(str(v) for v in json.loads(row['template']).get('fields',{}).values())
            refs={int(x) for x in re.findall(r'[@＠]L([0-9]{1,12})\b',note,re.I)}
        title=edits.get('title') or info.get('title') or row['title']
        result[row['id']]=dict(title=title,raw=row['title'],doi=doi,pmid=med,refs=refs,
            journal=row['journal'] or info.get('journal',''),private=bool(row['private']),
            source=row['source'] or '',digest=row['digest'])
    return result


def norm(value):
    return online.norm(unicodedata.normalize('NFKC',value))


VERSION=re.compile(r'(?i)(?:\b(?:bioRxiv|medRxiv|pre[- ]?print|author manuscript|'
                   r'accepted manuscript|published version|annotated|copy|final|v[0-9]+)\b|'
                   r'预印本|正式版|修订版|有?批注版?|笔记版|副本|带标注|已标注|校样|终稿)')
PREPRINT=re.compile(r'(?i)bioRxiv|medRxiv|arXiv|pre[- ]?print|预印本|10\.1101/')
ANNOTATED=re.compile(r'(?i)annotated|批注|标注|笔记版')


def prepared(text):
    text=unicodedata.normalize('NFKC',text).replace('_',' ')
    return norm(VERSION.sub(' ',re.sub(r'\s*\([0-9]{1,2}\)$','',text)))


def content_overlap(rows):
    """Compare local indexed opening pages, including where both names changed."""
    from contextlib import closing
    from zlib import crc32
    path = s.DATA / 'search.sqlite3'
    if not path.exists():
        return {}, 0
    index, sizes, preprints = defaultdict(list), {}, set()
    try:
        with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro', uri=True, timeout=1)) as db:
            papers = {r['digest']:i for i,r in rows.items() if r['digest']}
            pages = db.execute('SELECT sha,substr(content,1,16000) FROM pages WHERE num BETWEEN 1 AND 4 ORDER BY sha,num')
            from itertools import groupby
            for digest, group in groupby(pages, lambda x:x[0]):
                if digest not in papers:
                    continue
                i = papers[digest]
                text = ' '.join(x[1] or '' for x in group)
                if PREPRINT.search(text[:600]):
                    preprints.add(i)
                words = re.findall(r'[a-z0-9]+|[\u3400-\u9fff]', unicodedata.normalize(
                    'NFKC', re.sub(r'-\s*\n\s*','',text)).lower())[:2200]
                # Deterministically sample within this process. No text or hashes are persisted.
                grams = {h for n in range(len(words)-6) if (h:=crc32(' '.join(words[n:n+7]).encode())) % 5 == 0}
                if len(grams) < 40:
                    continue
                sizes[i] = len(grams)
                for h in grams:
                    index[h].append(i)
    except sqlite3.Error:
        return {}, 0
    hits = defaultdict(int)
    for ids in index.values():
        if 1 < len(ids) <= 10:
            for pair in combinations(sorted(ids), 2):
                hits[pair] += 1
    matches = {}
    for (a,b),count in hits.items():
        score = count / min(sizes[a],sizes[b])
        if count >= 32 and score >= .33:
            matches[a,b] = [f'前四页短语重合约 {score:.0%}']
            if (a in preprints) != (b in preprints):
                matches[a,b].append('可能含预印本')
    return matches, len(sizes)


def duplicate_list(rows,states,body_matches=None):
    keys={}
    groups=components({(a,b) for (a,b),state in states.items() if state=='groups' and a in rows and b in rows})
    for num,r in rows.items():
        titles={prepared(x) for x in [r['title'],r['raw']]}
        filenames={prepared(Path(x).stem) for x in r['source'].splitlines()}
        names={t for t in titles|filenames if len(t)>=10 or len(re.findall('[\u3400-\u9fff]',t))>=5}
        if any(VERSION.search(x) for x in [r['title'],r['raw']]):
            names.update(t for t in titles if len(t)>=5)
        hint=' '.join([r['title'],r['journal'],r['doi'],*(Path(x).stem for x in r['source'].splitlines())])
        tokens=set(re.findall(r'[a-z0-9]{3,}',r['title'].lower()))-{'the','and','for','with','from','preprint'}
        keys[num]=(names,tokens,bool(PREPRINT.search(hint)),prepared(r['title'])[:420],bool(ANNOTATED.search(hint)))
    result=[]
    for a,b in combinations(sorted(rows),2):
        left,right=rows[a],rows[b]
        names,words,pre,t,anno=keys[a]
        others,more,is_pre,u,is_anno=keys[b]
        state=states.get((a,b),'candidate')
        if state=='candidate' and a in groups and b in groups[a]:
            continue
        labels=list((body_matches or {}).get((a,b),()))
        if left['doi'] and left['doi']==right['doi']:
            labels.append('DOI 相同')
        if left['pmid'] and left['pmid']==right['pmid']:
            labels.append('PMID 相同')
        if names & others:
            labels.append('题名一致' if t==u else '题名或文件名相近')
        elif min(len(t),len(u))>=24 and (len(words & more)>=5 or t[:10]==u[:10]):
            overlap=len(words & more)/max(1,len(words|more))
            if overlap>=.8 or (overlap>=.55 or t[:10]==u[:10]) and SequenceMatcher(None,t,u,autojunk=False).ratio()>=.91:
                labels.append('题名高度相似')
        if not labels and state=='candidate':
            continue
        if pre!=is_pre:
            labels.append('可能含预印本')
        if anno!=is_anno:
            labels.append('可能含批注版')
        if left['doi'] and right['doi'] and left['doi']!=right['doi']:
            labels.append('DOI 不同')
        result.append(dict(a=a,b=b,state=state,labels=list(dict.fromkeys(labels)) or ['手动归组']))
    result.sort(key=lambda x:('DOI 相同' not in x['labels'] and 'PMID 相同' not in x['labels'],-max(x['a'],x['b'])))
    return result


def components(pairs):
    links=defaultdict(set)
    for a,b in pairs:
        links[a].add(b)
        links[b].add(a)
    groups={}
    for num in links:
        if num in groups:
            continue
        seen={num}
        stack=[num]
        while stack:
            new=links[stack.pop()]-seen
            seen.update(new)
            stack.extend(new)
        groups.update(dict.fromkeys(seen,seen))
    return groups


def group_members(db,num):
    groups=components(db.execute("""SELECT a,b FROM edition_pairs
            JOIN papers x ON x.id=a JOIN papers y ON y.id=b
            WHERE action='groups' AND x.trashed='' AND y.trashed=''
            AND x.parent_id IS NULL AND y.parent_id IS NULL"""))
    return sorted(groups.get(num,set())-{num})


def query(db,body):
    s.check_epoch(db,body)
    online.assert_active(db)
    num=int(body['id'])
    online.check_record(db,num)
    return library(db,num=num)[num]


def fetch(body):
    kind=body.get('kind')
    if kind not in ('references','citations'):
        raise ValueError('请选择有效的引用方向')
    page=max(1,min(int(body.get('page',1)),600))
    with s.connect() as db:
        row=query(db,body)
    med,doi=row['pmid'],row['doi']
    if not med:
        if not doi:
            raise ValueError('请先在文献详情补充 DOI 或 PMID')
        found=sources.lookup(doi) or {}
        med=pmid(found.get('pmid'))
        if not med or sources.normalize_doi(found.get('doi'))!=doi:
            raise ValueError('该 DOI 未匹配到 PMID，可在文献详情核对书目。')
        with s.connect() as db:
            if query(db,body)['doi']!=doi:
                raise ValueError('标识已修改，请重试')
            db.execute("INSERT OR REPLACE INTO resolved_pmids VALUES(?,?)",(doi,med))
    result=sources.relations(med,kind,page)
    with s.connect() as db:
        if query(db,body)['pmid']!=med:
            raise ValueError('标识已修改，请重试')
        if page==1:
            db.execute("DELETE FROM networks WHERE pmid=? AND kind=?",(med,kind))
        db.execute("INSERT OR REPLACE INTO networks VALUES(?,?,?,?,?)",
            (med,kind,page,s.now_stamp(),online.compact(result)))


def pdf_mentions(rows,num):
    """Search the local text index only, labelling mentions separately from citations."""
    path=s.DATA/'search.sqlite3'
    current=rows[num]
    if not path.exists() or not current['digest']:
        return [],'当前文献还没有 PDF 文字索引。'
    by_digest={r['digest']:i for i,r in rows.items() if r['digest'] and i!=num}
    titles={norm(x):i for i,r in rows.items() if i!=num for x in (r['title'],r['raw']) if len(norm(x))>=25}
    dois={r['doi']:i for i,r in rows.items() if i!=num and r['doi']}
    found={}
    db=sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)
    try:
        for page,text in db.execute('SELECT num,content FROM pages WHERE sha=? ORDER BY num',(current['digest'],)):
            for match in identifiers.DOI.finditer(text):
                i=dois.get(match[0].lower().rstrip('.,;:)'))
                if i:
                    found.setdefault((i,'mentions'),page)
            compact=norm(text)
            for title,i in titles.items():
                if title in compact:
                    found.setdefault((i,'mentions'),page)
        for term in [current['doi'],current['title'] if len(current['title'])>=25 else '']:
            if not term:
                continue
            for sha,page in db.execute("SELECT sha,num FROM pages WHERE pages MATCH ?",('"'+term.replace('"','""')+'"',)):
                if sha in by_digest:
                    found.setdefault((by_digest[sha],'mentioned'),page)
    except sqlite3.Error:
        return [],'本地文字索引暂不可用，请稍后重试。'
    finally:
        db.close()
    return [dict(id=i,kind=k,page=p,source='PDF') for (i,k),p in found.items()],'按题名或 DOI 匹配正文，可能含页眉、版本说明等非引文内容。'


def network(db,rows,num):
    center=rows[num]
    edges={}
    pages={}
    medids=defaultdict(list)
    dois=defaultdict(list)
    titles=defaultdict(set)
    for i,r in rows.items():
        if r['pmid']:
            medids[r['pmid']].append(i)
        if r['doi']:
            dois[r['doi']].append(i)
        for v in (norm(r['title']),norm(r['raw'])):
            if len(v)>=12:
                titles[v].add(i)
        if i==num:
            continue
        for yes,kind in ((i in center['refs'],'notes'),(num in r['refs'],'backlinks')):
            if yes:
                edges[kind,i]=dict(id=i,kind=kind,source='笔记')
    for pm,kind,p,accessed,data in db.execute('SELECT * FROM networks ORDER BY page'):
        direct=bool(pm and pm==center['pmid'])
        if not direct and pm not in medids:
            continue
        payload=json.loads(data)
        if direct:
            pages[kind]=dict(page=p,more=payload.get('more',False),total=payload.get('total',0),date=accessed[:10])
        for item in payload.get('items',[]):
            title=norm(item.get('title',''))
            med=pmid(item.get('pmid'))
            doi=sources.normalize_doi(item.get('doi'))
            local=medids.get(med) or dois.get(doi)
            source='Europe PMC'
            if not local:
                local=[i for i in titles.get(title,())
                       if not (med and rows[i]['pmid'] and med!=rows[i]['pmid'])
                       and not (doi and rows[i]['doi'] and doi!=rows[i]['doi'])]
                if local:
                    source+=' · 题名匹配'
            if not direct:
                if num in local:
                    reverse='references' if kind=='citations' else 'citations'
                    for i in medids[pm]:
                        edges[reverse,i]=dict(id=i,kind=reverse,source=source)
                continue
            if local:
                for i in local:
                    if i!=num:
                        edges[kind,i]=dict(id=i,kind=kind,source=source)
            elif title:
                edges[kind,med or doi or title]=dict(kind=kind,item=item,source='Europe PMC')
    return dict(id=num,private=center['private'],online=online.active(db),pages=pages,
        identifier=center['pmid'] or center['doi'],links=list(edges.values()))


def register(app):
    @app.post('/api/connections')
    def connections():
        body=request.get_json()
        op=body['op']
        if op=='fetch':
            fetch(body)
        with s.connect() as db:
            s.check_epoch(db,body)
            if op=='members':
                return jsonify(members=group_members(db,int(body['id'])))
            if op=='decide':
                a,b=sorted((int(body['a']),int(body['b'])))
                status=body['action']
                if a==b or status not in ('ignore','groups','reset'):
                    raise ValueError('请选择两篇不同的文献')
                db.execute('BEGIN IMMEDIATE')
                s.paper(db,a)
                s.paper(db,b)
                if status=='reset':
                    db.execute("DELETE FROM edition_pairs WHERE a=? AND b=?",(a,b))
                else:
                    db.execute("INSERT OR REPLACE INTO edition_pairs VALUES(?,?,?)",(a,b,status))
                return jsonify(ok=True)
            rows=library(db,notes=op in ('network','fetch'))
            if op=='duplicates':
                actions={(a,b):k for a,b,k in db.execute("SELECT * FROM edition_pairs")}
            else:
                num=int(body['id'])
                if num not in rows:
                    raise ValueError('找不到这篇文献，请重新选择')
                if op in ('network','fetch'):
                    return jsonify(network(db,rows,num))
        if op=='duplicates':
            overlap,checked=content_overlap(rows)
            return jsonify(checked=checked,pairs=duplicate_list(rows,actions,overlap),identifiers={i:r['doi'] or r['pmid'] for i,r in rows.items()})
        if op=='mentions':
            links,hint=pdf_mentions(rows,num)
            return jsonify(links=links,hint=hint)
        raise ValueError('未知操作')
