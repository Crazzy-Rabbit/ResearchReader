"""A local meeting outline. Snapshots of excerpts never modify reading notes or figures."""
from io import BytesIO
import json
import re

from flask import jsonify,request,send_file

from reader import storage as s
from reader.library import publications as pub


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS meeting_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, slides TEXT NOT NULL,
        changed TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1)""")


def checked_text(value,limit):
    if not isinstance(value,str) or len(value)>limit or re.search(r'[\x00-\x08\x0b-\x0c\x0e-\x1f\ufffe\uffff]',value):
        raise ValueError(f'请检查文字格式，每栏最多 {limit} 字。')
    return value.replace('\r\n','\n').replace('\r','\n').replace('\t','  ')


def validate(db,items,previous):
    if not isinstance(items,list) or len(items)>500:
        raise ValueError('请将汇报分为不超过 500 个条目的提纲。')
    past={v['paper']:v for v in previous if v['paper']}
    used={(v['paper'],v['sha'],v['digest'],v['page']):v['label'] for v in previous if v['sha']}
    citations={}
    approved={}
    result=[]
    for item in items:
        if not isinstance(item,dict):
            raise ValueError('请检查提纲内容。')
        n=item.get('paper',0)
        if type(n)!=int or not 0<=n<2**63:
            raise ValueError('文献编号无效。')
        sha=item.get('sha','')
        page=item.get('page',0)
        digest=item.get('digest','')
        if (not isinstance(sha,str) or not isinstance(digest,str) or type(page)!=int or
                page<0 or bool(digest)!=bool(page) or (page and not sha) or (sha and not n)):
            raise ValueError('图表来源无效。')
        if n and n not in citations:
            try:
                r=s.paper(db,n)
            except s.Conflict:
                if n not in past:
                    raise
                citations[n]=(past[n]['cite'],past[n]['ref'])
            else:
                info=pub.metadata(db,r)['values']
                lead=pub.format_reference(1,n,info,'short')
                full=pub.format_reference(1,n,info,'vancouver')
                citations[n]=(lead,re.sub(r'^\[1\]\s*|^1\.\s*','',full))
                labels={f['digest']:f.get('edition_name') or f.get('kind') or '正文' for f in [r,*r['files']]}
                for im in [*r['images'],*db.execute("SELECT * FROM figure_saves WHERE paper=?",(n,))]:
                    data=dict(im)
                    d=data.get('digest') or ''
                    key=(n,data.get('sha'),d,data.get('page') or 0)
                    approved[key]=labels.get(d,'原 PDF') if d else '笔记图片'
        key=(n,sha,digest,page)
        label=approved.get(key,used.get(key,''))
        if sha and not label:
            raise ValueError('图表已更改，或与当前文献不匹配，请重新添加。')
        cite,ref=citations.get(n,('',''))
        result.append(dict(title=checked_text(item.get('title',''),240),
            body=checked_text(item.get('body',''),200000),paper=n,sha=sha,digest=digest,
            page=page,label=label,cite=cite,ref=ref))
    return result


def stored(db,n):
    row=db.execute('SELECT * FROM meeting_reports WHERE id=?',(n,)).fetchone()
    if not row:
        raise s.Conflict('汇报稿不存在或已在其他窗口删除，请另存一份。')
    return dict(row,slides=json.loads(row['slides']))


def presentation(report,images,include_refs):
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.enum.text import MSO_ANCHOR,MSO_AUTO_SIZE,PP_ALIGN
    from pptx.util import Inches,Pt
    from PIL import Image,ImageOps

    prs=Presentation()
    prs.slide_width=Inches(13.333)
    prs.slide_height=Inches(7.5)
    prs.core_properties.title=report['title'][:240]
    prs.core_properties.author='科研文献管理'
    ink='152842'
    muted='50657F'
    blue='4055C4'
    light='EEF1FD'
    white='FFFFFF'

    def page(color=white):
        sl=prs.slides.add_slide(prs.slide_layouts[6])
        sl.background.fill.solid()
        sl.background.fill.fore_color.rgb=RGBColor.from_string(color)
        return sl

    def rect(x,y,w,h,color):
        obj=slide.shapes.add_shape(MSO_SHAPE.RECTANGLE,Inches(x),Inches(y),Inches(w),Inches(h))
        obj.fill.solid()
        obj.fill.fore_color.rgb=RGBColor.from_string(color)
        obj.line.fill.background()
        obj.shadow.inherit=False

    def text(x,y,w,h,value,size,color=ink,bold=False,right=False):
        obj=slide.shapes.add_textbox(Inches(x),Inches(y),Inches(w),Inches(h))
        frame=obj.text_frame
        frame.word_wrap=False
        frame.auto_size=MSO_AUTO_SIZE.NONE
        frame.margin_left=frame.margin_top=frame.margin_right=frame.margin_bottom=0
        frame.vertical_anchor=MSO_ANCHOR.MIDDLE
        frame.text=value
        for p in frame.paragraphs:
            p.font.name='Microsoft YaHei'
            p.font.size=Pt(size)
            p.font.bold=bold
            p.font.color.rgb=RGBColor.from_string(color)
            p.line_spacing=Pt(size*1.36)
            p.space_before=p.space_after=0
            p.alignment=PP_ALIGN.RIGHT if right else PP_ALIGN.LEFT

    def frame(section,title,source='',part=''):
        nonlocal slide
        slide=page()
        rect(.65,.39,.12,.2,blue)
        text(.91,.3,9,.38,section,12,blue,True)
        text(9.72,.3,2.95,.38,part,12,muted,right=True)
        text(.64,.73,12.03,.92,title,22,ink,True)
        rect(.65,6.82,12.03,.012,'D8DFEE')
        caption=next(pub.lines_for(source,110),'')
        if len(caption)<len(source):
            caption+='…'
        text(.66,6.92,11.18,.27,caption,10,muted)
        text(11.97,6.92,.7,.27,f'{len(prs.slides):02}',11,blue,True,True)

    def picture(sha):
        if sha not in pics:
            try:
                with Image.open(BytesIO(images[sha]),formats=('PNG','JPEG','GIF','WEBP','BMP')) as im:
                    if im.width*im.height>40000000:
                        raise ValueError('图片分辨率过高，请先缩小截图后再汇报。')
                    src=ImageOps.exif_transpose(im)
                    src.thumbnail((2500,1800))
                    png=BytesIO()
                    src.convert('RGBA').save(png,'PNG')
                    pics[sha]=(png.getvalue(),src.width,src.height)
            except (OSError,Image.DecompressionBombError) as err:
                raise ValueError('有图片无法读取，请重新选择截图。') from err
        return pics[sha]

    pics={}
    refs={v['paper']:v['ref'] for v in report['slides'] if v['paper']}
    for i,chunk in enumerate(pub.paged(report['title'],39,5)):
        slide=page(ink)
        rect(.82,.77,.13,.22,'79DCCC')
        text(1.12,.67,10,.43,'文献组会    /    JOURNAL CLUB',14,'B8C9FF',True)
        text(.8,1.45,11.73,4.18,chunk,32,white,True)
        rect(.82,5.95,11.69,.015,'41516C')
        text(.84,6.13,10,.54,f"{report['changed'][:10]}     ·     {len(refs)} 篇文献",14,'D2DEFA')
    for seq,entry in enumerate(report['slides'],1):
        src=entry['paper']
        section=f'{seq:02}     /     '+(f'L{src:03}' if src else '讨论')
        title=entry['title'].strip() or ('图表' if entry['sha'] else '讨论')
        title_lines=list(pub.lines_for(title,52))
        body=entry['body'].strip()
        if len(title_lines)>2:
            body=title+'\n'+body
            title=title_lines[0]+'…'
        else:
            title='\n'.join(title_lines)
        fig=entry['sha']
        source='    ·    '.join(filter(None,[entry['label'],f"第 {entry['page']} 页" if entry['page'] else '',entry['cite']]))
        chunks=pub.paged(body,24 if fig else 59,12 if fig else 11) or ['']
        for i,chunk in enumerate(chunks,1):
            frame(section,title,source,f'{i} / {len(chunks)}' if len(chunks)>1 else '')
            if fig:
                blob,w,h=picture(fig)
                width=7.25 if chunk else 12
                factor=min(width/w,4.83/h)
                slide.shapes.add_picture(BytesIO(blob),Inches(.65+(width-w*factor)/2),Inches(1.82+(4.83-h*factor)/2),
                                         Inches(w*factor),Inches(h*factor))
                if chunk:
                    rect(8.14,1.84,4.55,4.8,light)
                    text(8.43,1.88,4,4.72,chunk,17)
            elif chunk:
                rect(.67,2.08,.045,4.22,'C2CCFA')
                text(1.03,1.79,11.44,4.85,chunk,20)
    if refs and include_refs:
        groups=[]
        for n,cite in refs.items():
            lines=list(pub.lines_for(f'L{n:03}    {cite}',87))
            for i in range(0,len(lines),14):
                block=lines[i:i+14]
                if not groups or len(groups[-1])+1+len(block)>14:
                    groups.append([])
                elif groups[-1]:
                    groups[-1].append('')
                groups[-1].extend(block)
        for i,group in enumerate(groups,1):
            frame('REFERENCES','参考文献',f'{len(refs)} 篇文献',f'{i} / {len(groups)}')
            text(.67,1.84,12,4.79,'\n'.join(group),16)
    stream=BytesIO()
    prs.save(stream)
    stream.seek(0)
    return stream


def register(app):
    @app.get('/api/reporting')
    def report_list():
        with s.connect() as db:
            rows=db.execute("SELECT id,title,changed,rev FROM meeting_reports ORDER BY changed DESC")
            return jsonify([dict(row) for row in rows])

    @app.get('/api/reporting/<int:num>')
    def report_detail(num):
        with s.connect() as db:
            return jsonify(stored(db,num))

    @app.post('/api/reporting')
    def edit_report():
        body=request.get_json()
        n=body.get('id',0)
        op=body.get('op')
        if op not in ('save','delete','export') or type(n)!=int or not 0<=n<2**63:
            raise ValueError('请选择有效的汇报稿。')
        with s.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,body)
            prev=stored(db,n) if n else None
            if prev and prev['rev']!=body.get('rev'):
                raise s.Conflict('另一窗口已修改汇报稿，请另存一份。')
            if op=='save':
                title=checked_text(body.get('title',''),240).strip()
                if not title:
                    raise ValueError('请填写汇报标题。')
                slides=validate(db,body.get('slides'),prev['slides'] if prev else [])
                values=(title,json.dumps(slides,ensure_ascii=False),s.now_stamp())
                if prev:
                    db.execute("UPDATE meeting_reports SET title=?,slides=?,changed=?,rev=rev+1 WHERE id=?",(*values,n))
                else:
                    n=db.execute("INSERT INTO meeting_reports(title,slides,changed) VALUES(?,?,?)",values).lastrowid
                return jsonify(stored(db,n))
            if not prev:
                raise ValueError('请先保存提纲。')
            if op=='delete':
                db.execute("DELETE FROM meeting_reports WHERE id=?",(n,))
                return jsonify(deleted=n)
            if not prev['slides']:
                raise ValueError('请先添加汇报内容。')
            images={}
            for sha in {v['sha'] for v in prev['slides'] if v['sha']}:
                img=db.execute("SELECT content FROM shots WHERE sha=?",(sha,)).fetchone()
                if not img:
                    raise ValueError('有图片不可用，请重新添加图表。')
                images[sha]=img[0]
        pptx=presentation(prev,images,body.get('references',True))
        return send_file(pptx,mimetype=pub.PPTX,as_attachment=True,download_name='文献组会.pptx')
