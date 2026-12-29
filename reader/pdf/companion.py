"""Read-only text anchors for the two panes. Never copy an inference into a note."""
from collections import defaultdict
from functools import lru_cache
import re

from reader.pdf import lens, crossref


def hint(rows, documents, symbol, digest, page):
    """Manual anchors take precedence, including confirmations in a supplement."""
    def rank(row):
        return (row['digest'] != digest, abs(row['page']-page), row['page']>page)

    same = [x for x in rows if x['symbol'] == symbol]
    if same:
        x=min(same, key=rank)
        return dict(confirmed=True, digest=x['digest'], page=x['page'], rect=x['rects'][0],
                    text=x['quote'][:460], count=len(same))

    # Read the current document first. Do not infer a meaning from other papers.
    for sha in sorted(documents, key=lambda d:d!=digest):
        try:
            hits=lens.lookup(documents[sha],sha,symbol,{})
        except (ValueError,OSError,RuntimeError):
            continue
        likely=[x for x in hits if x['tag']]
        if not likely:
            continue
        x=min(likely,key=lambda item:(abs(item['page']-page),item['page']>page)) if sha==digest else likely[0]
        before=re.split(r'(?<=[.!?。！？])\s+',x['before'])[-1][-95:]
        after=re.split(r'(?<=[.!?。！？])\s+(?=[A-Z\u4e00-\u9fff])',x['after'])[0][:205]
        return dict(confirmed=False, digest=sha, page=x['page'], rect=x['rect'],
                    text=(before+x['word']+after).strip(), count=len(likely))
    return None


# Keep the S in equation numbers (Eq. 2 is not Eq. S2). A supplementary
# figure can be called "Supplementary Figure 2", "Fig. S2" or "Figure 2" in the appendix.
_label = re.compile(
    r'(?<![a-z0-9])(?:(supplementary|supplemental|supp\.?|补充|附)\s*)?'
    r'(figures?|figs?|tables?|tabs?|notes?|methods?|appendix|app|sections?|sec|equations?|eqs?|'
    r'theorem|thm|lemma|lem|proposition|prop|corollary|definition|assumption|'
    r'图|表|附录|章节|注|说明|方法|公式|定理|引理|命题|推论|定义|假设)'
    r'\.?\s*[（(]?\s*([a-z]?\d{1,4}(?:[.-]\d{1,4}){0,3}[a-z]?|[a-z](?:\.\d+)*)(?![a-z0-9])',re.I)
_types = {
    '图':'F','表':'T','注':'N','说明':'N','方法':'M','附录':'A','章节':'S','公式':'E',
    '定理':'Theorem','引理':'Lemma','命题':'Proposition','推论':'Corollary','定义':'Definition','假设':'Assumption',
    'thm':'Theorem','lem':'Lemma','prop':'Proposition',
}
_prefix={'fig':'F','tab':'T','not':'N','met':'M','app':'A','sec':'S','eq':'E'}
_eqline=re.compile(r'[（(]\s*([a-z]?\d{1,4}(?:[.-]\d+)*[a-z]?)\s*[）)]\s*$',re.I)
_short=re.compile(r'(?<!\w)(?:supplementary|supplemental|supp\.?|补充)\s*(methods?|notes?|方法|说明)(?![\w]|\s+\d)',re.I)


def anchors(rows, supplement):
    data=defaultdict(list)
    seen=set()
    for page,lines in enumerate(rows,1):
        for i,(line,rect) in enumerate(lines):
            if not rect:continue
            def add(key,role,label):
                addr=(key,page,role)
                if addr in seen or len(seen)>=4500:return
                seen.add(addr)
                data[key].append(dict(page=page,rect=rect,role=role,label=label[:52],text=line[:165]))
            cap=crossref.find_caption(line)
            if cap and cap['confidence']>=3:
                add(cap['key'],'target',cap['raw'])
            prev=lines[i-1][0] if i else ''
            m=_eqline.search(line)
            if m and re.search(r'[=∝∼≈≡∈≤≥]',line[:m.start()] or prev):
                add('E'+m[1].upper(),'target','公式 ('+m[1]+')')
            for match in _short.finditer(line):
                kind='M0' if match[1].lower().startswith(('m','方')) else 'N0'
                if not cap:add(kind,'mention',match[0])
            # A PDF text line can end immediately before its reference number.
            text=line+(' '+lines[i+1][0][:24] if i+1<len(lines) else '')
            for m in _label.finditer(text):
                if m.start()>=len(line):break
                word=m[2].lower()
                kind=_types.get(word,_prefix.get(word[:3],_prefix.get(word[:2],word.title())))
                num=m[3].upper()
                if not any(x.isdigit() for x in num) and kind!='A':continue
                if kind in ('F','T','N','M','S'):
                    if kind in ('F','T'):num=re.sub(r'(?<=\d)[A-Z]$','',num)
                    if not supplement and not m[1] and not num.startswith('S') and not cap:
                        if not re.search(r'\b(?:supplement|supplementary|appendix)\b',text,re.I):continue
                    num=re.sub('^S(?=[0-9])','',num)
                k=kind+num
                if cap and cap['key']==k and cap['confidence']>=3:continue
                proof=(re.search(r'(?:proof\s+of\s+(?:the\s+)?|证明\s*)$',text[:m.start()],re.I)
                       or re.match(r'\s*的?证明',text[m.end():]) or (m.start()==0 and prev.lower()=='proof of'))
                role='proof' if proof else 'mention'
                if len(kind)>1 and m.start()==0 and not proof:role='target'
                label=m[0].rstrip()
                if kind=='E':label='公式 ('+num+')'
                add(k,role,label)
    return data


@lru_cache(maxsize=6)
def catalogue(path,stamp,digest,supplement):
    return anchors(lens.lines(path,stamp,digest),supplement)


def related(left,right):
    pairs=[]
    for key,a in left.items():
        b=right.get(key,[])
        if not b:continue
        if not any(x['role']!='mention' for x in a+b):continue
        # Do not pair two independent legends of the same number.
        if len(key)>=2 and key[0] in 'FTNMS' and key[1].isdigit():
            if all(x['role']=='target' for x in a+b):continue
        pairs.append(dict(key=key,left=a,right=b))
    return pairs
