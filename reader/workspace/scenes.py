"""A reading scene records layout and document locations. No text or image copies."""
import json
import math
import re
from flask import jsonify,request
from reader import storage as s


def init(db):
    db.execute('''CREATE TABLE IF NOT EXISTS reading_rooms(
        id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
        layout TEXT NOT NULL, stamp INTEGER NOT NULL, changed TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 1)''')


def number(x,low=0,high=10**7):
    if type(x) not in (int,float) or not math.isfinite(x) or not low<=x<=high:
        raise ValueError('阅读位置已失效。')
    return x


def sha(x):
    if not isinstance(x,str) or not re.fullmatch('[0-9a-f]{64}',x):
        raise ValueError('未能识别原文件。')
    return x


def position(o):
    if not o:return None
    prefs=o.get('prefs',{})
    pos=dict(digest=sha(o['digest']),page=int(number(o['page'],1)),
             zoom=number(o.get('zoom',1),0.01,30),
             prefs={k:v for k,v in prefs.items() if k in
             ('columns','continuous','tone','fitPage','columnMode','columnSide') and
             (type(v) in (int,bool) or isinstance(v,str) and re.fullmatch('[a-zA-Z-]{1,20}',v))})
    for key in ('dy','dx'):
        if o.get(key)!=None:pos[key]=number(o[key],-50,50)
    return pos


def tab(t):
    mode=t.get('mode')
    if mode not in ('single','pair','supp'):raise ValueError('不支持的阅读模式。')
    i=int(number(t['id'],1))
    j=int(number(t['other'],1)) if mode=='pair' else None
    result=dict(mode=mode,id=i,other=j,key=f'{mode}:{i}'+(f':{j}' if j else ''),
                sources=[position(o) for o in t.get('sources',[])[:4 if mode=='single' else 2]])
    if mode=='single' and t.get('regions') in ('rows','columns','three','four'):
        result['regions']=t['regions']
    if mode=='supp' and t.get('linked'):result['linked']=True
    if mode=='supp' and t.get('supplements'):
        # Inactive attachment tabs contain only their digest and reading location.
        files={}
        for raw in t['supplements']:
            p=position(raw)
            if p:files[p['digest']]=p
        result['supplements']=list(files.values())
    group=t.get('group')
    if isinstance(group,dict) and re.fullmatch(r'[a-f0-9]{32}',str(group.get('id',''))) and group.get('color') in ('blue','teal','violet','rose','orange','green','slate'):
        title=group.get('name')
        if isinstance(title,str) and title.strip() and len(title)<=32:
            result['group']=dict(id=group['id'],color=group['color'],name=title.strip(),fold=bool(group.get('fold')))
    for k in ('analyzing','focus','notesOpen','split','pin','expanded'):
        if t.get(k):result[k]=True
    for k in ('portion','splitRatio'):
        if re.fullmatch(r'\d{1,2}(?:\.\d+)?%',str(t.get(k))):result[k]=t[k]
    for k in ('noteTop','sideTop','selectedPane'):
        if t.get(k):result[k]=number(t[k])
    if re.fullmatch(r'\d{1,12}',str(t.get('card'))):result['card']=str(t['card'])
    if t.get('side') in ('notes','analysis','figures','marks'):result['side']=t['side']
    if isinstance(t.get('sections'),list):result['sections']=[bool(x) for x in t['sections'][:32]]
    result['rails']=[v if v in ('outline','pages') else None for v in t.get('rails',[])[:4]]
    f=t.get('figure')
    if f:
        result['figure']=dict(id=int(number(f['id'],1)),digest=sha(f['digest']),
            index=int(number(f['index'])),page=int(number(f['page'],1)),folded=bool(f.get('folded')),
            x=number(f['x'],0,1),y=number(f['y'],0,1))
    return result


def layout(data):
    try:
        tabs=[tab(t) for t in data['tabs']]
        if len(tabs)>250 or len({t['key'] for t in tabs})!=len(tabs):raise ValueError
        current=data.get('current','')
        if current and current not in [t['key'] for t in tabs]:raise ValueError
        result=dict(tabs=tabs,current=current,active=bool(data.get('active')))
        if 'space' in data:
            if not re.fullmatch(r'(?:[a-f0-9]{32})?',data['space']):raise ValueError
            result.update(space=data['space'],spaceName=str(data.get('spaceName',''))[:32],
                          closed=[tab(t) for t in data.get('closed',[])[:25]],
                          members=[k for k in data.get('members',[])[:250] if re.fullmatch(r'(single|pair|supp):\d+(:\d+)?',k)])
        return json.dumps(result,ensure_ascii=False)
    except (KeyError,TypeError,ValueError,OverflowError,AttributeError):
        raise ValueError('阅读现场的文件、页码或布局无效。')


def name(x):
    if not isinstance(x,str) or not 0<len(x.strip())<=80:raise ValueError('请填写 1 至 80 字的现场名称。')
    return x.strip()


def register(app):
    @app.route('/api/scenes',methods=['GET','POST'])
    def reading_scenes():
        with s.connect() as db:
            if request.method=='GET':
                rows=[dict(dict(r),layout=json.loads(r['layout'])) for r in
                      db.execute('SELECT * FROM reading_rooms ORDER BY stamp DESC')]
                return jsonify(items=rows,epoch=s.epoch(db))
            b=request.get_json()
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            op=b.get('op')
            if op=='auto':
                stamp=int(number(b.get('stamp'),1,2**53-1))
                from reader.workspace import studio
                raw=layout(b['layout'])
                if 'space' in b['layout']:studio.store(db,raw,stamp)
                db.execute("""INSERT INTO reading_rooms(id,title,layout,stamp,changed) VALUES(0,'',?,?,?)
                  ON CONFLICT(id) DO UPDATE SET layout=excluded.layout,stamp=excluded.stamp,
                  changed=excluded.changed,rev=reading_rooms.rev+1 WHERE reading_rooms.stamp<excluded.stamp""",
                           (raw,stamp,s.now_stamp()))
                return jsonify(ok=True)
            if op=='save':
                raw=layout(b['layout'])
                if not json.loads(raw)['tabs']:raise ValueError('当前没有可保存的阅读标签。')
                row=db.execute('INSERT INTO reading_rooms(title,layout,stamp,changed) VALUES(?,?,?,?)',
                     (name(b.get('title')),raw,int(number(b.get('stamp'),1,2**53-1)),s.now_stamp()))
                return jsonify(id=row.lastrowid)
            n=b.get('id')
            if type(n)!=int or n<=0:raise ValueError('请先选择已保存的现场。')
            if op=='rename':
                row=db.execute('UPDATE reading_rooms SET title=?,rev=rev+1 WHERE id=? AND rev=?',
                               (name(b.get('title')),n,b.get('rev')))
            elif op=='delete' and b.get('confirm')==n:
                row=db.execute('DELETE FROM reading_rooms WHERE id=? AND rev=?',(n,b.get('rev')))
            else:raise ValueError('请确认现场操作。')
            if not row.rowcount:raise s.Conflict('现场已在其他窗口更新，请重新打开。')
            return jsonify(ok=True)
