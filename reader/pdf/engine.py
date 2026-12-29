"""Read-only PDF operations for ResearchReader, implemented with PDFium and Pillow.

PDFium's native handles stay behind a process-wide lock. A document holds at most
one loaded native page. Extracted geometry uses the unrotated crop area's upper
left corner. The rotation transform maps it onto the PDF.js display canvas.
"""
from contextlib import closing
from dataclasses import dataclass
from io import BytesIO
from math import ceil, isfinite, floor
from threading import RLock
import unicodedata

import pypdfium2 as pdfium
import pypdfium2.raw as raw

_LOCK = RLock()
FileDataError = pdfium.PdfiumError
TEXT_PRESERVE_IMAGES = 1
TEXT_PRESERVE_LIGATURES = 2
TEXT_DEHYPHENATE = 4
TEXTFLAGS_TEXT = TEXTFLAGS_DICT = TEXTFLAGS_RAWDICT = TEXT_PRESERVE_LIGATURES


class _Settings:
    # The indexer asks for quiet output. PDFium uses error return codes.
    @staticmethod
    def mupdf_display_errors(value):
        pass

    mupdf_display_warnings = mupdf_display_errors


TOOLS = _Settings()


@dataclass(slots=True)
class Rect:
    x0: float
    y0: float
    x1: float
    y1: float

    def __init__(self, *args):
        self.x0, self.y0, self.x1, self.y1 = args[0] if len(args) == 1 else args

    def __iter__(self):
        return iter((self.x0, self.y0, self.x1, self.y1))

    @property
    def width(self):
        return max(0, self.x1 - self.x0)

    @property
    def height(self):
        return max(0, self.y1 - self.y0)

    @property
    def is_empty(self):
        return self.x0 >= self.x1 or self.y0 >= self.y1

    def __and__(self, b):
        return Rect(max(self.x0,b.x0), max(self.y0,b.y0), min(self.x1,b.x1), min(self.y1,b.y1))

    def __or__(self, b):
        return Rect(min(self.x0,b.x0), min(self.y0,b.y0), max(self.x1,b.x1), max(self.y1,b.y1))

    def include_rect(self, b):
        self.x0, self.y0, self.x1, self.y1 = self | b
        return self

    def __add__(self, delta):
        return Rect(*(a+b for a,b in zip(self,delta)))

    def __mul__(self, matrix):
        if not isinstance(matrix,pdfium.PdfMatrix):
            matrix = pdfium.PdfMatrix(*matrix)
        return Rect(matrix.on_rect(*self))


def Matrix(x, y):
    return pdfium.PdfMatrix(a=x, d=y)


def _rotation(angle, width, height):
    if angle == 90:
        return pdfium.PdfMatrix(0,1,-1,0,height,0)
    if angle == 180:
        return pdfium.PdfMatrix(-1,0,0,-1,width,height)
    if angle == 270:
        return pdfium.PdfMatrix(0,-1,1,0,0,width)
    return pdfium.PdfMatrix()


class _Image:
    def __init__(self, image):
        self.image = image
        self.width, self.height = image.size

    def tobytes(self, fmt, jpg_quality=90):
        out = BytesIO()
        if fmt.lower() in ('jpg','jpeg'):
            self.image.convert('RGB').save(out, 'JPEG', quality=jpg_quality)
        elif fmt.lower() == 'png':
            self.image.save(out, 'PNG')
        else:
            raise ValueError('不支持的图片格式')
        return out.getvalue()


def _bounds(boxes):
    left, top, right, bottom = zip(*boxes)
    return min(left), min(top), max(right), max(bottom)


def _ordered(lines, width):
    """Respect full-width headings and avoid interleaving side-by-side columns."""
    if len(lines) < 6:
        return lines
    result, left, right = [], [], []
    def flush():
        if len(left) >= 3 and len(right) >= 3:
            result.extend(left)
            result.extend(right)
        else:
            result.extend(sorted(left+right, key=lambda x:x['index']))
        left.clear()
        right.clear()

    for line in lines:
        l, _, r, _ = line['bbox']
        if l > width*.455:
            right.append(line)
        elif r < width*.535:
            left.append(line)
        else:
            flush()
            result.append(line)
    flush()
    return result


def _layout(lines, width, rotation):
    """Group consecutive characters by size, then adjacent lines by column."""
    rows = []
    for glyphs in lines:
        spans = []
        for text, box, size in glyphs:
            if spans and (size == spans[-1]['size'] or text == ' '):
                spans[-1]['chars'].append({'c': text, 'bbox': box})
            else:
                spans.append(dict(size=size, chars=[dict(c=text,bbox=box)]))
        if not spans:
            continue
        for sp in spans:
            sp['text'] = ''.join(c['c'] for c in sp['chars'])
            sp['bbox'] = _bounds(c['bbox'] for c in sp['chars'])
        base = max(spans, key=lambda s:len(s['text'].strip()))
        for sp in spans:
            raised = sp['bbox'][3] < base['bbox'][3] - .18*base['size']
            sp['flags'] = int(raised and sp['size'] < .92*base['size'])
        rows.append(dict(bbox=_bounds(s['bbox'] for s in spans), spans=spans, index=len(rows)))
    # PDFium can enumerate lines from the bottom up on a rotated landscape page.
    if rotation and sum(r['bbox'][2]-r['bbox'][0]>r['bbox'][3]-r['bbox'][1] for r in rows)>len(rows)/2:
        rows.sort(key=lambda r:(r['bbox'][1],r['bbox'][0]))
        for i,line in enumerate(rows):
            line['index'] = i
    blocks = []
    previous = None
    for line in _ordered(rows, width):
        box = line['bbox']
        together = False
        if previous:
            l,t,r,b = previous
            height = max(b-t, 1)
            together = (0 < box[1]-t < 1.55*height and abs(box[0]-l) < 2*height
                        and box[2] > l and box[0] < r and .7*height < box[3]-box[1] < 1.4*height)
        if not together:
            blocks.append(dict(type=0, bbox=box, lines=[]))
        block = blocks[-1]
        block['lines'].append(line)
        block['bbox'] = _bounds([block['bbox'],box])
        previous = box
        line.pop('index')
    return blocks


class _Text:
    def __init__(self, blocks):
        self.blocks = blocks

    def extractBLOCKS(self):
        result = []
        for i,b in enumerate(self.blocks):
            text = ''.join(''.join(s['text'] for s in line['spans'])+'\n' for line in b['lines'])
            result.append((*b['bbox'],text,i,0))
        return result

    def extractText(self):
        return ''.join(b[4] for b in self.extractBLOCKS())


class _Page:
    def __init__(self, doc, index):
        self.doc, self.number = doc, index
        self._layers = {}
        with _LOCK:
            page = doc._load(index)
            self.left, bottom, right, self.top = page.get_bbox()
            self.rotation = page.get_rotation()
            self.rect = Rect(0,0,*page.get_size())
        self.cropbox = Rect(0,0,right-self.left,self.top-bottom)
        if self.rect.is_empty or not all(map(isfinite,self.rect)):
            raise ValueError('无效的 PDF 页面尺寸。')
        self.rotation_matrix = _rotation(self.rotation,self.cropbox.width,self.cropbox.height)
        self.derotation_matrix = _rotation((-self.rotation)%360,self.rect.width,self.rect.height)

    def _box(self, bounds):
        left,bottom,right,top = bounds
        return left-self.left, self.top-top, right-self.left, self.top-bottom

    def _glyphs(self):
        # PDFium includes generated spaces and CR/LF inside the character array.
        rows, current = [], []
        with _LOCK, closing(self.doc._load(self.number).get_textpage()) as tp:
            chars = tp.count_chars()
            if chars > 500000:
                raise ValueError('此页文字过多，请直接查看 PDF。')
            area = raw.FS_RECTF()
            for i in range(chars):
                code = raw.FPDFText_GetUnicode(tp, i)
                if code in (10,13):
                    if current:
                        rows.append(current)
                        current = []
                    continue
                if not code or code>0x10ffff or 0xd800<=code<=0xdfff:
                    continue
                if not raw.FPDFText_GetLooseCharBox(tp,i,area):
                    continue
                box = self._box((area.left,area.bottom,area.right,area.top))
                if not all(map(isfinite,box)):
                    continue
                if box[2]<0 or box[3]<0 or box[0]>self.cropbox.width or box[1]>self.cropbox.height:
                    continue
                size = raw.FPDFText_GetFontSize(tp,i)
                if not isfinite(size) or size<=0:
                    size = max(box[3]-box[1],1)
                ch = chr(code)
                if current and box[0]-current[-1][1][2] > max(18,size*1.8):
                    rows.append(current)
                    current = []
                if ch.isspace():
                    if not current or current[-1][0]==' ':
                        continue
                    ch = ' '
                    # A generated space can have zero height or a missing box.
                    if box[3] <= box[1] or box[2] <= box[0]:
                        a,b,c,d = current[-1][1]
                        box = (c,b,c+.01,d)
                current.append((ch,box,round(size,2)))
        if current:
            rows.append(current)
        return rows

    def get_textpage(self, flags=TEXTFLAGS_TEXT):
        if flags not in self._layers:
            rows = self._glyphs()
            for n,row in enumerate(rows):
                if row[-1][0]==' ':
                    row.pop()
                if not row:
                    continue
                if flags & TEXT_DEHYPHENATE and n+1<len(rows) and row[-1][0] in ('-','\xad','‐'):
                    if len(row)>1 and row[-2][0].isalpha() and rows[n+1][0][0].isalpha():
                        row.pop()
                if not flags & TEXT_PRESERVE_LIGATURES:
                    for i,(c,box,size) in enumerate(row):
                        if '\ufb00'<=c<='\ufb06':
                            row[i]=(unicodedata.normalize('NFKC',c),box,size)
            self._layers[flags] = _Text(_layout(rows,self.cropbox.width,self.rotation))
        return self._layers[flags]

    def get_text(self, mode='text', *, flags=TEXTFLAGS_TEXT, textpage=None):
        layer = textpage or self.get_textpage(flags)
        if mode == 'text':
            return layer.extractText()
        if mode == 'blocks':
            return layer.extractBLOCKS()
        if mode in ('dict','rawdict'):
            return dict(width=self.cropbox.width,height=self.cropbox.height,blocks=layer.blocks)
        raise ValueError('不支持的文字读取格式')

    def get_textbox(self, area, textpage=None):
        # Use the same coordinates as the character map, even for rotated/cropped pages.
        parts = []
        for block in (textpage or self.get_textpage()).blocks:
            for line in block['lines']:
                if (area & Rect(line['bbox'])).is_empty:
                    continue
                text = []
                for span in line['spans']:
                    for char in span['chars']:
                        l,t,r,b = char['bbox']
                        if area.x0 <= (l+r)/2 <= area.x1 and area.y0 <= (t+b)/2 <= area.y1:
                            text.append(char['c'])
                if text:
                    parts.append(''.join(text))
        return '\n'.join(parts)

    def search_for(self, phrase):
        hits = []
        with _LOCK, closing(self.doc._load(self.number).get_textpage()) as tp:
            tp.count_rects()
            with closing(tp.search(phrase)) as cursor:
                while len(hits)<300 and (match:=cursor.get_next()):
                    for i in range(tp.count_rects(*match)):
                        hits.append(Rect(self._box(tp.get_rect(i))))
        return hits

    def get_bboxlog(self):
        types = {raw.FPDF_PAGEOBJ_IMAGE:'fill-image', raw.FPDF_PAGEOBJ_PATH:'fill-path',
                 raw.FPDF_PAGEOBJ_SHADING:'fill-shade'}
        result = []
        with _LOCK:
            for obj in self.doc._load(self.number).get_objects(filter=types):
                try:
                    box = obj.get_bounds()
                    parent = obj.container
                    while parent:
                        box = parent.get_matrix().on_rect(*box)
                        parent = parent.container
                    result.append((types[obj.type],self._box(box)))
                except FileDataError:
                    continue
        return result

    def get_pixmap(self, *, matrix, clip=None, alpha=False):
        scale = matrix.a
        box = self.rect if clip is None else self.rect & clip
        if box.is_empty or not isfinite(scale) or scale<=0 or scale!=matrix.d:
            raise ValueError('无效的页面范围。')
        width, height = ceil(self.rect.width*scale), ceil(self.rect.height*scale)
        l,t,r,b = floor(box.x0*scale),floor(box.y0*scale),ceil(box.x1*scale),ceil(box.y1*scale)
        if max(width,height)>2**30 or (r-l)*(b-t)>25000000:
            raise ValueError('页面预览尺寸过大。')
        # PDFium's crop distances run left, bottom, right, top, rounded up in pixels.
        margins = tuple(max(0,v-1e-6)/scale for v in (l,height-b,width-r,t))
        with _LOCK:
            page = self.doc._load(self.number)
            with closing(page.render(scale=scale,crop=margins)) as bitmap:
                return _Image(bitmap.to_pil().copy())


class _Document:
    def __init__(self, data):
        self._pdf = self._page = self._index = None
        self.needs_pass = False
        self.page_count = 0
        self.metadata = {}
        with _LOCK:
            try:
                self._pdf = pdfium.PdfDocument(data)
            except FileDataError as e:
                if e.err_code not in (raw.FPDF_ERR_PASSWORD,raw.FPDF_ERR_SECURITY):
                    raise
                self.needs_pass = True
                return
            try:
                self.page_count = len(self._pdf)
                self.metadata = {k.lower():v for k,v in self._pdf.get_metadata_dict().items()}
            except Exception:
                self.close()
                raise

    def _load(self,index):
        if self._pdf is None:
            raise ValueError('请先打开或解锁 PDF。')
        if self._index!=index:
            if self._page is not None:
                self._page.close()
            self._index = self._page = None
            self._page = self._pdf[index]
            self._index = index
        return self._page

    def get_toc(self):
        rows = []
        with _LOCK:
            if self._pdf is None:
                return rows
            for item in self._pdf.get_toc():
                dest = item.get_dest()
                index = dest.get_index() if dest else None
                if index is not None:
                    rows.append([item.level+1,item.get_title(),index+1])
        return rows

    def __len__(self):
        return self.page_count

    def __getitem__(self, i):
        if i<0:
            i+=self.page_count
        if not 0<=i<self.page_count:
            raise IndexError(i)
        return _Page(self,i)

    def __iter__(self):
        for i in range(self.page_count):
            yield self[i]

    def close(self):
        with _LOCK:
            if self._pdf is not None:
                self._pdf.close()
                self._pdf = self._page = self._index = None

    def __enter__(self):
        return self

    def __exit__(self,*args):
        self.close()


def open(path=None, *, stream=None, filetype='pdf'):
    if filetype!='pdf':
        raise ValueError('仅支持 PDF。')
    return _Document(bytes(stream) if stream is not None else path)
