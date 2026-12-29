'use strict';
const Reading=(()=>{
  let filter='recent',order='all',limit=30;
  const flags=id=>state.reading.flags[id]||{};
  const key=digest=>'bookmark.'+state.epoch+'.'+digest;
  function hydrate(){
    for(const r of state.records)for(const f of [r,...r.files]){
      if(!f.digest)continue;
      const map=state.reading.files;
      let saved;
      try{saved=JSON.parse(localStorage.getItem(key(f.digest)));}catch{}
      if(saved?.tick>(map[f.digest]?.tick||0)){
        map[f.digest]=saved;state.positions[f.digest]=saved.page;
        save(saved);
      }
      tick=Math.max(tick,map[f.digest]?.tick||0);
    }
    sidebar();
  }
  function progress(f){
    const p=state?.reading?.files[f?.digest]||{};
    const total=+p.total||0,n=+p.page||0;
    const id=f?.parent_id||f?.id,flag=flags(id);
    return {...p,page:n,total,percent:total?Math.min(100,Math.round(100*n/total)):0,tick:p.tick||0,
      queued:!!flag.queued,depth:flag.depth??(f.status==='精读'?'精读':'')};
  }
  function anchor(f){
    const p=progress(f);
    return p.page?{digest:f.digest,page:p.page,dy:p.dy,dx:p.dx,zoom:p.zoom,prefs:p.prefs}:null;
  }
  function save(pos){
    api('position',{...pos,epoch:state.epoch},false,true).catch(()=>warn('阅读位置暂存于本机窗口，将在下次打开时重试。'));
  }
  function remember(pos,total){
    if(!pos?.digest||pos.dy==null||!total)return;
    const item={...pos,total,tick:stamp()};
    state.reading.files[pos.digest]=item;state.positions[pos.digest]=pos.page;
    try{localStorage.setItem(key(pos.digest),JSON.stringify(item));}catch{}
    save(item);
  }
  function queueButton(r){
    const yes=!!flags(r.id).queued,title=yes?'移出稍后阅读':'稍后阅读';
    return `<button type="button" class="plain reading-later" data-read-later="${r.id}" aria-label="${title}" title="${title}" aria-pressed="${yes}">${icon('later')}</button>`;
  }
  function sidebar(){
    const node=$('[data-view=later]');if(!node)return;
    const count=state.records.filter(r=>flags(r.id).queued).length;
    const badge=$('small',node)||node.appendChild(document.createElement('small'));
    badge.textContent=count||'';badge.hidden=!count;
  }
  async function set(id,values){
    const updated=await api('reading/'+id,{epoch:state.epoch,tick:stamp(),...values});
    reflect(id,updated);
    if('queued' in values)toast(updated.queued?'已加入稍后阅读':'已移出稍后阅读');
    if(!modal.open)refresh();
  }
  function reflect(id,updated){
    state.reading.flags[id]=updated;
    LinkDesk.refresh();
    for(const b of $$('[data-read-later="'+id+'"]'))b.outerHTML=queueButton(record(id));
    sidebar();
  }
  document.addEventListener('click',async e=>{
    const btn=e.target.closest('[data-read-later]');if(!btn)return;
    e.stopImmediatePropagation();e.preventDefault();
    const id=Number(btn.dataset.readLater);btn.disabled=true;
    try{await set(id,{queued:!flags(id).queued});}finally{btn.disabled=false;}
  },true);
  function last(r){
    const file=[r,...r.files].sort((a,b)=>progress(b).tick-progress(a).tick)[0];
    return {r,file,p:progress(file)};
  }
  function phase(r){
    if(r.read_date||['已读','精读'].includes(r.status))return '已完成';
    const depth=flags(r.id).depth;
    if(depth)return depth==='精读'?'正在精读':'初步浏览';
    const files=[r,...r.files],stats=files.map(f=>state.reading.activity?.[f.digest]||{});
    if(stats.some(x=>x.marks||x.days>=2))return '正在精读';
    if(r.status==='在读'||files.some(f=>progress(f).tick)||stats.some(x=>x.days||x.seconds))return '初步浏览';
    return '未打开';
  }
  const label={recent:'最近阅读',stops:'有断点',new:'最近添加',unread:'未打开',browse:'初步浏览',deep:'正在精读',done:'已完成'};
  function render(viewName){
    const later=viewName==='later';
    heading(later?'稍后阅读':'继续阅读',later?'按加入队列的时间排列':'批注或跨日回读提示精读，可手动选粗读或精读。仅确认后计入已读。',
      `${later?'':'<button id="rs-scenes">'+icon('scenes')+'阅读现场</button>'}<button id="pn-collection">重要页面</button><button id="rs-tabs">${icon('read')}阅读标签</button><button class="primary" id="rs-library">${icon('library')}文献总表</button>`);
    page.innerHTML=`<div class="rs-toolbar">${later?'':`<div class="rs-modes">${Object.entries(label).map(([k,name])=>`<button data-rs-mode="${k}" aria-pressed="${k===filter}">${name}</button>`).join('')}</div>`}
      <select id="rs-depth" aria-label="阅读方式"><option value="all">全部阅读方式</option><option>粗读</option><option>精读</option></select></div>
      <div class="panel" id="rs-list"></div>`;
    $('#pn-collection').onclick=()=>Switcher.pages();
    $('#rs-library').onclick=()=>go('library');
    if(!later)$('#rs-scenes').onclick=Scenes.manage;
    $('#rs-tabs').onclick=()=>StudioTabs.pickTab();
    for(const b of $$('[data-rs-mode]'))b.onclick=()=>{filter=b.dataset.rsMode;limit=30;render(viewName);};
    const selector=$('#rs-depth');selector.value=order;
    selector.onchange=()=>{order=selector.value;limit=30;draw();};
    const list=$('#rs-list');
    function draw(){
      const now=state.records.map(last).filter(({r,p})=>{
        if(order!=='all'&&progress(r).depth!==order)return false;
        if(later)return flags(r.id).queued;
        if(filter==='stops')return ReadingStop.items(r.id).length;
        if(filter==='recent')return !!p.tick;
        if(filter!=='new')return phase(r)===label[filter];
        return true;
      });
      if(later)now.sort((a,b)=>flags(b.r.id).added-flags(a.r.id).added);
      else if(filter==='stops')now.sort((a,b)=>ReadingStop.items(b.r.id)[0].stamp.localeCompare(ReadingStop.items(a.r.id)[0].stamp));
      else if(['recent','browse','deep'].includes(filter))now.sort((a,b)=>b.p.tick-a.p.tick);
      else if(filter==='done')now.sort((a,b)=>b.r.read_date.localeCompare(a.r.read_date));
      list.innerHTML=now.slice(0,limit).map(({r,file,p})=>{
        const name=r.alias||r.title,dep=progress(r).depth;
        const kind=file.id===r.id?'正文':file.edition_name||file.kind||'附件';
        const location=p.page?`${esc(kind)} · 第 ${p.page}${p.total?' / '+p.total:''} 页`:r.pdf?'未开始':'无 PDF';
        const readTime=p.tick?new Date(p.tick/1000).toLocaleDateString('zh-CN',{month:'short',day:'numeric'}):'';
        return `<article data-rs-card="${r.id}">
          <div class="rs-main"><div class="rs-kicker"><b>${code(r.id)}</b>${esc(r.journal||r.category)} · ${phase(r)}</div>
           <button class="plain rs-title" data-resume-paper="${r.id}">${esc(name)}</button>
           ${name!==r.title?`<div class="rs-original">${esc(r.title)}</div>`:''}
           <div class="rs-progress">${p.total?`<progress max="100" value="${p.percent}"></progress> <b>${p.percent}%</b>`:''}${location}${readTime?'　·　'+esc(readTime):''}</div>${ReadingStop.links(r.id)}</div>
          <div class="rs-actions"><select data-rs-type="${r.id}" aria-label="${code(r.id)} 阅读方式">${options(['粗读','精读'],dep,'自动判断')}</select>
            ${queueButton(r)}
            <button class="plain" data-record="${r.id}" title="查看文献详情">${icon('doc')}</button>
            ${r.read_date?'':`<button data-rs-read="${r.id}" title="${hasDraft(r.id)?'先继续编辑草稿':'确认计入今日已读'}">${hasDraft(r.id)?'继续编辑':'标为已读'}</button>`}</div>
        </article>`;
      }).join('')||`<div class="empty">${later?'点击文献旁的书签即可加入稍后阅读。':'暂无符合条件的文献。'}</div>`;
      if(now.length>limit)list.insertAdjacentHTML('beforeend','<button id="rs-more" class="plain">继续显示</button>');
    }
    list.onchange=async e=>{
      const x=e.target;if(!x.dataset.rsType)return;
      x.disabled=true;
      try{await set(+x.dataset.rsType,{depth:x.value});}finally{x.disabled=false;}
    };
    list.onclick=async e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.id==='rs-more'){limit+=30;draw();return;}
      const k=b.dataset;
      if(k.stopPaper){ReadingStop.resume(+k.stopPaper,k.digest,k.stopSection);return;}
      if(k.resumePaper){
        const r=record(k.resumePaper),{file}=last(r);
        if(file.pdf)openDesk(r.id,anchor(file));else detail(r.id);
      }
      if(k.rsRead){
        const r=record(k.rsRead);
        if(hasDraft(r.id)){edit(r.id);return;}
        if(!await ask('记为今日已读？',r.alias||r.title,'确认已读'))return;
        replaceRecord(await api('reading-finish/'+r.id,{epoch:state.epoch,version:r.version}));
        draw();toast('已计入今日阅读记录');
      }
    };
    draw();
  }
  function refresh(){if(['continue','later'].includes(view))render(view);}
  modalReady();
  function modalReady(){
    document.getElementById('modal').addEventListener('close',()=>{
      if(!document.getElementById('modal').open){
        refresh();
        api('reading-activity').then(res=>{
          if(res.epoch!==state.epoch)return;
          state.reading.activity=res.activity;
          if(!modal.open&&['continue','later'].includes(view))refresh();
        }).catch(()=>{});
      }
    });
  }
  return {phase,progress,anchor,hydrate,queueButton,remember,render,last,set,reflect};
})();


function splitReading(r,initial){Panes.mount(r,initial);}
