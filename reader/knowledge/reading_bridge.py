"""Local command interface for ResearchReader skills. JSON in, a receipt out."""
import hashlib
import json
import re
import sys

from reader.knowledge import methods
from reader import storage as s


def paper_number(value):
    match=re.fullmatch(r'[Ll]?0*([1-9][0-9]*)',str(value).strip())
    if not match:raise ValueError('需使用文献编号，例如 L199。')
    return int(match[1])


def string(value,maximum):
    if not isinstance(value,str) or len(value.strip())>maximum:
        raise ValueError('请检查输入内容和长度。')
    return value.strip()


def sources(db,items,local=False):
    if not isinstance(items,list) or len(items)>80:raise ValueError('来源格式有误')
    result=[]
    for item in items:
        if not isinstance(item,dict):raise ValueError('每条来源必须含 paper 字段。')
        n=paper_number(item.get('paper'))
        row=s.paper(db,n)
        f=paper_number(item.get('file',n))
        pdf=next((v for v in [row,*row['files']] if v['id']==f),None)
        if not pdf:raise ValueError('正文和附件归属不一致。')
        p=item.get('page')
        if p is not None:
            if type(p)!=int or p<1 or not pdf['digest']:raise ValueError('请核对来源页码。')
            if not local:
                from reader.pdf import engine as pdfengine
                with pdfengine.open(s.PDF/pdf['pdf']) as doc:
                    if p>len(doc):raise ValueError('页面超出 PDF 范围。')
        ref={'paper':n,'file':f,'page':p,'digest':pdf['digest']}
        if ref not in result:result.append(ref)
    return result


def add(db,data,origin='Codex',local=False):
    if not isinstance(data,dict):raise ValueError('请输入 JSON 对象。')
    kind=data.get('kind')
    if kind not in ('method','knowledge'):raise ValueError('kind 仅支持 method 或 knowledge。')
    title=string(data.get('title'),160)
    if not title:raise ValueError('标题不能为空。')
    body=string(data.get('body',''),140000)
    refs=sources(db,data.get('sources',[]),local)
    if kind=='knowledge' and (not body or not refs):raise ValueError('知识摘录需要正文和来源文献。')
    fields=data.get('fields',{})
    if not isinstance(fields,dict) or not fields.keys() <= methods.CRITERIA.keys()|methods.SIMULATION.keys():
        raise ValueError('未知方法字段。')
    fields={k:string(v,65000) for k,v in fields.items() if v}
    if kind=='method' and not fields.get('model'):raise ValueError('填写模型与原理后再添加方法卡。')
    series=string(data.get('series',''),100)
    fp=hashlib.sha256(json.dumps([kind,title.casefold(),fields,body,refs],sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    old=db.execute('SELECT id,card FROM reader_summaries WHERE fingerprint=?',(fp,)).fetchone()
    def bind_topic(rid):
        if kind=='knowledge' and data.get('topic'):
            from reader.knowledge import topics
            topics.attach_summary(db,rid,data['topic'])
    if old:
        bind_topic(old['id'])
        return dict(action='unchanged',id=old['id'],card=old['card'])
    when=s.now_stamp()
    num=None
    action='created'
    if kind=='method':
        row=db.execute('SELECT * FROM method_cards WHERE name=? COLLATE NOCASE AND archived=0',(title,)).fetchone()
        if not row:
            num=methods.write(db,dict(name=title,series=series,fields=fields,papers=[f['paper'] for f in refs]),when)
        else:
            num=row['id']
            action='appended'
            body='\n\n'.join([methods.CRITERIA.get(k,methods.SIMULATION.get(k,k))+'\n'+v for k,v in fields.items()]+([body] if body else []))
    rid=db.execute('''INSERT INTO reader_summaries(fingerprint,kind,card,title,body,sources,added,origin)
                   VALUES(?,?,?,?,?,?,?,?)''',(fp,kind,num,title,body,json.dumps(refs,ensure_ascii=False),when,origin)).lastrowid
    bind_topic(rid)
    return dict(action=action,id=rid,card=num)


def run(argv):
    if not s.DB.is_file():raise ValueError('未找到正式文献库，请核对程序路径。')
    if argv[:1]==['find'] and len(argv)==2:
        q=argv[1].strip().casefold()
        if not q:raise ValueError('请输入方法名、来源编号或书目片段。')
        with s.connect() as db:
            rows=db.execute("""SELECT p.id,p.title FROM papers p LEFT JOIN bibliography b ON b.paper=p.id
                    WHERE p.parent_id IS NULL AND p.trashed='' AND coalesce(b.private,0)=0 ORDER BY p.id""")
            papers=[dict(paper=n,title=t) for n,t in rows if q==f'l{n:03d}' or q in t.casefold()]
            hits=[dict(card=i,name=k,papers=json.loads(p)) for i,k,p in db.execute(
                'SELECT id,name,papers FROM method_cards WHERE archived=0') if q in k.casefold()]
        return dict(papers=papers[:16],cards=hits[:16])
    if argv!=['save']:raise ValueError('使用 find 关键词 或 save（从标准输入读取 JSON）。')
    raw=json.loads(sys.stdin.buffer.read().decode('utf-8-sig'))
    with s.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        result=add(db,raw)
    with s.connect() as db:
        if not db.execute('SELECT 1 FROM reader_summaries WHERE id=?',(result['id'],)).fetchone():
            raise ValueError('无法确认写入，请检查后再试。')
    return result


if __name__=='__main__':
    try:
        print(json.dumps(run(sys.argv[1:]),ensure_ascii=False))
    except (ValueError,KeyError,TypeError) as error:
        print(str(error),file=sys.stderr)
        sys.exit(1)
