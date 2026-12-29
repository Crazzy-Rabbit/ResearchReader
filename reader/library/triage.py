"""Review individual library records without moving files or changing reading status."""
from pathlib import Path

from flask import jsonify, request

from reader import storage as s
from reader.library.organizer import checked, label
from reader.library.shelves import tags
from reader.library.versions import SUPP


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS triage_reviews(
        paper INTEGER PRIMARY KEY, version INTEGER NOT NULL)""")


def review(db, body):
    item = checked(db, [body])[body['id']]
    current = s.paper(db, item['id'])
    changes = body.get('changes', {})
    if not isinstance(changes, dict) or set(changes) - {'title', 'journal', 'category'}:
        raise ValueError('只可整理题名、期刊及年份和分类。')
    for key, value in changes.items():
        if key in ('category','journal') and value == '':
            continue
        changes[key] = label(value, {'title': 2000, 'journal': 600, 'category': 350}[key])
    if changes.get('title') and s.normalize(changes['title']) != s.normalize(current['title']):
        for number, title in db.execute('SELECT id,title FROM papers WHERE id!=?', (item['id'],)):
            if s.normalize(title) == s.normalize(changes['title']):
                raise s.Conflict(f'题名与 L{number:03d} 相同，请先核对版本。')
    if ('category' in changes and changes['category'] != item['category']
            and item['category'].lower().startswith('pub ') and item['category'] not in tags(item['tags'])):
        changes['tags'] = item['category'] + (', ' + item['tags'] if item['tags'] else '')
    if changes:
        cols = ','.join(k + '=?' for k in changes)
        db.execute(f'UPDATE papers SET {cols},version=version+1 WHERE id=?', (*changes.values(), item['id']))
        current = s.paper(db, item['id'])
    db.execute('INSERT OR REPLACE INTO triage_reviews VALUES(?,?)', (item['id'], current['version']))
    return current


def register(app):
    @app.post('/api/triage')
    def triage_action():
        body = request.get_json()
        op = body.get('op')
        with s.connect() as db:
            if op != 'list':
                db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db, body)
            if op == 'list':
                reviewed = [r[0] for r in db.execute("""SELECT p.id FROM papers p JOIN triage_reviews t
                      ON t.paper=p.id AND t.version=p.version WHERE p.trashed='' AND p.parent_id IS NULL""")]
                suspect = [i for i, source in db.execute("""SELECT id,source FROM papers WHERE
                    trashed='' AND parent_id IS NULL AND digest!=''""")
                    if any(SUPP.search(Path(path).stem) for path in source.splitlines())]
                return jsonify(reviewed=reviewed, suspect=suspect)
            if op == 'review':
                return jsonify(record=review(db, body))
            if op == 'reopen':
                row = db.execute('DELETE FROM triage_reviews WHERE paper=? AND version=?',
                                 (body.get('id'), body.get('version')))
                if not row.rowcount:
                    raise s.Conflict('确认状态已变化，请重新打开快速整理。')
                return jsonify(ok=True)
            raise ValueError('请选择整理操作。')
