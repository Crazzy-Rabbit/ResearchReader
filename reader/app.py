"""Local-only HTTP interface. All writes require a same-origin request."""
import json
import base64
import mimetypes
import hashlib
import sqlite3
mimetypes.add_type('application/javascript','.mjs')
mimetypes.add_type('application/wasm','.wasm')
import logging
import os
import time
import threading
import uuid
from datetime import date
from io import BytesIO
from pathlib import Path

from flask import Flask, jsonify, request, send_file
from werkzeug.exceptions import HTTPException

from reader import storage as s
from reader.services import exports
from reader.library import folders
from reader.pdf import annotations
from reader.library import online
from reader.pdf import research, figures
from reader.knowledge import methods, collections_reader
from reader.library import publications
from reader.workspace import history_notes
from reader.knowledge import manuscript, connections
from reader.pdf import local_ocr

PORT = int(os.environ.get("READER_PORT", "47823"))
HOST = f"127.0.0.1:{PORT}"
URL = "http://" + HOST
app = Flask(__name__, static_folder=str(s.ROOT / "static"), static_url_path="/static")
annotations.register(app)
from reader.pdf import mark_sync
mark_sync.register(app)
from reader.library import watch
watch.register(app)
folders.register(app)
from reader.library import linkdesk
linkdesk.register(app)
from reader.library import hierarchy
hierarchy.register(app)
from reader.workspace import readingplus
from reader.pdf import relocate
readingplus.register(app)
from reader.pdf import lens
lens.register(app)
from reader.pdf import regions, around
from reader.workspace import reading_log
from reader.library import changes
regions.register(app)
around.register(app)
reading_log.register(app)
changes.register(app)
from reader.workspace import folio
folio.register(app)
from reader.workspace import topicqueue
from reader.pdf import scopefind
topicqueue.register(app)
scopefind.register(app)
from reader.workspace import studio
studio.register(app)
from reader.workspace import leafmarks
leafmarks.register(app)
from reader.workspace import focus
from reader.services import reader_ask
focus.register(app)
from reader.workspace import topicmap, studyview
from reader.library import triage
topicmap.register(app)
studyview.register(app)
triage.register(app)
reader_ask.register(app)
relocate.register(app)
online.register(app)
research.register(app)
methods.register(app)
publications.register(app)
collections_reader.register(app)
figures.register(app)
history_notes.register(app)
manuscript.register(app)
connections.register(app)
local_ocr.register(app)
from reader.knowledge import matrix, word_refs, reporting
from reader.pdf import tracing
from reader.services import vault
matrix.register(app)
word_refs.register(app)
reporting.register(app)
tracing.register(app)
vault.register(app)
from reader.workspace import reading
from reader.pdf import crossref
from reader.library import shelves
reading.register(app)
crossref.register(app)
from reader.knowledge import study
from reader.pdf import atlas
from reader.library import versions
study.register(app)
atlas.register(app)
versions.register(app)
from reader.knowledge import insight, lexicon
from reader.library import organizer
insight.register(app)
lexicon.register(app)
organizer.register(app)
from reader.knowledge import topics, simlab
topics.register(app)
simlab.register(app)
from reader.workspace import trail
from reader.library import filebridge,arrange
from reader.pdf import chaptertour
trail.register(app)
filebridge.register(app)
arrange.register(app)
chaptertour.register(app)
from reader.workspace import scenes, progress, pairpoints
from reader.library import inbox
from reader.pdf import equations, versiondiff
equations.register(app)
pairpoints.register(app)
versiondiff.register(app)
scenes.register(app)
inbox.register(app)
progress.register(app)
shelves.register(app)
app.config.update(MAX_CONTENT_LENGTH=1024**3)
last_seen = time.monotonic()
backup_error = ""
backup_wakeup = threading.Event()


@app.before_request
def local_only():
    global last_seen
    if (request.host != HOST or request.headers.get("Origin", URL) != URL
            or request.headers.get("Sec-Fetch-Site") == "cross-site"
            or (request.method == "POST" and request.headers.get("X-Reader") != "1")):
        return "仅限本机应用窗口访问", 403
    last_seen = time.monotonic()


@app.after_request
def secure(response):
    response.headers["Referrer-Policy"]="no-referrer"
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
        "worker-src 'self' blob:; img-src 'self' data: blob:; font-src 'self' blob: data:; "
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    return response


@app.errorhandler(Exception)
def failure(e):
    if isinstance(e, s.Conflict):
        return jsonify(error=str(e), paper=e.paper), 409
    if isinstance(e, ValueError):
        return jsonify(error=str(e)), 400
    if isinstance(e, HTTPException):
        return jsonify(error="附件超过 1 GB" if e.code == 413 else e.description), e.code
    logging.exception("Local application error")
    return jsonify(error="操作未完成，请检查磁盘空间、文件权限及 data/reader.log。"), 500


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/api/status")
def status():
    return jsonify(app="ResearchReader", today=date.today().isoformat(), warning=backup_error)


@app.post("/api/sync")
def sync_reference():
    report = folders.sync_all()
    if request.get_json(silent=True) and request.json.get("manual"):
        watch.reread=True
        watch.wakeup.set()
    if report["files"] or report["duplicates"] or report.get("moved"):
        backup_wakeup.set()
    online.start()
    research.ensure_index()
    return jsonify(report)


@app.get("/api/state")
def state():
    with s.connect() as db:
        drafts = {d["slot"]: {"tick": d["tick"], "data": json.loads(d["payload"])}
                  for d in db.execute("SELECT * FROM drafts")}
        return jsonify(today=date.today().isoformat(), records=s.records(db), trash=s.records(db,True),
                       editions=reading_log.styles(db), pending_changes=changes.count(db),
                       projects=[dict(r) for r in db.execute('SELECT * FROM projects ORDER BY id')],
                       reading=reading.state(db),positions=dict(db.execute('SELECT digest,page FROM positions')),
                       recent=[r[0] for r in db.execute("""SELECT coalesce(p.parent_id,p.id) FROM positions x
                         JOIN papers p ON p.digest=x.digest GROUP BY coalesce(p.parent_id,p.id)
                         ORDER BY max(x.tick) DESC LIMIT 25""")],
                       folders=folders.public(), second=str(s.second_drive() or ''), drafts=drafts, topics=s.catalog.TOPICS, sections=list(s.catalog.SECTIONS),
                       epoch=s.epoch(db), data=str(s.DATA), warning=backup_error)


@app.post("/api/draft")
def draft():
    body = request.get_json()
    slot = str(body["slot"])
    with s.connect() as db:
        s.check_epoch(db, body)
        if slot != "new":
            s.paper(db, int(slot))
        s.save_draft(db, slot, int(body["tick"]), body["data"])
        return jsonify(saved=True)


@app.post("/api/upload")
def upload():
    file = request.files["file"]
    if not file.filename.lower().endswith(".pdf") or b"%PDF-" not in file.stream.read(1024):
        raise ValueError("请选择有效的 PDF 文件")
    file.stream.seek(0)
    tmp = s.PENDING / (uuid.uuid4().hex + ".part")
    try:
        file.save(tmp)
        sha = s.digest(tmp)
        with s.connect() as db:
            found = db.execute("SELECT coalesce(parent_id,id) AS id FROM papers WHERE digest=?", (sha,)).fetchone()
            if found and str(found["id"]) != request.form.get("slot"):
                raise s.Conflict(f"这份 PDF 已收录为 L{found['id']:03d}。", found["id"])
            os.replace(tmp, s.pending(sha))
        return jsonify(upload=sha, upload_name=Path(file.filename).name)
    finally:
        tmp.unlink(missing_ok=True)


@app.post("/api/records")
@app.post("/api/records/<int:num>")
def save(num=None):
    with s.connect() as db:
        body=request.get_json()
        result=s.write_paper(db, body, num)
    if body.get('upload'):
        online.start()
        research.ensure_index()
    return jsonify(result)


@app.post("/api/supplements/<int:num>")
def supplement(num):
    with s.connect() as db:
        result=s.add_supplement(db, num, request.get_json())
    research.ensure_index()
    return jsonify(result)


@app.post("/api/delete/<int:num>")
def delete(num):
    body = request.get_json()
    with s.connect() as db:
        s.check_epoch(db, body)
        if body.get("confirm") != num or body.get("version") != s.paper(db, num)["version"]:
            raise s.Conflict("请重新打开记录确认删除。")
        db.execute("UPDATE papers SET trashed=? WHERE id=?", (s.now_stamp(), num))
    return jsonify(ok=True)


@app.post('/api/recover/<int:num>')
def recover(num):
    with s.connect() as db:
        s.check_epoch(db, request.get_json())
        db.execute("UPDATE papers SET trashed='' WHERE id=? AND parent_id IS NULL", (num,))
        return jsonify(s.paper(db,num))


@app.post('/api/star/<int:num>')
def favorite(num):
    body=request.get_json()
    with s.connect() as db:
        s.check_epoch(db, body)
        db.execute('UPDATE papers SET favorite=? WHERE id=?',(int(bool(body['favorite'])),num))
        return jsonify(s.paper(db,num))


@app.post('/api/project')
def project():
    body=request.get_json()
    name=body['name'].strip()
    if not name or len(name)>60:
        raise ValueError('请填写 1 至 60 个字的项目名')
    with s.connect() as db:
        s.check_epoch(db, body)
        try:
            if body.get('id'):
                db.execute('UPDATE projects SET name=? WHERE id=?',(name,body['id']))
            else:
                db.execute('INSERT INTO projects(name) VALUES(?)',(name,))
        except sqlite3.IntegrityError:
            raise ValueError('项目名称已存在')
        return jsonify([dict(r) for r in db.execute('SELECT * FROM projects ORDER BY id')])


@app.post('/api/project/<int:pid>/add')
def add_to_project(pid):
    body=request.get_json()
    with s.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        s.check_epoch(db,body)
        if not db.execute('SELECT 1 FROM projects WHERE id=?',(pid,)).fetchone():
            raise ValueError('项目不存在')
        for num in set(body['ids']):
            s.paper(db,num)
            if db.execute("SELECT 1 FROM drafts WHERE slot=? AND payload!='{}'",(str(num),)).fetchone():
                raise ValueError(f'L{num:03d} 有未保存的修改，请先保存草稿')
            if db.execute('INSERT OR IGNORE INTO links VALUES(?,?)',(num,pid)).rowcount:
                db.execute('UPDATE papers SET version=version+1 WHERE id=?',(num,))
    return jsonify(ok=True)


@app.post('/api/images')
def store_image():
    f=request.files['image']
    content=f.read(16*1024**2+1)
    if len(content)>16*1024**2:
        raise ValueError('单张截图不能超过 16 MB')
    mime = 'image/png' if content.startswith(b'\x89PNG\r\n\x1a\n') else 'image/jpeg' if content.startswith(b'\xff\xd8\xff') else ''
    if not mime:
        raise ValueError('请粘贴 PNG 或 JPEG 图片')
    sha=hashlib.sha256(content).hexdigest()
    with s.connect() as db:
        s.check_epoch(db, request.form)
        db.execute('INSERT OR IGNORE INTO shots VALUES(?,?,?)',(sha,mime,content))
    return jsonify(sha=sha)


@app.get('/api/images/<sha>')
def image(sha):
    with s.connect() as db:
        r=db.execute('SELECT mime,content FROM shots WHERE sha=?',(sha,)).fetchone()
        if not r:
            return '未找到图片',404
        return send_file(BytesIO(r[1]),mimetype=r[0])


@app.post('/api/position')
def position():
    body=request.get_json()
    with s.connect() as db:
        s.check_epoch(db,body)
        reading.position(db,body)
    return jsonify(ok=True)


@app.get("/api/pdf/<int:num>")
def pdf(num):
    with s.connect() as db:
        row = db.execute("SELECT pdf FROM papers WHERE id=?", (num,)).fetchone()
        name = row["pdf"] if row else ""
    if not name or Path(name).name != name or not (s.PDF / name).is_file():
        return "找不到 PDF，请从备份恢复或重新关联。", 404
    response=send_file(s.PDF / name, mimetype="application/pdf", conditional=True)
    response.headers['Accept-Ranges']='bytes'
    return response


@app.post("/api/export/<fmt>")
def export(fmt):
    ids = request.get_json().get("ids")
    with s.connect() as db:
        rows = s.records(db)
        lookup = {r['paper']:json.loads(r['data']) for r in db.execute("SELECT paper,data FROM bibliography WHERE data!='{}'")}
        marks = {}
        for m in db.execute("""SELECT coalesce(p.parent_id,p.id) AS num,p.kind,m.page,m.style,m.quote,m.note
                 FROM pdf_marks m JOIN papers p ON m.digest=p.digest ORDER BY p.id,m.page,m.id"""):
            label={'line':'画线','highlight':'高亮','underline':'下划线'}[m['style']]
            line=f"{m['kind'] or '正文'} · 第 {m['page']} 页 · {label}"
            marks.setdefault(m['num'],[]).append('　'.join(filter(None,[line,m['quote'],m['note']])))
        for r in rows:
            info=lookup.get(r['id'],{})
            for k in ('doi','pmid','authors','abstract','pmcid'):
                r[k]=info.get(k,'')
            r['template_note']=methods.template_text(r,rich=fmt=='md')
            r['pub_title']=info.get('title','')
            r['pub_journal']=' '.join(filter(None,[info.get('journal'),info.get('year')]))
            r['annotations']='\n'.join(marks.get(r['id'],[]))
    if ids is not None:
        by_id = {r["id"]: r for r in rows}
        rows = [by_id[i] for i in ids if i in by_id]
    if fmt == "xlsx":
        data = exports.excel(rows)
        mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    elif fmt == "md":
        with s.connect() as db:
            for row in rows:
                for shot in row['images']:
                    file=db.execute('SELECT mime,content FROM shots WHERE sha=?',(shot['sha'],)).fetchone()
                    if file:
                        shot['url']='data:'+file[0]+';base64,'+base64.b64encode(file[1]).decode('ascii')
        data = exports.markdown(rows).encode("utf-8")
        mime = "text/markdown"
    else:
        raise ValueError("不支持的文件格式")
    return send_file(BytesIO(data), mimetype=mime, as_attachment=True,
                     download_name=f"文献阅读记录-{date.today()}.{fmt}")


@app.get("/api/backups")
def backups():
    return jsonify(s.snapshots())


@app.post("/api/backup")
def backup():
    global backup_error
    name = s.backup()
    mirror_backup(name,True)
    return jsonify(name=name,warning=backup_error)


@app.post("/api/restore")
def restore():
    body = request.get_json()
    with s.LOCK:
        with s.connect() as db:
            s.check_epoch(db, body)
        safety=s.restore(body["name"])
    research.ensure_index()
    return jsonify(safety=safety)


@app.post("/api/folder/<name>")
def folder(name):
    paths = {"library": s.PDF, "backups": s.BACKUPS, "data": s.DATA}
    if s.second_drive() and s.second_drive().is_dir():
        paths['second']=s.second_drive()
    if name=="migration":
        paths["migration"]=vault.folder()
    if name not in paths:
        raise ValueError("目录无效")
    s.open_folder(paths[name])
    return jsonify(ok=True)


def mirror_backup(name,verify=False):
    global backup_error
    try:
        s.mirror(name,verify)
        backup_error = ""
    except Exception:
        logging.exception('Second disk backup failed')
        backup_error = '本地备份已完成，第二块硬盘备份失败。请检查备份盘空间和连接，程序会自动重试。'


def daily_backup():
    global backup_error
    while True:
        try:
            if not list(s.BACKUPS.glob(date.today().strftime("%Y%m%d") + "-*-auto.sqlite3")):
                s.backup("auto")
            latest=s.snapshots()[0]['name']
            mirror_backup(latest)
            vault.scheduled_check(latest)
        except Exception:
            backup_error = "自动备份失败，请检查磁盘和 PDF 附件并手动重试。"
            logging.exception("Daily backup failed")
        backup_wakeup.wait(300)
        backup_wakeup.clear()


if __name__ == "__main__":
    from waitress import serve
    s.init()
    serve(app, host="127.0.0.1", port=PORT, max_request_body_size=1024**3)
