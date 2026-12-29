"""Local manuscript outlines and material snapshots, one per research project."""
import base64
import json
import re
from html import escape
from io import BytesIO

from flask import jsonify, request, send_file

from reader.library import publications
from reader import storage as s
from reader.knowledge import writing
from reader.knowledge import word_refs
from reader.pdf import tracing


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS manuscripts (
        project INTEGER PRIMARY KEY, rev INTEGER NOT NULL, outline TEXT NOT NULL)""")


def starter():
    topics = [
        ('intro', '', 'Introduction'), ('background', 'intro', '研究背景'),
        ('limits', 'intro', '现有方法的局限'), ('problem', 'intro', '科学问题'),
        ('methods', '', 'Methods'), ('model', 'methods', 'Statistical model'),
        ('simulation', 'methods', 'Simulation design'), ('results', '', 'Results'),
        ('discussion', '', 'Discussion'), ('compare', 'discussion', '与已有研究的比较'),
        ('advantages', 'discussion', '方法优势'), ('drawbacks', 'discussion', '局限性')]
    return [dict(id=k,parent=p,title=t,cards=[]) for k,p,t in topics]


def checked(db, outline):
    if not isinstance(outline,list) or not outline:
        raise ValueError('请至少保留一个章节。')
    ids=set()
    cards=set()
    for section in outline:
        key=section['id']
        if key in ids or not re.fullmatch(r'[a-zA-Z0-9_-]+',key) or not section['title'].strip():
            raise ValueError('请输入有效的章节名称。')
        ids.add(key)
        for card in section['cards']:
            token=card.get('id')
            if not isinstance(token,str) or not token or token in cards:
                raise ValueError('素材编号重复或无效，请重新打开写作工作台。')
            cards.add(token)
            if not (card['text'].strip() or card['title'].strip() or card['images'] or card['refs']):
                raise ValueError('请输入素材内容。')
            card['rich']=writing.clean_ops(card.get('rich'),card['text'])
            for im in card['images']:
                if not db.execute('SELECT 1 FROM shots WHERE sha=?',(im['sha'],)).fetchone():
                    raise ValueError('截图已失效，请再次选取素材。')
            for ref in card['refs']:
                if type(ref['paper'])!=int or not db.execute('SELECT 1 FROM papers WHERE id=? AND parent_id IS NULL',(ref['paper'],)).fetchone():
                    raise ValueError('未找到引用的文献。')
                tracing.validate(ref)
                if ref.get('page') and not re.fullmatch(r'\d+',str(ref['page'])):
                    raise ValueError('文献页码无效。')
    # Keep each subtree contiguous even after a chapter is moved.
    ordered=[]
    def walk(parent,depth):
        for sec in outline:
            if sec['parent']==parent:
                if depth>5:
                    raise ValueError('最多支持五级章节。')
                ordered.append(sec)
                walk(sec['id'],depth+1)
    walk('',1)
    if len(ordered)!=len(ids):
        raise ValueError('不能将章节移到自身或子章节下。')
    return ordered


def export_plan(db, outline, focus, style):
    # Include ancestor headings, skip unused placeholders.
    keep=set()
    parent={sec['id']:sec['parent'] for sec in outline}
    for sec in outline:
        if not sec['cards']:
            continue
        parents=[]
        k=sec['id']
        while k:
            parents.append(k)
            k=parent[k]
        if not focus or focus in parents:
            keep.update(parents[:parents.index(focus)+1] if focus else parents)
    if not keep:
        raise ValueError('所选章节还没有写作素材。')
    levels={'':0}
    used={}
    plan=[]
    for sec in outline:
        if sec['id'] not in keep:
            continue
        level=levels[sec['id']]=levels.get(sec['parent'],0)+1
        plan.append(('heading',level,sec['title']))
        for card in sec['cards']:
            citations=[]
            for ref in card['refs']:
                paper=ref['paper']
                if paper not in used:
                    r=db.execute('SELECT * FROM papers WHERE id=?',(paper,)).fetchone()
                    meta=publications.metadata(db,r)['values']
                    idx=len(used)+1
                    used[paper]=(idx,publications.format_reference(idx,paper,meta,style))
                details=['L%03d'%paper]
                if ref.get('page'):
                    pdf=db.execute("SELECT edition_name,kind FROM papers WHERE digest=? AND digest!=''",(ref.get('digest',''),)).fetchone()
                    if pdf:
                        details.append(pdf['edition_name'] or pdf['kind'] or '正文')
                    details.append(f"第 {ref['page']} 页")
                marker=f"[{used[paper][0]}] "+' · '.join(details)
                if marker not in citations:
                    citations.append(marker)
            plan.append(('card',card,'　'.join(citations)))
            for image in card['images']:
                row=db.execute("SELECT mime,content FROM shots WHERE sha=?",(image['sha'],)).fetchone()
                if not row:
                    raise ValueError('素材缺少图片，无法完整导出。')
                label=image.get('label') or '截图'
                if image.get('page'):
                    label+=f" · 第 {image['page']} 页"
                plan.append(('image',row,label))
    return plan,[v for _,v in used.values()]


def markdown(name, plan, refs):
    lines=['# '+escape(name)]
    for kind,value,label in plan:
        if kind=='heading':
            lines.append('#'*(value+1)+' '+escape(label))
        elif kind=='card':
            if value['title']:
                lines.append('**'+escape(value['title'])+'**')
            if value['text']:
                ops=value['rich'] or [{'insert':value['text']}]
                lines.append(writing.markdown(value['text'],ops).replace('![',r'\!['))
            if label:
                lines.append(escape(label))
        else:
            image=base64.b64encode(value['content']).decode('ascii')
            lines.append(f"![{escape(label)}](data:{value['mime']};base64,{image})")
    if refs:
        lines.extend(['## 参考文献',*map(escape,refs)])
    return BytesIO(('\n\n'.join(lines)+'\n').encode('utf-8'))


def word(name, plan, refs, style='gb'):
    from docx import Document
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt, RGBColor

    def xml_text(text):
        return re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]', '',text)

    doc=Document()
    doc.core_properties.title=xml_text(name)[:240]
    doc.core_properties.author=''
    for style_name in ['Normal','Title',*['Heading '+str(i) for i in range(1,6)]]:
        f=doc.styles[style_name]
        f.font.name='Calibri'
        f._element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'),'微软雅黑')
        f.font.color.rgb=RGBColor.from_string('213052' if style_name=='Normal' else '344CA1')
    doc.styles['Normal'].font.size=Pt(11)
    doc.styles['Normal'].paragraph_format.line_spacing=1.25
    doc.add_heading(xml_text(name),0)
    for kind,value,label in plan:
        if kind=='heading':
            doc.add_heading(xml_text(label),value)
        elif kind=='card':
            if value['title']:
                para=doc.add_paragraph()
                para.paragraph_format.keep_with_next=True
                para.add_run(xml_text(value['title'])).bold=True
            if value['text']:
                para=None
                for part in value['rich'] or [{'insert':value['text']}]:
                    insert=part['insert']
                    attr=part.get('attributes',{})
                    # Preserve the exact source as editable LaTeX, including unsupported macros.
                    if isinstance(insert,dict):
                        insert='$'+insert['formula']+'$'
                    for i,chunk in enumerate(insert.split('\n')):
                        if i:
                            if para is None:
                                para=doc.add_paragraph()
                            if attr.get('list'):
                                para.style='List Bullet' if attr['list']=='bullet' else 'List Number'
                            para=None
                        if not chunk:
                            continue
                        if para is None:
                            para=doc.add_paragraph()
                        run=para.add_run(xml_text(chunk))
                        run.bold=attr.get('bold')
                        run.italic=attr.get('italic')
                        run.underline=attr.get('underline')
                        run.font.strike=attr.get('strike')
                        if attr.get('script')=='super':
                            run.font.superscript=True
                        if attr.get('script')=='sub':
                            run.font.subscript=True
            if label:
                word_refs.write_citations(doc,xml_text(label),style)
        else:
            picture=doc.add_picture(BytesIO(value['content']))
            scale=min(1,Cm(15)/picture.width,Cm(17)/picture.height)
            picture.width=int(picture.width*scale)
            picture.height=int(picture.height*scale)
            doc.add_paragraph(xml_text(label),'Caption')
    if refs:
        word_refs.write_list(doc,[xml_text(x) for x in refs])
    blob=BytesIO()
    doc.save(blob)
    blob.seek(0)
    return blob


def register(app):
    @app.route('/api/manuscript/<int:project>',methods=['GET','POST'])
    def manuscript_action(project):
        with s.connect() as db:
            if request.method=='POST':
                db.execute('BEGIN IMMEDIATE')
                body=request.get_json()
                s.check_epoch(db,body)
            name=db.execute('SELECT name FROM projects WHERE id=?',(project,)).fetchone()
            if not name:
                raise ValueError('所选项目不存在。')
            saved=db.execute("SELECT * FROM manuscripts WHERE project=?",(project,)).fetchone()
            rev=saved['rev'] if saved else 0
            outline=json.loads(saved['outline']) if saved else starter()
            if request.method=='GET':
                return jsonify(rev=rev,outline=outline)
            if body.get('rev')!=rev:
                raise s.Conflict('其他窗口已更改此项目，请保留当前修改后重新打开写作工作台。')
            if body['op']=='save':
                outline=checked(db,body['outline'])
                db.execute("""INSERT INTO manuscripts VALUES (?,?,?) ON CONFLICT(project)
                              DO UPDATE SET rev=excluded.rev,outline=excluded.outline""",
                           (project,rev+1,json.dumps(outline,ensure_ascii=False)))
                return jsonify(rev=rev+1,outline=outline)
            if body['op'] not in ('docx','md'):
                raise ValueError('未识别的导出格式。')
            plan,refs=export_plan(db,outline,body.get('focus',''),body.get('style','gb'))
        if body['op']=='docx':
            return send_file(word(name[0],plan,refs,body.get('style','gb')),
                mimetype='application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                as_attachment=True,download_name='manuscript.docx')
        return send_file(markdown(name[0],plan,refs),mimetype='text/markdown',
                         as_attachment=True,download_name='manuscript.md')
