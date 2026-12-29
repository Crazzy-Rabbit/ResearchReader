"""Read-only links among the distinct papers of a saved topic."""
from collections import defaultdict
from itertools import combinations
import json

from flask import jsonify, request
from reader import storage as s
from reader.knowledge import connections, insight
from reader.library import sources


def reading_map(db, tabs):
    members = {i for t in tabs for i in (t['id'], t.get('other')) if i}
    rows = {i:r for i,r in connections.library(db).items() if i in members}
    edges = set()

    def add(a, b, kind, label, directed=False):
        if a in rows and b in rows and a != b:
            if not directed and b < a:
                a, b = b, a
            edges.add((a, b, kind, label, directed))

    for a,b,label in db.execute('SELECT a,b,kind FROM paper_edges'):
        add(a, b, 'manual', label, label in insight.KINDS[:2])
    for a,b,label in db.execute("""SELECT coalesce(f.parent_id,f.id),coalesce(g.parent_id,g.id),e.kind
            FROM folio_edges e JOIN pdf_marks m ON m.id=e.a JOIN pdf_marks n ON n.id=e.b
            JOIN papers f ON f.digest=m.digest JOIN papers g ON g.digest=n.digest
            WHERE f.trashed='' AND g.trashed=''"""):
        add(a, b, 'compare' if label=='对照' else 'manual', '批注 · '+label)
    for a,b in db.execute("SELECT a,b FROM edition_pairs WHERE action='groups'"):
        add(a,b,'version','已归组版本')
    for a,b in db.execute("SELECT a,b FROM pair_notes WHERE trim(note)!=''"):
        add(a,b,'compare','对读笔记')
    for (items,) in db.execute("SELECT items FROM spot_boards"):
        papers = {x['paper'] for x in json.loads(items)} & members
        for a,b in combinations(sorted(papers),2):
            add(a,b,'compare','快照对照')
    for tab in tabs:
        if tab['mode']=='pair':
            add(tab['id'],tab['other'],'compare','专题对读')

    # Use only identifier matches in the existing cache, never infer citations from mentions.
    ids, dois = defaultdict(set), defaultdict(set)
    for i,r in rows.items():
        if r['pmid']:
            ids[r['pmid']].add(i)
        if r['doi']:
            dois[r['doi']].add(i)
    for pm,kind,body in db.execute("SELECT pmid,kind,data FROM networks WHERE kind IN ('references','citations')"):
        if pm not in ids:
            continue
        for item in json.loads(body).get('items',[]):
            hits = ids.get(connections.pmid(item.get('pmid'))) or dois.get(sources.normalize_doi(item.get('doi')))
            if not hits:
                continue
            for i in ids[pm]:
                for j in hits:
                    a,b = (i,j) if kind=='references' else (j,i)
                    add(a,b,'cite','引用',True)
    return dict(ids=list(rows), edges=[dict(a=a,b=b,kind=k,label=l,directed=d)
                for a,b,k,l,d in sorted(edges)])


def register(app):
    @app.post('/api/topic-map')
    def topic_map():
        body = request.get_json()
        with s.connect() as db:
            s.check_epoch(db,body)
            group = db.execute('SELECT layout,rev FROM folio_groups WHERE id=?',(body.get('id'),)).fetchone()
            if not group or group['rev'] != body.get('rev'):
                raise s.Conflict('专题已更新，请重新打开专题列表。')
            return jsonify(reading_map(db,json.loads(group['layout'])['tabs']))
