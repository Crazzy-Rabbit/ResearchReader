"""Per-topic reading order and completion. Never change library reading status."""
import json
import uuid

from flask import jsonify, request
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS topic_queues(
        topic TEXT PRIMARY KEY, data TEXT NOT NULL, stamp TEXT NOT NULL)""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS drop_topic_queue AFTER DELETE ON folio_groups
        BEGIN DELETE FROM topic_queues WHERE topic=old.id; END""")


def queue(db,b):
    gid=b.get('id')
    group=db.execute('SELECT layout,rev FROM folio_groups WHERE id=?',(gid,)).fetchone()
    if not group or b.get('rev',group[1])!=group[1]:
        raise s.Conflict('专题已变化，请重新打开。')
    tabs=json.loads(group[0])['tabs']
    members=dict.fromkeys(i for t in tabs for i in (t['id'],t.get('other')) if i)
    available={r[0] for r in db.execute("""SELECT id FROM papers
        WHERE trashed='' AND parent_id IS NULL AND pdf!=''""")}
    row=db.execute('SELECT data,stamp FROM topic_queues WHERE topic=?',(gid,)).fetchone()
    saved=json.loads(row[0]) if row else {}
    stamp=row[1] if row else ''
    # Keep recycled entries in the stored order. Automatically append new members.
    all_ids=[i for i in saved.get('order',[]) if i in members]
    all_ids.extend(i for i in members if i not in all_ids)
    order=[i for i in all_ids if i in available]
    done=set(saved.get('done',[])) & set(all_ids)
    current=saved.get('current')
    if current not in order:
        current=next((i for i in order if i not in done),order[0] if order else None)
    active=saved.get('active',False)
    op=b.get('op')
    if op!='list':
        if b.get('stamp')!=stamp or b.get('rev')!=group[1]:
            raise s.Conflict('队列已变化，请重新打开后再操作。')
        paper=b.get('paper')
        if op=='order':
            new=b.get('order')
            if (not isinstance(new,list) or any(type(x)!=int for x in new)
                    or sorted(new)!=sorted(order)):
                raise ValueError('排序只允许调整专题已有文献的位置。')
            it=iter(new)
            all_ids=[next(it) if i in available else i for i in all_ids]
            order=new
            if not saved.get('started'):
                current=next((i for i in order if i not in done),order[0] if order else None)
        elif op=='pause':
            active=False
        elif type(paper)!=int or paper not in order:
            raise ValueError('请选择专题中的可用文献。')
        elif op=='toggle':
            done.symmetric_difference_update({paper})
        elif op=='select':
            current=paper
            active=True
        elif op=='advance':
            done.add(paper)
            start=order.index(paper)+1
            current=next((i for i in order[start:]+order[:start] if i not in done),paper)
            active=True
        else:
            raise ValueError('无效的队列操作。')
        stamp=uuid.uuid4().hex
        data=dict(order=all_ids,done=sorted(done),current=current,active=active,
                  started=active or saved.get('started',False))
        db.execute('INSERT OR REPLACE INTO topic_queues VALUES(?,?,?)',
                   (gid,json.dumps(data),stamp))
    questions={paper:n for paper,n in db.execute("""SELECT coalesce(f.parent_id,f.id),count(*)
        FROM pdf_marks m JOIN papers f ON f.digest=m.digest
        LEFT JOIN solved_marks t ON t.mark=m.id
        WHERE f.trashed='' AND m.tint='red' AND t.mark IS NULL
        GROUP BY coalesce(f.parent_id,f.id)""") if paper in members}
    return dict(id=gid,rev=group[1],order=order,done=[i for i in order if i in done],
                current=current,active=active,stamp=stamp,questions=questions)


def register(app):
    @app.post('/api/topic-queue')
    def topic_queue():
        b=request.get_json()
        with s.connect() as db:
            if b.get('op')!='list':
                db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            return jsonify(queue(db,b))
