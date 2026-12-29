"""Local reading aids. A suspended PDF is independent of formal papers."""
import base64, hashlib, json, re, uuid
from flask import request,jsonify,Response
from reader.pdf import annotations
from reader import storage as s
from reader.workspace.focus import CATEGORIES


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS meeting_presented(
        paper INTEGER PRIMARY KEY,stamp TEXT NOT NULL)""")
    db.execute("""CREATE TABLE IF NOT EXISTS preview_sessions(
        key TEXT PRIMARY KEY,stamp TEXT, name TEXT, content BLOB, data TEXT)""")


def settings(db):
    row=db.execute("SELECT value FROM meta WHERE key='smart-lists'").fetchone()
    palette=db.execute("SELECT value FROM meta WHERE key='mark-palette'").fetchone()
    colors=json.loads(palette[0])['colors'] if palette else annotations.PALETTE
    marks=db.execute("""SELECT DISTINCT coalesce(p.parent_id,p.id),m.tint,
        m.tint='red' and a.mark is null,coalesce(t.topic,'')
        FROM pdf_marks m JOIN papers p ON p.digest=m.digest
        LEFT JOIN mark_topics t ON t.mark=m.id
        LEFT JOIN solved_marks a ON a.mark=m.id WHERE p.trashed=''""")
    return dict(lists=json.loads(row[0]) if row else [],colors=colors,marks=[list(r) for r in marks],
                topics=CATEGORIES, presented=dict(db.execute('SELECT paper,stamp FROM meeting_presented')),
                sessions=[dict(r) for r in db.execute("SELECT key,stamp,name FROM preview_sessions ORDER BY stamp DESC")])


def save_list(db,b):
    lists=settings(db)['lists']
    item=b.get('item',{})
    key=item.get('key','')
    old=next((x for x in lists if x['key']==key),None)
    if key and (not old or old['rev']!=item.get('rev')):
        raise s.Conflict('集合已变更，请刷新。')
    if b['op']=='delete':
        if not old:raise ValueError('未找到集合')
        lists.remove(old)
    else:
        rule={}
        for name in ('name','scope','title','journal','any','text','tag','year','from','to','meeting',
                     'status','category','mark','days','flag','depth','topic','presented'):
            value=item.get(name,'')
            if not isinstance(value,str) or len(value)>600:raise ValueError('请精简集合条件。')
            if value.strip():rule[name]=value.strip()
        for field, options in (('depth', ('精读','粗读')), ('presented', ('yes','no')),
                               ('topic', ('model','method','none',*CATEGORIES))):
            if field in rule and rule[field] not in options:
                raise ValueError('请检查阅读条件。')
        if not rule.get('name') or len(rule['name'])>64:raise ValueError('请输入集合名称，最多 64 个字符。')
        if any(x['name']==rule['name'] and x!=old for x in lists):raise ValueError('已有同名集合。')
        rule.update(key=key or uuid.uuid4().hex,rev=uuid.uuid4().hex)
        if old:lists[lists.index(old)]=rule
        else:lists.append(rule)
    db.execute("INSERT OR REPLACE INTO meta(key,value) VALUES('smart-lists',?)",(json.dumps(lists,ensure_ascii=False),))


def transfer(db,b):
    sha=b.get('digest')
    row=db.execute("""SELECT coalesce(f.parent_id,f.id) FROM papers f JOIN papers p ON coalesce(f.parent_id,f.id)=p.id
      WHERE f.digest=? AND f.digest!='' AND f.trashed='' AND p.trashed=''""",(sha,)).fetchone()
    if not row:raise s.Conflict('文献已变更，临时批注仍在。')
    for item in b['marks']:
        page,style,tint,rects,quote,note=annotations._values(item)
        if item.get('shot'):
            raw=base64.b64decode(item['shot'],validate=True)
            if not raw.startswith(b'\x89PNG\r\n\x1a\n') or len(raw)>16*1024**2:raise ValueError('截图无效或太大。')
            key=hashlib.sha256(raw).hexdigest()
            db.execute("INSERT OR IGNORE INTO shots VALUES(?,?,?)",(key,'image/png',raw))
            db.execute("""INSERT OR IGNORE INTO figure_saves(paper,sha,digest,page,kind,title,note,rects)
                VALUES(?,?,?,?,'其他',?,?,?)""",(row[0],key,sha,page,'临时截图 · 第 %s 页'%page,note,rects))
        else:
            params=(sha,page,style,tint,rects,quote,note)
            db.execute("""INSERT INTO pdf_marks(digest,page,style,tint,rects,quote,note)
                SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM pdf_marks WHERE digest=? AND page=? AND
                  style=? AND tint=? AND rects=? AND quote=? AND note=?)""",params+params)
    if b.get('key'):
        db.execute('DELETE FROM preview_sessions WHERE key=? AND stamp=?',(b['key'],b['stamp']))


def register(app):
    @app.route('/api/linkdesk',methods=['GET','POST'])
    def linkdesk():
        if request.method=='GET':
            with s.connect() as db:return jsonify(settings(db))
        b=request.form if request.files else request.get_json()
        with s.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            op=b['op']
            if op in ('save','delete'):save_list(db,b)
            elif op=='presentation':
                paper=b['paper']
                if type(paper)!=int or type(b.get('done'))!=bool:
                    raise ValueError('请检查组会记录。')
                item=s.paper(db,paper)
                old=db.execute('SELECT stamp FROM meeting_presented WHERE paper=?',(paper,)).fetchone()
                if item['meeting'] not in ('推荐','备选') or (old[0] if old else None)!=b.get('previous'):
                    raise s.Conflict('组会记录已变化，请刷新后核对。')
                if b['done'] and not old:
                    db.execute('INSERT INTO meeting_presented VALUES(?,?)',(paper,s.now_stamp()))
                elif not b['done']:
                    db.execute('DELETE FROM meeting_presented WHERE paper=?',(paper,))
            elif op=='suspend':
                file=request.files['file']
                raw=file.read()
                if b'%PDF-' not in raw[:1024]:raise ValueError('不是可阅读的 PDF 文件。')
                name=re.split(r'[\\/]',file.filename)[-1]
                key=b.get('key') or uuid.uuid4().hex
                info=json.loads(b['data'])
                for m in info['marks']:annotations._values(m)
                stamp=s.now_stamp()
                if b.get('key'):
                    if not db.execute('UPDATE preview_sessions SET stamp=?,data=? WHERE key=? AND stamp=?',
                            (stamp,b['data'],key,b.get('stamp'))).rowcount:raise s.Conflict('暂存已变更，请重新打开。')
                else:db.execute('INSERT INTO preview_sessions VALUES(?,?,?,?,?)',(key,stamp,name,raw,b['data']))
            elif op=='discard':
                if not db.execute('DELETE FROM preview_sessions WHERE key=? AND stamp=?',(b['key'],b['stamp'])).rowcount:
                    raise s.Conflict('暂存已变更，请刷新。')
            elif op=='transfer':transfer(db,b)
            else:raise ValueError('未知操作')
            return jsonify(**settings(db),saved=dict(key=key,stamp=stamp) if op=='suspend' else None)

    @app.get('/api/preview-session/<key>/<part>')
    def session(key,part):
        with s.connect() as db:
            col='content' if part=='pdf' else 'data'
            row=db.execute('SELECT '+col+',stamp FROM preview_sessions WHERE key=?',(key,)).fetchone()
            if not row or row[1]!=request.args.get('rev'):raise s.Conflict('暂存已更新，请刷新。')
            return Response(row[0],mimetype='application/pdf' if part=='pdf' else 'application/json')
