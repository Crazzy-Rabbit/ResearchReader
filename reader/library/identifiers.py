"""Read local bibliographic identifiers. No network imports or outbound text."""
import re
from pathlib import Path
from reader.pdf import engine as pdfengine

DOI=re.compile(r'(?i)(?<![\w.])10\.\d{4,9}/[a-z0-9._;()/:+-]{2,140}')
PRIVATE=re.compile(r'(?i)confidential|unpublished|do not distribute|submitted manuscript|not for distribution|未发表|保密|学位论文|毕业论文|手稿|dissertation|doctoral thesis')
def identify(path, category='', journal=''):
    """Only one unambiguous identifier on the first page qualifies for batch lookup."""
    if PRIVATE.search(category+' '+journal):
        return '',True
    try:
        with pdfengine.open(Path(path)) as doc:
            first=doc[0].get_text()[:11000]
            meta=doc.metadata or {}
            subject=meta.get('subject') or ''
            if PRIVATE.search(first[:3200]+' '+subject):
                return '',True
            lead=re.split(r'(?im)^\s*(?:references|bibliography|参考文献)\s*$',first)[0]
            ids=set()
            for match in DOI.finditer(subject+'\n'+lead):
                token=match[0].lower().rstrip('.;:')
                if token.endswith(')') and '(' not in token:
                    token=token[:-1]
                if not re.fullmatch(r'10\.\d{4,9}/[a-z0-9][a-z0-9._;()/:+-]{1,94}',token):
                    continue
                ids.add(token)
            if len(ids)==1:
                return ids.pop(),False
            if not ids:
                pm=re.search(r'(?i)\bPMID\s*:\s*([0-9]{5,9})\b',lead[:3500])
                if pm:
                    return pm[1],False
    except Exception:
        pass
    return '',False
