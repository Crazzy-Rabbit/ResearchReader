"""User-defined organization. No filesystem changes or changes to reading status."""
import json
import re
from flask import jsonify, request
from reader import storage as s
from reader.library.shelves import tags


def init(db):
    db.execute('CREATE TABLE IF NOT EXISTS pinned_scopes(scope TEXT PRIMARY KEY)')
    db.execute('''CREATE TABLE IF NOT EXISTS shelf_presets(
        id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,view TEXT,scope TEXT,filters TEXT)''')
    db.execute('CREATE TABLE IF NOT EXISTS tag_synonyms(label TEXT PRIMARY KEY,canonical TEXT)')
    db.execute('CREATE TABLE IF NOT EXISTS synced_pdfs(digest TEXT PRIMARY KEY,stamp TEXT)')


def synced(db,digests,stamp):
    db.executemany('INSERT OR REPLACE INTO synced_pdfs VALUES(?,?)',((d,stamp) for d in digests))


def preferences(db):
    stamp=db.execute('SELECT max(stamp) FROM synced_pdfs').fetchone()[0]
    ids=[r[0] for r in db.execute("""SELECT DISTINCT coalesce(p.parent_id,p.id)
        FROM synced_pdfs f JOIN papers p ON p.digest=f.digest WHERE f.stamp=?""",(stamp,))]
    presets=[dict(dict(row),filters=json.loads(row['filters'])) for row in db.execute(
        'SELECT * FROM shelf_presets ORDER BY id DESC')]
    return dict(epoch=s.epoch(db),latest=stamp,ids=ids,presets=presets,
                pins=[r[0] for r in db.execute('SELECT scope FROM pinned_scopes ORDER BY rowid DESC')],
                synonyms=dict(db.execute('SELECT label,canonical FROM tag_synonyms ORDER BY canonical,label')))


def label(value,length=120):
    if not isinstance(value,str) or not value.strip() or len(value)>length or re.search(r'[\n\r\x00]',value):
        raise ValueError('请检查名称或长度。')
    return value.strip()


def checked(db,items):
    if not isinstance(items,list):
        raise ValueError('请选择文献。')
    result={}
    for item in items:
        num=item.get('id')
        if type(num)!=int or num in result:
            raise ValueError('文献编号重复或有误。')
        r=db.execute("""SELECT id,version,nickname,category,tags FROM papers
                        WHERE id=? AND parent_id IS NULL AND trashed=''""",(num,)).fetchone()
        if not r or r['version']!=item.get('version'):
            raise s.Conflict(f'L{num:03d} 已变化，请刷新后重新核对。')
        draft=db.execute('SELECT payload FROM drafts WHERE slot=?',(str(num),)).fetchone()
        if draft and json.loads(draft[0]):
            raise s.Conflict(f'L{num:03d} 有草稿，请保存或从选择中移除。')
        result[num]=dict(r)
    return result


def rename(db,b):
    if b.get('confirm') is not True or not b.get('items'):
        raise ValueError('需先预览并确认别名修改。')
    originals=checked(db,b['items'])
    changes=[]
    for item in b['items']:
        raw=item.get('nickname')
        value='' if raw=='' else label(raw,300)
        if value!=originals[item['id']]['nickname']:
            changes.append((value,item['id']))
    db.executemany('UPDATE papers SET nickname=?,version=version+1 WHERE id=?',changes)
    return {num for _,num in changes}


def synonyms(db,b):
    if b.get('confirm') is not True:
        raise ValueError('请先核对要关联的标签。')
    target=label(b.get('target'))
    old=tags(label(b.get('labels'),2000))
    if not old or target in old or any(re.search('[,，、;；]',x) or x=='学位论文' or
            x.lower().startswith('pub ') or len(x)>120 for x in old+[target]):
        raise ValueError('请填写不同的普通标签，保留 pub 和学位论文归属。')
    existing=dict(db.execute('SELECT label,canonical FROM tag_synonyms'))
    if target in existing or any(x in existing.values() or existing.get(x,target)!=target for x in old):
        raise ValueError('已存在其他同义词关系，请先解除冲突的关系。')
    affected=set()
    if b['op']=='merge':
        originals=checked(db,b.get('items'))
        affected={num for num,text in db.execute("SELECT id,tags FROM papers WHERE parent_id IS NULL AND trashed=''")
                  if set(old).intersection(tags(text))}
        if affected!=set(originals):
            raise s.Conflict('匹配的文献已变化，请刷新后核对预览。')
        if not affected:
            raise ValueError('没有可合并的标签，可仅保存同义词。')
        for num,r in originals.items():
            new=', '.join(dict.fromkeys(target if x in old else x for x in tags(r['tags'])))
            if s.catalog.section(r)!=s.catalog.section(dict(r,tags=new)):
                raise ValueError(f'L{num:03d} 的分类依赖该标签，请改为仅关联同义词。')
            db.execute('UPDATE papers SET tags=?,version=version+1 WHERE id=?',(new,num))
    db.executemany('INSERT OR IGNORE INTO tag_synonyms VALUES(?,?)',((x,target) for x in old))
    return affected


def edit(db,b):
    db.execute('BEGIN IMMEDIATE')
    s.check_epoch(db,b)
    op=b.get('op')
    changed=set()
    if op=='alias':
        changed=rename(db,b)
    elif op in ('synonym','merge'):
        changed=synonyms(db,b)
    elif op=='unlink':
        db.execute('DELETE FROM tag_synonyms WHERE label=? AND canonical=?',(b['label'],b['target']))
    elif op in ('pin','unpin'):
        key=label(b['scope'],500)
        if op=='pin':
            db.execute('INSERT OR IGNORE INTO pinned_scopes VALUES(?)',(key,))
        else:
            db.execute('DELETE FROM pinned_scopes WHERE scope=?',(key,))
    elif op=='preset':
        name=label(b.get('name'),64)
        filters=b.get('filters',{})
        if b.get('view') not in ('library','search') or not isinstance(filters,dict):
            raise ValueError('筛选条件无效。')
        fields=('any','title','journal','text','year','from','to','meeting','category','tag','status','syncBatch')
        data={k:v for k,v in filters.items() if k in fields and v}
        if any(not isinstance(v,str) or len(v)>3000 for v in data.values()):
            raise ValueError('筛选条件过长。')
        scope=label(b['scope'],500) if b.get('scope') else ''
        if not db.execute('INSERT OR IGNORE INTO shelf_presets(name,view,scope,filters) VALUES(?,?,?,?)',
                (name,b['view'],scope,json.dumps(data,ensure_ascii=False))).rowcount:
            raise ValueError('常用筛选已存在，请使用其他名称。')
    elif op=='remove':
        db.execute('DELETE FROM shelf_presets WHERE id=?',(b['id'],))
    else:
        raise ValueError('操作无效。')
    return dict(preferences(db),records=[r for r in s.records(db) if r['id'] in changed] if changed else [])


def register(app):
    @app.route('/api/organizer',methods=['GET','POST'])
    def organize():
        with s.connect() as db:
            return jsonify(preferences(db) if request.method=='GET' else edit(db,request.get_json()))
