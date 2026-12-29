"""Local reading state and page labels are separate from articles and PDF content."""
from unittest import TestCase
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch
import pikepdf
from reader import storage as s,app
from reader.library import changes
from reader.workspace import trail, reading_log


class ReadingLog(TestCase):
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

    def test_review_only_through_snapshot(self):
        with s.connect() as db:
            changes.add(db,self.main,"version")
            changes.add(db,self.alt,"external")
            end=db.execute("select max(id) from file_changes").fetchone()[0]
            changes.add(db,self.alt,"version")
        url="/api/file-changes"
        res=self.client.post(url,base_url=app.URL,headers={'X-Reader':'1','Origin':app.URL},json=dict(epoch=self.epoch,review=end,kind="version")).get_json()
        self.assertEqual([r['reviewed'] for r in res['rows'][:3]],[0,1])
        res=self.client.post(url,base_url=app.URL,headers={'X-Reader':'1','Origin':app.URL},json=dict(epoch=self.epoch,review=end,one=True,unseen=True)).get_json()
        self.assertEqual(res['rows'][0]['id'],end+1)
        self.assertTrue(all(not row['reviewed'] for row in res['rows']))

    def test_epoch_style_and_bounds(self):
        name='journal:supp:methods'
        style=dict(continuous=True,columns=2,tone='cream',columnMode='auto',fitPage=False,portion=57,zoom=1.25)
        payload=dict(op='style',epoch=self.epoch,name=name,style=style)
        self.assertEqual(self.client.post('/api/reading-log',base_url=app.URL,headers={'X-Reader':'1','Origin':app.URL},json=payload).status_code,200)
        style['zoom']=8
        self.assertGreaterEqual(self.client.post('/api/reading-log',base_url=app.URL,headers={'X-Reader':'1','Origin':app.URL},json=payload).status_code,400)
        payload.update(epoch='outdated',remove=True)
        self.assertGreaterEqual(self.client.post('/api/reading-log',base_url=app.URL,headers={'X-Reader':'1','Origin':app.URL},json=payload).status_code,400)
        s.init()
        with s.connect() as db:self.assertEqual(reading_log.styles(db)[name]['zoom'],1.25)

    def test_preserve_revisits_and_legacy(self):
        with patch.object(s,"now_stamp",return_value="2026-01-02 14:55:00"),s.connect() as db:
            pid=db.execute("SELECT id FROM papers WHERE digest=?",(self.main,)).fetchone()[0]
            trail.record(db,pid,self.main,3,'read')
            db.execute("DELETE FROM reading_events")
            for page,dy in [(1,.01),(1,.04),(2,.2),(1,.05)]:
                trail.record(db,pid,self.main,page,'read',position=dict(dy=dy))
            rows=reading_log.replay(db,'2026-01-02')
            self.assertEqual([r['page'] for r in rows],[3,1,2,1])
            self.assertEqual(rows[1]['pos']['dy'],.04)
            self.assertFalse(rows[0]['id'])
            self.assertEqual(s.records(db),self.before)
            db.execute("UPDATE papers SET trashed='x' WHERE id=?",(pid,))
            self.assertFalse(reading_log.replay(db,'2026-01-02'))
