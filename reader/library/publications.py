"""Local reference formatting and editable meeting slides from selected material."""
import json
import re
import unicodedata
from io import BytesIO
from flask import request, jsonify, send_file
from reader import storage as s

LABELS={'title':'题名','authors':'作者','journal':'期刊','year':'年份','volume':'卷',
        'issue':'期','pages':'页码或文章号','doi':'DOI','pmid':'PMID','abbreviation':'期刊缩写'}
SECTIONS={'question':'科学问题','methods':'数据与研究方法','findings':'核心发现','insight':'研究启发'}
PPTX='application/vnd.openxmlformats-officedocument.presentationml.presentation'


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS citation_edits(
        paper INTEGER PRIMARY KEY, changes TEXT NOT NULL, rev INTEGER NOT NULL)""")


def clean(v):
    return ' '.join(re.sub(r'[\x00-\x08\x0b-\x1f]', ' ',str(v or '')).split())


def metadata(db,r):
    ref=db.execute("SELECT data FROM bibliography WHERE paper=?",(r['id'],)).fetchone()
    auto=json.loads(ref[0]) if ref else {}
    fields={k:clean(auto.get(k)) for k in LABELS}
    fields['title']=fields['title'] or clean(r['title'])
    old=clean(r['journal'])
    date=re.search(r'\b(?:18|19|20)\d\d\b',old)
    if date:
        fields['year']=fields['year'] or date[0]
        old=old.replace(date[0],'',1).strip(' ,·()（）/，')
    fields['journal']=fields['journal'] or old
    saved=db.execute("SELECT changes,rev FROM citation_edits WHERE paper=?",(r['id'],)).fetchone()
    return dict(id=r['id'],base=fields,values={**fields,**(json.loads(saved[0]) if saved else {})},
                rev=saved[1] if saved else 0)


def person(author):
    name=author.strip(' .')
    parts=name.split()
    if len(parts)<2 or re.search(r'\b(?:consortium|team|group|collaboration|investigators|study|network)\b',name,re.I):
        return name,''
    if re.fullmatch(r'(?:[A-Z][.-]?){1,6}',parts[-1]):
        return ' '.join(parts[:-1]),parts[-1].replace('.','')
    return parts[-1],''.join(w[0].upper() for w in parts[:-1] if w)


def bibtex_text(value):
    codes={'\\':r'\textbackslash{}','~':r'\textasciitilde{}','^':r'\textasciicircum{}'}
    return re.sub(r'[\\{}#%&_~^$]',lambda m:codes.get(m[0],'\\'+m[0]),value)


def format_reference(n,identifier,fields,style):
    p={k:clean(fields.get(k)) for k in LABELS}
    if not p['title']:
        raise ValueError('请先填写题名')
    authors=[person(a) for a in re.split(r'\s*[,，;；\n]\s*',str(fields.get('authors',''))) if a.strip(' .')]
    title=p['title'].rstrip('.')
    journal=p['journal']
    short=p['abbreviation'] or journal
    year,volume,issue,pages,doi=(p[k] for k in ('year','volume','issue','pages','doi'))
    en=not any(re.search('[\u4e00-\u9fff]',a[0]) for a in authors[:3])
    names=[(last+' '+initial).strip() for last,initial in authors]
    citekey=f'L{identifier:03d}'
    if style=='bibtex':
        names_bib=[bibtex_text(last)+', '+' '.join(x+'.' for x in initials if x!='-')
                   if initials else '{'+bibtex_text(last)+'}' for last,initials in authors]
        data=[('author',' and '.join(names_bib)),('title','{'+bibtex_text(title)+'}'),
              ('journal',bibtex_text(journal)),('year',bibtex_text(year)),('volume',bibtex_text(volume)),
              ('number',bibtex_text(issue)),('pages',bibtex_text(re.sub(r'(?<=\d)[–-](?=\d)','--',pages))),('doi',bibtex_text(doi))]
        return '@article{'+citekey+',\n'+',\n'.join('  '+k+' = {'+v+'}' for k,v in data if v)+'\n}'
    if style=='ris':
        data=[('TY','JOUR'),('ID',citekey),('TI',title)]
        data.extend(('AU',last+(', '+initial if initial else '')) for last,initial in authors)
        data.extend([('JO',journal),('JA',p['abbreviation']),('PY',year),('VL',volume),('IS',issue)])
        ends=re.split(r'(?<=\d)[–-](?=\d)',pages,maxsplit=1)
        data.extend(zip(('SP','EP'),ends))
        data.extend([('DO',doi),('AN',p['pmid'])])
        return '\r\n'.join(k+'  - '+v for k,v in data if v)+'\r\nER  - '
    if style=='short':
        lead=authors[0][0] if authors else citekey
        if len(authors)>1:
            lead+=' et al.' if en else '等'
        return ', '.join(x for x in [lead,short,year] if x)
    prefix=(f'[{n}] ' if style=='gb' else f'{n}. ')
    doi_text=' doi:'+doi+'.' if doi else ''
    fullvol=volume+('('+issue+')' if issue else '')
    if style=='nature':
        a=[last+', '+' '.join(i+'.' for i in initial if i!='-') if initial else last for last,initial in authors]
        start=(a[0]+' et al.' if len(a)>5 else ', '.join(a[:-1])+' & '+a[-1] if len(a)>1 else a[0] if a else '')
        rest=', '.join(v for v in [volume,pages] if v)
        out=' '.join(v for v in [start.rstrip('.')+'.' if start else '',title+'.',short,rest,'('+year+')' if year else ''] if v)
    elif style=='vancouver':
        start=', '.join(names[:6])+(', et al' if len(names)>6 else '')
        pub=';'.join(v for v in [year,fullvol] if v)
        pub=':'.join(v for v in [pub,pages] if v)
        out='. '.join(v.rstrip('.') for v in [start,title,short,pub] if v)
    elif style=='gb':
        start=', '.join(names[:3])+(', et al' if en and len(names)>3 else ', 等' if len(names)>3 else '')
        pub=', '.join(v for v in [journal,year,fullvol] if v)
        pub=': '.join(v for v in [pub,pages] if v)
        out='. '.join(v for v in [start,title+'[J]',pub] if v)
        doi_text=' DOI:'+doi+'.' if doi else ''
    else:
        raise ValueError('不支持的引用格式')
    return prefix+out.rstrip('.')+'.'+doi_text


def material(db,selection):
    out=[]
    for item in selection:
        r=s.paper(db,int(item['id']))
        if item.get('version')!=r['version']:
            raise ValueError('文献内容已更新，请重新打开组会素材。')
        info=metadata(db,r)['values']
        parts=[(SECTIONS[k],r[k]) for k in SECTIONS if k in item['fields'] and r[k].strip()]
        if item.get('discussion','').strip():
            parts.append(('讨论问题',item['discussion'].strip()))
        images=[]
        for idx in dict.fromkeys(item['images']):
            if type(idx)!=int or not 0<=idx<len(r['images']):
                raise ValueError('找不到所选截图')
            im=r['images'][idx]
            data=db.execute("SELECT content FROM shots WHERE sha=?",(im['sha'],)).fetchone()
            if not data:
                raise ValueError('截图缺失，请重新选择素材')
            caption=SECTIONS.get(im['field'],'摘录')
            source=' · '.join(filter(None,[im.get('label',''),f"第 {im['page']} 页" if im.get('page') else '']))
            images.append((caption,source,data[0]))
        out.append(dict(id=r['id'],info=info,parts=parts,images=images))
    if not out:
        raise ValueError('请先勾选文献')
    return out


def lines_for(text,limit):
    """Approximate line widths in half-width characters, preserving whole words when possible."""
    for paragraph in text.splitlines():
        line=''
        size=0
        for word in re.findall(r'[a-zA-Z0-9_]+|.',paragraph):
            if len(word)<=limit and size+len(word)>limit:
                yield line.rstrip()
                line='';size=0
            for ch in word:
                step=2 if unicodedata.east_asian_width(ch) in ('W','F','A') or ch in 'WM@%' else 1
                if size+step>limit:
                    yield line.rstrip()
                    line='';size=0
                if line or not ch.isspace():
                    line+=ch;size+=step
        if line.strip():
            yield line.rstrip()


def paged(content,width,rows):
    lines=list(lines_for(content,width))
    return ['\n'.join(lines[i:i+rows]) for i in range(0,len(lines),rows)]


def deck(papers):
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.enum.text import MSO_ANCHOR,MSO_AUTO_SIZE
    from pptx.util import Inches,Pt
    from PIL import Image
    prs=Presentation()
    prs.slide_width=Inches(13.333)
    prs.slide_height=Inches(7.5)
    prs.core_properties.title='组会文献汇报'
    prs.core_properties.author='科研文献管理'
    ink='173042';teal='08766D';muted='50697A'
    def rect(x,y,w,h,color):
        shape=slide.shapes.add_shape(MSO_SHAPE.RECTANGLE,Inches(x),Inches(y),Inches(w),Inches(h))
        shape.fill.solid();shape.fill.fore_color.rgb=RGBColor.from_string(color)
        shape.line.fill.background()
        shape.shadow.inherit=False
    def text(x,y,w,h,content,size,color=ink,bold=False):
        box=slide.shapes.add_textbox(Inches(x),Inches(y),Inches(w),Inches(h))
        frame=box.text_frame
        frame.auto_size=MSO_AUTO_SIZE.NONE
        frame.word_wrap=True
        frame.vertical_anchor=MSO_ANCHOR.MIDDLE
        frame.margin_left=frame.margin_right=frame.margin_top=frame.margin_bottom=0
        frame.text=content
        for p in frame.paragraphs:
            p.line_spacing=Pt(size*1.36)
            p.space_after=Pt(0)
            p.font.name='Microsoft YaHei'
            p.font.size=Pt(size)
            p.font.bold=bold
            p.font.color.rgb=RGBColor.from_string(color)
    def frame(section,source=''):
        nonlocal slide
        slide=prs.slides.add_slide(prs.slide_layouts[6])
        rect(0,0,13.333,.07,teal)
        rect(.63,.43,.075,.35,teal)
        text(.84,.38,10,.45,section,16,teal,True)
        text(11.65,.39,1.25,.4,code,14,muted,True)
        rect(.63,6.77,12,.012,'DCE6EA')
        footer='    ·    '.join(filter(None,[lead,source]))
        text(.65,6.89,11,.33,footer if len(footer)<95 else footer[:93]+'…',10,muted)
        text(12,6.87,.8,.33,str(len(prs.slides)).zfill(2),11,teal,True)
    slide=None
    for item in papers:
        info=item['info'];code=f"L{item['id']:03d}"
        lead=format_reference(1,item['id'],info,'short')
        title=info['title']
        for i,chunk in enumerate(paged(title,48,6)):
            frame('组会文献汇报' if not i else '文献题名 · 续')
            text(.68,1.06,12,4.48,chunk,31,ink,True)
            line='   ·   '.join(filter(None,[info['journal'],info['year']]))
            text(.7,5.6,12,.45,clean(line)[:70],17,teal,True)
            if info['doi']:
                text(.7,6.12,12,.38,'DOI  '+info['doi'],12,muted)
        for name,body in item['parts']:
            chunks=paged(body,69,12)
            for i,chunk in enumerate(chunks):
                frame(name+(f'    {i+1} / {len(chunks)}' if len(chunks)>1 else ''))
                rect(.63,1.16,12,5.25,'F3F7F8')
                text(.99,1.28,11.27,5,chunk,20,ink)
        for i,(caption,source,data) in enumerate(item['images']):
            frame(caption+f'    /    图 {i+1}',source)
            with Image.open(BytesIO(data)) as img:
                width,height=img.size
            scale=min(11.95/width,5.45/height)
            w,h=width*scale,height*scale
            slide.shapes.add_picture(BytesIO(data),Inches((13.333-w)/2),Inches(1.09+(5.45-h)/2),Inches(w),Inches(h))
    stream=BytesIO()
    prs.save(stream)
    stream.seek(0)
    return stream


def register(app):
    @app.post('/api/publications/<op>')
    def public_output(op):
        body=request.get_json()
        with s.connect() as db:
            s.check_epoch(db,body)
            if op=='list':
                return jsonify([metadata(db,s.paper(db,int(k))) for k in dict.fromkeys(body['ids'])])
            if op=='edit':
                cur=metadata(db,s.paper(db,int(body['id'])))
                if body['rev']!=cur['rev']:
                    raise s.Conflict('其他窗口已修改引用，请重新打开')
                changes={k:clean(v) for k,v in body['values'].items() if k in LABELS and clean(v)!=cur['base'][k]}
                if 'title' in changes and not changes['title']:
                    raise ValueError('题名不能为空')
                db.execute("INSERT OR REPLACE INTO citation_edits VALUES(?,?,?)",
                           (cur['id'],json.dumps(changes,ensure_ascii=False),cur['rev']+1))
                return jsonify(metadata(db,s.paper(db,cur['id'])))
            if op=='format':
                style=body['style']
                text=[format_reference(i,int(item['id']),item['values'],style)
                      for i,item in enumerate(body['items'],1)]
                return jsonify(text=('\r\n\r\n' if style=='ris' else '\n\n').join(text)+'\n')
            if op!='deck':
                raise ValueError('请选择导出类型')
            docs=material(db,body['items'])
        return send_file(deck(docs),mimetype=PPTX,as_attachment=True,download_name='组会文献汇报.pptx')
