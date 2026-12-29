"""Read-only, incremental discovery of PDFs in the user's Reference tree."""
import csv
import logging
import os
from pathlib import Path

from reader import storage as s

from reader.library.folders import walk


def relocated(source, root, path):
    """Resolve only byte-identical PDFs. Never remove paths outside the watched tree."""
    names = source.splitlines()
    missing = []
    for i, name in enumerate(names):
        old = Path(name)
        if old == path:
            names[i] = str(path)  # Windows case-only rename.
            return "\n".join(names), True
        if not old.is_absolute() or not old.is_relative_to(root):
            continue
        try:
            old.stat()
        except FileNotFoundError:
            missing.append(i)
        except OSError:
            continue  # Unavailable drive or directory, keep the original link.
    # Prefer the same filename for a move and the same parent for a rename.
    choices = ([i for i in missing if Path(names[i]).name.casefold() == path.name.casefold()],
               [i for i in missing if Path(names[i]).parent == path.parent], missing)
    for ids in choices:
        if len(ids) == 1:
            names[ids[0]] = str(path)
            return "\n".join(names), True
    return "\n".join([*names, str(path)]), False


def sync(root,by_folder=False):
    result = dict(papers=0, files=0, duplicates=0, moved=0, errors=[], warning="")
    if not root.is_dir():
        result["warning"] = f"无法访问 {root}，已保留现有文献。"
        return result
    with s.LOCK:
        with s.connect() as db:
            known = {str(Path(line)) for row in db.execute("SELECT source FROM papers")
                     for line in row[0].splitlines() if Path(line).is_absolute()}
            omitted = {r[0] for r in db.execute("SELECT digest FROM sync_excluded")}
            key = "last_scan:" + str(root)
            last = db.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
            previous = last[0] if last else ""
            start = s.now_stamp()
            before = {r[0] for r in db.execute("SELECT id FROM papers WHERE parent_id IS NULL")}

        def failed(err):
            logging.warning("Reference scan: %s", err)
            result["errors"].append(str(err.filename or root))

        incoming = []
        for path in walk(root,failed):
            if str(path) not in known:
                try:
                    incoming.append((s.created_at(path),path))
                except OSError as exc:
                    failed(exc)
        imported = []
        verified = {}
        if incoming and (Path(__file__).resolve().parents[1]/"resources"/"verified_dates.csv").is_file():
            with (Path(__file__).resolve().parents[1]/"resources"/"verified_dates.csv").open(encoding="utf-8-sig") as table:
                verified = {row["sha256"]: row["year"] for row in csv.DictReader(table)}
        for stamp, path in sorted(incoming):
            try:
                sha = s.digest(path)
                if sha in omitted:
                    continue
                with s.connect() as db:
                    existing = db.execute("""SELECT p.id,p.source FROM papers p LEFT JOIN pdf_sources v
                          ON p.digest=v.digest WHERE p.digest=? OR v.actual=? ORDER BY p.digest=? DESC LIMIT 1""",
                          (sha,sha,sha)).fetchone()
                    if existing:
                        sources, moved = relocated(existing["source"], root, path)
                        db.execute("UPDATE papers SET source=? WHERE id=?", (sources, existing["id"]))
                        from reader.library import changes
                        if sources!=existing['source']:
                            old=next((s for s in existing['source'].splitlines() if s not in sources.splitlines()),'')
                            actual=db.execute('SELECT digest FROM papers WHERE id=?',(existing['id'],)).fetchone()[0]
                            changes.add(db,actual,'move' if moved else 'duplicate',(old+' → ' if old else '')+str(path))
                        result["moved" if moved else "duplicates"] += 1
                        continue
                from reader.library.import_library import metadata
                title, journal = metadata(path, verified if sha in verified else {})
                from reader.library import online
                with s.connect() as db:
                    if online.attach_existing(db,path,sha,title or path.stem):
                        imported.append(sha)
                        result['files']+=1
                        continue
                # Moving within a volume can preserve a creation date older than the last scan.
                added = start if stamp <= previous or stamp > start else stamp
                parts = path.parent.relative_to(root).parts
                fallback = {"GWAS":"复杂性状 GWAS","Method":"统计遗传方法","Omics":"多组学与疾病"}.get(parts[0] if parts else "", "")
                group=(parts[0] if parts else root.name) if by_folder else None
                tags=', '.join(parts[1:]) if by_folder else ''
                _, created = s.import_pdf(path,title or path.stem,journal,fallback,tags,
                                          added_at=added,sha=sha,folder_class=group)
                result["files"] += int(created)
                if created:imported.append(sha)
            except Exception:
                logging.exception("Import failed: %s", path)
                result["errors"].append(path.name)

        with s.connect() as db:
            if result["files"]:
                s.catalog.group_files(db, existing=before)
                from reader.library import organizer
                organizer.synced(db,imported,start)
                from reader.library import inbox
                inbox.received(db,imported,start)
                from reader.library import changes
                changes.received(db,imported)
            after = db.execute("SELECT count(*) FROM papers WHERE parent_id IS NULL").fetchone()[0]
            result["papers"] = after - len(before)
            if not result["errors"]:
                db.execute("INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)", (key, start))
        if result["files"] or result["duplicates"] or result["moved"]:
            try:
                s.backup("sync")
            except Exception:
                logging.exception("Backup after sync failed")
                result["warning"] = "新增文献已入库，同步后备份失败，请手动备份。"
        return result
