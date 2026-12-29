'use strict';
const Lexicon=(()=>{
  let filter='',project='',limit=48,sequence=0;
  const normalize=t=>String(t||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
  const same=(a,b)=>a.paper===b.paper&&a.page===b.page&&a.digest===b.digest;
  const sourceName=ref=>{
    const r=record(ref.paper);
    if(!r)return code(ref.paper)+' · 当前不在文献库';
    const file=ref.digest&&[r,...r.files].find(f=>f.digest===ref.digest);
    const place=ref.page?' · '+(file?(file.edition_name||file.kind||'正文')+' 第 '+ref.page+' 页':'文件已变更'):'';
    return code(ref.paper)+place+' · '+(r.alias||r.title);
  };
  function readSource(ref){
    const r=record(ref.paper);
    if(!r)return toast('请检查回收站中的来源文献');
    if(!r.pdf)return detail(r.id);
    if(ref.digest&&![r,...r.files].some(f=>f.digest===ref.digest))return detail(r.id);
    openDesk(r.id,ref.digest?{digest:ref.digest,page:ref.page,query:ref.query||''}:null);
  }
  async function render(){
    const turn=++sequence;
    heading('术语库','记录缩写、个人理解和首次遇到它的文献。',`<button class="primary" data-lx-new>${icon('plus')}新建词条</button>`);
    $('[data-lx-new]').onclick=()=>open();
    page.innerHTML=`<div class="lx-tools"><label>${icon('search')}<input type="search" aria-label="查找术语" placeholder="术语、全称、个人释义或来源文献" value="${esc(filter)}"></label>
       <select aria-label="按科研项目筛选"><option value="">全部项目</option>${state.projects.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
       <div class="lx-n"></div><section class="lx-grid"></section>`;
    const grid=$('.lx-grid',page),input=$('.lx-tools input',page),pick=$('.lx-tools select',page),n=$('.lx-n',page);
    const terms=await api('lexicon');
    if(turn!==sequence||!grid.isConnected)return;
    pick.value=project;if(!pick.value)project=pick.value='';
    function draw(){
      const matching=terms.filter(t=>(!project||t.sources.some(s=>record(s.paper)?.projects.includes(+project)))&&
        normalize([t.term,t.full,t.meaning,...t.sources.map(sourceName)].join('\n')).includes(normalize(filter)));
      n.textContent='共 '+matching.length+' 个词条';
      grid.innerHTML=matching.slice(0,limit).map(t=>{
        const first=t.sources[0],count=new Set(t.sources.map(s=>s.paper)).size;
        return `<article data-lx-card="${t.id}">
          <button class="plain lx-heading" data-lx-edit><b>${esc(t.term)}</b>${t.full?`<small>${esc(t.full)}</small>`:''}</button>
          <p>${esc(t.meaning)||'暂无个人释义'}</p>
          <footer>${first?`<button class="plain" data-lx-first title="${esc(sourceName(first))}">首见 ${code(first.paper)}${first.page?' · 第 '+first.page+' 页':''} ↗</button>`:'<span>未关联文献</span>'}
          <button class="plain" data-lx-edit>${count} 篇关联 · 查看</button></footer></article>`;
      }).join('')+(matching.length>limit?'<button data-lx-more>查看更多</button>':'');
      if(!matching.length)grid.innerHTML=terms.length?'<div class="panel lx-empty">暂无匹配词条 <button class="plain" data-lx-clear>清除筛选</button></div>':
        `<div class="panel lx-empty">${icon('journal')}<b>在阅读时积累术语</b><p>选中 PDF 中的单词或缩写，点「术语」记录全称、理解和所在页。</p><button data-lx-library>打开文献总表</button></div>`;
    }
    input.oninput=()=>{filter=input.value;limit=48;draw();};
    pick.onchange=()=>{project=pick.value;limit=48;draw();};
    grid.onclick=e=>{
      const row=e.target.closest('[data-lx-card]');
      if(row){
        const item=terms.find(t=>t.id===+row.dataset.lxCard);
        if(e.target.closest('[data-lx-first]'))readSource(item.sources[0]);
        else open('',null,item.id);
      }
      if(e.target.closest('[data-lx-more]')){limit+=48;draw();}
      if(e.target.closest('[data-lx-library]'))go('library');
      if(e.target.closest('[data-lx-clear]')){project=filter=pick.value=input.value='';draw();}
    };
    draw();
  }

  async function open(selected='',source=null,id=null){
    const epoch=state.epoch,box=document.createElement('dialog');
    box.className='lx-box';box.setAttribute('aria-label','本地术语');
    const q=s=>$(s,box);
    box.innerHTML=`<header><h2>术语库</h2><button class="plain" data-lx-close aria-label="关闭">${icon('close')}</button></header>
      <p>正在读取词条…</p>`;
    document.body.append(box);box.showModal();box.onclose=()=>box.remove();
    q('[data-lx-close]').onclick=()=>box.close();
    let terms;
    try{terms=await api('lexicon');}catch(e){q('p').textContent=e.message;return;}
    if(!box.open||state.epoch!==epoch)return;
    const name=normalize(selected);
    const item=terms.find(t=>id?t.id===id:name&&normalize(t.term)===name)||
      (!id&&name?terms.find(t=>normalize(t.full)===name):null);
    if(id&&!item){q('p').textContent='词条已删除，请刷新后重试。';return;}
    const sources=[...(item?.sources||[])];
    const addSource=ref=>{
      if(sources.some(v=>same(v,ref)))return;
      sources.push({paper:ref.paper,digest:ref.digest||'',page:ref.page||0});
    };
    if(source)addSource(source);
    const original=item||{term:selected.length>120?'':selected,full:'',meaning:'',sources:[]};
    q('h2').textContent=item?'查看与编辑术语':'新建词条';
    q('p').outerHTML=`<form>
      <div class="lx-scroll"><div class="lx-names">
        <label>术语或缩写<input name="term" maxlength="120" required placeholder="如 LD" value="${esc(original.term)}"></label>
        <label>全称<input name="full" maxlength="240" placeholder="英文或中文全称" value="${esc(original.full)}"></label>
      </div>
      ${!item&&selected.length>120?'<small>所选片段较长，请自行填写术语名称。</small>':''}
      <label>个人释义<textarea name="meaning" maxlength="30000" rows="4" placeholder="可选，记下自己的理解或易混淆之处">${esc(original.meaning)}</textarea></label>
      <div class="lx-links-title"><b>关联文献</b>
        <button type="button" class="plain" data-lx-hits>${icon('search')}查找文中出现</button></div>
      <div class="lx-links"></div>
      <input type="search" data-lx-pick placeholder="按编号、标题或别名添加文献" aria-label="查找关联文献">
      <div class="lx-papers"></div><div class="lx-hits"></div></div>
      <footer><small role="status"></small>${item?'<button type="button" class="plain red" data-lx-delete>删除词条</button>':''}
      <button type="submit" class="primary" data-lx-save>保存词条</button></footer></form>`;
    const form=q('form'),{term,full,meaning}=form.elements,pick=q('[data-lx-pick]'),status=q('[role=status]');
    const links=q('.lx-links'),papers=q('.lx-papers'),hits=q('.lx-hits'),find=q('[data-lx-hits]');
    const fields=()=>({term:term.value.trim(),full:full.value.trim(),meaning:meaning.value.trim()});
    const initialLinks=JSON.stringify(sources);
    const dirty=()=>Object.entries(fields()).some(([k,v])=>v!==original[k])||initialLinks!==JSON.stringify(sources);
    const notify=()=>{status.textContent=dirty()?'保存后生效':source&&initialLinks!==JSON.stringify(original.sources)?'保存后关联当前页':'仅保存在本机';};
    let busy=false,rows=[],job=0;
    async function dismiss(ref){
      if(busy)return;
      if(dirty()&&!await ask('放弃这次词条修改？','未保存的释义或来源变动将会丢失。','放弃修改',true))return;
      box.close();if(ref)readSource(ref);
    }
    box.oncancel=e=>{e.preventDefault();dismiss();};
    q('[data-lx-close]').onclick=()=>dismiss();
    function drawLinks(){
      links.innerHTML=sources.map((s,i)=>`<div data-lx-ref="${i}">
        ${i?`<button class="plain" type="button" title="设为首次遇到的文献" data-lx-top>${icon('pin')}</button>`:'<b>首见</b>'}
        <button type="button" class="plain lx-ref" data-lx-open>${esc(sourceName(s))}</button>
        <button type="button" class="plain" data-lx-remove title="移除这条关联">${icon('close')}</button></div>`).join('');
      notify();
    }
    links.onclick=e=>{
      const row=e.target.closest('[data-lx-ref]');if(!row)return;
      const i=+row.dataset.lxRef;
      if(e.target.closest('[data-lx-open]'))return dismiss(sources[i]);
      if(e.target.closest('[data-lx-top]'))sources.unshift(...sources.splice(i,1));
      if(e.target.closest('[data-lx-remove]'))sources.splice(i,1);
      drawLinks();drawHits();
    };
    pick.oninput=()=>{
      const value=normalize(pick.value);
      papers.innerHTML=value?state.records.filter(r=>normalize([code(r.id),r.alias,r.title].join(' ')).includes(value))
        .slice(0,12).map(r=>`<button type="button" class="plain" data-lx-add="${r.id}">${code(r.id)} · ${esc(r.alias||r.title)}</button>`).join(''):'';
      if(value&&!papers.childElementCount)papers.textContent='没有匹配文献';
    };
    pick.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
    papers.onclick=e=>{
      const btn=e.target.closest('[data-lx-add]');if(!btn)return;
      const paper=+btn.dataset.lxAdd;
      if(!sources.some(s=>s.paper===paper))addSource({paper,page:0,digest:''});
      pick.value='';papers.replaceChildren();drawLinks();
    };
    function drawHits(){
      if(!rows.length)return;
      hits.innerHTML=`<small>${rows.length} 份 PDF · 仅表示文字匹配，点左侧查看首个命中页。</small>`+rows.map((m,i)=>{
        const added=sources.some(s=>same(s,m));
        return `<div data-lx-hit="${i}">
          <button class="plain lx-ref" type="button" data-lx-locate>${esc(sourceName(m))} · 共 ${m.pages} 页
          <small>${esc(m.before)}<mark>${esc(m.word)}</mark>${esc(m.after)}</small></button>
          <button type="button" data-lx-link ${added?'disabled':''}>${added?'已选':'关联'}</button></div>`;
      }).join('');
    }
    hits.onclick=e=>{
      const row=e.target.closest('[data-lx-hit]');if(!row)return;
      const m=rows[+row.dataset.lxHit];
      if(e.target.closest('[data-lx-locate]'))dismiss(m);
      if(e.target.closest('[data-lx-link]')){addSource(m);drawLinks();drawHits();}
    };
    term.oninput=full.oninput=()=>{++job;find.disabled=false;rows=[];hits.replaceChildren();};
    find.onclick=async()=>{
      if(!term.value.trim()&&!full.value.trim()){term.reportValidity();return;}
      const idx=++job;
      find.disabled=true;hits.textContent='正在查找本地 PDF…';q('.lx-scroll').scrollTop=q('.lx-scroll').scrollHeight;
      try{
        const result=await api('lexicon/occurrences',{epoch,term:term.value,full:full.value});
        if(idx!==job||!box.open)return;
        rows=result.items;
        if(!rows.length)hits.textContent=result.indexed?'已索引的 PDF 中没有找到该术语。':'本地全文索引尚未准备好。';
        else drawHits();
        hits.scrollIntoView({block:'nearest'});
      }catch(e){if(idx===job)hits.textContent=e.message;}
      finally{if(idx===job)find.disabled=false;}
    };
    async function write(remove){
      if(busy)return;
      if(remove&&!await ask('删除这个词条？','仅删除释义及关联，不影响文献、批注和笔记。','删除词条',true))return;
      busy=form.inert=true;
      try{
        await api('lexicon',{epoch,...fields(),sources,id:item?.id,rev:item?.rev,delete:remove});
        box.close();
        if(!remove&&!item){filter='';project='';limit=48;}
        if(view==='lexicon'&&!modal.open)render();
        if(!modal.open)toast(remove?'已删除词条':'已保存到术语库');
      }catch(err){status.textContent=err.message;busy=form.inert=false;}
    }
    form.onsubmit=e=>{e.preventDefault();write(false);};
    if(item)q('[data-lx-delete]').onclick=()=>write(true);
    form.oninput=notify;
    form.onkeydown=e=>{
      if(!e.isComposing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
        e.preventDefault();if(!busy)form.requestSubmit();
      }
    };
    drawLinks();(term.value?meaning:term).focus();
  }
  return {open,render};
})();
