"""Preview and explicitly confirm a move of one original, never the archived copy."""
import os
from pathlib import Path
import re
from flask import jsonify,request
from reader import storage as s
from reader.library import folders,watch
from reader.library.versions import local_file
from reader.pdf import mark_sync


def places():
    # Do not create folders or traverse hidden folders, reparse points or offline disks.
    for item in folders.config()['roots']:
        root=Path(item['path'])
        if not root.is_dir() or not local_file(root/'example.pdf') or root.resolve()!=root:
            continue
        for base,dirs,_ in os.walk(root):
            folder=Path(base)
            dirs[:]=sorted(d for d in dirs if not d.startswith('.') and not (folder/d).is_symlink()
                            and not (folder/d).is_junction() and (folder/d).resolve()!=s.DATA)
            yield folder


def context(db,b):
    s.check_epoch(db,b)
    f=mark_sync.owner(db,b.get('digest'))
    if not f or f['id']!=b.get('file'):raise s.Conflict('文件已变动，请刷新后重新选择。')
    root=f['parent_id'] or f['id']
    paper=s.paper(db,root)
    if root!=b.get('paper') or paper['version']!=b.get('version'):
        raise s.Conflict('文献已更新，请刷新后重试。')
    paths=f['source'].splitlines()
    i=b.get('index')
    if type(i) is not int or not 0<=i<len(paths) or paths[i]!=b.get('source'):
        raise s.Conflict('原始位置已变化，请重新打开文件夹。')
    return f,paths,i,root


def filename(value):
    if not isinstance(value,str):raise ValueError('请填写文件名。')
    value=re.sub(r'\.pdf$','',value.strip(),flags=re.I)
    if (not value or value.startswith('.') or value.endswith(('.',' ')) or len(value.encode('utf8'))>245
            or re.search(r'[\x00-\x1f<>:"/\\|?*]',value)
            or re.match(r'^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)',value,re.I)):
        raise ValueError('请使用有效的 PDF 文件名，不要包含路径、特殊符号或保留名称。')
    return value+'.pdf'


def move(src,dst):
    if os.path.lexists(dst):raise ValueError('目标文件已存在，不会覆盖。')
    if os.name=='nt':
        src.rename(dst)  # Windows refuses an existing destination.
    else:
        # POSIX rename replaces the destination. Reserve it atomically instead.
        os.link(src,dst,follow_symlinks=False)
        try:src.unlink()
        except OSError:
            dst.unlink()
            raise


def process(b):
    op=b.get('op')
    if op not in ('options','preview','apply'):raise ValueError('请选择整理方式。')
    moved=None
    with watch.index_lock,mark_sync.gate:
        try:
            with s.connect() as db:
                if op=='apply':db.execute('BEGIN IMMEDIATE')
                f,paths,i,root=context(db,b)
                src=Path(paths[i])
                alias_field='edition_name' if f['parent_id'] else 'nickname'
                alias=f[alias_field] or ''
                if op=='options':
                    dirs=list(places())
                    available=src.parent in dirs and local_file(src) and src.is_file()
                    return dict(alias=alias,folder=str(src.parent),name=src.name,
                                dirs=[str(p) for p in dirs] if available else [])
                new=b.get('alias','')
                if not isinstance(new,str) or len(new)>65 or any(ord(c)<32 for c in new):
                    raise ValueError('显示名称最多 65 个字，请使用单行文字。')
                new=new.strip()
                disk=b.get('disk') is True
                dst=src
                stamp=''
                if disk:
                    dirs=set(places())
                    parent=Path(b.get('folder') or '')
                    if parent not in dirs or src.parent not in dirs or not local_file(src) or not src.is_file():
                        raise ValueError('请选择同步目录内的本地文件和文件夹。')
                    dst=parent/filename(b.get('name'))
                    if not local_file(dst) or dst.parent.resolve()!=parent or dst==src:
                        raise ValueError('请选择不同的文件夹或新文件名。')
                    if src.stat().st_dev!=parent.stat().st_dev:
                        raise ValueError('只能在同一磁盘内移动。跨盘请先另行复制，再确认同步。')
                    if os.path.lexists(dst) or any(Path(raw)==dst for row in db.execute("SELECT source FROM papers")
                            for raw in row[0].splitlines() if Path(raw).is_absolute()):
                        raise ValueError('该路径已有文件或文献记录，请更换名称。')
                    known=mark_sync.state(db,f['digest'])
                    if known['error'] or s.digest(src) not in {known['actual'],f['digest']}:
                        raise s.Conflict('原文件有外部修改，请先同步并确认。')
                    stamp=mark_sync.stat(src)
                elif new==alias:
                    raise ValueError('请修改显示名称，或勾选同步调整原文件。')
                plan=dict(source=str(src),target=str(dst),alias=new,old=alias,stamp=stamp,disk=disk)
                if op=='preview':return dict(plan=plan)
                if b.get('confirm') is not True or plan!=b.get('plan'):
                    raise s.Conflict('预览已过期，请重新确认修改。')
                if disk:
                    move(src,dst)
                    moved=src,dst
                    paths[i]=str(dst)
                db.execute(f"UPDATE papers SET source=?,{alias_field}=?,version=version+1 WHERE id=?",
                           ('\n'.join(paths),new,f['id']))
                if root!=f['id']:db.execute('UPDATE papers SET version=version+1 WHERE id=?',(root,))
                from reader.library import changes
                if disk:changes.add(db,f['digest'],'move',str(src)+' → '+str(dst))
                updated=s.paper(db,root)
            watch.library_serial+=1
            watch.message='已更新原文件位置。' if disk else '已更新显示名称。'
            return dict(record=updated,disk=disk)
        except Exception as err:
            if moved:
                try:move(moved[1],moved[0])
                except (ValueError,OSError) as e:
                    raise ValueError('未能恢复原位置，文件仍在目标目录，请重新同步。') from e
            if isinstance(err,OSError):raise ValueError('无法移动文件，请核对权限、文件占用及路径长度。') from err
            raise


def register(app):
    @app.post('/api/file-arrange')
    def arrange():
        return jsonify(process(request.get_json()))
