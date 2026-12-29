"""Rebuildable page cache, keyed by PDF digest. Never modifies the reader database."""
import re
import json
import sqlite3
import sys
import unicodedata
from pathlib import Path


def normal(text):
    text=unicodedata.normalize("NFKC", text).replace("\xad","")
    text=re.sub(r"(\w)-\s*\n\s*(?=[a-z])",r"\1",text)
    text=re.sub(r"(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])","",text)
    return " ".join(text.split())


def connect(path):
    db=sqlite3.connect(path,timeout=20)
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA synchronous=NORMAL")
    db.execute("CREATE TABLE IF NOT EXISTS indexed (sha TEXT PRIMARY KEY,n INTEGER, readable INTEGER)")
    db.execute("""CREATE VIRTUAL TABLE IF NOT EXISTS pages USING fts5(
      sha UNINDEXED, num UNINDEXED, content,tokenize='trigram')""")
    db.execute("CREATE TABLE IF NOT EXISTS section_pages(sha TEXT,num INTEGER,parts TEXT,PRIMARY KEY(sha,num))")
    db.execute("CREATE TABLE IF NOT EXISTS section_files(sha TEXT PRIMARY KEY)")
    db.execute("CREATE TABLE IF NOT EXISTS passage_pages(sha TEXT,num INTEGER,parts TEXT,PRIMARY KEY(sha,num))")
    db.execute("CREATE TABLE IF NOT EXISTS passage_files(sha TEXT PRIMARY KEY,version INTEGER)")
    return db


# Standard paper sections, with optional numbering and short inline headings.
HEADINGS=[
    ('abstract',r'abstract|summary|摘\s*要'),
    ('intro',r'introduction|background|引言|前言|绪论|研究背景'),
    ('methods',r'(?:(?:online|statistical|experimental|star\s*★?|supplementary)\s+)?methods(?:\s+and\s+materials)?|(?:materials|patients|subjects|data)\s+(?:and|&)\s+methods|methodology|statistical analys[ei]s|材料与方法|对象与方法|研究方法|统计学方法|方法'),
    ('results',r'results(?:\s+and\s+discussion)?|findings|结\s*果|研究结果'),
    ('discussion',r'discussion|limitations|讨\s*论|局限性'),
    ('conclusions',r'conclusions?|结\s*论|总结'),
    ('references',r'references|bibliography|literature cited|参考文献'),
    ('other',r'(?:supplementary|supporting) (?:information|materials?|notes?|tables?|figures?)|acknowledg[e]?ments|data availability|code availability|author contributions|funding|补充材料|致谢')]
HEADER=re.compile(r'^\s*(?:\d+(?:\.\d+)*[.、)]?\s*)?(?:'+
                  '|'.join('(?P<'+key+'>'+pattern+')' for key,pattern in HEADINGS)+
                  r')(?:\s*$|\s*[.:：]\s*(?:\s*$|.{1,240}$))',re.I)


def sections(text,last=''):
    raw=unicodedata.normalize('NFKC',text)
    chunks=[]
    start=pos=0
    for line in raw.splitlines(True):
        heading=HEADER.match(line.strip()) if len(line)<280 else None
        if heading:
            if pos>start:
                chunks.append((last,normal(raw[start:pos])))
            last=heading.lastgroup
            start=pos
        pos+=len(line)
    chunks.append((last,normal(raw[start:])))
    offsets=[]
    full=normal(text)
    cursor=0
    for key,chunk in chunks:
        if not chunk:continue
        start=0 if not offsets else full.find(chunk[:38],cursor)
        if start<0:start=min(cursor,len(full))
        offsets.append([start,key])
        cursor=start+len(chunk)
    return offsets,last


def build(data,cache):
    from reader.pdf import engine as pdfengine
    from reader.pdf.sectionsearch import passages
    pdfengine.TOOLS.mupdf_display_errors(False)
    pdfengine.TOOLS.mupdf_display_warnings(False)
    src=sqlite3.connect((data/'library.sqlite3').as_uri()+'?mode=ro',uri=True)
    files=src.execute("SELECT digest,pdf FROM papers WHERE digest!='' ORDER BY id DESC").fetchall()
    src.close()
    db=connect(cache)
    complete={row[0] for row in db.execute("""SELECT i.sha FROM indexed i
        JOIN passage_files p ON i.sha=p.sha WHERE p.version=1 AND i.n>0""")}
    for i,(sha,name) in enumerate(files):
        if sha in complete:
            continue
        if not name or Path(name).name!=name:
            continue
        path=data/'pdf'/name
        try:
            with pdfengine.open(path) as doc:
                rows=[];segments=[];part='';spans=[];context=('','')
                for n,page in enumerate(doc,1):
                    try:
                        layer=page.get_textpage(flags=pdfengine.TEXTFLAGS_TEXT)
                        raw=layer.extractText()
                        content=normal(raw)
                        parts,part=sections(raw,part)
                        if parts:segments.append((sha,n,json.dumps(parts)))
                    except Exception:
                        continue
                    if content:
                        rows.append((sha,n,content))
                        try:
                            blocks=[b[4] for b in layer.extractBLOCKS() if b[6]==0]
                        except (RuntimeError,ValueError):
                            blocks=[]
                        offsets,context=passages(content,blocks or [raw],context)
                        spans.append((sha,n,json.dumps(offsets,separators=(',',':'))))
                total=len(doc)
        except Exception:
            rows=[];total=0
        with db:
            if total:
                db.executemany('INSERT OR REPLACE INTO section_pages VALUES(?,?,?)',segments)
                db.execute("INSERT OR REPLACE INTO section_files VALUES(?)",(sha,))
                db.executemany('INSERT OR REPLACE INTO passage_pages VALUES(?,?,?)',spans)
                db.execute("INSERT OR REPLACE INTO passage_files VALUES(?,1)",(sha,))
            if not db.execute('SELECT 1 FROM indexed WHERE sha=? AND n>0',(sha,)).fetchone():
                db.executemany('INSERT INTO pages(sha,num,content) VALUES(?,?,?)',rows)
                db.execute("INSERT OR REPLACE INTO indexed VALUES(?,?,?)",(sha,total,len(rows)))
        if (i+1)%40==0:
            print(i+1,len(files),flush=True)
    print('index',db.execute('select count(*),sum(n),sum(readable) from indexed').fetchone(),flush=True)
    db.close()


def search(cache,term,available):
    if not cache.is_file():
        return []
    db=sqlite3.connect(cache.as_uri()+'?mode=ro',uri=True)
    try:
        term=normal(term)
        if len(term)>=3:
            rows=db.execute("SELECT sha,num,content FROM pages WHERE pages MATCH ?",('"'+term.replace('"','""')+'"',))
        else:
            rows=db.execute("SELECT sha,num,content FROM pages WHERE instr(lower(content),lower(?))>0",(term,))
        hits=[]
        for sha,page,content in rows:
            if sha not in available:
                continue
            num,label=available[sha]
            pos=max(0,content.lower().find(term.lower()))
            hits.append(dict(id=num,label=label,page=int(page),digest=sha,
                             text=content[max(0,pos-80):pos+len(term)+115]))
        return hits
    finally:
        db.close()


if __name__=='__main__':
    build(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve())
