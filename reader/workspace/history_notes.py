"""Transactionally version reading notes and pair notes, without copying PDF or image bytes."""
from difflib import SequenceMatcher
import json
import time

from flask import jsonify, request
from reader import storage as s


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS note_versions (
        id INTEGER PRIMARY KEY, a INTEGER NOT NULL, b INTEGER NOT NULL,
        saved TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f','now','localtime')),
        kind TEXT NOT NULL, payload TEXT NOT NULL, restored_from INTEGER)""")
    db.execute("CREATE INDEX IF NOT EXISTS note_version_scope ON note_versions(a,b,id)")
    # Older installations add images late in the storage migration.
    if 'images' not in {r[1] for r in db.execute("PRAGMA table_info(papers)")}:
        db.execute("ALTER TABLE papers ADD COLUMN images TEXT DEFAULT '[]'")
    for table, a, b, names, nonempty, label in (
        ('papers', 'id', '0', ('question','methods','findings','insight','template','rich_notes','images'),
         "parent_id IS NULL AND (question!='' OR methods!='' OR findings!='' OR insight!='' OR template!='{}' OR images!='[]')",
         '保存笔记'),
        ('pair_notes', 'a', 'b', ('note','formatting'), "note!=''", '自动保存')
    ):
        # A zero second key denotes a single-paper note. Equal nonzero keys are supplement notes.
        def snapshot(prefix):
            parts = []
            for key in names:
                expr = prefix+key
                if key in ('images','formatting','template','rich_notes'):
                    expr = 'json('+expr+')'
                parts.extend([f"'{key}'",expr])
            return 'json_object('+','.join(parts)+')'

        keyb='0' if b=='0' else 'new.b'
        db.execute(f"""INSERT INTO note_versions(a,b,kind,payload)
                SELECT {a},{b},'升级时快照',{snapshot('')} FROM {table}
                WHERE {nonempty} AND NOT EXISTS (
                    SELECT 1 FROM note_versions v WHERE v.a={table}.{a} AND v.b={'0' if b=='0' else 'pair_notes.b'})""")
        condition="new.parent_id IS NULL AND " if table=='papers' else ''
        insert_when=("new.note!=''" if b!='0' else
                     "new.question!='' OR new.methods!='' OR new.findings!='' OR new.insight!='' "
                     "OR new.template!='{}' OR new.rich_notes!='{}' OR new.images!='[]'")
        db.execute(f"""CREATE TRIGGER IF NOT EXISTS track_insert_{table}
                AFTER INSERT ON {table} WHEN {condition}({insert_when})
                BEGIN
                  INSERT INTO note_versions(a,b,kind,payload) VALUES(new.{a},{keyb},'{label}',{snapshot('new.')});
                END""")
        db.execute(f"""CREATE TRIGGER IF NOT EXISTS track_update_{table}
                AFTER UPDATE OF {','.join(names)} ON {table}
                WHEN {condition}{snapshot('old.')} != {snapshot('new.')}
                BEGIN
                  INSERT INTO note_versions(a,b,kind,payload) VALUES(new.{a},{keyb},'{label}',{snapshot('new.')});
                END""")


def _diff(first,second):
    # Sequence matching is quadratic in pathological repeated strings.
    if len(first)+len(second)>4000:
        a,b=first.splitlines(True),second.splitlines(True)
        if len(a)+len(b)>4000:
            return [['remove',first],['add',second]]
    else:
        a,b=first,second
    result=[]
    for op,i,j,k,l in SequenceMatcher(None,a,b).get_opcodes():
        if op=='equal':
            result.append(['same',''.join(a[i:j])])
        else:
            if j>i:
                result.append(['remove',''.join(a[i:j])])
            if l>k:
                result.append(['add',''.join(b[k:l])])
    return result


def comparison(left,right):
    def fields(data):
        if 'note' in data:
            return {'note':data['note']}
        d={k:data.get(k) or '' for k in ('question','methods','findings','insight')}
        d.update({'t:'+k:v for k,v in data['template'].get('fields',{}).items()})
        return d
    one,two=fields(left),fields(right)
    return {key:_diff(one.get(key,''),two.get(key,'')) for key in one.keys()|two.keys()
            if one.get(key,'')!=two.get(key,'')}


def register(app):
    @app.route('/api/note-history/<int:first>/<int:second>',methods=['GET','POST'])
    def note_history(first,second):
        a,b=sorted((first,second)) if second else (first,0)
        with s.connect() as db:
            restoring=request.method=='POST'
            if restoring:
                db.execute('BEGIN IMMEDIATE')
                body=request.get_json()
                s.check_epoch(db,body)
            paper=s.paper(db,a)
            if b:
                s.paper(db,b)
                pair=db.execute('SELECT tick FROM pair_notes WHERE a=? AND b=?',(a,b)).fetchone()
                current=pair[0] if pair else 0
                draft=False
            else:
                current=paper['version']
                slot=db.execute("SELECT payload FROM drafts WHERE slot=?",(str(a),)).fetchone()
                draft=bool(slot and json.loads(slot[0]))
            rows=db.execute("""SELECT id,saved,kind,restored_from FROM note_versions
                                WHERE a=? AND b=? ORDER BY id DESC""",(a,b)).fetchall()
            latest=rows[0]['id'] if rows else None

            def read(num):
                entry=db.execute('SELECT payload FROM note_versions WHERE id=? AND a=? AND b=?',(num,a,b)).fetchone()
                if not entry:
                    raise ValueError('找不到这份历史笔记，请重新打开。')
                return json.loads(entry[0])

            if restoring:
                if not latest or latest!=body.get('latest') or current!=body.get('version'):
                    raise s.Conflict('当前内容已变动，请重新打开笔记历史。')
                if draft:
                    raise s.Conflict('此文献还有未提交的草稿，请先保存修改。')
                chosen=body.get('revision')
                if body.get('confirm')!=chosen or not chosen:
                    raise ValueError('请先确认要恢复的版本。')
                restored=read(chosen)
                if restored==read(latest):
                    raise ValueError('所选版本与当前笔记相同。')
                if b:
                    current=max(current+1,time.time_ns()//1000)
                    db.execute('UPDATE pair_notes SET note=?,formatting=?,tick=? WHERE a=? AND b=?',
                               (restored['note'],json.dumps(restored['formatting'],ensure_ascii=False),current,a,b))
                else:
                    for im in restored['images']:
                        if not db.execute("SELECT 1 FROM shots WHERE sha=?",(im['sha'],)).fetchone():
                            raise ValueError('所选版本的截图缺失，已中止恢复。')
                    # Keep unrelated metadata, ratings, projects, PDFs, reading dates and positions.
                    db.execute("""UPDATE papers SET question=?,methods=?,findings=?,insight=?,
                              template=?,rich_notes=?,images=?,version=version+1 WHERE id=?""",
                              (*(restored[k] for k in ('question','methods','findings','insight')),
                               *(json.dumps(restored[k],ensure_ascii=False) for k in ('template','rich_notes','images')),a))
                # The same trigger records the recovered content as a new, reversible version.
                if not db.execute("""UPDATE note_versions SET kind='恢复版本',restored_from=?
                                   WHERE a=? AND b=? AND id>?""",(chosen,a,b,latest)).rowcount:
                    raise ValueError('恢复未完成，原笔记没有改变。')
                return jsonify(tick=current if b else 0,record=None if b else s.paper(db,a))

            if 'left' not in request.args:
                return jsonify(items=[dict(x) for x in rows],version=current,draft=draft)
            left=read(request.args.get('left',type=int))
            right=read(request.args.get('right',type=int))
        return jsonify(left=left,right=right,diff=comparison(left,right))
