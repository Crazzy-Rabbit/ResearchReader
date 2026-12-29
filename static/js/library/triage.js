'use strict';
const Triage=(()=>{
  const types={pending:'待核对',category:'未分类',title:'题名待核对',year:'缺发表年份',
    supplement:'疑似附件',old:'长期未读',reviewed:'已确认',all:'全部文献'};
  const files=r=>(r.source||'').split('\n').filter(Boolean).map(s=>s.split(/[\\/]/).pop());
  function issues(r,suspect){
    const keys=[],name=r.title.trim();
    if(!r.category?.trim()||r.category==='未分类')keys.push('category');
    if(!name||/^(untitled\b|microsoft word\b|未命名|无标题|未知标题|题名待补)|\.pdf$/i.test(name)||
       files(r).some(f=>f.replace(/\.pdf$/i,'').trim().toLowerCase()===name.toLowerCase()))keys.push('title');
    if(!yearsOf(r).length)keys.push('year');
    if(suspect.has(r.id))keys.push('supplement');
    const added=Date.parse(r.added_at.replace(' ','T').slice(0,19));
    if(!r.read_date&&r.status==='未读'&&Date.now()-Math.max(added,+Reading.last(r).p.tick/1000||0)>=30*86400000)keys.push('old');
    return keys;
  }

  async function open(rows,subset){
    if(!rows.length)return;
    const epoch=state.epoch;
    const send=(op,b={})=>api('triage',{epoch,op,...b});
    const d=TempStack.panel('快速整理',`<div class="tr-bar"><select aria-label="整理范围" data-tr-mode disabled></select>
      <small>${subset?'已选文献':'当前筛选'} · ${rows.length} 篇</small><b aria-live="polite"></b></div>
      <div class="tr-stage">正在读取本机记录…</div>`);
    d.classList.add('tr-panel','pn-panel');
    const host=$('.tr-stage',d),filter=$('[data-tr-mode]',d),msg=$('[role=alert]',d);
    let busy=false,index=0,mode='pending',changed=false;
    let data;
    try{data=await send('list');}
    catch(e){host.textContent=e.message;return;}
    if(!d.open)return;
    const reviewed=new Set(data.reviewed),suspect=new Set(data.suspect);
    const entries=rows.map(r=>({r,keys:issues(r,suspect)}));
    const included=({r,keys},k)=>k==='all'||(reviewed.has(r.id)?k==='reviewed':k==='pending'?!!keys.length:keys.includes(k));
    const items=()=>entries.filter(x=>included(x,mode));
    function edits(){
      const form=$('form',d);
      return form?Object.fromEntries([...new FormData(form)].filter(([k,v])=>v!==form.initial[k]).map(([k,v])=>[k,v.trim()])):{};
    }
    async function leave(action){
      if(busy)return;
      if(Object.keys(edits()).length&&!await ask('放弃尚未确认的修改？','当前文献的修改没有保存。','放弃修改',true))return;
      action();
    }
    $('header button',d).onclick=()=>leave(()=>d.close());
    d.oncancel=e=>{e.preventDefault();leave(()=>d.close());};
    d.addEventListener('close',()=>{
      if(changed&&state.epoch===epoch&&$('#rows')){results();folders();draftNav();}
    });
    filter.disabled=false;
    filter.onchange=()=>{
      const next=filter.value;
      filter.value=mode;
      leave(()=>{mode=next;index=0;render();});
    };
    function render(){
      msg.textContent='';
      filter.innerHTML=Object.entries(types).map(([k,title])=>
        `<option value="${k}">${title} · ${entries.filter(x=>included(x,k)).length}</option>`).join('');
      filter.value=mode;
      const list=items();
      index=Math.max(0,Math.min(index,list.length-1));
      $('.tr-bar b',d).textContent=list.length?(index+1)+' / '+list.length:'';
      if(!list.length){
        host.innerHTML='<div class="empty">此范围暂无待处理的记录。<br><button class="plain">查看全部文献</button></div>';
        $('button',host).onclick=()=>{mode='all';index=0;render();};return;
      }
      const entry=list[index],{r,keys}=entry,done=reviewed.has(r.id),locked=hasDraft(r.id);
      const name=files(r)[0]||r.alias||'';
      host.innerHTML=`<div class="tr-summary"><strong>${code(r.id)}</strong>
        ${done?'<span>已确认</span>':''}${keys.map(k=>`<span>${types[k]}</span>`).join('')}
        ${keys.includes('old')?Reading.queueButton(r):''}</div>
        <form><div class="tr-body"><div class="tr-file">${r.pdf?`<button type="button" class="plain" data-tr-cover title="查看首页">
          <img src="/api/shelves/${r.id}/cover" alt="PDF 首页"></button>`:'<small>无 PDF</small>'}
          <small>${esc(name)}</small>
          ${r.pdf?'<button class="plain" type="button" data-tr-files>核对附件归属 ↗</button>':''}</div>
          <fieldset ${locked?'disabled':''}>
          <label>文章标题<textarea name="title" required rows="3" maxlength="2000"></textarea></label>
          <label>期刊及发表年份<input name="journal" maxlength="600" placeholder="例如 Nature Genetics 2025"></label>
          <label>文献分类<input name="category" list="tr-categories" maxlength="350" placeholder="选择或输入分类"></label>
          <datalist id="tr-categories">${categories().map(v=>`<option value="${esc(v)}"></option>`).join('')}</datalist>
          </fieldset></div>
          <small>${locked?'有阅读草稿，请先在阅读记录中保存，再整理此篇。':keys.includes('supplement')?'文件名疑似补充材料，确认只标记核对完成，不会自动归并。':keys.includes('old')?'入库满 30 天，且近 30 天未打开。确认不会标为已读。':'仅保存本页编辑的书目信息。确认后移出待核对，可在「已确认」中撤回确认。'}</small>
          <footer><small>← → 切换 · Ctrl + Enter 确认</small>
          ${done?'<button type="button" class="plain" data-tr-reopen>撤回确认</button>':''}
          <button type="button" data-tr-prev ${index?'':'disabled'}>上一篇</button>
          <button type="button" data-tr-skip>跳过</button>
          <button class="primary" data-tr-done ${locked?'disabled':''}>保存并确认</button></footer>
        </form>`;
      const form=$('form',host);
      for(const k of ['title','journal','category'])form.elements[k].value=r[k];
      form.initial=Object.fromEntries(new FormData(form));
      const prev=$('[data-tr-prev]',host),skip=$('[data-tr-skip]',host);
      prev.onclick=()=>leave(()=>{index--;render();});
      skip.onclick=()=>leave(()=>{index=(index+1)%list.length;render();});
      if(r.pdf){
        $('[data-tr-files]',host).onclick=()=>leave(()=>{d.close();Inbox.manage(r.id);});
        $('[data-tr-cover]',host).onclick=async()=>{
          const cover=TempStack.panel('首页预览 · '+code(r.id),'<div>正在读取…</div>');
          cover.classList.add('tr-cover');
          try{
            const {jpg}=await api('evidence-page',{epoch,paper:r.id,digest:r.digest,page:1});
            if(!cover.open)return;
            const img=new Image();img.src='data:image/jpeg;base64,'+jpg;
            $('div',cover).replaceChildren(img);
          }catch(err){$('div',cover).textContent=err.message;}
        };
      }
      async function save(op){
        if(busy)return;
        const changes=edits();
        busy=true;form.inert=true;filter.disabled=true;
        try{
          const reply=await send(op,{id:r.id,version:r.version,changes});
          if(epoch!==state.epoch){d.close();return;}
          if(op==='review'){
            reviewed.add(r.id);entry.r=reply.record;
            entry.keys=issues(entry.r,suspect);
            if(Object.keys(changes).length){changed=true;replaceRecord(entry.r);}
          }else reviewed.delete(r.id);
          if(included(entry,mode))index=(index+1)%list.length;
          render();
          if(op==='reopen')msg.textContent='已撤回确认，书目修改仍保留。';
        }catch(err){msg.textContent=err.message;}
        finally{form.inert=false;busy=false;filter.disabled=false;}
      }
      if(done)$('[data-tr-reopen]',host).onclick=()=>leave(()=>save('reopen'));
      form.onsubmit=e=>{e.preventDefault();if(!locked)save('review');};
      d.onkeydown=e=>{
        if(e.isComposing||e.repeat||busy||!form.isConnected)return;
        if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();$('[data-tr-done]',host).click();return;}
        if(e.ctrlKey||e.altKey||e.metaKey||e.target.closest('input,textarea,select'))return;
        if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
          e.preventDefault();e.stopPropagation();(e.key==='ArrowLeft'?prev:skip).click();
        }
      };
      host.tabIndex=-1;host.focus({preventScroll:true});
    }
    render();
  }
  return {open};
})();
