'use strict';
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));
window.esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const code = id => 'L'+String(id).padStart(3,'0');
const paths = {
  footprints:'M3 5v5h5M4 10a8 8 0 1 1 1 7M12 7v5l3 2',
  originals:'M3 6h7l2 2h9v12H3zM4 4h6',
  scenes:'M3 4h18v13H3zM7 20h10M10 4v13',
  inbox:'M3 14l3-10h12l3 10v6H3zM3 14h5l2 3h4l2-3h5',
  topics:'M4 5l8-3 8 3-8 3zM3 10l9 3 9-3M3 15l9 3 9-3M3 19l9 3 9-3',
  simlab:'M3 4v16h18M5 17c5-1 4-11 9-11s3 8 7 8M5 10c4 0 5 7 9 7s4-6 7-7',
  lexicon:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14M5 9h4M5 13h3M15 9h4M15 13h2',
  atlas:'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M14.5 9a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0',
  study:'m4 16 12-12a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20H4v-4ZM14 6l4 4M13 20h8',
  review:'M4 10a8 8 0 1 1 1 7M4 5v5h5M12 8v5l3 2',
  online:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3q-8 9 0 18M12 3q8 9 0 18',
  follow:'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3zM9 20q3 3 6 0',
  edit:'M14 5l5 5M4 20l5-1L21 7l-5-5L4 14zM13 20h8',
  library:'M4 4v16M8 4v16M12 5v15M16 4l5 15',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0zm-2 5 6 6',
  meeting:'M3 4h18v12H3zM12 16v5m-5 0 5-3 5 3M7 12l3-3 3 2 4-4',
  stats:'M4 3v17h17M9 15v-4m5 4V5m5 10V8',
  sync:'M20 4v6h-6M4 20v-6h6M20 10a8 8 0 0 0-14-4M4 14a8 8 0 0 0 14 4',
  continue:'M12 2a10 10 0 1 1-8 4M3 2v5h5m4 0v5l4 2',
  later:'M5 4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-7-4-7 4zM9 9h6m-3-3v6',
  split:'M3 4h18v16H3zm0 8h18',
  backup:'M3 12a9 9 0 1 0 2-6L3 9m0-6v6h6m3-2v6l4 2',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0zM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  moon:'M21 14A9 9 0 0 1 10 3a9.2 9.2 0 1 0 11 11z',
  plus:'M12 5v14M5 12h14', close:'M6 6l12 12M6 18 18 6',
  clip:'M21 11 12 20A6 6 0 0 1 4 12L13 3a4 4 0 0 1 6 6L10 18a2 2 0 1 1-3-3l8-8',
  tag:'M3 3h9l9 9-9 9-9-9zM8 8h.01',
  check:'M4 12l5 5L20 6', down:'M5 9l7 7 7-7',
  arrow:'M4 12h16m-7-7 7 7-7 7',
  export:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  folder:'M3 6a2 2 0 0 1 2-2h5l2 3h8v12H3Z',
  copy:'M9 9h11v12H9zM5 15H4V3h11v2',
  doc:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4'
};
Object.assign(paths,studioIcons);
const icon = k => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
const views = {
  originals:'原始文件夹',footprints:'阅读足迹',inbox:'新文献',edit:'文献阅读记录',continue:'继续阅读',library:'全部文献',later:'稍后阅读',search:'分类与检索',
  notelist:'阅读笔记',study:'批注库',review:'阅读回顾',methods:'科研方法库',topics:'专题知识库',
  simlab:'Simulation 资料库',clips:'知识摘录',lexicon:'术语库',meeting:'组会候选',stats:'阅读统计',
  manuscript:'写作工作台',resources:'科研数据资源库',evidence:'研究结论与证据库',
  network:'引用关系网络',duplicates:'重复与版本',online:'在线检索',follow:'文献追踪',backup:'备份与导出'
};
const fields = {title:'文章标题',journal:'期刊及发表年份',question:'科学问题',methods:'数据与研究方法',findings:'核心发现',insight:'对我的研究有什么启发'};
const notes = Object.keys(fields).slice(2);
const choices = {meeting:['推荐','备选','不适合','未评价']};
const labels = {meeting:'组会汇报适合程度'};
const hints = {title:'输入或粘贴文章标题',journal:'如 Nature Genetics, 2026',question:'这篇文章想解决什么问题？',methods:'研究人群、样本量、数据来源与分析方法',findings:'最重要的结果与证据',insight:'可以借鉴的方法、思路或值得追问的问题'};
const page = $('#page'), modal = $('#modal'), confirmBox = $('#confirm');
let state, view='edit', toastTimer, tick=0, listPage=0, filters={}, shown=[], tableMode='compact';
let byId,recordSource;
function record(id){
  if(recordSource!==state.records){
    recordSource=state.records;
    byId=new Map(recordSource.map(r=>[r.id,r]));
  }
  return byId.get(Number(id));
}
const read = () => state.records.filter(r=>r.read_date);
const options = (items,current,first) => (first?`<option value="">${first}</option>`:'')+items.map(x=>`<option ${x===current?'selected':''}>${esc(x)}</option>`).join('');
const unique = arr => [...new Set(arr.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh'));
const categories = () => unique(['学位论文',...state.topics,...state.records.map(r=>r.category),...state.records.flatMap(alsoPub)]);
function aliasLabel(r){
  if(!r.alias)return '';
  const clean=s=>s.toLowerCase().replace(/[\p{P}\s]/gu,'');
  if(!r.nickname && clean(r.alias.replace(/^(?:20)?\d\d[.\- ]+/,''))===clean(r.title))return '';
  return `<span class="alias">${esc(r.alias)}</span>`;
}
const nameMatches=(r,q)=>[r.alias,r.original_names,r.title,bookInfo(r).title].some(v=>(v||'').toLowerCase().includes(q));
const tagsOf = r => r.tags.split(/[,，;；、]/).map(t=>t.trim()).filter(Boolean);
const yearsOf = r => (r.journal+' '+(bookInfo(r).year||'')).match(/(?<!\d)(18|19|20)\d{2}(?!\d)/g)||[];
const hasDraft = key => Object.keys(state.drafts[key]?.data||{}).length>0;
function pdfLink(r){
  const link = (id,label,name)=>`<a class="btn" title="${esc(name)}" target="_blank" rel="noopener" href="/api/annotated/${id}">${icon('doc')}${esc(label)}</a>`;
  return (r.pdf ? link(r.id,'打开 PDF',r.pdf) : '')+(r.files||[]).map((f,i)=>
    link(f.id,f.edition_name||(f.kind+(r.files.length>1?' '+(i+1):'')),f.source||f.pdf)).join('');
}
const stamp = () => tick=Math.max(Date.now()*1000,tick+1);

function toast(message) {
  const node=$('#toast');
  node.textContent=message; node.hidden=false;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>node.hidden=true,3500);
}
function showError(e) {
  const area = modal.open ? $('.error',modal) : $('.error',page);
  if(area){ area.textContent=e.message; area.hidden=false; }
  else if(modal.open){ const p=document.createElement('p');p.className='error';p.textContent=e.message;modal.append(p); }
  else toast(e.message);
}
window.addEventListener('unhandledrejection', e=>showError(e.reason));
async function api(path, body, blob=false, keepalive=false){
  const opts = body===undefined ? {} : {method:'POST', headers:{'X-Reader':'1'}, keepalive};
  if(body instanceof FormData) opts.body=body;
  else if(body!==undefined){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
  const res=await fetch('/api/'+path,opts);
  if(!res.ok){
    const info=await res.json().catch(()=>({}));
    throw Object.assign(new Error(info.error||'暂时无法连接本地文献库。'),{paper:info.paper});
  }
  return blob ? res.blob() : res.json();
}
function ask(title,description,action,danger=false){
  confirmBox.innerHTML=`<h2>${esc(title)}</h2><p>${esc(description)}</p><form method="dialog" class="actions"><button value="cancel" autofocus>取消</button><button class="${danger?'danger':'primary'}" value="yes">${esc(action)}</button></form>`;
  confirmBox.returnValue=''; confirmBox.showModal();
  return new Promise(resolve=>confirmBox.onclose=()=>resolve(confirmBox.returnValue==='yes'));
}
function dialog(title,html,wide=false){
  if(modal.open&&modal.classList.contains('desk'))StudioTabs.leave();
  modal.className=wide?'wide':'';
  modal.innerHTML=`<header><h2>${esc(title)}</h2><button aria-label="关闭" class="plain" id="close">${icon('close')}</button></header>${html}`;
  $('#close').onclick=()=>modal.close();
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
}
modal.addEventListener('cancel',e=>{if($('[data-pasting]',modal))e.preventDefault();});
window.addEventListener('beforeunload',e=>{if($('[data-pasting]')){e.preventDefault();e.returnValue=true;}});
function theme(mode){
  document.documentElement.dataset.theme=mode;
  localStorage.setItem('reader.theme',mode);
  $('.theme').innerHTML=['light','dark'].map((m,i)=>`<button class="${mode===m?'chosen':''}" data-mode="${m}">${icon(i?'moon':'sun')}${i?'深色':'浅色'}</button>`).join('');
}
theme(localStorage.getItem('reader.theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'));
$('.theme').onclick=e=>{const b=e.target.closest('button');if(b){theme(b.dataset.mode);if(state)studioBar();}};
ReadingZone.mount();
$('#zone-colors').onclick=()=>{$('#zone-options').hidePopover();LinkDesk.palette();};
FileBridge.mount();
Polish.init();
Atelier.mount();
function heading(title,sub='',actions=''){
  $('#heading').innerHTML=`<div><h1>${title}</h1>${sub?`<div class="sub">${sub}</div>`:''}</div><div class="actions">${actions}</div>`;
}
function warn(message){
  $('#warning').hidden=!message;
  $('#warning').textContent=message;
}
function draftNav(){
  const editing=Object.keys(state.drafts).filter(k=>k!=='new' && hasDraft(k) && record(k));
  $('#rail-drafts').hidden=!editing.length;
  $('#rail-drafts summary').dataset.n=editing.length;
  $('#draft-nav').innerHTML=editing.length?`${editing.map(k=>`<button class="plain" data-edit="${k}">${code(k)} · ${esc(record(k).alias||record(k).title)}</button>`).join('')}`:'';
}
Hierarchy.mount();
let folder='', group=['pub','tree'].includes(localStorage.getItem('catalog.tab'))?localStorage.getItem('catalog.tab'):'topic';
const pubName = c => /^pub +/i.test(c);
function alsoPub(r){
  return [...tagsOf(r),...(r.files||[]).filter(f=>f.kind==='其他版本').map(f=>f.category)].filter(pubName);
}
const inCategory=(r,k)=>r.category===k || alsoPub(r).includes(k);
const within=(r,k='')=>Hierarchy.custom(k)?Hierarchy.match(r,k):k.startsWith('smart:')?LinkDesk.match(r,k):k==='★'?r.favorite:k.startsWith('project:')?r.projects.includes(+k.slice(8)):!k || (pubName(k)?inCategory(r,k):r.section===k);
function folders(){
  projectNav();
  const pane=$('#folders'), pos=pane.scrollTop;
  const pubs=categories().filter(pubName);
  const extra=unique(state.records.map(r=>r.section)).filter(c=>c!=='学位论文'&&!state.sections.includes(c));
  const keys=group==='pub'?pubs:[...state.sections,...extra];
  $('#theses small').textContent=state.records.filter(r=>r.section==='学位论文').length;
  $('#theses').classList.toggle('active',folder==='学位论文');
  $$('[data-mode-catalog]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.modeCatalog===group));
  if(group==='tree')Hierarchy.draw(pane);
  else pane.innerHTML=keys.map(k=>{
    const n=state.records.filter(r=>within(r,k)).length;
    return n?`<button data-folder-key="${esc(k)}" class="${k===folder?'active':''}"><span>${esc(k)}</span><small>${n}</small></button>`:'';
  }).join('')||'<p class="muted">暂无文献</p>';
  pane.scrollTop=pos;
  Organizer.pins();LinkDesk.render();
}
$$('[data-mode-catalog]').forEach(b=>b.onclick=()=>{
  group=b.dataset.modeCatalog;localStorage.setItem('catalog.tab',group);folders();$('#folders').scrollTop=0;
});
$('#theses').onclick=()=>go('library','学位论文');
$('#folders').onclick=e=>{
  const btn=e.target.closest('[data-folder-key]');
  if(btn)go('library',btn.dataset.folderKey);
};
function go(key,selected=''){
  if(!state)return;
  const saved=Atelier.change(key,selected);
  if(view!==key||folder!==selected){listPage=saved?.page||0;filters=saved?.filters||{};}
  Rail.reveal(key,selected);
  folder=selected;
  view=key;
  window.scrollTo(0,0);
  render();
  Atelier.returnTo(saved);
}
function render(){
  Browse.leave();
  $$('button[data-view]').forEach(b=>b.classList.toggle('active',!folder&&view===b.dataset.view));
  folders();
  studioBar();
  draftNav();
  StudioTabs.refresh();
  ReadingZone.active();
  Atelier.section();
  if(view==='footprints')Trail.render();
  if(view==='originals')FileBridge.render();
  if(view==='inbox')Inbox.open();
  if(view==='topics')Topics.open();
  if(view==='simlab')SimLab.open();
  if(view==='notelist')ReadingZone.notebook();
  if(view==='lexicon')Lexicon.render();
  if(view==='continue'||view==='later')Reading.render(view);
  if(view==='resources')showResources();
  if(view==='evidence')showEvidence();
  if(view==='methods')methodLibrary();
  if(view==='manuscript')showManuscript();
  if(view==='network')showNetwork();
  if(view==='duplicates')Versions.render();
  if(view==='study'||view==='review')Study.render(view);
  if(view==='clips')showClips();
  if(view==='online')onlineSearch();
  if(view==='follow')tracking();
  if(view==='trash')recycle();
  if(view==='edit')home();
  if(view==='search'||view==='library')library();
  if(view==='meeting')meeting();
  if(view==='stats'){
    heading(views.stats,'阅读量按阅读日期统计，分类分布可切换全部文献或仅已读');
    renderStats(page,state.records,state.today,detail);
  }
  if(view==='backup')backups();
}

// Save synchronously to the app profile on every keystroke. Mirror to SQLite after a short pause.
const dirty=new Map(), timers=new Map();
const localKey=slot=>'reader.'+state.epoch+'.'+slot;
function stash(slot,data,form){
  const draft={tick:stamp(),data};
  state.drafts[slot]=draft;
  dirty.set(slot,draft);
  try { localStorage.setItem(localKey(slot),JSON.stringify(draft)); } catch {}
  $('.save-state',form).textContent='正在保存…';
  clearTimeout(timers.get(slot));
  timers.set(slot,setTimeout(()=>flush(slot,form),280));
  if(slot!=='new')draftNav();
}
async function flush(slot,form,closing=false){
  const draft=dirty.get(slot);
  if(!draft)return;
  const body={epoch:state.epoch,slot,...draft};
  try {
    await api('draft',body,false,closing&&JSON.stringify(body).length<15000);
    if(draft===dirty.get(slot)){
      dirty.delete(slot);
      if(JSON.parse(localStorage.getItem(localKey(slot)))?.tick===draft.tick) localStorage.removeItem(localKey(slot));
      if(form)$('.save-state',form).textContent='草稿已保存';
    }
  }catch(e){
    if(form)$('.save-state',form).textContent='草稿未写入数据库';
    if(!closing)warn('草稿同步失败，请保留窗口并检查本地连接。'+e.message);
  }
}
async function flushAll(){
  await Promise.all([...dirty.keys()].map(k=>flush(k)));
  if(dirty.size)throw new Error('部分草稿尚未同步，请稍后重试。');
}
function clearLocal(slot,at){
  clearTimeout(timers.get(slot));dirty.delete(slot);
  state.drafts[slot]={tick:at,data:{}};
  localStorage.removeItem(localKey(slot));
}
window.addEventListener('pagehide',()=>dirty.forEach((_,k)=>flush(k,null,true)));
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)dirty.forEach((_,k)=>flush(k,null,true));
  else ping();
});
async function syncLibrary(manual=false){
  if(manual)await flushAll();
  const button=$('#sync');
  if(button){button.disabled=true;button.textContent='同步中…';}
  if(!state)page.textContent='正在检查同步目录中的新增文献…';
  let report;
  try {
    report=await api('sync',{manual});
  }catch(e){
    report={warning:'同步未完成，仍可阅读已收录文献。'+e.message,errors:[]};
  }
  if(manual)listPage=0;
  await load();
  const warnings=[state.warning,report.warning];
  if(report.errors.length)warnings.push(`${report.errors.length} 项暂未同步，下次打开将重试。${report.errors.slice(0,3).join('、')}`);
  warn(warnings.filter(Boolean).join('　'));
  if(report.files||report.duplicates||report.moved){
    const parts=[];
    if(report.papers>0)parts.push(`新增 ${report.papers} 篇文献`);
    if(report.files>report.papers)parts.push(`关联 ${report.files-report.papers} 份附件`);
    if(report.moved)parts.push(`更新 ${report.moved} 个文件位置`);
    if(report.duplicates)parts.push(`合并 ${report.duplicates} 个重复来源`);
    toast(parts.join('，'));
  }else if(manual&&!report.warning&&!report.errors.length)toast('文献库已是最新');
}
async function load(){
  state=await api('state');
  await Promise.all([Hierarchy.hydrate(),Organizer.hydrate(),LinkDesk.send(),ReadingStop.refresh().catch(()=>toast('断点暂不可用，请刷新重试'))]);
  Reading.hydrate();
  await StudioTabs.hydrate();
  void Inbox.refresh();
  warn(state.warning);
  for(const k of ['new',...state.records.map(r=>String(r.id))]){
    let local;
    try{local=JSON.parse(localStorage.getItem(localKey(k)));}catch{}
    if(local?.tick>(state.drafts[k]?.tick||0)){
      state.drafts[k]=local;dirty.set(k,local);flush(k);
    }
    tick=Math.max(tick,state.drafts[k]?.tick||0);
  }
  render();
  updateWeb().catch(()=>{});
}
async function ping(){
  if(!state)return;
  try {
    const r=await api('status');
    if(r.warning)warn(r.warning);
    else if($('#warning').textContent.startsWith('本地连接已断开'))warn('');
    if(state.today!==r.today){
      state.today=r.today;
      LinkDesk.refresh();
      if(view==='edit')homeHeader();
      else if(view==='stats')render();
    }
    dirty.forEach((_,k)=>flush(k));
  }catch{warn('本地连接已断开，草稿暂存于窗口。请重新双击桌面入口。');}
}
setInterval(ping,20000);

function homeHeader(){
  const [,m,d]=state.today.split('-').map(Number);
  const today=state.records.filter(r=>r.read_date===state.today);
  heading(`<span class="day-title">${m}月${d}日</span><span class="day-bar">｜</span>文献阅读记录`,`今日已读 <b>${today.length}</b> 篇 <span class="sep">·</span> 累计阅读 <b>${read().length}</b> 篇`,
    `<div id="reading-resume" hidden></div><button id="pick">${icon('library')}从文献库选取</button>`);
  $('#pick').onclick=pick;
  StudioTabs.refresh();
  $('#today-list').innerHTML=`<div class="section"><h2>今日已读</h2><button class="plain" id="all">查看总表 ${icon('arrow')}</button></div>${today.length?cards(today):'<p class="empty">今天还没有阅读记录</p>'}`;
  $('#all').onclick=()=>go('library');
}
function home(){
  page.innerHTML='<div class="panel" id="entry"></div><details id="zone-recent" hidden></details><section id="today-list"></section>';
  homeHeader();
  editor($('#entry'));
  ReadingZone.recent();
}
function cards(rows,select=false){
  return rows.map(r=>`<button class="card" data-${select?'start':'record'}="${r.id}"><span class="num">${code(r.id)}</span><span>${aliasLabel(r)}<strong>${esc(r.title)}</strong><small>${esc([r.journal,r.category,r.read_date||r.status].filter(Boolean).join('  ·  '))}</small></span>${icon('arrow')}</button>`).join('');
}
function pick(){
  dialog('从文献库选取',`<input id="lookup" type="search" placeholder="检索别名、标题、期刊、分类或编号" aria-label="查找文献" autofocus><p class="muted">选择一篇未读或在读文献，沿用原编号和附件填写阅读笔记。</p><div id="matches"></div>`);
  const lookup=$('#lookup');
  lookup.oninput=()=>{
    const q=lookup.value.trim().toLowerCase();
    const hits=state.records.filter(r=>!r.read_date && (nameMatches(r,q)||[r.journal,r.section,r.category,...Hierarchy.names(r.id),Organizer.searchTags(r).join(' '),r.project_names,r.origins,code(r.id)].join(' ').toLowerCase().includes(q)));
    $('#matches').innerHTML=cards(hits,true)||'<p class="empty">没有匹配的未读或在读文献</p>';
  };
  lookup.oninput();lookup.focus();
}
function edit(id,markRead=false){
  const r=record(id);
  dialog(code(r.id)+(markRead?' · 记录阅读':' · 编辑文献'),'<div id="edit-area"></div>',true);
  editor($('#edit-area'),r,markRead);
}
function editor(area,original={},markRead=false){
  const id=original.id,slot=id?String(id):'new', saved=state.drafts[slot]?.data||{};
  const values={...original,...saved};
  if(!values.status)values.status=id&&!values.read_date?'未读':'已读';
  if(markRead&&!values.read_date){values.read_date=state.today;values.status='已读';}
  const split=area.id==='desk-editor';
  if(split&&values.status==='未读'&&!saved.status)values.status='在读';
  const images=[...(values.images||[])];
  let upload=values.upload||'', upload_name=values.upload_name||'';
  const label=k=>`<span>${notes.includes(k)?icon(k):''}${fields[k]}${k==='title'?'<em>*</em>':''}</span>`;
  const field=k=>`<div class="field"><label>${label(k)}<textarea name="${k}" rows="${k==='title'?1:3}" placeholder="${hints[k]}" ${k==='title'?'required':''}>${esc(values[k])}</textarea></label>${notes.includes(k)?`<div class="shots" data-field="${k}"></div>`:''}</div>`;
  const radios=k=>`<fieldset><legend>${labels[k]}</legend><div class="radios">${choices[k].map(v=>`<label><input type="radio" name="${k}" value="${v}" ${(values[k]||'未评价')===v?'checked':''}><span>${v}</span></label>`).join('')}</div></fieldset>`;
  area.innerHTML=`<form class="editor" autocomplete="off">
    <div class="form-grid">
      <div class="first">${field('title')}<label class="field">${label('journal')}<input name="journal" placeholder="${hints.journal}" value="${esc(values.journal)}"></label></div>
      <div class="paste-tip"><span class="paste-help">点入笔记排版　·　Ctrl + V 贴图　·　@ 关联文献</span></div>
      ${notes.map(field).join('')}
      ${radios('meeting')}
      <label class="field alias-input"><span>PDF 别名 <small>可选</small></span><input name="nickname" value="${esc(values.nickname)}" placeholder="${esc(values.original_names||'默认使用原 PDF 文件名')}"></label>
    </div>
    <div class="extras">
      <input hidden type="file" accept=".pdf,application/pdf">
      <button type="button" class="plain attach">${icon('clip')}${values.pdf?'更换':'添加'} PDF</button>
      <button type="button" class="plain more">${icon('tag')}项目与分类${icon('down')}</button>
      ${split?'':pdfLink(original)}
      <select aria-label="阅读状态" class="state-select" name="status">${options(readStates,values.status)}</select>
      ${id?`<label class="date-label">阅读日期 <input type="date" name="read_date" max="${state.today}" value="${esc(values.read_date)}"></label><button class="plain today" type="button">设为今天</button>`:''}
    </div>
    <div class="attached"></div>
    <div class="form-grid extra-fields" hidden>
      <div class="project-options">${projectChecks(values)}</div>
      <label class="field">分类<input name="category" list="cats-${slot}" placeholder="选择或输入新分类" value="${esc(values.category)}"></label>
      <datalist id="cats-${slot}">${options(categories())}</datalist>
      <label class="field">标签<input name="tags" placeholder="多个标签用逗号分隔" value="${esc(values.tags)}"></label>
    </div>
    <div class="error" hidden></div>
    <div class="form-bottom">
      <div class="draft-status">${icon('check')}<span class="save-state">${hasDraft(slot)?'已恢复草稿':'草稿自动保存'}</span>
      <button class="plain discard" type="button" ${hasDraft(slot)?'':'hidden'}>${id?'放弃修改':'清空'}</button></div>
      <button type="submit" class="primary">${icon(id?'check':'plus')}${id?(markRead?'保存阅读记录':'保存修改'):'添加文献记录'}</button>
    </div>
    </form>`;
  const form=$('form',area), submit=$('[type=submit]',form), file=$('[type=file]',form);
  const error=$('.error',form);
  function showFile(){
    form.elements.nickname.placeholder=upload_name.replace(/\.pdf$/i,'')||values.original_names||'默认使用原 PDF 文件名';
    const a=$('.attached',form);
    a.innerHTML=upload?`${esc(upload_name)} <button class="plain" type="button">移除</button>`:'';
    if(upload)$('button',a).onclick=()=>{upload=upload_name='';showFile();changed();};
  }
  showFile();
  const data=()=>({...Object.fromEntries(new FormData(form)),projects:$$("[data-check]:checked",form).map(x=>+x.value),template:templateValues(form),rich_notes:form.getRich?.()||{},images,upload,upload_name,version:saved.version??original.version});
  function changed(){
    error.hidden=true;$('.discard',form).hidden=false;
    stash(slot,data(),form);
  }
  if(split){
    $('.paste-help',form).textContent='Ctrl + V 贴图 · Alt + M 公式';
    $('.paste-tip',form).append(form.elements.status);
    $('.more',form).textContent='项目与分类';
  }
  setupTemplate(form,values,changed);
  setupMentions(form,original.id);
  bindShots(form,images,changed,slot);
  Writing.install(form,values,id);
  if(id)noteHistoryButton($('.form-bottom',form),id);
  form.oninput=e=>{
    if(id)ReadingZone.trackField(id,e.target);
    const {read_date:day,status}=form.elements;
    if(day && e.target===status)day.value=readStates.indexOf(status.value)>1?day.value||original.read_date||state.today:'';
    if(day && e.target===day)status.value=day.value?(status.value==='精读'?'精读':'已读'):'未读';
    if(e.target!==file)changed();
  };
  $('.more',form).onclick=()=>{const el=$('.extra-fields',form);el.hidden=!el.hidden;};
  if(id)$('.today',form).onclick=()=>{form.elements.read_date.value=state.today;if(form.elements.status.value!=='精读')form.elements.status.value='已读';changed();};
  $('.discard',form).onclick=async()=>{
    if(form.busy)return;
    if(!await ask('清除这份草稿？','已保存的正式文献不会改变。','清除草稿',true))return;
    const at=stamp();
    await api('draft',{slot,epoch:state.epoch,tick:at,data:{}});
    clearLocal(slot,at);draftNav();
    if(id)modal.close();else home();
  };
  const report=e=>{
    error.hidden=false; error.textContent=e.message;
    if(e.paper)error.insertAdjacentHTML('beforeend',` <button type="button" class="plain" data-record="${Number(e.paper)}">打开已有文献</button>`);
  };
  $('.attach',form).onclick=()=>file.click();
  file.onchange=async()=>{
    if(!file.files.length)return;
    const body=new FormData();body.append('file',file.files[0]);body.append('slot',slot);
    const epoch=state.epoch,exit=modal.contains(form)?$('#close',modal):null;
    form.busy=(form.busy||0)+1;form.dataset.pasting='1';
    if(exit)exit.disabled=true;
    submit.disabled=true;file.disabled=true;
    form.elements.nickname.placeholder=upload_name.replace(/\.pdf$/i,'')||values.original_names||'默认使用原 PDF 文件名';
    const a=$('.attached',form); a.textContent='正在复制 PDF…';
    try{
      const info=await api('upload',body);
      if(!form.isConnected||state.epoch!==epoch)return;
      upload=info.upload;upload_name=info.upload_name;changed();
    }catch(e){report(e);}
    finally{
      if(!--form.busy){delete form.dataset.pasting;if(exit)exit.disabled=false;}
      showFile();file.value='';submit.disabled=false;file.disabled=false;
    }
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(submit.disabled||form.busy)return;
    if(!form.elements.title.value.trim()){report(new Error('请填写文章标题'));form.elements.title.focus();return;}
    submit.disabled=true;
    const at=stamp();
    const body={...data(),epoch:state.epoch,tick:at};
    form.inert=true;
    try{
      const r=await api('records'+(id?'/'+id:''),body);
      clearLocal(slot,at);
      replaceRecord(r);
      if(body.upload)updateWeb().catch(()=>{});
      if(split&&area.isConnected&&modal.open){
        if(r.digest!==original.digest){
          form.inert=false;
          openDesk(r.id,{digest:r.digest,page:1});render();return;
        }
        const pos=area.scrollTop;
        editor(area,r);area.scrollTop=pos;
        $('.save-state',area).textContent='笔记已保存';
        render();return;
      }
      if(id)modal.close();
      render();
      toast(code(r.id)+(id?' 修改已保存':' 已添加到文献库'));
      if(!id)$('#entry textarea').focus({preventScroll:true});
    }catch(e){report(e);}
    finally{form.inert=false;submit.disabled=false;}
  };
}
function replaceRecord(r){
  state.records=[r,...state.records.filter(x=>x.id!==r.id)].sort((a,b)=>b.added_at.localeCompare(a.added_at)||b.id-a.id);
}
function detail(id){
  const r=record(id);
  if(!r){toast('请到回收站找回这篇文献');return;}
  const meta=[r.status,r.project_names,r.journal, r.category,...tagsOf(r),r.added_at?'添加于 '+r.added_at.slice(0,19):''].filter(Boolean);
  dialog(code(id)+' · '+(r.read_date||'阅读日期待确认'),`
    ${aliasLabel(r)}<h2 class="paper-title">${esc(r.title)}</h2><p class="muted">${meta.map(esc).join('　·　')}</p>
    <div class="row">${deskButton(r)}${starButton(r)}${Reading.queueButton(r)}${pdfLink(r)}<button id="copy">${icon('copy')}复制笔记</button><button id="change">${icon('edit')}${hasDraft(id)?'继续编辑':'编辑'}</button>
      ${r.read_date?'':`<button class="primary" data-start="${id}">记录阅读</button>`}</div>
    <div id="hc-memberships" class="muted">${esc(Hierarchy.names(r.id).join('　·　'))}</div>
    <div class="detail-actions"><button id="hc-file" class="plain" data-paper="${r.id}">${Hierarchy.badge(r.id)}</button>${r.pdf?`<button class="plain" data-study-atlas="${r.id}">${icon('atlas')}图表浏览</button>`:''}${r.pdf?`<button class="plain" id="compare-now">${icon('pair')}双篇对读</button>`:''}${r.pdf&&r.files.length?'<button class="plain" id="supp-now">正文与附件</button>':''}<button class="plain" id="export-ref">${icon('quote')}引用</button><button class="plain" data-to-paper="${id}">${icon('manuscript')}加入写作</button><button class="plain" data-rp-back="${id}">反向引用</button><button class="plain" data-open-network="${id}">${icon('network')}引用网络</button></div>
    <details class="paper-tools"><summary>整理科研资料</summary><div class="row"><button class="plain" data-new-method="${id}">${icon('methods')}提取方法卡</button><button class="plain" data-new-evidence="${id}">记为证据</button><button class="plain" data-new-resource="${id}">关联数据资源</button></div></details>
    <section id="publication"></section>
    <div class="rating">组会汇报　<b>${r.meeting}</b></div>
    <details class="versions"><summary>版本与附件 <span>${r.files.length?'+ '+r.files.length+' 份 PDF':''}</span></summary>${r.pdf?`<button class="plain" data-v-diff="${id}">版本差异</button><button class="plain" data-rp-move="${id}">迁移批注</button>`:''}${r.pdf?`<button class="plain" data-fb-locate="${id}">${icon('folder')}定位文件</button>`:''}<button class="plain" data-ib-manage="${id}">调整附件归属</button><div data-editions-of="${id}"></div><div id="versions"></div></details>
    ${notes.map(k=>`<section class="note"><h3>${fields[k]}</h3><div>${Writing.read(r[k],r.rich_notes?.[k])||'—'}</div>${gallery(r.images,k)}</section>`).join('')}
    ${templateDetail(r)}<section id="paper-relations"></section>${backlinks(r)}
    ${r.source?`<p class="source-names">原文件名　${esc(r.source.split('\n').map(s=>s.split(/[\\/]/).pop()).join(' · '))}</p>`:''}
    ${r.origins?`<details><summary>原始来源</summary><div>${esc(r.origins)}</div></details>`:''}
    <div class="section"><button class="plain red" id="remove">删除文献</button><button data-md="${id}">${icon('export')}导出 Markdown</button></div>`);
  publication(r);
  versionPanel(r);
  Insight.relationships(r);
  relatedEditions(r.id);
  noteHistoryButton($('.detail-actions',modal),r.id);
  $('#hc-file').onclick=()=>Hierarchy.assign([r.id]);
  $('#export-ref').onclick=()=>citations([id]);
  if($('#supp-now'))$('#supp-now').onclick=()=>openSupplement(r.id);
  if($('#compare-now'))$('#compare-now').onclick=()=>compareDesk(r.id);
  $('#change').onclick=()=>edit(id);
  $('#copy').onclick=async()=>{
    const blob=await api('export/md',{ids:[id]},true);
    await navigator.clipboard.writeText(await blob.text());
    $('#copy').textContent='已复制笔记';
  };
  $('#remove').onclick=async()=>{
    if(!await ask('确认删除 '+code(id)+'？',r.title+'\n移入回收站，文献、附件和草稿均可找回。','移入回收站',true))return;
    await flushAll();await api('delete/'+id,{confirm:id,version:r.version,epoch:state.epoch});
    state.trash.unshift(r);
    state.records=state.records.filter(x=>x.id!==id);modal.close();render();toast('已移到回收站');
  };
}

function exportButtons(){
  const buttons=`<button data-export="xlsx">${icon('stats')}Excel 总表</button><button data-export="md">${icon('doc')}Markdown 笔记</button><button data-citations>${icon('quote')}引用文献</button>`;
  if(view==='backup')return buttons;
  return `<details class="exports"><summary>${icon('export')}导出${icon('down')}</summary><div>${buttons}</div></details>`;
}
document.addEventListener('click',e=>{
  if(!e.target.closest('.exports summary'))$$('.exports[open]').forEach(n=>n.open=false);
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape')$$('.exports[open]').forEach(n=>n.open=false);
});
function library(){
  const advanced=view==='search';
  const scoped=state.records.filter(r=>within(r,folder));
  const done=scoped.filter(r=>r.read_date).length;
  heading(esc(scopeName()||views[view]),`已收录 <b>${scoped.length}</b> 篇　已读 <b>${done}</b> 篇　未读及在读 <b>${scoped.length-done}</b> 篇`,
    `${!folder&&!advanced?'<button id="leaf-temp" title="选择本地 PDF，临时打开，不自动入库">'+icon('folder')+'临时阅读</button><button id="lk-held" hidden></button><button id="batch-meta">'+icon('journal')+'补全书目</button>':''}<button id="sync" title="检查所有已选择的文献目录">${icon('sync')}同步文献</button>`+(folder?`<button id="scope-filter">${advanced?'精简视图':'在本类检索'}</button>`:'')+exportButtons());
  if($('#leaf-temp')){$('#leaf-temp').onclick=()=>Temporary.pick();LinkDesk.render();}
  if($('#batch-meta'))$('#batch-meta').onclick=webSettings;
  ChangeBox.mount($('#sync'));
  $('#sync').onclick=()=>state.folders.roots.length?syncLibrary(true):FolderSetup.show();
  if(folder.startsWith('project:'))addRename();
  if(Hierarchy.custom(folder))Hierarchy.toolbar(folder);
  if(folder)$('#scope-filter').onclick=()=>go(advanced?'library':'search',folder);
  const input=(k,title,type='text')=>`<label class="field">${title}<input type="${type}" name="${k}" value="${esc(filters[k])}"></label>`;
  const select=(k,title,opts)=>`<label class="field">${title}<select name="${k}">${options(opts,filters[k],'全部')}</select></label>`;
  page.innerHTML=`<form id="filters" class="panel ${advanced?'advanced':'quick'}">
    ${advanced?`${input('title','文章标题或别名')}${input('journal','期刊')}${input('text','笔记全文')}${select('year','发表年份',unique(state.records.flatMap(yearsOf)).reverse())}
    ${input('from','阅读日期从','date')}${input('to','阅读日期至','date')}${select('meeting','组会汇报适合程度',choices.meeting)}
    ${select('category','分类',categories())}${select('tag','标签',unique(state.records.flatMap(Organizer.searchTags)))}`:
      `<input type="search" aria-label="搜索总表" name="any" placeholder="搜索标题、别名、作者、DOI 或笔记" value="${esc(filters.any)}">`}
    ${advanced?select('status','阅读状态',readStates):`<select aria-label="阅读状态" name="status">${options(readStates,filters.status,'所有状态')}</select>`}
    <button type="button" id="reset">重置条件</button>
  </form>
  <div class="section"><span id="result-count" class="muted"></span><button id="fo-groups" class="plain">专题组</button><button id="su-unread" class="plain">未读整理</button><button id="leaf-skim" class="plain" title="按当前筛选和排序逐篇预览">快速筛读</button><button id="toggle" class="plain"></button></div>
  <div id="rows"></div><div id="pages" class="actions"></div>`;
  $('#filters').onsubmit=e=>e.preventDefault();
  $('#filters').oninput=()=>{filters=Object.fromEntries(new FormData($('#filters')));listPage=0;results();};
  $('#reset').onclick=()=>{filters={};listPage=0;library();};
  $('#toggle').insertAdjacentHTML('beforebegin','<button class="plain" id="list-compare">'+icon('pair')+'双篇对读</button>');
  $('#fo-groups').onclick=()=>Folio.groups([],folder.startsWith('project:')?scoped:[]);
  $('#su-unread').onclick=()=>StudioUI.backlog(shown);
  $('#leaf-skim').onclick=()=>Skim.start(shown);
  $('#list-compare').onclick=()=>pickCompare(shown);
  $('#toggle').onclick=()=>{tableMode=tableMode==='compact'?'full':'compact';results();};
  results();
}
function results(){
  shown=state.records.filter(r=>within(r,folder)&&matchesFilters(r,filters));
  Shelves.draw();
}
function matchesFilters(r,f){
  const like=(words,q)=>!q||words.join(' ').toLowerCase().includes(q.trim().toLowerCase());
  return (!f.any||like([code(r.id),r.alias,r.title,r.journal,...Object.values(bookInfo(r)),r.section,r.category,...Hierarchy.names(r.id),Organizer.searchTags(r).join(' '),r.project_names,r.origins,r.supplements,...r.files.map(x=>code(x.id)),templateText(r),...notes.map(k=>r[k])],f.any)) &&
    (!f.title||nameMatches(r,f.title.trim().toLowerCase()))&&(!f.journal||like([r.journal,bookInfo(r).journal],f.journal))&&(!f.text||like([templateText(r),...notes.map(k=>r[k])],f.text)) &&
    (!f.from||r.read_date>=f.from)&&(!f.to||r.read_date&&r.read_date<=f.to)&&
    (!f.year||yearsOf(r).includes(f.year))&&(!f.tag||Organizer.searchTags(r).includes(f.tag))&&
    (!f.category||inCategory(r,f.category))&&(!f.meeting||r.meeting===f.meeting)&&
    (!f.status||f.status===r.status);
}
function meeting(){
  const rows=state.records.filter(r=>['推荐','备选'].includes(r.meeting)).sort((a,b)=>choices.meeting.indexOf(a.meeting)-choices.meeting.indexOf(b.meeting));
  heading(views.meeting,`推荐 <b>${rows.filter(r=>r.meeting==='推荐').length}</b> 篇　备选 <b>${rows.filter(r=>r.meeting==='备选').length}</b> 篇`);
  $('#heading .actions').innerHTML=`<button class="primary" id="report-studio">${icon('meeting')}汇报工作台</button>`;
  $('#report-studio').onclick=()=>ReportStudio.open();
  if(!rows.length){
    page.innerHTML='<div class="panel empty">将组会汇报适合程度设为“推荐”或“备选”，即可在这里对比文献。</div>';return;
  }
  $('#heading .actions').insertAdjacentHTML('afterbegin',`<button id="build-deck">快速导出</button>`);
  $('#build-deck').onclick=()=>meetingDeck(rows.map(r=>r.id));
  page.innerHTML=`<div class="compare table-wrap"><table><thead><tr><th>文献</th>${rows.map(r=>`<th>${aliasLabel(r)}<button class="title-link" data-record="${r.id}">${esc(r.title)}</button><small>${code(r.id)} · ${esc(r.journal)}</small></th>`).join('')}</tr></thead>
    <tbody><tr><th>组会评价</th>${rows.map(r=>`<td><select aria-label="${code(r.id)} 组会评价" data-grade="${r.id}">${options(choices.meeting,r.meeting)}</select></td>`).join('')}</tr>
    ${notes.map(k=>`<tr><th>${fields[k]}</th>${rows.map(r=>`<td class="note-cell">${Writing.read(r[k],r.rich_notes?.[k])||'—'}${gallery(r.images,k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  LinkDesk.meetings();
  $$('[data-grade]').forEach(el=>el.onchange=async()=>{
    const r=record(el.dataset.grade);
    if(hasDraft(r.id)){el.value=r.meeting;toast('请在这篇文献的编辑草稿里修改评价');edit(r.id);return;}
    el.disabled=true;
    try{
      replaceRecord(await api('records/'+r.id,{epoch:state.epoch,version:r.version,meeting:el.value}));
      meeting();toast('组会评价已同步');
    }catch(e){el.value=r.meeting;el.disabled=false;showError(e);}
  });
}
async function download(fmt,ids){
  const blob=await api('export/'+fmt,{ids},true);
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download='科研文献管理-'+(ids?.length===1?code(ids[0])+'-':'')+state.today+'.'+fmt;
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
async function backups(){
  heading(views.backup,'数据保存在这台电脑上','<button id="net-settings">联网设置</button>');$('#net-settings').onclick=webSettings;
  page.innerHTML=`<section class="panel block"><h2>本地文献库</h2><p class="muted">${esc(state.data)}</p>
    <div class="row"><button data-folder="data">${icon('folder')}数据目录</button><button data-folder="library">PDF 目录</button><button data-folder="backups">备份目录</button></div></section>
    <section class="panel block"><h2>导出完整文献库</h2><p class="muted">共 ${state.records.length} 篇，包含未读和在读文献。按阅读日期或其他条件导出，请前往“文献分类与检索”。</p>
    <div class="row">${exportButtons()}</div></section>
    <section class="panel block"><div class="section"><h2>备份与恢复</h2><button class="primary" id="manual">${icon('backup')}立即备份</button></div>
    <p class="muted">每天运行时自动备份一次，包含文献、草稿及附件。恢复前会先备份当前状态。截图、页码和项目随数据库一起备份。</p>${state.second?`<p class="muted">第二份备份　${esc(state.second)}　<button class="plain" data-folder="second">打开目录</button></p>`:''}
    <div id="snapshots"></div></section>`;
  VaultPanel.mount();
  $('#manual').onclick=async e=>{
    const b=e.currentTarget;
    b.disabled=true;b.textContent='正在校验与备份…';
    try{
      await flushAll();const res=await api('backup',{});warn(res.warning);toast(res.warning||'备份已完成');
    }finally{if(view==='backup')backups();}
  };
  const snaps=await api('backups');
  if(view!=='backup')return;
  const types={beforeone:'1.0 升级前',one:'1.0 升级后',beforescope:'专题检索升级前',scope:'专题检索升级后',beforestudyview:'联合精读升级前',studyview:'联合精读升级后',beforelens:'文内速查升级前',lens:'文内速查升级后',beforepair:'引用与迁移升级前',pair:'引用与迁移升级后',beforeinsight:'方法与知识升级前',insight:'方法与知识升级后',beforestudy:'深度阅读升级前',study:'深度阅读升级后',beforefocus:'阅读器升级前',focus:'阅读器升级后',beforemanuscript:'写作工作台升级前',manuscript:'写作工作台升级后',beforestudio:'多标签升级前',studio:'多标签升级后',beforeresearch:'阅读工具升级前',research:'阅读工具升级后',beforeonline:'联网升级前',online:'联网升级后',preupgrade:'升级前备份',upgrade:'升级后备份',transfer:'迁移包 · 待恢复',beforeevidence:'溯源升级前',evidence:'溯源升级后',manual:'手动备份',auto:'每日自动备份',safety:'恢复前备份',import:'导入后备份',beforecatalog:'分类前备份',catalog:'分类后备份',beforenames:'别名更新前',names:'别名更新后',beforesync:'同步升级前',sync:'同步后备份'};
  $('#snapshots').innerHTML=snaps.map(s=>{
    const [d,t,us,kind]=s.name.split('-');
    if(!/^\d{8}-\d{6}-\d{6}-[a-z]+\.sqlite3$/.test(s.name))return '';
    return `<div class="snap"><span>${esc(d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6)+'　'+t.slice(0,2)+':'+t.slice(2,4)+':'+t.slice(4))}</span><span class="muted">${types[kind?.split('.')[0]]||'备份'}</span><button data-restore="${esc(s.name)}">恢复</button></div>`;
  }).join('')||'<p class="empty">暂时没有备份</p>';
  $$('[data-restore]').forEach(b=>b.onclick=async()=>{
    if(!await ask('将文献库恢复到所选时间？',b.parentElement.firstElementChild.textContent+'\n当前文献与草稿会替换为备份版本。恢复前将保存一份当前数据。','确认恢复',true))return;
    page.inert=true;
    b.textContent='校验中…';
    try{
      await flushAll();
      await api('restore',{name:b.dataset.restore,epoch:state.epoch});
      await load();toast('恢复完成，已保留恢复前备份');
    }finally{page.inert=false;b.textContent='恢复';}
  });
}
document.addEventListener('click',e=>{
  if(e.target.closest('[data-citations]')){citations((view==='backup'?state.records:shown).map(r=>r.id));return;}
  const studyAction=e.target.closest('[data-study-supp],[data-study-atlas]');
  if(studyAction){
    if(studyAction.dataset.studySupp)openSupplement(+studyAction.dataset.studySupp);
    else Atlas.open(+studyAction.dataset.studyAtlas);
    return;
  }
  if(deskClick(e))return;
  const el=e.target.closest('[data-record],[data-edit],[data-start],[data-folder],[data-export],[data-md]');
  if(!el||!state)return;
  const d=el.dataset;
  if(d.record)detail(Number(d.record));
  if(d.edit)edit(d.edit);
  if(d.start){if(record(d.start).pdf)openDesk(d.start);else edit(d.start,true);}
  if(d.folder)api('folder/'+d.folder,{});
  if(d.export)download(d.export,view==='backup'?null:shown.map(r=>r.id));
  if(d.md)download('md',[Number(d.md)]);
});
syncLibrary().then(()=>FolderSetup.welcome()).catch(e=>{page.textContent='无法打开文献库。'+e.message;});
