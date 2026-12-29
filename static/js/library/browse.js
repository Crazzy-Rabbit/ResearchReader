'use strict';
// A transient selection in the filtered library. Looking at a PDF never writes a reading position.
const Browse=(()=>{
  let context=null,current=0,tab='abstract',quickBox=null;
  const symbol=path=>`<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  const eye=symbol('M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z');
  const paths={left:'m15 6-6 6 6 6',right:'m9 6 6 6-6 6',up:'m6 15 6-6 6 6',down:'m6 9 6 6 6-6'};
  const arrow=(name,label,d)=>`<button class="plain" type="button" data-bq="${name}" aria-label="${label}" title="${label}">${symbol(paths[d])}</button>`;
  const label=r=>r.alias||r.title;
  const names=r=>aliasLabel(r)+`<span>${esc(r.title)}</span>`;
  const live=()=>context?.host.isConnected;
  const quickButton=r=>`<button class="plain br-eye" type="button" title="快速预览 · 空格" aria-label="快速预览 ${code(r.id)}" data-br-quick="${r.id}">${eye}</button>`;
  const rowHTML=(r,codeText)=>`<button class="plain br-detail" data-record="${r.id}" title="查看详情与笔记">${codeText}</button>`;
  function split(rows,marker,check,status){
    return `<div class="br-split panel"><div class="br-list" aria-label="文献列表">
      ${rows.map(r=>`<article ${marker(r)}><div class="sh-num">${check(r)}<span class="num">${code(r.id)}</span><span class="br-added">${esc(r.added_at?.slice(0,10))}</span>${status(r)}</div>
        <button type="button" class="plain br-name" data-br-select="${r.id}">${names(r)}</button>
        <div class="br-meta">${esc(printJournal(r)||'期刊未录入')}${r.files.length?`<small>${icon('clip')}${r.files.length}</small>`:''}</div></article>`).join('')}
      </div><section class="br-inspector" aria-label="文献预览"></section></div>`;
  }
  let coverObserver;
  function covers(host){
    coverObserver?.disconnect();
    const images=$$('img[data-browse-cover]',host);
    if(!images.length)return;
    coverObserver=new IntersectionObserver((entries,observer)=>{
      for(const {target,isIntersecting} of entries){
        if(!isIntersecting||!target.isConnected)continue;
        observer.unobserve(target);target.src=target.dataset.browseCover;
      }
    },{rootMargin:'240px 0px'});
    for(const img of images)coverObserver.observe(img);
  }
  function leave(){coverObserver?.disconnect();coverObserver=null;}
  async function abstract(box,r){
    const summary=bookInfo(r).abstract;
    if(summary){box.textContent=summary;return;}
    if(!r.pdf){box.textContent='暂无摘要';return;}
    box.textContent='正在提取本地 PDF 摘要…';
    try{
      const res=await api('shelves/'+r.id+'/abstract');
      if(!box.isConnected)return;
      if(!res.text){box.textContent='本地 PDF 没有可提取的摘要。';return;}
      box.innerHTML=`<small>${esc(res.label)}</small>${esc(res.text)}`;
    }catch{box.textContent='暂无摘要，可打开原文查看。';}
  }
  function inspect(r){
    const area=$('.br-inspector',context.host);
    if(!area)return;
    const count=r.files.length+(context.extras[r.id]||0);
    const info=bookInfo(r);
    const authors=Array.isArray(info.authors)?info.authors.join(' · '):info.authors;
    const sections={abstract:'摘要',notes:'阅读笔记',files:'附件'+(count?' · '+count:'')};
    area.innerHTML=`<div class="br-tools">
      ${context.actions(r)}${rowHTML(r,'文献详情')}
      ${r.pdf?`<button class="primary" data-desk="${r.id}">${icon('read')}阅读</button>`:`<button data-edit="${r.id}">编辑</button>`}
      <button class="plain" type="button" data-br-hide title="隐藏预览栏" aria-label="隐藏预览栏">${icon('close')}</button>
      </div><div class="br-body"><div class="br-hero">
      ${r.pdf?`<button type="button" data-br-quick="${r.id}" class="br-thumb" aria-label="快速预览 ${code(r.id)}" title="空格快速预览"><small>${eye}预览</small><img src="/api/shelves/${r.id}/cover" alt="${code(r.id)} 首页"></button>`:''}
      <div class="br-caption"><span class="num">${code(r.id)} · ${esc(r.status)}</span><h3>${names(r)}</h3>
        <p>${esc(printJournal(r))}</p>${authors?`<details><summary>作者</summary><p>${esc(authors)}</p></details>`:''}
      </div></div>
      <div class="br-tabs" role="group" aria-label="预览内容">${Object.entries(sections).map(([k,v])=>`<button type="button" class="plain" data-br-tab="${k}">${v}</button>`).join('')}</div>
      <div class="br-content"></div></div>`;
    const cover=$('.br-thumb img',area);
    if(cover)cover.onerror=()=>cover.remove();
    $('[data-br-hide]',area).onclick=()=>$('[data-shelf-mode=list]').click();
    function render(){
      const fragment=document.createElement('div');
      $('.br-content',area).replaceChildren(fragment);
      for(const b of $$('[data-br-tab]',area)){
        b.setAttribute('aria-pressed',String(b.dataset.brTab===tab));
        b.onclick=()=>{tab=b.dataset.brTab;render();};
      }
      if(tab==='abstract'){fragment.className='br-abstract';abstract(fragment,r);}
      if(tab==='notes'){
        const note=notes.filter(k=>r[k]||r.images?.some(x=>x.field===k)).map(k=>`<section class="note"><h3>${esc(fields[k])}</h3><div>${Writing.read(r[k],r.rich_notes?.[k])}</div>${gallery(r.images,k)}</section>`).join('');
        fragment.innerHTML=(hasDraft(r.id)?`<button data-edit="${r.id}">继续编辑草稿</button>`:'')+
          (note+templateDetail(r)||'<p class="muted">暂无已保存的笔记</p>');
      }
      if(tab==='files'){
        fragment.className='br-files';
        fragment.innerHTML=(r.files.length&&r.pdf?`<button class="plain" data-study-supp="${r.id}">${icon('pair')}正文与附件对读</button>`:'')+
          r.files.map((f,i)=>`<button class="plain" data-br-file="${f.id}">${icon('doc')}<span>${esc(f.edition_name||f.kind||'附件 '+(i+1))}<small>${esc((f.source||f.pdf||'').split('\n')[0].split(/[\\/]/).pop())}</small></span></button>`).join('');
        for(const b of $$('[data-br-file]',fragment))b.onclick=()=>openDesk(r.id,{digest:r.files.find(f=>f.id===+b.dataset.brFile).digest});
        api('files/'+r.id).then(files=>{
          if(!fragment.isConnected)return;
          for(const file of files)fragment.insertAdjacentHTML('beforeend',`<a href="/api/file/${file.id}" download>${icon('clip')}${esc(file.name)} · 下载</a>`);
          if(!files.length&&!r.files.length)fragment.textContent='暂无附件';
        }).catch(()=>{if(fragment.isConnected)fragment.append('其他附件暂时无法读取');});
      }
    }
    render();
  }
  function refresh(extras){
    if(!live())return;
    context.extras=extras;
    const btn=$('[data-br-tab=files]',context.host),r=record(current);
    if(!btn||!r)return;
    const n=r.files.length+(extras[current]||0);
    btn.textContent=n?'附件 · '+n:'附件';
  }
  function pick(id,scroll=false){
    if(!live())return;
    const r=record(id);if(!r)return;
    const host=context.host;
    const row=$('[data-shelf-row="'+id+'"]',host);
    if(!row&&shown.length){
      const at=shown.findIndex(x=>x.id===id);if(at<0)return;
      current=id;listPage=Math.floor(at/context.size);results();
      if(live()&&$('[data-shelf-row="'+id+'"]',context.host))pick(id,scroll);
      return;
    }
    if(!row)return;
    const changed=!row.classList.contains('br-current');
    current=id;
    for(const el of $$('.br-current',host)){
      el.classList.remove('br-current');el.removeAttribute('aria-current');
    }
    row.classList.add('br-current');row.setAttribute('aria-current','true');
    if(changed)inspect(r);
    if(scroll)row.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function mount(ctx){
    const old=context;
    context=ctx;
    const {host,rows,batch}=ctx;
    covers(host);
    if(old?.host!==host)tab='abstract';
    let which=rows.find(r=>r.id===current)||rows[0];
    if(!which){current=0;return;}
    const list=$('.br-list',host);
    if(list&&batch)list.classList.add('br-batch');
    pick(which.id);
    if(list){
      const row=$('.br-current',list);
      if(row&&row.offsetTop+row.offsetHeight>list.clientHeight)list.scrollTop=row.offsetTop-14;
    }
    host.ondblclick=e=>{
      if(batch||e.target.closest('a,input,button:not(.sh-title,.br-name)'))return;
      const row=e.target.closest('[data-shelf-row]');if(!row)return;
      const r=record(+row.dataset.shelfRow);
      if(r.pdf)openDesk(r.id);else detail(r.id);
    };
  }
  function select(e){
    if(!live())return;
    const preview=e.target.closest('[data-br-quick]');
    if(preview){
      const r=record(+preview.dataset.brQuick);pick(r.id);
      quick(r,shown,true);return;
    }
    const row=e.target.closest('[data-shelf-row]');
    if(!row||e.target.closest('a,input,button:not(.sh-title,.br-name)'))return;
    pick(+row.dataset.shelfRow);
    if(e.detail===0)detail(current);
  }
  function quick(r,rows=[r],linked=false,screen=false){
    if(quickBox||!r)return;
    const papers=rows.some(x=>x.id===r.id)?rows:[r];
    let index=papers.findIndex(x=>x.id===r.id),doc,loader,renderTask,seq=0,pageNo=1,zoom=1;
    const box=document.createElement('dialog');
    quickBox=box;box.id='browse-quick';box.setAttribute('aria-label','快速预览');
    box.innerHTML=`<header><div class="bq-move">${arrow('prev','上一篇 · ↑','up')}<small></small>${arrow('next','下一篇 · ↓','down')}</div>
      <strong></strong><button class="plain" data-bq="details">详情</button>
      <button class="primary" data-bq="read">阅读</button><button class="plain" data-bq="close" aria-label="关闭预览">${icon('close')}</button></header>
      <div class="bq-viewport"></div><div class="bq-bar">
      ${arrow('back','上一页 · ←','left')}<span></span>${arrow('forward','下一页 · →','right')}
      <i></i><button class="plain" data-bq="fit">适宽</button></div>`;
    const b=name=>$('[data-bq="'+name+'"]',box),viewport=$('.bq-viewport',box);
    const skim=screen?Skim.attach(box,choose,abstract):null;
    const release=()=>{
      ++seq;renderTask?.cancel();renderTask=null;doc=null;
      loader?.destroy().catch(()=>{});loader=null;
    };
    function close(){
      if(quickBox!==box||skim?.busy())return;
      document.removeEventListener('keydown',keypress,true);
      observer.disconnect();release();box.close();box.remove();quickBox=null;skim?.finish();
    }
    function error(){viewport.innerHTML='<p>暂时无法加载预览，请打开文献详情检查 PDF。</p>';$('.bq-bar',box).hidden=true;}
    async function paint(){
      if(!doc)return;
      const token=++seq;renderTask?.cancel();
      try{
        b('back').disabled=pageNo<=1;b('forward').disabled=pageNo>=doc.numPages;
        b('fit').textContent=zoom===1?'适宽':'整页';
        $('.bq-bar span',box).textContent=pageNo+' / '+doc.numPages;
        const leaf=await doc.getPage(pageNo);
        if(token!==seq)return;
        const dim=leaf.getViewport({scale:1});
        const wide=Math.max(100,viewport.clientWidth-36)/dim.width;
        const fit=Math.min(wide,Math.max(100,viewport.clientHeight-28)/dim.height);
        const factor=zoom===1?fit:wide;
        const vp=leaf.getViewport({scale:Math.min(factor*Math.max(1.6,devicePixelRatio),3600/Math.max(dim.width,dim.height))});
        const canvas=document.createElement('canvas');
        canvas.width=Math.ceil(vp.width);canvas.height=Math.ceil(vp.height);
        canvas.style.width=Math.round(dim.width*factor)+'px';canvas.setAttribute('aria-label',code(r.id)+' 第 '+pageNo+' 页');
        renderTask=leaf.render({canvas,canvasContext:canvas.getContext('2d'),viewport:vp});
        await renderTask.promise;
        if(token!==seq)return;
        viewport.replaceChildren(canvas);viewport.scrollTop=0;
      }catch(ex){if(token===seq&&ex.name!=='RenderingCancelledException')error();}
    }
    async function choose(n){
      if(n<0||n>=papers.length)return;
      release();const token=seq;index=n;r=record(papers[n].id)||papers[n];pageNo=1;
      if(linked)pick(r.id,true);
      b('prev').disabled=n===0;b('next').disabled=n===papers.length-1;
      $('.bq-move small',box).textContent=(n+1)+' / '+papers.length;
      const title=$('header strong',box);
      title.textContent=screen?'快速筛读':label(r);title.title=r.title;
      $('.bq-bar',box).hidden=true;
      b('read').hidden=!r.pdf;
      if(skim&&!skim.show(r,n,papers.length))return;
      if(!r.pdf){
        viewport.innerHTML=`<section class="bq-no-file"><small>${code(r.id)} · 未关联 PDF</small><h2>${names(r)}</h2><p>${esc(printJournal(r))}</p><div class="br-abstract"></div></section>`;
        abstract($('.br-abstract',viewport),r);return;
      }
      viewport.textContent='正在打开 PDF…';
      try{
        const root='/static/pdfjs/',pdf=await import('/static/pdfjs/build/pdf.min.mjs');
        if(token!==seq)return;
        pdf.GlobalWorkerOptions.workerSrc=root+'build/pdf.worker.min.mjs';
        loader=pdf.getDocument({url:'/api/pdf/'+r.id,disableStream:true,disableAutoFetch:true,rangeChunkSize:262144,cMapUrl:root+'cmaps/',cMapPacked:true,standardFontDataUrl:root+'standard_fonts/',wasmUrl:root+'wasm/',iccUrl:root+'iccs/',isEvalSupported:false});
        const loaded=await loader.promise;
        if(token!==seq)return;
        doc=loaded;$('.bq-bar',box).hidden=false;paint();
      }catch{if(token===seq)error();}
    }
    const turn=d=>{if(doc&&pageNo+d>=1&&pageNo+d<=doc.numPages){pageNo+=d;paint();}};
    b('close').onclick=close;
    b('read').onclick=()=>{if(skim?.busy())return;close();openDesk(r.id,{digest:r.digest,page:pageNo});};
    b('details').onclick=()=>{if(skim?.busy())return;close();detail(r.id);};
    b('prev').onclick=()=>choose(index-1);b('next').onclick=()=>choose(index+1);
    b('back').onclick=()=>turn(-1);b('forward').onclick=()=>turn(1);
    b('fit').onclick=()=>{zoom=zoom===1?2:1;paint();};
    box.oncancel=e=>{e.preventDefault();close();};
    box.onclose=close;
    box.onclick=e=>{
      if(e.target!==box)return;
      const rect=box.getBoundingClientRect();
      if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)close();
    };
    function keypress(e){
      if(!box.contains(e.target))return;
      e.stopPropagation();
      if(e.altKey||e.metaKey||e.ctrlKey||e.isComposing)return;
      if(skim?.keypress(e,turn))return;
      const action={' ':close,ArrowDown:()=>choose(index+1),ArrowUp:()=>choose(index-1),ArrowLeft:()=>turn(-1),ArrowRight:()=>turn(1)}[e.key];
      if(action){e.preventDefault();if(e.key!==' '||!e.repeat)action();}
    }
    let w=0,h=0;
    const observer=new ResizeObserver(()=>{
      if(w===viewport.clientWidth&&h===viewport.clientHeight)return;
      w=viewport.clientWidth;h=viewport.clientHeight;if(doc)paint();
    });
    document.addEventListener('keydown',keypress,true);
    document.body.append(box);box.showModal();box.focus();observer.observe(viewport);choose(index);
  }
  document.addEventListener('keydown',e=>{
    if(!live()||context.batch||!shown.length||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||document.querySelector('dialog[open]'))return;
    if(e.target.closest('input,textarea,select,[contenteditable],summary,a')||e.target.closest('button')&&!e.target.closest('.sh-title,.br-name,.br-eye,[data-shelf-mode],[data-view=library],[data-view=search],[data-folder-key],[data-br-tab],.br-thumb'))return;
    if(!['ArrowDown','ArrowUp',' '].includes(e.key))return;
    e.preventDefault();
    const n=shown.findIndex(x=>x.id===current);
    if(e.key===' '){
      if(!e.repeat){context.hide();quick(record(current),shown,true);}
    }else{
      context.hide();
      const r=shown[n+(e.key==='ArrowDown'?1:-1)];if(r)pick(r.id,true);
    }
  });
  return {mount,covers,leave,split,quick,quickButton,select,rowHTML,refresh,current:()=>current,restore:id=>{current=id||0;}};
})();
