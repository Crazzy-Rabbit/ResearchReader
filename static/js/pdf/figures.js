'use strict';

function renderSupplement(id,rightDigest='',leftSource=null,rightSource=null,linked=false,supplements=[]){
  const r=record(id);
  if(!r?.pdf||!r.files.some(f=>f.pdf)){toast('请先为文献添加补充材料或其他 PDF 版本');return;}
  const files=[r,...r.files];
  const right=r.files.find(f=>f.pdf&&f.digest===(rightDigest||rightSource?.digest))||
              r.files.find(f=>f.pdf&&supplements.some(p=>p?.digest===f.digest))||
              r.files.find(f=>f.pdf&&f.kind==='补充材料')||r.files.find(f=>f.pdf);
  dialog('正文与附件 · '+(r.alias||r.title),`<div class="workspace">
    <div class="reader"></div>
    <div id="splitter" role="separator" tabindex="0" aria-label="调整分栏" aria-orientation="vertical"></div>
    <div class="reader other-reader"></div></div>
    <details class="pair-notes"><summary>正文与附件对照笔记 <span class="muted">正在读取…</span></summary>
    <textarea disabled placeholder="选中文字可摘录到这里。框选图片可单独收藏。"></textarea></details>`);
  modal.className='desk pair same-paper';
  enableSplitter('reader.supplement-width',50,28,72);
  const panes=$$('.reader',modal);
  const source=(target,s)=>s?.digest===target.digest&&s.page?s:Reading.anchor(target)||{digest:target.digest};
  attachReader(panes[0],r,source(r,leftSource));
  const prior=supplements.find(p=>p?.digest===right.digest);
  attachReader(panes[1],r,source(right,rightSource?.page?rightSource:prior));
  panes.forEach((pane,i)=>{
    const select=$('[data-part=edition]',pane),title=$('.pair-title',pane);
    const indicate=()=>{
      const f=files[+select.value];
      $('b',title).textContent=i===0?'正文':'附件';
      $('span',title).textContent=f.edition_name||(f===r?'正文':f.kind+' · '+(f.source||f.pdf).split('\n')[0].split(/[\\/]/).pop());
      if(i===0)$('span',title).textContent=r.alias||r.title;
      title.title=code(f.id)+' · '+$('span',title).textContent;
    };
    for(const opt of select.options)opt.disabled=i===0?+opt.value!==0:+opt.value===0;
    select.disabled=i===0;
    select.addEventListener('change',indicate);
    pane.indicateEdition=indicate;
    indicate();
  });
  readerShell(true);
  PairPoints.mount($('.workspace',modal),r);
  Panes.link($('.workspace',modal),panes,linked);
  SupplementTabs.mount($('.workspace',modal),panes[1],r,supplements);
  pairNotes(r.id,r.id);
}

function figureClipButton(o){
  return `<button class="plain figure-clip" data-figure-image="${esc(o.sha)}" data-figure-paper="${Number(o.id)}"
    data-figure-page="${Number(o.page)||0}" data-figure-file="${esc(o.digest||'')}">${icon('star')}收藏图表</button>`;
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-figure-image]');
  if(b)editFigure({paper:+b.dataset.figurePaper,sha:b.dataset.figureImage,
    digest:b.dataset.figureFile,page:+b.dataset.figurePage,
    rects:record(+b.dataset.figurePaper)?.images.find(im=>im.sha===b.dataset.figureImage&&im.digest===b.dataset.figureFile&&im.page===+b.dataset.figurePage)?.rects||[]});
});
const figureKinds=['图','表','补充图','补充表','公式','其他'];
const figureTags=item=>unique((item.method||'').split(/[,，;；、]/).map(t=>t.trim()));
function addFigureGallery(){
  const host=$('#heading .actions');
  if(!host||$('[data-gallery]',host))return;
  host.insertAdjacentHTML('afterbegin',`<button data-gallery>${icon('star')}图表收藏</button>`);
  $('[data-gallery]',host).onclick=showFigureGallery;
}

function figureFile(r,src){
  return [r,...r.files].find(f=>f.digest&&f.digest===src.digest);
}
function figureLocation(r,src){
  if(!src.digest)return '笔记图片';
  const f=figureFile(r,src);
  return (f?(f.edition_name||f.kind||'正文'):'原文已更换')+' · 第 '+src.page+' 页';
}
function editFigure(item,blob=null,done=null){
  const r=record(item.paper);
  if(!r)return;
  const box=document.createElement('dialog');
  const url=blob?URL.createObjectURL(blob):'/api/images/'+item.sha;
  const epoch=state.epoch;
  box.className='figure-editor';
  box.innerHTML=`<form id="figure-form">
    <div class="figure-head"><b>${item.id?'编辑图表收藏':'收藏图表与公式'}</b>
      <button type="button" class="plain" aria-label="关闭">${icon('close')}</button></div>
    <img src="${esc(url)}" alt="待收藏的截图">
    <small>${code(r.id)} · ${esc(figureLocation(r,item))}</small>
    <div class="figure-name"><select name="kind" aria-label="收藏类型">${options(figureKinds,item.kind||'图')}</select>
      <input name="title" maxlength="240" placeholder="名称，如 Figure 2（选填）" value="${esc(item.title)}"></div>
    <input name="method" maxlength="300" list="figure-methods" aria-label="研究方法" placeholder="研究方法，如 SMR、TWAS（选填）" value="${esc(item.method)}">
    <datalist id="figure-methods"></datalist>
    <textarea rows="3" maxlength="20000" name="note" aria-label="图表备注" placeholder="备注（选填）">${esc(item.note)}</textarea>
    <div class="error" hidden></div>
    <div class="actions"><button type="submit" class="primary">${item.id?'保存修改':'收藏到知识摘录'}</button></div>
    </form>`;
  document.body.append(box);box.showModal();
  box.onclose=()=>{if(blob)URL.revokeObjectURL(url);box.remove();};
  $('.figure-head button',box).onclick=()=>box.close();
  const form=$('form',box),error=$('.error',form);
  api('methods').then(m=>{
    if(box.open)$('#figure-methods',box).innerHTML=options(unique(m.items.filter(c=>!c.archived).map(c=>c.name)));
  }).catch(()=>{});
  $('input',form).focus();
  form.onsubmit=async e=>{
    e.preventDefault();
    if(form.inert)return;
    form.inert=true;
    try{
      let sha=item.sha;
      if(blob){
        const data=new FormData();data.append('image',blob);data.append('epoch',epoch);
        sha=(await api('images',data)).sha;
      }
      const values=Object.fromEntries(new FormData(form));
      const saved=await api('figures/'+r.id,{epoch,...item,sha,...values});
      document.dispatchEvent(new CustomEvent('thumbfigures',{detail:saved.digest}));
      box.close();
      if(done)done(saved);else toast('已保存到知识摘录 · 图表收藏');
    }catch(err){error.hidden=false;error.textContent=err.message;}
    finally{form.inert=false;}
  };
  box.oncancel=e=>{if(form.inert)e.preventDefault();};
}

async function showFigureGallery(){
  dialog('图表收藏',`<div class="figure-filter">
    <input type="search" aria-label="搜索图表" placeholder="名称、备注、编号或题名">
    <select id="fg-project" aria-label="科研项目"><option value="">全部项目</option>${state.projects.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
    <select id="fg-method" aria-label="研究方法"></select>
    <select id="fg-kind" aria-label="图表类型">${options(figureKinds,'','全部类型')}</select>
    </div><div class="fg-status"></div><div id="figure-grid"></div>`,true);
  const grid=$('#figure-grid'),query=$('.figure-filter input'),kind=$('#fg-kind'),project=$('#fg-project'),method=$('#fg-method');
  const [items,methods]=await Promise.all([api('figures'),api('methods')]);
  if(!grid.isConnected)return;
  const autoTags=new Map();
  for(const m of methods.items.filter(c=>!c.archived)){
    for(const id of m.papers){
      if(!autoTags.has(id))autoTags.set(id,[]);
      autoTags.get(id).push(m.name);
    }
  }
  function tags(o){return unique([...figureTags(o),...(autoTags.get(o.paper)||[])]);}
  function syncFilters(){
    method.innerHTML=options(unique(items.flatMap(tags)),method.value,'全部方法');
  }
  syncFilters();
  function paint(){
    const q=query.value.trim().toLowerCase();
    const filtered=items.filter(o=>{
      const r=record(o.paper);
      return r&&(!kind.value||o.kind===kind.value)&&(!project.value||r.projects.includes(+project.value))&&
        (!method.value||tags(o).includes(method.value))&&
        (!q||nameMatches(r,q)||[code(r.id),o.title,o.note,r.journal,r.project_names,r.methods,...tags(o)].join(' ').toLowerCase().includes(q));
    });
    $('.fg-status',modal).textContent=`${filtered.length} / ${items.length} 项　·　按原文献所属项目、关联方法卡和手填方法筛选`;
    grid.innerHTML=filtered.map(o=>{
      const r=record(o.paper);
      return `<article class="figure-card" data-figure="${o.id}">
        <button data-zoom="${esc(o.sha)}" title="放大图片"><img alt="${esc(o.title||o.kind)}" loading="lazy" src="/api/images/${esc(o.sha)}"></button>
        <div class="figure-text">
        <button class="plain fg-origin" title="${esc(r.title)}" data-record="${r.id}">${code(r.id)}　${esc(r.alias||r.title)}</button>
        <strong><span>${esc(o.kind)}</span>${esc(o.title||'未命名')}</strong>
        ${tags(o).length?`<small class="fg-tags">${tags(o).map(t=>`<span>${esc(t)}</span>`).join('')}</small>`:''}
        ${o.note?`<p>${esc(o.note)}</p>`:''}
        <div class="figure-tools">
          ${figureFile(r,o)?`<button class="plain fg-source" data-figure-source title="预览原文出处">${esc(figureLocation(r,o))}</button>`:`<small>${esc(figureLocation(r,o))}</small>`}
          <button class="plain" data-figure-report title="用此图表制作组会幻灯片">汇报</button>
          <button class="plain" data-figure-edit>编辑</button><button class="plain" data-figure-remove>移除</button>
        </div></div></article>`;
    }).join('')||`<div class="empty">${items.length?'没有匹配的收藏':'在 PDF 工具栏点「框选」，拖动选取图、表或公式，再点「收藏」。'}</div>`;
  }
  query.oninput=paint;kind.onchange=method.onchange=project.onchange=paint;
  grid.onclick=async e=>{
    const card=e.target.closest('[data-figure]');
    if(!card)return;
    const i=items.findIndex(o=>o.id===+card.dataset.figure),o=items[i];
    if(e.target.closest('[data-figure-source]'))Trace.view({paper:o.paper,digest:o.digest,page:o.page,rects:o.rects});
    if(e.target.closest('[data-figure-report]'))ReportStudio.open(o);
    if(e.target.closest('[data-figure-edit]'))editFigure(o,null,saved=>{items[i]=saved;syncFilters();paint();});
    if(e.target.closest('[data-figure-remove]')&&await ask('移除这项图表收藏？','原 PDF 和笔记中的截图都会保留。','移除收藏',true)){
      await api('figures/'+o.paper,{epoch:state.epoch,id:o.id,rev:o.rev,remove:true});
      document.dispatchEvent(new CustomEvent('thumbfigures',{detail:o.digest}));
      items.splice(i,1);syncFilters();paint();
    }
  };
  paint();query.focus();
}

function figureReferences(text){return Crossref.captions(text);}
function figureNavigation(...args){return Crossref.bind(...args);}
