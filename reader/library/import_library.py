"""批量归档本地 PDF。只采集书目信息，不推断已读状态或阅读日期。"""
import argparse
import csv
import hashlib
import re
import sys
from itertools import groupby
from pathlib import Path

from reader.pdf import engine as pdfengine


def clean(value):
    value = re.sub(r'[\x00-\x08\u00ad\u200b\ufeff]', '', value or '')
    return ' '.join(value.split())


def paper_title(stem, title, spans):
    if re.search(r'_som$', stem, re.I):  # 补充材料不要冒用主文标题
        return stem
    title = clean(title)
    if 12 < len(title) <= 500 and not re.search(
            r'^(Microsoft Word|OP-|SpringerNature_|untitled)|\.(pptx?|docx?|pdf)$|_supp$| v\d+$', title, re.I):
        return title
    if re.search(r'[\u4e00-\u9fff]{10,}', stem):
        return stem
    # 从首页成组的大号字体中恢复标题，排除杂志名、页号、单字和作者行。
    candidates = []
    for size, lines in groupby(spans, key=lambda x: round(x[0], 1)):
        if size < 12:
            continue
        text = clean(' '.join(s for _, s in lines))
        text = re.sub(r'^(?:ARTICLE |[^\w]+)', '', text)
        if (30 <= len(text) <= 320 and re.match('[A-Za-z]', text)
                and not re.search(r'@|https?:|[<>]|, PhD|, MD', text)):
            candidates.append((size, text))
    if candidates:
        text = max(candidates, key=lambda pair: pair[0])[1]
        return re.sub(r'- (?=tion)', '', text).replace('- ', '-')
    return stem


def citation(subject, text):
    # 只采用卷期、正式引用或明确标注的发表/预印日期。跳过 DOI 内的年份和收稿日期。
    subject, text = clean(subject), clean(text)
    if subject.startswith('DOI: '):
        subject = subject.split(' ', 2)[-1].split('Abstract:')[0]
    journal = ''
    desc = re.match(r'^([A-Za-z. ]{2,80}?)(?:,| \d+[,\.])', subject)
    if desc and re.search(r'doi|(?:19|20)\d{2}', subject, re.I):
        journal = desc[1]
    if not journal:
        page = text.lower()
        for name in ('medRxiv preprint', 'bioRxiv preprint', 'Nature | Vol', 'Nature Communications|',
                     'Nature Communications Article in Press', 'Nature Genetics |', 'Nature Genetics VOLUME',
                     'The American Journal of Human Genetics', 'The Innovation Life', 'Vita |',
                     'JAMA Otolaryngol Head Neck Surg.', 'Briefings in Bioinformatics',
                     'Annu. Rev. Genom. Hum. Genet.', 'Genetics Selection Evolution',
                     'J. R. Statist. Soc. B', 'Twin Research and Human Genetics',
                     'Bioinformatics,', 'BIOINFORMATICS ORIGINAL PAPER', 'eLife', '中华流行病学杂志'):
            if name.lower() in page:
                journal = re.split(r'\s*\||,| Article in Press| VOLUME| ORIGINAL PAPER', name)[0]
                if journal == 'BIOINFORMATICS':
                    journal = 'Bioinformatics'
                break
    if not journal:
        return '', ''
    years = [
        (subject.split('doi:')[0], r'(?:\(|, |-|^Science |^Sci\. Adv\. )((?:19|20)\d{2})[),.]'),
        (text, r'\bvol(?:ume)?\.? \d+ [|][^|]{0,20}(?:[|][^|]{0,20})?\b((?:19|20)\d{2})\b'),
        (text, r'(?:[|]|Article citation ID:|Genome Biology)\s*\(((?:19|20)\d{2})\)'),
        (text, r'\b((?:19|20)\d{2}), (?:Cell|The American Journal of Human Genetics)\b'),
        (text, re.escape(journal) + r'(?:, \d+\(\d+\), | \(?|\s*)((?:19|20)\d{2})[年 ;.,)]'),
        (text, r'(?:Published(?: online)?|this version posted|Advance Access publication):? (?:on )?(?:\d{1,2} )?'
               r'(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z.]* (?:\d{1,2}, )?((?:19|20)\d{2})\b'),
    ]
    for source, pattern in years:
        m = re.search(pattern, source, re.I)
        if m:
            return journal, m[1]
    return journal, ''


def metadata(path, dates):
    with pdfengine.open(path) as doc:
        meta = doc.metadata or {}
        page = doc[0]
        info = page.get_text('dict', flags=pdfengine.TEXTFLAGS_TEXT)
        spans = [(s['size'], s['text']) for b in info['blocks']
                 for line in b.get('lines', []) for s in line['spans']]
        title = paper_title(path.stem.strip(), meta.get('title'), spans)
        journal, year = citation(meta.get('subject'), page.get_text())
    if dates and not year:
        with path.open('rb') as f:
            year = dates.get(hashlib.file_digest(f, 'sha256').hexdigest(), '')
    return title, ' '.join(filter(None, [journal, year]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('--dates', type=Path, help='可选 CSV，sha256 和 year 两列，用于已核实的图片版发表年份')
    args = parser.parse_args()
    root = args.root.resolve()
    if not root.is_dir():
        parser.error('请指定已有的文献目录')
    dates = {}
    if args.dates:
        with args.dates.open(encoding='utf-8-sig', newline='') as f:
            dates = {r['sha256']: r['year'] for r in csv.DictReader(f) if re.fullmatch(r'(19|20)\d{2}', r['year'])}

    paths = sorted(p for p in root.rglob('*') if p.is_file() and p.suffix.lower() == '.pdf')
    from reader.storage import init, import_pdf, backup, connect
    from reader.library.catalog import group_files
    init()
    added = skipped = failed = 0
    for n, path in enumerate(paths, 1):
        category = ' / '.join(path.parent.relative_to(root).parts)
        try:
            title, journal = metadata(path, dates)
        except Exception as exc:
            print(f'无法解析书目信息，使用文件名：{path} ({exc})', file=sys.stderr)
            title, journal = path.stem.strip(), ''
        try:
            number, created = import_pdf(path, title, journal, category, '')
            if created:
                added += 1
            else:
                skipped += 1
                print(f'已存在 L{number:03d}：{path.relative_to(root)}')
        except Exception as exc:
            failed += 1
            print(f'导入失败：{path} ({exc})', file=sys.stderr)
        if n % 25 == 0:
            print(f'已处理 {n}/{len(paths)}', flush=True)
    print(f'共 {len(paths)} 份 PDF，新增 {added}，已存在 {skipped}，失败 {failed}')
    if added:
        with connect() as db:
            group_files(db)
        print('导入后备份', backup('import'))
    return int(bool(failed))


if __name__ == '__main__':
    sys.exit(main())
