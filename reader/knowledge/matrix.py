"""Project comparison matrices are snapshots. They never write through to papers or method cards."""
from io import BytesIO
import json
import re

from flask import jsonify, request, send_file
from openpyxl import Workbook

from reader.services.exports import _sheet
from reader import storage as s
from reader.pdf import tracing


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS method_matrices(
        id TEXT PRIMARY KEY, name TEXT NOT NULL, project INTEGER NOT NULL,
        payload TEXT NOT NULL, rev INTEGER NOT NULL, changed TEXT NOT NULL, archived INTEGER DEFAULT 0)""")


def checked(db, data):
    def words(text, limit):
        if not isinstance(text,str) or len(text)>limit or not text.strip() or re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]',text):
            raise ValueError(f'请检查矩阵中的名称或文字（最多 {limit} 字）')
        return text

    name=words(data.get('name'),120).strip()
    project=data.get('project',0)
    if type(project) is not int or project and not db.execute('SELECT 1 FROM projects WHERE id=?',(project,)).fetchone():
        raise ValueError('科研项目不存在，请刷新')
    rows,columns=data.get('rows'),data.get('columns')
    if not isinstance(rows,list) or not 1<=len(rows)<=160 or not isinstance(columns,list) or len(columns)>200:
        raise ValueError('单张矩阵支持 1 至 160 个维度、最多 200 个方法')
    keys=set()
    for row in rows:
        key=row['id']
        if not isinstance(key,str) or not re.fullmatch('[a-z][a-z0-9_-]{0,64}',key) or key in keys or key in {'constructor','prototype'}:
            raise ValueError('比较维度重复或无效')
        keys.add(key)
        words(row['label'],100)
        if type(row.get('hidden',False)) is not bool:
            raise ValueError('请检查维度状态')
    if all(row.get('hidden') for row in rows):
        raise ValueError('请至少保留一个可见维度')
    papers={r[0] for r in db.execute('SELECT id FROM papers WHERE parent_id IS NULL')}
    for c in columns:
        words(c['name'],500)
        ids=c['papers']
        if not isinstance(ids,list) or any(type(i) is not int or i not in papers for i in ids):
            raise ValueError('引用的文献不存在，请确认文献编号')
        if not isinstance(c['cells'],dict) or not isinstance(c['refs'],dict) or not (c['cells'].keys() | c['refs'].keys())<=keys:
            raise ValueError('单元格与维度不匹配')
        for text in c['cells'].values():
            if not isinstance(text,str) or len(text)>500000 or re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]',text):
                raise ValueError('单元格中的文字过长或含异常字符')
        for refs in c['refs'].values():
            if not isinstance(refs,list):
                raise ValueError('来源格式无效')
            for ref in refs:
                page,digest=ref.get('page',0),ref.get('digest','')
                if type(ref['paper']) is not int or ref['paper'] not in papers or type(page) is not int or not 0<=page<=1000000:
                    raise ValueError('引用的文献或页码无效')
                if not isinstance(digest,str) or (digest or page) and not re.fullmatch('[a-f0-9]{64}',digest):
                    raise ValueError('原文标识无效')
                tracing.validate(ref)
                words(ref['label'],140)
    return dict(name=name,project=project,rows=rows,columns=columns)


def workbook(db,model):
    docs={r['id']:r for r in db.execute('SELECT id,title,journal,trashed FROM papers WHERE parent_id IS NULL')}
    files={r['digest']:r['edition_name'] or r['kind'] or '正文'
           for r in db.execute("SELECT digest,edition_name,kind FROM papers WHERE digest!=''")}
    project=db.execute('SELECT name FROM projects WHERE id=?',(model['project'],)).fetchone()
    book=Workbook()
    book.remove(book.active)
    head=[('row','比较维度',25)]+[(str(i),c['name'],42) for i,c in enumerate(model['columns'])]
    rows=[]
    sources=[]
    def note(c,dimension,paper,label,digest='',page=0):
        p=docs.get(paper)
        title=p['title'] if p and not p['trashed'] else '已移至回收站'
        journal=p['journal'] if p and not p['trashed'] else ''
        location=''.join([files.get(digest,'原 PDF 已更换'),' · 第 ',str(page),' 页']) if page else ''
        sources.append([c['name'],dimension,f'L{paper:03d}',label,location,title,journal])
    for c in model['columns']:
        for paper in c['papers']:
            note(c,'方法来源',paper,'关联文献')
    for row in model['rows']:
        if row.get('hidden'):
            continue
        key=row['id']
        items=[]
        for c in model['columns']:
            content=c['cells'].get(key,'')
            refs=[]
            for ref in c['refs'].get(key,[]):
                paper,page=ref['paper'],ref.get('page',0)
                refs.append(f'L{paper:03d}'+(f' p.{page}' if page else ''))
                note(c,row['label'],paper,ref['label'],ref.get('digest',''),page)
            if refs:
                content+='\n〔'+' · '.join(dict.fromkeys(refs))+'〕'
            # Excel limits cell text to 32,767 UTF-16 units.
            items.append([content[i:i+15000] for i in range(0,len(content),15000)] or [''])
        for i in range(max(map(len,items))):
            label=row['label'] if not i else f"{row['label']}（续 {i}）"
            rows.append([label]+[v[i] if len(v)>i else '' for v in items])
    _sheet(book,'方法比较',head,rows)
    _sheet(book,'来源索引',[(str(i),label,width) for i,(label,width) in enumerate([
        ('方法',30),('维度',22),('编号',11),('来源',23),('原文位置',22),('文章标题',54),('期刊与年份',28)])],sources)
    _sheet(book,'矩阵信息',[('key','名称',22),('item','内容',55)],
           [['矩阵',model['name']],['项目',project[0] if project else '不限项目'],['导出范围','当前可见维度']])
    stream=BytesIO()
    book.save(stream)
    stream.seek(0)
    return stream


def register(app):
    @app.get('/api/matrices')
    def matrices():
        with s.connect() as db:
            return jsonify([dict(row) for row in db.execute(
                'SELECT id,name,project,rev,changed,archived FROM method_matrices ORDER BY changed DESC')])

    @app.route('/api/matrices/<key>',methods=['GET','POST'])
    def matrix_action(key):
        if not re.fullmatch(r'[0-9a-f-]{36}',key):
            raise ValueError('无效的矩阵编号')
        with s.connect() as db:
            if request.method=='POST':
                data=request.get_json()
                db.execute('BEGIN IMMEDIATE')
                s.check_epoch(db,data)
            row=db.execute('SELECT * FROM method_matrices WHERE id=?',(key,)).fetchone()
            if request.method=='GET':
                if not row:
                    raise ValueError('找不到这张矩阵')
                return jsonify(rev=row['rev'],model=json.loads(row['payload']))
            op=data.get('op')
            rev=row['rev'] if row else 0
            if rev!=data.get('rev') or row and row['archived'] and op!='recover':
                raise ValueError('另一窗口已更新矩阵，请另存副本或重新打开')
            if op=='save':
                model=checked(db,data['model'])
                stamp=s.now_stamp()
                db.execute("""INSERT INTO method_matrices(id,name,project,payload,rev,changed)
                    VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,
                    project=excluded.project,payload=excluded.payload,rev=excluded.rev,changed=excluded.changed""",
                    (key,model['name'],model['project'],json.dumps(model,ensure_ascii=False),rev+1,stamp))
                return jsonify(rev=rev+1,changed=stamp)
            if row and op=='export':
                model=json.loads(row['payload'])
                if not model['columns']:
                    raise ValueError('请先添加要比较的方法')
                return send_file(workbook(db,model),as_attachment=True,download_name='方法比较矩阵.xlsx',
                                 mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            if row and op in ('archive','recover') and data.get('confirm')==key:
                db.execute('UPDATE method_matrices SET archived=?,rev=rev+1,changed=? WHERE id=?',
                           (int(op=='archive'),s.now_stamp(),key))
                return jsonify(ok=True)
            raise ValueError('请检查矩阵操作或刷新页面')
