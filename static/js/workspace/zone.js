'use strict';
const ReadingZone=(()=>{
  const groups={
    'nav':['edit','continue','library','inbox','later'],
    'class-tools':['search'],
    'reading-tools':['notelist','study','review','footprints'],
    'knowledge-tools':['methods','topics','simlab','clips','lexicon'],
    'overview':['meeting','stats'],
    'research-tools':['manuscript','resources','evidence','network','duplicates','backup'],
    'discovery':['online','follow']
  };
  const aliases={edit:'今日阅读',library:'全部文献'};
  function mount(){
    for(const [id,items] of Object.entries(groups)){
      const nav=$('#'+id);
      nav.innerHTML=items.map(k=>`<button data-view="${k}">${icon(k==='notelist'?'journal':k)}${aliases[k]||views[k]}</button>`).join('');
      for(const b of $$('[data-view]',nav))b.onclick=()=>go(b.dataset.view);
    }
    $('[data-view=review]').insertAdjacentHTML('beforebegin',`<button id="zone-gallery">${icon('atlas')}图表收藏</button>`);
    $('#zone-gallery').onclick=()=>{if(state)showFigureGallery();};
    for(const el of $$('.rail-scroll>details')){
      const key=el.id==='projects'?'project-open':'zone.'+el.id;
      const saved=localStorage.getItem(key);
      if(saved!=null)el.open=saved==='1';
      el.ontoggle=()=>localStorage.setItem(key,el.open?'1':'0');
    }
    const button=$('#zone-settings'),menu=$('#zone-options');
    button.insertAdjacentHTML('afterbegin',icon('adjust'));
    menu.onbeforetoggle=e=>{
      if(e.newState!=='open')return;
      const rect=button.getBoundingClientRect();
      menu.style.left=Math.max(8,Math.min(rect.right-215,innerWidth-228))+'px';
      menu.style.top=rect.top<180?rect.bottom+6+'px':'auto';
      menu.style.bottom=rect.top<180?'auto':innerHeight-rect.top+6+'px';
    };
    $('#zone-font').onclick=()=>{menu.hidePopover();Comfort.menu($('#typography'));};
    $('#zone-net').onclick=()=>menu.hidePopover();
    modal.addEventListener('close',()=>{if(state&&!modal.open&&view==='edit')recent();});
  }
  let activeGroup;
  function active(){
    const nav=$('.rail-scroll [data-view].active, .rail-scroll [data-scope].active, .rail-scroll [data-folder-key].active');
    const group=nav?.closest('details');
    if(group&&group!==activeGroup)group.open=true;
    activeGroup=group;
    for(const b of $$('#reading-rail .active, #reading-rail [aria-current]')){
      if(b.classList.contains('active'))b.setAttribute('aria-current','page');
      else b.removeAttribute('aria-current');
    }
    $('#hide-rail').setAttribute('aria-label','收起或展开侧栏');
    $('#hide-rail').setAttribute('aria-controls','reading-rail');
  }
  async function notebook(){
    const pending=showClips(),root=$('#clips-container');
    heading('阅读笔记','按文献和项目回看已保存的各栏笔记与阅读模板。');
    await pending;
    if(view!=='notelist'||!root?.isConnected)return;
    const filter=$('#clip-kind',root);
    filter.value='阅读笔记';filter.hidden=true;
    filter.dispatchEvent(new Event('input',{bubbles:true}));
    if(!$('.clip-card',root)&&!$('#clip-filters input',root).value){
      $('#clip-cards',root).innerHTML='<div class="panel empty">保存阅读笔记后，可在这里按内容、别名或标题查找。</div>';
    }
  }
  // Keep only a field identifier. Previews read the active in-memory record or draft.
  const key=id=>'zone.field.'+state.epoch+'.'+id;
  function trackField(id,input){
    const selected=input.dataset.templateKey?'t:'+input.dataset.templateKey:input.name;
    if(!selected||!notes.includes(selected)&&!selected.startsWith('t:'))return;
    try{localStorage.setItem(key(id),selected);}catch{}
  }
  function preview(r){
    const current={...r,...state.drafts[r.id]?.data};
    const vals=Object.fromEntries(notes.map(k=>[k,current[k]]));
    for(const [k,v] of Object.entries(current.template?.fields||{}))vals['t:'+k]=v;
    const name=localStorage.getItem(key(r.id));
    const line=vals[name]?.trim()||Object.values(vals).reverse().find(x=>x?.trim());
    return line?line.trim().replace(/\s+/g,' ').slice(0,100):current.images?.length?'已保存 '+current.images.length+' 张笔记图片':'暂无笔记';
  }
  function recent(){
    const root=$('#zone-recent');
    if(!root)return;
    const picks=state.records.map(Reading.last).filter(o=>o.p.tick&&o.file.pdf).sort((a,b)=>b.p.tick-a.p.tick).slice(0,3);
    root.hidden=!picks.length;
    if(root.hidden)return;
    root.open=localStorage.getItem('zone.recent')!=='0';
    root.ontoggle=()=>localStorage.setItem('zone.recent',root.open?'1':'0');
    root.innerHTML=`<summary>最近阅读 ${icon('down')}</summary><div class="zone-cards">${picks.map(({r,file,p},i)=>{
      const title=r.alias||r.title;
      const kind=file.id===r.id?'正文':file.edition_name||file.kind||'附件';
      const when=new Date(p.tick/1000).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'});
      const loc=esc(kind)+' · 第 '+p.page+(p.total?' / '+p.total:'')+' 页';
      return `<button class="panel zone-card" data-zone-card="${i}" title="${esc(title+(r.title!==title?'\n'+r.title:''))}">
        <span class="zone-meta"><b>${code(r.id)}</b>${esc(when)}<span>${r.files.length} 个附件</span></span>
        <strong>${esc(title)}</strong>
        <span class="zone-preview">${icon('journal')}<span>${hasDraft(r.id)?'草稿 · ':''}${esc(preview(r))}</span></span>
        <span class="zone-place"><span>${loc}</span>${p.total?`<b>${p.percent}%</b>`:''}</span>
        ${p.total?`<progress value="${p.page}" max="${p.total}" aria-label="阅读位置"></progress>`:''}
      </button>`;
    }).join('')}</div>`;
    for(const card of $$('[data-zone-card]',root)){
      card.onclick=()=>{
        const {r,file}=picks[+card.dataset.zoneCard];
        openDesk(r.id,Reading.anchor(file));
      };
    }
  }
  return {mount,active,trackField,notebook,recent};
})();
