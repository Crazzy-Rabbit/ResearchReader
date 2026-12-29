"""Read-only PDF evidence previews. Anchors use display coordinates, including page rotation."""
import base64
from pathlib import Path
import math
from reader.pdf import engine as pdfengine
from flask import request, jsonify
from reader import storage as s


def validate(ref):
    rects=ref.get('rects',[])
    if not isinstance(rects,list) or len(rects)>5000:
        raise ValueError('请重新选择原文位置。')
    for box in rects:
        if (not isinstance(box,list) or len(box)!=4 or
            not all(type(v) in (int,float) and math.isfinite(v) and 0<=v<=1 for v in box)):
            raise ValueError('原文坐标无效。')
    if not isinstance(ref.get('quote',''),str):
        raise ValueError('原文摘录无效。')


def preview(path,body):
    n=body.get('page',1)
    if type(n)!=int or n<1:
        raise ValueError('请输入有效页码。')
    try:
        doc=pdfengine.open(path)
    except Exception:
        raise ValueError('无法预览这份 PDF，请检查本地文件。') from None
    with doc:
        if doc.needs_pass or n>len(doc):
            raise ValueError('文档受保护或页码超出范围。')
        page=doc[n-1]
        rects=body.get('rects',[])
        word=str(body.get('find') or '').strip()
        if word:
            if len(word)>200:
                raise ValueError('请改用较短的关键词。')
            # Each result corresponds to the matching line(s) on one physical PDF page.
            for pos in (*range(n-1,len(doc)),*range(n-1)):
                pg=doc[pos]
                hits=pg.search_for(word)
                if hits:
                    page=pg
                    w,h=page.rect.width,page.rect.height
                    rects=[]
                    for hit in hits[:300]:
                        box=hit*pg.rotation_matrix
                        rects.append([round(max(0,min(1,a/b)),6) for a,b in zip(box,(w,h,w,h))])
                    break
            else:
                raise ValueError('没有找到可选文字。扫描页可直接框选原文区域。')
        pos=page.rect
        textpage=page.get_textpage()
        view=page.get_text('text',textpage=textpage)
        if rects:
            selected=[]
            for r in rects:
                x1,y1,x2,y2=r
                area=pdfengine.Rect(min(x1,x2)*pos.width,min(y1,y2)*pos.height,
                                   max(x1,x2)*pos.width,max(y1,y2)*pos.height)
                selected.append(page.get_textbox(area*page.derotation_matrix,textpage=textpage).strip())
            view='\n'.join(x for x in selected if x)
        out=dict(page=page.number+1,total=len(doc),text=view[:12000],rects=rects)
        if not body.get('clip'):
            scale=min(4,1700/max(pos.width,pos.height))
            image=page.get_pixmap(matrix=pdfengine.Matrix(scale,scale),alpha=False)
            out['jpg']=base64.b64encode(image.tobytes('jpeg',jpg_quality=90)).decode('ascii')
        return out


def register(app):
    @app.post('/api/evidence-page')
    def evidence_page():
        body=request.get_json()
        validate(body)
        with s.connect() as db:
            s.check_epoch(db,body)
            row=db.execute("""SELECT f.pdf FROM papers f JOIN papers p ON p.id=coalesce(f.parent_id,f.id)
                 WHERE p.id=? AND p.trashed='' AND f.digest=? AND f.digest!=''""",
                 (body['paper'],body['digest'])).fetchone()
            if not row or not row[0] or Path(row[0]).name!=row[0]:
                raise ValueError('原 PDF 已更换或文献已移入回收站。保留的摘录仍可查看。')
            path=s.PDF/row[0]
        return jsonify(preview(path,body))
