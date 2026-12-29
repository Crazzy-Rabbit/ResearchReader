'use strict';
let webState={online:true,records:{},watches:[]}, netTimer;
const publicInfo=id=>webState.records[id]||{};
const bookInfo=r=>publicInfo(r.id).data||{};
function printJournal(r){
  const p=bookInfo(r), j=r.journal||p.journal||'';
  return [j,!/\b(19|20)\d\d\b/.test(j)&&p.year].filter(Boolean).join(' ');
}
const remote=(op,data={})=>api('web/'+op,{...data,epoch:state.epoch});
const webDate=s=>(s||'').slice(0,16);
const niceTerm={topic:'研究主题',author:'作者',journal:'期刊'};
const previewTerms=['multi-ancestry GWAS','summary-data-based Mendelian randomization','multi-ancestry fine-mapping','molecular QTL mapping','hearing loss GWAS'];
const fullTerm=(kind,t)=>kind==='topic'?t:'"'+t.replaceAll('"','')+'"'+(kind==='author'?'[Author]':'[Journal]');
const privacyButton=()=>`<button data-net-settings>${webState.online?'联网设置':'离线 · 联网设置'}</button>`;
const webAction=async(button,fn)=>{
  if(button.disabled)return;
  const txt=button.innerHTML;
  button.disabled=true;button.textContent='请稍候…';
  try{await fn();}
  catch(e){showError(e);}
  finally{button.innerHTML=txt;button.disabled=false;}
};
async function updateWeb(){
  const next=await api('web/state');
  if(!state||next.epoch!==state.epoch)return;
  const toggled=webState.online!==next.online;
  const changed=webState.running&&!next.running;
  webState=next;clearTimeout(netTimer);
  const unread=next.watches.reduce((n,w)=>n+w.fresh,0);
  const tab=$('[data-view=follow]');
  tab.innerHTML=icon('follow')+'文献追踪'+(unread?`<span class="web-count">${unread}</span>`:'');
  if(!next.running&&$('#watch-list'))renderWatchList();
  if($('#net-progress'))$('#net-progress').textContent=progress();
  if(toggled){
    if(view==='online')onlineSearch();
    if(view==='follow')tracking();
  }
  if(changed){
    if($('#watch-list'))renderWatchList();
    if($('#feed-results'))readFeed();
    if(modal.open&&$('#web-options'))webSettings(false);
    if($('#publication')?.dataset.num&&modal.open&&!$('#publication').contains(document.activeElement))publication(record($('#publication').dataset.num));
    if($('#rows')&&view==='library')results();
  }
  if(next.running)netTimer=setTimeout(()=>updateWeb().catch(()=>{}),2400);
}
function progress(){
  const arr=Object.values(webState.records);
  const n=arr.filter(x=>x.data.title).length, queue=arr.filter(x=>x.queued).length;
  const review=arr.filter(x=>x.proposal.title).length, failed=arr.filter(x=>x.problem).length;
  return [webState.stage?webState.stage+'中':'',`已补全 ${n} 篇`,queue?'待查 '+queue+' 篇':'',review?'待确认 '+review+' 篇':'',failed?'未找到或失败 '+failed+' 篇':''].filter(Boolean).join(' · ');
}
async function webSettings(reload=true){
  if(reload)await updateWeb();
  const candidates=Object.values(webState.records).filter(x=>!x.private&&x.ident&&!x.data.title&&!x.proposal.title);
  const issues=Object.entries(webState.records).filter(([k,x])=>record(k)&&!x.private&&(x.proposal.title||x.problem));
  const enabled=webState.online;
  dialog('联网与书目补全',`<div id="web-options">
    <div class="net-config"><label><input type="checkbox" id="net-enabled" ${enabled?'checked':''}>允许联网查询</label>
    <small>只发送 DOI、PMID、PMCID 或你输入的查询和追踪条件。PDF、文件名、笔记、批注和截图只在本机处理。</small></div>
    <div class="net-config"><label><input type="checkbox" id="net-auto" ${webState.auto?'checked':''} ${enabled?'':'disabled'}>自动补全新入库 PDF</label>
    <small>在本机识别单一 DOI 或 PMID，跳过标记为「仅本地」的文献。新增书目信息独立保存，不更改现有标题或笔记。</small></div>
    <div class="net-config"><h3>已有文献</h3><p class="muted" id="net-progress">${esc(progress())}</p>
    <div class="row"><button class="primary" id="fill-all" ${candidates.length&&enabled?'':'disabled'}>批量补全 · ${candidates.length} 篇</button>
    ${Object.values(webState.records).some(x=>x.queued)?'<button id="cancel-fill">停止队列</button>':''}</div></div>
    ${issues.length?`<details class="match-issues"><summary>查看待确认或未成功的匹配（${issues.length}）</summary>${issues.map(([k,x])=>`<button data-record="${k}">${code(k)} · ${x.proposal.title?'待确认':'未成功'}　${esc(record(k).alias||record(k).title)}</button>`).join('')}</details>`:''}
    <div class="error" hidden></div></div>`);
  modal.addEventListener('close',()=>{if(!modal.open&&$('#web-options'))modal.replaceChildren();},{once:true});
  $('#net-enabled').onchange=async e=>{await remote('settings',{online:e.target.checked});await webSettings();};
  $('#net-auto').onchange=async e=>{await remote('settings',{auto_fill:e.target.checked});await webSettings();};
  $('#fill-all').onclick=async()=>{
    if(!await ask('为已有文献补全书目？',`将按顺序查询 ${candidates.length} 个文献标识。题名不一致时保留候选结果供你核对。可随时停止队列。`,'开始查询'))return;
    await remote('batch');await webSettings();
  };
  if($('#cancel-fill'))$('#cancel-fill').onclick=async()=>{await remote('cancel');await webSettings();};
}
function identifiersHTML(p){
  const a=(url,label)=>webState.online?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`:esc(label);
  return [p.doi&&a('https://doi.org/'+encodeURI(p.doi),'DOI '+p.doi),p.pmid&&a('https://pubmed.ncbi.nlm.nih.gov/'+encodeURIComponent(p.pmid)+'/','PMID '+p.pmid),p.pmcid&&a('https://pmc.ncbi.nlm.nih.gov/articles/'+encodeURIComponent(p.pmcid)+'/','PMC 全文')].filter(Boolean).join('　');
}
function bibliographic(p,expanded=false){
  return `<div class="biblio">
    <div class="pub-journal">${esc([p.journal,p.date||p.year,p.oa?'开放获取':'',p.cited!=null?'被引 '+p.cited+' 次':''].filter(Boolean).join('　·　'))}</div>
    <h3 lang="en">${esc(p.title)}</h3>
    ${p.authors?`<div class="authors" title="${esc(p.authors)}">${esc(p.authors)}</div>`:''}
    <div class="pub-ids">${identifiersHTML(p)}</div>
    ${p.abstract?`<details ${expanded?'open':''}><summary>查看摘要</summary><div class="abstract" lang="en">${esc(p.abstract)}</div></details>`:''}
    </div>`;
}
function publication(r){
  const box=$('#publication');
  if(!box||!r)return;
  box.dataset.num=r.id;
  const info=publicInfo(r.id), item=info.data||{}, can=webState.online&&!info.private;
  const current=info.ident||item.doi||item.pmid||'';
  box.innerHTML=`<div class="pub-tools">
      <strong>书目信息</strong>
      ${item.pmid&&!info.private?'<button class="plain" id="trail">引用关系 ↗</button>':''}
      ${item.pmcid&&item.oa&&!r.pdf&&can?'<button class="plain" id="oa-fetch">获取 PDF</button>':''}
      <label title="禁止自动查询和手动补全"><input id="only-local" type="checkbox" ${info.private?'checked':''}>仅本地</label>
    </div>
    ${item.title?bibliographic(item):''}
    ${info.proposal?.title?`<div class="proposal"><b>题名或标识需要核对</b>${bibliographic(info.proposal)}
      <button class="primary" data-approve="yes">确认匹配</button> <button data-approve="no">忽略</button></div>`:''}
    ${can?`<details ${!item.title&&!info.proposal?.title?'open':''}><summary>${item.title?'更新书目':'通过 DOI 或 PMID 补全'}</summary>
      <form class="id-form"><input name="ident" required aria-label="DOI 或 PMID" placeholder="输入 DOI 或 PMID" value="${esc(current)}"><button>查询</button></form></details>`:
      `<small>${info.private?'已停止查询此文献':'联网已关闭　<button class="plain" data-net-settings>联网设置</button>'}</small>`}
    ${info.problem?`<small>${esc(info.problem)}</small>`:''}<div class="error" hidden></div>`;
  const reload=async()=>{await updateWeb();if(box.isConnected)publication(r);};
  $('#only-local').onchange=async e=>{await remote('private',{id:r.id,value:e.target.checked});await reload();};
  if($('.id-form',box))$('.id-form',box).onsubmit=e=>{
    e.preventDefault();const form=e.target;
    webAction($('button',form),async()=>{await remote('lookup',{id:r.id,ident:form.elements.ident.value});await reload();});
  };
  $$('[data-approve]',box).forEach(btn=>btn.onclick=()=>webAction(btn,async()=>{
    await remote('review',{id:r.id,accept:btn.dataset.approve==='yes'});await reload();
  }));
  if($('#trail'))$('#trail').onclick=()=>relationsPanel(item,r.id);
  if($('#oa-fetch'))$('#oa-fetch').onclick=()=>savePanel(item,true,r);
}
function localMatch(p){
  const normTitle=t=>String(t||'').toLowerCase().replace(/[\p{P}\s]/gu,'');
  const title=normTitle(p.title);
  return state.records.find(r=>{
    const b=bookInfo(r);
    return p.doi&&b.doi&&p.doi.toLowerCase()===b.doi.toLowerCase()||p.pmid&&p.pmid===b.pmid||
      title.length>11&&[r.title,b.title].some(v=>normTitle(v)===title);
  });
}
function savePanel(p,pdf,existing=localMatch(p)){
  if(existing&&hasDraft(existing.id)){toast('请先保存这篇文献的草稿');edit(existing.id);return;}
  dialog(pdf?'获取开放全文':existing?'加入科研项目':'加入文献库',`
    <h3>${esc(p.title)}</h3><p class="muted">${existing?code(existing.id)+' · 沿用已有文献':'收录为未读文献，保留公开书目信息'}</p>
    <label class="field">科研项目<select id="destination"><option value="">不指定项目</option>${state.projects.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
    ${pdf?`<label class="field web-path">PDF 保留位置<select id="ref-path"><option value="">仅存入文献库</option></select></label>
    <small>仅从开放资源库下载，受限文章请通过期刊或机构访问。</small>`:''}
    <div class="error" hidden></div><div class="section"><button class="primary" id="save-public">${pdf?'下载并收录':'确认加入'}</button></div>`);
  if(pdf){
    const select=$('#ref-path');
    api('web/directories').then(dirs=>{for(const d of dirs)select.add(new Option('同时保存至首个同步目录'+(d==='.'?'':' / '+d),d));});
  }
  $('#save-public').onclick=e=>webAction(e.currentTarget,async()=>{
    const row=await remote('add',{item:p,pdf,directory:$('#ref-path')?.value,project:Number($('#destination').value)});
    replaceRecord(row);await updateWeb();folders();
    if(modal.open&&$('#save-public'))modal.close();
    if(view==='library'||view==='search')results();
    if(view==='online')paintSearch();
    if(view==='follow')readFeed();
    toast(code(row.id)+(pdf?' · 已关联开放全文':' · 已加入文献库'));
  });
}
function webResults(container,data,pageNum,loadPage,trail=false){
  const actions=(p,i)=>{
    const r=localMatch(p),local=r&&publicInfo(r.id).private;
    return `<div class="result-actions" data-index="${i}">
      ${p.refkey?`<button class="plain" data-viewed="${i}">${p.viewed?'已浏览 ✓':'标为已浏览'}</button>`:''}
      ${r?`<button class="known" data-record="${r.id}">已收录 · ${code(r.id)}</button>`:'<button data-public="add">＋ 加入文献库</button>'}
      ${!local&&p.oa&&p.pmcid&&!r?.pdf&&webState.online?'<button data-public="pdf">获取 PDF</button>':''}
      ${!trail&&!local&&p.pmid?'<button class="plain" data-public="trail">引用关系</button>':''}
      ${r&&!local?'<button class="plain" data-public="project">加入项目</button>':''}</div>`;
  };
  const total=Number(data.total)||0;
  container.innerHTML=`<div class="web-summary">${esc(data.source||'Europe PMC')} · ${total.toLocaleString()} 条${data.cached?' · 本地缓存 '+esc(webDate(data.cached)):''}</div>
    ${data.items.map((p,i)=>`<article class="web-item panel">${p.terms?`<small class="feed-label">${p.fresh?'● 新增　':''}${esc(p.terms.join(' · '))}</small>`:''}${bibliographic(p)}${actions(p,i)}</article>`).join('')||'<p class="empty panel">没有匹配的文献</p>'}
    ${pageNum>1||data.more?`<div class="web-pager"><button data-step="-1" ${pageNum>1?'':'disabled'}>上一页</button>${pageNum}<button data-step="1" ${data.more?'':'disabled'}>下一页</button></div>`:''}`;
  $$('[data-step]',container).forEach(b=>b.onclick=()=>{
    loadPage(pageNum+Number(b.dataset.step));
    if(trail)modal.scrollTop=0;else window.scrollTo(0,0);
  });
  $$('[data-viewed]',container).forEach(btn=>btn.onclick=async()=>{
    const p=data.items[btn.dataset.viewed];
    await remote('viewed',{ref:p.refkey,clear:p.viewed});readFeed();
  });
  $$('article.web-item details',container).forEach(d=>d.ontoggle=async()=>{
    const btn=$('[data-viewed]',d.closest('article'));if(!d.open||!btn)return;
    const p=data.items[btn.dataset.viewed];if(p.viewed)return;
    await remote('viewed',{ref:p.refkey});p.viewed=true;btn.textContent='已浏览 ✓';
  });
  $$('[data-public]',container).forEach(b=>b.onclick=()=>{
    const p=data.items[b.parentElement.dataset.index];
    if(b.dataset.public==='trail')relationsPanel(p,localMatch(p)?.id);else savePanel(p,b.dataset.public==='pdf');
  });
}
function relationsPanel(p,id){
  dialog('引用关系',`<h3>${esc(p.title)}</h3><div class="trail-tabs">
    <button data-trail="references">参考文献</button><button data-trail="citations">引用本文</button>
    <button class="plain" id="force-trail" ${webState.online?'':'disabled'}>刷新</button></div><div id="trail-out"></div>`,true);
  let kind='references',current=1,serial=0;
  const area=$('#trail-out');
  async function run(n,force=false){
    const token=++serial;current=n;
    $$('[data-trail]').forEach(el=>el.classList.toggle('sel',el.dataset.trail===kind));
    area.innerHTML='<p class="empty">正在查找引用关系…</p>';
    try{
      const res=await remote('relations',{pmid:p.pmid,kind,id,page:n,force});
      if(token===serial)webResults(area,res,n,run,true);
    }catch(e){if(token===serial)area.textContent=e.message;}
  }
  $$('[data-trail]').forEach(el=>el.onclick=()=>{kind=el.dataset.trail;run(1);});
  $('#force-trail').onclick=()=>run(current,true);
  run(1);
}

const searchSession={text:'',kind:'topic',data:null,n:1,busy:false,error:''};
const watchFilter={sub:0,n:1,fresh:false,filters:{}};
let feedSeq=0;
function kindList(selected){
  return Object.entries(niceTerm).map(([k,v])=>`<option value="${k}" ${selected===k?'selected':''}>${v}</option>`).join('');
}
function onlineSearch(){
  const q=searchSession;
  heading('在线检索','搜索 PubMed 文献，按近期发表优先显示',privacyButton());
  page.innerHTML=`<div class="panel discover-panel">
    <form class="query-line" id="web-search"><select aria-label="检索类型" name="kind">${kindList(q.kind)}</select>
    <input autocomplete="off" type="search" name="term" required maxlength="500" value="${esc(q.text)}" placeholder="关键词、DOI、PMID 或 PubMed 检索式">
    <button class="primary" ${webState.online?'':'disabled'}>${icon('search')}检索</button></form>
    <div class="suggestions">${previewTerms.slice(0,4).map(t=>`<button>${esc(t)}</button>`).join('')}</div>
  </div>
  <div id="web-output"></div>`;
  const form=$('#web-search');
  form.onsubmit=e=>{e.preventDefault();q.kind=form.elements.kind.value;q.text=form.elements.term.value.trim();runSearch(1);};
  $$('.suggestions button').forEach(b=>b.onclick=()=>{form.elements.kind.value='topic';form.elements.term.value=b.textContent;if(webState.online)form.requestSubmit();});
  paintSearch();
}
async function runSearch(n){
  const q=searchSession;
  const seq=q.seq=(q.seq||0)+1;
  q.n=n;q.busy=true;q.error='';q.data=null;paintSearch();
  try{
    const res=await remote('search',{term:fullTerm(q.kind,q.text),page:n});
    if(seq===q.seq)q.data=res;
  }catch(e){if(seq===q.seq)q.error=e.message;}
  finally{if(seq===q.seq){q.busy=false;paintSearch();}}
}
function paintSearch(){
  const q=searchSession,out=$('#web-output');if(!out)return;
  if(q.busy){out.innerHTML='<p class="empty">正在检索公开书目…</p>';return;}
  if(q.error){out.innerHTML=`<p class="error">${esc(q.error)}</p>`;return;}
  if(!q.data){
    out.innerHTML=`<div class="net-hint">${icon('check')}${webState.online?'仅发送检索条件。已收录的结果将在本机匹配，不上传文献和笔记。':'当前已关闭联网，可在联网设置中开启。'}</div>`;return;
  }
  out.innerHTML=`<div class="section"><h2>${esc(q.text)}</h2><button class="plain" id="watch-this">${icon('follow')}追踪此检索</button></div><div id="hits"></div>`;
  $('#watch-this').onclick=()=>createWatch(q.kind,q.text);
  webResults($('#hits'),q.data,q.n,runSearch);
}
async function createWatch(kind,term){
  await remote('watch',{kind,term});await updateWeb();
  watchFilter.sub=webState.watches.find(w=>w.kind===kind&&w.term===term)?.id||0;watchFilter.n=1;watchFilter.fresh=false;
  go('follow');
}
function tracking(){
  heading('文献追踪','按主题、期刊或作者追踪新发表的论文',privacyButton());
  page.innerHTML=`<div class="panel discover-panel">
    <form class="query-line" id="follow-form"><select name="kind" aria-label="追踪类型">${kindList('topic')}</select>
    <input required name="term" autocomplete="off" maxlength="400" placeholder="输入关键词或 PubMed 检索式">
    <button class="primary">${icon('plus')}添加追踪</button></form>
    <div id="watch-list"></div></div>
    <div class="watch-tools"><select id="which-feed" aria-label="选择追踪"></select>
    <label><input type="checkbox" id="fresh-feed" ${watchFilter.fresh?'checked':''}>仅看新增</label>
    <button class="plain" id="seen">清除新增标记</button>
    <button class="plain" id="refresh-feed" ${webState.online?'':'disabled'}>${icon('sync')}检查更新</button></div>
    <details class="feed-extra panel"><summary>筛选追踪结果</summary><form id="feed-filters">
      <input name="journal" placeholder="期刊"><input name="authors" placeholder="作者"><input name="include" placeholder="包含词，逗号分隔"><input name="exclude" placeholder="排除词，逗号分隔">
      <select name="days"><option value="">全部发表时间</option><option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option></select>
      <label><input name="newonly" type="checkbox">仅未收录</label><label><input name="hidden" type="checkbox">隐藏已浏览</label>
      <button type="reset">重置</button></form></details>
    <div id="feed-results"></div>`;
  const feed=$('#feed-filters');
  for(const e of feed.elements){if(e.type==='checkbox')e.checked=!!watchFilter.filters[e.name];else if(e.name)e.value=watchFilter.filters[e.name]||'';}
  feed.parentElement.open=Object.values(watchFilter.filters).some(Boolean);
  let timer;
  feed.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{watchFilter.filters=Object.fromEntries(new FormData(feed));readFeed(1);},230);};
  feed.onreset=()=>{watchFilter.filters={};readFeed(1);};
  feed.onsubmit=e=>e.preventDefault();
  const form=$('#follow-form');
  form.elements.kind.onchange=()=>{form.elements.term.placeholder={topic:'输入关键词或 PubMed 检索式',journal:'例如 Nature Genetics',author:'例如 Yang J'}[form.elements.kind.value];};
  form.onsubmit=e=>{e.preventDefault();createWatch(form.elements.kind.value,form.elements.term.value.trim());};
  $('#which-feed').onchange=e=>{watchFilter.sub=Number(e.target.value);readFeed(1);};
  $('#fresh-feed').onchange=e=>{watchFilter.fresh=e.target.checked;readFeed(1);};
  $('#seen').onclick=async()=>{await remote('seen',{id:watchFilter.sub});await updateWeb();renderWatchList();readFeed(1);};
  $('#refresh-feed').onclick=e=>webAction(e.currentTarget,async()=>{await remote('refresh',{id:watchFilter.sub});await updateWeb();renderWatchList();readFeed(1);});
  renderWatchList();readFeed();
}
function renderWatchList(){
  const w=webState.watches;
  if(!$('#watch-list'))return;
  if(!w.some(r=>r.id===watchFilter.sub))watchFilter.sub=0;
  $('#which-feed').innerHTML='<option value="0">全部追踪</option>'+w.map(x=>`<option value="${x.id}">${esc(x.term)}</option>`).join('');
  $('#which-feed').value=String(watchFilter.sub);
  $('.watch-tools').hidden=!w.length;
  $('#watch-list').innerHTML=w.map(x=>`<div class="follow-line">
    <span class="pub-journal">${niceTerm[x.kind]}</span>
    <button class="plain" data-feed="${x.id}">${esc(x.term)}</button>
    <small>${x.fresh?x.fresh+' 条新增　':''}${x.error?esc(x.error):!x.attempted||!x.checked?(webState.running?'检查中…':'等待检查'):esc(webDate(x.checked))}</small>
    <button class="plain" data-unwatch="${x.id}" title="取消追踪">${icon('close')}</button></div>`).join('')+
    '<small>打开程序时自动检查，间隔至少 6 小时。追踪结果单独保存，加入文献库后才计入文献总数。</small>';
  $$('[data-feed]').forEach(b=>b.onclick=()=>{watchFilter.sub=Number(b.dataset.feed);$('#which-feed').value=b.dataset.feed;readFeed(1);});
  $$('[data-unwatch]').forEach(b=>b.onclick=async()=>{
    if(!await ask('取消这项追踪？','移除这项追踪及其更新列表，保留已加入文献库的文章。','取消追踪'))return;
    await remote('unwatch',{id:Number(b.dataset.unwatch)});await updateWeb();renderWatchList();readFeed(1);
  });
}
async function readFeed(pageNum=watchFilter.n){
  const area=$('#feed-results'), seq=++feedSeq;
  if(!area)return;
  if(!webState.watches.length){
    area.innerHTML=`<div class="empty">添加第一项追踪，或在「在线检索」中选择「追踪此检索」。</div>`;return;
  }
  watchFilter.n=pageNum;
  const data=await remote('feed',{page:pageNum,id:watchFilter.sub,fresh:watchFilter.fresh,filters:watchFilter.filters});
  if(seq===feedSeq&&area.isConnected)webResults(area,data,pageNum,readFeed);
}
document.addEventListener('click',e=>{if(e.target.closest('[data-net-settings]'))webSettings();});
