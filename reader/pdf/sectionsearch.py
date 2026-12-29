"""Map a PDF's text blocks to positions in its local, normalized FTS page."""
import re
from reader.pdf.pdf_index import normal,HEADER

NUMBER=re.compile(r'^(?:(?:[A-Z]?\d+(?:\.\d+)*|[IVX]+)[.)、]?\s+|第.{1,5}节\s*)',re.I)
SUPP=re.compile(r'^(?:(?:supplementary|supplemental|supporting|appendix)\s+(?:materials?\s+and\s+)?methods?|补充(?:材料与)?方法|附录方法)(?:\s*\d+)?(?:\s*[.:：|]\s*.*)?$',re.I)
SIM=re.compile(r'^(?:(?:(?:additional|numerical|extensive|further|computer|data|supplementary|statistical|power|performance|results? (?:from|of)|design of|overview of)\s+)*'
               r'simulations?(?:[- ](?:stud(?:y|ies)|data|setup|settings?|parameters?|designs?|analys[ie]s|scenarios?|results?|experiments?|framework|models?|based evaluation|strategies))?'
               r'(?:\s+\d+)?(?:\s+(?:for|of|under|with|in|using)\s+.{1,65})?|(?:数据|数值|计算机)?模拟(?:实验|研究|分析|设计|结果|数据|场景|设置|方案)?)(?:\s*[.:：|]\s*.*)?$',re.I)
SUB=re.compile(r'^(?:(?:real|empirical|observed|actual)[ -]data(?: (?:analys[ie]s|application|example)s?)?|applications?(?: to .+)?|case stud(?:y|ies)|genotyping|quality control|sensitivity analys[ie]s|study (?:population|cohort)|真实数据(?:分析)?|实际应用|实例分析)[.:：]?$',re.I)
CAP=re.compile(r'^(?P<label>(?:(?:extended data|supp(?:lementary|lemental|l)?\.?|supporting)\s+)?'
               r'(?:fig(?:ure)?\.?|table|(?:附|补充)?[图表])\s*(?:[A-Z]{0,2}\d+(?:[.-]\d+)*[A-Z]?|[IVX]+))'
               r'(?=$|\s|[.。:：|、–—-])',re.I)
MENTION=re.compile(r'^\s+(?:shows?|summari[sz]es?|illustrates?|reports?|presents?|displays?|lists?|provides?|describes?|depicts?|contains?|and|or|in|was|is|of|见|显示|中)(?:\b|$)',re.I)


def passages(text,blocks,context=('','')):
    """Offsets refer to the existing page text. Captions end at their block."""
    major,sub=context
    parts=[]
    cursor=0
    for block in blocks:
        cap=''
        first=True
        for raw in block.splitlines():
            if not raw.strip():continue
            line=normal(raw)
            if not line:continue
            heading=False
            if len(line)<280:
                short=NUMBER.sub('',line)
                label=CAP.match(line)
                if label and not MENTION.match(line[label.end():]):
                    cap=label['label']
                    heading=True
                elif SUPP.fullmatch(short):
                    major,sub,cap='suppmethods','',''
                    heading=True
                elif SIM.fullmatch(short):
                    if major in ('references','other','abstract','intro','discussion','conclusions'):
                        major=''
                    cap,sub='', 'simulation'
                    heading=True
                elif match:=HEADER.match(short):
                    if major!='suppmethods' or match.lastgroup!='methods':major=match.lastgroup
                    sub,cap='',''
                    heading=True
                elif SUB.fullmatch(short):
                    cap,sub='',''
                    heading=True
            if not (heading or first):continue
            # CJK normalization and dehyphenation can join the ends of two lines.
            prefix=line[:48].rstrip('-')
            at=text.find(prefix,cursor) if prefix else -1
            if at<0:continue
            parts.append([at,major,sub,cap])
            first=False
            cursor=at+len(prefix)
    if text and (not parts or parts[0][0]):
        parts.insert(0,[0,*context,''])
    return parts,(major,sub)


def spans(text,parts,section,paragraph,supplement):
    """Return contiguous page slices. Never join unrelated headings around a hit."""
    current=None
    for row in parts or [[0,'']]:
        start,major,*rest=row
        sub,cap=rest or ('','')
        if major=='methods' and supplement:major='suppmethods'
        label='captions' if cap else sub or major
        match=(not section or section==label or
               (section=='body' and major!='references') or
               (not cap and (section==major or section=='methods' and major=='suppmethods')))
        if current and (not match or paragraph or current[1:]!=(label,cap)):
            yield text[current[0]:start].strip(),*current[1:]
            current=None
        if match and not current:current=(start,label,cap)
    if current:yield text[current[0]:].strip(),*current[1:]
