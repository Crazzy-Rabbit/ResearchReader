'use strict';
const Shelves=(()=>{
  const layouts={list:'列表',cards:'封面',preview:'预览'};
  const sorts={added:'最近添加',visited:'最近阅读',year:'发表年份',title:'标题 A–Z'};
  const paths={
    list:'M8 6h12M8 12h12M8 18h12M4 6h.2M4 12h.2M4 18h.2',preview:'M4 4h16v16H4zM12 4v16M7 8h2M7 12h2M7 16h2',cards:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    dense:'M4 5h16M4 10h16M4 15h16M4 20h16',batch:'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1M8 12l3 3 5-6',
    mark:'M4 5h16v12h-9l-5 4v-4H4zM8 9h8M8 13h5'};
  const glyph=k=>`<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.65" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
  let mode=localStorage.getItem('shelf.view'),sort=localStorage.getItem('shelf.sort');
  if(mode==='dense'){mode='list';localStorage.setItem('shelf.view',mode);localStorage.setItem('org.spacing','0');}
  if(!Object.hasOwn(layouts,mode))mode='list';
  if(!Object.hasOwn(sorts,sort))sort='added';
  let selected=new Set(),batch=false,counts={},activeHost,preview,openTimer,closeTimer,drag,over;
  const rowsNow=()=>shown.slice(listPage*pageSize(),(listPage+1)*pageSize());
  const compact=()=>mode==='list'&&localStorage.getItem('org.spacing')==='0';
  const pageSize=()=>mode==='cards'?24:compact()?50:25;
  const full=()=>mode==='list'&&tableMode==='full';
  const progress=r=>typeof Reading==='undefined'?{}:Reading.progress(r)||{};
  const markCount=r=>[r,...r.files].reduce((n,f)=>n+(counts.marks?.[f.digest]||0),0);
  function lastSeen(r){
    const seen=Math.max(0,...[r,...r.files].map(f=>Math.max(+progress(f).tick||0,counts.positions?.[f.digest]||0)));
    return seen||Date.parse(r.read_date)*1000||0;
  }
  function sortRows(){
    const cmp=(a,b)=>b.added_at.localeCompare(a.added_at)||b.id-a.id;
    const year=r=>Number(yearsOf(r)[0]||0);
    if(sort==='visited'){
      const seen=new Map(shown.map(r=>[r.id,lastSeen(r)]));
      shown.sort((a,b)=>seen.get(b.id)-seen.get(a.id)||cmp(a,b));
    }else if(sort==='year')shown.sort((a,b)=>year(b)-year(a)||cmp(a,b));
    else if(sort==='title')shown.sort((a,b)=>(a.alias||a.title).localeCompare(b.alias||b.title,'zh-Hans-CN',{numeric:true})||cmp(a,b));
    else shown.sort(cmp);
  }
  function title(r){
    const alias=aliasLabel(r);
    return `<button class="sh-title title-link" data-peek="${r.id}" title="单击选择 · 空格预览 · 双击阅读">${alias}<span>${esc(r.title)}</span></button>`;
  }
  function actions(r){
    return `<div class="sh-act">${starButton(r)}${typeof Reading!=='undefined'?Reading.queueButton(r):''}</div>`;
  }
  function badges(r){
    const count=r.files.length+(counts.extras?.[r.id]||0);
    return `<span class="sh-counts" data-sh-count="${r.id}">${r.files.length&&r.pdf&&!batch?`<button class="plain study-pair" data-study-supp="${r.id}" title="左侧正文，右侧附件">${icon('pair')}正文与附件 <small>${r.files.length}</small></button>`:`<span title="附件与其他版本">${icon('clip')}${count}</span>`}<span title="PDF 批注">${glyph('mark')}${markCount(r)}</span></span>`;
  }
  function metadata(r){
    return [r.category,...alsoPub(r),...tagsOf(r).filter(t=>!pubName(t)&&!state.topics.includes(t)&&t!=='学位论文'),hasDraft(r.id)?'有草稿':''].filter(Boolean).map(esc).join(' · ');
  }
  function status(r){
    const p=progress(r),percent=+p.percent||0;
    const started=+p.page>0&&+p.total>0;
    return `<span class="sh-state">${esc(Reading.phase(r))}</span>${started?`<span class="sh-pct" title="正文第 ${+p.page} / ${+p.total} 页">${Math.round(percent)}%</span>`:''}`;
  }
  function check(r){
    return batch?`<input type="checkbox" data-shelf-select="${r.id}" aria-label="选择 ${code(r.id)}" ${selected.has(r.id)?'checked':''}>`:'';
  }
  function marker(r){
    return `data-shelf-row="${r.id}" draggable="true" class="sh-row${selected.has(r.id)?' is-picked':''}"`;
  }
  function renderTable(rows){
    const dense=compact();
    const expanded=full();
    const recent=sort==='visited';
    return `<div class="table-wrap"><table class="sh-table${expanded?' full':''}${dense?' sh-dense':''}"><thead>
      <tr><th>编号</th><th ${['added','visited'].includes(sort)?'aria-sort="descending"':''}>${recent?'最近阅读':'添加时间'}${['added','visited'].includes(sort)?' ↓':''}</th>
      <th>PDF 别名与文章标题</th><th>期刊 · 年份${sort==='year'?' ↓':''}</th><th>阅读状态</th>
      ${expanded?notes.map(k=>`<th>${fields[k]}</th>`).join(''):''}${dense?'':'<th>组会</th>'}</tr></thead>
      <tbody>${rows.map(r=>{
        const ts=lastSeen(r),dt=recent?(ts?new Date(ts/1000).toLocaleString('sv-SE'):''):r.added_at;
        const dtDay=recent&&r.read_date&&!progress(r).tick&&!counts.positions?.[r.digest]&&!r.files.some(f=>counts.positions?.[f.digest])?r.read_date:dt;
        return `<tr ${marker(r)}><td><div class="sh-num">${check(r)}${batch?`<span class="num">${code(r.id)}</span>`:Browse.rowHTML(r,code(r.id))}</div>${!batch?actions(r):''}</td>
          <td title="${esc(dtDay.slice(0,19))}">${esc(dtDay.slice(0,10))||'—'}${dense?'':`<small>${esc(dtDay.slice(11,16))}</small>`}</td>
          <td>${title(r)}<div class="sh-bottom">${batch?'':Browse.quickButton(r)}${deskButton(r,true)}${badges(r)}${dense?'':`<span class="sh-tags">${metadata(r)}</span>`}</div></td>
          <td>${esc(printJournal(r))||'—'}</td><td class="read-day">${status(r)}${!dense&&r.read_date?`<small>${esc(r.read_date)}</small>`:''}</td>
          ${expanded?notes.map(k=>`<td class="note-cell">${Writing.read(r[k],r.rich_notes?.[k])||'—'}${gallery(r.images,k)}</td>`).join(''):''}
          ${dense?'':`<td>${esc(r.meeting)}</td>`}</tr>`;
      }).join('')}</tbody></table></div>`;
  }
  function renderCards(rows){
    return `<div class="sh-cards">${rows.map(r=>`<article ${marker(r)}>
        <div class="sh-cover"><span>${icon('doc')}${r.pdf?'PDF':'书目'}</span>
          ${r.pdf?`<img alt="${code(r.id)} 首页" draggable="false" loading="lazy" decoding="async" data-browse-cover="/api/shelves/${r.id}/cover" class="sh-loading">`:''}
        </div>
        <div class="sh-card-body"><div class="sh-card-top"><div class="sh-num">${check(r)}${batch?`<span class="num">${code(r.id)}</span>`:Browse.rowHTML(r,code(r.id))}</div>${status(r)}${batch?'':actions(r)}</div>
          ${title(r)}<span class="sh-journal">${esc(printJournal(r))||'期刊未录入'}</span>
          <div class="sh-bottom">${batch?'':Browse.quickButton(r)}${deskButton(r,true)}${badges(r)}</div>
        </div>
      </article>`).join('')}</div>`;
  }
  function hidePreview(){
    clearTimeout(openTimer);clearTimeout(closeTimer);
    preview?.remove();preview=null;
  }
  function deferClose(){
    clearTimeout(openTimer);clearTimeout(closeTimer);
    closeTimer=setTimeout(hidePreview,180);
  }
  function peek(node){
    if(batch||drag||modal.open||!node.isConnected)return;
    hidePreview();
    const r=record(node.dataset.peek);
    if(!r)return;
    const summary=bookInfo(r).abstract;
    if(!summary&&!r.pdf)return;
    const box=document.createElement('div');
    box.id='shelf-preview';box.role='tooltip';preview=box;
    box.innerHTML=`<div><b>${code(r.id)}</b><span>${esc(printJournal(r))}</span></div><h3>${esc(r.title)}</h3><small></small><p></p>`;
    box.onmouseenter=()=>clearTimeout(closeTimer);box.onmouseleave=deferClose;
    const show=(label,txt)=>{
      if(box!==preview||!node.isConnected||modal.open)return;
      $('small',box).textContent=label;$('p',box).textContent=txt;
      document.body.append(box);
      const rect=node.getBoundingClientRect();
      box.style.left=Math.max(10,Math.min(rect.left,innerWidth-box.offsetWidth-14))+'px';
      const top=rect.top>innerHeight-rect.bottom?rect.top-box.offsetHeight-6:rect.bottom+6;
      box.style.top=Math.max(8,Math.min(top,innerHeight-box.offsetHeight-10))+'px';
    };
    if(summary)show('摘要',summary);
    else api('shelves/'+r.id+'/abstract').then(p=>show(p.label,p.text||'暂未提取到摘要，请打开原文查看。')).catch(()=>{});
  }
  function bindPreviews(host){
    for(const btn of $$('[data-peek]',host)){
      btn.onmouseenter=()=>{hidePreview();openTimer=setTimeout(()=>peek(btn),850);};
      btn.onmouseleave=deferClose;btn.onfocus=()=>{if(btn.matches(':focus-visible'))peek(btn);};
      btn.onblur=deferClose;
    }
    for(const img of $$('.sh-cover img',host)){
      img.onload=()=>img.classList.remove('sh-loading');
      img.onerror=()=>img.remove();
      if(img.complete&&img.naturalWidth)img.onload();
    }
    $('.table-wrap',host)?.addEventListener('scroll',hidePreview,{passive:true});
  }
  function leave(){batch=false;selected.clear();}
  function reset(){
    hidePreview();leave();drag=null;highlight(null);
  }
  function selectUI(){
    const count=selected.size;
    $('#shelf-batch').textContent=batch?'完成':'批量整理';
    $('#shelf-batch').setAttribute('aria-pressed',String(batch));
    $('#shelf-selection').hidden=!batch;
    $('#leaf-skim').hidden=batch;$('#leaf-skim').disabled=!shown.length;
    if(!batch)return;
    $('#shelf-selected').textContent='已选 '+count+' 篇';
    $('#shelf-triage').disabled=!shown.length;
    $('#shelf-triage').title=count?'逐篇整理已选文献':'逐篇整理当前筛选结果';
    $('#shelf-all').checked=count>0&&count===shown.length;
    $('#shelf-all').indeterminate=count>0&&count<shown.length;
    for(const b of $$('[data-shelf-op]'))b.disabled=!count;
    for(const i of $$('input[data-shelf-select]')){
      i.checked=selected.has(+i.dataset.shelfSelect);
      i.closest('[data-shelf-row]').classList.toggle('is-picked',i.checked);
    }
  }
  function install(host){
    reset();activeHost=host;
    const controls=$('#result-count').closest('.section');
    controls.classList.add('sh-controls');
    $('#toggle').insertAdjacentHTML('beforebegin',`<button id="shelf-batch" class="plain">批量整理</button>`);
    controls.insertAdjacentHTML('beforeend',`<select aria-label="文献排序" id="shelf-sort">${Object.entries(sorts).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
      <div class="sh-switch" role="group" aria-label="浏览方式">${Object.entries(layouts).map(([k,v])=>`<button title="${v}视图" aria-label="${v}视图" data-shelf-mode="${k}">${glyph(k)}<span>${v}</span></button>`).join('')}</div>`);
    controls.insertAdjacentHTML('afterend',`<div id="shelf-selection" hidden>
      <label><input type="checkbox" id="shelf-all">全部匹配</label><span id="shelf-selected"></span>
      <button id="shelf-triage">快速整理</button>
      <button data-shelf-op="group">加入专题</button><button id="shelf-chapters" data-shelf-op="chapters">按章节阅读</button>
      <button id="shelf-project" data-shelf-op="project">加入项目</button><button id="shelf-category" data-shelf-op="category">主分类</button><button data-shelf-op="hierarchy">我的分类</button>
      <button id="shelf-tag-add" data-shelf-op="tag-add">添加标签</button><button data-shelf-op="tag-remove">移除标签</button>
      <button id="shelf-status" data-shelf-op="status">阅读状态</button><button id="org-rename" data-shelf-op="alias">修改别名</button></div>`);
    $('#shelf-sort').value=sort;
    $('#shelf-sort').onchange=e=>{sort=e.target.value;localStorage.setItem('shelf.sort',sort);listPage=0;results();};
    for(const b of $$('[data-shelf-mode]',controls))b.onclick=()=>{
      mode=b.dataset.shelfMode;localStorage.setItem('shelf.view',mode);
      listPage=Math.floor(Math.max(0,shown.findIndex(r=>r.id===Browse.current()))/pageSize());results();
    };
    $('#shelf-all').onchange=e=>{selected=new Set(e.target.checked?shown.map(r=>r.id):[]);selectUI();};
    $('#shelf-batch').onclick=()=>{batch=!batch;selected.clear();results();};
    $('#shelf-triage').onclick=()=>Triage.open(shown.filter(r=>!selected.size||selected.has(r.id)),!!selected.size);
    for(const b of $$('[data-shelf-op]',controls.nextElementSibling))b.onclick=()=>change(b.dataset.shelfOp,[...selected]);
    host.onclick=e=>{
      if(!batch||e.target.closest('.br-inspector'))return Browse.select(e);
      const tr=e.target.closest('[data-shelf-row]');if(!tr)return;
      e.stopPropagation();
      const id=+tr.dataset.shelfRow;selected.has(id)?selected.delete(id):selected.add(id);selectUI();
    };
    host.ondragstart=e=>{
      const node=e.target.closest('[data-shelf-row]');
      if(!node||e.target.closest('input,textarea,a'))return;
      hidePreview();
      const id=+node.dataset.shelfRow;
      drag=selected.has(id)?[...selected]:[id];
      e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-reader-record',String(id));
      document.body.classList.add('shelf-dragging');
    };
    Organizer.install(controls);
    refreshCounts(host);
  }
  async function refreshCounts(host,closed=false){
    try{
      const current=await api('shelves');
      if(!host.isConnected||current.epoch!==state.epoch)return;
      counts=current;Browse.refresh(counts.extras||{});
      for(const target of $$('[data-sh-count]',host)){
        const r=record(target.dataset.shCount);
        if(r)target.outerHTML=badges(r);
      }
      if(closed||sort==='visited')results();
    }catch{}
  }
  function draw(){
    const host=$('#rows');if(!host)return;
    const offset=$('.table-wrap',host)?.scrollTop||0;
    if(host!==activeHost){counts={};install(host);}
    hidePreview();
    Organizer.apply(host);
    sortRows();
    if(batch)selected=new Set(shown.filter(r=>selected.has(r.id)).map(r=>r.id));
    const n=pageSize(),last=Math.max(0,Math.ceil(shown.length/n)-1);
    listPage=Math.min(listPage,last);
    for(const b of $$('[data-shelf-mode]'))b.setAttribute('aria-pressed',String(b.dataset.shelfMode===mode));
    $('#result-count').textContent='共 '+shown.length+' 篇';
    $('#result-count').title='单击选择，按空格快速预览，↑ ↓ 切换，双击阅读。导出包含全部匹配结果。';
    $('#toggle').hidden=mode!=='list';
    $('#toggle').textContent=full()?'收起笔记':'展开笔记';
    const rows=rowsNow();
    host.innerHTML=rows.length?(mode==='cards'?renderCards(rows):mode==='preview'?Browse.split(rows,marker,check,status):renderTable(rows)):'<p class="empty">没有符合条件的文献</p>';
    host.classList.toggle('sh-selecting',batch);selectUI();bindPreviews(host);
    Browse.mount({host,rows,size:n,batch,actions,extras:counts.extras||{},hide:hidePreview});
    if(host.dataset.offset===mode+':'+listPage+':'+JSON.stringify(filters)+':'+sort&&$('.table-wrap',host))$('.table-wrap',host).scrollTop=offset;
    host.dataset.offset=mode+':'+listPage+':'+JSON.stringify(filters)+':'+sort;
    $('#pages').innerHTML=last?`<button ${listPage?'':'disabled'} id="prev">上一页</button>${listPage+1} / ${last+1}<button ${listPage<last?'':'disabled'} id="next">下一页</button>`:'';
    if(!batch&&rows.length)$('#pages').insertAdjacentHTML('afterbegin','<small class="br-hint">↑ ↓ 切换　空格预览　双击阅读</small>');
    if(last){
      const step=d=>{listPage+=d;results();$('#result-count').scrollIntoView({block:'start'});};
      $('#prev').onclick=()=>step(-1);$('#next').onclick=()=>step(1);
    }
  }
  async function change(op,ids,drop){
    if(op==='hierarchy')return Hierarchy.assign(ids);
    if(op==='group')return Folio.groups(shown.filter(r=>selected.has(r.id)));
    if(op==='chapters')return ChapterTour.start(shown.filter(r=>selected.has(r.id)).map(r=>r.id));
    const rows=ids.map(record);
    if(rows.some(r=>!r))return toast('请刷新文献库后重试。');
    if(op==='alias')return Organizer.aliases(rows);
    const draft=rows.find(r=>hasDraft(r.id)||dirty.has(String(r.id)));
    if(draft)return toast(code(draft.id)+' 有草稿，请先保存或取消勾选。');
    const items=rows.map(r=>({id:r.id,version:r.version})),epoch=state.epoch;
    const names={project:'加入科研项目',category:'修改文献分类','tag-add':'添加标签','tag-remove':'移除标签',status:'修改阅读状态'};
    const label=names[op],count=rows.length;
    async function apply(value){
      const clearDates=op==='status'&&readStates.slice(0,2).includes(value)&&rows.some(r=>r.read_date);
      if(clearDates&&!await ask('同时清除阅读日期？','改为「'+value+'」会清除其中 '+rows.filter(r=>r.read_date).length+' 篇的阅读日期，并影响统计。笔记和批注会保留。','确认修改',true))return;
      const affected=op==='category'?rows.filter(r=>r.section==='学位论文'&&value!=='学位论文').length:0;
      if(affected&&!await ask('变更学位论文分类？',affected+' 篇将离开学位论文分类，原有「学位论文」标签将一并移除。','确认修改'))return;
      const result=await api('shelves/batch',{op,value,items,epoch,clearDates});
      if(state.epoch!==epoch)return;
      const updates=new Map(result.records.map(r=>[r.id,r]));
      state.records=state.records.map(r=>updates.get(r.id)||r);
      if(modal.open&&$('#shelf-form'))modal.close();
      leave();
      if(['search','library'].includes(view))library();
      folders();draftNav();
      toast(result.changed?'已更新 '+result.changed+' 篇文献':'这些文献已符合条件');
    }
    if(drop){
      if(op==='category'&&!await ask('将 '+count+' 篇文献归入「'+drop+'」？','原有主分类会调整，笔记、附件及项目归属不变。','确认分类'))return;
      await apply(drop);return;
    }
    const projects=state.projects.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
    const available=op==='category'?unique([...state.sections,...categories()]):unique((op==='tag-add'?state.records:rows).flatMap(tagsOf));
    const field=op==='project'||op==='status'?`<select name="value" required><option value="">请选择</option>${op==='project'?projects:options(readStates)}</select>`:
        `<input name="value" list="sh-options" maxlength="500" placeholder="${op==='category'?'选择已有分类或输入新分类':'多个标签以逗号分隔'}" required>
        <datalist id="sh-options">${options(available)}</datalist>`;
    dialog(label,`<form id="shelf-form"><small>已选 ${count} 篇　·　${esc(rows.slice(0,5).map(r=>code(r.id)).join('、'))}${count>5?' …':''}</small>
      <label class="field">${label}${field}</label>
      <p class="muted">${op==='category'?'会调整主分类，原项目归属和 pub 来源保留。':op==='status'?'标为已读时保留已有阅读日期，缺少时记录为今天。':'原有笔记与阅读日期不会更改。'}</p>
      <div class="error" hidden></div><div class="actions"><button type="submit" class="primary">应用到 ${count} 篇</button></div></form>`);
    const form=$('#shelf-form'),error=$('.error',form);
    form.onsubmit=async e=>{
      e.preventDefault();if(form.inert)return;
      form.inert=true;error.hidden=true;
      try{await apply(form.elements.value.value.trim());}
      catch(err){error.textContent=err.message;error.hidden=false;}
      finally{form.inert=false;}
    };
  }
  const target=e=>e.target.closest('#project-list [data-scope],#folders [data-folder-key],#theses');
  function highlight(el){
    if(over!==el){over?.classList.remove('sh-dropping');over=el;over?.classList.add('sh-dropping');}
  }
  function stopDrag(){highlight(null);drag=null;document.body.classList.remove('shelf-dragging');}
  document.addEventListener('dragover',e=>{
    if(!drag)return;
    const pane=e.target.closest('.rail-scroll'),b=target(e);
    if(pane){
      const rect=pane.getBoundingClientRect();
      if(e.clientY<rect.top+38)pane.scrollTop-=25;
      else if(e.clientY>rect.bottom-38)pane.scrollTop+=25;
    }
    highlight(b);
    if(b){e.preventDefault();e.dataTransfer.dropEffect='copy';}
  });
  document.addEventListener('dragend',stopDrag);
  document.addEventListener('drop',e=>{
    if(!drag)return;
    const ids=drag,b=target(e);stopDrag();
    if(!b)return;
    e.preventDefault();
    if(Hierarchy.custom(b.dataset.folderKey||''))return Hierarchy.drop(b.dataset.folderKey,ids);
    const pid=b.dataset.scope?.slice(8);
    change(pid?'project':'category',ids,pid||b.dataset.folderKey);
  });
  document.addEventListener('click',hidePreview,true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape')hidePreview();});
  document.addEventListener('close',e=>{
    if(e.target.id==='modal'&&activeHost?.isConnected)refreshCounts(activeHost,true);
  },true);
  window.addEventListener('scroll',hidePreview,{passive:true});
  return {draw};
})();
