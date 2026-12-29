"""SQLite, managed attachments, and local snapshots."""
from reader.library import catalog
import hashlib
import json
import os
import re
import shutil
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get("READER_DATA", ROOT / "data")).resolve()
DB = DATA / "library.sqlite3"
PDF = DATA / "pdf"
PENDING = DATA / "pending"
BACKUPS = DATA / "backups"
OBJECTS = BACKUPS / "attachments"
LOCK = threading.RLock()
FIELDS = "title journal question methods findings insight meeting category tags nickname".split()
RATINGS = {"meeting": ["推荐", "备选", "不适合", "未评价"]}


class Conflict(ValueError):
    def __init__(self, message, paper=None):
        super().__init__(message)
        self.paper = paper


@contextmanager
def connect():
    with LOCK:
        db = sqlite3.connect(DB, timeout=20)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()


def init():
    for folder in [PDF, PENDING, OBJECTS]:
        folder.mkdir(parents=True, exist_ok=True)
    with connect() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS papers (
          id INTEGER PRIMARY KEY AUTOINCREMENT, read_date TEXT NOT NULL DEFAULT '',
          title TEXT NOT NULL, journal TEXT DEFAULT '', question TEXT DEFAULT '',
          methods TEXT DEFAULT '', findings TEXT DEFAULT '', insight TEXT DEFAULT '',
          parent_id INTEGER, kind TEXT DEFAULT '', meeting TEXT DEFAULT '未评价',
          nickname TEXT NOT NULL DEFAULT '',
          category TEXT DEFAULT '', tags TEXT DEFAULT '', pdf TEXT DEFAULT '',
          source TEXT DEFAULT '', digest TEXT DEFAULT '', version INTEGER DEFAULT 1);
        CREATE UNIQUE INDEX IF NOT EXISTS content ON papers(digest) WHERE digest!='';
        CREATE TABLE IF NOT EXISTS drafts (
          slot TEXT PRIMARY KEY, tick INTEGER NOT NULL, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
        INSERT OR IGNORE INTO meta VALUES ('epoch',lower(hex(randomblob(16))));
        """)
        catalog.migrate(db)
        migrate_times(db)


def now_stamp():
    return datetime.now().isoformat(" ", timespec="microseconds")


def created_at(path):
    stat = path.stat()
    return datetime.fromtimestamp(getattr(stat, "st_birthtime", stat.st_ctime)).isoformat(" ", timespec="microseconds")


PROJECTS = []
STATES = ('未读','在读','已读','精读')


def migrate_times(db):
    from reader.pdf import annotations, research, figures
    from reader.library import online, publications
    from reader.knowledge import methods, collections_reader
    from reader.workspace import history_notes
    from reader.knowledge import manuscript, connections
    from reader.pdf import local_ocr
    research.init(db)
    collections_reader.init(db)
    figures.init(db)
    methods.init(db)
    publications.init(db)
    annotations.init(db)
    from reader.pdf import mark_sync
    mark_sync.init(db)
    from reader.library import linkdesk
    linkdesk.init(db)
    from reader.library import hierarchy
    hierarchy.init(db)
    from reader.pdf import lens
    lens.init(db)
    from reader.pdf import regions
    from reader.library import changes
    regions.init(db)
    changes.init(db)
    from reader.workspace import folio
    folio.init(db)
    from reader.workspace import topicqueue
    from reader.pdf import scopefind
    topicqueue.init(db)
    scopefind.init(db)
    from reader.workspace import studio
    studio.init(db)
    from reader.workspace import leafmarks
    leafmarks.init(db)
    from reader.workspace import focus
    focus.init(db)
    from reader.workspace import studyview
    from reader.library import triage
    studyview.init(db)
    triage.init(db)
    online.init(db)
    columns = {c[1] for c in db.execute("PRAGMA table_info(papers)")}
    for key, definition in [('status',"TEXT DEFAULT '未读'"), ('favorite','INTEGER DEFAULT 0'),
                            ('trashed',"TEXT DEFAULT ''"), ('images',"TEXT DEFAULT '[]'")]:
        if key not in columns:
            if not db.in_transaction:
                db.execute('BEGIN IMMEDIATE')
            db.execute(f"ALTER TABLE papers ADD COLUMN {key} {definition}")
            if key == 'status':
                db.execute("UPDATE papers SET status='已读' WHERE read_date!=''")
    db.execute('CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL)')
    db.executemany('INSERT OR IGNORE INTO projects VALUES(?,?)', enumerate(PROJECTS,1))
    db.execute('CREATE TABLE IF NOT EXISTS links(paper INTEGER, project INTEGER, PRIMARY KEY(paper,project))')
    db.execute('CREATE TABLE IF NOT EXISTS shots(sha TEXT PRIMARY KEY, mime TEXT, content BLOB)')
    db.execute('CREATE TABLE IF NOT EXISTS positions(digest TEXT PRIMARY KEY, page INTEGER, tick INTEGER)')
    db.execute("CREATE TABLE IF NOT EXISTS sync_excluded (digest TEXT PRIMARY KEY)")
    from reader.knowledge import matrix, reporting
    from reader.workspace import reading
    from reader.pdf import crossref
    from reader.knowledge import study
    reading.init(db)
    study.init(db)
    from reader.knowledge import insight, lexicon
    from reader.library import organizer
    from reader.pdf import atlas
    insight.init(db)
    lexicon.init(db)
    organizer.init(db)
    from reader.knowledge import topics, simlab
    topics.init(db)
    simlab.init(db)
    from reader.workspace import scenes, progress, pairpoints
    from reader.library import inbox
    from reader.workspace import trail
    trail.init(db)
    pairpoints.init(db)
    scenes.init(db)
    inbox.init(db)
    progress.init(db)
    atlas.init(db)
    crossref.init(db)
    from reader.pdf import equations
    equations.init(db)
    matrix.init(db)
    reporting.init(db)
    history_notes.init(db)
    manuscript.init(db)
    connections.init(db)
    local_ocr.init(db)
    if "added_at" in {c[1] for c in db.execute("PRAGMA table_info(papers)")}:
        return
    if not db.in_transaction:
        db.execute("BEGIN IMMEDIATE")
    db.execute("ALTER TABLE papers ADD COLUMN added_at TEXT NOT NULL DEFAULT ''")
    for r in db.execute("SELECT id,source,pdf,read_date FROM papers").fetchall():
        dates = []
        for line in r["source"].splitlines():
            path = Path(line)
            if path.is_absolute():
                try:
                    dates.append(created_at(path))
                except OSError:
                    pass
        if not dates and r["pdf"] and (PDF / r["pdf"]).is_file():
            dates.append(created_at(PDF / r["pdf"]))
        fallback = (r["read_date"]+" 00:00:00.000000") if r["read_date"] else ""
        db.execute("UPDATE papers SET added_at=? WHERE id=?", (min(dates, default=fallback), r["id"]))


def epoch(db):
    return db.execute("SELECT value FROM meta WHERE key='epoch'").fetchone()[0]


def check_epoch(db, body):
    if body.get("epoch") != epoch(db):
        raise Conflict("数据库已经恢复，请先复制当前笔记，然后刷新页面。")


def file_aliases(title, paths):
    # Keep the user's spelling and punctuation. Suppress repetitions of the paper title.
    norm = lambda text: re.sub(r"[\W_]+", "", text.casefold())
    names = []
    for line in paths:
        name = Path(line).stem.strip()
        if name and name not in names and norm(name) != norm(title):
            names.append(name)
    return names


def with_files(row, files, projects):
    r = dict(row)
    r['projects'] = [x[0] for x in projects]
    r['project_names'] = '、'.join(x[1] for x in projects)
    r['starred'] = '是' if r['favorite'] else ''
    r['template']=json.loads(r['template'] or '{}')
    r['rich_notes']=json.loads(r.get('rich_notes') or '{}')
    r['images'] = json.loads(r['images'])
    r['image_count'] = str(len(r['images'])) if r['images'] else ''
    r["files"] = [dict(f) for f in files]
    sources = [r["source"], *(f["source"] for f in files if f["kind"] == "其他版本")]
    names = file_aliases(r["title"], "\n".join(sources).splitlines())
    r["original_names"] = " · ".join(names)
    r["alias"] = r["nickname"] or r["original_names"]
    r["section"] = catalog.section(r)
    r["supplements"] = "\n".join(f["kind"] + " · " + f["pdf"] for f in files)
    r["origins"] = "\n".join(x for x in [r["source"], *(f["source"] for f in files)] if x)
    return r


FILE_QUERY = "SELECT parent_id,id,kind,pdf,source,category,digest,edition_name FROM papers WHERE parent_id IS NOT NULL"


LINKS = 'SELECT project,name,paper FROM links JOIN projects ON projects.id=links.project ORDER BY project'


def records(db, trash=False):
    projects = {}
    for link in db.execute(LINKS):
        projects.setdefault(link['paper'], []).append(link)
    files = {}
    for f in db.execute(FILE_QUERY):
        files.setdefault(f["parent_id"], []).append(f)
    rows = db.execute("SELECT * FROM papers WHERE parent_id IS NULL AND (trashed!='')=? ORDER BY added_at DESC, id DESC", (trash,))
    return [with_files(r, files.get(r["id"], []), projects.get(r["id"], [])) for r in rows]


def paper(db, num):
    found = db.execute("SELECT * FROM papers WHERE id=? AND parent_id IS NULL AND trashed=''", (num,)).fetchone()
    if not found:
        raise Conflict("记录不存在，可能已在其他窗口删除。请刷新。")
    return with_files(found, db.execute(FILE_QUERY + " AND parent_id=?", (num,)).fetchall(),
                      db.execute(LINKS.replace(" ORDER", " WHERE paper=? ORDER"), (num,)).fetchall())


def save_draft(db, slot, tick, payload):
    if slot != "new" and not slot.isdigit():
        raise ValueError("草稿编号无效")
    db.execute("""INSERT INTO drafts VALUES(?,?,?) ON CONFLICT(slot) DO UPDATE SET
               tick=excluded.tick,payload=excluded.payload WHERE excluded.tick>drafts.tick
               OR (excluded.tick=drafts.tick AND excluded.payload='{}')""",
               (slot, tick, json.dumps(payload, ensure_ascii=False)))


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def copy_verified(src, dst, sha):
    if dst.is_file() and digest(dst) == sha:
        return
    temp = dst.with_name(uuid.uuid4().hex + ".part")
    try:
        shutil.copyfile(src, temp)
        if digest(temp) != sha:
            raise ValueError("PDF 校验失败，未完成复制")
        os.replace(temp, dst)
    finally:
        temp.unlink(missing_ok=True)


def filename(num, row, sha):
    def clean(s, limit):
        s = re.sub(r'[\x00-\x1f<>:"/\\|?*]+', " ", s)
        return re.sub(r"\s+", " ", s).strip(" .,-_，。()（）·")[:limit]
    journal = row["journal"]
    year = re.search(r'(?<!\d)(?:18|19|20)\d{2}(?!\d)', journal)
    y = year[0] if year else "年份待补"
    j = clean(journal.replace(y, ""), 35) or "期刊待补"
    topic = clean(row["title"], 75) or "文献"
    return f"L{num:03d}_{y}_{j}_{topic}_{sha[:10]}.pdf"


def import_pdf(path, title, journal, category, tags, *, added_at=None, sha=None, folder_class=None):
    sha = sha or digest(path)
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        old = db.execute("SELECT * FROM papers WHERE digest=?", (sha,)).fetchone()
        if old:
            if str(path) not in old["source"].splitlines():
                labels = [t.strip() for t in old["tags"].split(",") if t.strip()]
                if category and category != old["category"] and category not in labels:
                    labels.append(category)
                db.execute("UPDATE papers SET tags=?,source=?,version=version+1 WHERE id=?",
                           (", ".join(labels), (old["source"]+"\n"+str(path)).strip(), old["id"]))
            return old["id"], False
        category, tags = catalog.classify(title, sha, str(path), category, tags)
        if folder_class:
            category=folder_class
        num = db.execute("""INSERT INTO papers(title,journal,category,tags,source,digest,added_at)
                            VALUES (?,?,?,?,?,?,?)""", (title, journal, category, tags, str(path), sha,
                                                        added_at or created_at(path))).lastrowid
        name = filename(num, dict(title=title, journal=journal), sha)
        copy_verified(path, PDF / name, sha)
        db.execute("UPDATE papers SET pdf=? WHERE id=?", (name, num))
        return num, True


def pending(sha):
    if not re.fullmatch("[a-f0-9]{64}", sha):
        raise ValueError("附件标识无效")
    return PENDING / (sha + ".pdf")


def normalize(s):
    return " ".join(s.casefold().split())


def write_paper(db, body, num=None):
    db.execute("BEGIN IMMEDIATE")
    check_epoch(db, body)
    old = paper(db, num) if num else {}
    if num and old["version"] != body.get("version"):
        raise Conflict("此文献已在其他窗口更改，请先复制笔记并重新打开。")
    row = {k: body.get(k, old.get(k, "未评价" if k in RATINGS else "")).strip() for k in FIELDS}
    if not row["title"]:
        raise ValueError("请填写文章标题")
    if any(row[k] not in choices for k, choices in RATINGS.items()):
        raise ValueError("评价选项无效")
    day = body.get("read_date", old.get("read_date", date.today().isoformat()))
    if day:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day) or date.fromisoformat(day) > date.today():
            raise ValueError("请使用有效的阅读日期，不能晚于今天")
    status = body.get('status', old.get('status', '已读'))
    if 'status' not in body and 'read_date' in body and bool(day)!=bool(old.get('read_date')):
        status = '已读' if day else '未读'
    if status not in STATES:
        raise ValueError('请选择阅读状态')
    row['status'] = status
    row["read_date"] = (day or date.today().isoformat()) if status in STATES[2:] else ''
    if 'rich_notes' in body:
        from reader.knowledge import writing
        rich=writing.clean_fields(body['rich_notes'],row,body.get('template') or {})
        row['rich_notes']=json.dumps(rich,ensure_ascii=False)
    if 'template' in body:
        template=body['template']
        if not isinstance(template,dict) or not isinstance(template.get('fields',{}),dict):
            raise ValueError('模板格式错误')
        row['template']=json.dumps(template,ensure_ascii=False)
    if 'images' in body:
        for shot in body['images']:
            if shot['field'] not in FIELDS[2:6] or not db.execute('SELECT 1 FROM shots WHERE sha=?',(shot['sha'],)).fetchone():
                raise ValueError('截图未保存，请重新粘贴')
        row['images'] = json.dumps(body['images'])
    sha = body.get("upload") or old.get("digest", "")
    if old.get('digest') and old['digest']!=sha:
        previous=old['digest']
        has_locations=db.execute("""SELECT 1 FROM pdf_marks WHERE digest=?
            UNION ALL SELECT 1 FROM figure_saves WHERE digest=?
            UNION ALL SELECT 1 FROM page_bookmarks WHERE digest=?
            UNION ALL SELECT 1 FROM outline_nodes WHERE digest=?
            UNION ALL SELECT 1 FROM atlas_notes WHERE digest=?
            UNION ALL SELECT 1 FROM xref_targets WHERE origin=? OR digest=?
            UNION ALL SELECT 1 FROM pair_points WHERE digest=? OR origin=? LIMIT 1""",(previous,)*9).fetchone()
        if has_locations or any(x.get('digest')==previous for x in old.get('images',[])):
            raise ValueError('原 PDF 有书签、批注、图表或定位记录。请移除待替换文件，保存笔记，再到「版本与附件」中添加其他版本，以保留原文定位。')
    if not num and not row["category"]:
        row["category"], row["tags"] = catalog.classify(row["title"], sha, tags=row["tags"])
    changed = normalize(row["title"]) != normalize(old.get("title", ""))
    for r in db.execute("SELECT id,title,digest,parent_id FROM papers"):
        if r["id"] == num:
            continue
        if (sha and sha == r["digest"]) or (changed and normalize(r["title"]) == normalize(row["title"])):
            existing = r["parent_id"] or r["id"]
            raise Conflict(f"已收录为 L{existing:03d}，可打开原记录补充笔记。", existing)
    if not num:
        num = db.execute("INSERT INTO papers(title,added_at) VALUES(?,?)", (row["title"],now_stamp())).lastrowid
    if sha:
        src = pending(sha) if body.get("upload") else PDF / old["pdf"]
        name = filename(num, row, sha)
        if name != old.get("pdf") or body.get("upload"):
            if not src.is_file():
                raise ValueError("找不到 PDF，请重新选择附件")
            copy_verified(src, PDF / name, sha)
        row.update(digest=sha, pdf=name)
        if body.get("upload"):
            if old.get("digest") and old["digest"] != sha:
                db.execute("INSERT OR IGNORE INTO sync_excluded VALUES(?)", (old["digest"],))
            row["source"] = body.get("upload_name", "")
    cols = ",".join(k+"=?" for k in row)
    db.execute(f"UPDATE papers SET {cols},version=version+1 WHERE id=?", (*row.values(), num))
    if 'projects' in body:
        db.execute('DELETE FROM links WHERE paper=?', (num,))
        for pid in body['projects']:
            if not db.execute('SELECT 1 FROM projects WHERE id=?', (pid,)).fetchone():
                raise ValueError('项目不存在')
            db.execute('INSERT OR IGNORE INTO links VALUES(?,?)',(num,pid))
    if "tick" in body:
        save_draft(db, str(num) if old else "new", int(body["tick"]), {})
    return paper(db, num)


def add_supplement(db, num, body):
    db.execute("BEGIN IMMEDIATE")
    check_epoch(db, body)
    parent = paper(db, num)
    sha = body["upload"]
    src = pending(sha)
    if db.execute("SELECT id FROM papers WHERE digest=?", (sha,)).fetchone():
        raise Conflict("这份 PDF 已在文献库中。")
    name = Path(body["upload_name"]).name
    kind='其他版本' if body.get('kind')=='其他版本' else '补充材料'
    dst = f"L{num:03d}_{kind}_{sha[:12]}.pdf"
    copy_verified(src, PDF / dst, sha)
    db.execute("""INSERT INTO papers(title,source,pdf,digest,parent_id,kind,category,added_at,edition_name)
                  VALUES (?,?,?,?,?,?,?,?,?)""", (name,name,dst,sha,num,kind,parent["category"],now_stamp(),str(body.get('edition_name','')).strip()[:65]))
    return paper(db, num)


def attachments(db):
    for r in db.execute("SELECT pdf,digest FROM papers WHERE digest!=''"):
        name = r["pdf"]
        if not name or Path(name).name != name or not name.lower().endswith(".pdf"):
            raise ValueError("备份中文件名无效")
        pending(r["digest"])
        yield PDF / name, r["digest"]
    for d in db.execute("SELECT payload FROM drafts"):
        sha = json.loads(d[0]).get("upload")
        if sha:
            yield pending(sha), sha


def backup(kind="manual"):
    name = datetime.now().strftime("%Y%m%d-%H%M%S-%f") + "-" + kind + ".sqlite3"
    tmp = BACKUPS / (name + ".part")
    with connect() as db:
        for path, sha in attachments(db):
            dest = OBJECTS / (sha + ".pdf")
            if kind == "manual" or not dest.exists():
                if not path.is_file() and kind == "safety":
                    continue
                copy_verified(path, dest, sha)
        dst = sqlite3.connect(tmp)
        try:
            db.backup(dst)
        finally:
            dst.close()
        os.replace(tmp, BACKUPS / name)
    return name


def second_drive():
    if 'READER_SECOND' in os.environ:
        return Path(os.environ['READER_SECOND'])
    location=DATA/'secondary.txt'
    if location.exists():
        name=location.read_text(encoding='utf-8-sig').strip()
        if name and Path(name).is_absolute():
            return Path(name)


def open_folder(path):
    if os.name=='nt':
        os.startfile(path)
    else:
        import subprocess, sys
        subprocess.Popen(['/usr/bin/open' if sys.platform=='darwin' else 'xdg-open',str(path)])


def mirror(name, verify=False):
    target = second_drive()
    if not target:
        return
    dest = target / 'attachments'
    dest.mkdir(parents=True, exist_ok=True)
    snapshot = BACKUPS / name
    db = sqlite3.connect(snapshot.as_uri()+'?mode=ro',uri=True)
    db.row_factory = sqlite3.Row
    try:
        if db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
            raise ValueError('快照损坏')
        for _, sha in attachments(db):
            src = OBJECTS / (sha+'.pdf')
            out = dest / src.name
            if verify or not out.exists() or src.stat().st_size != out.stat().st_size:
                copy_verified(src, out, sha)
    finally:
        db.close()
    copy_verified(snapshot, target / name, digest(snapshot))


def snapshots():
    return [{"name": p.name, "size": p.stat().st_size}
            for p in sorted(BACKUPS.glob("*.sqlite3"), reverse=True)]


def restore(name):
    if name not in {s["name"] for s in snapshots()}:
        raise ValueError("找不到所选备份")
    with LOCK:
        snap = sqlite3.connect((BACKUPS / name).as_uri()+"?mode=ro", uri=True)
        snap.row_factory = sqlite3.Row
        try:
            if snap.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ValueError("数据库备份校验失败")
            epoch(snap)
            snap.execute("SELECT id,version,title,read_date FROM papers LIMIT 1")
            files = list(attachments(snap))
            repairs = []
            for path, sha in files:
                if path.is_file() and digest(path) == sha:
                    continue
                blob = OBJECTS / (sha + ".pdf")
                if not blob.is_file() or digest(blob) != sha:
                    raise ValueError("缺少可恢复的附件，已取消恢复：" + path.name)
                repairs.append((blob, path, sha))
            safety = backup("safety")
            for args in repairs:
                copy_verified(*args)
            with connect() as db:
                snap.backup(db)
                catalog.migrate(db)
                migrate_times(db)
                db.execute("UPDATE meta SET value=lower(hex(randomblob(16))) WHERE key='epoch'")
            return safety
        finally:
            snap.close()
