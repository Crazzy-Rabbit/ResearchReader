"""Read-only checks of known PDF sources and opt-in copying of highlights between editions."""
from collections import defaultdict
import os
from pathlib import Path
import re
import sqlite3
import time
import unicodedata
import uuid
from flask import jsonify,request
from reader.pdf import engine as pdfengine
from reader import storage as s
from reader.pdf.annotations import _values
from reader.knowledge.connections import group_members

SUPP=re.compile(r'(?i)(?:^|[ _.\-])(?:som|supp(?:lement(?:al|ary)?)?|suppl|si|esm|mmc|moesm)\d*(?=$|[ \-_.])|补充材料|附录|附表|附图')
MENTION=re.compile(r'(?i)\b(?:supplementary|supplemental)\s+(?:fig(?:ure)?s?|tables?|notes?)\.?\s*S?\d|补充(?:图|表)\s*\d')


def local_file(path):
    if not path.is_absolute() or path.suffix.lower()!='.pdf' or str(path).startswith(('//','\\\\')):
        return False
    if os.name=='nt':
        import ctypes
        if ctypes.windll.kernel32.GetDriveTypeW(path.anchor) not in (2,3,5,6):
            return False
    for p in (*reversed(path.parents),path):
        if p.is_symlink() or p.is_junction():
            return False
    return True


def inspect_sources(rows):
    # Check only paths already recorded. Avoid walking arbitrary directories or UNC paths.
    found=defaultdict(set)
    issues=[]
    with s.connect() as db:
        native_hashes={actual:orig for orig,actual in db.execute('SELECT digest,actual FROM pdf_sources')}
    files={r['digest']:r['root'] for r in rows}
    covered={r['root'] for r in rows if r['kind']=='补充材料'}
    mentions={r['digest']:r['root'] for r in rows if r['id']==r['root'] and r['id'] not in covered}
    seen={}
    skipped=0
    for r in rows:
        for name in r['source'].splitlines():
            p=Path(name)
            if not local_file(p):
                skipped+=1
                continue
            info=dict(id=r['root'],paths=[str(p)])
            if p not in seen:
                try:
                    seen[p]=s.digest(p)
                except OSError:
                    seen[p]=None
            digest=native_hashes.get(seen[p],seen[p])
            if digest is None:
                issues.append(dict(**info,type='lost',hint='来源不可访问，可能已移动或设备未连接'))
                continue
            found[digest].add(str(p))
            files.setdefault(digest,r['root'])
            if digest!=r['digest']:
                issues.append(dict(**info,type='changed',hint='来源内容与入库时不同'))
            if r['id']==r['root'] and SUPP.search(p.stem):
                issues.append(dict(**info,type='supplement',hint='独立文献的文件名疑似补充材料'))
    for sha,paths in found.items():
        if len(paths)>1 and sha in files:
            issues.append(dict(id=files[sha],type='duplicate',hint='来源文件内容一致',paths=sorted(paths)))
    index=s.DATA/'search.sqlite3'
    indexed=not mentions
    if index.is_file() and mentions:
        try:
            cache=sqlite3.connect(index.as_uri()+'?mode=ro',uri=True,timeout=3)
            try:
                for sha,n,text in cache.execute("""SELECT sha,num,content FROM pages
                        WHERE pages MATCH '"supplementary" OR "supplemental" OR "补充图" OR "补充表"'"""):
                    if sha not in mentions:continue
                    match=MENTION.search(text)
                    if match:
                        issues.append(dict(id=mentions.pop(sha),type='supplement',paths=[],
                            hint=f'第 {n} 页提及 {match[0]}，未关联补充 PDF',page=n))
                indexed=True
            finally:
                cache.close()
        except sqlite3.Error:
            pass
    return dict(issues=issues,checked=len(seen),skipped=skipped,indexed=indexed)


def file_rows(db):
    return [dict(r) for r in db.execute("""SELECT f.id,f.kind,f.source,f.digest,f.pdf,p.id AS root
        FROM papers f JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
        WHERE p.trashed='' AND f.trashed='' AND f.digest!='' ORDER BY p.id DESC,f.id""")]


def paired(db,src,dst):
    if type(src)!=int or type(dst)!=int:
        raise ValueError('请选择两个有效的 PDF 版本。')
    files={x['id']:x for x in file_rows(db) if x['id']==x['root'] or x['kind']=='其他版本'}
    if src==dst or src not in files or dst not in files:
        raise ValueError('请选择两份不同的正文或其他版本。')
    a,b=files[src],files[dst]
    if a['root']!=b['root'] and b['root'] not in group_members(db,a['root']):
        raise s.Conflict('版本关系已改变，请先确认归组。')
    return a,b


def verified(r):
    name=r['pdf']
    if name and Path(name).name==name and name.lower().endswith('.pdf'):
        try:
            path=s.PDF/name
            with s.connect() as db:
                from reader.pdf.mark_sync import state
                expected=state(db,r['digest'])['actual']
            if s.digest(path) in (r['digest'],expected):return path
        except OSError:
            pass
    raise ValueError('原 PDF 已变更或无法访问，请先检查备份。')


def clean(text):
    return ''.join(unicodedata.normalize('NFKC',text).replace('\xad','').split())


def characters(page):
    # Retain a line index and a bounding box for every normalized character.
    tokens=[];positions=[]
    flags=(pdfengine.TEXTFLAGS_RAWDICT | pdfengine.TEXT_DEHYPHENATE) & ~pdfengine.TEXT_PRESERVE_IMAGES
    i=0
    for block in page.get_text('rawdict',flags=flags)['blocks']:
        for line in block.get('lines',[]):
            i+=1
            for span in line['spans']:
                for c in span['chars']:
                    text=clean(c['c'])
                    tokens.append(text)
                    positions.extend([(i,c['bbox'])]*len(text))
    return ''.join(tokens),positions


def boxes(page,positions):
    lines={}
    for i,box in positions:
        if i not in lines:lines[i]=pdfengine.Rect(box)
        else:lines[i]|=pdfengine.Rect(box)
    rects=[]
    for line in lines.values():
        rect=(line*page.rotation_matrix)&page.rect
        if rect.is_empty:return []
        rects.append([round(x/y,7) for x,y in zip(rect,(page.rect.width,page.rect.height)*2)])
    return rects


def preview(a,b,marks,already):
    items=[];queries=defaultdict(list)
    if not marks:return []
    with pdfengine.open(verified(a)) as source, pdfengine.open(verified(b)) as target:
        if source.needs_pass or target.needs_pass:
            raise ValueError('加密 PDF 目前无法自动匹配。')
        page_text={}
        for m in marks:
            q=clean(m['quote'])
            info=dict(id=m['id'],rev=m['rev'],page=m['page'],quote=m['quote'],note=m['note'],reason='')
            items.append(info)
            n=m['page']
            if len(q)<6 or m['style']=='line':
                info['reason']='手绘线或原文太短'
            elif not 1<=n<=len(source):
                info['reason']='原页码无效'
            else:
                if n not in page_text:page_text[n]=characters(source[n-1])[0]
                if q not in page_text[n]:info['reason']='原版文字层未核对成功'
                else:queries[q].append(info)
        if not queries:return items
        matches={}
        for page in target:
            text,positions=characters(page)
            for q in queries:
                at=text.find(q)
                if at<0:continue
                if q in matches or text.find(q,at+1)>=0:
                    matches[q]=None
                else:
                    rects=boxes(page,positions[at:at+len(q)])
                    matches[q]=(page.number+1,rects)
        existing={(clean(m['quote']),m['page'],m['note']) for m in already}
        for q,group in queries.items():
            for info in group:
                if q not in matches:info['reason']='目标版本没有完全匹配的原文'
                elif matches[q] is None:info['reason']='目标版本多处匹配'
                elif not matches[q][1]:info['reason']='无法确认目标位置'
                elif (q,matches[q][0],info['note']) in existing:info['reason']='目标页已有同一批注'
                else:info['target'],info['rects']=matches[q]
        return items


def register(app):
    previews={}

    @app.post('/api/versions')
    def versions_request():
        body=request.get_json()
        op=body.get('op')
        with s.connect() as db:
            s.check_epoch(db,body)
            if op=='scan':
                rows=file_rows(db)
            elif op=='pairs':
                groups=[list(r) for r in db.execute("SELECT a,b FROM edition_pairs WHERE action='groups'")]
                counts=dict(db.execute('SELECT digest,count(*) FROM pdf_marks GROUP BY digest'))
                return jsonify(groups=groups,counts=counts)
            elif op in ('preview','copy'):
                src,dst=body.get('src'),body.get('dst')
                a,b=paired(db,src,dst)
                if op=='preview':
                    marks=[dict(r) for r in db.execute('SELECT * FROM pdf_marks WHERE digest=? ORDER BY page,id',(a['digest'],))]
                    existing=[dict(r) for r in db.execute('SELECT quote,page,note FROM pdf_marks WHERE digest=?',(b['digest'],))]
                else:
                    saved=previews.pop(body.get('token',''),None)
                    if not saved or saved[0]<time.monotonic() or saved[1:4]!=(body['epoch'],a['digest'],b['digest']):
                        raise s.Conflict('预览已失效，请重新核对目标位置。')
                    chosen=body.get('selected')
                    if body.get('confirm') is not True or not isinstance(chosen,list) or not chosen or any(type(n)!=int or n not in saved[4] for n in chosen):
                        raise ValueError('请勾选已核对的批注并明确确认。')
            else:raise ValueError('请选择操作。')
        if op=='scan':
            return jsonify(inspect_sources(rows))
        if op=='preview':
            try:items=preview(a,b,marks,existing)
            except (RuntimeError,pdfengine.FileDataError,OSError):
                raise ValueError('PDF 文字层读取失败，请用双篇对读人工核对。') from None
            key=uuid.uuid4().hex
            with s.LOCK:
                now=time.monotonic()
                for k in list(previews):
                    if previews[k][0]<now:del previews[k]
                if len(previews)>=16:del previews[next(iter(previews))]
                previews[key]=(now+900,body['epoch'],a['digest'],b['digest'],
                    {i['id']:(i['rev'],i['target'],i['rects']) for i in items if not i['reason']})
            return jsonify(token=key,items=items)
        verified(a);verified(b)
        with s.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,body)
            current=paired(db,src,dst)
            if [x['digest'] for x in current]!=[a['digest'],b['digest']]:
                raise s.Conflict('PDF 已更换，请重新预览。')
            inserted=0
            for i in set(chosen):
                rev,n,rects=saved[4][i]
                m=db.execute("SELECT * FROM pdf_marks WHERE id=? AND rev=? AND digest=?",(i,rev,a['digest'])).fetchone()
                if not m:raise s.Conflict('原批注已变更，请重新预览。')
                if any(clean(q)==clean(m['quote']) for q, in db.execute(
                        'SELECT quote FROM pdf_marks WHERE digest=? AND page=? AND note=?',(b['digest'],n,m['note']))):
                    continue
                values=_values(dict(dict(m),page=n,rects=rects))
                new_id=db.execute('INSERT INTO pdf_marks(digest,page,style,tint,rects,quote,note) VALUES(?,?,?,?,?,?,?)',
                                  (b['digest'],*values)).lastrowid
                if m['tint']=='red':
                    db.execute('INSERT INTO solved_marks(mark,solved_at) SELECT ?,solved_at FROM solved_marks WHERE mark=?',(new_id,i))
                inserted+=1
            return jsonify(inserted=inserted)
