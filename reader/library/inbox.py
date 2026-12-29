"""Local Reference inbox. Acknowledgements track individual files, not their current parent."""
import json
import re
from flask import request,jsonify
from reader import storage as s
from reader.library.shelves import tags
from reader.library.organizer import checked,label


def init(db):
    first=not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='inbox_files'").fetchone()
    db.execute("""CREATE TABLE IF NOT EXISTS inbox_files(
        digest TEXT PRIMARY KEY, stamp TEXT, done INTEGER DEFAULT 0, initial INTEGER DEFAULT 0)""")
    db.execute("""CREATE TABLE IF NOT EXISTS inbox_joins(
        child INTEGER PRIMARY KEY, parent INTEGER, digest TEXT, original_kind TEXT)""")
    if not first:return
    last=db.execute("""SELECT max(i.stamp) FROM synced_pdfs i JOIN papers f ON i.digest=f.digest
        JOIN papers p ON p.id=coalesce(f.parent_id,f.id) WHERE p.trashed='' AND f.trashed=''""").fetchone()[0]
    if last:
        db.execute('INSERT INTO inbox_files(digest,stamp) SELECT digest,stamp FROM synced_pdfs WHERE stamp=?',(last,))
    elif 'added_at' in {r[1] for r in db.execute('PRAGMA table_info(papers)')}:
        db.execute("""INSERT INTO inbox_files(digest,stamp,initial)
            SELECT digest,added_at,1 FROM papers WHERE parent_id IS NULL AND trashed='' AND digest!=''
              AND read_date='' AND status='未读' AND replace(source,char(92),'/') LIKE '%/Reference/%'
            ORDER BY added_at DESC,id DESC LIMIT 8""")


def received(db,digests,stamp):
    db.executemany('INSERT OR IGNORE INTO inbox_files(digest,stamp) VALUES(?,?)',((d,stamp) for d in digests))


def listing(db):
    rows={}
    for r in db.execute("""SELECT p.id,f.id AS file,i.* FROM inbox_files i JOIN papers f ON i.digest=f.digest
            JOIN papers p ON p.id=coalesce(f.parent_id,f.id) WHERE p.trashed='' AND f.trashed=''
            ORDER BY i.stamp DESC,f.added_at DESC,f.id DESC"""):
        item=rows.setdefault(r['id'],dict(id=r['id'],stamp=r['stamp'],initial=bool(r['initial']),pending=[],files=[]))
        item['files'].append(r['file'])
        if not r['done']:item['pending'].append(r['file'])
    return dict(epoch=s.epoch(db),items=list(rows.values()))


def edit(db,b):
    num=b['id']
    current=checked(db,[b])[num]
    nickname=label(b['nickname'],300) if b.get('nickname') else ''
    category=label(b['category'],350) if b.get('category') else ''
    raw=current['tags']
    if (category!=current['category'] and current['category'].lower().startswith('pub ')
            and current['category'] not in tags(raw)):
        raw=current['category']+(', '+raw if raw else '')
    projects=b.get('projects')
    if not isinstance(projects,list) or any(type(i)!=int for i in projects) or not set(projects).issubset(
            {r[0] for r in db.execute('SELECT id FROM projects')}):
        raise ValueError('项目列表已变动，请重新核对。')
    db.execute('UPDATE papers SET nickname=?,category=?,tags=?,version=version+1 WHERE id=?',
               (nickname,category,raw,num))
    old={x[0] for x in db.execute('SELECT project FROM links WHERE paper=?',(num,))}
    db.executemany('DELETE FROM links WHERE paper=? AND project=?',[(num,i) for i in old-set(projects)])
    db.executemany('INSERT INTO links(paper,project) VALUES(?,?)',[(num,i) for i in set(projects)-old])


def acknowledge(db,b):
    items=b.get('items')
    if not isinstance(items,list) or not items:raise ValueError('请选择文献。')
    for item in items:
        paper=s.paper(db,item['id'])
        current={f['id']:f['digest'] for f in [paper,*paper['files']]}
        for num,sha in item['files']:
            if not sha or current.get(num)!=sha:
                raise s.Conflict('PDF 归属已变化，请刷新后重新确认。')
            db.execute('UPDATE inbox_files SET done=? WHERE digest=?',(b['op']!='reopen',sha))


def referenced(db,num,sha,joining):
    # Check links which require the current paper ID, including archived sources.
    for table,column in [('study_collections','sources'),('meeting_reports','slides'),('method_matrices','payload'),
                         ('manuscripts','outline'),('reader_summaries','sources'),('reader_terms','sources')]:
        for ref in db.execute(f"""SELECT j.key,j.value,j.path FROM {table} t,json_tree(t.{column}) j
                WHERE (j.key='paper' AND j.value=?) OR j.value=? OR (j.path LIKE '%.papers' AND j.value=?)""",
                (num,sha,num)):
            if joining or ref[1]==sha:return True
    if joining:
        if db.execute("""SELECT 1 FROM method_cards c,json_each(c.papers) t WHERE t.value=?
                          UNION ALL SELECT 1 FROM knowledge_topics k,json_each(k.links) t WHERE t.value=? LIMIT 1""",
                          (num,'p'+str(num))).fetchone():return True
        pattern=re.compile(r'[@＠]L0*'+str(num)+r'\b',re.I)
        if any(any(pattern.search(v or '') for v in values)
               for values in db.execute("SELECT question,methods,findings,insight,template FROM papers")):return True
    return False


def regroup(db,b):
    joining=b['op']=='join'
    if b.get('confirm') is not True:raise ValueError('请先确认附件归属。')
    parent=b['parent']
    child=b['child']
    if type(parent)!=int or type(child)!=int or parent==child:raise ValueError('请选择两条不同的记录。')
    checked(db,[dict(id=parent,version=b['version'])])
    host=s.paper(db,parent)
    f=db.execute("SELECT * FROM papers WHERE id=? AND trashed=''",(child,)).fetchone()
    if not f or f['parent_id']!=(None if joining else parent) or f['digest']!=b.get('digest') or not f['digest']:
        raise s.Conflict('PDF 归属已变动，请刷新。')
    sha=f['digest']
    for room in db.execute('SELECT title,layout FROM reading_rooms WHERE id!=0'):
        for tab in json.loads(room['layout'])['tabs']:
            if ((joining and child in (tab['id'],tab.get('other')))
                or any(pos and pos['digest']==sha for pos in tab.get('sources',[]))
                or tab.get('figure',{}).get('digest')==sha):
                raise ValueError(f'已保存的阅读现场「{room["title"]}」使用此 PDF，暂不能变更归属。')
    if joining:
        checked(db,[dict(id=child,version=b['childVersion'])])
        if not host['pdf']:raise ValueError('请先选择含有正文 PDF 的主文献。')
        if (any(f[k] for k in ('read_date','question','methods','findings','insight')) or f['status']!='未读'
            or f['meeting']!='未评价' or json.loads(f['images']) or json.loads(f['template']).get('fields')
            or json.loads(f['rich_notes'])):
            raise ValueError('这篇文献已有阅读记录、笔记或评价，需保留为独立文献。')
        if db.execute("""SELECT 1 FROM papers WHERE parent_id=:n
            UNION ALL SELECT 1 FROM extra_files WHERE paper=:n
            UNION ALL SELECT 1 FROM clip_tags WHERE paper=:n
            UNION ALL SELECT 1 FROM reading_flags WHERE paper=:n AND depth!=''
            UNION ALL SELECT 1 FROM note_versions WHERE a=:n OR b=:n
            UNION ALL SELECT 1 FROM paper_edges WHERE a=:n OR b=:n
            UNION ALL SELECT 1 FROM edition_pairs WHERE (a=:n OR b=:n) AND action='groups'
            UNION ALL SELECT 1 FROM figure_saves WHERE paper=:n
            UNION ALL SELECT 1 FROM pair_notes WHERE (a=:n OR b=:n) AND note!='' LIMIT 1""",{'n':child}).fetchone():
            raise ValueError('这篇文献已有附件、阅读深度、历史笔记、摘录、图表或版本关联，需保留为独立文献。')
    else:
        if db.execute("SELECT 1 FROM drafts WHERE slot=? AND payload!='{}'",(str(child),)).fetchone():
            raise s.Conflict('附件有未提交的草稿，请先处理。')
        if (sha in json.dumps([host['images'],host['rich_notes']]) or
            any(re.search(r'〔L0*'+str(child)+r'\b',host[k]) for k in ('question','methods','findings','insight'))
            or db.execute("""SELECT 1 FROM pair_notes WHERE (a=:p OR b=:p) AND note!=''
                              AND (a=b OR instr(note,:ref)>0 OR instr(formatting,:sha)>0)
                              UNION ALL SELECT 1 FROM note_versions WHERE a=:p AND (b=:p OR instr(payload,:sha)>0)
                              LIMIT 1""",{'p':parent,'ref':f'L{child:03d}','sha':sha}).fetchone()):
            raise ValueError('正文或对读笔记引用了此附件，暂不能拆分。')
    if db.execute("""SELECT 1 FROM pdf_marks WHERE digest=:d
      UNION ALL SELECT 1 FROM figure_saves WHERE digest=:d
      UNION ALL SELECT 1 FROM page_bookmarks WHERE digest=:d
      UNION ALL SELECT 1 FROM outline_nodes WHERE digest=:d
      UNION ALL SELECT 1 FROM atlas_notes WHERE digest=:d
      UNION ALL SELECT 1 FROM xref_targets WHERE digest=:d OR origin=:d
      UNION ALL SELECT 1 FROM pair_points WHERE digest=:d OR origin=:d
      UNION ALL SELECT 1 FROM method_anchors WHERE digest=:d
      UNION ALL SELECT 1 FROM sim_designs WHERE digest=:d LIMIT 1""",{'d':sha}).fetchone() or referenced(db,child,sha,joining):
        raise ValueError('该 PDF 已有批注、书签、图表、原文定位或其他资料引用，为保护记录暂不能变更归属。')
    if joining:
        db.execute('INSERT OR REPLACE INTO inbox_joins VALUES(?,?,?,?)',(child,parent,sha,f['kind']))
        other,kind=parent,'补充材料'
    else:
        saved=db.execute('SELECT original_kind FROM inbox_joins WHERE child=? AND parent=? AND digest=?',
                         (child,parent,sha)).fetchone()
        other,kind=None,saved[0] if saved else ''
        db.execute('DELETE FROM inbox_joins WHERE child=?',(child,))
    db.execute('UPDATE papers SET parent_id=?,kind=?,version=version+1 WHERE id=?',(other,kind,child))
    db.execute('UPDATE papers SET version=version+1 WHERE id=?',(parent,))


def register(app):
    @app.route('/api/inbox',methods=['GET','POST'])
    def local_inbox():
        with s.connect() as db:
            if request.method=='POST':
                db.execute('BEGIN IMMEDIATE')
                b=request.get_json()
                s.check_epoch(db,b)
                op=b.get('op')
                if op in ('join','split'):regroup(db,b)
                elif op in ('edit','done','reopen'):
                    if op=='edit':edit(db,b)
                    if op!='edit' or b.get('finish'):acknowledge(db,b)
                else:raise ValueError('收件箱操作无效。')
            return jsonify(listing(db))
