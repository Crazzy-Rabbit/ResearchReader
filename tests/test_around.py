"""Synthetic article-to-attachment lookups use the installed local PDF engine."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import pikepdf as pdf
from reader import app, storage as s
from reader.pdf import around


def matches(text,kind='E',number='1',scope='main'):
    rows=[[(text,[.1,.2,.9,.22])]]
    return around.passages(rows,2,[.15,.4,.85,.5],kind,number,{scope},False)['hits']


class PassageCases(TestCase):
    def test_reference_boundaries(self):
        for text in ['Eq. (1) was derived here.','Equations (2), (1) and (3).','公式(1)中的变量。']:
            self.assertTrue(matches(text))
        for text in ['Eq. (10)','Equation (1.2)','Fig. 1','Eq. S1','Supplementary Eq. (1)','x = 1 (1)']:
            self.assertFalse(matches(text))
        self.assertTrue(matches('See Fig. 1a and Fig. 1b.','F'))
        self.assertTrue(matches('图1所示','F'))
        self.assertTrue(matches('Supplementary Table 1','T',scope='sup'))
        self.assertFalse(matches('Extended Data Fig. 1','F'))
        self.assertTrue(matches('Table S1','T',scope='sup'))
        self.assertFalse(matches('Figs. 10 and 11','F'))

    def test_columns_and_pages(self):
        rows=[[(t,[x,y,x+.36,y+.018]) for y in [.12,.24,.41] for x,t in
               [(.08,'Left column about independent measurements.'),(.56,'Right column with a different example.')]]]
        data=around.passages(rows,1,[.06,.22,.45,.28],'F','2',{'main'},True)
        self.assertEqual(len(data['before']),1)
        self.assertEqual(len(data['after']),1)
        self.assertTrue(data['before'][0]['text'].startswith('Left'))
        pages=[[(f'Actual text from page {i}.',[.08,.25,.9,.27])] for i in (1,2,3)]
        data=around.passages(pages,2,[.05,.23,.92,.29],'E','',{'main'},True)
        self.assertEqual(data['before'][0]['page'],1)
        self.assertEqual(data['after'][0]['page'],3)
        self.assertFalse(data['hits'])
        lines=[('We first define a weighted mean.',[.15,.2,.75,.22]),
               ('Y = X (1)',[.15,.23,.71,.25]),
               ('We then describe the uncertainty.',[.15,.26,.82,.28])]
        close=around.passages([lines],1,[.13,.221,.82,.259],'E','1',{'main'},True)
        self.assertEqual(close['before'][-1]['text'],lines[0][0])
        self.assertEqual(close['after'][0]['text'],lines[2][0])

    def test_local_file_scope(self):
        with TemporaryDirectory() as folder:
            root=Path(folder).resolve()
            dbdir=root/'db'
            with patch.multiple(s,DATA=dbdir,DB=dbdir/'library.sqlite3',PDF=dbdir/'pdf',
                                PENDING=dbdir/'pending',BACKUPS=dbdir/'backups',OBJECTS=dbdir/'backups/files'):
                s.init()
                for i in (1,2,3):
                    path=root/f'Model-{i}.pdf'
                    with pdf.Pdf.new() as doc:
                        page=doc.add_blank_page(page_size=(400,600))
                        page.Resources=pdf.Dictionary(Font=pdf.Dictionary(F1=doc.make_indirect(
                            pdf.Dictionary(Type=pdf.Name.Font,Subtype=pdf.Name.Type1,BaseFont=pdf.Name.Helvetica))))
                        page.Contents=doc.make_stream(f'BT /F1 12 Tf 44 450 Td (Figure 1 illustrates trial {i}.) Tj ET'.encode())
                        doc.save(path)
                    s.import_pdf(path,path.stem,'','','')
                with s.connect() as db:
                    db.execute("UPDATE papers SET kind='补充材料',parent_id=1 WHERE id=2")
                    main,supp,other=[x[0] for x in db.execute('SELECT digest FROM papers ORDER BY id')]
                    data=dict(epoch=s.epoch(db),digest=supp,source=main,page=1,rect=[.2,.61,.8,.67],kind='F',number='1')
                def request(**args):
                    return app.app.test_client().post('/api/around/1',base_url=app.URL,json={**data,**args},
                        headers={'X-Reader':'1','Origin':app.URL})
                res=request()
                self.assertEqual(res.status_code,200,res.data)
                self.assertIn('trial 2',res.json['hits'][0]['text'])
                self.assertFalse(res.json['before'])
                for item in [dict(digest=other),dict(source=other),dict(rect=[-1,0,2,1]),dict(number='.*'),dict(page=0),dict(kind='OTHER')]:
                    self.assertEqual(request(**item).status_code,400)
