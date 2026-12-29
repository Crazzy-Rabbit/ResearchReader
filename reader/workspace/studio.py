"""Local workspaces, page history and explicit source-file renaming."""
import json
import os
import re
from pathlib import Path

from flask import jsonify, request

from reader import storage as s
from reader.workspace import scenes
from reader.library import organizer


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS studio_spaces(
        id TEXT PRIMARY KEY, layout TEXT NOT NULL, stamp INTEGER NOT NULL)""")
    db.execute("""CREATE TABLE IF NOT EXISTS studio_visits(
        digest TEXT, page INTEGER, minute TEXT, seconds INTEGER,
        PRIMARY KEY(digest,minute,page))""")
    db.execute("CREATE TABLE IF NOT EXISTS studio_stars(paper INTEGER PRIMARY KEY, saved TEXT)")
    db.execute("""CREATE TRIGGER IF NOT EXISTS studio_star_updated AFTER UPDATE OF favorite ON papers
        WHEN OLD.favorite!=NEW.favorite BEGIN
          DELETE FROM studio_stars WHERE paper=NEW.id;
          INSERT INTO studio_stars SELECT NEW.id,datetime('now','localtime') WHERE NEW.favorite=1;
        END""")


def store(db,raw,stamp):
    space=json.loads(raw).get('space','')
    db.execute("""INSERT INTO studio_spaces VALUES(?,?,?)
        ON CONFLICT(id) DO UPDATE SET layout=excluded.layout,stamp=excluded.stamp
        WHERE excluded.stamp>studio_spaces.stamp""",(space,raw,stamp))


def switch(db,b):
    target=b.get('to','')
    if target and not re.fullmatch('[0-9a-f]{32}',target):
        raise ValueError('请选择有效的专题。')
    old=scenes.layout(b['layout'])
    stamp=int(scenes.number(b['stamp'],1,2**53-1))
    sid=json.loads(old).get('space','')
    if db.execute("SELECT 1 FROM studio_spaces WHERE id=? AND stamp>?",(sid,stamp)).fetchone():
        raise s.Conflict('该工作空间已在其他窗口更新。请刷新后切换。')
    store(db,old,stamp)
    row=db.execute('SELECT layout FROM studio_spaces WHERE id=?',(target,)).fetchone()
    saved=json.loads(row[0]) if row else None
    if target:
        group=db.execute('SELECT layout FROM folio_groups WHERE id=?',(target,)).fetchone()
        if not group:raise ValueError('专题已移除，请返回默认空间。')
        base=json.loads(group[0])
        if not saved or not saved['tabs'] or b.get('reset'):
            saved=base
        else:
            existing={t['key'] for t in saved['tabs']}
            known=set(saved.get('members',[]))
            additions=[t for t in base['tabs'] if t['key'] not in known|existing]
            if len(saved['tabs'])+len(additions)>250:
                raise ValueError('工作空间已满，请先关闭部分标签。')
            saved['tabs'].extend(additions)
        saved['members']=[t['key'] for t in base['tabs']]
    return jsonify(layout=saved or dict(tabs=[],current=''))


def timeline(db,digest):
    if not db.execute("SELECT 1 FROM papers WHERE digest=? AND trashed='' AND digest!=''",(digest,)).fetchone():
        raise ValueError('未找到当前文件。')
    events=[dict(row) for row in db.execute("""SELECT page,stamp,kind FROM reading_trail
              WHERE digest=? ORDER BY stamp DESC""",(digest,))]
    visits=[dict(row) for row in db.execute("""SELECT page,minute,seconds FROM studio_visits
              WHERE digest=? ORDER BY minute DESC""",(digest,))]
    totals=dict(db.execute("SELECT page,seconds FROM lens_dwell WHERE digest=?",(digest,)))
    marks=[dict(row,rects=json.loads(row['rects'])) for row in db.execute(
        'SELECT id,page,rects,quote,note FROM pdf_marks WHERE digest=? ORDER BY page,id',(digest,))]
    return jsonify(events=events,visits=visits,totals=totals,marks=marks)


def file_plan(db,items):
    organizer.checked(db,items)
    plan=[]
    targets=set()
    for item in items:
        num=item['id']
        row=db.execute('SELECT source,digest FROM papers WHERE id=?',(num,)).fetchone()
        paths=row['source'].splitlines()
        src=item.get('path','')
        if not src:continue
        if src not in paths or not row['digest'] or src.startswith(('\\\\','//')):
            raise ValueError('只能重命名文献已关联的本机 PDF。')
        old=Path(src)
        if (not old.is_absolute() or old.suffix.lower()!='.pdf' or not old.is_file()
                or old.is_symlink() or old.resolve()!=old or old.resolve().is_relative_to(s.DATA.resolve())
                or old.resolve().is_relative_to(s.ROOT.resolve())):
            raise ValueError(f'L{num:03d} 的原始 PDF 不可用或位于受保护目录。')
        name=item['nickname'].strip()
        if name.lower().endswith('.pdf'):name=name[:-4]
        if (not name or name.endswith(('.', ' ')) or re.search(r'[<>:"/\\|?*\x00-\x1f]',name)
                or Path(name+'.pdf').is_reserved() or len(name)>230):
            raise ValueError('请输入有效的文件名，不包含路径或特殊字符。')
        new=old.with_name(name+old.suffix)
        if old==new:continue
        if new in targets or os.path.lexists(new):
            raise ValueError('目标重名，未覆盖任何文件。请更换别名。')
        from reader.pdf.mark_sync import state as sync_status
        if s.digest(old) not in (row['digest'],sync_status(db,row['digest'])['actual']):raise ValueError('原始 PDF 内容已改变，请先同步。')
        paths[paths.index(src)]=str(new)
        targets.add(new)
        plan.append((old,new,'\n'.join(paths),num))
    return plan


def rename_files(b):
    moved=[]
    with s.LOCK:
        try:
            with s.connect() as db:
                db.execute('BEGIN IMMEDIATE')
                s.check_epoch(db,b)
                plan=file_plan(db,b['items'])
                preview=[[str(src),str(dst)] for src,dst,_,_ in plan]
                if b['op']=='preview':return jsonify(plan=preview)
                if b.get('confirm') is not True or b.get('plan')!=preview:
                    raise ValueError('请重新预览原文件名并确认。')
                changed=organizer.rename(db,b)
                for src,dst,paths,num in plan:
                    # On Windows rename fails if the destination already exists.
                    if os.path.lexists(dst):raise ValueError('目标文件已存在。')
                    src.rename(dst)
                    moved.append((src,dst))
                    db.execute('UPDATE papers SET source=?,version=version+? WHERE id=?',
                               (paths,int(num not in changed),num))
                    changed.add(num)
                return jsonify(
                    dict(organizer.preferences(db),records=[r for r in s.records(db) if r['id'] in changed]))
        except Exception as exc:
            failed=[]
            for src,dst in reversed(moved):
                try:
                    if os.path.lexists(src):raise FileExistsError
                    dst.rename(src)
                except OSError:failed.append(str(dst))
            if failed:raise ValueError('未能回退，请检查原目录中的 '+', '.join(failed)) from exc
            if isinstance(exc,OSError):raise ValueError('无法修改原件，已回退。请检查占用和目录权限。') from exc
            raise


def register(app):
    @app.post('/api/studio')
    def studio():
        b=request.get_json()
        op=b.get('op')
        if op in ('preview','rename'):return rename_files(b)
        with s.connect() as db:
            if op=='switch':db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            if op=='switch':return switch(db,b)
            if op=='history':return timeline(db,b['digest'])
            if op=='backlog':
                return jsonify(stars=dict(db.execute('SELECT paper,saved FROM studio_stars')),
                    last=dict(db.execute('SELECT paper,max(stamp) FROM reading_trail GROUP BY paper')),
                    decisions=dict(db.execute('SELECT paper,choice FROM folio_decisions')))
            raise ValueError('未知的阅读操作。')
