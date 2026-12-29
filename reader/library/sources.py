"""Public catalogue clients. No access to files, the local library, or user notes."""
import html
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from xml.etree import ElementTree

BASE={
    "pubmed":"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/",
    "europe":"https://www.ebi.ac.uk/europepmc/webservices/rest/",
    "crossref":"https://api.crossref.org/works/",
    "pmc":"https://pmc-oa-opendata.s3.amazonaws.com/",
}
SIZE=15
lock=threading.Lock()
last_request={}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None


opener=urllib.request.build_opener(NoRedirect())


def get(provider,path,params=None):
    url=BASE[provider]+path
    if params:
        url+='?'+urllib.parse.urlencode(params)
    with lock:
        now=time.monotonic()
        pause=last_request.get(provider,0)+(.42 if provider=='pubmed' else .25)-now
        if pause>0:
            time.sleep(pause)
        last_request[provider]=time.monotonic()
    limit=(85 if provider=='pmc' else 12)*1024*1024
    req=urllib.request.Request(url,headers={'User-Agent':'ResearchReader/2.0'},method='GET')
    try:
        with opener.open(req,timeout=30 if provider=='pmc' else 12) as response:
            data=response.read(limit+1)
            if len(data)>limit:
                raise ValueError('返回内容过大，请改用原文入口。')
            return data
    except urllib.error.HTTPError as err:
        if err.code==429:
            raise ValueError('公共数据库限流，请稍后重试。') from None
        raise ValueError('公共数据库未返回有效结果，请稍后重试。') from None
    except (OSError,TimeoutError):
        raise ValueError('暂时无法连接公共数据库，请检查网络并重试。') from None


def read_json(*args):
    try:
        return json.loads(get(*args))
    except (json.JSONDecodeError,UnicodeError):
        raise ValueError('当前数据源未返回书目，请稍后重试。') from None


def normalize_doi(value):
    value=re.sub(r'^(https?://(?:dx\.)?doi\.org/|doi:\s*)','',str(value or '').strip(),flags=re.I).lower().rstrip('.,')
    return value if re.fullmatch(r'10\.[0-9]{4,9}/[a-z0-9][a-z0-9.\-_/:;()+]{1,145}',value) and '..' not in value else ''


def text(val):
    return ' '.join(html.unescape(re.sub(r'<[^>]{1,300}>',' ',str(val or ''))).split())


def europe_record(r):
    journal=r.get('journalInfo') or {}
    pmid=r.get('pmid') or (r.get('id') if r.get('source')=='MED' else '')
    day=r.get('firstPublicationDate') or ''
    return dict(title=text(r.get('title')),authors=text(r.get('authorString')),
        journal=text((journal.get('journal') or {}).get('title') or r.get('journalTitle') or r.get('journalAbbreviation')),
        year=str(day[:4] or r.get('pubYear') or ''),date=day,
        doi=normalize_doi(r.get('doi')),pmid=str(pmid or ''),pmcid=str(r.get('pmcid') or ''),
        abstract=text(r.get('abstractText')),oa=r.get('isOpenAccess')=='Y' and r.get('hasPDF')!='N',
        volume=text(journal.get('volume') or r.get('volume')),issue=text(journal.get('issue') or r.get('issue')),
        pages=text(r.get('pageInfo')),abbreviation=text((journal.get('journal') or {}).get('medlineAbbreviation') or r.get('journalAbbreviation')),
        cited=r.get('citedByCount'))


def epmc(query,limit=SIZE):
    raw=read_json('europe','search',dict(query=query,format='json',resultType='core',pageSize=limit))
    if 'hitCount' not in raw:
        raise ValueError('请检查检索式')
    return int(raw['hitCount']),[europe_record(x) for x in raw.get('resultList',{}).get('result',[]) if x.get('title')]


def lookup(identifier):
    pmid=bool(re.fullmatch('[1-9][0-9]{0,8}',identifier))
    doi=normalize_doi(identifier)
    if not doi and not pmid:
        raise ValueError('无效的 DOI 或 PMID')
    try:
        _,hits=epmc('SRC:MED AND EXT_ID:'+identifier if pmid else 'DOI:"'+doi+'"',3)
        for item in hits:
            if (pmid and item['pmid']==identifier) or (doi and item['doi']==doi):
                return item
    except ValueError:
        pass
    if pmid:
        data=fetch_articles([identifier])
        if data:
            return data[0]
    if doi:
        r=read_json('crossref',urllib.parse.quote(doi,safe='/')).get('message',{})
        parts=(r.get('published-online') or r.get('published') or {}).get('date-parts',[[]])[0]
        day='-'.join(str(d).zfill(2) for d in parts)
        if r.get('title') and normalize_doi(r.get('DOI'))==doi:
            return dict(title=text(r['title'][0]),journal=text((r.get('container-title') or [''])[0]),
                volume=text(r.get('volume')),issue=text(r.get('issue')),pages=text(r.get('page')),
                abbreviation=text((r.get('short-container-title') or [''])[0]),year=day[:4],date=day,pmid='',pmcid='',doi=doi,oa=False,cited=r.get('is-referenced-by-count'),
                abstract=text(r.get('abstract')),authors=', '.join(text(a.get('name') or
                    (a.get('given','')+' '+a.get('family',''))) for a in r.get('author',[])))
    raise ValueError('未查到这篇文献，请核对 DOI 或 PMID。')


def fetch_articles(ids):
    xml=get('pubmed','efetch.fcgi',dict(db='pubmed',id=','.join(ids),retmode='xml'))
    try:
        root=ElementTree.fromstring(xml)
    except ElementTree.ParseError:
        raise ValueError('无法读取 PubMed 结果') from None
    items=[]
    for art in root.findall('PubmedArticle'):
        def value(path):
            return ' '.join(''.join(x.itertext()) for x in art.findall('.//'+path))
        authors=[(a.findtext('LastName','')+' '+a.findtext('Initials','')).strip() or a.findtext('CollectiveName','')
                 for a in art.findall('.//AuthorList/Author')]
        items.append(dict(pmid=value('MedlineCitation/PMID'),title=value('Article/ArticleTitle'),
            journal=value('Journal/Title'),authors=', '.join(authors),abstract=value('Abstract/AbstractText'),
            year=(value('ArticleDate/Year') or value('PubDate/Year'))[:4],date='',
            doi=normalize_doi(value('ArticleId[@IdType="doi"]')),pmcid=value('ArticleId[@IdType="pmc"]'),
            oa=False,cited=None))
    return items


def search(query,page=1):
    start=(page-1)*SIZE
    try:
        found=read_json('pubmed','esearch.fcgi',dict(db='pubmed',term=query,retmode='json',
                       retmax=SIZE,retstart=start,sort='pub_date')).get('esearchresult')
        if not found or 'count' not in found:
            raise ValueError('检索服务暂不可用')
    except ValueError:
        if start>=990 or ('[' in query and not query.endswith(('[Author]','[Journal]'))):
            raise ValueError('当前 PubMed 接口不可用，请稍后重试。')
        term=query
        for suffix,prefix in [('[Author]','AUTH:'),('[Journal]','JOURNAL:')]:
            if query.endswith(suffix):
                term=prefix+query[:-len(suffix)]
        total,rows=epmc('SRC:MED AND ('+term+') sort_date:y',start+SIZE)
        return dict(items=rows[start:],total=total,more=min(990,total)>start+SIZE,source='Europe PMC · PubMed')
    total=int(found['count'])
    ids=[x for x in found.get('idlist',[]) if re.fullmatch(r'\d{1,9}',x)]
    if not ids:
        return dict(total=total,items=[],more=False,source='PubMed')
    try:
        _,records=epmc('SRC:MED AND ('+' OR '.join('EXT_ID:'+k for k in ids)+')')
    except ValueError:
        records=[]
    mapping={r['pmid']:r for r in records}
    missing=[k for k in ids if k not in mapping]
    if missing:
        mapping.update((r['pmid'],r) for r in fetch_articles(missing))
    items=[mapping[k] for k in ids if k in mapping]
    return dict(items=items,total=total,more=min(9000,total)>start+SIZE,source='PubMed')


def relations(pmid,kind,page=1):
    if kind not in ('references','citations') or not re.fullmatch('[1-9][0-9]{0,8}',pmid):
        raise ValueError('引用查询需要 PMID')
    data=read_json('europe','MED/'+pmid+'/'+kind,dict(page=page,pageSize=SIZE,format='json'))
    key=kind[:-1]
    total=int(data.get('hitCount',0))
    rows=[europe_record(x) for x in data.get(key+'List',{}).get(key,[]) if x.get('title')]
    return dict(total=total,items=rows,more=page*SIZE<total,source='Europe PMC')


def download(pmcid):
    if not re.fullmatch(r'PMC[1-9]\d{0,10}',pmcid):
        raise ValueError('无效的 PMCID')
    _,records=epmc('PMCID:'+pmcid,3)
    if not any(x['pmcid']==pmcid and x['oa'] for x in records):
        raise ValueError('未确认该版本可开放下载。请点击 PMC 全文查看。')
    key=pmcid+'.1'
    try:
        content=get('pmc',key+'/'+key+'.pdf')
        if content.startswith(b'%PDF-') and b'%%EOF' in content[-4096:]:
            return content
    except ValueError:
        pass
    raise ValueError('开放存档中暂无可直接下载的 PDF。请通过 PMC 全文入口查看。')
