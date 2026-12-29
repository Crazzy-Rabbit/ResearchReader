'use strict';
const readStates=['未读','在读','已读','精读'];
function scopeName(){
  if(Hierarchy.custom(folder))return Hierarchy.name(folder)||'我的分类';
  if(folder.startsWith('smart:'))return LinkDesk.get(folder)?.name||'动态集合';
  return folder==='★'?'我的收藏':folder.startsWith('project:')?state.projects.find(p=>p.id===+folder.slice(8))?.name:folder;
}
function projectNav(){
  const nav=$('#project-list');
  const item=(key,title,count)=>`<button data-scope="${key}" class="${folder===key?'active':''}">${icon('folder')}<span>${esc(title)}</span><small>${count}</small></button>`;
  nav.innerHTML=state.projects.map(p=>item('project:'+p.id,p.name,state.records.filter(r=>r.projects.includes(p.id)).length)).join('')+'<button class="plain" id="add-project">＋ 新建项目</button>';
  $('#add-project').onclick=()=>nameProject();
  $$('[data-scope]').forEach(b=>b.onclick=()=>go('library',b.dataset.scope));
  if(!$('#favorites'))$('#nav').insertAdjacentHTML('beforeend','<button id="favorites">'+icon('star')+'我的收藏</button>');
  $('#favorites').onclick=()=>go('library','★');
  $('#favorites').classList.toggle('active',folder==='★');
  $('#trash').innerHTML=icon('trash')+'回收站'+(state.trash.length?' · '+state.trash.length:'');
  $('#trash').onclick=()=>go('trash');
  $('#trash').classList.toggle('active',view==='trash');
}
function addRename(){
  $('#heading h1').insertAdjacentHTML('beforeend',` <button class="plain" id="rename" aria-label="重命名项目">${icon('edit')}</button>`);
  $('#rename').onclick=()=>nameProject(+folder.slice(8));
  $('#sync').innerHTML=icon('plus')+'加入已有文献';
  $('#sync').title='从总表选择一篇或多篇文章';
  $('#sync').onclick=()=>choosePapers(+folder.slice(8));
}
function choosePapers(pid){
  const selected=new Set();
  dialog('加入「'+scopeName()+'」',`<input type="search" id="find-paper" placeholder="搜索标题、别名、编号或期刊"><div id="candidates"></div>
    <footer class="section"><small>有草稿的文章请在编辑时勾选项目</small><button class="primary" id="collect">加入项目</button></footer>`);
  const input=$('#find-paper'), area=$('#candidates'), button=$('#collect');
  input.oninput=()=>{
    const q=input.value.trim().toLowerCase();
    area.innerHTML=state.records.filter(r=>!r.projects.includes(pid)&&(nameMatches(r,q)||(r.journal+' '+code(r.id)).toLowerCase().includes(q))).map(r=>
      `<label><input type="checkbox" value="${r.id}" ${hasDraft(r.id)?'disabled':''} ${selected.has(r.id)?'checked':''}><span>${aliasLabel(r)}${esc(r.title)}<small>${code(r.id)} · ${esc(r.journal)}${hasDraft(r.id)?' · 有草稿':''}</small></span></label>`
    ).join('')||'<p class="empty">没有可以加入的文章</p>';
  };
  area.onchange=e=>{
    const id=Number(e.target.value);
    if(e.target.checked)selected.add(id);else selected.delete(id);
    button.disabled=!selected.size;button.textContent='加入项目 · '+selected.size;
  };
  button.disabled=true;
  button.onclick=async()=>{
    button.disabled=true;
    try{
      await flushAll();
      await api('project/'+pid+'/add',{ids:[...selected],epoch:state.epoch});
      modal.close();await load();toast('已加入 '+selected.size+' 篇');
    }finally{button.disabled=false;}
  };
  input.oninput();input.focus();
}
function nameProject(id){
  dialog(id?'重命名项目':'新建项目',`<form id="project-form"><input required maxlength="60" placeholder="项目名称" value="${id?esc(scopeName()):''}"><p class="actions"><button class="primary">保存</button></p></form>`);
  $('#project-form input').focus();
  $('#project-form').onsubmit=async e=>{
    e.preventDefault();
    await flushAll();
    await api('project',{epoch:state.epoch,id,name:$('#project-form input').value});
    modal.close();await load();
  };
}
function projectChecks(r){
  return state.projects.map(p=>`<label><input data-check type="checkbox" value="${p.id}" ${r.projects?.includes(p.id)?'checked':''}>${esc(p.name)}</label>`).join('');
}
function recycle(){
  heading('回收站','找回后将保留原编号、阅读记录、项目和附件');
  page.innerHTML=state.trash.map(r=>`<div class="snap"><div>${code(r.id)}　${aliasLabel(r)} ${esc(r.title)}</div><button data-recover="${r.id}">找回</button></div>`).join('')||'<p class="empty">回收站为空</p>';
  $$('[data-recover]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    try{await api('recover/'+b.dataset.recover,{epoch:state.epoch});await load();toast('文献已找回');}finally{b.disabled=false;}
  });
}
function deskButton(r,plain=false){
  return r.pdf?`<button class="${plain?'plain inline-desk':'primary'}" data-desk="${r.id}">${icon('read')}并排阅读</button>`:'';
}
function starButton(r){
  return `<button class="plain star ${r.favorite?'gold':''}" aria-label="${r.favorite?'取消收藏':'收藏'}" data-star="${r.id}">${icon('star')}</button>`;
}
async function toggleStar(btn){
  const r=record(btn.dataset.star);
  btn.disabled=true;
  try{
    const updated=await api('star/'+r.id,{favorite:!r.favorite,epoch:state.epoch});
    replaceRecord(updated);
    btn.outerHTML=starButton(updated);
    if(view==='library'||view==='search')results();
  }finally{btn.disabled=false;}
}
function deskClick(e){
  const el=e.target.closest('[data-star],[data-desk],[data-zoom],[data-jump-file]');
  if(!el)return false;
  e.preventDefault();
  if(el.dataset.jumpFile){
    const source={digest:el.dataset.jumpFile,page:Number(el.dataset.jumpPage)};
    if(el.closest('.desk'))$('#paper-view').jumpSource(source);
    else {
      const r=state.records.find(row=>row.digest===source.digest||row.files.some(f=>f.digest===source.digest));
      if(r)openDesk(r.id,source);else showError(new Error('原 PDF 已更换'));
    }
  }
  if(el.dataset.star)toggleStar(el);
  if(el.dataset.desk)openDesk(el.dataset.desk);
  if(el.dataset.zoom){
    const z=$('#zoom-image');
    z.innerHTML=`<img alt="笔记截图" src="/api/images/${esc(el.dataset.zoom)}"><button aria-label="关闭">×</button>`;
    z.insertAdjacentHTML('beforeend',`<button class="read-picture">${icon('scan')}识别图片文字</button>`);
    z.onclick=e=>{if(e.target.closest('.read-picture'))LocalText.open({sha:el.dataset.zoom});else z.close();};
    z.showModal();
  }
  return true;
}
function shotTile(im){
  const image=`<img loading="lazy" alt="笔记截图" src="/api/images/${esc(im.sha)}">`;
  const zoom=`data-zoom="${esc(im.sha)}" title="放大截图"`;
  if(!im.digest||!im.page)return `<button type="button" ${zoom}>${image}</button>`;
  return `<span class="shot-tile"><button type="button" class="shot-source" data-jump-file="${esc(im.digest)}" data-jump-page="${Number(im.page)}" title="返回原文第 ${Number(im.page)} 页">${image}</button><button type="button" class="shot-preview" ${zoom}>${icon('expand')}</button></span>`;
}
function gallery(images,k,editable=false){
  return (images||[]).map((im,i)=>im.field!==k?'':`<span class="thumbnail">${shotTile(im)}${sourceLink(im)}${editable?`<button type="button" data-drop="${i}" aria-label="移除截图">×</button>`:''}</span>`).join('');
}
function bindShots(form,images,changed,slot){
  const paint=()=>{
    $$('[data-field]',form).forEach(g=>g.innerHTML=gallery(images,g.dataset.field,true));
    $$('[data-drop]',form).forEach(b=>b.onclick=()=>{images.splice(+b.dataset.drop,1);paint();changed();});
  };
  paint();
  if(form.closest('.desk'))bindExcerptLinks(form,Number(slot));
  form.addEventListener('paste',e=>{
    const field=e.target.name;
    const files=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'));
    if(!files.length||!notes.includes(field))return;
    e.preventDefault();
    form.addShots(field,files);
  });
  form.addShots=async(field,files,source={})=>{
    form.busy=(form.busy||0)+1;
    form.dataset.pasting='1';
    const exit=$('#close',modal);
    if(exit&&modal.contains(form))exit.disabled=true;
    const tip=$('.paste-tip',form).firstChild;
    tip.textContent='正在保存截图…';
    try{
      for(const f of files){
        const data=new FormData();
        data.append('image',f);data.append('epoch',state.epoch);
        const {sha}=await api('images',data);
        images.push({sha,field,...source});paint();changed();await flush(slot,form);
      }
      tip.textContent=source.page?'点击截图回原文，右下角放大':'点击截图放大，Ctrl + V 继续粘贴';return true;
    }catch(err){tip.textContent='截图未保存，'+err.message;}
    finally{if(!--form.busy){delete form.dataset.pasting;if(exit)exit.disabled=false;}}
  };
}

function renderSingle(id,source=null,split=null){
  const r=record(id);
  if(!r?.pdf){toast('暂未关联正文 PDF');return;}
  dialog(code(r.id)+' · '+(r.alias||r.title),`<div class="workspace">
    <div class="reading-stack"><div class="reader"></div></div>
    <div id="splitter" role="separator" tabindex="0" aria-label="调整分栏" aria-orientation="vertical"></div>
    <section id="desk-editor"></section></div>`);
  modal.className='desk';
  $('header',modal).insertAdjacentHTML('beforeend',Reading.queueButton(r)+starButton(r));
  editor($('#desk-editor'),r);
  attachReader($('.workspace .reader'),r,source);
  readerShell(false);
  splitReading(r,split);
  enableSplitter('reader.width',59,35,73);
}
function enableSplitter(key,start,low,high){
  const grip=$('#splitter'), space=$('.workspace');
  let ratio=Number(localStorage.getItem(key))||start;
  const adjust=n=>{
    ratio=Math.max(low,Math.min(high,n));
    space.style.setProperty('--portion',ratio+'%');
    localStorage.setItem(key,ratio);
  };
  space.editionWidth=adjust;
  adjust(space.editionRatio||ratio);
  const rememberWidth=()=>$('.reader',space)?.edition?.remember();
  grip.onpointerup=rememberWidth;
  grip.onpointerdown=e=>grip.setPointerCapture(e.pointerId);
  grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId))adjust((e.clientX-space.getBoundingClientRect().left)/space.clientWidth*100);};
  grip.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){adjust(ratio+(e.key==='ArrowLeft'?-3:3));rememberWidth();}};
}
function attachReader(pane,r,source=null){
  const files=[r,...r.files];
  pane.innerHTML=`${modal.classList.contains('pair')?`<div class="pair-title" title="${esc(r.title)}"><b>${code(r.id)}</b><span>${esc(r.alias||r.title)}</span></div>`:''}
      <div class="controls">
        <select id="edition" aria-label="切换正文和附件">${files.map((f,i)=>`<option value="${i}" title="${esc(f.source)}">${esc(f.edition_name || (i?f.kind+' '+i:'正文'))}</option>`).join('')}</select>
        <button id="prev-page" aria-label="上一页">${icon('left')}</button>
        <input id="folio" aria-label="页码" inputmode="numeric" value="1"><span id="total"></span>
        <button id="next-page" aria-label="下一页">${icon('right')}</button>
        <button id="minus" aria-label="缩小">−</button><button id="fit" title="适应宽度">适宽</button><button id="plus" aria-label="放大">＋</button>
        <a id="external" target="_blank" rel="noopener" title="单独打开 PDF">单独打开</a>
      </div><div class="pdf-body"><div id="paper-view" tabindex="0"></div></div>`;
  const container=$('#paper-view',pane);
  let doc, task, file, zoom=1, current=1, session=0, layout=0, timer, vis, pdfjs, initial;
  const loupe=StudioUI.loupe(pane,container,()=>doc);
  const prefs=pane.prefs={...Comfort.viewDefault};
  const copy=pane.classList.contains('split-copy'),space=pane.closest('.workspace');
  let placeTimer,lastLocation,loadingLocation,zoomTimer,zoomFrame,zoomGoal;
  function checkpoint(){
    clearTimeout(placeTimer);
    if(copy||!doc||!file)return;
    const currentPos=pane.snapshot();
    const pos=currentPos?.dy!=null?currentPos:lastLocation;
    if(pos?.digest===file.digest)Reading.remember(pos,doc.numPages);
  }
  function schedule(){
    if(copy||!doc)return;
    const p=pane.snapshot();
    if(p?.dy!=null)lastLocation=p;
    clearTimeout(placeTimer);placeTimer=setTimeout(checkpoint,310);
  }
  window.addEventListener('pagehide',checkpoint);
  pane.checkpoint=checkpoint;
  pane.pageCount=()=>doc?.numPages;
  pane.scale=()=>zoom;
  pane.snapshot=()=>{
    if(!doc||!file)return loadingLocation||null;
    const sheet=container.children[current-1];
    const pos={digest:file.digest,page:current,zoom,prefs:{...prefs}};
    if(sheet?.offsetHeight){
      pos.dy=(container.scrollTop-sheet.offsetTop)/sheet.offsetHeight;
      pos.dx=container.scrollLeft/sheet.offsetWidth;
    }
    return pos.dy==null&&lastLocation?.digest===pos.digest?lastLocation:pos;
  };
  const ink=initAnnotations(container,r,files,()=>file,()=>doc);
  const parts={};
  for(const node of $$('[id]',pane)){
    parts[node.id]=node;
    node.dataset.part=node.id;
    if(pane.classList.contains('other-reader'))node.id+='-other'+(pane.dataset.region||'');
  }
  const folio=parts.folio;
  const atlas=PageAtlas.bind(pane,folio,parts.total,()=>current,jump,ink.notify);
  const tools=$('.controls',pane);
  const layoutBtn=document.createElement('button');
  layoutBtn.type='button';layoutBtn.dataset.layoutMenu='';layoutBtn.title='阅读设置 · 双页、纸张和笔记排版';
  layoutBtn.setAttribute('aria-label','阅读设置');layoutBtn.innerHTML=icon('adjust');
  layoutBtn.onclick=()=>Comfort.menu(layoutBtn,pane);
  tools.insertBefore(layoutBtn,parts.external);
  const scanBtn=document.createElement('button');
  scanBtn.type='button';scanBtn.dataset.recognize='';scanBtn.title='识别本页文字 · 本地 OCR';
  scanBtn.setAttribute('aria-label','本地 OCR');scanBtn.innerHTML=icon('scan');
  scanBtn.onclick=()=>{if(doc&&file)LocalText.open({digest:file.digest,page:current,id:r.id,fileId:file.id,total:doc.numPages,kind:file.kind||'正文'});};
  tools.insertBefore(scanBtn,layoutBtn);
  const utils=readerTools(pane,container,()=>doc,()=>current,jump,r);
  const columns=PaperColumns.bind(pane,container,parts,(mode,regionIndex)=>{
    if(!doc)return;
    utils.savePoint(current);
    const anchor=pane.snapshot();
    prefs.columnMode=mode;prefs.columnSide=regionIndex??0;zoom=1;
    columns.paint();storeView();
    ink.reset();arrange();
    if(regionIndex==null&&anchor?.dy>.025)restoreOffset({...anchor,dx:null});
    schedule();StudioTabs.persist();
  },jump,()=>doc);
  const editionStore=Editions.bind(pane,r,()=>file,value=>{
    const {crop,portion,zoom:scale,...settings}=value;
    Object.assign(prefs,settings,{columnSide:0});zoom=scale;
    container.dataset.tone=prefs.tone;
    localStorage.setItem('pdfview.'+file.digest,JSON.stringify(prefs));
    localStorage.setItem('pdfzoom.'+file.digest,zoom);
    columns.reset();ink.reset();arrange();showScale();schedule();StudioTabs.persist();
  });
  function storeView(){
    if(copy||!file)return;
    localStorage.setItem('pdfview.'+file.digest,JSON.stringify(prefs));
    localStorage.setItem('pdfzoom.'+file.digest,zoom);
    editionStore.remember();
  }
  const spread=()=>columns.active()?1:prefs.columns;
  const scrolling=()=>!columns.active()&&prefs.continuous;
  const fitPage=()=>!columns.active()&&prefs.fitPage;
  function fittedWidth(full,page){
    return Math.max(90,Math.floor(full*zoom/(columns.active()?columns.frame(page).width:1)));
  }
  function showScale(){
    parts.fit.textContent=fitPage()?'整页':zoom===1?'适宽':Math.round(zoom*100)+'%';
    parts.fit.title=columns.mode()==='column'?'适应栏宽':columns.active()?'适应内容宽度':'适应宽度';
  }
  container.jumpSource=src=>{
    const idx=files.findIndex(f=>f.digest===src.digest);
    if(idx===-1){ink.notify('原 PDF 已更换');return;}
    if(doc)utils.savePoint();
    if(file?.digest===src.digest&&doc){
      if(src.prefs&&src.zoom){
        Object.assign(prefs,src.prefs);zoom=src.zoom;container.dataset.tone=prefs.tone;
        columns.paint();arrange();
      }
      jump(src.page,false,src.prefs?.columnSide||0);
      restoreOffset(src);
    }else{parts.edition.value=String(idx);openFile(src.page,src.query,src);}
  };
  function restoreOffset(pos){
    if(!pos||pos.dy==null)return;
    const sheet=container.children[current-1];
    if(!sheet?.offsetHeight)return;
    if(columns.active())sheet.pendingOffset=pos;
    container.scrollTop=sheet.offsetTop+sheet.offsetHeight*pos.dy;
    if(pos.dx!=null)container.scrollLeft=sheet.offsetWidth*pos.dx;
    schedule();
  }
  pane.canReturnTo=pos=>!!doc&&pos?.digest===file?.digest;
  pane.returnTo=pos=>{
    if(!doc)return;
    if(pos.prefs&&pos.zoom&&(zoom!==pos.zoom||Object.keys(pos.prefs).some(k=>prefs[k]!==pos.prefs[k]))){
      Object.assign(prefs,pos.prefs);zoom=pos.zoom;container.dataset.tone=prefs.tone;
      columns.paint();arrange();
    }
    jump(pos.page,false,pos.prefs?.columnSide||0);restoreOffset(pos);
  };
  pane.follow=(page,fraction)=>{
    if(!doc||!container.children.length)return;
    const n=Math.max(1,Math.min(doc.numPages,page));
    if(n!==current)jump(n,false,columns.side());
    const sheet=container.children[n-1];
    if(sheet?.offsetHeight)container.scrollTop=sheet.offsetTop+fraction*sheet.offsetHeight;
  };
  function remember(n){
    if(!file||!doc)return;
    if(spread()===2){
      if(current!==n)container.children[current-1]?.classList.remove('current-page');
      container.children[n-1]?.classList.add('current-page');
    }
    current=n;utils.current(n);
    if(document.activeElement!==folio)folio.value=n;
    atlas.show(n);
    schedule();
  }
  const rowStart=n=>n-(n-1)%spread();
  let displayed=[];
  function displayRow(n){
    if(scrolling())return;
    const start=rowStart(n);
    if(displayed[0]===container.children[start-1])return;
    for(const el of displayed)el.hidden=true;
    displayed=[];
    for(let i=start-1;i<Math.min(doc.numPages,start-1+spread());i++){
      const el=container.children[i];el.hidden=false;displayed.push(el);
    }
  }
  function jump(n,track=true,side=0){
    stopScroll();
    if(!doc||!container.children.length)return;
    n=Math.min(doc.numPages,Math.max(1,Math.round(+n)||current));
    const dest=container.children[n-1];if(!dest)return;
    if(track)utils.savePoint(current);
    displayRow(n);
    if(columns.active()){
      prefs.columnSide=side;columns.paint();
      dest.pendingOffset=null;
      container.style.setProperty('--leaf',dest.style.width);
      if(columns.mode()==='auto'&&n===current&&container.adaptiveBlocks(n))zoomAt(null);
      columns.home(dest);
    }else{
      container.scrollTop=dest.offsetTop-10;
      if(dest.offsetLeft<container.scrollLeft||dest.offsetLeft>=container.scrollLeft+container.clientWidth)
        container.scrollLeft=Math.max(0,dest.offsetLeft-10);
    }
    folio.value=n;remember(n);
    pane.dispatchEvent(new CustomEvent('pagejump',{detail:{manual:track}}));
    space.dispatchEvent(new Event('locationchange'));
  }
  function turn(direction){
    if(!doc)return;
    if(columns.step(direction,current,doc.numPages,jump))return;
    if(columns.mode()==='column'){
      const index=(current-1)*2+columns.side()+direction;
      if(index>=0&&index<doc.numPages*2)jump(1+Math.floor(index/2),true,index%2);
      return;
    }
    const n=rowStart(current)+direction*spread();
    if(n>=1&&n<=doc.numPages)jump(n);
  }
  parts['prev-page'].onclick=()=>turn(-1);
  parts['next-page'].onclick=()=>turn(1);
  container.addEventListener('pointerdown',e=>{
    const sheet=e.target.closest('.sheet');
    if(sheet&&spread()===2)remember(+sheet.dataset.n);
  });
  folio.onchange=()=>atlas.input(folio.value);
  folio.onkeydown=e=>{if(e.key==='Enter')folio.blur();};
  pane.turn=turn;
  let lastMotion=0;
  container.onscroll=()=>{
    lastMotion=performance.now();
    schedule();
    if(!doc||!vis)return;
    if(columns.mode()==='column'){
      const el=container.children[current-1];
      const center=(container.scrollLeft+container.clientWidth/2-el.offsetLeft)/el.offsetWidth;
      const delta=center-columns.frame(current).mid;
      if(Math.abs(delta)>.04&&columns.side()!==Number(delta>0)){
        prefs.columnSide=Number(delta>0);columns.paint();schedule();
      }
    }
    if(!scrolling())return;
    const y=container.scrollTop+Math.min(180,container.clientHeight*.32),step=spread();
    const i=rowStart(current)-1;
    if(container.children[i].offsetTop<=y&&(i+step>=doc.numPages||container.children[i+step].offsetTop>y))return;
    // Dragging the scrollbar across a long paper should not walk every page.
    let lo=0,hi=Math.ceil(doc.numPages/step);
    while(hi-lo>1){
      const mid=Math.floor((lo+hi)/2);
      if(container.children[mid*step].offsetTop>y)hi=mid;else lo=mid;
    }
    if(lo*step!==i)remember(lo*step+1);
  };
  // Keep the same page and text nodes while changing magnification. The next
  // bitmap is drawn offscreen and replaces the old one only once it is ready.
  const visible=new Set(),pages=new Map(),pending=new Set();
  let running=0,selecting=false,releaseFrame,zooming=false;
  const ratios=new Map();
  const selected=el=>{
    const s=window.getSelection();
    return !!(s?.rangeCount&&!s.isCollapsed&&s.getRangeAt(0).intersectsNode(el));
  };
  function dropBitmap(el,item){
    item.render?.cancel();
    if(item.canvas){
      item.canvas.remove();item.canvas.width=item.canvas.height=0;
      item.canvas=null;item.width=0;
    }
  }
  function forget(el,item){
    dropBitmap(el,item);
    item.text?.cancel();
    pages.delete(el);
    el.replaceChildren();
    item.pg?.cleanup();
  }
  function evict(){
    for(const [el,item] of pages){
      if(visible.has(el))continue;
      if(selected(el)){
        // Never retain a stack of full-size bitmaps for a long selection.
        if(!item.drawing)dropBitmap(el,item);
      }else forget(el,item);
    }
  }
  function selectionChanged(){
    if(!releaseFrame&&pages.size>visible.size)
      releaseFrame=requestAnimationFrame(()=>{releaseFrame=0;evict();});
  }
  const selectionEnded=()=>{selecting=false;selectionChanged();};
  document.addEventListener('selectionchange',selectionChanged);
  container.addEventListener('pointerdown',e=>{
    selecting=e.button===0&&!container.dataset.ink&&!!e.target.closest('.textLayer');
  });
  document.addEventListener('pointerup',selectionEnded,true);
  document.addEventListener('pointercancel',selectionEnded,true);
  function wipe(){
    stopScroll();
    clearTimeout(zoomTimer);cancelAnimationFrame(zoomFrame);
    zoomGoal=null;zooming=false;container.classList.remove('wheel-zoom');
    ++layout;vis?.disconnect();vis=null;displayed=[];
    pending.clear();visible.clear();
    for(const [el,item] of pages)forget(el,item);
    container.replaceChildren();
  }
  function pageFor(el){
    if(!pages.has(el))pages.set(el,{ready:doc.getPage(+el.dataset.n)});
    return pages.get(el);
  }
  function sizePage(el,ratio){
    const n=+el.dataset.n;
    if(ratios.get(n)===ratio)return;
    ratios.set(n,ratio);
    const anchor=n<current&&scrolling()?container.children[current-1]:null;
    const top=anchor?.offsetTop;
    el.style.height='calc(var(--leaf) * '+ratio+')';
    if(anchor&&anchor.offsetTop!==top)container.scrollTop+=anchor.offsetTop-top;
  }
  function fitText(el,item){
    if(!item.layer||!item.textWidth)return;
    item.layer.style.transform='scale('+(el.clientWidth/item.textWidth)+') '+item.rotation;
  }
  function linkText(el,item){
    if(!item.finished||item.links===el.clientWidth||zooming)return;
    item.links=el.clientWidth;
    for(const b of el.querySelectorAll('.figure-link'))b.remove();
    utils.paintMatches(el);ink.linkFigures(el);
  }
  async function textFor(el,item){
    try{
      const pg=item.pg=await item.ready;
      if(pages.get(el)!==item)return false;
      const base=pg.getViewport({scale:1});
      sizePage(el,base.height/base.width);
      const runs=await pg.getTextContent();
      if(pages.get(el)!==item||!el.clientWidth)return false;
      const scale=el.clientWidth/base.width,viewport=pg.getViewport({scale});
      const layer=item.layer=document.createElement('div');
      layer.className='textLayer';
      item.textWidth=el.clientWidth;
      layer.style.setProperty('--total-scale-factor',String(scale*pg.userUnit));
      el.append(layer);
      item.text=new pdfjs.TextLayer({textContentSource:runs,container:layer,viewport});
      // Preserve the unscaled PDF.js coordinate system even while the grid changes
      // width. Its absolutely positioned text spans use percentages of this box.
      const w=viewport.width,h=viewport.height,angle=viewport.rotation;
      layer.style.width=(angle%180?h:w)+'px';
      layer.style.height=(angle%180?w:h)+'px';
      item.rotation=angle===90?'translateX('+w+'px) rotate(90deg)':
        angle===180?'translate('+w+'px,'+h+'px) rotate(180deg)':
        angle===270?'translateY('+h+'px) rotate(270deg)':'';
      fitText(el,item);
      await item.text.render();
      if(pages.get(el)!==item)return false;
      if(!(angle%180))alignText(item.text.textDivs,runs.items,el.clientWidth/base.width*pg.userUnit);
      item.text=null;item.finished=true;
      if(visible.has(el))linkText(el,item);
      return true;
    }catch{
      if(pages.get(el)===item){item.layer?.remove();item.task=null;}
      return false;
    }
  }
  async function afterMotion(el,item){
    while(scrolling()&&!selecting&&!selected(el)&&performance.now()-lastMotion<95&&pages.get(el)===item)
      await new Promise(done=>setTimeout(done,100));
    if(pages.get(el)===item){
      if(item.finished)linkText(el,item);
      else item.task??=textFor(el,item);
    }
  }
  container.ensureSelectionText=async(first,last)=>{
    const v=layout;
    if(!doc||first<1||last>doc.numPages||first>last||last-first>=80)return false;
    for(let n=first;n<=last;n++){
      const el=container.children[n-1];
      if(v!==layout||!el||el.hidden||!selected(el))return false;
      const item=pageFor(el);
      if(!await (item.task??=textFor(el,item)))return false;
    }
    return v===layout;
  };
  async function draw(el,item){
    let canvas;
    const alive=()=>pages.get(el)===item&&visible.has(el);
    try{
      const pg=item.pg=await item.ready;
      if(!alive())return;
      const base=pg.getViewport({scale:1});
      if(columns.active()&&!item.measured){
        await columns.measure(pg);
        if(!alive()||current!==pg.pageNumber||el.hidden)return;
        item.measured=true;
        columns.seek(pg.pageNumber,el.pendingOffset);
        const w=fittedWidth(container.clientWidth-24,current);
        container.style.setProperty('--leaf',w+'px');
        el.style.width=w+'px';
        sizePage(el,base.height/base.width);
        columns.home(el);
        if(el.pendingOffset)restoreOffset(el.pendingOffset);
        el.pendingOffset=null;
        schedule();
      }
      sizePage(el,base.height/base.width);
      const width=el.clientWidth;
      if(!width||item.width===width)return;
      const viewport=pg.getViewport({scale:width/base.width});
      const budget=copy?4500000:7000000;
      const dpr=Math.min(Math.max(devicePixelRatio,1.25),2.25,Math.sqrt(budget/(viewport.width*viewport.height)),11000/Math.max(viewport.width,viewport.height));
      canvas=document.createElement('canvas');
      canvas.width=Math.ceil(viewport.width*dpr);canvas.height=Math.ceil(viewport.height*dpr);
      const render=item.render=pg.render({canvas,viewport,annotationMode:pdfjs.AnnotationMode.DISABLE,transform:[dpr,0,0,dpr,0,0]});
      await render.promise;
      if(!alive()||(width!==el.clientWidth&&item.canvas))return;
      canvas.dataset.rendered='true';
      if(item.canvas){
        item.canvas.replaceWith(canvas);item.canvas.width=item.canvas.height=0;
      }else el.prepend(canvas);
      item.canvas=canvas;item.width=width;
      if(+el.dataset.n===current)space.dispatchEvent(new Event('locationchange'));
      ink.paint(el);
      if(!item.traced&&source?.proof&&source.digest===file.digest&&source.page===+el.dataset.n){
        Trace.paint(el,source.proof);item.traced=true;
      }
      afterMotion(el,item);
    }catch(err){
      if(alive()&&!item.canvas&&err.name!=='RenderingCancelledException'){
        const msg=document.createElement('span');msg.textContent='本页无法显示，请使用“单独打开”。';el.append(msg);
      }
    }finally{
      if(canvas&&canvas!==item.canvas)canvas.width=canvas.height=0;
      item.render=null;
    }
  }
  function drain(){
    while(running<2&&pending.size){
      let next;
      for(const el of pending)if(!next||Math.abs(+el.dataset.n-current)<Math.abs(+next.dataset.n-current))next=el;
      pending.delete(next);
      if(next.hidden||!visible.has(next))continue;
      const item=pageFor(next);
      if(item.drawing||item.canvas&&(zooming||item.width===next.clientWidth))continue;
      item.drawing=next.clientWidth;running++;
      draw(next,item).finally(()=>{
        const stale=item.drawing!==next.clientWidth;
        item.drawing=0;running--;
        if(stale&&pages.get(next)===item&&visible.has(next)&&!zooming)pending.add(next);
        drain();
      });
    }
  }
  // On Windows the DOM and the canvas can choose different fallback fonts for
  // generic PDF text. Match selectable lines to their original PDF dimensions.
  function alignText(spans,items,scale){
    if(!spans?.length||spans.length!==items.length||spans.length>6000)return;
    const fixes=[];
    for(let i=0;i<spans.length;i++){
      const node=spans[i],run=items[i];
      if(run.str.length<2||!run.width||run.dir==='ttb'||!node.isConnected||node.style.getPropertyValue('--rotate'))continue;
      const width=node.getBoundingClientRect().width;
      if(width<2)continue;
      const ratio=run.width*scale/width;
      if(Math.abs(ratio-1)>.008&&ratio>.48&&ratio<2.2)
        fixes.push([node,ratio*(parseFloat(node.style.getPropertyValue('--scale-x'))||1)]);
    }
    for(const [node,k] of fixes)node.style.setProperty('--scale-x',k);
  }
  function arrange(){
    if(!doc||!initial||!container.clientWidth)return;
    wipe();
    const full=(container.clientWidth-24-(spread()-1)*12)/spread();
    const pageFit=Math.floor((container.clientHeight-24)*initial.width/initial.height);
    const w=fitPage()?Math.max(90,Math.floor(Math.min(full,pageFit))):fittedWidth(full,current);
    if(fitPage())zoom=w/full;
    container.style.setProperty('--leaf',w+'px');
    container.style.setProperty('--leaves',spread());
    container.dataset.flow=scrolling()?'scroll':'turn';
    const version=layout,frag=document.createDocumentFragment(),paged=!scrolling();
    for(let i=1;i<=doc.numPages;i++){
      const el=document.createElement('div');el.className='sheet';el.dataset.n=i;
      if(paged)el.hidden=true;
      if(columns.active())el.style.width=w+'px';
      el.style.height='calc(var(--leaf) * '+(ratios.get(i)||initial.height/initial.width)+')';
      frag.append(el);
    }
    container.append(frag);displayRow(current);
    vis=new IntersectionObserver(entries=>{
      if(version!==layout)return;
      for(const {isIntersecting,target} of entries){
        if(isIntersecting){visible.add(target);pending.add(target);}
        else{visible.delete(target);pending.delete(target);}
      }
      evict();drain();
    },{root:container,rootMargin:'720px 0px'});
    for(const el of container.children)vis.observe(el);
    jump(current,false,columns.side());showScale();
  }
  function finishZoom(){
    clearTimeout(zoomTimer);zooming=false;
    container.classList.remove('wheel-zoom');
    storeView();
    for(const el of visible){
      const item=pages.get(el);
      if(item?.canvas&&item.width!==el.clientWidth){
        // Old links are in the previous CSS pixel coordinates.
        for(const b of el.querySelectorAll('.figure-link'))b.remove();
        item.links=0;
        if(item.drawing!==el.clientWidth)item.render?.cancel();
      }else if(item?.finished)linkText(el,item);
      pending.add(el);
    }
    drain();schedule();
  }
  function zoomAt(next,x=container.clientWidth/2,y=container.clientHeight/2,live=false,target=null){
    if(!doc)return;
    stopScroll();
    const el=target?.parentNode===container?target:container.children[current-1];
    if(!el?.offsetWidth||!el.offsetHeight)return;
    const dx=(container.scrollLeft+x-el.offsetLeft)/el.offsetWidth;
    const dy=(container.scrollTop+y-el.offsetTop)/el.offsetHeight;
    if(next!==null){
      prefs.fitPage=false;
      zoom=Math.min(4,Math.max(.2,next||1));
    }
    const full=(container.clientWidth-24-12*(spread()-1))/spread();
    const w=fittedWidth(full,current);
    const changed=el.offsetWidth!==w;
    if(changed){
      zooming=true;
      container.classList.add('wheel-zoom');
      // One CSS change scales every known page ratio, including mixed paper sizes.
      container.style.setProperty('--leaf',w+'px');
      if(columns.active())el.style.width=w+'px';
      container.scrollLeft=el.offsetLeft+dx*el.offsetWidth-x;
      container.scrollTop=el.offsetTop+dy*el.offsetHeight-y;
      for(const [sheet,item] of pages)fitText(sheet,item);
    }
    showScale();clearTimeout(zoomTimer);
    if(live)zoomTimer=setTimeout(finishZoom,105);
    else finishZoom();
  }
  for(const [k,d] of [['minus',-.15],['fit',0],['plus',.15]]){
    parts[k].onmousedown=e=>{if(!e.button&&selected(container))e.preventDefault();};
    parts[k].onclick=()=>{
      zoomAt(d?zoom+d:1);
      if(!d&&doc&&columns.active()){
        const el=container.children[current-1];
        columns.home(el);el.pendingOffset={dy:el.pendingOffset?.dy,dx:null};
        restoreOffset(el.pendingOffset);
      }
    };
  }
  container.ondblclick=e=>{
    if(e.defaultPrevented)return;
    if(container.dataset.ink||e.target.closest('.textLayer span')||!e.target.closest('.sheet'))return;
    const b=container.getBoundingClientRect();zoomAt(zoom>1.1?1:2,e.clientX-b.left,e.clientY-b.top);
  };
  pane.refreshLayout=(redraw,reset)=>{
    container.dataset.tone=prefs.tone;
    if(!file)return;
    if(redraw&&columns.active()){prefs.columnMode='normal';prefs.columnSide=0;columns.paint();reset=true;}
    if(!copy)localStorage.setItem('pdfview.'+file.digest,JSON.stringify(prefs));
    if(reset){zoom=1;if(!copy)localStorage.setItem('pdfzoom.'+file.digest,1);}
    if(redraw&&doc){ink.reset();arrange();container.scrollLeft=0;}
    editionStore.remember();
    schedule();StudioTabs.persist();
  };
  // Smooth discrete wheel steps only. A trackpad already supplies momentum.
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let scrollFrame=0,remaining=0,lastStep=0;
  function stopScroll(){
    if(scrollFrame)cancelAnimationFrame(scrollFrame);
    scrollFrame=0;remaining=0;
  }
  function glide(now){
    scrollFrame=0;
    const dt=Math.max(8,Math.min(45,now-lastStep));
    lastStep=now;
    const from=container.scrollTop;
    container.scrollTop+=Math.abs(remaining)<3?remaining:remaining*(1-Math.exp(-dt/40));
    const used=container.scrollTop-from;
    remaining-=used;
    if(used&&Math.abs(remaining)>.55)scrollFrame=requestAnimationFrame(glide);
    else remaining=0;
  }
  container.addEventListener('pointerdown',stopScroll);
  container.addEventListener('wheel',e=>{
    if(e.defaultPrevented||!e.deltaY||!doc)return;
    const mode=e.deltaMode,dy=e.deltaY*(mode===1?16:mode===2?container.clientHeight:1);
    if(!e.ctrlKey&&!e.metaKey){
      if(!scrolling()||selecting||e.shiftKey||e.altKey||e.deltaX||!e.cancelable||reduced.matches||
        (!mode&&(Math.abs(dy)<80||!Number.isInteger(dy)))){stopScroll();return;}
      e.preventDefault();
      if(remaining*dy<0)remaining=0;
      remaining+=dy;
      if(!scrollFrame){
        lastStep=performance.now()-12;
        scrollFrame=requestAnimationFrame(glide);
      }
      return;
    }
    e.preventDefault();stopScroll();
    const rect=container.getBoundingClientRect(),el=e.target.closest('.sheet');
    zoomGoal=Math.min(4,Math.max(.2,(zoomGoal||zoom)*Math.exp(Math.max(-.22,Math.min(.22,-.0017*dy)))));
    cancelAnimationFrame(zoomFrame);
    zoomFrame=requestAnimationFrame(()=>{
      const goal=zoomGoal;zoomGoal=null;
      if(doc)zoomAt(goal,e.clientX-rect.left,e.clientY-rect.top,true,el);
    });
  },{passive:false});
  let width=0,height=0;
  const resize=new ResizeObserver(()=>{
    if(width===container.clientWidth&&(!fitPage()||height===container.clientHeight))return;
    width=container.clientWidth;height=container.clientHeight;
    clearTimeout(timer);timer=setTimeout(()=>{if(doc){if(fitPage())arrange();else zoomAt(null);}},125);
  });
  resize.observe(container);
  // Let PDF.js finish the worker's open handshake when a tab closes immediately.
  function releaseDocument(){
    const old=task;task=null;
    if(!old)return;
    const timeout=setTimeout(dispose,15000);
    let done=false;
    function dispose(){
      if(done)return;
      done=true;clearTimeout(timeout);
      old.destroy().catch(()=>{});
    }
    old.promise.then(dispose,dispose);
  }
  async function openFile(targetPage,query='',position=null){
    $('.bp-note',pane)?.remove();
    checkpoint();lastLocation=null;clearTimeout(zoomTimer);cancelAnimationFrame(zoomFrame);zoomGoal=null;
    pane.dispatchEvent(new Event('documentreset'));
    atlas.reset();ink.reset();utils.reset();
    const turn=++session;
    wipe();releaseDocument();doc=initial=null;
    file=files[parts['edition'].value];
    zoom=Math.max(.2,Math.min(4,Number(localStorage.getItem('pdfzoom.'+file.digest))||1));
    const restore=position||(targetPage?null:Reading.anchor(file));
    const style=editionStore.load(file.digest);
    if(style)zoom=style.zoom;
    if(restore?.zoom)zoom=restore.zoom;
    const {crop,portion,zoom:ignored,...options}=style||{};
    Object.assign(prefs,{columnMode:'normal',columnSide:0},Comfort.stored('pdfview.'+file.digest,Comfort.viewDefault),options,restore?.prefs||{});
    prefs.columns=prefs.columns===2?2:1;
    loadingLocation={digest:file.digest,page:Number(targetPage)||restore?.page||state.positions[file.digest]||1,zoom,prefs:{...prefs}};
    for(const key of ['dx','dy'])if(Number.isFinite(restore?.[key]))loadingLocation[key]=restore[key];
    ratios.clear();columns.reset();
    container.dataset.tone=prefs.tone;
    const url='/api/pdf/'+file.id, root='/static/pdfjs/';
    parts['external'].href='/api/annotated/'+file.id;
    container.textContent='正在打开本地 PDF…';
    try{
      pdfjs=await import('/static/pdfjs/build/pdf.min.mjs');
      if(turn!==session)return;
      pdfjs.GlobalWorkerOptions.workerSrc=root+'build/pdf.worker.min.mjs';
      task=pdfjs.getDocument({url,disableStream:true,disableAutoFetch:true,rangeChunkSize:262144,cMapUrl:root+'cmaps/',cMapPacked:true,standardFontDataUrl:root+'standard_fonts/',wasmUrl:root+'wasm/',iccUrl:root+'iccs/',isEvalSupported:false});
      const loaded=await task.promise, first=await loaded.getPage(1);
      if(turn!==session)return;
      doc=loaded;initial=first.getViewport({scale:1});
      parts['total'].textContent='/ '+doc.numPages;
      current=Math.max(1,Math.min(doc.numPages,Number(targetPage)||restore?.page||state.positions[file.digest]||1));
      width=container.clientWidth;height=container.clientHeight;arrange();
      const sheet=container.children[current-1];
      restoreOffset(restore);
      if(source?.proof?.length&&source.digest===file.digest&&source.page===current){
        const box=source.proof[0];
        container.scrollTop=sheet.offsetTop+box[1]*sheet.offsetHeight-container.clientHeight*.28;
        container.scrollLeft=sheet.offsetLeft+box[0]*sheet.offsetWidth-container.clientWidth*.15;
        if(columns.active())sheet.pendingOffset=pane.snapshot();
      }
      atlas.open(doc,file.digest);
      utils.ready(query,!!source?.fromResults);
      if(restore?.findScope)pane.applyScope(restore.findScope);
      ReadingStop.show(pane);
      ClipShelf.indicate(pane);
      space.dispatchEvent(new Event('locationchange'));
    }catch(err){if(turn===session)container.textContent='无法预览这份 PDF，请点击“单独打开”。';}
  }
  parts['edition'].onchange=()=>{utils.savePoint();openFile();};
  function end(){
    checkpoint();
    cancelAnimationFrame(releaseFrame);
    document.removeEventListener('selectionchange',selectionChanged);
    document.removeEventListener('pointerup',selectionEnded,true);
    document.removeEventListener('pointercancel',selectionEnded,true);
    window.removeEventListener('pagehide',checkpoint);space.removeEventListener('readerclose',end);
    atlas.close();loupe.close();utils.close();columns.close();ink.close();++session;resize.disconnect();clearTimeout(timer);
    clearTimeout(zoomTimer);cancelAnimationFrame(zoomFrame);
    wipe();releaseDocument();doc=null;
    if(!copy)flush(String(r.id));
  }
  space.addEventListener('readerclose',end,{once:true});
  if(copy)pane.addEventListener('readerclose',end,{once:true});
  ToolStrip.mount(pane,r);
  Trail.watch(pane,r,container);
  Immersion.watch(pane,container);
  if(source?.digest&&files.some(f=>f.digest===source.digest))container.jumpSource(source);else openFile(source?.page,source?.query);
}
