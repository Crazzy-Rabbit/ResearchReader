'use strict';
// One PDF.js instance for the right pane. Background tabs are just validated page positions.
const SupplementTabs=(()=>{
  function mount(space,pane,r,saved=[]){
    const files=r.files.filter(f=>f.pdf&&f.digest);
    if(files.length<2)return;
    const source=new Map(files.map(f=>[f.digest,f]));
    const stem=f=>(f.source||f.pdf).split('\n')[0].split(/[\\/]/).pop().replace(/\.pdf$/i,'');
    const name=f=>f.nickname||f.edition_name||f.alias||stem(f);
    const label=f=>{
      if(!files.some(other=>other!==f&&name(other)===name(f)))return name(f);
      return files.some(other=>other!==f&&stem(other)===stem(f))?name(f)+' · '+code(f.id):stem(f);
    };
    const title=$('.pair-title',pane),view=$('[data-part=paper-view]',pane);
    const memory=new Map(saved.filter(p=>p&&source.has(p.digest)).map(p=>[p.digest,p]));
    let order=[...memory.keys()],active=pane.snapshot()?.digest,closed=false;
    if(!source.has(active))return;
    if(!memory.has(active))order.push(active);
    const header=document.createElement('div');
    header.className='st-files';
    header.innerHTML=`<div class="st-files-strip" role="tablist" aria-label="已打开的补充材料"></div>
      <button class="plain" data-st-add aria-label="打开其他附件" title="打开其他附件" aria-expanded="false">${icon('plus')}</button>`;
    title.classList.add('st-enabled');
    $('span',title).after(header);
    const strip=$('.st-files-strip',header),add=$('[data-st-add]',header);
    const abort=new AbortController();
    let picker=null;
    const closePicker=()=>{
      picker?.remove();picker=null;add.setAttribute('aria-expanded','false');
    };
    const remember=()=>{
      const p=pane.snapshot?.();
      if(p?.page&&source.has(p.digest))memory.set(p.digest,p);
      return p;
    };
    space.captureSupplements=()=>{
      const p=remember();
      const keys=order.slice();
      if(p?.page&&source.has(p.digest)&&!keys.includes(p.digest))keys.push(p.digest);
      return keys.map(key=>memory.get(key)).filter(Boolean);
    };
    function reveal(){
      const b=$('.st-current',strip);
      if(!b)return;
      const bounds=strip.getBoundingClientRect(),tab=b.getBoundingClientRect();
      if(tab.left<bounds.left)strip.scrollLeft+=tab.left-bounds.left-2;
      else if(tab.right>bounds.right)strip.scrollLeft+=tab.right-bounds.right+2;
    }
    function paint(){
      strip.innerHTML=order.map(d=>{
        const title=esc(label(source.get(d))),isActive=d===active;
        return `<div class="st-item${isActive?' st-current':''}">
          <button class="plain" role="tab" data-st-tab="${d}" title="${title}" aria-selected="${isActive}" tabindex="${isActive?0:-1}">${title}</button>
          ${order.length>1?`<button class="plain" data-st-close="${d}" aria-label="关闭附件标签 ${title}" title="关闭附件标签">${icon('close')}</button>`:''}</div>`;
      }).join('');
      reveal();
    }
    function switched(){
      if(closed)return;
      const position=remember();
      if(!source.has(position?.digest)||position.digest===active)return;
      active=position.digest;
      if(!order.includes(active))order.push(active);
      pane.indicateEdition?.();
      closePicker();paint();
      space.dispatchEvent(new CustomEvent('supplementchange',{bubbles:true,
        detail:{paper:r.id,digest:active,page:position.page,position}}));
      StudioTabs.persist();
    }
    // Link clicks, saved locations and the original file selector all call openFile().
    pane.addEventListener('documentreset',()=>{
      remember();
      queueMicrotask(switched);
    },{signal:abort.signal});
    function activate(digest){
      closePicker();
      if(active===digest){reveal();return;}
      const file=source.get(digest);
      if(!file)return;
      view.jumpSource(memory.get(digest)||Reading.anchor(file)||{digest,page:1});
      switched();
    }
    function remove(digest){
      const idx=order.indexOf(digest);
      if(idx<0||order.length===1)return;
      const current=digest===active;
      order.splice(idx,1);
      if(current)activate(order[Math.min(idx,order.length-1)]);
      else{paint();StudioTabs.persist();}
    }
    function menu(){
      if(picker){closePicker();return;}
      remember();
      const m=picker=document.createElement('div');
      m.className='st-options';m.setAttribute('role','group');m.setAttribute('aria-label','本篇附件');
      m.innerHTML=files.map(f=>{
        const pos=memory.get(f.digest)||Reading.anchor(f);
        const state=f.digest===active?'当前':order.includes(f.digest)?'已打开':pos?'第 '+pos.page+' 页':'';
        return `<button class="plain" data-st-open="${f.digest}" aria-pressed="${f.digest===active}"><span>${esc(label(f))}</span><small>${state}</small></button>`;
      }).join('');
      m.onclick=e=>{
        const b=e.target.closest('[data-st-open]');
        if(b)activate(b.dataset.stOpen);
      };
      m.onkeydown=e=>{
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePicker();add.focus();}
      };
      pane.append(m);add.setAttribute('aria-expanded','true');
      const tab=add.getBoundingClientRect(),box=pane.getBoundingClientRect();
      m.style.top=tab.bottom-box.top+5+'px';
      m.style.left=Math.max(4,Math.min(tab.right-box.left-m.offsetWidth,pane.clientWidth-m.offsetWidth-4))+'px';
      $('button[aria-pressed=true]',m)?.focus({preventScroll:true});
    }
    add.onclick=menu;
    strip.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.stClose)remove(b.dataset.stClose);else activate(b.dataset.stTab);
    };
    strip.onauxclick=e=>{
      if(e.button!==1)return;
      const b=e.target.closest('[data-st-tab]');
      if(b){e.preventDefault();remove(b.dataset.stTab);}
    };
    strip.onkeydown=e=>{
      if(!e.target.matches('[data-st-tab]')||e.ctrlKey||e.altKey||e.metaKey)return;
      const n=order.indexOf(active),index=({ArrowLeft:n-1,ArrowRight:n+1,Home:0,End:order.length-1})[e.key];
      if(index===undefined&&e.key!=='Delete')return;
      e.preventDefault();e.stopPropagation();
      if(e.key==='Delete')remove(active);else activate(order[(index+order.length)%order.length]);
      $('[aria-selected=true]',strip)?.focus({preventScroll:true});
    };
    strip.onwheel=e=>{
      if(!e.ctrlKey&&!e.metaKey&&strip.scrollWidth>strip.clientWidth&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){
        e.preventDefault();strip.scrollLeft+=e.deltaY;
      }
    };
    document.addEventListener('pointerdown',e=>{
      if(picker&&!picker.contains(e.target)&&!add.contains(e.target))closePicker();
    },{signal:abort.signal,capture:true});
    const size=new ResizeObserver(reveal);size.observe(strip);
    space.addEventListener('readerclose',()=>{
      closed=true;abort.abort();closePicker();size.disconnect();
    },{once:true});
    remember();paint();
  }
  return {mount};
})();
