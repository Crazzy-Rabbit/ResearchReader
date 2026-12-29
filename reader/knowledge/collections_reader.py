"""Local data resources and research evidence. Link existing papers and images by ID."""
from io import BytesIO
import json
import re
from flask import jsonify, request, send_file
from openpyxl import Workbook
from reader.services.exports import _sheet


SCHEMA = {
    'resources': {
        'name': '资源名称', 'release': '数据版本', 'type': '数据类型', 'ancestry': '祖源',
        'sample': '样本量', 'tissue': '组织', 'build': 'Genome build', 'access': '公开程度',
        'address': '数据下载地址', 'summary': 'Summary statistics 获取方式', 'path': '本地数据路径',
        'overlap': '潜在样本重叠', 'limits': '使用限制', 'notes': '备注'
    },
    'evidence': {
        'name': '科学问题或主题', 'claim': '主要证据', 'type': '证据类型',
        'judgment': '我的评价', 'notes': '我的理解'
    }
}


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS study_collections (
        id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, fields TEXT NOT NULL,
        sources TEXT NOT NULL, changed TEXT NOT NULL, version INTEGER DEFAULT 1,
        archived INTEGER DEFAULT 0)""")


def entries(db, kind):
    return [dict(id=r['id'], version=r['version'], fields=json.loads(r['fields']),
                 sources=json.loads(r['sources']), changed=r['changed'], archived=r['archived'])
            for r in db.execute('SELECT * FROM study_collections WHERE kind=? ORDER BY changed DESC,id DESC', (kind,))]


def write(db, kind, item, now):
    data = item['fields']
    fields = {k: data.get(k, '').strip() for k in SCHEMA[kind]}
    if not fields['name'] or (kind == 'evidence' and not fields['claim']):
        raise ValueError('请填写主题和主要证据' if kind == 'evidence' else '请填写资源名称')
    sources = []
    for link in item.get('sources', []):
        paper = int(link['paper'])
        if not db.execute('SELECT 1 FROM papers WHERE id=? AND parent_id IS NULL', (paper,)).fetchone():
            raise ValueError('关联文献不存在，请核对后重试')
        page = str(link.get('page') or '').strip()
        digest = link.get('digest') or ''
        if page and not re.fullmatch('[1-9][0-9]{0,6}', page):
            raise ValueError('请用正整数填写 PDF 页码')
        if digest and not re.fullmatch('[0-9a-f]{64}', digest):
            raise ValueError('无法识别 PDF 版本')
        shots = list(dict.fromkeys(link.get('shots', [])))
        for sha in shots:
            if not db.execute('SELECT 1 FROM shots WHERE sha=?', (sha,)).fetchone():
                raise ValueError('找不到关联的截图，请重新选择')
        sources.append(dict(paper=paper, page=int(page) if page else None, digest=digest, shots=shots))
    num = item.get('id')
    for r in entries(db, kind):
        if r['archived'] or r['id'] == num:
            continue
        prev = r['fields']
        if kind == 'resources':
            if all(fields[k].casefold() == prev[k].casefold() for k in ('name', 'release', 'type', 'ancestry', 'tissue')):
                raise ValueError('已收录同一资源，请打开原条目编辑或补充版本、祖源等区分信息')
        elif fields == prev and sources == r['sources']:
            raise ValueError('已保存相同证据，无需重复添加')
    values = (json.dumps(fields, ensure_ascii=False), json.dumps(sources), now, kind)
    if not num:
        return db.execute('INSERT INTO study_collections(fields,sources,changed,kind) VALUES(?,?,?,?)', values).lastrowid
    if not db.execute("""UPDATE study_collections SET fields=?,sources=?,changed=?,version=version+1
            WHERE kind=? AND id=? AND version=? AND archived=0""", (*values, num, item['version'])).rowcount:
        raise ValueError('其他窗口已更改此条目，请先复制修改再刷新')
    return num


def workbook(db, kind, rows):
    titles = {r['id']: f"L{r['id']:03d}　{r['title']}" + ('（回收站）' if r['trashed'] else '')
              for r in db.execute('SELECT id,title,trashed FROM papers WHERE parent_id IS NULL')}
    versions = {r['digest']: r['edition_name'] or r['kind'] or '正文'
                for r in db.execute("SELECT digest,edition_name,kind FROM papers WHERE digest!=''")}
    name = '数据资源库' if kind == 'resources' else '研究结论与证据库'
    columns = [('num','条目',10)] + [(k,v,44 if k in ('name','claim','notes','path','address','summary') else 24)
                                    for k,v in SCHEMA[kind].items()] + [('refs','文献来源',56)]
    values = []
    for r in rows:
        refs = []
        for src in r['sources']:
            line = [titles.get(src['paper'], '文献已移除')]
            if src['digest']:
                line.append(versions.get(src['digest'], '原版本不可用'))
            if src['page']:
                line.append(f"第 {src['page']} 页")
            if src['shots']:
                line.append(f"截图 {len(src['shots'])} 张")
            refs.append(' · '.join(line))
        parts = []
        for value in [r['fields'][k] for k in SCHEMA[kind]] + ['\n'.join(refs)]:
            clean = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]', ' ', value)
            parts.append([clean[i:i+15000] for i in range(0,len(clean),15000)] or [''])
        for i in range(max(map(len,parts))):
            values.append([str(r['id']) + (f'（续 {i}）' if i else '')] + [v[i] if i<len(v) else '' for v in parts])
    book = Workbook()
    book.remove(book.active)
    _sheet(book, name, columns, values)
    stream = BytesIO()
    book.save(stream)
    stream.seek(0)
    return send_file(stream, download_name=name+'.xlsx', as_attachment=True,
                     mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')


def register(app):
    from reader import storage as s

    @app.route('/api/collections/<kind>', methods=['GET','POST'])
    def collection_action(kind):
        if kind not in SCHEMA:
            raise ValueError('未找到对应的资料库')
        with s.connect() as db:
            if request.method == 'GET':
                return jsonify(items=entries(db, kind), labels=SCHEMA[kind], order=list(SCHEMA[kind]))
            body = request.get_json()
            s.check_epoch(db, body)
            op = body['op']
            if op == 'export':
                active = {r['id']: r for r in entries(db, kind) if not r['archived']}
                ids = list(dict.fromkeys(body['ids']))
                if not ids or any(i not in active for i in ids):
                    raise ValueError('请选择资料后导出，条目如有变更请先刷新')
                return workbook(db, kind, [active[i] for i in ids])
            db.execute('BEGIN IMMEDIATE')
            now = s.now_stamp()
            if op == 'save':
                return jsonify(id=write(db, kind, body['item'], now))
            if op in ('remove', 'recover'):
                removing = op == 'remove'
                if removing and body.get('confirm') != body['id']:
                    raise ValueError('请确认删除')
                if not db.execute("""UPDATE study_collections SET archived=?,changed=?,version=version+1
                        WHERE kind=? AND id=? AND version=? AND archived=?""",
                        (int(removing), now, kind, body['id'], body['version'], int(not removing))).rowcount:
                    raise ValueError('此条目已变更，请刷新')
                return jsonify(ok=True)
            raise ValueError('不支持的资料库操作')
