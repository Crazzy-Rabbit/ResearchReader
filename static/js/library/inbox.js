'use strict';
const Inbox=(()=>{
  let data=[],finished=false,query='',chosen=0,seq=0,busy=false,epoch='';
  const pending=x=>x.pending.length>0;
  function update(result){
    if(result.epoch!==state.epoch)return;
    if(epoch!==state.epoch){epoch=state.epoch;finished=false;query='';chosen=0;}
    data=result.items;
    const b=$('[data-view=inbox]');
    if(b){
      let badge=$('.ib-badge',b);
      if(!badge){badge=document.createElement('small');badge.className='ib-badge';b.append(badge);}
      const n=data.filter(pending).length;
      badge.hidden=!n;badge.textContent=n||'';
    }
  }
  async function refresh(){
    const token=++seq;
    try{
      const result=await api('inbox');
      if(token===seq)update(result);
    }catch{if(view==='inbox')warn('未能读取收件箱，请刷新后重试。');}
  }
  const selected=x=>{const r=record(x.id);return {id:r.id,files:[r,...r.files].filter(f=>(finished?x.files:x.pending).includes(f.id)).map(f=>[f.id,f.digest])};};
  const matches=(r,q)=>!q||nameMatches(r,q)||[code(r.id),r.journal,r.category,r.project_names,r.origins,...r.files.map(f=>code(f.id))].join(' ').toLowerCase().includes(q);
  const leaf=f=>code(f.id)+' · '+(f.edition_name||f.source.split('\n')[0].split(/[\\/]/).pop()||f.pdf);
  const visible=()=>data.filter(x=>record(x.id)&&pending(x)!==finished&&matches(record(x.id),query.trim().toLowerCase()));
  async function submit(body,message,host){
    if(busy)return;
    busy=true;
    const scope=modal.open?modal:$('#ib-list');
    if(scope)scope.inert=true;
    try{
      if(!['done','reopen'].includes(body.op))await flushAll();
      const result=await api('inbox',{...body,epoch:state.epoch});
      seq++;update(result);
      if(scope)scope.inert=false;
      if(modal.open)modal.close();
      if(['done','reopen'].includes(body.op)){
        if(view==='inbox')draw();
      }else{
        await load();
        if(host&&record(host))manage(host);
      }
      toast(message);
    }catch(err){
      const text=modal.open&&$('#ib-alert',modal);
      if(text){text.textContent=err.message;text.hidden=false;text.scrollIntoView({block:'nearest'});}
      else toast(err.message);
    }finally{if(scope)scope.inert=false;busy=false;}
  }
  async function open(){
    heading('新文献','来自指定目录自动同步。确认整理后仍保留在全部文献中，不改变已读状态。',
      `<button id="ib-skim">${icon('read')}快速筛读</button><button class="plain" id="ib-sync">${icon('sync')}同步</button>`);
    page.innerHTML=`<section id="ib">
      <div class="ib-bar"><div class="ib-tabs"><button id="ib-arrivals">待整理</button><button id="ib-recent">已整理</button></div>
      <input type="search" aria-label="查找新文献" id="ib-filter" placeholder="标题、别名、分类或编号" value="${esc(query)}">
      <button class="plain" id="ib-all" hidden>全部确认</button></div>
      <p class="muted" id="ib-origin" hidden></p><div id="ib-list" class="panel" tabindex="0" aria-label="新文献列表，方向键切换，空格预览"></div></section>`;
    $('#ib-skim').onclick=()=>Skim.start(visible().map(x=>record(x.id)));
    $('#ib-sync').onclick=async e=>{
      const button=e.currentTarget;
      button.disabled=true;
      try{await syncLibrary(true);}catch(e){toast(e.message);}finally{button.disabled=false;}
    };
    $('#ib-arrivals').onclick=()=>{finished=false;chosen=0;draw();};
    $('#ib-recent').onclick=()=>{finished=true;chosen=0;draw();};
    $('#ib-filter').oninput=e=>{query=e.target.value;chosen=0;draw();};
    $('#ib-all').onclick=async()=>{
      const items=visible().map(selected);
      if(items.length&&await ask(`确认整理这 ${items.length} 篇文献？`,'只移至已整理。文献、附件、阅读状态与笔记均不变。','确认整理'))
        submit({op:'done',items},'可在「已整理」中移回');
    };
    const list=$('#ib-list');
    list.onclick=e=>{
      const card=e.target.closest('[data-ib-id]');if(!card)return;
      chosen=+card.dataset.ibId;highlight();
      const x=data.find(x=>x.id===chosen),r=record(chosen);
      const btn=e.target.closest('button');
      if(!btn)return list.focus({preventScroll:true});
      const action=btn.dataset.ib;
      if(action==='info')detail(r.id);
      if(action==='files'||action==='extra')manage(r.id);
      if(action==='edit')edit(x,r);
      if(action==='quick')quick();
      if(action==='done')submit({op:finished?'reopen':'done',items:[selected(x)]},finished?'已移回待整理':'已整理，文献仍在总表中');
    };
    await refresh();
    if(list.isConnected)draw();
  }
  function quick(){
    const r=record(chosen);
    if(r)Browse.quick(r,visible().map(x=>record(x.id)));
  }
  function highlight(){
    for(const card of $$('[data-ib-id]'))card.classList.toggle('ib-current',+card.dataset.ibId===chosen);
  }
  function draw(){
    const items=visible(),n=data.filter(pending).length;
    $('#ib-arrivals').textContent='待整理 · '+n;
    $('#ib-arrivals').setAttribute('aria-pressed',!finished);
    $('#ib-recent').setAttribute('aria-pressed',finished);
    $('#ib-skim').disabled=items.length===0;
    $('#ib-all').hidden=finished||items.length<2;
    $('#ib-all').textContent=query?'确认筛选结果':'全部确认';
    $('#ib-origin').hidden=!items.some(x=>x.initial);
    $('#ib-origin').textContent='“首次整理”来自升级前最近添加的未读文献，最多 8 篇。';
    if(!items.some(x=>x.id===chosen))chosen=items[0]?.id||0;
    const list=$('#ib-list');
    list.innerHTML=items.map(x=>{
      const r=record(x.id),onlyExtra=x.pending.length&&!x.pending.includes(r.id);
      const added=r.files.filter(f=>x.pending.includes(f.id));
      const origin=x.initial?'首次整理':onlyExtra?'新增附件':'自动同步';
      const meta=[code(r.id),r.journal,r.category||'未分类',r.files.length?r.files.length+' 份附件':''].filter(Boolean);
      return `<article data-ib-id="${r.id}">
        <button class="ib-thumb plain" data-ib="quick" title="快速预览 · 空格" aria-label="快速预览 ${code(r.id)}">
          ${r.pdf?`<img loading="lazy" decoding="async" data-browse-cover="/api/shelves/${r.id}/cover" alt="">`:icon('doc')}</button>
        <div class="ib-info">
          <div><small>${origin} · ${esc((x.stamp||'').slice(0,10))}</small>${Reading.queueButton(r)}</div>
          <button class="plain ib-name" data-ib="info">${esc(r.alias||r.title)}</button>
          ${r.alias&&r.alias!==r.title?`<p>${esc(r.title)}</p>`:''}
          <small>${meta.map(esc).join(' · ')}</small>
          ${added.length?`<button class="plain ib-extra" data-ib="extra">附件 · ${esc(added.map(leaf).join('、'))}</button>`:''}
        </div>
        <div class="ib-actions">
          <button class="plain" data-ib="quick">预览</button>
          <button class="plain" data-ib="files">附件归属</button>
          <button data-ib="edit">整理</button>
          <button class="ib-done" data-ib="done">${finished?'移回待整理':'确认'}</button>
        </div></article>`;
    }).join('')||`<div class="empty">${query?'没有匹配的文献':finished?'尚无已整理的文献':'没有待整理的文献。下次同步的新 PDF 会出现在这里。'}</div>`;
    Browse.covers(list);
    highlight();
  }
  function edit(x,r){
    if(hasDraft(r.id))return toast('此文献有阅读草稿，请先在阅读记录中保存；也可直接确认移出收件箱。');
    dialog('整理文献',`<form id="ib-edit">
      <div class="ib-form-name">${code(r.id)} · ${esc(r.title)}</div>
      <label>显示别名<input name="nickname" maxlength="300" placeholder="${esc(r.original_names||'默认显示标题')}" value="${esc(r.nickname)}"></label>
      <label>分类<input name="category" maxlength="350" list="ib-categories" value="${esc(r.category)}" placeholder="选择或输入分类"></label>
      <datalist id="ib-categories">${categories().map(t=>`<option value="${esc(t)}"></option>`).join('')}</datalist>
      <fieldset><legend>科研项目</legend><div class="ib-projects">${projectChecks(r)}</div></fieldset>
      <p id="ib-alert" class="error" hidden></p>
      <div class="actions"><button type="submit" value="save">仅保存</button>
      ${finished?'':'<button type="submit" value="finish" class="primary">保存并确认</button>'}</div></form>`);
    const form=$('#ib-edit');
    form.onsubmit=e=>{
      e.preventDefault();
      const finish=e.submitter?.value==='finish';
      submit({op:'edit',id:r.id,version:r.version,nickname:form.elements.nickname.value.trim(),
        category:form.elements.category.value.trim(),projects:$$('[data-check]:checked',form).map(i=>+i.value),
        finish,items:[selected(x)]},finish?'已保存并移入已整理':'已保存文献分类及别名');
    };
  }
  const caption=r=>code(r.id)+' · '+(r.alias||r.title);
  function manage(id){
    const r=record(+id);
    if(!r)return toast('文献已变动，请刷新。');
    dialog('调整附件归属',`<div id="ib-manage"><div class="ib-form-name">${esc(caption(r))}</div>
      ${r.files.length?`<h3>现有附件</h3>${r.files.map(f=>`<div class="ib-file"><span>${esc(leaf(f))}</span>
        <button class="plain" data-ib-split="${f.id}">拆为独立文献</button></div>`).join('')}`:''}
      <select aria-label="选择合并方向" id="ib-direction">
      ${!r.files.length&&r.pdf?'<option value="child">将本篇作为其他文献的附件</option>':''}
      <option value="host">将其他文献作为本篇附件</option></select>
      <input type="search" id="ib-lookup" placeholder="查找标题、别名或编号" aria-label="查找要调整归属的文献">
      <div id="ib-pick"></div>
      <p id="ib-alert" hidden class="error"></p>
      <p class="muted">仅调整本地归属，保留原编号和 PDF。已有关联笔记、批注或草稿的文件会受到保护。</p></div>`);
    const box=$('#ib-manage'),field=$('#ib-lookup'),direction=$('#ib-direction'),pick=$('#ib-pick');
    const host=()=>direction.value==='host';
    function choices(){
      const q=field.value.trim().toLowerCase();
      pick.innerHTML=state.records.filter(t=>t.id!==r.id&&t.pdf&&(!host()||!t.files.length)&&matches(t,q)).slice(0,25)
        .map(t=>`<button class="plain" data-ib-join="${t.id}"><span>${esc(caption(t))}</span><small>${host()?'作为附件':'作为正文'}</small></button>`).join('')||'<div class="empty">没有匹配的 PDF</div>';
    }
    field.oninput=direction.onchange=choices;choices();
    box.onclick=async e=>{
      const btn=e.target.closest('[data-ib-split],[data-ib-join]');if(!btn)return;
      const joining=!!btn.dataset.ibJoin,t=record(+btn.dataset.ibJoin);
      const parent=joining&&!host()?t:r,child=joining?(host()?t:r):r.files.find(f=>f.id===+btn.dataset.ibSplit);
      const hint=joining?`附件　${caption(child)}\n正文　${caption(parent)}\n\n附件原有别名、项目和收藏随独立记录保留，拆分后重新显示。`:`${leaf(child)}\n\n将在全部文献中单独显示，原 PDF 不变。`;
      const stop=message=>{const p=$('#ib-alert',box);p.textContent=message;p.hidden=false;p.scrollIntoView({block:'nearest'});};
      if((joining&&hasDraft(child.id))||hasDraft(parent.id))return stop('请先保存该文献的阅读草稿。');
      if(StudioTabs.layout().tabs.some(tab=>
        (joining&&[tab.id,tab.other].includes(child.id))||tab.sources?.some(s=>s?.digest===child.digest)
        ||tab.figure?.digest===child.digest))return stop('此 PDF 位于阅读标签页中，请先关闭该标签页再操作。');
      if(!await ask(joining?'确认合并为附件？':'确认拆分为独立文献？',hint,joining?'确认合并':'确认拆分'))return;
      await submit({op:joining?'join':'split',parent:parent.id,child:child.id,version:parent.version,
        childVersion:child.version,digest:child.digest,confirm:true},joining?'已合并，可在此处拆分':'已拆分为独立文献',parent.id);
    };
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-ib-manage]');if(b)manage(b.dataset.ibManage);
  });
  document.addEventListener('keydown',e=>{
    if(view!=='inbox'||!$('#ib-list')||$('dialog[open]')||e.defaultPrevented||e.isComposing||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||
       e.target.closest('input,textarea,select,[contenteditable=true]'))return;
    if(e.key===' '&&chosen&&!e.target.closest('button')){e.preventDefault();quick();}
    if(!['ArrowUp','ArrowDown'].includes(e.key))return;
    const rows=visible();if(!rows.length)return;
    e.preventDefault();
    const n=rows.findIndex(x=>x.id===chosen);
    chosen=rows[Math.min(rows.length-1,Math.max(0,n+(e.key==='ArrowDown'?1:-1)))].id;
    highlight();$('#ib-list').focus({preventScroll:true});$('[data-ib-id="'+chosen+'"]').scrollIntoView({block:'nearest'});
  });
  return {open,refresh,manage};
})();
