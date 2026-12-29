"""On-demand local figure atlas. User notes and crop rectangles never modify a PDF."""
import json
from collections import defaultdict
from functools import lru_cache
import re
import unicodedata

from reader.pdf import engine as pdfengine
from flask import request, jsonify, Response
from reader.pdf import crossref as xr
from reader import storage as s


mention=re.compile(r'(?<![a-z])'+xr.caption.pattern[1:],re.I)


def clean(text):
    text=unicodedata.normalize("NFKC",text).replace('\xad','')
    text=re.sub(r'(\w)-\s*\n\s*(?=[a-z])',r'\1',text)
    return ' '.join(text.split())


def position(page,box):
    r=pdfengine.Rect(box)*page.rotation_matrix
    return [round(max(0,min(1,x/y)),5) for x,y in zip(r,(page.rect.width,page.rect.height)*2)]


def label(c):
    return (c['supplement'] or 'main')+':'+c['key']


def legend(tag,lines,texts,i,blocks):
    """Read adjacent legend lines without swallowing a second column or data cells."""
    r=pdfengine.Rect(lines[i]['bbox'])
    origin=r.x0
    parts=[texts[i]]
    for box,text in blocks:
        if box.y0<r.y1-r.height*.34 or box.y0-r.y1>max(7,r.height*.64):break
        if abs(box.x0-origin)>max(24,r.height*2) or box.height>1.4*r.height:break
        if xr.find_caption(text) or xr.heading.fullmatch(text):break
        if tag['key'][0]=='T' and (len(text.split())<4 or re.search(r'\s\d+(?:\.\d+)?$',text)):break
        parts.append(text)
        r=box
        if len(parts)>=65:break
    return clean('\n'.join(parts))[:5000]


@lru_cache(maxsize=14)
def scan(path,digest,size,mtime):
    winners={}
    contexts=defaultdict(list)
    with pdfengine.open(path) as pdf:
        if pdf.needs_pass:
            raise ValueError('请先在本机解锁 PDF。')
        for page in pdf:
            n=page.number+1
            data=page.get_text("dict",flags=pdfengine.TEXTFLAGS_DICT & ~pdfengine.TEXT_PRESERVE_IMAGES)
            for b,block in enumerate(data['blocks']):
                lines=block.get('lines',[])
                texts=[''.join(span['text'] for span in line['spans']) for line in lines]
                paragraph=clean('\n'.join(texts))
                if not paragraph:continue
                starts={}
                for i,raw in enumerate(texts):
                    tag=xr.find_caption(clean(raw))
                    if not tag or tag['key'][0] not in 'FT' or tag['confidence']<2:continue
                    if i and tag['confidence']<4 and not texts[i-1].strip().endswith(('.','。')):continue
                    starts[i]=tag
                for i,tag in starts.items():
                    follow=((pdfengine.Rect(line['bbox']),clean(''.join(s['text'] for s in line['spans'])))
                            for j in range(b,min(b+5,len(data['blocks'])))
                            for line in data['blocks'][j]['lines'][i+1 if j==b else 0:])
                    title=legend(tag,lines,texts,i,follow)
                    rect=position(page,lines[i]['bbox'])
                    rank=(tag['confidence'],not bool(tag['part']),min(len(title),90))
                    key=label(tag)
                    if key not in winners or winners[key][0]<rank:
                        winners[key]=(rank,dict(label=key,name=tag['raw'],kind=tag['key'][0],title=title,
                                                page=n,rect=rect,block=position(page,block['bbox'])))
                if 0 in starts:continue
                for m in mention.finditer(paragraph):
                    tag=xr.find_caption(m[0])
                    if not tag or tag['key'][0] not in 'FT':continue
                    key=label(tag)
                    if len(contexts[key])>=20:continue
                    start=max(0,m.start()-400)
                    end=min(len(paragraph),m.end()+560)
                    text=('…' if start else '')+paragraph[start:end]+('…' if end<len(paragraph) else '')
                    item=dict(page=n,text=text,rect=position(page,block['bbox']))
                    if item not in contexts[key]:contexts[key].append(item)
    entries=sorted([r for _,r in winners.values()],key=lambda r:(r['page'],r['rect'][1],r['rect'][0]))
    return dict(items=entries,contexts=dict(contexts))


def crop(page,entry,others):
    """Bound a figure using the nearby graphics. Fall back to full page if uncertain."""
    w,h=page.rect.width,page.rect.height
    left,top,right,bottom=entry['rect']
    table=entry['kind']=='T'
    lx,rx=0,w
    if left>=.45:lx=w*.45
    if not table and left<.22 and max(right,entry['block'][2])<=.51:rx=.513*w
    art=[]
    for kind,box,*_ in ([] if table else page.get_bboxlog()):
        if kind not in ('fill-image','fill-path','stroke-path','fill-shade'):continue
        r=pdfengine.Rect(box)*page.rotation_matrix
        if r.width>w*.95 and r.height>h*.85:continue
        if r.x1<lx or r.x0>rx or r.x1<0 or r.y1<0:continue
        if r.width>w*.53 and r.x0<.4*w and r.height>h*.05:lx,rx=0,w
        art.append(r)
    y0,y1=0,h
    for c in others:
        if c is entry or c['page']!=entry['page']:continue
        a,b,x,y=c['rect']
        if a*w>rx or x*w<lx:continue
        if y<=top:y0=max(y0,y*h)
        if b>=bottom:y1=min(y1,b*h)
    if table:
        y0=max(y0,top*h-5)
        spans=sorted((max(0,r.y0),r.y1) for r in
                     (pdfengine.Rect(b[:4])*page.rotation_matrix for b in page.get_text('blocks'))
                     if r.x1>lx and r.x0<rx and r.y1>y0 and r.y0<y1)
        end=bottom*h
        for start,stop in spans:
            if start>end+32:break
            end=max(stop,end)
        if end-bottom*h<26:return page.rect
        return pdfengine.Rect(lx,y0,rx,min(y1,end+10)) & page.rect
    end=top*h
    nearby=sorted([r for r in art if r.y1>y0 and r.y0<end and r.y1<end+12],
                  key=lambda r:r.y1,reverse=True)
    start=end
    for r in nearby:
        if start-r.y1>max(58,h*.09):break
        start=min(start,r.y0)
    if end-start<32:return page.rect
    # Include axes and panel labels. A very short legend alone cannot determine column width.
    if rx<w and any(r.x1>w*.50 for r in nearby if r.y1>=start):rx=w
    if rx<w and max(right,entry['block'][2])<.42:rx=w
    return pdfengine.Rect(lx,max(y0,start-24),rx,end+2) & page.rect


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS atlas_parts(
      digest TEXT NOT NULL,label TEXT NOT NULL,page INTEGER NOT NULL,part TEXT NOT NULL,
      caption TEXT NOT NULL,box TEXT NOT NULL,stamp TEXT NOT NULL,
      PRIMARY KEY(digest,label,page,part))""")
    db.execute("""CREATE TABLE IF NOT EXISTS atlas_notes(
      digest TEXT NOT NULL,label TEXT NOT NULL,page INTEGER NOT NULL,
      idea TEXT NOT NULL,question TEXT NOT NULL,box TEXT NOT NULL,rev INTEGER NOT NULL,
      PRIMARY KEY(digest,label,page))""")


def parts(db,digest):
    by_figure=defaultdict(dict)
    for label,page,part,caption,box,stamp in db.execute(
            "SELECT label,page,part,caption,box,stamp FROM atlas_parts WHERE digest=? ORDER BY part",(digest,)):
        by_figure[(label,page)][part]=dict(part=part,caption=caption,box=json.loads(box),stamp=stamp)
    return by_figure


def save_part(paper,path,item,b):
    sha=b['digest']
    part=b.get('part')
    if (item['kind']!='F' or item['label']!=b.get('label') or type(b.get('page'))!=int
            or item['page']!=b['page'] or not isinstance(part,str) or not re.fullmatch('[a-z]',part)):
        raise ValueError('请选择正确的图号和子图编号。')
    key=(sha,item['label'],item['page'],part)
    with s.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        s.check_epoch(db,b)
        if xr.files(db,paper).get(sha)!=path:raise s.Conflict('原文件已变更，请重新打开。')
        old=db.execute('SELECT stamp FROM atlas_parts WHERE digest=? AND label=? AND page=? AND part=?',key).fetchone()
        if (old[0] if old else '')!=b.get('stamp',''):
            raise s.Conflict('已有同名子图或子图已更改，请刷新后核对。')
        if b.get('op')=='part-remove':
            db.execute('DELETE FROM atlas_parts WHERE digest=? AND label=? AND page=? AND part=?',key)
        else:
            caption=b.get('caption','')
            box=b.get('box')
            if not isinstance(caption,str) or len(caption)>5000:
                raise ValueError('子图说明请限制在 5000 字内。')
            if not isinstance(box,list) or len(box)!=4 or not all(
                    type(v) in (int,float) and 0<=v<=1 for v in box) or box[2]-box[0]<.015 or box[3]-box[1]<.015:
                raise ValueError('请框选清晰的子图范围。')
            db.execute('INSERT OR REPLACE INTO atlas_parts VALUES (?,?,?,?,?,?,?)',
                       (*key,caption.strip(),json.dumps(box),s.now_stamp()))
        return parts(db,sha)[(key[1],key[2])]


def annotate(items,digest):
    # Do not change cached caption data, even while multiple windows are reading it.
    with s.connect() as db:
        saved=parts(db,digest)
        notes={(k,p):dict(idea=a,question=b,box=json.loads(c),rev=r) for k,p,a,b,c,r in
               db.execute('SELECT label,page,idea,question,box,rev FROM atlas_notes WHERE digest=?',(digest,))}
    return [dict(x,parts=saved[(x['label'],x['page'])],personal=notes.get((x['label'],x['page']))) for x in items]


def render(path,entry,items,view,manual=None):
    with pdfengine.open(path) as doc:
        page=doc[entry['page']-1]
        clip=page.rect
        if view!='page' and manual:
            clip=pdfengine.Rect([v*dim for v,dim in zip(manual,(page.rect.width,page.rect.height)*2)])
        elif view!='page':
            try:
                box=crop(page,entry,items)
                if box.width>32 and box.height>32:clip=box
            except (RuntimeError,ValueError):
                pass
        small=view=='thumb'
        longest=max(clip.width,clip.height)
        scale=min(1 if small else 9,(255 if small else 3250)/longest)
        pix=page.get_pixmap(matrix=pdfengine.Matrix(scale,scale),clip=clip,alpha=False)
        return pix.tobytes('jpeg',jpg_quality=80 if small else 95),clip==page.rect


def register(app):
    @app.post('/api/atlas/<int:paper>')
    def atlas_index(paper):
        body=request.get_json()
        if not isinstance(body,dict) or not isinstance(body.get('digest'),str):
            raise ValueError('请选择有效的本地 PDF。')
        with s.connect() as db:
            s.check_epoch(db,body)
            path=xr.files(db,paper).get(body.get('digest'))
            saved=list(xr.mapping(db,paper,body['digest']))
        if not path:raise ValueError('找不到本地 PDF。')
        try:
            info=path.stat()
            with xr.scan_lock:
                data=scan(path,body['digest'],info.st_size,info.st_mtime_ns)
        except (OSError,RuntimeError,pdfengine.FileDataError):
            raise ValueError('无法读取此 PDF 的图表。') from None
        if body.get('op') in ('part-save','part-remove'):
            i=body.get('index')
            if type(i)!=int or not 0<=i<len(data['items']):raise ValueError('图表位置已变更。')
            return jsonify(parts=save_part(paper,path,data['items'][i],body))
        return jsonify(items=annotate(data['items'],body['digest']),contexts=data['contexts'],saved=saved)

    @app.post('/api/atlas/<int:paper>/notes')
    def atlas_notes(paper):
        b=request.get_json()
        if not isinstance(b,dict):raise ValueError('无效的图表记录。')
        sha=b.get('digest')
        n=b.get('index')
        if not isinstance(sha,str) or type(n)!=int or n<0:
            raise ValueError('请重新选择对应图表。')
        with s.connect() as db:
            s.check_epoch(db,b)
            path=xr.files(db,paper).get(sha)
        if not path:raise ValueError('原文件已变更，请重新打开。')
        try:
            info=path.stat()
            with xr.scan_lock:
                items=scan(path,sha,info.st_size,info.st_mtime_ns)['items']
        except (OSError,RuntimeError,pdfengine.FileDataError):
            raise ValueError('无法核对图表来源。') from None
        if (n>=len(items) or items[n]['label']!=b.get('label') or type(b.get('page'))!=int or
            items[n]['page']!=b.get('page') or type(b.get('rev'))!=int):
            raise ValueError('图表位置已变更，请重新打开。')
        key=(sha,b['label'],b['page'])
        with s.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            if xr.files(db,paper).get(sha)!=path:raise s.Conflict('原文件已变更，请重新打开。')
            old=db.execute('SELECT idea,question,box,rev FROM atlas_notes WHERE digest=? AND label=? AND page=?',key).fetchone()
            idea,question,box,rev=old or ('','','null',0)
            if b.get('rev')!=rev:raise s.Conflict('图表已有新记录，请重新打开后核对草稿。')
            idea=b.get('idea',idea)
            question=b.get('question',question)
            if any(not isinstance(t,str) or len(t)>20000 for t in (idea,question)):
                raise ValueError('每栏最多 20000 个字符。')
            box=b.get('box',json.loads(box))
            if box is not None and (not isinstance(box,list) or len(box)!=4 or
                 not all(type(v) in (int,float) and 0<=v<=1 for v in box)
                 or box[2]-box[0]<.015 or box[3]-box[1]<.015):
                raise ValueError('请在整页图像中重新框选区域。')
            db.execute('INSERT OR REPLACE INTO atlas_notes VALUES (?,?,?,?,?,?,?)',
                       (*key,idea,question,json.dumps(box),rev+1))
            return jsonify(idea=idea,question=question,box=box,rev=rev+1)

    @app.get('/api/atlas/<int:paper>/<digest>/<int:index>/<view>')
    def atlas_image(paper,digest,index,view):
        with s.connect() as db:
            path=xr.files(db,paper).get(digest)
        if not path or view not in ('thumb','image','page'):raise ValueError('无效的图表位置。')
        try:
            info=path.stat()
            with xr.scan_lock:
                items=scan(path,digest,info.st_size,info.st_mtime_ns)['items']
                if index>=len(items):raise ValueError('找不到对应图表。')
                item=items[index]
            layer=annotate([item],digest)[0]
            personal=layer['personal']
            if request.args.get('part'):
                personal=layer['parts'].get(request.args['part'])
                if not personal:raise ValueError('子图已移除，请重新打开。')
            with xr.scan_lock:
                image,full=render(path,item,items,view,personal and personal['box'])
        except (OSError,RuntimeError,pdfengine.FileDataError):
            raise ValueError('无法渲染此页，可回到原文查看。') from None
        return Response(image,mimetype='image/jpeg',headers={'X-Full-Page':str(int(full))})
