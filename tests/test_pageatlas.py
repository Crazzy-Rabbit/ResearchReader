"""Local reading state and page labels are separate from articles and PDF content."""
from unittest import TestCase
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch
import pikepdf
from reader import storage as s,app


class PageAtlas(TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base=Path(temp.name).resolve()
        root=base/'db'
        ctx=patch.multiple(s,DATA=root,DB=root/'library.sqlite3',PDF=root/'pdf',PENDING=root/'pending',
                           BACKUPS=root/'backups',OBJECTS=root/'backups/attachments')
        ctx.start()
        self.addCleanup(ctx.stop)
        s.init()
        for i in [1,2]:
            pdf=base/('Doc%d.pdf'%i)
            with pikepdf.Pdf.new() as doc:
                for _ in range(3):doc.add_blank_page(page_size=(420,580+i))
                doc.save(pdf)
            s.import_pdf(pdf,'Doc%d'%i,'','','')
        with s.connect() as db:
            self.epoch=s.epoch(db)
            self.before=s.records(db)
            self.main,self.alt=[x['digest'] for x in self.before]
        self.client=app.app.test_client()

    def send(self,code=200,digest=None,**args):
        data=dict(op='atlas-save' if args else 'atlas',epoch=self.epoch,digest=digest or self.main)
        r=self.client.post('/api/lens',base_url=app.URL,headers={'X-Reader':'1','Origin':app.URL},
                           json={**data,**args})
        self.assertEqual(r.status_code,code,r.get_data(as_text=True))
        return r.json

    def test_printed(self):
        self.assertFalse(self.send()['ranges'])
        self.send(revision=0,page=1,end=2,label='1356')
        self.send(revision=1,page=3,end=3,label='S01')
        self.send(revision=2,page=2,state='deep')
        s.init()
        state=self.send()
        self.assertEqual(state['overrides'],{'2':'deep'})
        self.assertEqual([x['label'] for x in state['ranges']],['1356','S01'])
        self.assertFalse(self.send(digest=self.alt)['ranges'])
        self.assertEqual(self.send(revision=3,page=2,state='auto')['overrides'],{})
        self.assertEqual(len(self.send(revision=4,page=1,remove=True)['ranges']),1)
        with s.connect() as db:
            self.assertEqual(s.records(db),self.before)
            for row in self.before:self.assertEqual(s.digest(s.PDF/row['pdf']),row['digest'])

    def test_validation(self):
        for args in [dict(page=0,state='deep'),dict(page=1,state='bad'),dict(page=4,state='skim'),
                     dict(page=1,end=4,label='S1'),dict(page=3,end=2,label='1'),dict(page=1,end=2,label='<b>1')]:
            self.send(400,revision=0,**args)
        expected=self.send(revision=0,page=1,end=2,label='S1')
        self.send(409,revision=0,page=2,state='deep')
        self.send(400,revision=1,page=2,end=3,label='S6')
        self.assertEqual(self.send(),expected)
        updated=self.send(revision=1,replace=1,page=2,end=3,label='S2')
        self.assertEqual(updated['ranges'],[dict(page=2,end=3,label='S2')])
