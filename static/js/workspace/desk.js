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
  adjust(ratio);
  grip.onpointerdown=e=>grip.setPointerCapture(e.pointerId);
  grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId))adjust((e.clientX-space.getBoundingClientRect().left)/space.clientWidth*100);};
  grip.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight')adjust(ratio+(e.key==='ArrowLeft'?-3:3));};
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
  const columns=PaperColumns.bind(pane,container,parts,mode=>{
    if(!doc)return;
    utils.savePoint(current);
    const anchor=pane.snapshot();
    prefs.columnMode=mode;prefs.columnSide=0;zoom=1;
    columns.paint();storeView();
    ink.reset();arrange();
    if(anchor?.dy>.025)restoreOffset({...anchor,dx:null});
    schedule();StudioTabs.persist();
  });
  function storeView(){
    if(copy||!file)return;
    localStorage.setItem('pdfview.'+file.digest,JSON.stringify(prefs));
    localStorage.setItem('pdfzoom.'+file.digest,zoom);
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
    if(!doc||!container.children.length)return;
    n=Math.min(doc.numPages,Math.max(1,Math.round(+n)||current));
    const dest=container.children[n-1];if(!dest)return;
    if(track)utils.savePoint(current);
    displayRow(n);
    if(columns.active()){
      prefs.columnSide=side;columns.paint();
      dest.pendingOffset=null;
      container.style.setProperty('--leaf',dest.style.width);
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
  folio.onchange=()=>jump(folio.value);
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
    const y=container.scrollTop+Math.min(180,container.clientHeight*.32),step=prefs.columns;
    let i=rowStart(current)-1;
    while(i>0&&container.children[i].offsetTop>y)i-=step;
    while(i+step<doc.numPages&&container.children[i+step].offsetTop<=y)i+=step;
    if(i!==rowStart(current)-1)remember(i+1);
  };
  function wipe(){
    ++layout;vis?.disconnect();vis=null;displayed=[];
    for(const el of container.querySelectorAll('.sheet'))el.stop?.();
    container.replaceChildren();
  }
  async function draw(el,version){
    if(el.stop||version!==layout)return;
    let render,text,alive=true,pg,canvas;
    el.stop=()=>{
      alive=false;render?.cancel();text?.cancel();
      if(canvas&&canvas!==el.hold)canvas.width=canvas.height=0;
      el.replaceChildren();el.stop=null;pg?.cleanup();
    };
    try{
      pg=await doc.getPage(Number(el.dataset.n));
      if(!alive)return;
      const base=pg.getViewport({scale:1});
      if(columns.active()){
        await columns.measure(pg);
        if(!alive||current!==pg.pageNumber||el.hidden||version!==layout)return;
        const w=fittedWidth(container.clientWidth-24,current);
        container.style.setProperty('--leaf',w+'px');
        el.style.width=w+'px';el.style.height=w*base.height/base.width+'px';
        columns.home(el);
        if(el.pendingOffset)restoreOffset(el.pendingOffset);
        el.pendingOffset=null;
        schedule();
      }
      const scale=el.clientWidth/base.width;
      const viewport=pg.getViewport({scale});
      const delta=viewport.height-el.offsetHeight;
      const before=el.offsetTop<container.scrollTop&&+el.dataset.n<current;
      const position=container.children[current-1]?.offsetTop;
      el.style.height=viewport.height+'px';
      if(before&&Math.abs(delta)>1)container.scrollTop+=container.children[current-1].offsetTop-position;
      const budget=copy?4500000:7000000;
      const dpr=Math.min(Math.max(devicePixelRatio,1.25),2.25,Math.sqrt(budget/(viewport.width*viewport.height)),11000/Math.max(viewport.width,viewport.height));
      canvas=document.createElement('canvas');
      canvas.width=Math.ceil(viewport.width*dpr);canvas.height=Math.ceil(viewport.height*dpr);
      const layer=document.createElement('div');layer.className='textLayer';
      layer.style.setProperty('--total-scale-factor',String(scale*pg.userUnit));
      const preview=el.querySelector('canvas.zoom-preview');
      if(!preview)el.replaceChildren(canvas,layer);
      render=pg.render({canvas,viewport,annotationMode:pdfjs.AnnotationMode.DISABLE,transform:[dpr,0,0,dpr,0,0]});
      await render.promise;
      if(!alive)return;
      if(preview){el.replaceChildren(canvas,layer);preview.width=preview.height=0;}
      canvas.dataset.rendered='true';
      if(+el.dataset.n===current)space.dispatchEvent(new Event('locationchange'));
      ink.paint(el);
      if(source?.proof&&source.digest===file.digest&&source.page===+el.dataset.n)Trace.paint(el,source.proof);
      // Text, links and geometry can wait during a fling. Never delay the next canvas.
      async function textLayer(){
      while(scrolling()&&performance.now()-lastMotion<95&&alive)
        await new Promise(done=>setTimeout(done,105));
      if(!alive)return;
      const runs=await pg.getTextContent();
      if(!alive)return;
      text=new pdfjs.TextLayer({textContentSource:runs,container:layer,viewport});
      await text.render();
      if(!alive)return;
      alignText(text.textDivs,runs.items,scale*pg.userUnit);
      utils.paintMatches(el);ink.linkFigures(el);
      }
      textLayer().catch(()=>{if(alive)layer.replaceChildren();});
    }catch(err){
      if(alive&&!text)el.textContent='本页无法显示，请使用“单独打开”。';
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
    clearTimeout(zoomTimer);container.classList.remove('wheel-zoom');
    const old=container.children[current-1];
    const preview=old?.querySelector('canvas[data-rendered],canvas.zoom-preview');
    if(preview){old.hold=preview;preview.classList.add('zoom-preview');delete preview.dataset.rendered;}
    wipe();
    const full=(container.clientWidth-24-(spread()-1)*12)/spread();
    const pageFit=Math.floor((container.clientHeight-24)*initial.width/initial.height);
    const w=fitPage()?Math.max(90,Math.floor(Math.min(full,pageFit))):fittedWidth(full,current);
    if(fitPage())zoom=w/full;
    container.style.setProperty('--leaf',w+'px');
    container.style.setProperty('--leaves',spread());
    container.dataset.flow=scrolling()?'scroll':'turn';
    const height=w*initial.height/initial.width, version=layout;
    const frag=document.createDocumentFragment(),paged=!scrolling();
    for(let i=1;i<=doc.numPages;i++){
      const el=document.createElement('div');el.className='sheet';el.dataset.n=i;
      if(paged)el.hidden=true;
      el.style.cssText='width:'+w+'px;height:'+height+'px';frag.append(el);
    }
    container.append(frag);displayRow(current);
    if(preview)container.children[current-1]?.append(preview);
    // Drop obsolete jobs on fast scrolling. Keep the current page ahead of prefetch.
    const pending=new Set(),retained=new Set();
    let running=0;
    const drain=()=>{
      if(version!==layout)return;
      while(running<2&&pending.size){
        let next;
        for(const el of pending)if(!next||Math.abs(+el.dataset.n-current)<Math.abs(+next.dataset.n-current))next=el;
        pending.delete(next);
        if(!next.hidden&&!next.stop){
          running++;draw(next,version).finally(()=>{running--;drain();});
        }
      }
    };
    vis=new IntersectionObserver(entries=>{
      if(version!==layout)return;
      for(const {isIntersecting,target} of entries){
        if(isIntersecting){retained.delete(target);if(!target.stop)pending.add(target);}
        else{pending.delete(target);if(target.stop)retained.add(target);}
      }
      const sel=window.getSelection();
      for(const el of retained){
        if(sel?.rangeCount&&!sel.isCollapsed&&sel.getRangeAt(0).intersectsNode(el))continue;
        el.stop?.();retained.delete(el);
      }
      drain();
    },{root:container,rootMargin:'720px 0px'});
    for(const el of container.children)vis.observe(el);
    jump(current,false,columns.side());showScale();
  }
  function zoomAt(next,x=container.clientWidth/2,y=container.clientHeight/2,live=false){
    if(!doc)return;
    const el=container.children[current-1];if(!el)return;
    const dx=(container.scrollLeft+x-el.offsetLeft)/el.offsetWidth;
    const dy=(container.scrollTop+y-el.offsetTop)/el.offsetHeight;
    if(next!==null){
      prefs.fitPage=false;
      zoom=Math.min(4,Math.max(.2,next||1));
      if(!copy)localStorage.setItem('pdfview.'+file.digest,JSON.stringify(prefs));
      if(!copy)localStorage.setItem('pdfzoom.'+file.digest,zoom);
    }
    const rel=current;
    if(live){
      const full=(container.clientWidth-24-12*(spread()-1))/spread();
      const w=fittedWidth(full,current);
      const ratio=w/el.offsetWidth;
      container.style.setProperty('--leaf',w+'px');container.classList.add('wheel-zoom');
      for(const node of container.children){
        node.style.height=parseFloat(node.style.height)*ratio+'px';
        node.style.width=w+'px';
      }
      parts.fit.textContent=Math.round(zoom*100)+'%';
      clearTimeout(zoomTimer);zoomTimer=setTimeout(()=>zoomAt(null),115);
    }else arrange();
    const after=container.children[rel-1];
    if(after){
      container.scrollLeft=after.offsetLeft+dx*after.offsetWidth-x;
      container.scrollTop=after.offsetTop+dy*after.offsetHeight-y;
      if(columns.active()&&!live)after.pendingOffset=pane.snapshot();
    }
  }
  for(const [k,d] of [['minus',-.15],['fit',0],['plus',.15]])parts[k].onclick=()=>{
    zoomAt(d?zoom+d:1);
    if(!d&&doc&&columns.active()){
      const el=container.children[current-1];
      columns.home(el);el.pendingOffset={dy:el.pendingOffset?.dy,dx:null};
      restoreOffset(el.pendingOffset);
    }
  };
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
    schedule();StudioTabs.persist();
  };
  container.addEventListener('wheel',e=>{
    if(!e.ctrlKey&&!e.metaKey)return;
    e.preventDefault();
    if(!doc||!e.deltaY)return;
    const rect=container.getBoundingClientRect(),el=e.target.closest('.sheet');
    if(el)remember(+el.dataset.n);
    zoomGoal=(zoomGoal||zoom)*Math.exp(Math.max(-.22,Math.min(.22,-.0017*e.deltaY)));
    cancelAnimationFrame(zoomFrame);
    zoomFrame=requestAnimationFrame(()=>{
      const goal=zoomGoal;zoomGoal=null;
      if(doc)zoomAt(goal,e.clientX-rect.left,e.clientY-rect.top,true);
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
    ink.reset();utils.reset();
    const turn=++session;
    wipe();releaseDocument();doc=initial=null;
    file=files[parts['edition'].value];
    zoom=Math.max(.2,Math.min(4,Number(localStorage.getItem('pdfzoom.'+file.digest))||1));
    const restore=position||(targetPage?null:Reading.anchor(file));
    if(restore?.zoom)zoom=restore.zoom;
    Object.assign(prefs,{columnMode:'normal',columnSide:0},Comfort.stored('pdfview.'+file.digest,Comfort.viewDefault),restore?.prefs||{});
    prefs.columns=prefs.columns===2?2:1;
    loadingLocation={digest:file.digest,page:Number(targetPage)||restore?.page||state.positions[file.digest]||1,zoom,prefs:{...prefs}};
    for(const key of ['dx','dy'])if(Number.isFinite(restore?.[key]))loadingLocation[key]=restore[key];
    columns.reset();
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
    window.removeEventListener('pagehide',checkpoint);space.removeEventListener('readerclose',end);
    loupe.close();utils.close();columns.close();ink.close();++session;resize.disconnect();clearTimeout(timer);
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
