"""Read-only navigation through local PDF text. A change of context is not proof of a new meaning."""
import re
from reader.pdf import lens

_SECTION = re.compile(
    r'^(?:(?:\d{1,2}(?:\.\d{1,2}){0,3}|[IVXL]{1,5})[.)]?\s+[^\W\d_].{1,72}'
    r'|(?:supplementary |supplemental )?(?:methods?|results?|discussion|introduction|abstract|background|'
    r'materials and methods|statistical analysis|references|conclusions?)'
    r'|(?:appendix|section|theorem|lemma|proof|definition|supplementary note)\b.{0,70}'
    r'|(?:第[一二三四五六七八九十\d]+[章节]|附录|定理|证明).{0,50}|研究方法|结果|讨论|结论)$',re.I)
_MATH = re.compile(r'[=∑∫∝±≈≥≤≠∼↦→≡∈∏√∞∂∇∓]')
_LABEL = re.compile(r'\(([A-Za-z]?\d{1,3}(?:[.\-]\d{1,3}){0,2}[a-z]?)\)[.,]?\s*$')


def find(term, pages, manual):
    """Return one stop per matching line. Keep a confirmed location even for image-only definitions."""
    rx=lens.pattern(term)
    hits=[]
    section=''
    region=0
    for page,lines in enumerate(pages,1):
        order=[]
        for i,(line,box) in enumerate(lines):
            if _SECTION.fullmatch(line) and not _MATH.search(line) and not line.endswith(('.','。',',')):
                order.append([box[1],i,line,None])
            m=rx.search(line)
            if not m:continue
            left=line[:m.start()]
            right=line[m.end():]
            after=(right+' '+' '.join(t for t,_ in lines[i+1:i+3])).strip()
            defined=lens.definition(left[-85:],after[:100],term)
            tag=_LABEL.search(line)
            formula=bool(_MATH.search(line) and len(re.findall('[a-zA-Z]{4,}',line))<4)
            if defined and len(right.strip())<24:
                right=' '+after[:150]
            item=dict(page=page,rect=box,word=m[0],before=left[-70:],after=right[:130],
                      kind='candidate' if defined else 'use',formula=formula,
                      number=tag[1] if formula and tag else '')
            order.append([box[1],i,'',item])
        for link in manual:
            if link['page']!=page:continue
            box=link['rects'][0]
            # Coalesce an automatic candidate and a confirmed excerpt on the same line.
            same=next((x for x in order if x[3] and x[3]['kind']!='confirmed'
                       and min(x[3]['rect'][2],box[2])>max(x[3]['rect'][0],box[0])
                       and min(x[3]['rect'][3],box[3])>max(x[3]['rect'][1],box[1])),None)
            quote=link['quote']
            m=rx.search(quote)
            data=dict(kind='confirmed',page=page,rect=box,formula=False,number='',
                      before=quote[max(0,m.start()-70):m.start()] if m else '',
                      word=m[0] if m else '',after=quote[m.end():m.end()+150] if m else quote[:165])
            if same:
                data.update(formula=same[3]['formula'],number=same[3]['number'])
                same[3]=data
            else:
                order.append([box[1],len(lines),'',data])
        # Respect PDF reading order for two-column layouts, inserting manual-only anchors by height.
        for entry in order:
            if entry[1]==len(lines):
                entry[1]=next((i-.5 for i,(_,b) in enumerate(lines) if b[1]>=entry[0]),len(lines))
        for _,_,heading,item in sorted(order,key=lambda x:x[1]):
            if heading:
                section=heading
                region+=1
                continue
            if len(hits)>=1600:return dict(items=hits,truncated=True)
            item['section']=section
            item['region']=region
            hits.append(item)
    # Divide a section only at a fresh definition. Keep a formula with its trailing “where …”.
    scope=0
    previous=None
    defined=False
    for i,item in enumerate(hits):
        if item['region']!=previous:
            previous=item['region']
            scope+=1
            defined=False
        if item['kind']!='use':
            if defined:
                scope+=1
                if i and re.search(r'\bwhere\s*$',item['before'],re.I) and hits[i-1]['kind']=='use' and hits[i-1]['formula']:
                    hits[i-1]['scope']=scope
            defined=True
        item['scope']=scope
    return dict(items=hits,truncated=False)


def trace(path,digest,term,links):
    lines=lens.lines(str(path),path.stat().st_mtime_ns,digest)
    manual=[r for r in links if r['digest']==digest and r['symbol']==term]
    return find(term,lines,manual)
