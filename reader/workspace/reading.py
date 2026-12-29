"""Reading state is independent of saved notes, the reading date and publication records."""
import json
import math
import sqlite3
from flask import request, jsonify
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS reading_flags(
      paper INTEGER PRIMARY KEY, queued INTEGER NOT NULL DEFAULT 0, depth TEXT DEFAULT '', added INTEGER DEFAULT 0)""")
    db.execute("""CREATE TABLE IF NOT EXISTS pdf_offsets(
      digest TEXT PRIMARY KEY, tick INTEGER, page INTEGER, total INTEGER, dx REAL, dy REAL, zoom REAL, prefs TEXT)""")
    db.execute("CREATE TABLE IF NOT EXISTS saved_searches(id INTEGER PRIMARY KEY, data TEXT UNIQUE NOT NULL)")


def activity(db):
    stats={sha:dict(seconds=seconds,pages=n) for sha,seconds,n in db.execute(
        'SELECT digest,sum(seconds),count(*) FROM lens_dwell GROUP BY digest')}
    for sha,n in db.execute('SELECT digest,count(*) FROM pdf_marks GROUP BY digest'):
        stats.setdefault(sha,{})['marks']=n
    for sha,n in db.execute("SELECT digest,count(distinct day) FROM reading_trail WHERE kind='read' GROUP BY digest"):
        stats.setdefault(sha,{})['days']=n
    return stats


def state(db):
    files={}
    cache=s.DATA/'search.sqlite3'
    if cache.is_file():
        try:
            index=sqlite3.connect(cache.as_uri()+'?mode=ro',uri=True)
            try:
                files={sha:dict(total=n) for sha,n in index.execute("SELECT sha,n FROM indexed")}
            finally:
                index.close()
        except sqlite3.Error:
            pass
    for sha,n,tick in db.execute('SELECT digest,page,tick FROM positions'):
        files.setdefault(sha,{}).update(page=n,tick=tick)
    for row in db.execute('SELECT * FROM pdf_offsets'):
        item=files.get(row['digest'],{})
        if item.get('tick')==row['tick']:
            item.update(dict(row))
            item['prefs']=json.loads(row['prefs'])
    return dict(files=files,activity=activity(db),flags={r['paper']:dict(r) for r in db.execute('SELECT * FROM reading_flags')},
                queries=[dict(id=k,**json.loads(d)) for k,d in db.execute('SELECT id,data FROM saved_searches ORDER BY id DESC')])


def position(db,body):
    digest=body['digest']
    n=max(1,int(body['page']))
    tick=int(body['tick'])
    if not db.execute("SELECT 1 FROM papers WHERE digest=? AND digest!=''",(digest,)).fetchone():
        raise ValueError('文献已更换，请刷新。')
    updated=db.execute("""INSERT INTO positions VALUES(?,?,?) ON CONFLICT(digest) DO UPDATE SET
        page=excluded.page,tick=excluded.tick WHERE excluded.tick>positions.tick""",(digest,n,tick))
    if updated.rowcount and 'dy' in body:
        total=int(body['total'])
        dx,dy,zoom=[float(body.get(k,0)) for k in ('dx','dy','zoom')]
        if not all(map(math.isfinite,(dx,dy,zoom))) or not 1<=n<=total or not 0<zoom<=5:
            raise ValueError('请重新定位阅读位置。')
        p=body.get('prefs',{})
        prefs=dict(continuous=p.get('continuous',True)!=False,columns=2 if p.get('columns')==2 else 1,
                   tone=p.get('tone') if p.get('tone') in ('white','warm','cream','night') else 'white',
                   fitPage=bool(p.get('fitPage')),
                   columnMode=p.get('columnMode') if p.get('columnMode') in ('column','crop','auto') else 'normal',
                   columnSide=int(p['columnSide']) if p.get('columnSide') in range(96 if p.get('columnMode')=='auto' else 2) else 0)
        db.execute('INSERT OR REPLACE INTO pdf_offsets VALUES(?,?,?,?,?,?,?,?)',
                   (digest,tick,n,total,dx,dy,zoom,json.dumps(prefs)))


def register(app):
    @app.get('/api/reading-activity')
    def reading_activity():
        with s.connect() as db:
            return jsonify(activity=activity(db),epoch=s.epoch(db))

    @app.post('/api/reading/<int:num>')
    def set_flag(num):
        body=request.get_json()
        with s.connect() as db:
            s.check_epoch(db,body)
            record=s.paper(db,num)
            default='精读' if record['status']=='精读' else ''
            db.execute('INSERT OR IGNORE INTO reading_flags(paper,depth) VALUES(?,?)',(num,default))
            if 'queued' in body:
                db.execute("UPDATE reading_flags SET queued=?,added=? WHERE paper=?",
                           (int(bool(body['queued'])),int(body['tick']),num))
            if 'depth' in body:
                if body['depth'] not in ('粗读','精读',''):
                    raise ValueError('阅读方式无效')
                db.execute("UPDATE reading_flags SET depth=? WHERE paper=?",(body['depth'],num))
            return jsonify(dict(db.execute('SELECT * FROM reading_flags WHERE paper=?',(num,)).fetchone()))

    @app.post('/api/skim/<int:num>')
    def skim(num):
        body=request.get_json()
        with s.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,body)
            r=db.execute("SELECT favorite,digest,status FROM papers WHERE id=? AND parent_id IS NULL AND trashed=''",(num,)).fetchone()
            if not r or r['digest']!=body.get('digest'):
                raise s.Conflict('文献已变更，请刷新文献库。')
            action=body.get('action')
            if action=='favorite':
                if bool(r['favorite']) is not body.get('before'):
                    raise s.Conflict('收藏状态已更新，请刷新后再试。')
                value=not r['favorite']
                db.execute("UPDATE papers SET favorite=? WHERE id=?",(int(value),num))
                return jsonify(favorite=value)
            if action!='later':
                raise ValueError('请选择筛读操作。')
            db.execute("INSERT OR IGNORE INTO reading_flags(paper,depth) VALUES(?,?)",(num,'精读' if r['status']=='精读' else ''))
            flag=db.execute('SELECT * FROM reading_flags WHERE paper=?',(num,)).fetchone()
            if bool(flag['queued']) is not body.get('before') or flag['added']!=body.get('added'):
                raise s.Conflict('稍后阅读已更新，请刷新后再试。')
            tick=body.get('tick')
            if type(tick)!=int or not 0<=tick<2**53:
                raise ValueError('队列时间无效。')
            db.execute('UPDATE reading_flags SET queued=?,added=? WHERE paper=?',(int(not flag['queued']),tick,num))
            return jsonify(flags=dict(db.execute("SELECT * FROM reading_flags WHERE paper=?",(num,)).fetchone()))

    @app.post('/api/reading-finish/<int:num>')
    def finish(num):
        from datetime import date
        body=request.get_json()
        with s.connect() as db:
            s.check_epoch(db,body)
            row=s.paper(db,num)
            if row['version']!=body['version'] or row['read_date']:
                raise s.Conflict('文献状态已变更，请刷新页面。')
            if db.execute("SELECT 1 FROM drafts WHERE slot=? AND payload!='{}'",(str(num),)).fetchone():
                raise ValueError('存在未提交的草稿，请在编辑界面确认已读。')
            db.execute("UPDATE papers SET status='已读',read_date=?,version=version+1 WHERE id=?",(date.today().isoformat(),num))
            return jsonify(s.paper(db,num))

    @app.post('/api/saved-search')
    def saved_search():
        body=request.get_json()
        with s.connect() as db:
            s.check_epoch(db,body)
            if body.get('remove'):
                db.execute("DELETE FROM saved_searches WHERE id=?",(int(body['remove']),))
            else:
                data={k:str(body.get(k,'')).strip()[:250] for k in ('q','mode','scope','section','project','category')}
                if not data['q']:
                    raise ValueError('请先输入检索词。')
                db.execute('INSERT OR IGNORE INTO saved_searches(data) VALUES(?)',(json.dumps(data,ensure_ascii=False),))
            return jsonify([dict(id=k,**json.loads(d)) for k,d in db.execute('SELECT id,data FROM saved_searches ORDER BY id DESC')])
