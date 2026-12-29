"""Local-only backup verification, isolated rehearsal and portable library archives."""
from datetime import datetime,date
import os
import json
import hashlib
from pathlib import Path
import re
import shutil
import sqlite3
from tempfile import TemporaryDirectory
import threading
from zipfile import ZipFile,BadZipFile,ZIP_STORED

from flask import request,jsonify
from reader import storage as s

guard=threading.Lock()

def folder():
    out=s.DATA/'migration'
    out.mkdir(exist_ok=True)
    return out

def register(app):
    @app.get('/api/vault')
    def vault_view():
        return jsonify(summary())

    @app.post('/api/vault/<op>')
    def vault_action(op):
        body=request.get_json()
        with s.connect() as db:
            s.check_epoch(db,body)
        if not guard.acquire(blocking=False):
            raise ValueError('正在检查备份，请稍后重试。')
        try:
            if op=='audit':
                audit()
            elif op=='pack':
                return jsonify(name=pack())
            elif op=='stage':
                return jsonify(**stage(body.get('name')))
            else:
                raise ValueError('未知操作。')
            return jsonify({**summary(),'busy':False})
        except (OSError,sqlite3.Error,BadZipFile):
            raise ValueError('操作未完成，请检查迁移包、文件权限或磁盘空间。') from None
        finally:
            guard.release()


def last_report():
    try:
        return json.loads((s.DATA/'backup-check.json').read_text(encoding='utf8'))
    except (OSError,ValueError):
        return {}


def summary():
    snaps=s.snapshots()
    latest=snaps[0]['name'] if snaps else ''
    second=s.second_drive()
    out=folder()
    return dict(latest=latest,mirror=bool(second and latest and (second/latest).is_file()),
                busy=guard.locked(),report=last_report(),directory=str(out),
                archives=[dict(name=p.name,size=p.stat().st_size) for p in
                          sorted(out.glob('*.zip'),reverse=True) if p.is_file() and not p.is_symlink()])


def inspect_db(db):
    if db.execute('PRAGMA integrity_check').fetchone()[0]!='ok':
        raise ValueError('SQLite 完整性检查未通过。')
    db.row_factory=sqlite3.Row
    if not s.epoch(db):
        raise ValueError('缺少文献库标识。')
    db.execute('SELECT id,title,version,read_date FROM papers LIMIT 1')
    tables={row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    for table in ('shots','extra_files'):
        if table in tables:
            for sha,data in db.execute('SELECT sha,content FROM '+table):
                if hashlib.sha256(data).hexdigest()!=sha:
                    raise ValueError('截图或其他附件校验不一致，请先检查历史备份。')
    return list(s.attachments(db))


def rehearsal(source,root):
    # Restore into a disposable database, run the same migrations and decode user data there.
    src=sqlite3.connect(source.resolve().as_uri()+'?mode=ro',uri=True)
    clone=sqlite3.connect(root/'trial.sqlite3')
    clone.row_factory=sqlite3.Row
    try:
        src.backup(clone)
        files=inspect_db(clone)
        with clone:
            s.catalog.migrate(clone)
            s.migrate_times(clone)
            for key, in clone.execute("SELECT payload FROM drafts UNION ALL SELECT outline FROM manuscripts"):
                json.loads(key)
            clone.execute("UPDATE meta SET value=lower(hex(randomblob(16))) WHERE key='epoch'")
        inspect_db(clone)
        return files,clone.execute('SELECT count(*) FROM papers WHERE parent_id IS NULL').fetchone()[0]
    finally:
        clone.close()
        src.close()


def valid_file(path,sha):
    try:
        return path.is_file() and s.digest(path)==sha
    except OSError:
        return False


def audit():
    snaps=s.snapshots()
    latest=snaps[0]['name'] if snaps else ''
    result=dict(when=s.now_stamp()[:19],name=latest,errors=[],live=False,trial=False,
                second=None,checked=0,missing=[],recovered=0)
    try:
        with s.connect() as db:
            files=inspect_db(db)
        result['live']=True
        for path,sha in files:
            result['checked']+=1
            if not valid_file(path,sha):
                result['missing'].append(path.name)
        if not latest:
            raise ValueError('尚无可演练的备份，请先手动备份。')
        with TemporaryDirectory(dir=s.DATA,prefix='verify-') as temp:
            source=s.BACKUPS/latest
            archived,count=rehearsal(source,Path(temp))
            result['recovered']=count
            hashes={sha for _,sha in archived}
            result['archived']=len(hashes)
            second=s.second_drive()
            if second:
                result['second']=valid_file(second/latest,s.digest(source))
            failed=0
            for sha in hashes:
                if not valid_file(s.OBJECTS/(sha+'.pdf'),sha):
                    failed+=1
                if second and not valid_file(second/'attachments'/(sha+'.pdf'),sha):
                    result['second']=False
            result['trial']=failed==0
            if failed:
                result['errors'].append(f'备份中有 {failed} 个 PDF 缺失或校验不一致。')
    except (OSError,sqlite3.Error,ValueError,TypeError,KeyError,IndexError) as e:
        result['errors'].append(str(e) if isinstance(e,ValueError) else '未能完成演练，请检查文件和可用磁盘空间。')
    tmp=s.DATA/'backup-check.part'
    tmp.write_text(json.dumps(result,ensure_ascii=False),encoding='utf8')
    os.replace(tmp,s.DATA/'backup-check.json')


def scheduled_check(latest):
    if not latest or not guard.acquire(blocking=False):
        return
    try:
        report=last_report()
        if report and (date.today()-date.fromisoformat(report['when'][:10])).days<7:
            return
        audit()
    except Exception:
        import logging
        logging.exception('Backup rehearsal incomplete')
    finally:
        guard.release()


def pack():
    # Snapshot first. Files in the object store are keyed by content, never by source path.
    name=s.backup('manual')
    src=s.BACKUPS/name
    db=sqlite3.connect(src.as_uri()+'?mode=ro',uri=True)
    try:
        digests=sorted({sha for _,sha in inspect_db(db)})
    finally:
        db.close()
    manifest=dict(format='ResearchReader/1',library=s.digest(src),pdf=digests)
    path=folder()/('科研文献管理-'+name[:22]+'.zip')
    partial=path.with_suffix('.part')
    try:
        with ZipFile(partial,'x',compression=ZIP_STORED,allowZip64=True) as z:
            z.writestr('manifest.json',json.dumps(manifest))
            z.write(src,'library.sqlite3')
            for sha in digests:
                z.write(s.OBJECTS/(sha+'.pdf'),'attachments/'+sha+'.pdf')
        with ZipFile(partial) as z:
            if z.testzip():
                raise ValueError('迁移包未通过验证。')
        os.replace(partial,path)
    finally:
        partial.unlink(missing_ok=True)
    return path.name


def stage(name):
    # Import into the snapshot store only. Replacing the live library is a separate action.
    if not isinstance(name,str) or name not in [x['name'] for x in summary()['archives']]:
        raise ValueError('请将本人导出的迁移包放入迁移目录。')
    package=folder()/name
    if package.resolve().parent!=folder().resolve():
        raise ValueError('迁移包路径错误。')
    with TemporaryDirectory(dir=s.DATA,prefix='transfer-') as temp,ZipFile(package) as archive:
        root=Path(temp)
        names=archive.namelist()
        if (len(names)!=len(set(names)) or 'manifest.json' not in names or
            archive.getinfo('manifest.json').file_size>32*1024**2 or
            any(m.compress_type!=ZIP_STORED or m.flag_bits&1 for m in archive.infolist())):
            raise ValueError('请选择原始未修改的文献库迁移包。')
        try:
            meta=json.loads(archive.read('manifest.json'))
            if meta['format']!='ResearchReader/1':
                raise ValueError('不支持此版本的迁移包。')
            hashes=set(meta['pdf'])
            if not all(isinstance(h,str) and re.fullmatch('[a-f0-9]{64}',h) for h in hashes):
                raise ValueError('迁移包附件清单无效。')
            checks={'attachments/'+sha+'.pdf':sha for sha in hashes}
            checks['library.sqlite3']=meta['library']
        except (KeyError,TypeError,ValueError):
            raise ValueError('迁移包清单无效。') from None
        if set(names)!=set(checks)|{'manifest.json'}:
            raise ValueError('迁移包中的文件与清单不一致。')
        if shutil.disk_usage(root).free<3*archive.getinfo('library.sqlite3').file_size+2*package.stat().st_size:
            needed=sum(archive.getinfo(k).file_size for k,v in checks.items()
                       if k=='library.sqlite3' or not (s.OBJECTS/(v+'.pdf')).exists())
            if shutil.disk_usage(root).free<needed*2+archive.getinfo('library.sqlite3').file_size:
                raise ValueError('磁盘空间不足，请先腾出迁移和校验空间。')
        def extract(member,target):
            with archive.open(member) as inp,target.open('wb') as out:
                shutil.copyfileobj(inp,out,1024**2)
            if s.digest(target)!=checks[member]:
                raise ValueError('迁移包校验不一致，已取消导入。')
        snap=root/'library.sqlite3'
        extract('library.sqlite3',snap)
        src=sqlite3.connect(snap.as_uri()+'?mode=ro&immutable=1',uri=True)
        try:
            src.execute('PRAGMA trusted_schema=OFF')
            schema="SELECT type,name,sql FROM sqlite_master WHERE type IN ('trigger','view') OR sql LIKE 'CREATE VIRTUAL TABLE%'"
            with s.connect() as db:
                if not set(src.execute(schema)).issubset(set(map(tuple,db.execute(schema)))):
                    raise ValueError('迁移包包含未知数据库结构，请使用同版本软件。')
            if {sha for _,sha in inspect_db(src)}!=hashes:
                raise ValueError('清单与文献库不匹配。')
        finally:
            src.close()
        _,count=rehearsal(snap,root)
        # Verify the complete payload before installing any attachment.
        for sha in hashes:
            extract('attachments/'+sha+'.pdf',root/(sha+'.pdf'))
        stamp=datetime.now().strftime('%Y%m%d-%H%M%S-%f')+'-transfer.sqlite3'
        for sha in hashes:
            s.copy_verified(root/(sha+'.pdf'),s.OBJECTS/(sha+'.pdf'),sha)
        os.replace(snap,s.BACKUPS/stamp)
        return dict(name=stamp,count=count,total=len(hashes))

