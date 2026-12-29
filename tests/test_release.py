"""Smoke tests for a clean installation. No access to a real library or the network."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import os
import subprocess
import sys
import unittest

from reader import storage as s,app
from reader.library import folders
from reader.pdf import scopefind
if not Path(__file__).with_name('test_engine.py').is_file():
    raise unittest.SkipTest("Only in the portable edition")
from test_engine import synthetic_pdf


class FreshAccount(unittest.TestCase):
    def test_reader_modules(self):
        client=app.app.test_client()
        for name in ('pdf.min.mjs','pdf.worker.min.mjs'):
            with self.subTest(module=name), client.get('/static/pdfjs/build/'+name,base_url=app.URL) as r:
                self.assertEqual(r.status_code,200)
                self.assertIn(r.mimetype,('application/javascript','text/javascript'))
                self.assertGreater(len(r.data),100000)

    def test_roundtrip(self):
        with TemporaryDirectory() as folder:
            root=Path(folder).resolve()
            data=root/'local'
            source=root/'papers'
            with patch.multiple(s,DATA=data,DB=data/'library.sqlite3',PDF=data/'pdf',
                                BACKUPS=data/'backups',OBJECTS=data/'backups/attachments',PENDING=data/'pending'), \
                    patch.dict(os.environ,{'READER_DATA':str(data),'READER_SECOND':str(root/'secondary')}):
                os.environ.pop('READER_REFERENCE',None)
                s.init()
                with s.connect() as db:
                    epoch=s.epoch(db)
                    self.assertFalse(s.records(db))
                    self.assertEqual(db.execute("SELECT value FROM meta WHERE key='online'").fetchone()[0],'0')
                client=app.app.test_client()
                with client.get('/',base_url=app.URL) as page:
                    self.assertEqual(page.status_code,200)
                self.assertTrue(client.get('/api/state',base_url=app.URL).json['folders']==dict(roots=[],skip=False))
                def send(op,**values):
                    r=client.post('/api/folders',json=dict(epoch=epoch,op=op,path=str(source),**values),
                                  headers={'Origin':app.URL,'X-Reader':'1'},base_url=app.URL)
                    self.assertEqual(r.status_code,200,r.get_data(as_text=True))
                    return r.json
                f=source/'方法'/'示例'/'Model_paper.pdf'
                f.parent.mkdir(parents=True)
                f.write_bytes(synthetic_pdf())
                f.with_name('Model_SoM.pdf').write_bytes(synthetic_pdf(90))
                self.assertEqual(send('preview')['count'],2)
                send('add',folders=True,count=2)
                self.assertEqual(folders.sync_all()['papers'],1)
                self.assertEqual(folders.sync_all()['files'],0)
                with s.connect() as db:
                    paper,=s.records(db)
                    self.assertEqual(paper['category'],'方法')
                    self.assertIn('示例',paper['tags'])
                    self.assertEqual(len(paper['files']),1)
                    s.write_paper(db,dict(epoch=epoch,version=paper['version'],status='已读',
                                         methods='示例阅读笔记'),paper['id'])
                    s.save_draft(db,'new',123,dict(title='新草稿'))
                subprocess.run([sys.executable,'-B','-m','reader.pdf.pdf_index',str(data),str(data/'search.sqlite3')],check=True)
                result=scopefind.unified(dict(epoch=epoch,paper=paper['id'],words=['Methods']))
                self.assertEqual(sum(f['readable'] for f in result['files']),2)
                self.assertEqual(sum(len(f['pages']) for f in result['files']),2)
                name=s.backup()
                s.mirror(name)
                self.assertEqual(s.digest(root/'secondary'/name),s.digest(s.BACKUPS/name))
                s.init()
                with s.connect() as db:
                    record,=s.records(db)
                    self.assertTrue(record['read_date'])
                    self.assertEqual(record['methods'],'示例阅读笔记')
                    self.assertEqual(db.execute("SELECT tick FROM drafts WHERE slot='new'").fetchone()[0],123)
                send('remove')
                self.assertTrue(f.exists())
