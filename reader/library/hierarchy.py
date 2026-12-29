"""An optional classification tree. An assignment never rewrites paper metadata."""
import unicodedata
from flask import request, jsonify
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS shelf_nodes(
        id INTEGER PRIMARY KEY AUTOINCREMENT, parent INTEGER NOT NULL,
        name TEXT NOT NULL, position INTEGER NOT NULL)""")
    db.execute("""CREATE TABLE IF NOT EXISTS shelf_members(
        node INTEGER NOT NULL, paper INTEGER NOT NULL, PRIMARY KEY(node,paper))""")


def read(db):
    row=db.execute("SELECT value FROM meta WHERE key='shelf_nodes_rev'").fetchone()
    nodes=[dict(n) for n in db.execute("SELECT * FROM shelf_nodes ORDER BY parent,position,id")]
    links=[tuple(x) for x in db.execute("""SELECT node,paper FROM shelf_members
        JOIN papers ON paper=papers.id WHERE parent_id IS NULL AND trashed=''""")]
    return dict(rev=int(row[0]) if row else 0,epoch=s.epoch(db),nodes=nodes,links=links)


def validate(name):
    if (not isinstance(name,str) or not 1<=len(name.strip())<=80
            or any(c in name for c in '\n\r\0')):
        raise ValueError('请输入 1 至 80 字的分类名。')
    return unicodedata.normalize('NFC',name.strip())


def change(db,b):
    s.check_epoch(db,b)
    old=read(db)
    if b.get('op')=='list':
        return old
    if old['rev']!=b.get('rev'):
        raise s.Conflict('其他窗口已修改分类，请刷新后重试。')
    nodes={n['id']:n for n in old['nodes']}
    op=b.get('op')

    def check(i,allow_zero=False):
        if type(i) is not int or not (i in nodes or (allow_zero and i==0)):
            raise ValueError('分类已更改，请重新选择。')

    def siblings(parent):
        return [x['id'] for x in nodes.values() if x['parent']==parent]

    def order(ids,parent):
        db.executemany('UPDATE shelf_nodes SET parent=?,position=? WHERE id=?',
                       ((parent,p,n) for p,n in enumerate(ids)))

    if op=='assign':
        changes=b.get('changes')
        if not isinstance(changes,list) or not changes:
            raise ValueError('请选择分类。')
        papers={r[0] for r in db.execute("SELECT id FROM papers WHERE parent_id IS NULL AND trashed=''")}
        for item in changes:
            if not isinstance(item,dict):
                raise ValueError('请选择分类。')
            node=item.get('node')
            check(node)
            for key,sql in [('add','INSERT OR IGNORE INTO shelf_members(node,paper) VALUES(?,?)'),
                            ('remove','DELETE FROM shelf_members WHERE node=? AND paper=?')]:
                ids=item.get(key,[])
                if not isinstance(ids,list) or any(type(p) is not int or p not in papers for p in ids):
                    raise ValueError('文献已发生变化，请刷新后重试。')
                db.executemany(sql,((node,p) for p in ids))
    elif op=='save':
        node=b.get('id',0)
        parent=b.get('parent',0)
        check(node,True)
        check(parent,True)
        name=validate(b.get('name'))
        above=parent
        seen=set()
        while above:
            if above==node or above in seen:
                raise ValueError('不能移到自身或下级分类中。')
            seen.add(above)
            above=nodes[above]['parent']
        dst=siblings(parent)
        if any(nodes[i]['name'].casefold()==name.casefold() for i in dst if i!=node):
            raise ValueError('同一级已有该分类，请换个名称。')
        if node:
            db.execute('UPDATE shelf_nodes SET name=? WHERE id=?',(name,node))
            if parent!=nodes[node]['parent']:
                order(dst+[node],parent)
        else:
            cur=db.execute('INSERT INTO shelf_nodes(parent,name,position) VALUES(?,?,?)',
                           (parent,name,1+max((nodes[i]['position'] for i in dst),default=-1)))
            node=cur.lastrowid
    elif op in ('move','delete'):
        node=b.get('id')
        check(node)
        parent=nodes[node]['parent']
        dst=siblings(parent)
        i=dst.index(node)
        if op=='move':
            step=b.get('step')
            if type(step) is not int or step not in [-1,1] or not 0<=i+step<len(dst):
                raise ValueError('已在分类边界。')
            dst[i],dst[i+step]=dst[i+step],dst[i]
        else:
            if b.get('confirm') is not True:
                raise ValueError('请先确认删除。')
            dst[i:i+1]=siblings(node)
            if len({nodes[j]['name'].casefold() for j in dst})!=len(dst):
                raise ValueError('下级分类与上级已有分类重名，请先改名。')
            if parent:
                db.execute("""INSERT OR IGNORE INTO shelf_members(node,paper)
                           SELECT ?,paper FROM shelf_members WHERE node=?""",(parent,node))
            db.execute('DELETE FROM shelf_members WHERE node=?',(node,))
            db.execute('DELETE FROM shelf_nodes WHERE id=?',(node,))
            db.execute("DELETE FROM pinned_scopes WHERE scope=?",('tree:'+str(node),))
        order(dst,parent)
    else:
        raise ValueError('未知的分类操作。')
    db.execute("INSERT OR REPLACE INTO meta VALUES('shelf_nodes_rev',?)",(str(old['rev']+1),))
    new=read(db)
    if op=='save':
        new['saved']=node
    return new


def register(app):
    @app.post('/api/hierarchy')
    def manage_classifications():
        with s.connect() as db:
            body=request.get_json()
            if body.get('op')!='list':
                db.execute('BEGIN IMMEDIATE')
            return jsonify(change(db,body))
