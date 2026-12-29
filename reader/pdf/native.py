"""Interchange standard PDF text markup. Originals are never opened for in-place editing."""
from datetime import datetime, timezone
from hashlib import sha256
import math

RGB={'yellow':(1,.92,.15),'green':(.34,.9,.4),'blue':(.2,.62,1),'red':(1,.31,.35),'purple':(.72,.42,.96)}
TYPES={'/Highlight':'highlight','/Underline':'underline','/Line':'line','/Text':'highlight','/Ink':'line'}
TAGS={v:k for k,v in list(TYPES.items())[:3]}


def tint(c):
    try:
        c=list(map(float,c))
        if len(c)!=3:return 'yellow'
        return min(RGB,key=lambda k:sum((a-b)**2 for a,b in zip(RGB[k],c)))
    except (TypeError,ValueError):
        return 'yellow'


def transform(page):
    l,b,r,t=map(float,page.cropbox)
    rotation=int(page.obj.get('/Rotate',0))%360
    if r<=l or t<=b or rotation%90:
        raise ValueError('页面坐标不受支持。')

    def absolute(x,y):
        for i in range(rotation//90):
            x,y=y,1-x
        return l+x*(r-l),t-y*(t-b)

    def relative(x,y):
        x,y=(x-l)/(r-l),(t-y)/(t-b)
        for i in range(rotation//90):
            x,y=1-y,x
        return tuple(round(min(1,max(0,a)),7) for a in (x,y))

    return absolute,relative


def coords(a,relative):
    kind=str(a.Subtype)
    if kind=='/Line':
        x,y,u,v=map(float,a.L)
        return [[*relative(x,y),*relative(u,v)]]
    if kind=='/Ink':
        lines=[]
        for path in a.InkList:
            it=iter(map(float,path))
            pts=[relative(x,y) for x,y in zip(it,it)]
            lines.extend([*p,*q] for p,q in zip(pts,pts[1:]) if p!=q)
        return lines if len(lines)<=5000 else []
    raw=list(map(float,a.get('/QuadPoints',[])))
    step=8
    if not raw or len(raw)%8:
        raw=list(map(float,a.Rect))
        step=4
    boxes=[]
    for i in range(0,len(raw),step):
        it=iter(raw[i:i+step])
        xs,ys=zip(*(relative(x,y) for x,y in zip(it,it)))
        if max(xs)>min(xs) and max(ys)>min(ys):
            boxes.append([min(xs),min(ys),max(xs),max(ys)])
    return boxes


def scan(doc):
    seen=set()
    for n,page in enumerate(doc.pages,1):
        if not page.obj.get('/Annots'):continue
        _,relative=transform(page)
        for idx,a in enumerate(page.obj.Annots):
            try:
                if not a or str(a.get('/Subtype')) not in TYPES or int(a.get('/F',0))&3:continue
                kind=str(a.Subtype)
                boxes=coords(a,relative)
                if not boxes or len(boxes)>5000:continue
                key=str(a.get('/NM','')).strip()
                if not key or key in seen:
                    key='geo-'+sha256(str((n,kind,boxes)).encode()).hexdigest()
                    if key in seen:key+='-'+str(idx)
                seen.add(key)
                note=str(a.get('/Contents',''))
                if kind=='/Text' and not note:continue
                yield key,n,idx,a,dict(page=n,style=TYPES[kind],tint=tint(a.get('/C',[])),
                                       rects=boxes,note=note[:100000])
            except (ValueError,TypeError,AttributeError,IndexError,OverflowError):
                continue


def signature(path):
    """Compare page content independently of annotation dictionaries, IDs and compression."""
    import pikepdf
    h=sha256()
    with pikepdf.Pdf.open(path) as doc:
        for page in doc.pages:
            h.update(str((list(map(float,page.cropbox)),int(page.obj.get('/Rotate',0))%360)).encode())
            data=page.obj.get('/Contents',[])
            for stream in ([data] if isinstance(data,pikepdf.Stream) else data):
                h.update(stream.read_bytes())
            for name,x in sorted(page.obj.get('/Resources',{}).get('/XObject',{}).items()):
                h.update(str(name).encode())
                if isinstance(x,pikepdf.Stream):
                    h.update(x.read_raw_bytes())
    return h.digest()


def marks(path):
    import pikepdf
    with pikepdf.Pdf.open(path) as doc:
        return {k:r for k,n,i,a,r in scan(doc)}


def appearance(pdf,page,entry,key,old):
    import pikepdf as p
    absolute,_=transform(page)
    fill=entry['style']=='highlight'
    rgb=RGB[entry['tint']]
    kind=TAGS[entry['style']]
    a=old if old is not None else p.Dictionary(Type=p.Name.Annot)
    oldtype=str(a.get('/Subtype',''))
    a.NM=p.String(key)
    a.M=p.String(datetime.now(timezone.utc).strftime("D:%Y%m%d%H%M%SZ"))
    a.Contents=p.String(entry['note'])
    a.C=p.Array(rgb)
    if oldtype in ('/Ink','/Text'):
        if '/AP' in a:del a['/AP']
        return a
    a.Subtype=p.Name(kind)
    a.F=4
    points=[]
    paths=[]
    def xy(pt):return '%.5f %.5f'%pt
    for x,y,u,v in entry['rects']:
        tl,tr,bl,br=absolute(x,y),absolute(u,y),absolute(x,v),absolute(u,v)
        if kind=='/Line':
            points.extend([tl,br])
            paths.append(f'{xy(tl)} m {xy(br)} l S')
        else:
            points.extend([tl,tr,bl,br])
            if fill:
                paths.append(f'{xy(tl)} m {xy(tr)} l {xy(br)} l {xy(bl)} l h f')
            else:
                paths.append(f'{xy(bl)} m {xy(br)} l S')
    if not points or not all(math.isfinite(v) for pt in points for v in pt):
        raise ValueError('无法写入该批注的位置。')
    xs,ys=zip(*points)
    a.Rect=p.Array([min(xs)-1,min(ys)-1,max(xs)+1,max(ys)+1])
    if kind=='/Line':
        a.L=p.Array([*points[0],*points[-1]])
    else:
        a.QuadPoints=p.Array([v for pt in points for v in pt])
    color=' '.join(map(str,rgb))
    stream=pdf.make_stream(('q /GS gs '+color+' rg '+color+' RG 1.3 w\n'+'\n'.join(paths)+'\nQ').encode())
    stream.Type=p.Name.XObject
    stream.Subtype=p.Name.Form
    stream.BBox=a.Rect
    gs=p.Dictionary(ca=.51 if fill else 1,CA=1,BM=p.Name.Multiply if fill else p.Name.Normal)
    stream.Resources=p.Dictionary(ExtGState=p.Dictionary(GS=gs))
    a.AP=p.Dictionary(N=stream)
    a.CA=.51 if fill else 1
    return a


def write(source,target,changes):
    import pikepdf as p
    with p.Pdf.open(source,attempt_recovery=False) as doc:
        if doc.is_encrypted or doc.Root.get('/Perms') is not None or any(
            isinstance(obj,p.Dictionary) and (str(obj.get('/FT',''))=='/Sig' or '/ByteRange' in obj)
            for obj in doc.objects):
            raise ValueError('加密或签名 PDF 不自动改写。')
        current={key:(n,i,a) for key,n,i,a,item in scan(doc)}
        remove={}
        for key,item in changes.items():
            n,i,old=current.get(key,(None,None,None))
            if old is not None and int(old.get('/F',0)) & (64|128|512):
                raise ValueError('存在受保护的批注，未修改文件。')
            if old is not None and (not item or n!=item['page']):
                remove.setdefault(n,set()).add(i)
                old=None
            if not item:continue
            page=doc.pages[item['page']-1]
            a=appearance(doc,page,item,key,old)
            if old is None:
                if '/Annots' not in page.obj:page.obj.Annots=p.Array()
                page.obj.Annots.append(doc.make_indirect(a))
        for n,indices in remove.items():
            page=doc.pages[n-1]
            annots=page.obj.Annots
            popups={annots[i].Popup.objgen for i in indices if annots[i].get('/Popup') is not None}
            page.obj.Annots=p.Array([a for j,a in enumerate(annots)
                                    if j not in indices and (not a or a.objgen not in popups)])
        doc.save(target,fix_metadata_version=False)
    with p.Pdf.open(target,attempt_recovery=False) as out:
        check={k:r for k,n,i,a,r in scan(out)}
        for k,m in changes.items():
            if bool(m)!=(k in check) or m and check[k]['note']!=m['note']:
                raise ValueError('写入后的批注校验失败。')
