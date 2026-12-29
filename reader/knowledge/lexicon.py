"""User-defined terms, explicit source links, and on-demand local PDF matches."""
import json
import re
import sqlite3
from flask import request, jsonify
from reader import storage as s
from reader.pdf import pdf_index
from reader.pdf.findtext import page_rows


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS reader_terms(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        term TEXT NOT NULL, normalized TEXT NOT NULL UNIQUE,
        full TEXT NOT NULL, meaning TEXT NOT NULL, sources TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 1)""")


def entries(db):
    records=[]
    for row in db.execute('SELECT id,term,full,meaning,sources,rev FROM reader_terms ORDER BY id DESC'):
        records.append(dict(dict(row),sources=json.loads(row['sources'])))
    return records


def clean(fields,keys):
    values=[]
    for key,size in keys:
        value=fields.get(key,'')
        if not isinstance(value,str) or len(value)>size:
            raise ValueError('请缩短术语名称、全称或释义。')
        values.append(value.strip())
    return values


def save(db,b):
    previous=[]
    if b.get('id'):
        row=db.execute('SELECT rev,sources FROM reader_terms WHERE id=?',(b['id'],)).fetchone()
        if not row or row['rev']!=b.get('rev'):
            raise s.Conflict('词条已变更，请重新打开。')
        if b.get('delete') is True:
            db.execute('DELETE FROM reader_terms WHERE id=?',(b['id'],))
            return
        previous=json.loads(row['sources'])
    term,full,meaning=clean(b,[('term',120),('full',240),('meaning',30000)])
    normalized=pdf_index.normal(term).casefold()
    if not normalized or b.get('delete'):
        raise ValueError('请填写术语或缩写。')
    sources=b.get('sources',[])
    if not isinstance(sources,list):
        raise ValueError('关联文献无效。')
    refs=[]
    for item in sources:
        if not isinstance(item,dict):
            raise ValueError('关联文献无效。')
        paper=item.get('paper')
        digest=item.get('digest','')
        page=item.get('page',0)
        if (type(paper)!=int or type(page)!=int or not 0<=page<=1000000
                or not isinstance(digest,str) or bool(digest)!=bool(page)):
            raise ValueError('请核对来源文献和页码。')
        ref=dict(paper=paper,digest=digest,page=page)
        if ref in refs:continue
        # Keep existing links intact when the associated paper is in the recycle bin.
        if ref not in previous:
            rec=s.paper(db,paper)
            if digest and not any(f['digest']==digest for f in [rec,*rec['files']]):
                raise s.Conflict('来源 PDF 已变化，请重新选择。')
        refs.append(ref)
    values=(term,normalized,full,meaning,json.dumps(refs))
    try:
        if b.get('id'):
            db.execute("""UPDATE reader_terms SET term=?,normalized=?,full=?,meaning=?,sources=?,rev=rev+1
                          WHERE id=?""",(*values,b['id']))
        else:
            db.execute('INSERT INTO reader_terms(term,normalized,full,meaning,sources) VALUES(?,?,?,?,?)',values)
    except sqlite3.IntegrityError:
        raise s.Conflict('已有这个词条，请打开原词条补充释义或来源。') from None


def occurrences(fields):
    names=clean(fields,[('term',120),('full',240)])
    words=list(dict.fromkeys(w for n in names if (w:=pdf_index.normal(n))))
    if not words:raise ValueError('请输入要查询的术语。')
    # Short English acronyms must not match substrings inside ordinary words.
    pattern=re.compile('|'.join((r'(?<![A-Za-z0-9])' if re.match('[A-Za-z0-9]',w) else '')+
            re.escape(w)+(r'(?![A-Za-z0-9])' if re.search('[A-Za-z0-9]$',w) else '')
            for w in sorted(words,key=len,reverse=True)),re.I)
    with s.connect() as db:
        s.check_epoch(db,fields)
        files=dict(db.execute("""SELECT f.digest,p.id FROM papers f JOIN papers p ON
            coalesce(f.parent_id,f.id)=p.id WHERE p.trashed='' AND f.trashed='' AND f.digest!=''"""))
        ocr=list(db.execute('SELECT digest,page,text FROM ocr_pages'))
    pages=set()
    hits={}
    definition=None
    selected=fields.get('digest','')
    # Exact text only. Give priority to explicit expansions over the first bare occurrence.
    clue=re.compile(r'(?i)(?:\(\s*(?:'+pattern.pattern+r')\s*\)|(?:'+pattern.pattern+r')\s*(?:stands for|refers to|is defined as|denotes|表示|是指|即|\([A-Za-z]{3,}\s+\w+))')
    def visit(sha,n,text,scanned=False):
        nonlocal definition
        if sha not in files or (sha,n) in pages:return
        found=pattern.search(text)
        if not found:return
        if sha==selected and (not definition or n<definition['page']):
            expanded=clue.search(text)
            if expanded:
                definition=dict(paper=files[sha],digest=sha,page=n,query=found[0] if not scanned else '',
                    context=text[max(0,expanded.start()-125):expanded.end()+125])
        pages.add((sha,n))
        if sha not in hits or hits[sha]['page']>n:
            a,b=found.span()
            hits[sha]=dict(paper=files[sha],digest=sha,page=n,query='' if scanned else found[0],
                           before=text[max(0,a-40):a],word=found[0],after=text[b:b+66],
                           pages=hits.get(sha,{}).get('pages',0))
        hits[sha]['pages']+=1
    cache=s.DATA/'search.sqlite3'
    indexed=cache.is_file()
    if indexed:
        try:
            for sha,n,text,_ in page_rows(cache,words,True):visit(sha,n,text)
        except sqlite3.OperationalError:indexed=False
    for sha,n,text in ocr:visit(sha,n,pdf_index.normal(text),True)
    result=dict(items=sorted(hits.values(),key=lambda x:-x['pages']),indexed=indexed)
    if fields.get('consult'):
        result.update(definition=definition,clips=[],cards=[])
        with s.connect() as db:
            s.check_epoch(db,fields)
            for digest,page,quote,note in db.execute('SELECT digest,page,quote,note FROM pdf_marks ORDER BY id DESC'):
                if digest in files and pattern.search(quote+' '+note):
                    result['clips'].append(dict(digest=digest,page=page,paper=files[digest],text=(note+' '+quote).strip()[:430]))
            for num,name,series,payload in db.execute("SELECT id,name,series,payload FROM method_cards WHERE archived=0"):
                if pattern.search(name+' '+series+' '+payload):
                    result['cards'].append(dict(id=num,name=name,main=bool(pattern.search(name))))
            result['cards'].sort(key=lambda x:not x['main'])
    return result


def register(app):
    @app.route('/api/lexicon',methods=['POST','GET'])
    def lexicon_entries():
        with s.connect() as db:
            if request.method=='POST':
                db.execute('BEGIN IMMEDIATE')
                b=request.get_json()
                s.check_epoch(db,b)
                save(db,b)
            return jsonify(entries(db))

    @app.post('/api/lexicon/occurrences')
    def lexicon_occurrences():
        return jsonify(occurrences(request.get_json()))
