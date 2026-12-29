"""Reader styles and chronological positions. Never store page text or rendered content here."""
import json
import re
from flask import request,jsonify
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS reading_styles(
        name TEXT PRIMARY KEY, style TEXT NOT NULL)""")
    db.execute("""CREATE TABLE IF NOT EXISTS reading_events(
        id INTEGER PRIMARY KEY, stamp TEXT NOT NULL, paper INTEGER NOT NULL,
        digest TEXT NOT NULL, page INTEGER NOT NULL, kind TEXT NOT NULL,
        tag TEXT NOT NULL, pos TEXT NOT NULL, scene TEXT NOT NULL)""")
    db.execute("CREATE INDEX IF NOT EXISTS events_by_day ON reading_events(stamp,paper)")


def styles(db):
    return {row[0]:json.loads(row[1]) for row in db.execute('SELECT name,style FROM reading_styles')}


def validate(x):
    if not isinstance(x,dict):raise ValueError('版式无效。')
    out={}
    for k,choices in dict(tone=['white','warm','cream','night'],columns=[1,2],
            columnMode=['normal','column','auto','crop'],fitPage=[True,False],continuous=[True,False]).items():
        v=x.get(k)
        if type(v)!=type(choices[0]) or v not in choices:raise ValueError('请重新选择版式。')
        out[k]=v
    for k,lo,hi in [('zoom',.2,4),('portion',28,73)]:
        v=x.get(k)
        if type(v) not in (int,float) or not lo<=v<=hi:raise ValueError('请核对页面比例。')
        out[k]=v
    crop=x.get('crop') or {}
    if not isinstance(crop,dict):raise ValueError('裁边数据无效。')
    edges=crop.get('edges')
    if edges is not None and not (isinstance(edges,list) and len(edges)==4 and
            all(type(v) in (int,float) and 0<=v<=49 for v in edges)):
        raise ValueError('裁边超出有效范围。')
    out['crop']={'edges':edges,'hide':bool(crop.get('hide'))} if crop else {}
    return out


def record(db,paper,digest,page,kind,tag,pos,scene):
    now=s.now_stamp()
    body=json.dumps(scene or {},separators=(',',':'))
    at=json.dumps(pos or {},separators=(',',':'))
    if kind=='read':
        # Keep a revisit after any intervening activity. Merge tiny scroll corrections only.
        prev=db.execute('SELECT * FROM reading_events ORDER BY id DESC LIMIT 1').fetchone()
        if (prev and prev['kind']==kind and prev['digest']==digest and prev['page']==page and
                prev['stamp'][:16]==now[:16]):
            p=json.loads(prev['pos'])
            if abs(p.get('dy',0)-(pos or {}).get('dy',0))<.18 and p.get('prefs',{}).get('columnSide')==(pos or {}).get('prefs',{}).get('columnSide'):
                db.execute('UPDATE reading_events SET stamp=?,pos=?,scene=? WHERE id=?',(now,at,body,prev['id']))
                return
    db.execute("""INSERT INTO reading_events(stamp,paper,digest,page,kind,tag,pos,scene)
                  VALUES(?,?,?,?,?,?,?,?)""",(now,paper,digest,page,kind,str(tag),at,body))


def replay(db,day):
    # Old versions kept the last time for each page. Only use it where no fine-grained log exists.
    q="""SELECT x.*,f.parent_id IS NOT NULL AS extra FROM (
            SELECT * FROM reading_events WHERE stamp>=? AND stamp<?
            UNION ALL
            SELECT 0,stamp,paper,digest,page,kind,tag,pos,'{}' FROM reading_trail t WHERE day=?
            AND NOT EXISTS(SELECT 1 FROM reading_events v WHERE v.stamp>=? AND v.stamp<? AND
              v.digest=t.digest AND v.page=t.page AND v.kind=t.kind AND v.tag=t.tag)
        ) x JOIN papers f ON f.digest=x.digest JOIN papers p ON p.id=x.paper
        WHERE f.trashed='' AND p.trashed='' AND coalesce(f.parent_id,f.id)=p.id
        ORDER BY x.stamp,x.id"""
    items=[]
    for row in db.execute(q,(day,day+'~',day,day,day+'~')):
        item=dict(row)
        for k in ('scene','pos'):item[k]=json.loads(item[k])
        items.append(item)
    from reader.workspace import trail
    trail.sections(items)
    return items


def register(app):
    @app.post('/api/reading-log')
    def log():
        b=request.get_json()
        op=b.get('op')
        with s.connect() as db:
            if op=='style':db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            if op=='day':
                day=b.get('day','')
                if not isinstance(day,str) or not re.fullmatch(r'\d{4}-\d\d-\d\d',day):raise ValueError('无效日期。')
                return jsonify(items=replay(db,day))
            if op!='style':raise ValueError('未知操作。')
            name=b.get('name')
            if not isinstance(name,str) or not re.fullmatch(r'(paper|journal):(single|supp|pair):[^\x00-\x1f]{1,180}',name):
                raise ValueError('请输入有效的期刊或文献。')
            if name.startswith('paper:') and not db.execute("SELECT 1 FROM papers WHERE digest=? AND trashed=''",(name.split(':',2)[2],)).fetchone():
                raise ValueError('该文献已更换。')
            if b.get('remove') is True:
                db.execute('DELETE FROM reading_styles WHERE name=?',(name,))
                return jsonify(ok=True)
            style=validate(b.get('style'))
            db.execute('INSERT OR REPLACE INTO reading_styles VALUES(?,?)',(name,json.dumps(style)))
            return jsonify(ok=True)
