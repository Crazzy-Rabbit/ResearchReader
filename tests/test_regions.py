"""Exercise page layout changes against blank, temporary PDFs."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import pikepdf

from reader import app, storage as s


class Regions(TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base=Path(tmp.name).resolve()
        data=base/'db'
        ctx=patch.multiple(s,DATA=data,DB=data/'library.sqlite3',PDF=data/'pdf',PENDING=data/'pending',
                           BACKUPS=data/'backups',OBJECTS=data/'backups/attachments')
        ctx.start()
        self.addCleanup(ctx.stop)
        s.init()
        for i in range(2):
            path=base/('Layout%d.pdf'%i)
            with pikepdf.Pdf.new() as doc:
                for _ in range(2):doc.add_blank_page(page_size=(450,620+i))
                doc.save(path)
            s.import_pdf(path,path.stem,'','','')
        with s.connect() as db:
            self.epoch=s.epoch(db)
            self.before=s.records(db)
            self.sha,self.alt=[r['digest'] for r in self.before]
        self.boxes=[[.54,.13,.98,.45],[.03,.13,.48,.45],[.04,.52,.98,.94]]
        self.client=app.app.test_client()

    def post(self,op='list',status=200,**fields):
        data=dict(op=op,digest=self.sha,epoch=self.epoch,revision=0,page=1,boxes=self.boxes)
        response=self.client.post('/api/reading-regions',base_url=app.URL,
                                  headers={'X-Reader':'1','Origin':app.URL},json={**data,**fields})
        self.assertEqual(response.status_code,status,response.get_data(as_text=True))
        return response.json

    def test_durable_order(self):
        self.assertEqual(self.post()['pages'],{})
        original=self.post('save')
        self.post('save',page=2,boxes=self.boxes[:1])
        s.init()
        self.assertEqual(self.post()['pages']['1'],original)
        self.assertEqual(self.post(digest=self.alt)['pages'],{})
        self.post('save',revision=1,boxes=self.boxes[::-1])
        self.assertEqual(self.post()['pages']['1']['boxes'],self.boxes[::-1])
        self.post('clear',revision=2)
        self.assertEqual(self.post()['pages']['1']['boxes'],[])
        self.assertEqual(self.post()['pages']['2']['boxes'],self.boxes[:1])
        with s.connect() as db:
            self.assertEqual(self.before,s.records(db))
        for row in self.before:
            self.assertEqual(s.digest(s.PDF/row['pdf']),row['digest'])

    def test_conflict(self):
        expected=self.post('save')
        self.post('clear',409)
        self.assertEqual(self.post()['pages']['1'],expected)
        self.post('clear',revision=1)
        self.post('save',409,revision=1)
        self.assertEqual(self.post()['pages']['1']['boxes'],[])

    def test_bounds(self):
        for boxes in [None,[],[[.3,.5,.1,.9]],[[0,0,.02,1]],[[0,0,1,1.2]],[[0,False,.9,1]],
                      [[1,2]],self.boxes*12]:
            self.post('save',400,boxes=boxes)
        for page in (0,3,True,'1'):
            self.post('save',400,page=page)
        self.post('save',400,digest=self.sha+'x')
        self.post('save',400,digest='')
        self.assertFalse(self.post()['pages'])
