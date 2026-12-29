"""Named PDF viewports and comparison layouts. Store coordinates, never pixels."""
import json
from flask import jsonify, request
from reader import storage as s
from reader.workspace import scenes

CATEGORIES = ('模型定义', '统计假设', '参数估计', '模拟设计', '数据与样本', '主要结果', '局限性', '其他')


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS focus_saves(
        id INTEGER PRIMARY KEY AUTOINCREMENT, paper INTEGER NOT NULL, kind TEXT NOT NULL,
        title TEXT NOT NULL, view TEXT NOT NULL, rect TEXT NOT NULL, stamp TEXT NOT NULL)""")
    db.execute("""CREATE TABLE IF NOT EXISTS mark_topics(
        mark INTEGER PRIMARY KEY, topic TEXT NOT NULL)""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS clear_mark_topic AFTER DELETE ON pdf_marks
        BEGIN DELETE FROM mark_topics WHERE mark=old.id; END""")


def checked_view(db, body):
    try:
        t = scenes.tab(body['view'])
        positions = t['sources']
        if t['mode'] != 'single' or not positions or not all(positions):
            raise ValueError
        rect = []
        if body['kind'] == 'spot' and len(positions) == 1:
            rect = [scenes.number(x, 0, 1) for x in body['rect']]
            if len(rect) != 4 or rect[0] >= rect[2] or rect[1] >= rect[3]:
                raise ValueError
            t = dict(mode='single', id=t['id'], key=t['key'], sources=positions)
            if body.get('framed') is True:
                t['framed'] = True
        elif (body['kind'] != 'layout' or not t.get('split')
              or {'rows':2,'columns':2,'three':3,'four':4}.get(t.get('regions')) != len(positions)
              or t.get('selectedPane', 0) >= len(positions)):
            raise ValueError
        for k in ('group','pin','figure','card'):
            t.pop(k, None)
    except (KeyError, TypeError, AttributeError, OverflowError, ValueError):
        raise ValueError('请等待页面加载完成，再保存快照或布局。') from None
    for p in positions:
        if not db.execute("""SELECT 1 FROM papers f JOIN papers r ON r.id=coalesce(f.parent_id,f.id)
                WHERE r.id=? AND f.digest=? AND f.trashed='' AND r.trashed=''""",
                (t['id'], p['digest'])).fetchone():
            raise ValueError('原文件已变更，请重新打开文献。')
    return t, rect


def register(app):
    @app.post('/api/focus')
    def focus_request():
        b = request.get_json()
        op = b.get('op')
        with s.connect() as db:
            if op != 'list':
                db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db, b)
            if op == 'topic':
                mark, topic = b.get('mark'), b.get('topic')
                if topic not in ('', *CATEGORIES):
                    raise ValueError('请选择批注分类。')
                row = db.execute("""SELECT m.rev,coalesce(t.topic,'') FROM pdf_marks m
                    LEFT JOIN mark_topics t ON t.mark=m.id WHERE m.id=?""",(mark,)).fetchone()
                if not row or tuple(row) != (b.get('rev'), b.get('previous')):
                    raise s.Conflict('批注已变更，请重新打开批注回顾。')
                db.execute('DELETE FROM mark_topics WHERE mark=?',(mark,))
                if topic:
                    db.execute('INSERT INTO mark_topics VALUES(?,?)',(mark,topic))
                return jsonify(topic=topic)
            if op == 'save':
                view, rect = checked_view(db, b)
                db.execute("""INSERT INTO focus_saves(paper,kind,title,view,rect,stamp)
                    VALUES(?,?,?,?,?,?)""",(view['id'], b['kind'], scenes.name(b.get('title')),
                    json.dumps(view), json.dumps(rect), s.now_stamp()))
            elif op == 'crop':
                key = (b.get('id'),b.get('stamp'))
                item = db.execute("""SELECT view FROM focus_saves
                        WHERE kind='spot' AND id=? AND stamp=?""",key).fetchone()
                if not item:
                    raise s.Conflict('该快照已变更，请重新打开。')
                view,rect = checked_view(db,dict(kind='spot',framed=True,
                    view=json.loads(item['view']),rect=b.get('rect')))
                pos = view['sources'][0]
                pos.update(dx=max(0,rect[0]-.06),dy=max(0,rect[1]-.12))
                db.execute('UPDATE focus_saves SET view=?,rect=?,stamp=? WHERE id=? AND stamp=?',
                           (json.dumps(view),json.dumps(rect),s.now_stamp(),*key))
            elif op in ('rename', 'remove'):
                key = (b.get('id'), b.get('stamp'))
                if op == 'rename':
                    cur = db.execute('UPDATE focus_saves SET title=?,stamp=? WHERE id=? AND stamp=?',
                        (scenes.name(b.get('title')), s.now_stamp(), *key))
                else:
                    cur = db.execute('DELETE FROM focus_saves WHERE id=? AND stamp=?',key)
                if not cur.rowcount:
                    raise s.Conflict('该收藏已变更，请重新打开。')
            elif op != 'list':
                raise ValueError('请选择收藏操作。')
            rows = db.execute("""SELECT f.* FROM focus_saves f JOIN papers p ON p.id=f.paper
                                WHERE p.trashed='' ORDER BY f.stamp DESC, f.id DESC""")
            return jsonify(items=[dict(dict(r),view=json.loads(r['view']),rect=json.loads(r['rect'])) for r in rows])
