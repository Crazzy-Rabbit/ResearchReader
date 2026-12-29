'use strict';
// Only identifiers and view preferences are kept here. Notes are saved by the editor.
const StudioTabs=(()=>{
  const modal=document.getElementById('modal');
  let tabs=[],current='',recent=[],closed=[],epoch='',entering=false;
  let signature='',editions=0,spaceId='',spaceName='',members=[];
  const itineraries=new WeakMap();
  const storageKey=()=> 'reading.room.'+epoch;
  const opened=()=>modal.open&&modal.classList.contains('desk')&&!!$('.workspace',modal);
  const selected=()=>tabs.find(t=>t.key===current);
  const usable=t=>!!record(t.id)?.pdf&&(!t.other||record(t.other)?.pdf)&&(t.mode!=='supp'||record(t.id).files.length);
  function title(t){
    const r=record(t.id);
    return t.mode==='pair'?code(t.id)+' / '+code(t.other):
      (t.mode==='supp'?'附件 · ':'')+(r?.alias||r?.title||code(t.id));
  }
  function save(active=opened()){
    if(!epoch)return;
    const data={tabs,current,recent,active,closed,space:spaceId,spaceName,members};
    const sig=JSON.stringify(data);
    if(sig===signature)return;
    signature=sig;editions++;
    data.stamp=stamp();
    Scenes.auto(data);
    try{localStorage.setItem(storageKey(),JSON.stringify(data));}
    catch{warn('本机窗口的缓存空间不足，阅读位置可能无法恢复。');}
  }
  function snapshot(){
    const t=selected();
    if(entering||!t||!opened()||modal.dataset.tab!==t.key)return;
    const editor=$('#desk-editor',modal);
    if(editor&&!modal.classList.contains('focus-paper'))t.noteTop=editor.scrollTop;
    Scenes.capture(t);
    t.analyzing=!!$('.depth-pane:not([hidden])',modal);
    t.card=$('.depth-pane',modal)?.dataset.card;
    t.focus=modal.classList.contains('focus-paper');
    t.notesOpen=!!$('.pair-notes',modal)?.open;
    t.portion=$('.workspace',modal).style.getPropertyValue('--portion');
    t.split=!!$('.split-copy',modal);
    t.regions=$('.reading-stack',modal)?.dataset.regions||'';
    t.linked=!!$('.workspace',modal)?.linked;
    t.splitRatio=$('.reading-stack',modal)?.style.getPropertyValue('--top-space');
    t.sources=$$('.reader',modal).map((pane,i)=>pane.snapshot?.()||t.sources?.[i]||null);
    if(t.mode==='supp')t.supplements=$('.workspace',modal).captureSupplements?.();
  }
  async function hydrate(){
    const fresh=!epoch;
    if(epoch===state.epoch)return;
    const version=editions,id=state.epoch;
    epoch=id;signature='';let saved={};
    try{saved=JSON.parse(localStorage.getItem(storageKey()))||{};}catch{}
    saved=await Scenes.hydrate(epoch,saved);
    if(version!==editions||id!==epoch)return;
    members=saved.members||[];spaceId=saved.space||'';spaceName=saved.spaceName||'';Scenes.scope(spaceId);
    closed=(saved.closed||[]).filter(usable);
    tabs=(saved.tabs||[]).filter(usable);recent=[...new Set([...(saved.recent||[]),...(state.recent||[])])].filter(id=>record(id)?.pdf).slice(0,25);
    current=saved.current||'';
    if(!selected())current=tabs[0]?.key||'';
    if(fresh&&saved.active&&selected())setTimeout(()=>{if(!modal.open)show(selected());},0);
  }
  function refresh(){
    tabs.splice(0,tabs.length,...tabs.filter(usable));
    recent=recent.filter(id=>record(id)?.pdf);
    if(!selected())current=tabs.at(-1)?.key||'';
    const target=$('#reading-resume');
    if(!target)return;
    const t=selected(),id=t?.id||recent[0];
    target.hidden=!id;
    if(!id)return;
    target.innerHTML=`<button class="resume-last" title="${esc(t?title(t):record(id).title)}">${icon('read')}继续阅读<span>${code(id)}</span></button>
     <button class="resume-more" title="最近阅读与打开的标签" aria-label="查看最近阅读">${icon('down')}</button>`;
    $('.resume-last',target).onclick=()=>t?show(t):openDesk(id);
    $('.resume-more',target).onclick=()=>pickTab();
  }
  function leave(){
    snapshot();
    if(!entering){save(false);refresh();}
  }
  function open(mode,id,other=null,sources=[]){
    id=Number(id);other=other?Number(other):null;
    const key=mode+':'+id+(other?':'+other:'');
    const t=tabs.find(item=>item.key===key)||{key,mode,id,other,sources:[]};
    if(!usable(t)){toast('未找到对应的 PDF，请确认正文和附件是否齐全。');return;}
    show(t,sources);
  }
  const citeFrom=new Map();
  function cited(id,other,left,right=null){
    if(blocked()||id===other)return;
    const prev=opened()?selected():null,key='pair:'+id+':'+other;
    if(prev?.key!==key)citeFrom.set(key,{origin:prev?.key||'single:'+id,existing:tabs.some(t=>t.key===key)});
    open('pair',id,other,[left,right]);
  }
  function result(id,source,previous,other=null,right=null,resume=Passages.resume){
    if(blocked())return null;
    const old=selected(),mode=other?'pair':'single',key=other?'pair:'+id+':'+other:'single:'+id;
    const reused=tabs.find(t=>t.key===key);
    const fromQueue=opened()&&previous===old&&!old?.pin;
    const t=reused||{key,mode,id,other,sources:[]};
    if(!usable(t))return null;
    show(t,other?[source,right]:[source]);
    itineraries.set(t,resume);
    if(fromQueue&&t!==old&&old){
      const i=tabs.indexOf(old);
      if(i>=0){tabs.splice(i,1);draw();refresh();save(true);}
    }
    return {tab:t,owned:(!reused||(fromQueue&&t===old))?t:null};
  }
  function blocked(){return !!$('[data-pasting],form[inert]',modal);}
  function show(t,sources=[],restoring=false){
    if(!t||blocked())return;
    if(!restoring){
      snapshot();
      if(!entering&&selected()&&(selected().key!==t.key||sources.some(Boolean)))Scenes.point(selected());
    }
    closed=closed.filter(x=>x.key!==t.key);
    if(!tabs.includes(t))tabs.push(t);
    const wasFull=restoring||!opened()?!!t.expanded:modal.classList.contains('expanded');
    if(opened())$('.workspace',modal).release?.(wasFull);
    current=t.key;
    recent=[...new Set([t.id,t.other,...recent].filter(Boolean))].slice(0,25);
    const docs=[record(t.id),record(t.other||t.id),record(t.id),record(t.id)];
    const src=docs.map((r,i)=>{
      const item=sources[i]||t.sources?.[i];
      if(!item||!r)return null;
      return item.digest&&![r,...r.files].some(f=>f.digest===item.digest)?null:item;
    });
    entering=true;
    try{
      if(t.mode==='pair')renderPair(t.id,t.other,src[0],src[1]);
      else if(t.mode==='supp')renderSupplement(t.id,src[1]?.digest||'',src[0],src[1],t.linked,t.supplements);
      else renderSingle(t.id,src[0],t.split?{position:src[1],positions:src,regions:t.regions,ratio:t.splitRatio}:null);
    }finally{entering=false;}
    modal.dataset.tab=t.key;
    const side=$('.depth-pane',modal);
    if(side&&(sources[0]?.analysis||t.analyzing)){
      side.dataset.card=sources[0]?.analysis||t.card||'';
      $('[data-mb-tab="analysis"]',modal)?.click();
    }
    if(t.portion&&/^\d+(?:\.\d+)?%$/.test(t.portion))$('.workspace',modal).style.setProperty('--portion',t.portion);
    if(t.focus&&!sources[0])$('[data-focus-paper]',modal)?.click();
    const area=$('#desk-editor',modal);
    if(area)area.scrollTop=t.noteTop||0;
    const pair=$('.pair-notes',modal);if(pair)pair.open=!!t.notesOpen;
    if(wasFull)modal.resumeFull?.();
    draw();
    if(t.mode==='pair'&&citeFrom.has(t.key)){
      const back=document.createElement('button');
      back.className='plain rp-return';back.textContent='↩ 返回原文';
      $('.pair-title',modal).append(back);
      back.onclick=()=>{
        if(blocked())return;
        const address=citeFrom.get(t.key);
        const target=tabs.find(u=>u.key===address?.origin);
        if(target)show(target);else open('single',t.id,null,[src[0]]);
        if(current!==t.key&&!t.pin&&!address?.existing)remove(t.key);
        citeFrom.delete(t.key);
      };
    }
    Scenes.decorate(t,$('.workspace',modal));
    t.sources=$$('.workspace .reader',modal).map((pane,i)=>pane.snapshot?.()||src[i]||null);
    if(t.mode==='supp')t.supplements=$('.workspace',modal).captureSupplements?.();
    refresh();save(true);
    if(!sources.some(Boolean))itineraries.get(t)?.(t);
    else itineraries.delete(t);
    const space=$('.workspace',modal);
    let timer;
    const changed=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(space.isConnected)persist();},220);};
    space.addEventListener('scroll',changed,true);
    space.addEventListener('pointerup',changed);
    space.addEventListener('toggle',changed,true);
    space.addEventListener('change',changed);
    space.addEventListener('locationchange',changed);
    $('header',modal).addEventListener('click',changed);
    $('.pair-notes',modal)?.addEventListener('toggle',changed);
    space.addEventListener('readerclose',()=>clearTimeout(timer),{once:true});
  }
  function remove(key){
    if(blocked())return;
    const n=tabs.findIndex(t=>t.key===key);if(n<0)return;
    const active=current===key;
    if(tabs[n].pin)return;
    snapshot();
    closed=[tabs[n],...closed.filter(item=>item.key!==key)].slice(0,12);
    tabs.splice(n,1);
    if(!tabs.length){current='';modal.close();save(false);refresh();return;}
    if(active)show(tabs[Math.min(n,tabs.length-1)]);
    else{draw();refresh();save();}
  }
  function reopen(){
    if(blocked())return;
    closed=closed.filter(usable);
    if(closed.length)show(closed[0]);
    else toast('没有可恢复的标签');
  }
  function draw(){
    const header=$('header',modal);
    let strip=$('.tabline',header);
    if(!strip){
      $('h2',header).hidden=true;
      strip=document.createElement('div');strip.className='tabline';header.prepend(strip);
    }
    TabGroups.arrange(tabs);
    strip.innerHTML=`<div class="paper-tabs" role="tablist" aria-label="阅读标签">
      ${tabs.map((t,i)=>`<div class="paper-tab ${t.key===current?'active':''}"><button role="tab" aria-selected="${t.key===current}" data-paper-tab="${i}" title="${esc(title(t)+'\n'+record(t.id).title)}">
      ${t.mode==='single'?'<b>'+code(t.id)+'</b>':icon('pair')}<span>${esc(title(t))}</span></button><button class="tab-close" data-tab-close="${i}" title="关闭标签" aria-label="关闭 ${code(t.id)}">${icon('close')}</button></div>`).join('')}</div>
      <button class="tab-add" id="tab-add" title="新开标签 · Alt + T" aria-label="新开标签">${icon('plus')}</button>${closed.length?`<button class="tab-add tab-reopen" title="恢复已关闭标签 · Alt + Shift + T" aria-label="恢复已关闭标签">${icon('backup')}</button>`:''}`;
    strip.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.tabClose!==undefined)remove(tabs[+b.dataset.tabClose].key);
      else if(b.id==='tab-add')pickTab();
      else if(b.classList.contains('tab-reopen'))reopen();
      else if(b.dataset.paperTab!==undefined&&tabs[+b.dataset.paperTab]!==selected())show(tabs[+b.dataset.paperTab]);
    };
    const list=$('.paper-tabs',strip);
    Comfort.tabTools(list,tabs,draw,save,remove);
    TabGroups.wire(list,tabs,closed,draw,save);
    list.onwheel=e=>{if(!modal.classList.contains('su-vertical')&&list.scrollWidth>list.clientWidth&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();list.scrollLeft+=e.deltaY;}};
    StudioUI.strip(strip,list,spaceId,spaceName,tabs);
    const active=$('.paper-tab.active:not([hidden])',strip);
    if(active){
      const rail=active.closest('.fo-rail');
      active.style.scrollMarginLeft=(rail?.firstElementChild.offsetWidth||0)+6+'px';
      active.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    const t=selected(),r=record(t.id);
    if(t.mode==='single'&&r.files.length&&!$('[data-supp-compare]',header)){
      const btn=document.createElement('button');btn.className='plain';btn.dataset.suppCompare='';btn.title='正文与附件并排阅读';
      btn.innerHTML=icon('pair')+'正文与附件';
      header.insertBefore(btn,$('[data-focus-paper]',header));
      btn.onclick=()=>{
        const p=$('.reader',modal).snapshot?.();
        if(p?.digest&&p.digest!==r.digest)openSupplement(t.id,p.digest,null,p);
        else openSupplement(t.id,'',p);
      };
    }
    Study.tools(header,t,r);
    Scenes.controls();
    Polish.header(header);
    const close=$('#close',header);
    ReadingStop.shortcut(close);
    close.title='返回文献库，保留标签';close.setAttribute('aria-label',close.title);
    close.innerHTML=icon('return')+'返回';close.onclick=()=>{if(!blocked()){leave();modal.close();}};
  }
  function pickTab(){
    if(blocked())return;
    const box=document.createElement('dialog');box.className='reader-picker';
    box.innerHTML=`<header><h2>打开文献</h2><button class="plain" aria-label="关闭">${icon('close')}</button></header>
      <input type="search" id="tab-search" placeholder="搜索编号、别名、标题或期刊" autocomplete="off"><div class="tab-options"></div>`;
    document.body.append(box);const input=$('input',box),list=$('.tab-options',box);
    const choice=(r,title,attrs)=>`<button ${attrs}><b>${code(r.id)}</b><span>${esc(title)}</span>${icon('arrow')}</button>`;
    function paint(){
      const q=input.value.trim().toLowerCase();
      const papers=state.records.filter(r=>r.pdf&&(nameMatches(r,q)||[code(r.id),r.journal].join(' ').toLowerCase().includes(q)));
      const show=r=>choice(r,r.alias||r.title,'data-open-id="'+r.id+'"');
      list.innerHTML=(!q&&closed.some(usable)?'<button class="recover-closed" data-recover-tab>'+icon('backup')+'恢复最近关闭的标签</button>':'')+(!q&&tabs.length?'<h3>已打开</h3>'+tabs.map((t,i)=>choice(record(t.id),title(t),'data-open-tab="'+i+'"')).join(''):'')+
        (!q&&recent.length?'<h3>最近阅读</h3>'+recent.map(id=>record(id)).filter(Boolean).map(show).join(''):'')+
        '<h3>'+(q?'匹配结果':'全部 PDF')+'</h3>'+(papers.map(show).join('')||'<p class="empty">未找到匹配的 PDF</p>');
      list.scrollTop=0;
    }
    list.onclick=e=>{const b=e.target.closest('button');if(!b)return;
      box.close();if(b.hasAttribute('data-recover-tab'))reopen();else if(b.dataset.openId)openDesk(+b.dataset.openId);else show(tabs[+b.dataset.openTab]);};
    $('header button',box).onclick=()=>box.close();box.onclose=()=>box.remove();
    input.oninput=paint;input.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter')$('button',list)?.click();};
    box.showModal();paint();input.focus();
  }
  document.addEventListener('keydown',e=>{
    if(!e.altKey||e.isComposing||!epoch)return;
    if(e.shiftKey&&e.key.toLowerCase()==='t'&&(!modal.open||opened())&&!$('dialog[open]:not(#modal)')){e.preventDefault();reopen();return;}
    if(!opened()||$$('dialog[open]').length!==1)return;
    if(!e.shiftKey&&e.key.toLowerCase()==='t'){e.preventDefault();pickTab();}
    else if(/^[1-9]$/.test(e.key)&&tabs[+e.key-1]){e.preventDefault();show(tabs[+e.key-1]);}
  });
  function persist(){if(opened()){snapshot();save(true);}}
  function capture(){snapshot();return selected();}
  function layout(){snapshot();return {tabs,current,active:opened()};}
  function visit(entry,restoreLayout=false){
    if(blocked())return;
    const target=structuredClone(entry);
    const panes=$$('.workspace .reader',modal);
    if(!restoreLayout&&opened()&&target.key===current&&panes.length===target.sources.length&&
      (!target.split||target.regions===selected()?.regions)&&!!target.linked===!!selected()?.linked&&
      panes.every((p,i)=>p.canReturnTo?.(target.sources[i]))){
      // Returning within the same PDF must keep the note editor, selection and find results alive.
      panes.forEach((p,i)=>p.returnTo(target.sources[i]));
      $('.workspace',modal).activatePane?.(panes[target.selectedPane||0]);
      persist();
      return;
    }
    const ix=tabs.findIndex(t=>t.key===target.key);
    if(ix>=0){
      target.pin=tabs[ix].pin;
      target.group=tabs[ix].group;
      tabs[ix]=target;
    }
    show(target,[],true);
  }
  function restore(layout){
    if(blocked())return false;
    const fresh=structuredClone(layout.tabs).filter(t=>usable(t)&&Scenes.valid(t));
    if(!fresh.length)return false;
    const old=capture();if(old)Scenes.point(old);
    const extra=tabs.filter(t=>!fresh.some(x=>x.key===t.key));
    closed=[...extra,...closed].filter(t=>!fresh.some(x=>x.key===t.key)).slice(0,25);
    tabs=fresh;
    const target=tabs.find(t=>t.key===layout.current)||tabs[0];
    if(fresh.length!==layout.tabs.length)toast('已跳过缺少原件的标签');
    show(target,[],true);return true;
  }
  function park(gid){
    if(blocked())return;
    snapshot();
    tabs=tabs.filter(t=>t.group?.id!==gid);
    if(!tabs.length){current='';modal.close();save(false);refresh();}
    else if(!selected())show(tabs.at(-1),[],true);
    else{draw();refresh();save();}
  }
  async function topic(layout){
    if(blocked())return false;
    const fresh=structuredClone(layout.tabs).filter(t=>usable(t)&&Scenes.valid(t));
    if(!fresh.length){toast('没有可打开的 PDF');return false;}
    const keys=new Set(fresh.map(t=>t.key));
    if(tabs.some(t=>keys.has(t.key))&&!await ask('恢复专题的阅读位置？','重合标签会使用专题保存的分组和位置，其他标签保持打开。','恢复'))return false;
    if(blocked())return false;
    const old=capture();if(old)Scenes.point(old);
    for(const t of fresh)if(tabs.find(u=>u.key===t.key)?.pin)t.pin=true;
    tabs=[...tabs.filter(t=>!keys.has(t.key)),...fresh];
    closed=closed.filter(t=>!keys.has(t.key));
    const target=fresh.find(t=>t.key===layout.current)||fresh[0];
    show(target,[],true);
    if(fresh.length!==layout.tabs.length)toast('已跳过缺少原件的标签');
    return true;
  }
  async function switchSpace(group,reset=false){
    const to=group?.id||'';
    if(blocked())return false;
    if(to===spaceId&&!reset){
      if(selected()&&!opened())show(selected(),[],true);
      return true;
    }
    snapshot();
    const saved={tabs,current,closed,space:spaceId,spaceName,members,active:opened()};
    const data=await StudioUI.send('switch',{to,layout:saved,stamp:stamp(),reset});
    if(epoch!==state.epoch||blocked())return false;
    const incoming=data.layout;
    const next=incoming.tabs.filter(usable);
    if(!next.length&&to)throw Error('这个专题当前没有可用的 PDF。');
    if(opened())$('.workspace',modal)?.release?.(false);
    spaceId=to;members=incoming.members||[];spaceName=group?.layout.tabs[0].group.name||'';
    citeFrom.clear();Scenes.scope(spaceId);signature='';
    tabs=next;closed=(incoming.closed||[]).filter(usable);
    current=tabs.find(t=>t.key===incoming.current)?.key||tabs[0]?.key||'';
    if(!tabs.length){modal.close();save(false);refresh();return true;}
    show(selected(),[],true);
    if(next.length<incoming.tabs.length)toast('已跳过不可用的原件');
    return true;
  }
  function beforeJump(pane){
    if(entering||!opened()||!pane?.snapshot?.())return;
    const t=capture();
    if(!t)return;
    t.selectedPane=Math.max(0,$$('.workspace .reader',modal).indexOf(pane));
    Scenes.point(t);
  }
  window.addEventListener('pagehide',()=>{persist();Scenes.write(true);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)persist();});
  modal.addEventListener('cancel',()=>{if(opened())snapshot();});
  modal.addEventListener('click',e=>{if(opened()&&e.target.closest('#close'))snapshot();},true);
  modal.addEventListener('close',()=>{if(!modal.open&&epoch&&modal.classList.contains('desk')){save(false);refresh();}});
  function selectTab(key){
    const t=tabs.find(t=>t.key===key);
    if(!t||blocked())return;
    if(t.group)t.group.fold=false;
    if(current===key&&opened()){draw();save();}else show(t);
  }
  return {selectTab,switchSpace,space:()=>spaceId,park,topic,open,cited,result,leave,refresh,hydrate,persist,pickTab,capture,visit,layout,restore,beforeJump,busy:blocked};
})();
function openDesk(id,source=null){
  const r=record(id);
  if(source?.digest&&!source.solo&&r?.pdf&&r.files.some(f=>f.digest===source.digest))
    return openSupplement(id,source.digest,null,source);
  StudioTabs.open('single',id,null,[source]);
}
function openSupplement(id,rightDigest='',leftSource=null,rightSource=null){
  StudioTabs.open('supp',id,null,[leftSource,rightSource||(rightDigest?{digest:rightDigest}:null)]);
}
function compareDesk(id,id2){
  if(id2&&Number(id)===Number(id2))return openSupplement(id);
  if(id2&&record(id2)?.pdf)return StudioTabs.open('pair',id,id2);
  renderPair(id,id2);
}
