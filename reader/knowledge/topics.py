"""Local topic tree. References point to the current excerpt instead of duplicating notes."""
import hashlib
import json
import re
import unicodedata

from flask import jsonify, request
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS knowledge_topics(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        parent INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL,
        body TEXT DEFAULT '', understanding TEXT DEFAULT '', debate TEXT DEFAULT '',
        links TEXT NOT NULL DEFAULT '[]', touched TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 1, archived INTEGER NOT NULL DEFAULT 0)""")


def key(title):
    return ' '.join(unicodedata.normalize('NFKC',title).casefold().split())


def name(value):
    if not isinstance(value,str) or not key(value) or len(value)>160:
        raise ValueError('专题名称应为 1 到 160 个字。')
    return value.strip()


def sibling(db,parent,title,skip=0):
    for x in db.execute("SELECT * FROM knowledge_topics WHERE parent=? AND archived=0 AND id<>?",(parent,skip)):
        if key(x['title'])==key(title):
            return x


def attach_summary(db,rid,path):
    """Called inside the skill's transaction. Repeated deliveries keep edits and links intact."""
    if not isinstance(path,list) or not 1<=len(path)<=80:
        raise ValueError('topic 应为专题名称列表。')
    titles=[name(t) for t in path]
    if not db.execute("SELECT 1 FROM reader_summaries WHERE kind='knowledge' AND id=?",(rid,)).fetchone():
        raise ValueError('没有找到这则知识摘录。')
    parent=0
    link='k'+str(rid)
    for i,title in enumerate(titles):
        last=i==len(titles)-1
        row=sibling(db,parent,title)
        if row:
            parent=row['id']
            links=json.loads(row['links'])
            if last and link not in links:
                db.execute('UPDATE knowledge_topics SET links=?,rev=rev+1,touched=? WHERE id=?',
                           (json.dumps(links+[link]),s.now_stamp(),parent))
        else:
            parent=db.execute('INSERT INTO knowledge_topics(parent,title,links,touched) VALUES(?,?,?,?)',
                              (parent,title,json.dumps([link] if last else []),s.now_stamp())).lastrowid
    return parent


def materials(db):
    """The same evidence as the knowledge-excerpt view. Never expose a deleted paper's text."""
    pool={}
    def add(ref,kind,refs,text='',label='',**extra):
        pool[ref]=dict(kind=kind,refs=refs,text=text,label=label,**extra)

    files={r['id']:r for r in db.execute("""SELECT f.id,f.digest,f.kind,f.edition_name,
           coalesce(f.parent_id,f.id) AS paper FROM papers f JOIN papers p
           ON p.id=coalesce(f.parent_id,f.id) WHERE f.trashed='' AND p.trashed=''""")}
    for row in db.execute("SELECT * FROM reader_summaries WHERE kind='knowledge' ORDER BY id DESC"):
        refs=[r for r in json.loads(row['sources']) if r['paper'] in files]
        if refs:add('k'+str(row['id']),'知识总结',refs,row['body'],row['title'])
    for m in db.execute("""SELECT m.id,m.quote,m.note,m.digest,m.page,f.id AS file FROM pdf_marks m
                         JOIN papers f ON f.digest=m.digest ORDER BY m.id DESC"""):
        if m['file'] not in files:continue
        ref=dict(paper=files[m['file']]['paper'],digest=m['digest'],page=m['page'])
        add('m'+str(m['id']),'批注',[ref],m['quote'],'第 '+str(m['page'])+' 页',note=m['note'])
    pattern=re.compile(r'([^\n]*?)〔L(\d+) · (正文|补充材料|其他版本) · 第 (\d+) 页〕')
    labels=dict(question='科学问题',methods='数据与研究方法',findings='核心发现',insight='个人笔记')
    for r in db.execute("""SELECT id,question,methods,findings,insight,template FROM papers
                          WHERE parent_id IS NULL AND trashed='' ORDER BY id DESC"""):
        num=r['id']
        refs=[dict(paper=num)]
        add('p'+str(num),'文献',refs)
        for field,label in labels.items():
            text=r[field] or ''
            if not text.strip():continue
            add(f'n{num}.{field}','阅读笔记',refs,text,label)
            for quote,fid,kind,page in pattern.findall(text):
                f=files.get(int(fid))
                if not f or f['paper']!=num:continue
                token=hashlib.sha256(quote.encode()).hexdigest()[:24]
                add(f'q{num}.{field}.{fid}.{page}.{token}','文字摘录',
                    [dict(paper=num,page=int(page),digest=f['digest'])],quote,kind+' 第 '+page+' 页')
        for field,text in json.loads(r['template'] or '{}').get('fields',{}).items():
            if isinstance(text,str) and text.strip():
                add(f't{num}.{field}','阅读笔记',refs,text,field)
    for a,b,text in db.execute("SELECT a,b,note FROM pair_notes WHERE note<>''"):
        if a in files and b in files:
            add(f'c{a}.{b}','对比笔记',[dict(paper=n) for n in dict.fromkeys([a,b])],text)
    return pool


def save(db,b,pool):
    action=b.get('action','save')
    uid=b.get('id',0)
    if type(uid)!=int or uid<0 or action not in ('archive','restore','save'):
        raise ValueError('专题操作无效。')
    old=db.execute('SELECT * FROM knowledge_topics WHERE id=?',(uid,)).fetchone()
    if uid and (not old or old['rev']!=b.get('rev')):
        raise s.Conflict('专题已变更，请先保留当前编辑内容，重新打开后再修改。')
    if action=='archive':
        if not old or old['archived']:raise ValueError('专题不存在。')
        if db.execute('SELECT 1 FROM knowledge_topics WHERE parent=? AND archived=0',(uid,)).fetchone():
            raise ValueError('请先移走或归档子专题。')
        db.execute('UPDATE knowledge_topics SET archived=1,rev=rev+1,touched=? WHERE id=?',(s.now_stamp(),uid))
        return old['parent']
    if action=='restore':
        if not old or not old['archived']:raise ValueError('该专题没有归档。')
        parent=old['parent']
        if not db.execute('SELECT 1 FROM knowledge_topics WHERE id=? AND archived=0',(parent,)).fetchone():
            parent=0
        title=old['title']
        i=0
        while sibling(db,parent,title):
            i+=1
            title=old['title'][:144]+f'（恢复 {i}）'
        db.execute('UPDATE knowledge_topics SET archived=0,parent=?,title=?,rev=rev+1,touched=? WHERE id=?',
                   (parent,title,s.now_stamp(),uid))
        return uid
    if old and old['archived']:raise s.Conflict('该专题已归档，请先恢复。')
    title=name(b.get('title'))
    parent=b.get('parent',0)
    if type(parent)!=int:raise ValueError('上级专题无效。')
    seen={uid}
    cur=parent
    while cur:
        if cur in seen:raise ValueError('不能将专题移动到自己或自己的子专题下。')
        seen.add(cur)
        row=db.execute('SELECT parent FROM knowledge_topics WHERE id=? AND archived=0',(cur,)).fetchone()
        if not row:raise s.Conflict('上级专题已变更，请重新选择。')
        cur=row[0]
    if sibling(db,parent,title,uid):raise s.Conflict('同一层级已存在同名专题，请调整名称或上级。')
    fields=[b.get(k,'') for k in ('body','understanding','debate')]
    if any(not isinstance(x,str) or len(x)>140000 for x in fields):
        raise ValueError('每项内容应在 14 万字以内。')
    links=b.get('links',[])
    previous=json.loads(old['links']) if old else []
    if not isinstance(links,list) or any(not isinstance(x,str) or (x not in pool and x not in previous) for x in links):
        raise s.Conflict('来源内容已变化，请重新选择。')
    values=(parent,title,*fields,json.dumps(list(dict.fromkeys(links))),s.now_stamp())
    if old:
        db.execute("""UPDATE knowledge_topics SET parent=?,title=?,body=?,understanding=?,debate=?,
                   links=?,touched=?,rev=rev+1 WHERE id=?""",(*values,uid))
        return uid
    return db.execute("""INSERT INTO knowledge_topics(parent,title,body,understanding,debate,links,touched)
                       VALUES(?,?,?,?,?,?,?)""",values).lastrowid


def register(app):
    @app.route('/api/topics',methods=['GET','POST'])
    def knowledge_topics():
        with s.connect() as db:
            db.execute('BEGIN IMMEDIATE' if request.method=='POST' else 'BEGIN')
            focus=None
            if request.method=='POST':
                b=request.get_json()
                if not isinstance(b,dict):raise ValueError('专题格式有误。')
                s.check_epoch(db,b)
            pool=materials(db)
            if request.method=='POST':focus=save(db,b,pool)
            items=[dict(dict(x),links=json.loads(x['links'])) for x in
                   db.execute('SELECT * FROM knowledge_topics ORDER BY id')]
            return jsonify(epoch=s.epoch(db),items=items,focus=focus,materials=pool)
