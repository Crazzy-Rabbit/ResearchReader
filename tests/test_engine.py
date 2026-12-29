"""Portable, offline PDFium checks. The fixture is built entirely in memory."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import importlib.util
from pathlib import Path
import tempfile
import unittest

from PIL import Image

if importlib.util.find_spec('pypdfium2'):
    from reader.pdf import engine as pdf
else:
    raise unittest.SkipTest('Install the PDFium runtime for PDF adapter checks.')


def synthetic_pdf(angle=0):
    operations = (b'BT /F1 16 Tf 32 252 Td (Methods) Tj ET\n'
                  b'BT /F1 12 Tf 32 220 Td (A study of populations.) Tj ET\n'
                  b'BT /F1 12 Tf 32 192 Td (Study 2) Tj ET\n'
                  b'0 0 1 rg 32 80 70 27 re f\n')
    objects = [
        b'<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R >>',
        b'<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 320] /CropBox [10 20 230 300] '
        b'/Rotate %d /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>' % angle,
        b'<< /Length %d >>\nstream\n' % len(operations) + operations + b'endstream',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        b'<< /Type /Outlines /Count 1 /First 7 0 R /Last 7 0 R >>',
        b'<< /Title (Methods) /Parent 6 0 R /Dest [3 0 R /Fit] >>',
        b'<< /Title (Local sample) /Author (Synthetic) >>',
    ]
    output = bytearray(b'%PDF-1.4\n')
    offsets = []
    for i,obj in enumerate(objects,1):
        offsets.append(len(output))
        output.extend(b'%d 0 obj\n' % i + obj + b'\nendobj\n')
    xref = len(output)
    output.extend(b'xref\n0 9\n0000000000 65535 f \n')
    for offset in offsets:
        output.extend(b'%010d 00000 n \n' % offset)
    output.extend(b'trailer\n<< /Size 9 /Root 1 0 R /Info 8 0 R >>\nstartxref\n%d\n' % xref)
    return bytes(output)+b'%%EOF\n'


class PdfEngineTests(unittest.TestCase):
    def test_text_and_metadata(self):
        with tempfile.TemporaryDirectory() as root:
            path=Path(root)/'资料.pdf'
            path.write_bytes(synthetic_pdf())
            with pdf.open(path) as doc:
                self.assertEqual(doc.metadata['title'],'Local sample')
                self.assertEqual(doc.get_toc(),[[1,'Methods',1]])
                self.assertEqual(len(doc),1)
                page=next(iter(doc))
                self.assertEqual(page.get_textpage().extractText(),page.get_text())
                self.assertIn('A study of populations.',page.get_text())
                first=page.get_text('rawdict')['blocks'][0]['lines'][0]['spans'][0]
                self.assertEqual(first['size'],16)
                self.assertEqual(''.join(item['c'] for item in first['chars']),'Methods')
                self.assertEqual(len(page.get_text('blocks')),3)
                hits=page.search_for('study')
                self.assertEqual(len(hits),2)
                self.assertEqual(page.get_textbox(hits[0]).strip(),'study')
                self.assertAlmostEqual(hits[0].y1,80,delta=4)
            path.unlink()
        with self.assertRaises(pdf.FileDataError):
            pdf.open(stream=b'not a document')

    def test_rotation_and_crop(self):
        for angle in [0,90,180,270]:
            with self.subTest(angle=angle),pdf.open(stream=synthetic_pdf(angle)) as doc:
                page=doc[0]
                self.assertEqual(page.rect.width,280 if angle%180 else 220)
                self.assertEqual(page.cropbox.width,220)
                box=pdf.Rect(24,196,84,215)
                visible=box*page.rotation_matrix
                self.assertEqual(visible*page.derotation_matrix,box)
                self.assertEqual(page.get_bboxlog()[0][0],'fill-path')
                raster=page.get_pixmap(matrix=pdf.Matrix(2,2),clip=visible)
                with Image.open(BytesIO(raster.tobytes('png'))) as img:
                    self.assertEqual(img.size,(2*visible.width,2*visible.height))
                    self.assertEqual(img.getpixel((5,5))[:3],(0,0,255))
                self.assertTrue(raster.tobytes('jpeg').startswith(b'\xff\xd8'))

    def test_concurrent_documents(self):
        def worker(n):
            with pdf.open(stream=synthetic_pdf(n%4*90)) as doc:
                p=doc[0]
                return len(p.search_for('Study')),len(p.get_text('blocks')),p.get_pixmap(matrix=pdf.Matrix(.5,.5)).width
        with ThreadPoolExecutor(max_workers=5) as pool:
            result=list(pool.map(worker,range(24)))
        self.assertEqual(result,[(2,3,110),(2,3,140)]*12)


if __name__=='__main__':
    unittest.main()
