"""Local browsing aids and atomic changes to the current library selection."""
from datetime import date
from functools import lru_cache
import json
from pathlib import Path
import re
import threading

from flask import Response, jsonify, request
from reader.pdf import engine as pdfengine

from reader import storage as s
from reader.pdf.pdf_index import normal


render_lock = threading.Lock()


def tags(text):
    return list(dict.fromkeys(t.strip() for t in re.split(r'[,，、;；]',text) if t.strip()))


def batch(db, body):
    """Check every version and draft before touching any record in this batch."""
    db.execute("BEGIN IMMEDIATE")
    s.check_epoch(db, body)
    op, value = body.get("op"), body.get("value")
    if op not in ('tag-add','tag-remove','category','project','project-remove','status'):
        raise ValueError('请选择整理方式。')
    if not isinstance(value,str) or not value.strip() or len(value)>500 or '\n' in value:
        raise ValueError('请填写有效内容。')
    value=value.strip()
    if op.startswith('tag-') and not tags(value):
        raise ValueError('请填写标签。')
    if op=='status' and value not in s.STATES:
        raise ValueError('请选择有效的阅读状态。')
    if op in ('project','project-remove') and not db.execute('SELECT 1 FROM projects WHERE id=?',(value,)).fetchone():
        raise ValueError('该项目不存在，请刷新后重试。')
    items=body.get('items')
    if not isinstance(items,list) or not items:
        raise ValueError('请先选择文献。')
    rows={}
    for item in items:
        num=item.get('id')
        if type(num)!=int or num in rows:
            raise ValueError('请选择有效的文献编号。')
        row=db.execute("""SELECT id,category,tags,read_date,status,version FROM papers
                          WHERE parent_id IS NULL AND trashed='' AND id=?""",(num,)).fetchone()
        if not row or row['version']!=item.get('version'):
            raise s.Conflict(f'L{num:03d} 已更改，请刷新后重试。')
        draft=db.execute("SELECT payload FROM drafts WHERE slot=?",(str(num),)).fetchone()
        if draft and json.loads(draft[0]):
            raise s.Conflict(f'L{num:03d} 有未提交的草稿，请先保存或取消勾选。')
        rows[num]=dict(row)
    if op=='status' and value in s.STATES[:2] and any(row['read_date'] for row in rows.values()):
        if body.get('clearDates') is not True:
            raise ValueError('此操作会清除所选文献的阅读日期，需要再次确认。')

    count=0
    for num,row in rows.items():
        values={}
        if op in ('project','project-remove'):
            sql='INSERT OR IGNORE INTO links(paper,project) VALUES(?,?)' if op=='project' else 'DELETE FROM links WHERE paper=? AND project=?'
            if db.execute(sql,(num,value)).rowcount:
                db.execute('UPDATE papers SET version=version+1 WHERE id=?',(num,))
                count+=1
            continue
        if op=='status':
            values['status']=value
            values['read_date']=(row['read_date'] or date.today().isoformat()) if value in s.STATES[2:] else ''
        else:
            existing=tags(row['tags'])
            updated=existing[:]
            if op=='category':
                values['category']=value
                # Keep a pub collection and research direction accessible independently.
                old=row['category']
                if value!=old and old and (value.lower().startswith('pub ') or old.lower().startswith('pub ')):
                    if old not in updated:
                        updated.insert(0,old)
                if value!='学位论文':
                    updated=[x for x in updated if x!='学位论文']
            elif op=='tag-add':
                updated=list(dict.fromkeys(existing+tags(value)))
            else:
                exclude=set(tags(value))
                updated=[t for t in existing if t not in exclude]
            if updated!=existing:
                values['tags']=', '.join(updated)
        changes={k:v for k,v in values.items() if row[k]!=v}
        if changes:
            sql=','.join(k+'=?' for k in changes)
            db.execute(f'UPDATE papers SET {sql},version=version+1 WHERE id=?',(*changes.values(),num))
            count+=1
    return dict(changed=count,records=[r for r in s.records(db) if r['id'] in rows])


def excerpt(content):
    text=normal(content)
    # "GWAS summary statistics" in a paper title is not the start of an abstract.
    heading=re.search(r'(?im)^[ \t]*(?:abstract|summary|摘[ \t]*要)[ \t]*(?:$|[:：—.–])',content)
    if heading:
        text=normal(content[heading.start():])
    start=re.search(r'(?i)(?:\babstract\b|摘\s*要)\s*[:：—.–-]?\s*',text)
    if not start or heading:
        start=re.search(r'(?i)(?:\b(?:abstract|summary(?![ -]+(?:statistics?|data|results?|based)\b))\b|摘\s*要)\s*[:：—.–-]?\s*',text)
    if start:
        tail=text[start.end():]
        end=re.search(r'(?i)\b(?:key\s*words?|introduction|highlights)\b|关键词|引言',tail)
        paragraph=tail[:end.start()] if end else tail
        if len(paragraph)>20:
            return dict(label='PDF 摘要片段',text=paragraph[:2200].strip()+('…' if len(paragraph)>2200 else ''))
    return dict(label='PDF 首页文字',text=text[:900]+('…' if len(text)>900 else ''))


@lru_cache(maxsize=60)
def preview(path,digest,modified,kind):
    # Cache only a limited number of small in-memory previews. No file paths leave this process.
    with render_lock:
        try:
            with pdfengine.open(path) as doc:
                if not len(doc) or doc.needs_pass:
                    return None
                first=doc[0]
                if kind=='cover':
                    scale=min(3,400/max(first.rect.width,first.rect.height))
                    return first.get_pixmap(matrix=pdfengine.Matrix(scale,scale),alpha=False).tobytes('jpeg',jpg_quality=84)
                summary=excerpt(first.get_text())
                if summary['label']=='PDF 首页文字' and len(doc)>1:
                    page2=excerpt(doc[1].get_text())
                    if page2['label']!='PDF 首页文字':
                        summary=page2
                return summary
        except Exception:
            return None


def register(app):
    @app.get('/api/shelves')
    def shelf_counts():
        with s.connect() as db:
            return jsonify(epoch=s.epoch(db),
                marks=dict(db.execute('SELECT digest,count(*) FROM pdf_marks GROUP BY digest')),
                extras=dict(db.execute('SELECT paper,count(*) FROM extra_files GROUP BY paper')),
                positions=dict(db.execute('SELECT digest,tick FROM positions')))

    @app.post('/api/shelves/batch')
    def shelf_batch():
        with s.connect() as db:
            return jsonify(batch(db,request.get_json()))

    @app.get('/api/shelves/<int:num>/<kind>')
    def shelf_preview(num,kind):
        if kind not in ('abstract','cover'):
            raise ValueError('无效的预览。')
        with s.connect() as db:
            row=db.execute("""SELECT pdf,digest FROM papers WHERE id=? AND parent_id IS NULL AND trashed=''""",
                           (num,)).fetchone()
        result=None
        if row and row['pdf'] and Path(row['pdf']).name==row['pdf']:
            path=s.PDF/row['pdf']
            try:
                result=preview(path,row['digest'],path.stat().st_mtime_ns,kind)
            except OSError:
                pass
        if kind=='cover':
            return Response(result,mimetype='image/jpeg') if result else Response(status=204)
        return jsonify(result or dict(label='摘要',text=''))
