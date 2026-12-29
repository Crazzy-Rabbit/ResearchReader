'use strict';
// This viewer deliberately has no reader tab, reading position, trail, draft or storage key.
const Temporary=(()=>{
  function pick(){
    const input=document.createElement('input');
    input.type='file';input.multiple=true;input.accept='.pdf,application/pdf';
    input.onchange=()=>{if(input.files[0])FileBridge.preview(input.files);};
    input.click();
  }
  async function open(item,queue){
    let {info,file}=item;
    const d=document.createElement('dialog');
    d.id='temporary';d.setAttribute('aria-label','临时阅读');
    d.innerHTML=`<header>
      <div class="tmp-title"><b>临时阅读</b><span title="${esc(info.name)}">${esc(info.name)}</span></div>
      <div class="tmp-actions">
        <button data-tmp="later" disabled title="在本机入库并加入稍后阅读">${icon('later')}稍后阅读</button>
        <button data-tmp="join" class="primary" disabled title="入库后从当前页继续阅读">${icon('plus')}加入文献库</button>
        <button data-tmp="close" aria-label="关闭临时阅读" class="plain" title="关闭 · Esc">${icon('close')}</button>
      </div></header>
      <div class="tmp-tools">
        <button data-tmp="thumb" title="页面缩略图" aria-label="页面缩略图" aria-pressed="false">${icon('duplicates')}</button>
        <button data-tmp="prev" aria-label="上一页">${icon('left')}</button>
        <input id="tmp-number" aria-label="跳转页码" inputmode="numeric" value="1"><span class="tmp-total">/ —</span>
        <button data-tmp="next" aria-label="下一页">${icon('right')}</button>
        <i></i>
        <button data-tmp="minus" title="缩小" aria-label="缩小">−</button>
        <button data-tmp="fit" title="恢复默认缩放">100%</button>
        <button data-tmp="plus" title="放大" aria-label="放大">+</button>
        <button data-tmp="width">适应宽度</button>
        <span class="tmp-tip" role="status">临时阅读 · 不计入已读</span>
      </div>
      <div class="pdf-body">
        <div class="pdf-rail" hidden><div class="pdf-pages" aria-label="页面缩略图"></div></div>
        <div class="tmp-pages" tabindex="0" autofocus><div class="tmp-prompt">正在打开本地 PDF…</div></div>
      </div>`;
    const q=selector=>$(selector,d),btn=k=>q('[data-tmp='+k+']');
    const container=q('.tmp-pages'),rail=q('.pdf-rail'),number=q('#tmp-number'),tip=q('.tmp-tip');
    const stack=document.createElement('div');stack.className='tmp-stack';
    const controller=new AbortController(),live=new Map();
    let doc,pdfjs,task,thumb,heights,tops,width=0,zoom=1,fit=false,current=1,raf,resizeTimer,renew;
    let busy=false,dead=false,error=false;
    const total=()=>doc?.numPages||0;
    const tools=enable=>{for(const el of $$('.tmp-tools button,.tmp-tools input,.tmp-actions button:not([data-tmp=close])',d))el.disabled=!enable;};
    tools(false);
    const ink=TempStack.tools(d,item,queue,()=>current,()=>file);
    function jump(n){
      if(!doc||!Number.isInteger(n))return;
      n=Math.min(total(),Math.max(1,n));
      container.scrollTop=tops[n]-12;
      update(n);
    }
    function update(n){
      current=n;number.value=n;
      btn('prev').disabled=busy||n<=1;btn('next').disabled=busy||n>=total();
      thumb?.current(n);
    }
    function pageAt(y){
      let lo=1,hi=total();
      while(lo<hi){
        const mid=Math.ceil((lo+hi)/2);
        if(tops[mid]<=y)lo=mid;else hi=mid-1;
      }
      return lo;
    }
    // Only a small window of canvases and selectable text layers lives in the DOM.
    function position(n,el){
      el.style.top=tops[n]+'px';el.style.height=Math.round(width*heights[n])+'px';
    }
    function layout(){
      const old=width;
      const anchor=old?pageAt(container.scrollTop+12):1;
      const fraction=old?(container.scrollTop+12-tops[anchor])/old:0;
      const base=Math.max(180,container.clientWidth-30);
      width=Math.round((fit?base:Math.min(860,base))*zoom);
      if(width!==old){for(const el of live.values())el.stop();live.clear();}
      tops[1]=12;
      for(let n=1;n<=total();n++)tops[n+1]=tops[n]+Math.round(width*heights[n])+12;
      stack.style.cssText=`width:${width}px;height:${tops[total()+1]}px`;
      for(const [n,el] of live)position(n,el);
      container.scrollTop=tops[anchor]+fraction*width-12;
      if(width!==old)container.scrollLeft=Math.max(0,(width-container.clientWidth)/2);
      paint();
    }
    function paint(){
      if(raf||!doc||dead)return;
      raf=requestAnimationFrame(()=>{
        raf=0;if(dead)return;
        const y=container.scrollTop,h=container.clientHeight;
        const n=pageAt(y+Math.min(105,h*.25));
        if(n!==current)update(n);
        const first=Math.max(n-2,pageAt(y-h*.45)),last=Math.min(n+5,pageAt(y+h*1.45));
        for(const [k,el] of live)if(k<first||k>last){el.stop();live.delete(k);}
        for(let k=first;k<=last;k++)if(!live.has(k))draw(k);
      });
    }
    async function draw(n){
      const el=document.createElement('div');el.className='tmp-sheet';el.dataset.n=n;
      let pg,render,layer,stale=false;
      el.stop=()=>{stale=true;render?.cancel();layer?.cancel();el.remove();pg?.cleanup();};
      position(n,el);live.set(n,el);stack.append(el);
      try{
        pg=await doc.getPage(n);if(stale)return;
        const base=pg.getViewport({scale:1}),scale=width/base.width;
        if(heights[n]!==base.height/base.width){heights[n]=base.height/base.width;layout();}
        if(stale)return;
        const viewport=pg.getViewport({scale});
        const dpr=Math.min(Math.max(devicePixelRatio,1.5),2,Math.sqrt(7500000/(width*viewport.height)),11000/Math.max(width,viewport.height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.ceil(width*dpr);canvas.height=Math.ceil(viewport.height*dpr);el.append(canvas);
        render=pg.render({canvas,viewport,transform:[dpr,0,0,dpr,0,0]});await render.promise;
        if(stale)return;
        canvas.dataset.rendered='true';ink.paint(el);
        const box=document.createElement('div');box.className='textLayer';
        box.style.setProperty('--total-scale-factor',String(scale*pg.userUnit));el.append(box);
        layer=new pdfjs.TextLayer({textContentSource:pg.streamTextContent(),container:box,viewport});
        await layer.render();
      }catch{
        if(!stale&&!layer)el.textContent='此页无法显示，请检查原文件。';
      }
    }
    function scale(k,wide=false){
      if(!doc)return;
      zoom=Math.max(.4,Math.min(3,k));fit=wide;
      btn('fit').textContent=Math.round(zoom*100)+'%';
      btn('width').setAttribute('aria-pressed',String(fit));layout();
    }
    const observer=new ResizeObserver(()=>{
      clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(!dead&&doc)layout();},100);
    });
    function fail(msg){
      if(dead||error)return;
      error=true;tools(false);
      for(const el of live.values())el.stop();live.clear();
      doc=null;thumb?.close();thumb=null;
      const p=document.createElement('div');p.className='tmp-prompt';p.textContent=msg;
      container.replaceChildren(p);
    }
    async function load(){
      try{
        const root='/static/pdfjs/';
        pdfjs=await import('/static/pdfjs/build/pdf.min.mjs');
        if(dead)return;
        pdfjs.GlobalWorkerOptions.workerSrc=root+'build/pdf.worker.min.mjs';
        if(!file){
          const res=await fetch('/api/file-bridge',{method:'POST',headers:{'X-Reader':'1','Content-Type':'application/json'},
            body:JSON.stringify({op:'preview',ticket:info.ticket,epoch:info.epoch}),signal:controller.signal});
          if(!res.ok){fail((await res.json()).error||'请重新选择原文件。');return;}
          file=await res.blob();item.blob=file;
        }
        if(dead)return;
        if(!file.size||!(await file.slice(0,1024).text()).includes('%PDF-')){fail('无法识别这份 PDF，请检查原文件。');return;}
        const chunk=256*1024;
        const bytes=async(a,b)=>new Uint8Array(await file.slice(a,b).arrayBuffer());
        const start=await bytes(0,chunk);if(dead)return;
        const params={cMapUrl:root+'cmaps/',cMapPacked:true,standardFontDataUrl:root+'standard_fonts/',
          wasmUrl:root+'wasm/',iccUrl:root+'iccs/',isEvalSupported:false};
        if(start.length===file.size)params.data=start;
        else{
          const range=new pdfjs.PDFDataRangeTransport(file.size,start,true);
          range.requestDataRange=async(a,b)=>{
            try{const part=await bytes(a,b);if(!dead&&!error)range.onDataRange(a,part);}
            catch{fail('无法继续读取，请检查原文件是否发生了变化。');}
          };
          Object.assign(params,{range,rangeChunkSize:chunk,disableAutoFetch:true,disableStream:true});
        }
        task=pdfjs.getDocument(params);
        const pdf=await task.promise,first=(await pdf.getPage(1)).getViewport({scale:1});
        if(dead||error)return;
        doc=pdf;heights=new Float64Array(total()+1).fill(first.height/first.width);
        tops=new Float64Array(total()+2);
        container.replaceChildren(stack);q('.tmp-total').textContent='/ '+total();
        thumb=ThumbStrip.bind({pane:d,container,rail,pages:q('.pdf-pages'),getDoc:()=>doc,getPage:()=>current,jump,temporary:true});
        tools(true);layout();thumb.ready();jump(item.page||1);ink.refresh();
        container.onscroll=paint;observer.observe(container);
      }catch(e){
        fail(e.name==='PasswordException'?'此 PDF 需要密码，临时阅读暂不支持加密文件。':'无法显示此 PDF，请检查原文件是否完整。');
      }
    }
    btn('join').onclick=()=>queue.keep(false);btn('later').onclick=()=>queue.keep(true);
    btn('close').onclick=()=>queue.close();
    btn('prev').onclick=()=>jump(current-1);btn('next').onclick=()=>jump(current+1);
    btn('minus').onclick=()=>scale(zoom/1.2,fit);btn('plus').onclick=()=>scale(zoom*1.2,fit);
    btn('fit').onclick=()=>scale(1);btn('width').onclick=()=>scale(1,!fit);
    btn('thumb').onclick=()=>{
      rail.hidden=!rail.hidden;btn('thumb').setAttribute('aria-pressed',String(!rail.hidden));thumb?.toggle();
    };
    number.onfocus=()=>number.select();
    number.onchange=()=>{jump(parseInt(number.value,10));number.value=current;};
    d.onkeydown=e=>{
      e.stopPropagation();
      if(e.target===number){
        if(e.key==='Enter'){e.preventDefault();number.blur();container.focus();}
        return;
      }
      if(!doc||busy||e.altKey||e.ctrlKey||e.metaKey)return;
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();jump(current+(e.key==='ArrowRight'?1:-1));}
      if(e.key==='+'||e.key==='-'){e.preventDefault();scale(zoom*(e.key==='+'?1.2:1/1.2),fit);}
    };
    d.oncancel=e=>{e.preventDefault();queue.close();};
    const ticket=op=>api('file-bridge',{ticket:info.ticket,epoch:info.epoch,op},false,true);
    const cancel=()=>{if(info.ticket&&!busy&&!item.saved)ticket('cancel').catch(()=>{});};
    if(info.ticket){
      renew=setInterval(()=>{if(!busy)ticket('renew').catch(()=>{});},180000);
      window.addEventListener('pagehide',cancel,{once:true});
    }
    document.body.append(d);d.showModal();
    const done=new Promise(resolve=>{d.onclose=()=>{
      dead=true;controller.abort();ink.dispose();
      clearTimeout(resizeTimer);clearInterval(renew);cancelAnimationFrame(raf);
      window.removeEventListener('pagehide',cancel);cancel();
      observer.disconnect();thumb?.close();
      for(const el of live.values())el.stop();live.clear();
      task?.destroy().catch(()=>{});doc=null;d.remove();resolve();
    };});
    load();
    return done;
  }
  return {pick,open};
})();
