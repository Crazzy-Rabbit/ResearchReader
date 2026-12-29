"""Local Word citation round trips. No Office automation, external services or source writes."""
import hashlib
import json
import re
import secrets
from copy import deepcopy
from io import BytesIO
from zipfile import ZipFile, BadZipFile
from lxml import etree as E
from flask import jsonify, request, send_file

from reader.library import publications as pub
from reader import storage as s

W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
DOC='word/document.xml'
MIME='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
MARK='RRcite:'
LIST='RRRefs_'
TOKEN=re.compile(r'\{\{\s*(L\d{1,12}(?:\s*[,，;；]\s*L\d{1,12})*)\s*\}\}',re.I)
SPACE='{http://www.w3.org/XML/1998/namespace}space'


def element(tag, **attrs):
    return E.Element(W+tag, {W+k:str(v) for k,v in attrs.items()})


def text_run(value, base=None):
    run=element('r')
    if base is not None and base.find(W+'rPr') is not None:
        run.append(deepcopy(base.find(W+'rPr')))
    t=element('t')
    t.set(SPACE,'preserve')
    t.text=value
    run.append(t)
    return run


def citation(num, label, base=None):
    node=element('sdt')
    props=element('sdtPr')
    props.extend([element('alias',val=f'科研文献管理 · L{num:03d}'),
                  element('tag',val=MARK+str(num)),element('id',val=secrets.randbelow(2**31-1)+1)])
    content=element('sdtContent')
    content.append(text_run(label,base))
    node.extend([props,content])
    return node


def formatted_run(index,style,base=None,adjacent=False):
    value={'gb':f'[{index}]','vancouver':f'({index})','nature':(',' if adjacent else '')+str(index)}[style]
    run=text_run(value,base)
    props=run.find(W+'rPr')
    if props is None:
        props=element('rPr')
        run.insert(0,props)
    for element_ in list(props.findall(W+'vertAlign')):
        props.remove(element_)
    if style=='nature':
        props.append(element('vertAlign',val='superscript'))
    return run


def write_citations(doc,label,style='gb'):
    """Keep the PDF location legible; only the numeric part is a Word content control."""
    paragraph=doc.add_paragraph(style='Caption')
    start=0
    for m in re.finditer(r'\[(\d+)\](?=\s+L(\d+)\b)',label):
        if m.start()>start:
            paragraph.add_run(label[start:m.start()])
        node=citation(int(m[2]),m[0])
        node.find(W+'sdtContent')[:]=[formatted_run(int(m[1]),style)]
        paragraph._p.append(node)
        start=m.end()
    paragraph.add_run(label[start:])


def checksum(value):
    return hashlib.sha256(value.encode('utf-8')).hexdigest()[:12]


def ref_paragraph(i, text, bookmark):
    p=element('p')
    if not i:
        fmt=element('pPr')
        fmt.append(element('pStyle',val='Heading1'))
        p.append(fmt)
    p.extend([element('bookmarkStart',id=bookmark,name=f'{LIST}{i}_{checksum(text)}'),
              text_run(text),element('bookmarkEnd',id=bookmark)])
    return p


def write_list(doc,refs):
    if refs:
        for i,text in enumerate(['参考文献',*refs]):
            doc.add_paragraph()._p.extend(list(ref_paragraph(i,text,i+1)))


def strip_list(body):
    """Only replace whole, unedited paragraphs created by this tool."""
    found=[]
    for bm in body.iter(W+'bookmarkStart'):
        name=bm.get(W+'name','')
        if not name.startswith(LIST):
            continue
        p=bm.getparent()
        text=''.join(t.text or '' for t in p.iter(W+'t'))
        if (p.getparent()!=body or p.tag!=W+'p' or name!=f'{LIST}{len(found)}_{checksum(text)}'
                or len(p.findall(W+'bookmarkStart'))!=1
                or not any(b.get(W+'id')==bm.get(W+'id') for b in p.findall(W+'bookmarkEnd'))
                or any(el.tag in (W+'drawing',W+'object',W+'pict',W+'sectPr',W+'fldChar',W+'instrText',
                                  W+'hyperlink',W+'endnoteReference',W+'commentReference',W+'commentRangeEnd',
                                  W+'sdt',W+'commentRangeStart',W+'ins',W+'del',W+'footnoteReference')
                       for el in p.iter())):
            raise ValueError('自动生成的参考文献区已编辑，请先把手写内容移到列表外，并整段删除旧列表和标题，再重新选择副本。')
        found.append(p)
    for p in found:
        body.remove(p)
    return bool(found)


def replace_tokens(body):
    """Markers may span multiple Word runs. Preserve each surrounding run's formatting."""
    for p in body.iter(W+'p'):
        if not any('{' in (t.text or '') for t in p.iter(W+'t')):
            continue
        # Spellchecking boundaries can split a pasted code. Word recreates them.
        for boundary in p.findall(W+'proofErr'):
            p.remove(boundary)
        group=[]
        for r in [*p,None]:
            if r is not None and r.tag==W+'r' and all(x.tag in (W+'t',W+'rPr') for x in r) and r.find(W+'t') is not None:
                group.append(r)
                continue
            if not group:
                continue
            spans=[]
            text=''
            for run in group:
                value=''.join(x.text or '' for x in run.findall(W+'t'))
                spans.append((len(text),run,value))
                text+=value
            group=[]
            matches=list(TOKEN.finditer(text))
            if not matches:
                continue
            if any(a.tag in (W+'sdt',W+'ins',W+'del',W+'txbxContent') for a in p.iterancestors()):
                raise ValueError('请把引用标记移到普通正文或表格，并在副本中处理相关修订。')
            # Build a fresh run sequence, leaving other paragraph children untouched.
            new=[]
            def keep(lo,hi):
                for at,run,v in spans:
                    if at>=hi:
                        break
                    if at+len(v)>lo:
                        part=v[max(0,lo-at):hi-at]
                        if part:
                            new.append(deepcopy(run) if part==v else text_run(part,run))
            cursor=0
            for m in matches:
                keep(cursor,m.start())
                base=next(run for at,run,v in spans if at<=m.start()<at+len(v))
                numbers=dict.fromkeys(int(n) for n in re.findall(r'\d+',m[1]))
                new.extend(citation(n,'[?]',base) for n in numbers)
                cursor=m.end()
            keep(cursor,len(text))
            index=p.index(spans[0][1])
            p[index:index+len(spans)]=new
        if re.search(r'\{\{\s*[Ll]\d',''.join(t.text or '' for t in p.iter(W+'t'))):
            raise ValueError('发现无法识别的标记。请在正文或表格中使用 {{L001}} 或 {{L001,L002}}，不要跨链接、换行或修订。')


def open_word(stream):
    try:
        source=ZipFile(stream)
        entries=source.infolist()
        if (len(entries)>5000 or sum(x.file_size for x in entries)>350*1024**2
                or source.getinfo(DOC).file_size>32*1024**2):
            raise ValueError('文稿较大，请先压缩图片或分章节处理。')
        if len({x.filename.casefold() for x in entries})!=len(entries) or any(
            x.flag_bits&1 or 'vbaproject' in x.filename.casefold() or x.filename.lower().startswith('_xmlsignatures/')
            for x in entries):
            raise ValueError('只支持未加密、无宏、未签名的普通 .docx 文件。')
        parser=E.XMLParser(resolve_entities=False,load_dtd=False,no_network=True)
        root=E.fromstring(source.read(DOC),parser)
        if root.getroottree().docinfo.doctype or root.find(W+'body') is None:
            raise ValueError('请选择普通 Word .docx 文档。')
        return source,root
    except (KeyError, RuntimeError, BadZipFile, E.XMLSyntaxError, OSError, NotImplementedError):
        raise ValueError('文件无法读取，请在 Word 中另存为普通 .docx 副本。') from None


def doi(v):
    return re.sub(r'^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)','',v.strip().casefold())


def arrange(root, db, style, merge):
    body=root.find(W+'body')
    had_list=strip_list(body)
    replace_tokens(body)
    order={}
    entries=[]
    warnings=[]
    blocked=[]
    counts={}
    doi_first={}
    title_first={}
    ids=[]
    external=any(re.search(r'\b(?:ZOTERO_ITEM|ZOTERO_BIBL|CITATION|BIBLIOGRAPHY)\b',t.text or '',re.I)
                 for t in body.iter(W+'instrText'))
    if external:
        warnings.append('发现 Word 或 Zotero 域。这些域不参与本次编号，请勿混用不同引用系统。')
    if any(re.fullmatch(r'参考文献|References|Bibliography',''.join(t.text or '' for t in p.iter(W+'t')).strip(),re.I)
           for p in body.findall(W+'p')):
        warnings.append('检测到其他参考文献标题。手写列表会保留，请核对文末是否重复。')
    for tag in body.iter(W+'tag'):
        code=tag.get(W+'val','')
        if not code.startswith(MARK):
            continue
        name=code[len(MARK):]
        control=tag.getparent().getparent()
        content=control.find(W+'sdtContent')
        old=''.join(t.text or '' for t in content.iter(W+'t')).strip() if content is not None else ''
        if (not re.fullmatch(r'\d{1,12}',name) or content is None or control.getparent().tag!=W+'p'
                or not re.fullmatch(r'\[(?:\d+|\?)\]|\(\d+\)|,?\d+',old)
                or any(a.tag in (W+'ins',W+'del',W+'moveFrom',W+'moveTo',W+'txbxContent') for a in control.iterancestors())
                or any(x.tag not in (W+'rPr',W+'t') for r in content.findall(W+'r') for x in r)
                or any(x.tag not in (W+'r',W+'proofErr') for x in content)):
            raise ValueError('引用控件已被拆分或包含手写内容。请先处理相关修订，或将该控件换成 {{L编号}} 再试。')
        num=int(name)
        ids.append(num)
        if num not in order:
            row=db.execute("SELECT id,title,journal FROM papers WHERE id=? AND parent_id IS NULL AND trashed=''",(num,)).fetchone()
            if row is None:
                blocked.append(f'L{num:03d} 未找到，请核对编号或从回收站恢复。')
                order[num]=0
                continue
            f=pub.metadata(db,row)['values']
            d=doi(f['doi'])
            key=s.normalize(f['title'])
            same=doi_first.get(d) if re.fullmatch(r'10\.\d{4,9}/\S+',d) else None
            other=title_first.get(key)
            if same:
                warnings.append(f'L{same:03d} 与 L{num:03d} 的 DOI 相同，'+('共用编号。' if merge else '保留各自编号。'))
            elif other:
                warnings.append(f'L{other:03d} 与 L{num:03d} 的题名相同，请人工核对。')
            if same and merge:
                order[num]=order[same]
            else:
                doi_first.setdefault(d,num)
                title_first.setdefault(key,num)
                index=len(entries)+1
                order[num]=index
                missing=[pub.LABELS[k] for k in ('authors','journal','year') if not f[k]]
                entries.append(dict(id=num,index=index,text=pub.format_reference(index,num,f,style),missing=missing))
        index=order[num]
        counts[index]=counts.get(index,0)+1
        prev=content.find(W+'r')
        neighbor=control.getprevious()
        while neighbor is not None and neighbor.tag==W+'proofErr':
            neighbor=neighbor.getprevious()
        adjacent=neighbor is not None and neighbor.tag==W+'sdt' and any(
            t.get(W+'val','').startswith(MARK) for t in neighbor.iter(W+'tag'))
        content[:]=[formatted_run(index,style,prev,adjacent)]
    if not ids:
        if had_list:
            warnings.append('未找到正文引文。生成副本时会移除本程序原先生成的参考文献列表。')
        else:
            blocked.append('没有发现本程序的引文。请在正文粘贴 {{L001}} 这样的标记，保存后重新选择。')
    for entry in entries:
        entry['count']=counts[entry['index']]
    if entries:
        bookmark=max((int(b.get(W+'id')) for b in body.iter(W+'bookmarkStart') if b.get(W+'id','').isdigit()),default=0)+1
        anchor=body.find(W+'sectPr')
        pos=body.index(anchor) if anchor is not None else len(body)
        for i,text in enumerate(['参考文献',*(item['text'] for item in entries)]):
            body.insert(pos+i,ref_paragraph(i,text,bookmark+i))
    return dict(entries=entries,warnings=warnings,blocked=blocked,count=len(ids),ids=list(dict.fromkeys(ids)))


def document_output(source,root):
    output=BytesIO()
    with ZipFile(output,'w') as z:
        for part in source.infolist():
            raw=(E.tostring(root,encoding='UTF-8',xml_declaration=True,standalone=True) if part.filename==DOC
                 else source.read(part))
            z.writestr(part,raw)
    output.seek(0)
    return output

# Only bibliographic fields participate. Never export file paths, local aliases, notes or PDFs.
CSL={'title':'title','journal':'container-title','abbreviation':'container-title-short','doi':'DOI',
     'volume':'volume','issue':'issue','pages':'page','pmid':'PMID'}


def to_csl(num,f):
    item={'type':'article-journal','id':f'L{num:03d}'}
    item.update({v:f[k] for k,v in CSL.items() if f.get(k)})
    if re.fullmatch(r'\d{4}',f['year']):
        item['issued']={'date-parts':[[int(f['year'])]]}
    authors=[]
    for full in re.split(r'\s*[,;，；]\s*',f['authors']):
        if full:
            family,initials=pub.person(full)
            # Preserve full given names when present and unambiguous.
            if initials and full.endswith(' '+family):
                authors.append(dict(family=family,given=full[:-len(family)].strip()))
            elif initials:
                authors.append(dict(family=family,given=' '.join(c+'.' for c in initials)))
            else:
                authors.append(dict(literal=full))
    if authors:
        item['author']=authors
    return item


def from_csl(row):
    def clean(v):
        if isinstance(v,(str,int,float)):
            text=pub.clean(v)
            if len(text)>10000:
                raise ValueError('书目字段过长，请检查文件。')
            return text
        return ''
    fields={k:clean(row.get(v)) for k,v in CSL.items()}
    fields['doi']=doi(fields['doi'])
    issued=row.get('issued')
    if isinstance(issued,dict):
        date=issued.get('date-parts')
        if isinstance(date,list) and date and isinstance(date[0],list) and date[0]:
            fields['year']=clean(date[0][0])
    names=[]
    if isinstance(row.get('author'),list):
        for a in row['author']:
            if isinstance(a,dict):
                author=clean(a.get('literal')) or (clean(a.get('given'))+' '+clean(a.get('family'))).strip()
                if author:
                    names.append(author)
    fields['authors']='; '.join(names)
    return {k:v for k,v in fields.items() if v}


def zotero_plan(db,rows):
    if not isinstance(rows,list) or not 1<=len(rows)<=2500:
        raise ValueError('请选择 Zotero 导出的 CSL JSON 数组，每次最多 2500 条。')
    refs={}
    idx={}
    for r in db.execute('SELECT id,title,journal,trashed,parent_id FROM papers'):
        data=pub.metadata(db,r)
        refs[r['id']]=(r,data)
        f=data['values']
        for key in ('title:'+s.normalize(f['title']),'title:'+s.normalize(r['title']),
                    'doi:'+doi(f['doi']) if f['doi'] else '', 'pmid:'+f['pmid'] if f['pmid'] else ''):
            if key:
                idx.setdefault(key,set()).add(r['id'])
    planned=[]
    seen=set()
    for i,item in enumerate(rows):
        if not isinstance(item,dict):
            raise ValueError('请确认文件格式为 CSL JSON。')
        f=from_csl(item)
        title=f.get('title')
        if not title or item.get('type','') in ('note','attachment'):
            continue
        keys={'title:'+s.normalize(title)}
        for k in ('doi','pmid'):
            if f.get(k):
                keys.add(k+':'+f[k])
        ids=set().union(*(idx.get(k,set()) for k in keys))
        info=dict(i=i,title=title,why='',id=0,rev=0,changes=f)
        if keys&seen:
            info['why']='文件内有重复记录'
        elif len(ids)>1:
            info['why']='可能匹配多条本地文献'
        elif ids:
            num=next(iter(ids))
            r,meta=refs[num]
            cur=meta['values']
            info.update(id=num,rev=meta['rev'])
            if r['trashed'] or r['parent_id']:
                info['why']='已在回收站或作为附件'
            elif any(f.get(k) and cur[k] and doi(f[k])!=doi(cur[k]) for k in ('doi','pmid','year')):
                info['why']='标识或年份冲突'
            else:
                info['changes']={k:v for k,v in f.items() if not cur.get(k)}
                if not info['changes']:
                    info['why']='没有缺漏'
        seen.update(keys)
        if info['why']:
            info['changes']={}
        info['signature']=checksum(json.dumps(info,ensure_ascii=False,sort_keys=True))
        planned.append(info)
    if not planned:
        raise ValueError('没有包含题名的书目记录。')
    return planned


def import_metadata(db,plan,selection,project):
    if not db.execute('SELECT 1 FROM projects WHERE id=?',(project,)).fetchone():
        raise ValueError('项目已变更，请重新选择。')
    selected=[p for p in plan if p['signature'] in selection and not p['why']]
    if not selected or len(selected)!=len(selection):
        raise ValueError('书目有变化，请重新选择文件并确认导入。')
    for row in selected:
        fields=row['changes']
        if row['id']:
            num=row['id']
            old=db.execute('SELECT changes FROM citation_edits WHERE paper=?',(num,)).fetchone()
            updates=json.loads(old[0]) if old else {}
            updates.update(fields)
            db.execute("INSERT OR REPLACE INTO citation_edits VALUES(?,?,?)",
                       (num,json.dumps(updates,ensure_ascii=False),row['rev']+1))
        else:
            title=fields['title']
            category,tags=s.catalog.classify(title)
            journal=' '.join(v for v in [fields.get('journal'),fields.get('year')] if v)
            num=db.execute("""INSERT INTO papers(title,journal,category,tags,status,added_at)
                              VALUES(?,?,?,?,'未读',?)""",(title,journal,category,tags,s.now_stamp())).lastrowid
            db.execute("INSERT INTO bibliography(paper,data,private) VALUES(?,?,1)",
                       (num,json.dumps(fields,ensure_ascii=False)))
            db.execute("INSERT INTO links(paper,project) VALUES(?,?)",(num,project))
    return len(selected)


def register(app):
    @app.post('/api/word-refs/<op>')
    def word_refs_action(op):
        if op in ('check','update'):
            form=request.form
            if 'file' not in request.files or request.content_length and request.content_length>128*1024**2:
                raise ValueError('请选择不超过 125 MB 的普通 .docx 文稿。')
            style=form.get('style','gb')
            if style not in ('gb','vancouver','nature'):
                raise ValueError('请选择期刊格式。')
            with s.connect() as db:
                s.check_epoch(db,form)
            src,root=open_word(request.files['file'].stream)
            with src:
                with s.connect() as db:
                    s.check_epoch(db,form)
                    report=arrange(root,db,style,form.get('merge')=='1')
                signature=checksum(json.dumps(report,ensure_ascii=False,sort_keys=True))
                if op=='check':
                    return jsonify(**report,signature=signature)
                if report['blocked']:
                    raise ValueError(report['blocked'][0])
                if form.get('signature')!=signature:
                    raise ValueError('引用信息已变更，请重新检查文稿。')
                try:
                    out=document_output(src,root)
                except (BadZipFile,OSError,RuntimeError,NotImplementedError):
                    raise ValueError('文档附件无法完整读取，请重新保存一个 Word 副本。') from None
            return send_file(out,mimetype=MIME,as_attachment=True,download_name='references.docx')

        data=request.get_json()
        with s.connect() as db:
            if op=='import':
                db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,data)
            if op in ('preview','import'):
                plan=zotero_plan(db,data['items'])
                if op=='preview':
                    return jsonify(rows=plan)
                if data.get('confirm') is not True:
                    raise ValueError('请先确认选中的书目。')
                return jsonify(count=import_metadata(db,plan,data['selected'],int(data['project'])))
            if op!='exchange' or data['format'] not in ('ris','bibtex','csl'):
                raise ValueError('请选择书目格式。')
            ids=list(dict.fromkeys(int(v) for v in data['ids']))
            if not ids:
                raise ValueError('请先选择文献。')
            fmt=data['format']
            values=[]
            for num in ids:
                row=db.execute("SELECT id,title,journal FROM papers WHERE id=? AND trashed='' AND parent_id IS NULL",(num,)).fetchone()
                if not row:
                    raise ValueError('文献列表已变更，请刷新后重试。')
                f=pub.metadata(db,row)['values']
                values.append(to_csl(num,f) if fmt=='csl' else pub.format_reference(len(values)+1,num,f,fmt))
            return jsonify(text=json.dumps(values,ensure_ascii=False,indent=2) if fmt=='csl' else '\r\n\r\n'.join(values)+'\r\n')
