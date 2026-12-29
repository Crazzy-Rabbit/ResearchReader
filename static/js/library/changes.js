'use strict';
const ChangeBox=(()=>{
  const names={new:'新增正文',attachment:'新增附件',move:'移动或改名',version:'文件更新',external:'外部批注',duplicate:'重复文件',similar:'同名文献'};
  function badge(count){
    if(!state||!Number.isInteger(count))return;
    state.pending_changes=count;
    const b=$('[data-file-changes]');if(!b)return;
    b.title=count?'文件变动，'+count+' 条未查看':'文件变动';
    b.setAttribute('aria-label',b.title);
    b.innerHTML=icon('footprints')+(count?'<span>'+(count>99?'99+':count)+'</span>':'');
  }
  function mount(sync){
    if(!sync)return;
    const b=document.createElement('button');b.className='plain';b.dataset.fileChanges='';
    sync.after(b);b.onclick=open;badge(state.pending_changes||0);
  }
  function open(){
    const epoch=state.epoch;
    const d=TempStack.panel('文件变动',`<div class="change-head"><select aria-label="变动类型"><option value="">全部类型</option>
      ${Object.entries(names).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
      <label><input type="checkbox"> 只看未读</label><button data-seen>全部标为已读</button></div>
      <div class="change-list"></div><button class="plain" data-older hidden>查看更多</button>`);
    d.classList.add('change-panel');
    const q=s=>$(s,d),box=q('.change-list'),more=q('[data-older]'),bulk=q('[data-seen]');
    let first=0,last=0,request=0;
    async function load(append=false,review=0,one=false){
      const ticket=++request;
      more.disabled=bulk.disabled=true;q('[role=alert]').textContent='';
      try{
        const result=await api('file-changes',{epoch,kind:q('select').value,unseen:q('input').checked,
          before:append?last:0,review,one});
        if(ticket!==request||!d.open||epoch!==state.epoch)return;
        badge(result.pending);
        if(!append){box.replaceChildren();first=result.rows[0]?.id||0;}
        for(const x of result.rows){
          const line=document.createElement('article');line.className=x.reviewed?'seen':'';
          line.innerHTML=`<div><small>${esc(names[x.kind]||x.kind)}　${esc(x.stamp.slice(0,16))}</small>
            <strong>${esc(x.title||'原文件已不在库中')}</strong>${x.note?'<span>'+esc(x.note)+'</span>':''}</div>
            <div>${x.paper&&record(x.paper)?`<button data-paper="${x.paper}">查看</button>`:''}
            ${x.reviewed?'':`<button class="plain" data-read="${x.id}">标为已读</button>`}</div>`;
          box.append(line);last=x.id;
        }
        if(!box.children.length)box.innerHTML='<p class="muted">'+(q('input').checked?'没有未读的文件变动':'新文献、附件和文件更新会按时间显示在这里。')+'</p>';
        more.hidden=!result.more;more.disabled=false;bulk.disabled=!first||!result.pending;
      }catch(err){q('[role=alert]').textContent=err.message;}
    }
    box.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.paper){d.close();detail(+b.dataset.paper);}
      if(b.dataset.read)load(false,+b.dataset.read,true);
    };
    bulk.onclick=()=>load(false,first);more.onclick=()=>load(true);
    q('select').onchange=q('input').onchange=()=>load();
    load();
  }
  return {mount,badge,open};
})();
