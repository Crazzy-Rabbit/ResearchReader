"""Local reading groups, mark relationships, triage and cross-file theorem lookup."""
import json
import re
import uuid
from functools import lru_cache
from pathlib import Path

from flask import jsonify, request
from reader.pdf import engine as pdfengine

from reader.pdf import crossref
from reader.pdf import equations
from reader.workspace import scenes
from reader import storage as s
from reader.library import versions


def init(db):
    db.execute("CREATE TABLE IF NOT EXISTS folio_groups(id TEXT PRIMARY KEY, layout TEXT NOT NULL, rev TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS folio_edges(a INTEGER,b INTEGER,kind TEXT NOT NULL,PRIMARY KEY(a,b))")
    db.execute("CREATE TABLE IF NOT EXISTS folio_decisions(paper INTEGER PRIMARY KEY,choice TEXT NOT NULL)")


labels = dict(theorem='定理',lemma='引理',assumption='假设',appendix='附录',
              definition='定义',proposition='命题',corollary='推论',equation='公式')
names = {k:k for k in labels}
names.update({v:k for k,v in labels.items()})
names.update(thm='theorem',lem='lemma',prop='proposition',app='appendix',eq='equation')
heading = re.compile(r'^\s*(?:[A-Z]?\d+(?:\.\d+)*\.?\s+)?(proof\s+(?:of\s+)?(?:the\s+)?|证明\s*)?'
                     r'('+ '|'.join(names) +r')\.?\s*[(（]?([A-Z]?(?:\d+(?:[.-]\d+)*[a-z]?)|[A-Z](?:\.\d+)*)(?![a-z0-9])',re.I)


@lru_cache(maxsize=10)
def index(path,digest,size,mtime):
    result=[]
    formulas,_=equations.scan(path,digest,size,mtime)
    for x in formulas:
        result.append(dict(kind='equation',num=x['number'].upper(),label='公式 ('+x['number']+')',
                           page=x['page'],rect=x['rect'],proof=False))
    with pdfengine.open(path) as doc:
        prior=''
        for text,page,rect in crossref.extract_lines(doc):
            m=heading.match(text)
            if m:
                kind=names[m[2].lower()]
                proof=bool(m[1] or re.match(r'^\s*的?证明',text[m.end():]) or re.fullmatch(r'proof of',prior,re.I))
                result.append(dict(kind=kind,num=m[3].upper(),label=text[:130],page=page,rect=rect,proof=proof))
            prior=text.strip()
    return result


def lookup(files,b):
    result=[]
    skipped=0
    query=str(b.get('num','')).upper()
    for f in files:
        path=s.PDF/Path(f['pdf']).name
        try:
            with crossref.scan_lock:
                st=path.stat()
                items=index(path,f['digest'],st.st_size,st.st_mtime_ns)
        except (OSError,RuntimeError,ValueError):
            skipped+=1
            continue
        for x in items:
            if (not b.get('kind') or x['kind']==b['kind']) and (not query or x['num']==query):
                result.append(dict(x,digest=f['digest'],file='正文' if f['id']==f['root'] else f['kind'],fid=f['id']))
    result.sort(key=lambda x:(x['digest']==b.get('digest'),not x['proof'],x['page']))
    return jsonify(items=result[:800],total=len(result),skipped=skipped)


def save_group(db,b):
    gid=b.get('id','')
    old=db.execute('SELECT rev FROM folio_groups WHERE id=?',(gid,)).fetchone()
    if (old[0] if old else '')!=b.get('rev',''):
        raise ValueError('专题已更新，请重新打开专题列表。')
    if b['op']=='delete':
        db.execute('DELETE FROM folio_groups WHERE id=?',(gid,))
        db.execute('DELETE FROM studio_spaces WHERE id=?',(gid,))
        return jsonify(ok=True)
    layout=scenes.layout(b['layout'])
    tabs=json.loads(layout)['tabs']
    if not gid or not tabs or any(t.get('group',{}).get('id')!=gid for t in tabs):
        raise ValueError('专题需要有效的组名和阅读标签。')
    rev=uuid.uuid4().hex
    db.execute('INSERT OR REPLACE INTO folio_groups VALUES(?,?,?)',(gid,layout,rev))
    return jsonify(rev=rev)


def marks(db,b):
    data={m['id']:dict(m,rects=json.loads(m['rects'])) for m in db.execute("""
        SELECT m.id,m.digest,m.quote,m.note,m.page,m.rects,p.id paper FROM pdf_marks m
        JOIN papers f ON f.digest=m.digest JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
        WHERE f.trashed='' AND p.trashed='' ORDER BY m.id DESC""")}
    if b['op']=='link':
        a,c=sorted([b['a'],b['b']])
        if a not in data or c not in data or a==c:raise ValueError('请选择两条有效批注。')
        if b['kind'] in ('补充','对照','依据','疑问'):
            db.execute('INSERT OR REPLACE INTO folio_edges VALUES(?,?,?)',(a,c,b['kind']))
        elif b['kind']=='':
            db.execute('DELETE FROM folio_edges WHERE a=? AND b=?',(a,c))
        else:raise ValueError('未知关联类型。')
    return jsonify(items=list(data.values()),edges=[dict(e) for e in db.execute('SELECT * FROM folio_edges')
                                                   if e['a'] in data and e['b'] in data])


def register(app):
    @app.post('/api/folio')
    def folio():
        b=request.get_json()
        op=b['op']
        with s.connect() as db:
            if op in ('save','delete','link','decide'):db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            if op=='list':
                return jsonify(groups=[dict(id=g[0],layout=json.loads(g[1]),rev=g[2])
                        for g in db.execute('SELECT * FROM folio_groups ORDER BY rowid DESC')],
                        choices=dict(db.execute('SELECT paper,choice FROM folio_decisions')))
            if op in ('save','delete'):return save_group(db,b)
            if op in ('marks','link'):return marks(db,b)
            if op=='decide':
                pid=b['paper']
                row=db.execute("SELECT coalesce(d.choice,'') FROM papers p LEFT JOIN folio_decisions d ON p.id=d.paper WHERE p.id=? AND p.trashed='' AND p.digest=?",(pid,b['digest'])).fetchone()
                if not row or row[0]!=b['before'] or b['choice'] not in ('参考','归档',''):
                    raise ValueError('文献或筛读结果已变化，请重新打开。')
                if b['choice']:db.execute('INSERT OR REPLACE INTO folio_decisions VALUES(?,?)',(pid,b['choice']))
                else:db.execute('DELETE FROM folio_decisions WHERE paper=?',(pid,))
                return jsonify(ok=True)
            if op!='math':raise ValueError('未知阅读操作。')
            files=[f for f in versions.file_rows(db) if f['root']==b['paper']]
        return lookup(files,b)
