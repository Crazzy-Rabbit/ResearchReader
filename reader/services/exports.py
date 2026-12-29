"""科研文献管理的本地 Excel 和 Markdown 导出。"""
import re
from datetime import date, datetime
from io import BytesIO
from unicodedata import east_asian_width

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter


COLUMNS = [
    ("id", "文献编号", 13), ("read_date", "阅读日期", 16),
    ("alias", "PDF 别名", 30), ("title", "文章标题", 55), ("journal", "期刊及发表年份", 31),
    ("question", "科学问题", 40), ("methods", "数据与研究方法", 50),
    ("findings", "核心发现", 50), ("insight", "对我的研究有什么启发", 44),
    ("meeting", "组会汇报适合程度", 22),
    ("section", "板块", 23), ("category", "分类", 25), ("tags", "标签", 28),
    ("pdf", "正文 PDF", 40), ("supplements", "补充材料及其他版本", 40), ("origins", "原始来源", 45), ("added_at", "添加时间", 24),
    ("status","阅读状态",14), ("project_names","科研项目",36), ("starred","收藏",10), ("image_count","截图数",10),
    ("doi","DOI",32), ("pmid","PMID",15), ("pmcid","PMCID",17), ("authors","作者",38),
    ("pub_title","数据库题名",52), ("pub_journal","数据库期刊与年份",28),
    ("abstract","摘要",68), ("annotations","PDF 批注与标记",50), ("template_note","扩展笔记",50),
]


def _sheet(book, name, columns, rows):
    sheet = book.create_sheet(name)
    sheet.freeze_panes = "B2"
    sheet.sheet_view.showGridLines = False
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.print_title_rows = "1:1"
    for j, (_, _, width) in enumerate(columns, 1):
        sheet.column_dimensions[get_column_letter(j)].width = width

    head = Font(name="Microsoft YaHei UI", size=10, color="FFFFFF", bold=True)
    body = Font(name="Microsoft YaHei UI", size=10, color="223A3A")
    fills = [PatternFill("solid", fgColor=c) for c in ("17685E", "FFFFFF", "F0F6F5")]
    align = Alignment(vertical="top", horizontal="left", wrap_text=True)
    center = Alignment(vertical="center", horizontal="center", wrap_text=True)
    sheet.append([label for _, label, _ in columns])
    for values in rows:
        sheet.append(values)
    for i, row in enumerate(sheet, 1):
        lines = 1
        for cell, (key, _, width) in zip(row, columns):
            if isinstance(cell.value, str):
                # 用户文本即使以等号开头也只作为字符串存储。
                cell.data_type = "s"
                count = 0
                for line in cell.value.split("\n"):
                    length = sum(2 if east_asian_width(c) in "WF" else 1 for c in line)
                    count += 1 + length // (width - 3)
                lines = max(lines, count)
            elif isinstance(cell.value, date):
                cell.number_format = "yyyy-mm-dd hh:mm:ss" if key=="added_at" else "yyyy-mm-dd"
            cell.font = head if i == 1 else body
            cell.fill = fills[0 if i == 1 else 1 + i % 2]
            cell.alignment = center if i == 1 or key in {"id", "read_date", "meeting", "part"} else align
        sheet.row_dimensions[i].height = 31 if i == 1 else min(405, max(34, lines * 17 + 9))
    sheet.auto_filter.ref = sheet.dimensions


def excel(records):
    book = Workbook()
    book.remove(book.active)
    rows, long_text = [], []
    for record in records:
        code = f"L{record['id']:03d}"
        when = record.get("read_date")
        values = [code, date.fromisoformat(when) if when else "待确认"]
        for key, label, _ in COLUMNS[2:]:
            value = record.get(key) or ""
            if key == "added_at" and value:
                values.append(datetime.fromisoformat(value))
                continue
            # 以可见转义保留 XML 不允许的控制字符。
            value = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]",
                           lambda m: f"\\u{ord(m[0]):04x}", value)
            if len(value.encode("utf-16-le")) > 65534:
                # Excel 单元格上限为 32767，分段时也为非 BMP 字符预留空间。
                for start in range(0, len(value), 16000):
                    long_text.append([code, label, start // 16000 + 1, value[start:start + 16000]])
                value = "【全文见“长文本”工作表】\n" + value[:500] + "…"
            values.append(value)
        rows.append(values)
    _sheet(book, "文献阅读总表", COLUMNS, rows)
    if long_text:
        _sheet(book, "长文本", [("id", "文献编号", 13), ("field", "字段", 27),
                               ("part", "分段序号", 13), ("text", "内容（按序拼接）", 110)], long_text)
    stream = BytesIO()
    book.save(stream)
    return stream.getvalue()


def markdown(records):
    from reader.knowledge import writing
    notes = []
    for record in records:
        title = " ".join(record["title"].splitlines())
        lines = [f"# L{record['id']:03d} · {title}", "",
                 f"- **阅读日期**　{record.get('read_date') or '待确认'}"]
        for key, label, _ in COLUMNS[2:3] + COLUMNS[4:5] + COLUMNS[9:15] + COLUMNS[17:20] + COLUMNS[21:25]:
            if record.get(key):
                lines.append(f"- **{label}**　{record[key]}")
        for key, label, _ in COLUMNS[5:9]:
            shots = [im for im in record.get('images',[]) if im['field']==key and im.get('url')]
            if record.get(key) or shots:
                lines.extend(["", f"## {label}", "", writing.markdown(record[key],record.get("rich_notes",{}).get(key))])
                for im in shots:
                    lines.extend(['', '![笔记截图]('+im['url']+')'])
        if record.get('template_note'):
            lines.extend(['','## 扩展笔记','',record['template_note']])
        if record.get('annotations'):
            lines.extend(['','## PDF 批注与标记','',record['annotations']])
        notes.append("\n".join(lines))
    return "\n\n---\n\n".join(notes) + ("\n" if notes else "")
