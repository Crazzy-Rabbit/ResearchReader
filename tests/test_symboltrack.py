"""Only synthetic text and anchor locations, shared by source and portable builds."""
from unittest import TestCase
from unittest.mock import patch
from pathlib import Path
from reader.pdf import symboltrack as st


def rows(*lines):
    return [(t,[.10,i*.08,.85,i*.08+.04]) for i,t in enumerate(lines)]


class TestSymbolTrace(TestCase):
    def test_portable_reader(self):
        from tempfile import TemporaryDirectory
        import pikepdf as pdf
        with TemporaryDirectory() as tmp:
            path=Path(tmp)/'local-example.pdf'
            with pdf.Pdf.new() as doc:
                pg=doc.add_blank_page(page_size=(360,480))
                font=pdf.Dictionary(Type=pdf.Name.Font,Subtype=pdf.Name.Type1,BaseFont=pdf.Name.Helvetica)
                pg.Resources=pdf.Dictionary(Font=pdf.Dictionary(F1=doc.make_indirect(font)))
                pg.Contents=doc.make_stream(b'BT /F1 12 Tf 24 415 Td (X denotes the true value.) Tj '
                                            b'0 -50 Td (Y = X + E) Tj 0 -50 Td (Y = x + Y2) Tj ET')
                doc.save(path)
            hits=st.trace(path,'local-file','X',[])['items']
            self.assertEqual([x['kind'] for x in hits],['candidate','use'])
            self.assertTrue(hits[1]['formula'])
            for hit in hits:
                self.assertTrue(all(0<=x<=1 for x in hit['rect']))

    def test_scope(self):
        lines=rows('1 Methods','X is the reference value.','E = Y - X   (1)','X1 is a separate variable.',
                   'The term x has a different case.','Results','Z = 2 X + E  (S2)')
        result=st.find('X',[lines],[])['items']
        self.assertEqual([x['kind'] for x in result],['candidate','use','use'])
        self.assertEqual([x['number'] for x in result],['','1','S2'])
        self.assertEqual(result[0]['scope'],result[1]['scope'])
        self.assertNotEqual(result[1]['scope'],result[2]['scope'])
        self.assertEqual(result[-1]['section'],'Results')

    def test_local_meaning(self):
        pages=[rows('β denotes the coefficient.','T = β + ε'),rows('Let β represent the offset.','Y = β + X')]
        result=st.find('β',pages,[])['items']
        self.assertEqual([x['scope'] for x in result],[1,1,2,2])
        self.assertEqual(st.find('Β',pages,[])['items'],[])

    def test_manual_and_automatic(self):
        lines=rows('X is a random variable.','Z = 2 X')
        link=dict(page=1,quote='X represents the predictor.',rects=[lines[0][1]])
        result=st.find('X',[lines],[link])['items']
        self.assertEqual([x['kind'] for x in result],['confirmed','use'])
        self.assertIn('predictor',result[0]['after'])

    def test_labels_and_filters(self):
        lines=rows('Let N_eff be the effective number.','Value of Neff','Z = N_eff + N_eff')
        result=st.find('N_eff',[lines],[])['items']
        self.assertEqual(len(result),3)
        self.assertTrue(result[-1]['formula'])
        self.assertEqual(st.find('.*',[lines],[])['items'],[])
        with self.assertRaises(ValueError):st.find('',[lines],[])

    def test_scanned_definition_and_isolation(self):
        with patch.object(st.lens,'lines',return_value=[[]]):
            row=dict(page=1,digest='this',symbol='β',rects=[[.1,.1,.3,.2]],quote='Manual anchor')
            result=st.trace(Path(__file__),'this','β',[row,dict(row,digest='other',quote='Hidden')])
            self.assertEqual(len(result['items']),1)
            self.assertNotIn('Hidden',str(result))
            self.assertEqual(result['items'][0]['kind'],'confirmed')
