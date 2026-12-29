"""Local method cards and user-entered comparisons. Never execute linked code."""
import json
import os
import re
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit
from flask import jsonify, request, send_file
from openpyxl import Workbook
from reader.services.exports import _sheet

CRITERIA = {
    'purpose': '研究目的', 'model': '统计模型', 'symbols': '符号与维度', 'assumptions': '模型假设与边界',
    'estimation': '参数估计', 'derivation': '关键推导', 'testing': '检验与结果解释',
    'input': '输入数据', 'output': '输出结果', 'multi': '多族裔支持',
    'ld': 'LD 差异', 'heterogeneity': '效应异质性', 'overlap': '样本重叠',
    'individual': '是否需要个体数据', 'simulation': 'Simulation 设计',
    'comparison': '对比方法与评价指标', 'error': 'Type I error', 'power': 'Power',
    'strengths': '方法优势', 'limitations': '主要局限', 'references': '文献与章节', 'status': '核对进度',
    'software': '软件地址', 'path': '本地代码路径'
}
SIMULATION = {
    'sim_genotype': 'Genotype 来源', 'sim_ancestry': 'Ancestry', 'sim_n': 'Sample size',
    'sim_ld': 'LD structure', 'sim_h2': 'Heritability', 'sim_causal': 'Causal variants',
    'sim_overlap': 'Sample overlap', 'sim_pleiotropy': 'Horizontal pleiotropy',
    'error': 'Type I error', 'power': 'Statistical power'
}
EXTRA = {
    'problem': '现有方法的问题', 'model': CRITERIA['model'], 'assumptions': CRITERIA['assumptions'],
    'simulation': CRITERIA['simulation'], 'comparison': CRITERIA['comparison'],
    'strengths': CRITERIA['strengths'], 'limitations': CRITERIA['limitations'],
    'software': CRITERIA['software'], 'background': '研究领域背景', 'progress': '主要研究进展',
    'questions': '尚未解决的问题', 'reading': '值得追读的论文'
}


def template_text(r,rich=False):
    data = r.get('template') or {}
    fields = data.get('fields') or {}
    if rich and r.get('rich_notes'):
        from reader.knowledge import writing
        fields = {k:writing.markdown(value,r['rich_notes'].get('t:'+k)) for k,value in fields.items()}
    label = {'method':'方法学论文', 'review':'综述论文'}.get(data.get('kind'), '')
    return '\n'.join(filter(None, [label] + [f'{name}　{fields[k]}' for k,name in EXTRA.items() if fields.get(k)]))


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS method_cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, series TEXT DEFAULT '',
        payload TEXT NOT NULL, papers TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
        changed TEXT NOT NULL, archived INTEGER DEFAULT 0)""")
    db.execute("""CREATE TABLE IF NOT EXISTS method_axes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0)""")


def axes(db):
    return [dict(id=i,key=f'axis_{i}',label=label,hidden=bool(hidden))
            for i,label,hidden in db.execute("SELECT id,label,hidden FROM method_axes ORDER BY id")]


def edit_axis(db, data):
    # Use stable keys so renaming or hiding a dimension never rewrites method cards.
    num=data.get('id')
    label=' '.join(data.get('label','').split())
    if not label or len(label)>80 or re.search(r'[\x00-\x1f\ufffe\uffff]',label):
        raise ValueError('请填写不超过 80 字的维度名')
    custom=axes(db)
    current=next((a for a in custom if a['id']==num),None)
    if num and (not current or current['label']!=data.get('original') or current['hidden']!=data.get('was_hidden')):
        raise ValueError('维度已在其他窗口更改，请重新打开方法库')
    taken=[*SIMULATION.values(),'Simulation 设计','分类','关联文献',
           *(a['label'] for a in custom if a['id']!=num)]
    if label.casefold() in {s.casefold() for s in taken}:
        raise ValueError('维度名已存在，请检查已隐藏的维度')
    if num:
        db.execute('UPDATE method_axes SET label=?,hidden=? WHERE id=?',(label,int(bool(data.get('hidden'))),num))
    else:
        num=db.execute('INSERT INTO method_axes(label) VALUES(?)',(label,)).lastrowid
    return jsonify(axes=axes(db),key=f'axis_{num}')


def card(r):
    return dict(id=r['id'], name=r['name'], series=r['series'], fields=json.loads(r['payload']),
                papers=json.loads(r['papers']), version=r['version'], changed=r['changed'], archived=r['archived'])


def selected(db, ids):
    if not isinstance(ids, list) or not ids or len(ids)>200:
        raise ValueError('每次请选择 1 至 200 张方法卡')
    rows=[]
    for i in ids:
        r=db.execute('SELECT * FROM method_cards WHERE id=? AND archived=0',(i,)).fetchone()
        if not r:
            raise ValueError('方法卡已移除，请刷新')
        rows.append(card(r))
    return rows


def write(db, item, changed, custom_keys=None):
    if custom_keys is None:
        custom_keys={a['key'] for a in axes(db)}
    fields = item.get('fields') or {}
    if not isinstance(fields,dict) or any(not isinstance(val,str) for val in fields.values()):
        raise ValueError('请用文字填写比较维度')
    # Older clients and hidden fields may be absent from a submitted form.
    num=item.get('id')
    if num:
        previous=db.execute('SELECT payload FROM method_cards WHERE id=?',(num,)).fetchone()
        if previous:
            fields={**json.loads(previous[0]),**fields}
    allowed=CRITERIA.keys() | SIMULATION.keys() | custom_keys
    if num and previous and 'inspiration' in json.loads(previous[0]):
        allowed.add('inspiration')
        fields['inspiration']=json.loads(previous[0])['inspiration']
    fields = {k:v.strip() for k,v in fields.items() if k in allowed and v.strip()}
    url = fields.get('software')
    if url and (urlsplit(url).scheme not in ('http','https') or not urlsplit(url).hostname):
        raise ValueError('软件地址请使用完整的 http 或 https 链接')
    name, series = item.get('name','').strip(), item.get('series','').strip()
    if not name or len(name)>160:
        raise ValueError('请填写不超过 160 个字符的方法名')
    if len(series)>100:
        raise ValueError('请将方法分类缩短到 100 字以内')
    papers = list(dict.fromkeys(int(n) for n in item.get('papers',[])))
    for paper_id in papers:
        if not db.execute('SELECT 1 FROM papers WHERE id=? AND parent_id IS NULL',(paper_id,)).fetchone():
            raise ValueError('关联的文献不存在，请刷新')
    if db.execute("SELECT 1 FROM method_cards WHERE name=? COLLATE NOCASE AND archived=0 AND id!=?",
                  (name,num or 0)).fetchone():
        raise ValueError('同名方法已存在，可直接编辑该卡片')
    values=(name,series,json.dumps(fields,ensure_ascii=False),json.dumps(papers),changed)
    if not num:
        return db.execute("""INSERT INTO method_cards(name,series,payload,papers,changed)
                             VALUES(?,?,?,?,?)""", values).lastrowid
    if not db.execute("""UPDATE method_cards SET name=?,series=?,payload=?,papers=?,changed=?,
                    version=version+1 WHERE id=? AND version=? AND archived=0""",
                    (*values,num,item.get('version'))).rowcount:
        raise ValueError('方法卡已被其他窗口修改，请先复制本次修改再刷新')
    return num


def workbook(db, cards, simulation=False):
    titles={r['id']:r['title'] for r in db.execute("SELECT id,title FROM papers WHERE trashed=''")}
    wb=Workbook()
    wb.remove(wb.active)
    columns=[('axis','比较维度',28)]+[(str(c['id']),c['name'],44) for c in cards]
    # Keep long notes in full. Excel limits the number of UTF-16 code units per cell.
    rows=[]
    dimensions=CRITERIA
    if simulation:
        dimensions={**SIMULATION,**{a['key']:a['label'] for a in axes(db) if not a['hidden']},
                    'simulation':CRITERIA['simulation']}
    for k,label in {'series':'分类',**dimensions,'papers':'关联文献'}.items():
        parts=[]
        for c in cards:
            if k=='papers':
                value='\n'.join(f"L{n:03d}　{titles.get(n,'（已移入回收站）')}" for n in c['papers'])
            elif k=='series':
                value=c[k]
            else:
                value=c['fields'].get(k,'')
            value=re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]', ' ',value)
            parts.append([value[i:i+15000] for i in range(0,len(value),15000)] or [''])
        for i in range(max(map(len,parts))):
            rows.append([label if i==0 else f'{label}（续 {i}）'] + [v[i] if len(v)>i else '' for v in parts])
    _sheet(wb,'Simulation 设计' if simulation else '方法比较',columns,rows)
    stream=BytesIO()
    wb.save(stream)
    stream.seek(0)
    return stream


def register(app):
    from reader import storage as s

    @app.get('/api/methods')
    def method_list():
        with s.connect() as db:
            rows=db.execute('SELECT * FROM method_cards ORDER BY changed DESC,id DESC')
            return jsonify(items=[card(row) for row in rows], criteria=CRITERIA, order=list(CRITERIA),
                           simulation=SIMULATION, simulation_order=list(SIMULATION), axes=axes(db))

    @app.post('/api/methods/<op>')
    def method_change(op):
        data=request.get_json()
        with s.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,data)
            if op=='dimension':
                return edit_axis(db,data)
            if op=='export':
                simulation=data.get('simulation') is True
                output=workbook(db,selected(db,data['ids']),simulation)
                return send_file(output,mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                                 as_attachment=True,download_name='Simulation 设计.xlsx' if simulation else '方法比较.xlsx')
            if op=='reveal':
                linked=selected(db,[data['id']])[0]['fields'].get('path','')
                path=Path(linked.strip('" '))
                if not path.is_absolute() or str(path).startswith('\\\\') or not path.exists():
                    raise ValueError('请检查本地文件路径或文件夹是否存在')
                folder=path if path.is_dir() else path.parent
                s.open_folder(folder.resolve())
                return jsonify(ok=True)
            if op in ('remove','recover'):
                num=data['id']
                removing=op=='remove'
                if removing and data.get('confirm')!=num:
                    raise ValueError('请确认删除该方法卡')
                if not removing and db.execute("""SELECT 1 FROM method_cards WHERE archived=0 AND name=
                    (SELECT name FROM method_cards WHERE id=?) COLLATE NOCASE""",(num,)).fetchone():
                    raise ValueError('请先重命名现有的同名方法卡，再找回本卡')
                if not db.execute("""UPDATE method_cards SET archived=?,version=version+1,changed=?
                      WHERE id=? AND version=? AND archived=?""",
                      (int(removing),s.now_stamp(),num,data['version'],int(not removing))).rowcount:
                    raise ValueError('方法卡已变更，请刷新')
                return jsonify(ok=True)
            if op=='save':
                custom_keys={a['key'] for a in axes(db)}
                ids=[write(db,item,s.now_stamp(),custom_keys) for item in data['items']]
                return jsonify(items=selected(db,ids))
            raise ValueError('没有这项方法操作')
