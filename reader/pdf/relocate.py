"""Propose anchors in a second edition. Never edit or remove the original mark."""
import json,re,time,uuid
from difflib import SequenceMatcher
from collections import OrderedDict
from reader.pdf import engine as pdfengine
from flask import jsonify,request
from reader import storage as s
from reader.library import versions as v
from reader.pdf.annotations import _values

def pair(db,b):
    files={x['id']:x for x in v.file_rows(db) if x['id']==x['root'] or x['kind']=='其他版本'}
    a,c=files.get(b['src']),files.get(b['dst'])
    if not a or not c or a['digest']==c['digest']:raise ValueError('请选择不同的正文或其他版本。')
    return a,c

def anchors(text,quote,manual=False):
    q=v.clean(quote)
    if len(q)<4:return
    # Exact, including repeats. Approximate candidates are never auto-approved.
    hits=list(re.finditer(re.escape(q),text))
    if hits:
        for m in hits[:20]:yield m.start(),m.end(),1
        return
    if manual or not 16<=len(q)<=1500:return
    lower=text.lower()
    # Restrict comparisons to windows anchored by a common substring.
    seeds=[(k,q[k:k+8].lower()) for k in range(0,len(q)-7,max(6,len(q)//10))]
    seen=[]
    for k,seed in seeds:
        at=lower.find(seed)
        if at<0:continue
        offset=at-k
        if any(abs(offset-n)<len(q)*.5 for n in seen):continue
        seen.append(offset)
        margin=max(12,len(q)//3)
        start=max(0,offset-margin)
        snippet=text[start:offset+len(q)+margin]
        blocks=[b for b in SequenceMatcher(None,q,snippet,autojunk=False).get_matching_blocks() if b.size>=3]
        if not blocks:continue
        left=blocks[0].b;right=blocks[-1].b+blocks[-1].size
        score=2*sum(b.size for b in blocks)/(len(q)+right-left)
        if score>=.72 and right-left>=.65*len(q):
            yield start+left,start+right,score

def propose(a,c,marks,existing,phrase):
    items=[]
    with pdfengine.open(v.verified(a)) as source,pdfengine.open(v.verified(c)) as target:
        if source.needs_pass or target.needs_pass:raise ValueError('无法读取加密的 PDF。')
        for m in marks:
            item=dict(id=m['id'],rev=m['rev'],page=m['page'],quote=m['quote'],note=m['note'],
                      style=m['style'],tint=m['tint'],original=json.loads(m['rects']),hits=[],reason='')
            items.append(item)
            if m['style']=='line':item['reason']='手绘线不自动迁移'
            elif not 1<=m['page']<=len(source):item['reason']='原页码无效'
            elif not phrase and (len(v.clean(m['quote']))<4 or v.clean(m['quote']) not in v.characters(source[m['page']-1])[0]):
                item['reason']='原句过短或原版文字层不匹配，请手动查找'
        pending=[x for x in items if not x['reason']]
        if not pending:return items
        for page in target:
            text,coords=v.characters(page)
            for x in pending:
                for l,r,score in anchors(text,phrase or x['quote'],bool(phrase)):
                    rects=v.boxes(page,coords[l:r])
                    if not rects:continue
                    n=page.number+1
                    quote=x['quote'] if not phrase and score==1 else text[l:r]
                    if phrase or score<1:
                        parts=[]
                        for box in rects:
                            area=pdfengine.Rect(*(u*d for u,d in zip(box,(page.rect.width,page.rect.height)*2)))*page.derotation_matrix
                            parts.append(page.get_textbox(area+(-.4,-.4,.4,.4)).strip())
                        original=' '.join(parts)
                        if v.clean(original)==text[l:r]:quote=original
                        elif phrase:quote=phrase
                    hit=dict(page=n,rects=rects,quote=quote,score=round(score*100,1),exact=score==1,
                             duplicate=(n,v.clean(quote),x['note']) in existing)
                    x['hits'].append(hit)
                    x['hits'].sort(key=lambda h:(not h['exact'],-h['score']))
                    del x['hits'][20:]
        for x in pending:
            if not x['hits']:x['reason']='没有可靠定位，请尝试查找目标版原句'
            elif not phrase and x['hits'][0]['exact']:x['hits']=[h for h in x['hits'] if h['exact']]
    return items

def register(app):
    pending=OrderedDict()
    @app.post('/api/relocate')
    def move():
        b=request.get_json()
        with s.connect() as db:
            s.check_epoch(db,b)
            a,c=pair(db,b)
            identity=(b['epoch'],a['digest'],c['digest'])
            if b['op']=='preview':
                phrase=b.get('phrase','').strip()
                if phrase and not 4<=len(v.clean(phrase))<=1500:raise ValueError('请填写 4 至 1500 个非空白字符。')
                marks=[dict(r) for r in db.execute('SELECT * FROM pdf_marks WHERE digest=? ORDER BY page,id',(a['digest'],))
                       if not phrase or r['id']==b['mark']]
                existing={(p,v.clean(q),t) for p,q,t in db.execute('SELECT page,quote,note FROM pdf_marks WHERE digest=?',(c['digest'],))}
            elif b['op']!='apply' or b.get('confirm') is not True or not b.get('choices'):raise ValueError('请先核对并确认。')
        if b['op']=='preview':
            items=propose(a,c,marks,existing,phrase)
            token=uuid.uuid4().hex
            with s.LOCK:
                for k in list(pending):
                    if pending[k][0]<time.monotonic():pending.pop(k)
                if len(pending)>=100:pending.popitem(last=False)
                pending[token]=(time.monotonic()+1800,identity,{x['id']:x for x in items})
            return jsonify(items=items,token=token)
        v.verified(a);v.verified(c)
        with s.LOCK,s.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            s.check_epoch(db,b)
            if pair(db,b)!=(a,c):raise s.Conflict('版本已变更。')
            added=0
            seen=set()
            for choice in b['choices']:
                info=pending.get(choice['token'])
                i=choice['id'];j=choice['hit']
                if not info or info[0]<time.monotonic() or info[1]!=identity or i not in info[2]:
                    raise s.Conflict('定位已过期，请重新预览。')
                item=info[2][i]
                if i in seen or type(j)!=int or not 0<=j<len(item['hits']):raise ValueError('请为每条批注选择一个位置。')
                seen.add(i)
                h=item['hits'][j]
                m=db.execute('SELECT * FROM pdf_marks WHERE digest=? AND id=? AND rev=?',(a['digest'],i,item['rev'])).fetchone()
                if not m:raise s.Conflict('原批注已变更，请重新预览。')
                if any(v.clean(q)==v.clean(h['quote']) for q, in db.execute(
                        'SELECT quote FROM pdf_marks WHERE digest=? AND page=? AND note=?',(c['digest'],h['page'],m['note']))):
                    continue
                values=_values(dict(dict(m),page=h['page'],rects=h['rects'],quote=h['quote']))
                new=db.execute('INSERT INTO pdf_marks(digest,page,style,tint,rects,quote,note) VALUES(?,?,?,?,?,?,?)',
                               (c['digest'],*values)).lastrowid
                if m['tint']=='red':
                    db.execute('INSERT INTO solved_marks(mark,solved_at) SELECT ?,solved_at FROM solved_marks WHERE mark=?',(new,i))
                added+=1
        return jsonify(added=added)
