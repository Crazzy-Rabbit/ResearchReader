"""Native PDF annotations and watch-folder integration with generated documents only."""
from pathlib import Path
import tempfile
from unittest import TestCase,SkipTest
from unittest.mock import patch
try:
    import pikepdf as p
except ImportError:
    raise SkipTest("Install the PDF markup dependencies")
from reader import storage as s,app
from reader.library import watch,folders
from reader.pdf import native,mark_sync


def make(path,text='Test annotation for Research Reader',rotation=0):
    with p.Pdf.new() as doc:
        page=doc.add_blank_page(page_size=(490,570))
        page.Rotate=rotation
        page.Resources=p.Dictionary(Font=p.Dictionary(F1=doc.make_indirect(
            p.Dictionary(Type=p.Name.Font,Subtype=p.Name.Type1,BaseFont=p.Name.Helvetica))))
        page.Contents=doc.make_stream(('BT /F1 16 Tf 49 451 Td ('+text+') Tj ET').encode())
        doc.save(path)


class Interchange(TestCase):
    def setUp(self):
        root=tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        base=Path(root.name).resolve()
        data=base/'library'
        swap=patch.multiple(s,DATA=data,PDF=data/'pdf',DB=data/'library.sqlite3',PENDING=data/'pending',
                            BACKUPS=data/'backups',OBJECTS=data/'backups/attachments')
        swap.start();self.addCleanup(swap.stop)
        self.sources=base/'资料'
        self.sources.mkdir()
        self.path=self.sources/'方法原文.pdf'
        make(self.path)
        s.init()
        folders.save(dict(roots=[dict(path=str(self.sources),folders=True)]))
        (s.DATA/'write-annotations').touch()
        folders.sync_all()
        self.client=app.app.test_client()
        with s.connect() as db:
            self.epoch=s.epoch(db)
            r,=s.records(db)
        self.sha=r['digest']
        self.archived=s.PDF/r['pdf']
        self.url='/api/annotations/'+str(r['id'])
        self.body=dict(digest=self.sha,page=1,style='highlight',tint='yellow',quote='Test annotation',
                       note='复核模型',rects=[[.10,.18,.40,.216]])
    def send(self,**k):
        r=self.client.post(self.url,base_url=app.URL,headers={'Origin':app.URL,'X-Reader':'1'},
                           json=dict(epoch=self.epoch,digest=self.sha,**{a:b for a,b in k.items() if a!='digest'}))
        self.assertEqual(r.status_code,200,r.get_data(as_text=True))
        return r.json
    def read(self):
        r=self.client.get(self.url,base_url=app.URL)
        self.assertEqual(r.status_code,200)
        return r.json
    def test_native_roundtrip(self):
        self.assertFalse(self.read())
        m,=self.send(**self.body)
        self.assertEqual(s.digest(self.archived),self.sha)
        self.assertNotEqual(s.digest(self.path),self.sha)
        self.assertEqual(len(native.marks(self.path)),1)
        with p.Pdf.open(self.path) as doc:
            a=doc.pages[0].Annots[0]
            self.assertEqual(a.Subtype,p.Name.Highlight)
            self.assertEqual(len(a.QuadPoints),8)
            self.assertEqual(str(a.Contents),'复核模型')
            self.assertTrue(a.AP.N.read_bytes())
        n,=self.send(**dict(m,tint='green',note='再看'))
        self.assertEqual(next(iter(native.marks(self.path).values()))['tint'],'green')
        self.assertFalse(self.send(**dict(n,delete=True)))
        self.assertFalse(native.marks(self.path))
        self.assertEqual(self.send(history='undo')[0]['note'],'再看')
        self.assertEqual(self.send(history='undo')[0]['note'],'复核模型')
        self.assertFalse(self.send(history='undo'))
        self.assertEqual(self.send(history='redo')[0]['quote'],'Test annotation')
        self.assertEqual(len(native.marks(self.path)),1)
        self.assertTrue(list((s.DATA/'annotation-backups'/self.sha[:24]).glob('*.pdf')))
        self.assertEqual(folders.sync_all()['files'],0)
        s.backup()
    def test_external(self):
        self.read()
        temp=self.sources/'external.tmp'
        with p.Pdf.open(self.path) as doc:
            pg=doc.pages[0]
            pg.Annots=p.Array([doc.make_indirect(p.Dictionary(Type=p.Name.Annot,Subtype=p.Name.Highlight,
               Rect=[49,447,200,465],QuadPoints=[49,465,200,465,49,447,200,447],
               C=[1,1,0],Contents='来自外部'))])
            doc.save(temp)
        temp.replace(self.path)
        m,=self.read()
        self.assertIn('Test',m['quote'])
        self.assertEqual(m['note'],'来自外部')
        with p.Pdf.open(self.path) as doc:
            a=doc.pages[0].Annots[0]
            a.Contents='外部重写'
            a.C=p.Array([.2,.62,1])
            doc.save(temp)
        temp.replace(self.path)
        n,=self.read()
        self.assertEqual((n['id'],n['tint'],n['note']),(m['id'],'blue','外部重写'))
        self.path.write_bytes(self.archived.read_bytes())
        self.assertFalse(self.read())
    def test_content_change(self):
        self.send(**self.body)
        make(self.path,'Full revision with new scientific content')
        with patch('reader.pdf.research.ensure_index'):
            watch.scan({},{},manual=True)
        with s.connect() as db:
            r,=s.records(db)
            self.assertEqual(r['digest'],self.sha)
            self.assertEqual(r['files'][0]['digest'],s.digest(self.path))
            self.assertEqual(r['files'][0]['kind'],'其他版本')
            self.assertEqual(db.execute('SELECT count(*) FROM pdf_marks').fetchone()[0],1)
    def test_failure_safe(self):
        with patch('reader.pdf.native.write',side_effect=PermissionError):
            self.send(**self.body)
        self.assertEqual(s.digest(self.path),self.sha)
        self.assertEqual(mark_sync.report(self.sha)['pending'],1)
        mark_sync.reconcile(self.sha)
        self.assertEqual(mark_sync.report(self.sha)['pending'],0)
        self.assertEqual(len(native.marks(self.path)),1)
    def test_conflict(self):
        self.read()
        with patch('reader.pdf.native.write',side_effect=PermissionError):
            self.send(**self.body)
        temp=self.sources/'outside.tmp'
        native.write(self.path,temp,{'outside':dict(self.body,tint='blue',rects=[[.5,.18,.8,.216]])})
        temp.replace(self.path)
        before=s.digest(self.path)
        mark_sync.reconcile(self.sha)
        self.assertIn('合并外部批注',mark_sync.report(self.sha)['error'])
        self.assertEqual(s.digest(self.path),before)
        mark_sync.reconcile(self.sha,force=True,merge=True)
        self.assertEqual(len(self.read()),2)
        self.assertEqual(len(native.marks(self.path)),2)
        self.assertEqual(mark_sync.report(self.sha)['pending'],0)
    def test_signed_pdf(self):
        temp=self.sources/'signed.tmp'
        with p.Pdf.open(self.path) as doc:
            doc.Root.Perms=p.Dictionary(DocMDP=p.Dictionary(Type=p.Name.Sig))
            doc.save(temp)
        temp.replace(self.path)
        before=s.digest(self.path)
        self.send(**self.body)
        self.assertEqual(s.digest(self.path),before)
        self.assertIn('签名',mark_sync.report(self.sha)['error'])
    def test_rotated(self):
        for i in (0,90,180,270):
            make(self.path,rotation=i)
            marked=self.sources/'marked.tmp'
            native.write(self.path,marked,{'my-id':self.body})
            self.assertEqual(native.marks(marked)['my-id']['rects'],self.body['rects'])
    def test_watch(self):
        known,unstable={},{}
        make(self.sources/'B.pdf','New paper in watched folder')
        with patch('reader.pdf.research.ensure_index'):
            watch.scan(known,unstable)
            watch.scan(known,unstable)
        with s.connect() as db:
            self.assertEqual(len(s.records(db)),2)
        self.path.unlink()
        watch.scan(known,unstable)
        self.assertTrue(self.archived.exists())
