"""Published simulation designs and method-to-PDF locations. No simulations are run."""
import json
from io import BytesIO
from flask import request, jsonify, send_file
from openpyxl import Workbook
from reader.knowledge import methods
from reader import storage as s
from reader.services.exports import _sheet

COLUMNS=dict(name='场景',genotype='基因型来源',phenotype='表型生成模型',n='样本量',ancestry='研究群体',
    h2='遗传力',causal='因果变异与效应分布',ld='LD 及参考面板',overlap='样本重叠',null='零假设场景',
    alternative='备择场景',comparison='对比方法',metrics='评价指标',reps='重复次数',source='论文出处与图表编号')


def init(db):
    db.execute('''CREATE TABLE IF NOT EXISTS method_anchors(
      card INTEGER,part TEXT,paper INTEGER,digest TEXT,page INTEGER,dy REAL,manual INTEGER,rev INTEGER,
      PRIMARY KEY(card,part))''')
    db.execute('''CREATE TABLE IF NOT EXISTS sim_designs(
      id INTEGER PRIMARY KEY AUTOINCREMENT,card INTEGER,paper INTEGER,digest TEXT,page INTEGER,
      payload TEXT,rev INTEGER DEFAULT 1,changed TEXT,archived INTEGER DEFAULT 0)''')
    db.execute('''CREATE TABLE IF NOT EXISTS method_history(
      card INTEGER,version INTEGER,payload TEXT,changed TEXT,PRIMARY KEY(card,version))''')


def designs(db):
    return [dict(id=r['id'],card=r['card'],paper=r['paper'],digest=r['digest'],page=r['page'],
                 fields=json.loads(r['payload']),rev=r['rev'],archived=r['archived'])
        for r in db.execute('SELECT * FROM sim_designs ORDER BY changed DESC,id DESC')]


def source(db,m,x):
    n=x.get('paper')
    if n not in m['papers']:raise ValueError('请先为方法卡关联这篇文献。')
    p=s.paper(db,n)
    page=x.get('page')
    sha=x.get('digest','')
    if not page and not sha:return n,'',None
    f=next((f for f in [p,*p['files']] if f['digest'] and f['digest']==sha),None)
    if not f or type(page)!=int or page<1:raise ValueError('请核对 PDF 和页码。')
    from reader.pdf import engine as pdfengine
    with pdfengine.open(s.PDF/f['pdf']) as doc:
        if page>len(doc):raise ValueError('页码超出 PDF 范围。')
    return n,sha,page


def clean(fields):
    values={}
    if not isinstance(fields,dict):raise ValueError('场景格式有误。')
    for key,v in fields.items():
        if key not in COLUMNS or not isinstance(v,str) or len(v)>12000:raise ValueError('请检查场景字段或长度。')
        if v.strip():values[key]=v.strip()
    if not values.get('name'):raise ValueError('请填写场景名称。')
    return json.dumps(values,ensure_ascii=False)


def save(db,x):
    m=methods.selected(db,[x['card']])[0]
    if x.get('op')=='pin':
        part=x.get('part')
        if part not in methods.CRITERIA:raise ValueError('请核对方法栏目。')
        key=(m['id'],part)
        old=db.execute('SELECT rev FROM method_anchors WHERE card=? AND part=?',key).fetchone()
        rev=old[0] if old else 0
        if rev!=x.get('rev',0):raise s.Conflict('原文定位已变动，请刷新。')
        ref=source(db,m,x)
        if not ref[2]:raise ValueError('请打开 PDF。')
        dy=max(0,min(float(x.get('dy') or 0),1))
        db.execute('INSERT OR REPLACE INTO method_anchors VALUES(?,?,?,?,?,?,?,?)',
                   (*key,*ref,dy,1,rev+1))
        return dict(db.execute('SELECT * FROM method_anchors WHERE card=? AND part=?',key).fetchone())
    num=x.get('id')
    if x.get('op') in ('archive','restore'):
        remove=x['op']=='archive'
        if remove and x.get('confirm')!=num:raise ValueError('请确认移除该场景。')
        res=db.execute('UPDATE sim_designs SET archived=?,rev=rev+1 WHERE id=? AND card=? AND rev=? AND archived=?',
                       (int(remove),num,m['id'],x['rev'],int(not remove)))
    else:
        p=source(db,m,x)
        data=clean(x.get('fields'))
        values=(*p,data,s.now_stamp())
        if not num:
            num=db.execute('INSERT INTO sim_designs(paper,digest,page,payload,changed,card) VALUES(?,?,?,?,?,?)',
                          (*values,m['id'])).lastrowid
            return dict(id=num)
        res=db.execute('''UPDATE sim_designs SET paper=?,digest=?,page=?,payload=?,changed=?,rev=rev+1
                       WHERE id=? AND card=? AND rev=? AND archived=0''',(*values,num,m['id'],x['rev']))
    if not res.rowcount:raise s.Conflict('场景在其他窗口已变动，请刷新。')
    return dict(id=num)


def export(db,ids):
    available={r['id']:r for r in designs(db) if not r['archived']}
    if not isinstance(ids,list) or not 1<=len(ids)<=100 or any(i not in available for i in ids):
        raise ValueError('请重新选择 1 至 100 个有效场景。')
    selected=[available[i] for i in ids]
    cards=methods.selected(db,[x['card'] for x in selected])
    wb=Workbook()
    wb.remove(wb.active)
    headers=[('axis','比较维度',25)]+[(str(n),card['name'],45) for n,card in enumerate(cards)]
    rows=[[title]+[x['fields'].get(k,'') for x in selected] for k,title in COLUMNS.items()]
    rows.append(['来源文献']+[f"L{x['paper']:03d}"+(f" · PDF 第 {x['page']} 页" if x['page'] else '') for x in selected])
    _sheet(wb,'模拟设计',headers,rows)
    stream=BytesIO()
    wb.save(stream)
    stream.seek(0)
    return send_file(stream,mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                     as_attachment=True,download_name='模拟设计.xlsx')


def register(app):
    @app.route('/api/simlab',methods=['GET','POST'])
    def simlab():
        with s.connect() as db:
            if request.method=='GET':
                return jsonify(columns=COLUMNS,keys=list(COLUMNS),items=designs(db),
                    anchors=[dict(x) for x in db.execute('SELECT * FROM method_anchors')])
            x=request.get_json()
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,x)
            if x.get('op')=='export':return export(db,x.get('ids'))
            return jsonify(save(db,x))
