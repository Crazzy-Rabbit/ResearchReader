'use strict';
const ReportStudio=(()=>{
  function popup(name,html){
    const root=document.createElement('dialog');
    root.className='rp-window '+name;
    root.innerHTML=html;
    document.body.append(root);
    root.onclose=()=>root.remove();
    root.showModal();
    return root;
  }
  const slideFromImage=(r,v)=>({title:v.title||fields[v.field]||v.kind||'图表',body:v.note||'',paper:r.id,
    sha:v.sha,digest:v.digest||'',page:v.page||0,label:v.label||''});

  async function choose(insert){
    const items=await api('figures');
    const pool=state.records;
    const count=pool.filter(r=>['推荐','备选'].includes(r.meeting)).length;
    let selected;
    const box=popup('rp-choose',`<header><h2>从文献添加</h2><button class="plain" aria-label="关闭">${icon('close')}</button></header>
      <div class="rp-grid"><div class="rp-aside">
        <div class="rp-search"><select aria-label="文献范围" id="rp-scope">
        <option value="candidates">组会候选（${count}）</option><option value="all" ${count?'':'selected'}>所有文献</option>
        ${state.projects.map(v=>`<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select>
        <input id="rp-find" type="search" placeholder="编号、标题或别名"></div>
        <div class="rp-list"></div></div><section id="rp-material"></section></div>
      <footer><small>添加已保存的笔记和截图副本，每项单独成页。</small>
        <button id="rp-insert" class="primary" disabled>加入提纲</button></footer>`);
    const q=s=>$(s,box),pane=q('#rp-material'),list=q('.rp-list');
    let choices=[];
    q('header button').onclick=()=>box.close();
    function optionsFor(r){
      choices=[];
      q('#rp-insert').disabled=!r;
      if(!r){pane.innerHTML='<p class="empty">没有匹配的文献</p>';return;}
      const row=(title,body='',enabled=true)=>{
        const index=choices.push({paper:r.id,title,body})-1;
        return `<label class="rp-field"><input type="checkbox" data-rp-field="${index}" ${enabled?'checked':''}>
          <span><b>${esc(title)}</b>${body?`<small>${esc(body)}</small>`:''}</span></label>`;
      };
      const aliases={question:'背景与科学问题',methods:'数据与研究方法',findings:'核心发现',insight:'研究启发与评价'};
      const entries=notes.filter(k=>r[k]?.trim()).map(k=>row(aliases[k],r[k]));
      const template=paperVariants[r.template?.kind];
      for(const [k,v] of Object.entries(r.template?.fields||{})){
        if(v?.trim())entries.push(row(template?.keys[k]||k,v,false));
      }
      const refs=new Set();
      const images=[...items.filter(v=>v.paper===r.id),...r.images].map(v=>{
        const id=[v.sha,v.digest,v.page].join(':');
        if(refs.has(id))return '';
        refs.add(id);
        const index=choices.push(slideFromImage(r,v))-1;
        return `<label><img loading="lazy" src="/api/images/${esc(v.sha)}" alt="${esc(choices[index].title)}">
          <span><input type="checkbox" data-rp-image="${index}">${esc(choices[index].title)}${v.page?' · p. '+Number(v.page):''}</span></label>`;
      }).join('');
      const intro=row('文献概览',[r.title,r.journal].filter(Boolean).join('\n'),!entries.length);
      pane.innerHTML=`<small>${code(r.id)} · ${esc(r.meeting)}${hasDraft(r.id)?' · 本次不含未提交的草稿':''}</small>
        <h3>${esc(r.title)}</h3>${intro}${entries.join('')}
        ${images?`<h4>图表收藏与笔记截图</h4><div class="rp-images">${images}</div>`:''}
        ${row('讨论问题','',false)}`;
      function update(){
        const n=$$('input:checked',pane).length;
        q('#rp-insert').textContent=`加入提纲（${n}）`;
        q('#rp-insert').disabled=!n;
      }
      pane.onchange=update;
      update();pane.scrollTop=0;
    }
    function draw(){
      const k=q('#rp-scope').value,text=q('#rp-find').value.trim().toLowerCase();
      const rows=pool.filter(r=>(k==='all'||(k==='candidates'?['推荐','备选'].includes(r.meeting):r.projects.includes(+k)))&&
        (!text||nameMatches(r,text)||code(r.id).toLowerCase().includes(text)));
      if(!rows.includes(selected))selected=rows[0];
      list.innerHTML=rows.map(r=>`<button class="plain" aria-pressed="${r===selected}" data-rp-paper="${r.id}">
       <small>${code(r.id)} · ${esc(r.meeting)}</small><span>${esc(r.alias||r.title)}</span></button>`).join('');
      optionsFor(selected);
    }
    list.onclick=e=>{
      const b=e.target.closest('[data-rp-paper]');if(!b)return;
      selected=record(+b.dataset.rpPaper);
      for(const el of $$('button',list))el.setAttribute('aria-pressed',el===b);
      optionsFor(selected);
    };
    q('#rp-find').oninput=draw;q('#rp-scope').onchange=draw;
    q('#rp-insert').onclick=()=>{
      const chosen=$$('input:checked',pane).map(b=>choices[+(b.dataset.rpField??b.dataset.rpImage)]);
      chosen.sort((a,b)=>Number(a.title==='讨论问题')-Number(b.title==='讨论问题'));
      if(chosen.length){insert(chosen);box.close();}
    };
    draw();q('#rp-find').focus();
  }

  async function open(seed=null){
    const epoch=state.epoch;
    let stored=await api('reporting'),doc,current=0,loading=false;
    const key='report.'+epoch+'.',draft=id=>key+'draft.'+id;
    const box=popup('rp-studio',`<header><h2>组会汇报工作台</h2>
        <select id="rp-library" aria-label="切换汇报稿"></select>
        <button id="rp-new" class="plain">${icon('plus')}新建</button>
        <button id="rp-close" aria-label="关闭" class="plain">${icon('close')}</button>
      </header>
      <div class="rp-row"><input id="rp-title" maxlength="240" aria-label="汇报标题" placeholder="汇报标题">
        <button id="rp-blank">${icon('plus')}空白页</button>
        <button id="rp-add" class="primary">${icon('meeting')}添加文献素材</button></div>
      <div class="rp-grid"><div class="rp-aside"><div class="rp-legend">汇报提纲 <span></span></div>
        <div class="rp-list"></div></div><section id="rp-editor"></section></div>
      <div id="rp-error" class="error" hidden></div>
      <footer><span role="status"></span>
        <details><summary>更多</summary><div>
          <button id="rp-copy" class="plain">另存一份</button>
          <button id="rp-drop" class="plain">放弃草稿</button>
          <button id="rp-delete" class="plain red">删除汇报稿</button></div></details>
        <label><input id="rp-refs" type="checkbox" checked>附参考文献</label>
        <button id="rp-save">保存提纲</button>
        <button id="rp-export" class="primary">${icon('export')}导出 PPTX</button></footer>`);
    const q=s=>$(s,box),list=q('.rp-list'),pane=q('#rp-editor'),title=q('#rp-title'),library=q('#rp-library');
    const status=q('[role=status]'),err=q('#rp-error');
    function error(e){err.hidden=false;err.textContent=e.message;}
    async function action(fn){
      if(loading)return;
      loading=true;box.inert=true;err.hidden=true;q('footer details').open=false;
      try{await fn();}catch(e){error(e);}
      finally{box.inert=false;loading=false;}
    }
    let dirty=false,unsynced=false;
    function modify(){
      dirty=true;
      try{
        localStorage.setItem(draft(doc.id),JSON.stringify(doc));
        status.textContent='草稿已暂存';unsynced=false;
      }catch{
        status.textContent='暂存空间不足，请立即保存';unsynced=true;
      }
    }
    function redrawList(){
      const top=list.scrollTop;
      list.innerHTML=doc.slides.map((v,i)=>`<button class="plain" data-rp-index="${i}" aria-pressed="${current===i}">
        <small>${String(i+1).padStart(2,'0')}${v.paper?' · '+code(v.paper):''}${v.sha?' · 图表':''}</small>
        <span>${esc(v.title||'未命名页')}</span></button>`).join('');
      q('.rp-legend span').textContent=doc.slides.length+' 项';
      q('#rp-export').disabled=!doc.slides.length;
      list.scrollTop=top;
    }
    function edit(){
      redrawList();
      const v=doc.slides[current];
      if(!v){
        pane.innerHTML=`<div class="rp-empty">${icon('meeting')}<h3>从候选文献开始</h3>
          <p>选取正式笔记、图表与截图，或直接在空白页写下你的观点。</p>
          <button class="plain" id="rp-start">添加文献素材</button></div>`;
        q('#rp-start').onclick=()=>q('#rp-add').click();
        return;
      }
      const paper=record(v.paper);
      const source=v.paper?[code(v.paper),paper?.alias||paper?.title||v.cite,v.label,v.page?'第 '+v.page+' 页':''].filter(Boolean).join(' · '):'自由编辑';
      pane.innerHTML=`<div class="rp-tools">
          <small>第 ${current+1} 项${v.sha?' · 图文页':''}</small>
          <button data-move="-1" aria-label="上移" ${current?'':'disabled'}>↑</button>
          <button data-move="1" aria-label="下移" ${current+1<doc.slides.length?'':'disabled'}>↓</button>
          <button class="plain" id="rp-remove">移除</button></div>
        <input id="rp-subject" maxlength="240" placeholder="页面标题" aria-label="页面标题">
        <div class="rp-content ${v.sha?'illustrated':''}">
          ${v.sha?`<img src="/api/images/${esc(v.sha)}" alt="汇报配图">`:''}
          <textarea id="rp-body" maxlength="200000" aria-label="汇报要点" placeholder="${v.sha?'图表解读（选填）':'输入汇报要点，导出时长文将自动分页'}"></textarea>
        </div><div class="rp-cite" title="${esc(source)}">${esc(source)}</div>`;
      q('#rp-subject').value=v.title;q('#rp-body').value=v.body;
      q('#rp-subject').oninput=e=>{v.title=e.target.value;modify();redrawList();};
      q('#rp-body').oninput=e=>{v.body=e.target.value;modify();};
      for(const b of $$('[data-move]',pane))b.onclick=()=>{
        const j=current+Number(b.dataset.move);
        [doc.slides[j],doc.slides[current]]=[v,doc.slides[j]];
        current=j;modify();edit();
      };
      q('#rp-remove').onclick=async()=>{
        if((v.title||v.body||v.sha)&&!await ask('从提纲移除这一项？','原文献、笔记和截图都会保留。','移除',true))return;
        doc.slides.splice(current,1);current=Math.max(0,Math.min(current,doc.slides.length-1));modify();edit();
      };
      $('.rp-list [aria-pressed=true]',box)?.scrollIntoView({block:'nearest'});
    }
    function insert(entries){
      current=doc.slides.length;
      doc.slides.push(...entries);
      modify();edit();
    }
    function menu(){
      const option=(id,name)=>`<option value="${id}">${esc(name)}${localStorage.getItem(draft(id))?' · 草稿':''}</option>`;
      library.innerHTML=option(0,'未命名新稿')+stored.map(v=>option(v.id,v.title)).join('');
      library.value=doc.id;
      q('#rp-delete').hidden=!doc.id;
    }
    async function load(id){
      const data=id?await api('reporting/'+id):{id:0,rev:0,title:'组会汇报 · '+state.today,slides:[]};
      let cached;
      try{cached=JSON.parse(localStorage.getItem(draft(id)));}catch{}
      doc=cached||data;
      current=0;dirty=!!cached;unsynced=false;menu();
      title.value=doc.title;
      status.textContent=dirty?'已恢复草稿':doc.id?'已保存':'未保存';
      if(cached&&cached.rev!==data.rev)error(new Error('原稿有新版本。可在「更多」中将当前草稿另存一份，或放弃草稿查看新版本。'));
      localStorage.setItem(key+'last',String(id));
      edit();
    }
    async function save(copy=false){
      const result=await api('reporting',{...doc,epoch,op:'save',id:copy?0:doc.id});
      if(!copy||!doc.id)localStorage.removeItem(draft(doc.id));
      doc=result;dirty=false;unsynced=false;
      localStorage.setItem(key+'last',String(doc.id));
      stored=[{id:doc.id,title:doc.title},...stored.filter(v=>v.id!==doc.id)];
      title.value=doc.title;status.textContent='提纲已保存';menu();edit();
    }
    async function safeToLeave(){
      return !unsynced||await ask('暂存失败，仍要离开？','未保存的修改将丢失。','离开',true);
    }
    library.onchange=()=>action(async()=>{
      if(await safeToLeave())await load(+library.value);
      library.value=doc.id;
    });
    q('#rp-new').onclick=()=>action(async()=>{
      if(!await safeToLeave())return;
      if(!doc.id&&dirty)await save();
      await load(0);
      title.select();
    });
    q('#rp-add').onclick=()=>choose(insert).catch(error);
    q('#rp-blank').onclick=()=>{insert([{paper:0,title:'',body:''}]);q('#rp-subject').focus();};
    q('#rp-save').onclick=()=>action(()=>save());
    q('#rp-copy').onclick=()=>action(()=>save(true));
    q('#rp-drop').onclick=()=>action(async()=>{
      if(!dirty||!await ask('放弃这份暂存草稿？','将恢复上次保存的汇报提纲。','放弃草稿',true))return;
      localStorage.removeItem(draft(doc.id));await load(doc.id);
    });
    q('#rp-delete').onclick=()=>action(async()=>{
      if(!doc.id||!await ask('删除这份汇报稿及草稿？','原文献、阅读笔记和图表不会改变。','删除汇报稿',true))return;
      await api('reporting',{epoch,id:doc.id,rev:doc.rev,op:'delete'});
      stored=stored.filter(v=>v.id!==doc.id);localStorage.removeItem(draft(doc.id));await load(0);
    });
    q('#rp-export').onclick=()=>action(async()=>{
      if(dirty||!doc.id)await save();
      status.textContent='生成中…';
      try{
        const blob=await api('reporting',{epoch,id:doc.id,rev:doc.rev,op:'export',references:q('#rp-refs').checked},true);
        const a=document.createElement('a');
        a.href=URL.createObjectURL(blob);a.download=doc.title.replace(/[\\/:*?"<>|]/g,'-').slice(0,90)+'.pptx';a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      }finally{status.textContent='提纲已保存';}
    });
    q('#rp-close').onclick=async()=>{if(!loading&&await safeToLeave())box.close();};
    box.oncancel=e=>{e.preventDefault();q('#rp-close').click();};
    box.onkeydown=e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
        e.preventDefault();e.stopPropagation();q('#rp-save').click();
      }
    };
    title.oninput=()=>{doc.title=title.value;modify();};
    list.onclick=e=>{const b=e.target.closest('[data-rp-index]');if(b){current=+b.dataset.rpIndex;edit();}};
    const recent=+localStorage.getItem(key+'last');
    await action(async()=>{
      await load(stored.some(v=>v.id===recent)?recent:0);
      if(seed)insert([slideFromImage(record(seed.paper),seed)]);
    });
  }
  return {open};
})();
