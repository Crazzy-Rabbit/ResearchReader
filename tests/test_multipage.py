"""A cross-page drag must produce one local action and standard per-page PDF markup."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import pikepdf
from reader import storage as s, app
from reader.library import folders
from reader.pdf import native, mark_history


class CrossPage(TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root=Path(temp.name).resolve()
        base=root/'db'
        swap=patch.multiple(s,DATA=base,PDF=base/'pdf',DB=base/'library.sqlite3',PENDING=base/'pending',
                           BACKUPS=base/'backups',OBJECTS=base/'backups/attachments')
        swap.start()
        self.addCleanup(swap.stop)
        s.init()
        self.path=root/'library'/'Demo.pdf'
        self.path.parent.mkdir()
        with pikepdf.Pdf.new() as doc:
            for angle in (0,90,180):
                pg=doc.add_blank_page(page_size=(450,600))
                pg.Rotate=angle
            doc.save(self.path)
        folders.save(dict(roots=[dict(path=str(self.path.parent),folders=True)]))
        (s.DATA/'write-annotations').touch()
        folders.sync_all()
        with s.connect() as db:
            row,=s.records(db)
            self.payload=dict(epoch=s.epoch(db),digest=row['digest'])
            self.url='/api/annotations/'+str(row['id'])
            self.archive=s.PDF/row['pdf']
        self.parts=[dict(page=i,quote=f'Page {i}',rects=[[.12,.72,.71,.75]]) for i in (1,2,3)]
        self.body=dict(pages=self.parts,style='highlight',tint='green',note='同一段落')
        self.client=app.app.test_client()

    def send(self,expected=200,**params):
        res=self.client.post(self.url,base_url=app.URL,headers={'Origin':app.URL,'X-Reader':'1'},
                             json={**self.payload,**params})
        self.assertEqual(res.status_code,expected,res.get_data(as_text=True))
        return res.json

    def test_cross_page_roundtrip(self):
        rows=self.send(**self.body)
        self.assertEqual([m['quote'] for m in rows],['Page 1','Page 2','Page 3'])
        self.assertEqual([m['note'] for m in rows],['同一段落','',''])
        self.assertEqual(len(native.marks(self.path)),3)
        with s.connect() as db:
            self.assertEqual(len(mark_history.group(db,self.payload['digest'],False)),3)
        self.assertFalse(self.send(history='undo'))
        self.assertFalse(native.marks(self.path))
        restored=self.send(history='redo')
        self.assertEqual([m['id'] for m in restored],[m['id'] for m in rows])
        self.assertEqual(len(native.marks(self.path)),3)
        self.assertEqual(s.digest(self.archive),self.payload['digest'])

    def test_atomic_rejection(self):
        a,b,c=self.parts
        for bad in ([a], [a,a], [b,a], [a,dict(b,quote='')], [a,dict(b,rects=[[.7,.1,.6,.5]])],
                    [a,dict(b,digest='other')], [a,dict(c,page=4)]):
            self.send(400,**dict(self.body,pages=bad))
        for invalid in (dict(id=1),dict(history='undo'),dict(style='line')):
            self.send(400,**dict(self.body,**invalid))
        self.assertEqual(s.digest(self.path),self.payload['digest'])
        with s.connect() as db:
            for table in ('pdf_actions','pdf_marks','mark_history'):
                self.assertFalse(db.execute('SELECT count(*) FROM '+table).fetchone()[0])

    def test_single_and_cross_page(self):
        self.send(**dict(self.parts[1],style='underline',tint='blue'))
        self.send(**dict(self.body,style='underline',pages=self.parts[1:]))
        self.assertEqual(len(native.marks(self.path)),3)
        row,=self.send(history='undo')
        self.assertEqual((row['page'],row['tint']),(2,'blue'))
        self.assertFalse(self.send(history='undo'))
        self.assertEqual(len(self.send(history='redo')),1)
        self.assertEqual(len(self.send(history='redo')),3)
