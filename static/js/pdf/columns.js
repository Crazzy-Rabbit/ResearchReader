'use strict';
// Keep PDF coordinates intact. Only change the scale and the visible part of each page.
const PaperColumns=(()=>{
  const cleanEnabled=()=>localStorage.getItem('reader.clean-copy')!=='off';
  function clean(text){
    if(!cleanEnabled())return text;
    return text.replace(/\r\n?/g,'\n')
      .replace(/([a-z]{2,})[-‐\u00ad][ \t]*\n[ \t]*(?=[a-z]{2,})/g,'$1')
      .replace(/\u00ad/g,'')
      .replace(/(?<=[\u3400-\u9fff])[ \t]*\n[ \t]*(?=[\u3400-\u9fff])/g,'')
      .replace(/(?<!\n)[ \t]*\n(?!\n)[ \t]*/g,' ')
      .replace(/[ \t]+/g,' ').trim();
  }
  function selection(container,selection){
    if(!selection?.rangeCount||selection.isCollapsed)return '';
    const range=selection.getRangeAt(0);
    if(!container.contains(range.startContainer)||!container.contains(range.endContainer))return '';
    if(!cleanEnabled())return selection.toString().trim();
    // The browser sometimes drops the line breaks of absolutely positioned text.
    const chunks=[];
    for(const layer of container.querySelectorAll('.textLayer')){
      if(!range.intersectsNode(layer))continue;
      const part=document.createRange();part.selectNodeContents(layer);
      if(layer.contains(range.startContainer))part.setStart(range.startContainer,range.startOffset);
      if(layer.contains(range.endContainer))part.setEnd(range.endContainer,range.endOffset);
      const clone=part.cloneContents();
      for(const br of clone.querySelectorAll('br'))br.replaceWith('\n');
      if(clone.textContent.trim())chunks.push(clone.textContent.trim());
    }
    return clean(chunks.join('\n')||selection.toString());
  }
  // A low-resolution rendering includes figures and tables, and works for scanned pages.
  // The central gutter is estimated from persistent low-ink strips, ignoring tiny gaps.
  function detect(data,w,h){
    const hist=new Uint32Array(w);
    let x0=w,x1=0,y0=h,y1=0;
    for(let y=0;y<h;y++){
      let first=w,last=0;
      for(let x=0;x<w;x++){
        const i=(y*w+x)*4;
        if(data[i]+data[i+1]+data[i+2]>707)continue;
        first=Math.min(first,x);last=x;
        if(y>h*.1&&y<h*.91)hist[x]++;
      }
      if(last>first){
        x0=Math.min(x0,first);x1=Math.max(x1,last);
        y0=Math.min(y0,y);y1=y;
      }
    }
    if(x0>=x1||y0>=y1)return {left:0,right:1,top:0,mid:.5};
    const left=Math.max(0,Math.min(x0/w-.016,.18)),right=Math.min(1,Math.max((x1+1)/w+.016,.82));
    let mid=.5,best=Infinity;
    for(let x=Math.round(w*.42);x<w*.58;x++){
      let ink=Math.abs(x/w-.5)*h*.6;
      for(let i=-3;i<=3;i++)ink+=hist[x+i]||0;
      if(ink<best){best=ink;mid=x/w;}
    }
    return {left,right,top:Math.max(0,Math.min(y0/h-.012,.19)),bottom:Math.min(1,Math.max(y1/h+.014,.81)),mid};
  }
  function bind(pane,container,parts,apply){
    const prefs=pane.prefs;
    const button=document.createElement('button');
    button.type='button';button.dataset.columnsMenu='';
    button.setAttribute('aria-label','逐栏阅读与自动去白边');
    button.setAttribute('aria-haspopup','true');
    parts.plus.after(button);
    let pages=new Map();
    const mode=()=>prefs.columnMode;
    const active=()=>mode()==='column'||mode()==='crop';
    const side=()=>mode()==='column'&&prefs.columnSide===1?1:0;
    function paint(){
      const column=mode()==='column';
      const label=column?(side()?'右栏':'左栏'):mode()==='crop'?'去边':'';
      button.innerHTML=label||'<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M10 3v14M4.5 7h3M4.5 10h3M4.5 13h3M12.5 7h3M12.5 10h3M12.5 13h3"/></svg>';
      button.title=column?label+' · 按 ← → 切换栏与页':'逐栏阅读与自动去白边';
      button.setAttribute('aria-pressed',String(active()));
      parts['prev-page'].title=column?'上一栏 · ←':'上一页';
      parts['next-page'].title=column?'下一栏 · →':'下一页';
      container.dataset.columnMode=mode()||'normal';
    }
    button.onclick=()=>{
      const pop=document.createElement('div');
      pop.className='reading-options pdf-columns';
      pop.setAttribute('popover','auto');
      pop.innerHTML='<h3>版面适配</h3><div class="ro-seg"><button data-column-mode="normal">普通</button><button data-column-mode="crop">去白边</button><button data-column-mode="column">逐栏阅读</button></div>'+
        '<button data-trim>精调裁边与页眉页脚…</button>'+
        '<p>双栏论文可逐栏放大。按 ← → 切换左栏、右栏和下一页，按 ↑ ↓ 滚动。</p>'+
        '<label class="ro-check"><span>复制和摘录时整理断行</span><input type="checkbox" role="switch" data-clean-copy></label>'+
        '<p>连续滚动时可跨页高亮、批注、复制和摘录。公式、连字符和上下标请核对原文。</p>';
      pane.append(pop);
      $('[data-trim]',pop).onclick=()=>{pop.hidePopover();trim();};
      for(const b of pop.querySelectorAll('[data-column-mode]')){
        b.setAttribute('aria-pressed',String(b.dataset.columnMode===(mode()||'normal')));
        b.onclick=()=>{pop.hidePopover();apply(b.dataset.columnMode);container.focus({preventScroll:true});};
      }
      const clean=$('[data-clean-copy]',pop);clean.checked=cleanEnabled();
      clean.onchange=()=>localStorage.setItem('reader.clean-copy',clean.checked?'on':'off');
      pop.ontoggle=()=>{if(!pop.matches(':popover-open'))pop.remove();};
      pop.showPopover();
      const rect=(button.classList.contains('ts-tucked')?button.parentNode.querySelector('[data-ts=more]'):button).getBoundingClientRect();
      pop.style.left=Math.max(8,Math.min(innerWidth-pop.offsetWidth-8,rect.left+rect.width/2-pop.offsetWidth/2))+'px';
      pop.style.top=Math.max(8,Math.min(innerHeight-pop.offsetHeight-8,rect.bottom+6))+'px';
    };
    async function measure(pg){
      const n=pg.pageNumber,cache=pages;
      if(cache.has(n))return;
      const base=pg.getViewport({scale:1}),viewport=pg.getViewport({scale:Math.min(420/base.width,740/base.height)});
      const canvas=document.createElement('canvas');
      const w=canvas.width=Math.ceil(viewport.width),h=canvas.height=Math.ceil(viewport.height);
      try{
        await pg.render({canvas,viewport}).promise;
        const pixels=canvas.getContext('2d').getImageData(0,0,w,h);
        cache.set(n,detect(pixels.data,w,h));
      }catch{cache.set(n,{left:0,right:1,top:0,mid:.5});}
      finally{canvas.width=0;}
    }
    const key=()=> 'reader.trim.'+pane.snapshot()?.digest;
    function stored(){
      try{return JSON.parse(localStorage.getItem(key()))||{};}catch{return {};}
    }
    function trim(){
      const pos=pane.snapshot();if(!pos)return;
      const saved=stored(),base=pages.get(pos.page)||{left:.04,right:.96,top:.04,bottom:.96};
      const initial=[base.left,1-base.right,base.top,1-(base.bottom||1)];
      const d=TempStack.panel('本文件裁边',`<p>仅调整阅读视图，保留原 PDF 和批注位置。</p>
        <label><input type="checkbox" data-auto> 逐页自动去白边</label><div class="fo-trim">
        ${['左','右','上','下'].map((v,i)=>`<label>${v}侧 %<input type="number" min="0" max="32" step="1" value="${saved.edges?.[i]??Math.round(initial[i]*100)}"></label>`).join('')}</div>
        <label><input type="checkbox" data-head> 隐藏页眉和页脚（上下各至少 7%）</label>
        <footer><button class="plain">恢复原页</button><button class="primary">应用裁边</button></footer>`);
      d.classList.add('fo-panel');
      const auto=$('[data-auto]',d),head=$('[data-head]',d),fields=$$('input[type=number]',d);
      head.checked=!!saved.hide;auto.checked=!saved.edges;
      auto.onchange=()=>fields.forEach(f=>f.disabled=auto.checked);auto.onchange();
      $('footer .plain',d).onclick=()=>{localStorage.removeItem(key());d.close();apply('normal');};
      $('footer .primary',d).onclick=()=>{
        if(!auto.checked&&fields.some(f=>!f.reportValidity()))return;
        localStorage.setItem(key(),JSON.stringify({hide:head.checked,edges:auto.checked?null:fields.map(f=>+f.value)}));
        d.close();apply('crop');
      };
    }
    function frame(n){
      const b=pages.get(n)||{left:0,right:1,top:0,mid:.5};
      let {left,right,top,mid,bottom=1}=b;
      if(mode()==='crop'){
        const {edges,hide}=stored();
        if(edges){
          const [l,r,t,u]=edges.map(v=>v/100);left=l;right=1-r;top=t;bottom=1-u;
        }
        if(hide){top=Math.max(.07,top);bottom=Math.min(.93,bottom);}
      }
      if(mode()==='column'){
        const width=Math.max(mid-left,right-mid)+.008;
        if(side())left=mid-.008;else left=mid+.008-width;
        right=left+width;
      }
      return {left,top,bottom,right,width:right-left,mid};
    }
    function home(el){
      const f=frame(+el.dataset.n);
      el.style.clipPath=mode()==='crop'?`inset(${f.top*100}% ${(1-f.right)*100}% ${(1-f.bottom)*100}% ${f.left*100}%)`:'';
      container.scrollLeft=el.offsetLeft+el.offsetWidth*f.left-12;
      container.scrollTop=el.offsetTop+el.offsetHeight*f.top-10;
    }
    function copy(e){
      if(!cleanEnabled()||!e.clipboardData||!container.isConnected)return;
      const text=selection(container,window.getSelection());
      if(!text)return;
      e.clipboardData.setData('text/plain',text);e.preventDefault();
    }
    document.addEventListener('copy',copy);
    paint();
    return {paint,active,mode,side,measure,frame,home,reset:()=>{pages=new Map();paint();},
      close:()=>document.removeEventListener('copy',copy)};
  }
  return {bind,selection,clean,detect};
})();
