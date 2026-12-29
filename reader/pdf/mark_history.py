"""A local, append-only history, independent of the bounded undo/redo stack."""
import json
import uuid

from reader import storage as s

KEYS=('digest','style','page','tint','rects','note','quote')


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS mark_history(
        id INTEGER PRIMARY KEY, digest TEXT NOT NULL, batch TEXT NOT NULL, mark INTEGER NOT NULL,
        stamp TEXT NOT NULL, kind TEXT NOT NULL, prior TEXT NOT NULL, saved TEXT NOT NULL,
        action INTEGER UNIQUE)""")
    db.execute('CREATE INDEX IF NOT EXISTS mark_history_file ON mark_history(digest,id)')
    db.execute('CREATE INDEX IF NOT EXISTS mark_history_batch ON mark_history(batch)')
    # Import earlier undo entries without inventing timestamps.
    db.execute("""INSERT INTO mark_history(digest,batch,mark,stamp,kind,prior,saved,action)
        SELECT a.digest,'old-'||a.id,a.mark,'','旧版记录',a.prev,a.next,a.id FROM pdf_actions a
        WHERE NOT EXISTS (SELECT 1 FROM mark_history WHERE action=a.id) ORDER BY a.id""")


def record(db,sha,i,before,after,kind='',batch=None,action=None):
    if not kind:kind='新增' if not before else '删除' if not after else '修改'
    db.execute("""INSERT INTO mark_history(digest,batch,mark,stamp,kind,prior,saved,action)
               VALUES(?,?,?,?,?,?,?,?)""",(sha,batch or uuid.uuid4().hex,i,s.now_stamp(),kind,
               json.dumps(before,ensure_ascii=False),json.dumps(after,ensure_ascii=False),action))


def trim(db,sha):
    db.execute("""DELETE FROM pdf_actions WHERE digest=? AND id IN (
        SELECT action FROM mark_history WHERE batch IN (
          SELECT h.batch FROM mark_history h JOIN pdf_actions a ON a.id=h.action
          WHERE a.digest=? GROUP BY h.batch ORDER BY max(a.id) DESC LIMIT -1 OFFSET 80))""",(sha,sha))


def group(db,sha,redo):
    order='ASC' if redo else 'DESC'
    hits=list(db.execute(f"""SELECT a.* FROM pdf_actions a JOIN mark_history h ON h.action=a.id
              WHERE a.digest=? AND a.undone=? AND h.batch=(
                SELECT b.batch FROM pdf_actions p JOIN mark_history b ON b.action=p.id
                WHERE p.digest=? AND p.undone=? ORDER BY p.id {order} LIMIT 1)
              ORDER BY a.id {order}""",(sha,int(redo),sha,int(redo))))
    if not hits:raise ValueError('没有可以重做的批注。' if redo else '没有可以撤销的批注。')
    return hits


def invalidate(db,i):
    # If an outside editor modifies one page, don't silently undo half of a selection.
    db.execute("""DELETE FROM pdf_actions WHERE id IN (SELECT action FROM mark_history
        WHERE batch IN (SELECT batch FROM mark_history WHERE mark=? AND action IS NOT NULL))""",(i,))


def timeline(db,sha,before):
    latest=db.execute('SELECT coalesce(max(id),0) FROM mark_history WHERE digest=?',(sha,)).fetchone()[0]
    groups=list(db.execute("""SELECT batch,max(id) AS last FROM mark_history
        WHERE digest=? AND id<? GROUP BY batch ORDER BY last DESC LIMIT 21""",(sha,before or latest+1)))
    items=[]
    for g in groups[:20]:
        rows=list(db.execute('SELECT * FROM mark_history WHERE batch=? AND digest=? ORDER BY id',(g['batch'],sha)))
        head=rows[0]
        def preview(k):
            states=[json.loads(r[k]) for r in rows]
            states=sorted([x for x in states if x],key=lambda x:x['page'])
            if not states:return None
            item=states[0]
            return dict(page=item['page'],end=states[-1]['page'],tint=item['tint'],style=item['style'],
                        quote=' '.join(x['quote'] for x in states)[:480],
                        note=' '.join(dict.fromkeys(x['note'] for x in states if x['note']))[:480])
        items.append(dict(id=head['id'],stamp=head['stamp'][:19],kind=head['kind'],count=len(rows),
                          prior=preview('prior'),saved=preview('saved')))
    return dict(items=items,latest=latest,before=groups[19]['last'] if len(groups)>20 else None)


def restore(db,sha,body):
    from reader.pdf import mark_sync as mirror
    latest=db.execute('SELECT max(id) FROM mark_history WHERE digest=?',(sha,)).fetchone()[0]
    if latest is None or latest!=body.get('latest'):raise s.Conflict('批注已更新，请重新打开历史。')
    key=body.get('side')
    if key not in ('prior','saved'):raise ValueError('请选择要恢复的版本。')
    rows=list(db.execute("""SELECT * FROM mark_history WHERE digest=? AND batch=(
        SELECT batch FROM mark_history WHERE id=? AND digest=?)""",(sha,body.get('id'),sha)))
    if not rows:raise ValueError('找不到该记录。')
    batch=uuid.uuid4().hex
    changed=0
    for r in rows:
        item=json.loads(r[key])
        if not item or item['digest']!=sha:raise ValueError('这个版本没有可恢复的批注。')
        i=r['mark']
        cur=mirror.snapshot(db,i)
        if cur and cur['digest']!=sha:raise s.Conflict('对应文献发生了变化。')
        if cur and all(cur[k]==item[k] for k in KEYS):continue
        if not cur and db.execute('''SELECT 1 FROM pdf_marks WHERE digest=? AND page=? AND style=?
              AND rects=? AND quote=? AND note=?''',(sha,item['page'],item['style'],item['rects'],item['quote'],item['note'])).fetchone():
            raise s.Conflict('已有相同的批注，请先核对原文。')
        mirror.replace_mark(db,sha,i,cur,item,latest)
        mirror.log(db,i,sha,cur,batch=batch,kind='恢复')
        changed+=1
    if not changed:raise ValueError('当前批注已经是这个版本。')
