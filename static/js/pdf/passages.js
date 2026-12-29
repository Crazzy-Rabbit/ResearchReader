'use strict';
// An in-memory trail. Only real PDF hits enter the reader, never private note snippets.
const Passages=(()=>{
  let active=null;
  function start(filters,res,index,hit){
    const session={filters:{...filters,scope:'pdf'},terms:res.terms,epoch:state.epoch,
      count:res.pdf_count,hits:new Map(),pos:-1,owned:null,context:false,loading:false};
    for(const x of res.items)if(x.pdf_index!=null)session.hits.set(x.pdf_index,x);
    active=session;
    visit(session,index,hit);
  }
  async function visit(s,n,h){
    if(s.loading||s!==active||s.epoch!==state.epoch||n<0||n>=s.count||StudioTabs.busy())return;
    const host=modal.firstElementChild;
    s.loading=true;
    const status=$('.pt-count',modal);
    if(status)status.setAttribute('aria-busy','true');
    try{
      if(!h)h=s.hits.get(n);
      if(!h){
        const data=await api('fulltext',{...s.filters,page:Math.floor(n/30)+1});
        if(data.pdf_count!==s.count)throw Error('检索结果已有变化，请重新搜索。');
        for(const x of data.items)s.hits.set(x.pdf_index,x);
        h=s.hits.get(n);
      }
      if(active!==s||state.epoch!==s.epoch||!modal.open||host!==modal.firstElementChild||StudioTabs.busy())return;
      const r=h&&record(h.id);
      if(!r||![r,...r.files].some(f=>f.digest===h.digest))throw Error('此结果的原文件已变更，请重新搜索。');
      s.pos=n;
      const result=StudioTabs.result(h.id,{digest:h.digest,page:h.page,query:h.label.endsWith('OCR')?'':h.query,fromResults:true},s.owned);
      if(!result||!modal.classList.contains('desk'))return;
      s.tab=result.tab;s.owned=result.owned;
      bar(s,h);
    }catch(e){toast(e.message||'暂时无法载入这一处');}
    finally{s.loading=false;status?.removeAttribute('aria-busy');}
  }
  function bar(s,h){
    const row=document.createElement('div');
    row.className='pt-bar';
    const caption=[h.label,FindText.sections[h.section],h.caption,'第 '+h.page+' 页'].filter(Boolean).join(' · ');
    row.innerHTML=`<div>
      <button type="button" class="plain" data-pt-list title="回到本次检索的 PDF 结果">${icon('search')}<span>${esc(s.filters.q)}</span></button>
      <button class="plain" data-pt-move="-1" title="上一处 · Shift + F8" aria-label="上一处">${icon('left')}</button>
      <span class="pt-count" role="status">${s.pos+1} / ${s.count}</span>
      <button class="plain" data-pt-move="1" title="下一处 · F8" aria-label="下一处">${icon('right')}</button>
      <span class="pt-chapter">${esc(caption)}</span>
      <button class="plain" data-pt-excerpt title="展开或收起检索到的上下文">上下文${icon('down')}</button>
      ${s.owned?'<button class="plain" data-pt-keep title="切换结果时保留当前标签">保留标签</button>':''}
      <button class="plain" data-pt-close aria-label="退出连续阅读" title="退出连续阅读">${icon('close')}</button>
    </div><section>${FindText.mark(h.text,s.terms)}</section>`;
    $('header',modal).after(row);
    const toggle=()=>{
      $('section',row).hidden=!s.context;
      $('[data-pt-excerpt]',row).setAttribute('aria-expanded',String(s.context));
    };
    toggle();
    $('[data-pt-excerpt]',row).onclick=()=>{s.context=!s.context;toggle();};
    for(const b of $$('[data-pt-move]',row)){
      const k=+b.dataset.ptMove;
      b.disabled=s.pos+k<0||s.pos+k>=s.count;
      b.onclick=()=>visit(s,s.pos+k);
    }
    const keep=$('[data-pt-keep]',row);
    if(keep)keep.onclick=()=>{s.owned=null;keep.remove();toast('已保留当前阅读标签');};
    $('[data-pt-list]',row).onclick=()=>FindText.open('',true,s.filters,s.pos);
    $('[data-pt-close]',row).onclick=()=>{
      active=null;row.remove();$('.reader',modal)?.clearExcerpt?.();
    };
  }
  document.addEventListener('keydown',e=>{
    if(e.key!=='F8'||!active||!modal.open||!$('.pt-bar',modal)||$('dialog[open]:not(#modal),:popover-open')||e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return;
    e.preventDefault();if(!e.repeat)visit(active,active.pos+(e.shiftKey?-1:1));
  },true);
  document.getElementById('modal').addEventListener('close',()=>{active=null;});
  function resume(tab){
    const s=active;
    if(!s||s.loading||s.epoch!==state.epoch||s.tab!==tab)return;
    const h=s.hits.get(s.pos);
    if(h&&h.digest===tab.sources[0]?.digest&&!$('.pt-bar',modal))bar(s,h);
  }
  return {start,resume};
})();
