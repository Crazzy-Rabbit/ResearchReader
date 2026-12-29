'use strict';
// Cross-file navigation stores only page positions and the arrangement of each tab.
const Scenes=(()=>{
  let back=[],forward=[],epoch,last='',pending=null,warning=false,manager=null;
  let scopeId='';
  const key=()=> 'room.history.'+epoch+(scopeId?'.'+scopeId:'');
  function scope(id){
    scopeId=id;back=[];forward=[];
    try{const data=JSON.parse(localStorage.getItem(key()));back=data?.back||[];forward=data?.forward||[];}catch{}
  }
  const clone=o=>structuredClone(o);
  async function hydrate(id,saved){
    epoch=id;pending=null;last='';back=[];forward=[];
    try{
      const data=JSON.parse(localStorage.getItem(key()));
      if(data){back=data.back||[];forward=data.forward||[];}
    }catch{}
    try{
      const db=await api('scenes');
      const r=db.items.find(s=>s.id===0);
      if(db.epoch===epoch&&r&&r.stamp>(saved.stamp||0)&&(!saved.tabs?.length||saved.stamp)){
        saved={...saved,...r.layout,stamp:r.stamp};tick=Math.max(tick,r.stamp);
      }
    }catch{toast('现场暂从本窗口恢复，稍后再试本机数据库。');}
    return saved;
  }
  function auto(payload){
    const layout=JSON.stringify({tabs:payload.tabs,current:payload.current,active:payload.active,
      space:payload.space,spaceName:payload.spaceName,members:payload.members,closed:payload.closed});
    if(layout===last)return;
    last=layout;
    pending={layout:JSON.parse(layout),epoch,stamp:payload.stamp,op:'auto'};
    clearTimeout(auto.timer);
    if(!payload.active||document.hidden)write(true);else auto.timer=setTimeout(()=>write(),400);
  }
  function write(keep=false){
    if(!pending)return;
    const b=pending;pending=null;
    api('scenes',b,false,keep&&JSON.stringify(b).length<55000).then(()=>{warning=false;}).catch(()=>{
      if(epoch!==b.epoch)return;
      last='';
      if(!warning)toast('现场写入数据库失败，已保留本机窗口副本。');
      warning=true;
    });
  }
  const paperOf=(t,i)=>record(i&&t.other?t.other:t.id);
  function valid(t){
    return !!t&&paperOf(t,0)?.pdf&&(!t.other||record(t.other)?.pdf)&&t.sources?.some(Boolean)&&t.sources.every((p,i)=>{
      const r=paperOf(t,i);
      return !p||[r,...r.files].some(f=>f.digest===p.digest);
    });
  }
  function desc(t){
    const i=t.sources[t.selectedPane]?t.selectedPane:0,r=paperOf(t,i),p=t.sources[i];
    const who=r?code(r.id)+'　'+(r.alias||r.title):'来源已移除';
    const f=r&&p&&r.files.find(f=>f.digest===p.digest);
    return `<span>${esc(who)}</span><small>${p?esc(f?.edition_name||f?.kind||'正文')+' · 第 '+p.page+' 页':'未定位'}</small>`;
  }
  function update(){
    for(const b of $$('[data-reader=back],[data-reader=forward]',modal)){
      b.disabled=!(b.dataset.reader==='back'?back:forward).length;
    }
    try{localStorage.setItem(key(),JSON.stringify({back,forward}));}catch{}
  }
  function point(t){
    if(!valid(t))return;
    const prior=back.at(-1);
    const same=prior&&prior.key===t.key&&t.sources.length===prior.sources.length&&t.sources.every((s,i)=>{
      const p=prior.sources[i];
      return !s&&!p||(s&&p&&s.page===p.page&&s.digest===p.digest&&s.zoom===p.zoom&&
        Math.abs((s.dx||0)-(p.dx||0))<.005&&Math.abs((s.dy||0)-(p.dy||0))<.005&&s.prefs?.columnSide===p.prefs?.columnSide);
    });
    if(!same)back.push(clone(t));
    if(back.length>100)back.shift();
    forward=[];update();
  }
  function travel(isBack,count=1){
    const stack=isBack?back:forward,dest=isBack?forward:back;
    if(!stack.length||StudioTabs.busy())return;
    const current=StudioTabs.capture();
    let target;const original=dest.length;
    while(stack.length){
      const candidate=stack.pop();
      if(valid(candidate)&&--count<=0){target=candidate;break;}
      if(valid(candidate))dest.push(candidate);
    }
    if(target){
      // For long jumps insert the starting location before the intermediate points.
      if(valid(current))dest.splice(original,0,clone(current));
      StudioTabs.visit(target);
    }else toast('该位置的原文件已移除。');
    update();
  }
  function box(title,body){
    const d=document.createElement('dialog');
    d.className='sc-window';d.setAttribute('aria-label',title);
    d.innerHTML=`<header><h2>${esc(title)}</h2><button class="plain" aria-label="关闭">${icon('close')}</button></header>${body}`;
    document.body.append(d);$('header button',d).onclick=()=>d.close();
    d.onclose=()=>d.remove();d.showModal();return d;
  }
  function history(isBack){
    const steps=[...(isBack?back:forward)].reverse().filter(valid);
    if(!steps.length)return toast('暂无可返回的位置');
    const d=box(isBack?'返回到':'前往',`<div class="sc-history">${steps.map((t,i)=>`<button class="plain" data-sc-place="${i}">${desc(t)}</button>`).join('')}</div>`);
    for(const b of $$('[data-sc-place]',d))b.onclick=()=>{
      d.close();travel(isBack,1+Number(b.dataset.scPlace));
    };
  }
  function wire(pane){
    for(const isBack of [true,false]){
      const b=$(isBack?'[data-reader=back]':'[data-reader=forward]',pane);
      b.title+=' · 长按查看记录';
      let delay,opened=false;
      b.onpointerdown=e=>{
        if(e.button!==0)return;
        opened=false;
        delay=setTimeout(()=>{opened=true;history(isBack);},450);
      };
      b.onpointerup=b.onpointercancel=b.onpointerleave=()=>clearTimeout(delay);
      b.oncontextmenu=e=>{e.preventDefault();clearTimeout(delay);if(!opened)history(isBack);};
      b.onclick=e=>{if(!opened||!e.detail)travel(isBack);opened=false;};
      b.disabled=!(isBack?back:forward).length;
    }
  }
  function capture(t){
    const panes=$$('.workspace .reader',modal);
    t.selectedPane=Math.max(0,panes.findIndex(p=>p.classList.contains('selected-pane')));
    t.rails=panes.map(p=>{
      const rail=$('.pdf-rail',p);
      return !rail||rail.hidden?null:$('.outline',rail)?.hidden?'pages':'outline';
    });
    t.side=$('[data-mb-tab][aria-pressed=true]',modal)?.dataset.mbTab;
    t.expanded=modal.classList.contains('expanded');
    const panel=$('.depth-pane',modal);
    if(panel&&!panel.hidden&&$('details',panel)){
      t.sections=$$('details',panel).map(n=>n.open);t.sideTop=panel.scrollTop;
    }
    const host=$('.af-float',modal);
    if(host?.sceneRef)t.figure=host.sceneRef();
    else if(!$('.workspace',modal)?.restoringFigure)delete t.figure;
  }
  function decorate(t,space){
    const panes=$$('.reader',space);
    for(const [i,p] of panes.entries()){
      const mode=t.rails?.[i];
      if(mode){
        $('[data-reader=nav]',p)?.click();
        if(mode==='pages')$('[data-rail=pages]',p)?.click();
      }
    }
    if(t.selectedPane&&panes[t.selectedPane])space.activatePane?.(panes[t.selectedPane]);
    if(t.side==='marks'||t.side==='figures')$('[data-mb-tab="'+t.side+'"]',space)?.click();
    const panel=$('.depth-pane',space);
    if(t.sections&&panel&&!panel.hidden)panel.restoreSection={flags:t.sections,top:t.sideTop||0};
    if(t.figure)restoreFigure(t.figure,space);
  }
  async function restoreFigure(ref,space){
    const r=record(ref.id),f=r&&[r,...r.files].find(o=>o.digest===ref.digest);
    if(!f)return;
    space.restoringFigure=true;
    try{
      const data=await api('atlas/'+r.id,{epoch,digest:ref.digest});
      if(!space.isConnected||!modal.open||$('.af-float',modal))return;
      const x=data.items[ref.index];
      if(!x||x.page!==ref.page)return;
      const item={...x,index:ref.index,f};
      Floating.pin(r,item,()=>openDesk(r.id,{digest:f.digest,page:x.page,proof:[x.rect]}));
      const host=$('.af-float',modal);
      if(!host)return;
      host.style.left=Math.max(4,Math.min(modal.clientWidth-host.offsetWidth-4,ref.x*modal.clientWidth))+'px';
      host.style.top=Math.max(4,Math.min(modal.clientHeight-host.offsetHeight-4,ref.y*modal.clientHeight))+'px';
      if(ref.folded)$('[data-af-hide]',host)?.click();
    }catch{if(space.isConnected)toast('固定图表暂时无法恢复，PDF 仍可阅读。');}
    finally{space.restoringFigure=false;}
  }
  function manage(){
    if(manager?.open||StudioTabs.busy())return;
    const d=manager=box('阅读现场',`<form class="sc-new"><input aria-label="现场名称" maxlength="80" required placeholder="给当前这组标签命名"><button class="primary">保存现场</button></form>
      <small class="sc-tip">保存标签、阅读位置和布局。原文与笔记保留最新内容。</small>
      <div class="sc-error" role="status"></div><div class="sc-rooms"></div>`);
    const host=$('.sc-rooms',d),form=$('form',d),input=$('input',d),error=$('.sc-error',d);
    const send=b=>api('scenes',{epoch,...b});
    let rename=null;
    const reset=()=>{
      rename=null;input.value='';$('button',form).textContent='保存现场';error.textContent='';
    };
    async function render(){
      const res=await api('scenes');if(!d.isConnected||res.epoch!==epoch)return;
      const data=res.items.filter(x=>x.id!==0);
      host.innerHTML=data.map(x=>{
        const tabs=x.layout.tabs,cur=tabs.find(t=>t.key===x.layout.current)||tabs[0];
        return `<article data-sc-item="${x.id}"><button class="plain sc-reopen"><strong>${esc(x.title)}</strong>
          <small>${tabs.length} 个标签　${esc(x.changed.slice(0,16).replace('T',' '))}</small>${desc(cur)}</button>
          <button class="plain" data-sc-rename title="重命名">${icon('edit')}</button>
          <button class="plain" data-sc-delete title="删除现场">${icon('close')}</button></article>`;
      }).join('')||'<div class="empty">暂无命名的阅读现场</div>';
      for(const el of $$('[data-sc-item]',host)){
        const x=data.find(t=>t.id===+el.dataset.scItem);
        $('.sc-reopen',el).onclick=()=>{
          const count=StudioTabs.restore(x.layout);
          if(count)d.close();else error.textContent='此现场的文献已移除，请检查回收站。';
        };
        $('[data-sc-rename]',el).onclick=()=>{
          rename=x;input.value=x.title;input.focus();input.select();$('button',form).textContent='保存名称';
        };
        $('[data-sc-delete]',el).onclick=async()=>{
          if(!await ask('删除这个阅读现场？','仅删除保存的布局，不影响论文、笔记和当前标签。','删除',true))return;
          try{await send({op:'delete',id:x.id,rev:x.rev,confirm:x.id});reset();await render();}
          catch(e){error.textContent=e.message;}
        };
      }
    }
    form.onsubmit=async e=>{
      e.preventDefault();if(form.inert)return;
      form.inert=true;
      try{
        if(rename)await send({op:'rename',title:input.value,id:rename.id,rev:rename.rev});
        else{
          const layout=StudioTabs.layout();
          if(!layout.tabs.length)throw Error('请先打开文献再保存。');
          await send({op:'save',title:input.value,stamp:stamp(),layout});
        }
        reset();await render();error.textContent='已保存';
      }catch(err){error.textContent=err.message;}
      finally{form.inert=false;}
    };
    render().catch(err=>error.textContent=err.message);
  }
  function controls(){
    const header=$('header',modal);
    if(!$('[data-scenes]',header)){
      const b=document.createElement('button');b.className='plain sc-action';b.dataset.scenes='';
      b.title='保存或恢复阅读现场';b.setAttribute('aria-label','阅读现场');
      b.innerHTML=icon('scenes')+'<span>现场</span>';
      $('#close',header).before(b);b.onclick=manage;
    }
    update();
  }
  return {scope,valid,hydrate,capture,decorate,auto,write,controls,wire,point,travel,manage,update};
})();
