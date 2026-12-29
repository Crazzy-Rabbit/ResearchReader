"""Folder operations and the timeline use temporary files and a clean local database."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import pikepdf
from reader import storage as s, app
from reader.library import folders
from reader.pdf import native,mark_sync


class TestArrangeHistory(TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base=Path(tmp.name).resolve()
        root=base/'db'
        ctx=patch.multiple(s,DATA=root,DB=root/'library.sqlite3',PDF=root/'pdf',PENDING=root/'pending',
                           BACKUPS=root/'backups',OBJECTS=root/'backups/attachments')
        ctx.start()
        self.addCleanup(ctx.stop)
        s.init()
        folder=base/'Reference'
        folder.mkdir()
        self.dest=folder/'Methods'
        self.dest.mkdir()
        self.src=folder/'Demo.pdf'
        with pikepdf.Pdf.new() as doc:
            for _ in range(3):doc.add_blank_page(page_size=(420,580))
            doc.save(self.src)
        folders.save(dict(roots=[dict(path=str(folder),folders=True)]))
        folders.sync_all()
        with s.connect() as db:
            r,=s.records(db)
            self.base=dict(epoch=s.epoch(db),digest=r['digest'])
        self.meta=dict(paper=r['id'],file=r['id'],source=str(self.src),index=0,version=r['version'],
                       folder=str(self.dest),disk=True,name='Paper edited.pdf',alias='正文')
        self.client=app.app.test_client()
        self.ann='annotations/'+str(r['id'])
        self.part=dict(style='highlight',tint='blue',note='Check model',page=1,quote='First line',
                       rects=[[.2,.3,.43,.34]])

    def post(self,route,expect=200,**payload):
        r=self.client.post('/api/'+route,base_url=app.URL,headers={'X-Reader':'1','Origin':app.URL},
                           json={**self.base,**payload})
        self.assertEqual(r.status_code,expect,r.get_data(as_text=True))
        return r.json

    def stage(self,**kw):
        args={**self.meta,**kw}
        plan=self.post('file-arrange',op='preview',**args)['plan']
        return dict(op='apply',plan=plan,confirm=True,**args)

    def test_move_written_pdf(self):
        (s.DATA/'write-annotations').touch()
        self.post(self.ann,**self.part)
        sha=s.digest(self.src)
        result=self.post('file-arrange',**self.stage())
        path=self.dest/self.meta['name']
        self.assertEqual(s.digest(path),sha)
        self.assertFalse(self.src.exists())
        self.assertEqual(result['record']['source'],str(path))
        self.assertEqual(result['record']['alias'],'正文')
        self.assertEqual(folders.sync_all()['files'],0)
        self.post(self.ann,history='undo')
        self.assertFalse(native.marks(path))
        with s.connect() as db:self.assertEqual(len(s.records(db)),1)

    def test_preview_only_alias(self):
        args=self.stage(disk=False)
        self.assertTrue(self.src.is_file())
        self.post('file-arrange',409,**dict(args,confirm=False))
        self.post('file-arrange',**args)
        self.assertTrue(self.src.is_file())
        with s.connect() as db:self.assertEqual(s.records(db)[0]['nickname'],'正文')

    def test_guard(self):
        for kwargs in [dict(name='../test.pdf'),dict(name='NUL'),dict(folder=str(self.dest.parent.parent))]:
            self.post('file-arrange',400,op='preview',**{**self.meta,**kwargs})
        args=self.stage()
        path=self.dest/self.meta['name']
        path.write_bytes(b'Keep this')
        self.post('file-arrange',400,**args)
        self.assertEqual(path.read_bytes(),b'Keep this')
        self.assertTrue(self.src.is_file())

    def test_move_external(self):
        target=self.dest/'Renamed.pdf'
        self.src.rename(target)
        folders.sync_all()
        with s.connect() as db:
            r,=s.records(db)
            self.assertEqual(r['source'],str(target))
            self.assertEqual(r['digest'],self.base['digest'])

    def test_move_back_with_old_timestamp(self):
        from reader.library import watch
        target=self.dest/'Renamed.pdf'
        known={str(self.src):mark_sync.stat(self.src)}
        waiting={}
        with patch('reader.pdf.research.ensure_index'), patch.object(watch,'library_serial',0), patch.object(watch,'message',''):
            for old,new in [(self.src,target),(target,self.src),(self.src,target)]:
                old.rename(new)
                watch.scan(known,waiting)
                watch.scan(known,waiting)
                with s.connect() as db:
                    item,=s.records(db)
                    self.assertEqual(item['source'],str(new))
                    self.assertEqual(item['id'],self.meta['paper'])

    def test_history(self):
        (s.DATA/'write-annotations').touch()
        m,=self.post(self.ann,**self.part)
        m,=self.post(self.ann,**dict(m,note='Second note',tint='green'))
        self.post(self.ann,**dict(m,delete=True))
        s.init()
        history=self.post('pdf-sync',op='timeline')
        self.assertEqual([e['kind'] for e in history['items']],['删除','修改','新增'])
        old=history['items'][0]
        args=dict(op='restore',id=old['id'],latest=history['latest'],side='prior',confirm=True)
        self.post('pdf-sync',**args)
        self.assertEqual(next(iter(native.marks(self.src).values()))['note'],'Second note')
        self.post('pdf-sync',409,**args)
        self.assertFalse(self.post(self.ann,history='undo'))
        self.assertEqual(self.post(self.ann,history='redo')[0]['tint'],'green')

    def test_history_group(self):
        parts=[dict(page=n,rects=self.part['rects'],quote=str(n)) for n in [1,2,3]]
        self.post(self.ann,pages=parts,style='highlight',tint='blue')
        self.post(self.ann,history='undo')
        h=self.post('pdf-sync',op='timeline')
        self.assertEqual([e['count'] for e in h['items']],[3,3])
        self.post('pdf-sync',op='restore',id=h['items'][1]['id'],latest=h['latest'],side='saved',confirm=True)
        with s.connect() as db:self.assertEqual(db.execute('SELECT count(*) FROM pdf_marks').fetchone()[0],3)
        self.assertFalse(self.post(self.ann,history='undo'))

    def test_external_history(self):
        mark_sync.reconcile(self.base['digest'])
        stage=self.src.with_suffix('.part')
        native.write(self.src,stage,{'outside':self.part})
        stage.replace(self.src)
        mark_sync.reconcile(self.base['digest'])
        native.write(self.src,stage,{'outside':None})
        stage.replace(self.src)
        mark_sync.reconcile(self.base['digest'])
        h=self.post('pdf-sync',op='timeline')
        self.assertEqual([r['kind'] for r in h['items']],['外部删除','从 PDF 读入'])
