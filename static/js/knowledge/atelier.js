'use strict';
const Atelier=(()=>{
  const controls=['.br-list','.br-body','#rows .table-wrap','.rs-list','.fb-dirs','.fb-files'];
  const cache=new Map();
  const path=(v,f)=>state.epoch+'.'+v+'.'+f;
  const shelf=v=>['library','search'].includes(v);
  let lower,closed=false;
  function section(){
    const important=!!$('#reading-group .active,#notebooks .active,#overview .active,#lab .active');
    lower.setAttribute('aria-expanded',String(important||!closed));
    lower.classList.toggle('at-current',important);
    $('#favorites')?.setAttribute('title','我的收藏');
  }
  function remember(){
    if(!state)return;
    const saved={top:scrollY,y:controls.map(k=>$(k)?.scrollTop||0),page:0,fields:[]};
    if(shelf(view)){
      saved.filters={...filters};saved.page=listPage;saved.id=Browse.current();
    }else if(['inbox','later','continue','notelist','study','review','methods','topics','clips','lexicon','meeting'].includes(view)){
      for(const el of $$('#page input[type=search][id],#page select[id]')){
        if(!el.closest('form,.ql-container,.editor,[data-paper]')&&/search|filter|query|depth|lookup|rs-mode|ib-q|find|sort|scope/i.test(el.id))
          saved.fields.push([el.id,el.value]);
      }
    }
    const key=path(view,folder);
    cache.set(key,saved);
    if(shelf(view))try{sessionStorage.setItem('at.'+key,JSON.stringify(saved));}catch{}
  }
  function change(v,f){
    remember();
    const key=path(v,f);
    let saved=cache.get(key);
    if(shelf(v)){
      if(!saved)try{saved=JSON.parse(sessionStorage.getItem('at.'+key)||'null');}catch{}
      Browse.restore(saved?.id);
    }
    return saved;
  }
  function returnTo(saved){
    if(!saved)return;
    const tag=path(view,folder);
    let done=false;
    const restore=()=>{
      if(done||tag!==path(view,folder))return;
      done=true;
      for(const [id,val] of saved.fields||[]){
        const el=document.getElementById(id);
        if(!el||!page.contains(el)||el.value===val||!el.matches('input[type=search],select'))continue;
        if(el.matches('select')&&![...el.options].some(o=>o.value===val))continue;
        el.value=val;
        el.dispatchEvent(new Event(el.matches('select')?'change':'input',{bubbles:true}));
      }
      if(saved.top)window.scrollTo(0,saved.top);
      controls.forEach((k,i)=>{if($(k)&&saved.y?.[i])$(k).scrollTop=saved.y[i];});
    };
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(saved.fields?.length&&!saved.fields.every(([id])=>document.getElementById(id)))setTimeout(restore,230);
      else restore();
    }));
  }
  function resize(){
    const root=document.documentElement,grip=$('#at-resize');
    const set=(n,persist=true)=>{
      const limit=Math.max(208,Math.min(392,Math.round(innerWidth*.32)));
      if(n)n=Math.max(208,Math.min(limit,Math.round(n)));
      if(n)root.style.setProperty('--at-width',n+'px');
      else root.style.removeProperty('--at-width');
      if(persist)localStorage.setItem('reader.sidebar.width',String(n));
      grip.setAttribute('aria-valuenow',String(n||$('#reading-rail').offsetWidth));
      grip.setAttribute('aria-valuemin','208');grip.setAttribute('aria-valuemax',String(limit));
    };
    const sync=()=>set(Number(localStorage.getItem('reader.sidebar.width'))||0,false);
    sync();window.addEventListener('resize',sync);
    grip.onpointerdown=e=>{if(!e.button){grip.setPointerCapture(e.pointerId);e.preventDefault();}};
    grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId))set(e.clientX);};
    grip.ondblclick=()=>set(0);
    grip.onkeydown=e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();set($('#reading-rail').offsetWidth+(e.key==='ArrowLeft'?-10:10));}
      if(e.key==='Home')set(0);
    };
  }
  function context(e){
    const row=e.target.closest('[data-shelf-row]');
    if(!row||!page.contains(row)||row.closest('.sh-selecting')||e.target.closest('input,textarea,[contenteditable]')||window.getSelection()?.toString())return;
    const id=+row.dataset.shelfRow,r=record(id);
    if(!r)return;
    e.preventDefault();
    $('#at-context')?.remove();
    const pop=document.createElement('div');
    pop.id='at-context';pop.setAttribute('popover','auto');
    function add(label,glyph,run){
      const b=document.createElement('button');b.className='plain';b.innerHTML=icon(glyph)+label;
      pop.append(b);b.onclick=()=>{pop.hidePopover();run();};
    }
    if(r.pdf){
      add('打开阅读器','read',()=>openDesk(id));
      add('快速预览','doc',()=>Browse.quick(r,shown));
      if(r.files.length)add('正文与附件','pair',()=>openSupplement(id));
    }
    add('文献详情','journal',()=>detail(id));
    add('编辑文献','edit',()=>edit(id));
    if(r.pdf){
      add('图表浏览','atlas',()=>Atlas.open(id));
      add('版本差异','copy',()=>VersionDiff.open(id));
      add('定位文件','folder',()=>FileBridge.locate(id));
    }
    document.body.append(pop);pop.ontoggle=()=>{if(!pop.matches(':popover-open'))pop.remove();};
    pop.showPopover();
    pop.style.left=Math.max(5,Math.min(innerWidth-pop.offsetWidth-6,e.clientX))+'px';
    pop.style.top=Math.max(5,Math.min(innerHeight-pop.offsetHeight-6,e.clientY))+'px';
  }
  function mount(){
    Immersion.apply();resize();
    lower=$('#at-separate');closed=localStorage.getItem('reader.tools.hidden')==='1';
    lower.onclick=()=>{
      if(document.body.classList.contains('collapsed'))$('#hide-rail').click();
      closed=lower.getAttribute('aria-expanded')==='true';
      localStorage.setItem('reader.tools.hidden',closed?'1':'0');
      lower.setAttribute('aria-expanded',String(!closed));
    };
    section();page.addEventListener('contextmenu',context);
    window.addEventListener('pagehide',remember);
  }
  return {mount,change,returnTo,section};
})();
