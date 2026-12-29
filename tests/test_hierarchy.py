from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from reader import app, storage as s


class HierarchyTests(TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        data=Path(tmp.name).resolve()/'db'
        mock=patch.multiple(s,DATA=data,DB=data/'library.sqlite3',PDF=data/'pdf',
            BACKUPS=data/'backups',OBJECTS=data/'backups/attachments',PENDING=data/'pending')
        mock.start()
        self.addCleanup(mock.stop)
        s.init()
        self.client=app.app.test_client()
        with s.connect() as db:
            self.epoch=s.epoch(db)
            db.execute("INSERT INTO papers(id,title,category,insight,read_date) VALUES(1,'one','原分类','研究笔记','2026-09-09')")
            db.execute("INSERT INTO papers(id,title) VALUES(2,'two')")
            db.execute("INSERT INTO papers(id,title,parent_id) VALUES(3,'attachment',1)")
            s.save_draft(db,'1',125,dict(insight='草稿'))
        self.rev=0

    def submit(self,op,status=200,**kwargs):
        data=dict(op=op,epoch=self.epoch,rev=self.rev)
        data.update(kwargs)
        r=self.client.post('/api/hierarchy',json=data,base_url=app.URL,
                           headers={'X-Reader':'1','Origin':app.URL})
        self.assertEqual(r.status_code,status,r.get_data(as_text=True))
        if status==200:
            self.rev=r.json['rev']
            return r.json

    def test_tree_reorder_and_reparent(self):
        self.submit('save',name='一级')
        self.submit('save',name='二级',parent=1)
        self.submit('save',name='三级',parent=2)
        self.submit('save',name='另一分类')
        r=self.submit('move',id=4,step=-1)
        self.assertEqual([n['id'] for n in r['nodes'] if n['parent']==0],[4,1])
        self.submit('save',id=2,parent=4,name='移到四')
        r=self.submit('assign',changes=[dict(node=2,add=[1,2]),dict(node=3,add=[1])])
        self.assertCountEqual(r['links'],[[2,1],[2,2],[3,1]])
        s.init()
        self.assertEqual(self.submit('list'),r)
        r=self.submit('delete',id=2,confirm=True)
        self.assertCountEqual(r['links'],[[4,1],[4,2],[3,1]])
        self.assertEqual(next(n for n in r['nodes'] if n['id']==3)['parent'],4)
        r=self.submit('delete',id=4,confirm=True)
        self.assertEqual(r['links'],[[3,1]])
        with s.connect() as db:
            self.assertEqual(tuple(db.execute("SELECT title,category,insight,read_date FROM papers WHERE id=1").fetchone()),
                             ('one','原分类','研究笔记','2026-09-09'))
            self.assertEqual(db.execute("SELECT tick FROM drafts WHERE slot='1'").fetchone()[0],125)
            self.assertEqual(db.execute('SELECT count(*) FROM papers').fetchone()[0],3)

    def test_invalid_requests_leave_data_intact(self):
        self.submit('save',name='Methods')
        self.submit('save',name='Nested',parent=1)
        before=self.submit('list')
        self.submit('save',400,name='methods')
        self.submit('save',400,id=1,parent=2,name='Methods')
        self.submit('save',400,parent=3,name='Unknown')
        self.submit('save',400,id=2,parent=2,name='loop')
        self.submit('save',409,name='stale',rev=0)
        self.submit('delete',400,id=1)
        self.submit('assign',400,changes=[dict(node=1,add=[1]),dict(node=2,add=[3])])
        self.submit('assign',400,changes=[dict(node=1,add=[1,1000])])
        self.submit('move',400,id=1,step=-1)
        self.assertEqual(self.submit('list'),before)

    def test_restore_and_hidden_trashed_papers(self):
        self.submit('save',name='精读')
        self.submit('assign',changes=[dict(node=1,add=[1,2])])
        with s.connect() as db:
            db.execute("UPDATE papers SET trashed='y' WHERE id=2")
        self.assertEqual(self.submit('list')['links'],[[1,1]])
        self.submit('assign',changes=[dict(node=1,remove=[1])])
        with s.connect() as db:
            db.execute("UPDATE papers SET trashed='' WHERE id=2")
        self.assertEqual(self.submit('list')['links'],[[1,2]])
