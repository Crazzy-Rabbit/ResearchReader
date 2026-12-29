"""Local literature discovery, private identifiers and durable subscriptions."""
from datetime import datetime, timedelta
import json
import logging
import os
import re
import sqlite3
import threading
import time
import uuid
from difflib import SequenceMatcher
from pathlib import Path
from flask import jsonify, request

from reader.library import identifiers
from reader.library import sources
from reader import storage as s

def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS bibliography(
        paper INTEGER PRIMARY KEY, digest TEXT DEFAULT '', ident TEXT DEFAULT '',
        private INTEGER DEFAULT 0, data TEXT DEFAULT '{}', proposal TEXT DEFAULT '{}',
        queued INTEGER DEFAULT 0, problem TEXT DEFAULT '', checked TEXT DEFAULT '')""")
    db.execute("""CREATE TABLE IF NOT EXISTS subscriptions(
        id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, term TEXT, attempted TEXT DEFAULT '',
        checked TEXT DEFAULT '', error TEXT DEFAULT '', UNIQUE(kind,term))""")
    db.execute("""CREATE TABLE IF NOT EXISTS discovery(
        sub INTEGER, ref TEXT, found TEXT, item TEXT, fresh INTEGER DEFAULT 1, PRIMARY KEY(sub,ref))""")
    db.execute("""CREATE TABLE IF NOT EXISTS networks(
        pmid TEXT, kind TEXT, page INTEGER, accessed TEXT, data TEXT, PRIMARY KEY(pmid,kind,page))""")
    db.execute("INSERT OR IGNORE INTO meta SELECT 'original_max',coalesce(max(id),0) FROM papers")
    initial='0'
    db.execute("INSERT OR IGNORE INTO meta VALUES ('online',?),('auto_fill',?)",(initial,initial))


def compact(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(',',':'))


def pref(db,key):
    return db.execute('SELECT value FROM meta WHERE key=?',(key,)).fetchone()[0]


def active(db):
    return pref(db,'online')=='1'


def assert_active(db):
    if not active(db):
        raise ValueError('联网已关闭，可在「联网设置」中开启。')


def valid_id(value):
    value=str(value or '').strip()
    if re.fullmatch(r'[1-9]\d{0,8}',value):
        return value
    result=sources.normalize_doi(value)
    if not result:
        raise ValueError('请输入有效的 DOI 或 PMID')
    return result


def norm(t):
    return re.sub(r'[\W_]+','', t.casefold())


def same(a,b):
    if a.get('pmid') and b.get('pmid') and a['pmid']==b['pmid']:
        return True
    if a.get('doi') and b.get('doi') and a['doi'].lower()==b['doi'].lower():
        return True
    return len(norm(a['title']))>=12 and norm(a['title'])==norm(b['title'])


def known(db,item):
    rows=db.execute("""SELECT p.id,p.title,p.trashed,b.data,b.ident FROM papers p
        LEFT JOIN bibliography b ON p.id=b.paper WHERE p.parent_id IS NULL""")
    for r in rows:
        info=json.loads(r['data'] or '{}')
        if same({'title':r['title'],**info},item):
            return r
    return None


def result_data(body):
    # Whitelist public bibliographic fields; never pass arbitrary local objects to clients.
    raw=body.get('item',{})
    data={k:str(raw.get(k) or '').strip()[:limit] for k,limit in
          [('title',3000),('doi',200),('pmid',12),('pmcid',15),('journal',500),('year',4),
           ('volume',60),('issue',60),('pages',90),('abbreviation',300),('date',30),('authors',12000),('abstract',64000)]}
    if not data['title']:
        raise ValueError('缺少题名')
    data['doi']=sources.normalize_doi(data['doi'])
    if data['pmid'] and not re.fullmatch(r'[1-9]\d{0,8}',data['pmid']):
        data['pmid']=''
    if not re.fullmatch(r'PMC\d{1,11}',data['pmcid']):
        data['pmcid']=''
    data['oa']=bool(raw.get('oa'))
    data['cited']=raw.get('cited') if isinstance(raw.get('cited'),int) else None
    return data


def check_record(db,num):
    row=s.paper(db,num)
    meta=db.execute('SELECT * FROM bibliography WHERE paper=?',(num,)).fetchone()
    if meta and meta['private']:
        raise ValueError('该文献为「仅本地」。请先在详情中取消此设置。')
    return row


def save_info(db,num,item):
    row=check_record(db,num)
    ident=item.get('doi') or item.get('pmid') or ''
    db.execute("""INSERT INTO bibliography(paper,digest,ident,data,checked) VALUES(?,?,?,?,?)
        ON CONFLICT(paper) DO UPDATE SET digest=excluded.digest,ident=excluded.ident,
        data=excluded.data,checked=excluded.checked,problem='',proposal='{}',queued=0""",
        (num,row['digest'],ident,compact(item),s.now_stamp()))


def fill(num,identifier,epoch,manual=False):
    with s.connect() as db:
        s.check_epoch(db,dict(epoch=epoch))
        assert_active(db)
        original=check_record(db,num)
    identifier=valid_id(identifier)
    item=sources.lookup(identifier)
    if not item or not item.get('title'):
        raise ValueError('数据库未收录该标识，请核对 DOI 或 PMID。')
    item=result_data({'item':item})
    with s.connect() as db:
        s.check_epoch(db,dict(epoch=epoch))
        assert_active(db)
        r=check_record(db,num)
        if r['digest']!=original['digest']:
            raise ValueError('附件已更换，请重新查询。')
        prev=db.execute('SELECT data,ident FROM bibliography WHERE paper=?',(num,)).fetchone()
        if not manual and (not prev or prev['ident']!=identifier or prev['data']!='{}'):
            return
        a,b=norm(r['title']),norm(item['title'])
        match=identifier.lower() in [item['doi'].lower(),item['pmid']]
        if match and len(a)>12 and SequenceMatcher(None,a[:800],b[:800],autojunk=False).ratio()>=.88:
            save_info(db,num,item)
        else:
            db.execute("""INSERT INTO bibliography(paper,digest,proposal) VALUES(?,?,?)
            ON CONFLICT(paper) DO UPDATE SET proposal=excluded.proposal,problem='',queued=0""",
            (num,r['digest'],compact(item)))


def inventory():
    with s.connect() as db:
        epoch=s.epoch(db)
        missing=db.execute("""SELECT p.id,p.pdf,p.digest,p.category,p.journal,p.tags,b.private
          FROM papers p LEFT JOIN bibliography b ON p.id=b.paper
          WHERE p.trashed='' AND p.parent_id IS NULL AND p.pdf!='' AND
          (b.paper IS NULL OR b.digest!=p.digest) ORDER BY p.id DESC""").fetchall()
    for r in missing:
        with s.connect() as db:
            if epoch!=s.epoch(db):
                return
            current=s.paper(db,r['id'])
            if current['digest']!=r['digest']:
                continue
            token,private=identifiers.identify(s.PDF/r['pdf'],r['category']+' '+r['tags'],r['journal'])
            private=bool(private or r['private'])
            auto=(token and not private and r['id']>int(pref(db,'original_max'))
                  and pref(db,'auto_fill')=='1' and active(db))
            db.execute("""INSERT INTO bibliography(paper,digest,ident,private,queued) VALUES(?,?,?,?,?)
                ON CONFLICT(paper) DO UPDATE SET digest=excluded.digest,private=max(private,excluded.private),
                ident=excluded.ident,queued=excluded.queued,data='{}',proposal='{}',problem='',checked=''""",
                (r['id'],r['digest'],token,int(private),int(bool(auto))))
        time.sleep(.005)


def watch_query(kind,term):
    suffix={'topic':'','author':'[Author]','journal':'[Journal]'}[kind]
    return ('"'+term.replace('"','')+'"'+suffix) if suffix else term


def refresh_watch(wid,epoch):
    with s.connect() as db:
        s.check_epoch(db,dict(epoch=epoch))
        assert_active(db)
        row=db.execute('SELECT * FROM subscriptions WHERE id=?',(wid,)).fetchone()
        if not row:
            return
        db.execute('UPDATE subscriptions SET attempted=?,error=? WHERE id=?',(s.now_stamp(),'',wid))
        old={x[0] for x in db.execute('SELECT ref FROM discovery WHERE sub=?',(wid,))}
    try:
        query=watch_query(row['kind'],row['term'])
        batch={}
        for page in range(1,5):
            with s.connect() as db:
                if s.epoch(db)!=epoch or not active(db) or not db.execute('SELECT 1 FROM subscriptions WHERE id=?',(wid,)).fetchone():
                    return
            response=sources.search(query,page)
            for item in response['items']:
                ref=item.get('pmid') or item.get('doi') or norm(item['title'])
                batch[ref]=item
            if not old or old.intersection(batch) or not response['more']:
                break
        with s.connect() as db:
            if s.epoch(db)!=epoch or not db.execute('SELECT 1 FROM subscriptions WHERE id=?',(wid,)).fetchone():
                return
            for ref,item in reversed(list(batch.items())):
                db.execute("INSERT OR IGNORE INTO discovery(sub,ref,found,item) VALUES(?,?,?,?)",
                    (wid,ref,s.now_stamp(),compact(item)))
            db.execute("UPDATE subscriptions SET checked=?,error='' WHERE id=?",(s.now_stamp(),wid))
    except Exception as error:
        with s.connect() as db:
            if s.epoch(db)==epoch:
                db.execute('UPDATE subscriptions SET error=? WHERE id=?',
                    (str(error) if isinstance(error,ValueError) else '追踪暂时失败，请稍后重试。',wid))


guard=threading.Lock()
running=False
repeat=False
stage=''
def work():
    global running,repeat,stage
    while True:
        with guard:
            repeat=False
        try:
            stage='本机识别 DOI'
            inventory()
            with s.connect() as db:
                epoch=s.epoch(db)
                todo=[x[0] for x in db.execute('SELECT id FROM subscriptions WHERE attempted<?',
                    ((datetime.now()-timedelta(hours=6)).isoformat(' '),))]
            stage='更新追踪'
            for wid in todo:
                with s.connect() as db:
                    if not active(db) or epoch!=s.epoch(db):
                        break
                refresh_watch(wid,epoch)
            stage='补全书目'
            failures=0
            while True:
                with s.connect() as db:
                    if not active(db) or epoch!=s.epoch(db) or repeat:
                        break
                    row=db.execute("""SELECT b.paper,b.ident FROM bibliography b JOIN papers p ON p.id=b.paper
                          WHERE b.queued=1 AND b.private=0 AND p.trashed='' ORDER BY p.id DESC LIMIT 1""").fetchone()
                    if not row:
                        break
                try:
                    fill(row[0],row[1],epoch)
                    failures=0
                except Exception as err:
                    failures+=1
                    with s.connect() as db:
                        if epoch!=s.epoch(db):
                            break
                        db.execute("UPDATE bibliography SET problem=?,queued=0 WHERE paper=? AND ident=?",
                            (str(err) if isinstance(err,ValueError) else '暂时无法查询',row[0],row[1]))
                    if failures>=4:
                        break
                time.sleep(.45)
        except Exception:
            logging.exception('Local index update failed')
        with guard:
            if not repeat:
                stage=''
                running=False
                return


def start():
    global running,repeat
    with guard:
        if running:
            repeat=True
        else:
            running=True
            threading.Thread(target=work,daemon=True).start()


def root():
    from reader.library.folders import start_folder
    return start_folder()


def destinations():
    path=root()
    if not path.is_dir():
        return {}
    result={'.':path}
    for folder,dirs,_ in os.walk(path):
        dirs[:]=[d for d in dirs if not (Path(folder)/d).is_symlink() and not (Path(folder)/d).is_junction()]
        for d in dirs:
            sub=Path(folder)/d
            result[str(sub.relative_to(path))]=sub
    return result


def attach_existing(db,path,sha,title):
    # A saved search result may predate its PDF. Require an exact identifier and title.
    rows=db.execute("""SELECT p.*,b.data FROM papers p JOIN bibliography b ON p.id=b.paper
                    WHERE p.pdf='' AND p.trashed='' AND p.parent_id IS NULL""").fetchall()
    if not rows:
        return False
    token,private=identifiers.identify(path)
    if not token or private:
        return False
    for r in rows:
        info=json.loads(r['data'])
        if (info.get('doi')!=token and info.get('pmid')!=token) or norm(title)!=norm(info.get('title','')):
            continue
        dst=s.filename(r['id'],r,sha)
        s.copy_verified(path,s.PDF/dst,sha)
        db.execute('UPDATE papers SET pdf=?,digest=?,source=? WHERE id=?',(dst,sha,str(path),r['id']))
        db.execute('UPDATE bibliography SET digest=? WHERE paper=?',(sha,r['id']))
        return True
    return False


def add_result(body):
    item=result_data(body)
    project=body.get('project')
    # A request for a PDF only sends an OA repository identifier, never a file/path or a URL.
    with s.connect() as db:
        s.check_epoch(db,body)
        old=known(db,item)
        if old and old['trashed']:
            raise ValueError('这篇文献在回收站，请先找回。')
        if old:
            check_record(db,old['id'])
        if body.get('pdf'):
            assert_active(db)
            if not item['oa'] or not item['pmcid']:
                raise ValueError('暂无可直接获取的开放版本。')
            if old and s.paper(db,old['id'])['pdf']:
                raise ValueError('该文章已经有关联 PDF。')
    data=sources.download(item['pmcid']) if body.get('pdf') else None
    if data:
        from reader.pdf import engine as pdfengine
        with s.LOCK:
            with pdfengine.open(stream=data,filetype='pdf') as doc:
                if doc.needs_pass or not doc.page_count:
                    raise ValueError('无法读取这份开放 PDF，请从原文入口访问。')
    directory=body.get('directory')
    if data and directory:
        out=destinations().get(directory)
        if not out:
            raise ValueError('同步目录不可用，请选择仅存入文献库')
    with s.connect() as db:
        s.check_epoch(db,body)
        old=known(db,item)
        if old and old['trashed']:
            raise ValueError('这篇文献在回收站，请先找回。')
        if old:
            if db.execute("SELECT 1 FROM drafts WHERE slot=? AND payload!='{}'",(str(old['id']),)).fetchone():
                raise ValueError('请先保存这篇文献的编辑草稿')
            previous=json.loads(old['data'] or '{}')
            if previous.get('title'):
                item={**item,**{k:v for k,v in previous.items() if v is not None and v!=''}}
            row=check_record(db,old['id'])
            num=row['id']
            if data and row['pdf']:
                raise ValueError('本文已包含 PDF')
        else:
            title=item['title']
            journal=' '.join(x for x in [item['journal'],item['year']] if x)
            row=s.write_paper(db,dict(epoch=body['epoch'],title=title,journal=journal,status='未读'))
            num=row['id']
        if project:
            if not db.execute('SELECT 1 FROM projects WHERE id=?',(project,)).fetchone():
                raise ValueError('项目不存在')
            if db.execute('INSERT OR IGNORE INTO links VALUES(?,?)',(num,project)).rowcount:
                db.execute('UPDATE papers SET version=version+1 WHERE id=?',(num,))
        if data:
            import hashlib
            assert_active(db)
            sha=hashlib.sha256(data).hexdigest()
            if db.execute('SELECT 1 FROM papers WHERE digest=?',(sha,)).fetchone():
                raise ValueError('这份 PDF 已在本地库中。')
            tmp=s.PENDING/(uuid.uuid4().hex+'.part')
            try:
                tmp.write_bytes(data)
                dest=s.PDF/s.filename(num,row,sha)
                s.copy_verified(tmp,dest,sha)
                source=''
                if directory:
                    ref=out/dest.name
                    if ref.exists() and s.digest(ref)!=sha:
                        raise ValueError('目标目录有同名文件，请改选目录')
                    s.copy_verified(tmp,ref,sha)
                    source=str(ref)
                db.execute('UPDATE papers SET digest=?,pdf=?,source=?,version=version+1 WHERE id=?',
                        (sha,dest.name,source,num))
            finally:
                tmp.unlink(missing_ok=True)
        save_info(db,num,item)
        return s.paper(db,num)


def public_state(db):
    records={}
    for r in db.execute("""SELECT b.* FROM bibliography b JOIN papers p ON p.id=b.paper
                            WHERE p.trashed='' AND p.parent_id IS NULL"""):
        records[r['paper']]=dict(ident=r['ident'],private=r['private'],data=json.loads(r['data']),
            proposal=json.loads(r['proposal']),problem=r['problem'],checked=r['checked'],queued=r['queued'])
    watches=[dict(r) for r in db.execute("""SELECT s.*,count(d.ref) AS total,coalesce(sum(d.fresh),0) AS fresh
         FROM subscriptions s LEFT JOIN discovery d ON d.sub=s.id GROUP BY s.id ORDER BY s.id DESC""")]
    return dict(online=active(db),auto=pref(db,'auto_fill')=='1',running=running,stage=stage,
                records=records,watches=watches,epoch=s.epoch(db))


def register(app):
    @app.get('/api/web/state')
    def web_status():
        with s.connect() as db:
            return jsonify(public_state(db))

    @app.get('/api/web/directories')
    def directories():
        return jsonify(list(destinations()))

    @app.post('/api/web/<op>')
    def action(op):
        b=request.get_json()
        num=int(b.get('id') or 0)
        page=max(1,min(int(b.get('page',1)),600))
        with s.connect() as db:
            s.check_epoch(db,b)
            if op=='settings':
                for k in ('online','auto_fill'):
                    if k in b:
                        db.execute("UPDATE meta SET value=? WHERE key=?",('1' if b[k] else '0',k))
                if not active(db) or not b.get('auto_fill',True):
                    db.execute('UPDATE bibliography SET queued=0')
            elif op=='private':
                r=s.paper(db,num)
                db.execute("""INSERT INTO bibliography(paper,private) VALUES(?,?)
                     ON CONFLICT(paper) DO UPDATE SET private=excluded.private,queued=0""",(num,int(bool(b['value']))))
            elif op=='review':
                check_record(db,num)
                row=db.execute('SELECT proposal FROM bibliography WHERE paper=?',(num,)).fetchone()
                if not row or row[0]=='{}':
                    raise ValueError('没有待确认的匹配')
                if b['accept']:
                    save_info(db,num,json.loads(row[0]))
                else:
                    db.execute("UPDATE bibliography SET proposal='{}',ident=CASE WHEN data='{}' THEN '' ELSE ident END WHERE paper=?",(num,))
            elif op=='batch':
                assert_active(db)
                db.execute("""UPDATE bibliography SET queued=1,problem='' WHERE private=0 AND ident!=''
                    AND data='{}' AND proposal='{}' AND paper IN (SELECT id FROM papers WHERE trashed='' AND parent_id IS NULL)""")
            elif op=='cancel':
                db.execute('UPDATE bibliography SET queued=0')
            elif op=='watch':
                term=b.get('term','').strip()
                if b.get('kind') not in ('topic','journal','author') or not 1<=len(term)<=400:
                    raise ValueError('请输入追踪条件，最长 400 个字符。')
                db.execute("INSERT OR IGNORE INTO subscriptions(kind,term) VALUES(?,?)",(b['kind'],term))
            elif op=='unwatch':
                db.execute('DELETE FROM discovery WHERE sub=?',(num,))
                db.execute('DELETE FROM subscriptions WHERE id=?',(num,))
            elif op=='refresh':
                assert_active(db)
                db.execute("UPDATE subscriptions SET attempted='' WHERE ?=0 OR id=?",(num,num))
            elif op=='seen':
                db.execute('UPDATE discovery SET fresh=0 WHERE ?=0 OR sub=?',(num,num))
            elif op=='viewed':
                ref=str(b['ref'])[:500]
                if b.get('clear'):
                    db.execute('DELETE FROM viewed_articles WHERE ref=?',(ref,))
                else:
                    db.execute('INSERT OR IGNORE INTO viewed_articles VALUES(?)',(ref,))
            elif op=='feed':
                rows=db.execute("""SELECT d.item,d.fresh,s.term FROM discovery d JOIN subscriptions s ON s.id=d.sub
                    WHERE (?=0 OR sub=?) AND fresh>=? ORDER BY d.fresh DESC,d.found DESC""",
                    (num,num,int(bool(b.get('fresh')))))
                items={}
                for r in rows:
                    obj=json.loads(r[0])
                    key=obj.get('pmid') or obj.get('doi') or obj['title']
                    if key not in items:
                        items[key]=dict(obj,fresh=r[1],terms=[])
                    items[key]['terms'].append(r[2])
                seen={r[0] for r in db.execute('SELECT ref FROM viewed_articles')}
                filters=b.get('filters',{})
                def match(obj):
                    for key,field in [('journal','journal'),('authors','authors'),('include','title'),('exclude','title')]:
                        phrases=[w.strip().casefold() for w in re.split('[,，;；]',str(filters.get(key,''))) if w.strip()]
                        value=obj.get(field,'') or ''
                        if field=='title':
                            value+=' '+(obj.get('abstract','') or '')
                        if phrases and any(w in value.casefold() for w in phrases)==(key=='exclude'):
                            return False
                    days=int(filters.get('days') or 0)
                    if days:
                        try:
                            age=(datetime.now().date()-datetime.fromisoformat(obj.get('date') or '').date()).days
                            if not 0<=age<days:
                                return False
                        except ValueError:
                            return False
                    ref=(obj.get('pmid') or obj.get('doi') or obj['title'])[:500]
                    obj.update(viewed=ref in seen,refkey=ref)
                    if filters.get('hidden') and ref in seen:
                        return False
                    return not filters.get('newonly') or not known(db,obj)
                result=[obj for obj in items.values() if match(obj)]
                return jsonify(total=len(result),items=result[(page-1)*15:page*15],
                               more=page*15<len(result),source='本地追踪记录')
            elif op=='relations':
                kind=b['kind']
                pmid=str(b.get('pmid',''))
                if num:
                    check_record(db,num)
                if kind not in ('references','citations') or not re.fullmatch('[1-9][0-9]{0,8}',pmid):
                    raise ValueError('引用查询需要 PMID，请先补全书目信息')
                cached=db.execute("SELECT accessed,data FROM networks WHERE pmid=? AND kind=? AND page=?",
                                 (pmid,kind,page)).fetchone()
                if cached and (not active(db) or (not b.get('force') and cached[0]>(datetime.now()-timedelta(days=1)).isoformat(' '))):
                    return jsonify(dict(json.loads(cached[1]),cached=cached[0]))
                assert_active(db)
            elif op in ('search','lookup'):
                assert_active(db)
                if num:
                    check_record(db,num)
            elif op!='add':
                raise ValueError('请求无效')
        if op=='search':
            term=b.get('term','').strip()
            if not 1<=len(term)<=500:
                raise ValueError('请输入有效检索词，最多 500 个字符')
            if re.match(r'(?i)^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)?10\.\d{4,9}/|^\d{5,9}$',term):
                item=sources.lookup(valid_id(term))
                return jsonify(items=[item] if item else [],total=int(bool(item)),source='DOI / PMID',more=False)
            return jsonify(sources.search(term,page))
        if op=='lookup':
            fill(num,b.get('ident'),b['epoch'],True)
        if op=='add':
            item=add_result(b)
            if b.get('pdf'):
                from reader.pdf import research
                research.ensure_index()
            return jsonify(item)
        if op=='relations':
            data=sources.relations(pmid,kind,page)
            with s.connect() as db:
                s.check_epoch(db,b)
                db.execute('INSERT OR REPLACE INTO networks VALUES(?,?,?,?,?)',
                           (pmid,kind,page,s.now_stamp(),compact(data)))
            return jsonify(data)
        if op in ('settings','batch','watch','refresh'):
            start()
        return jsonify(ok=True)
