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
    const cooked=container.excerptForCopy?.(range);
    if(cooked)return cooked;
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
  function bind(pane,container,parts,apply,jump,getDoc){
    const prefs=pane.prefs;
    const button=document.createElement('button');
    button.type='button';button.dataset.columnsMenu='';
    button.setAttribute('aria-label','逐栏阅读与自动去白边');
    button.setAttribute('aria-haspopup','true');
    parts.plus.after(button);
    let pages=new Map();
    const mode=()=>prefs.columnMode;
    const adaptive=()=>mode()==='auto';
    const active=()=>mode()==='column'||mode()==='crop'||adaptive();
    const side=()=>adaptive()?Math.max(0,Math.min(95,Number(prefs.columnSide)|0)):
      mode()==='column'&&prefs.columnSide===1?1:0;
    const blocks=n=>pages.get(n)?.blocks||null;
    container.adaptiveBlocks=blocks;
    const names={left:'左栏',right:'右栏',full:'通栏',region:'自定'};
    const regions=ReadRegions.bind(pane,getDoc,(n,custom,own)=>{
      const b=pages.get(n);
      if(b)b.blocks=custom||b.auto;
      if(own||adaptive()&&pane.snapshot()?.page===n){
        apply('auto',0);
        if(own)container.focus({preventScroll:true});
      }
    });
    // Use 95 only until the preceding page has been measured.
    function step(direction,n,total,go){
      if(!adaptive())return false;
      const list=blocks(n);
      if(!list)return true;
      const to=side()+direction;
      if(to>=0&&to<list.length)go(n,true,to);
      else if(to<0&&n>1)go(n-1,true,95);
      else if(to>=list.length&&n<total)go(n+1);
      return true;
    }
    // Move only after reaching the edge of a region. One trackpad gesture
    // should not skip a chart or several short columns in succession.
    let wheelAt=0,wheelGuard=0,landAtEnd=false;
    function wheel(e){
      if(!adaptive()||!e.cancelable||e.defaultPrevented||!e.deltaY||e.ctrlKey||e.metaKey||
         e.altKey||e.shiftKey||e.buttons||Math.abs(e.deltaX)>Math.abs(e.deltaY)*.45)return;
      const sheet=container.querySelector('.sheet:not([hidden])');
      if(!sheet||!blocks(+sheet.dataset.n)?.[side()])return;
      const selection=window.getSelection();
      if(!selection.isCollapsed&&container.contains(selection.anchorNode))return;
      const now=performance.now(),direction=Math.sign(e.deltaY);
      if(now-wheelAt>130||wheelGuard!==direction)wheelGuard=0;
      wheelAt=now;
      const f=frame(+sheet.dataset.n);
      const start=sheet.offsetTop+sheet.offsetHeight*f.top-10;
      const end=sheet.offsetTop+sheet.offsetHeight*f.bottom-container.clientHeight+10;
      const limit=Math.min(container.scrollHeight-container.clientHeight,direction>0?Math.max(start,end):start);
      const before=(limit-container.scrollTop)*direction;
      const amount=Math.abs(e.deltaY)*(e.deltaMode===1?16:e.deltaMode===2?container.clientHeight:1);
      if(before>amount+2)return;
      e.preventDefault();
      if(before>3){container.scrollTop=limit;return;}
      if(wheelGuard||amount<2)return;
      wheelGuard=direction;
      landAtEnd=direction<0;
      pane.turn(direction);
      landAtEnd=false;
    }
    container.addEventListener('wheel',wheel,{passive:false});
    function seek(n,pos){
      if(!adaptive())return;
      const list=blocks(n);
      if(!list)return;
      // Preserve an explicit reading stop; when switching from another layout,
      // retain the vertical location and pick the containing segment.
      let i=Math.min(side(),list.length-1);
      if(pos?.dy!=null&&pos.prefs?.columnMode!=='auto'){
        const y=Math.min(1,Math.max(0,pos.dy+.017));
        const at=list.findIndex(b=>b.top<=y&&b.bottom>=y&&
          (b.kind==='region'?(pos.dx==null||b.left<=pos.dx+.08&&b.right>=pos.dx):
            b.kind==='full'||(b.kind==='right')===Boolean(pos.dx>.32||pos.prefs?.columnSide===1)));
        if(at>=0)i=at;
      }
      prefs.columnSide=i;
    }
    function paint(n){
      const column=mode()==='column',list=adaptive()&&blocks(n||+parts.folio.value);
      const part=list?.[side()];
      const label=part?.kind==='region'?'区 '+(side()+1):adaptive()?(part?(list.length===1?'整页':names[part.kind]):'自适应'):column?(side()?'右栏':'左栏'):mode()==='crop'?'去边':'';
      button.innerHTML=label||'<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M10 3v14M4.5 7h3M4.5 10h3M4.5 13h3M12.5 7h3M12.5 10h3M12.5 13h3"/></svg>';
      button.title=adaptive()?'自适应 · '+(part?(side()+1)+' / '+list.length+' · ':'')+'按 ← → 切换区域':column?label+' · 按 ← → 切换栏与页':'逐栏阅读与自动去白边';
      button.setAttribute('aria-pressed',String(active()));
      parts['prev-page'].title=adaptive()?'上一区域 · ←':column?'上一栏 · ←':'上一页';
      parts['next-page'].title=adaptive()?'下一区域 · →':column?'下一栏 · →':'下一页';
      container.dataset.columnMode=mode()||'normal';
    }
    button.onclick=()=>{
      const pop=document.createElement('div');
      pop.className='reading-options pdf-columns';
      pop.setAttribute('popover','auto');
      pop.innerHTML='<h3>版面适配</h3><div class="ro-seg"><button data-column-mode="normal">普通</button><button data-column-mode="crop">去白边</button><button data-column-mode="column">逐栏阅读</button><button data-column-mode="auto">自适应</button></div>'+
        '<button data-rg-edit>自定义阅读区域与顺序…</button>'+
        '<button data-trim>精调裁边与页眉页脚…</button>'+
        '<p>选「自适应」，滚到栏尾后继续滚动，或按 ← → 切换区域。遇到跨栏图表、标题或公式时，自动切回通栏。</p>'+
        '<label class="ro-check"><span>复制和摘录时默认整理段落</span><input type="checkbox" role="switch" data-clean-copy></label>'+
        '<p>选中文字后点「摘录预览」，可以保留原文换行或整理为段落。连字符和公式请对照原文核对。</p>';
      pane.append(pop);
      const n=pane.snapshot()?.page,list=adaptive()&&blocks(n);
      if(list?.length){
        const panel=document.createElement('div');
        panel.className='ac-areas';
        const note=document.createElement('span');
        note.textContent=list[0]?.kind==='region'?'自定义阅读顺序':list.length===1?'本页按整页显示':'本页阅读顺序';
        panel.append(note);
        if(list.length>1){
          const choices=document.createElement('div');
          list.forEach((part,i)=>{
            const option=document.createElement('button');
            option.textContent=(i+1)+' '+names[part.kind];
            option.dataset.autoBlock=i;option.type='button';
            option.setAttribute('aria-pressed',String(i===side()));
            option.onclick=()=>{pop.hidePopover();jump(n,true,i);container.focus({preventScroll:true});};
            choices.append(option);
          });
          panel.append(choices);
        }
        $('.ro-seg',pop).after(panel);
      }
      $('[data-rg-edit]',pop).onclick=()=>{pop.hidePopover();regions.edit();};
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
      if(cache.has(n)&&(!adaptive()||cache.get(n).blocks))return;
      const base=pg.getViewport({scale:1}),viewport=pg.getViewport({scale:Math.min(420/base.width,740/base.height)});
      const canvas=document.createElement('canvas');
      const w=canvas.width=Math.ceil(viewport.width),h=canvas.height=Math.ceil(viewport.height);
      try{
        await pg.render({canvas,viewport}).promise;
        const pixels=canvas.getContext('2d').getImageData(0,0,w,h);
        const bounds=detect(pixels.data,w,h);
        if(adaptive()){
          const [manual,auto]=await Promise.all([regions.custom(n),AutoColumn.measure(pg,pixels)]);
          bounds.auto=auto;bounds.blocks=manual||auto;
        }
        cache.set(n,bounds);
      }catch{cache.set(n,{left:0,right:1,top:0,mid:.5,blocks:[{kind:'full',left:0,right:1,top:0,bottom:1}]});}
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
      if(adaptive()){
        const list=b.blocks;
        const part=list?.[Math.min(side(),list.length-1)];
        if(part?.kind==='region'){
          left=part.left;right=part.right;top=part.top;bottom=part.bottom;
          mid=(left+right)/2;
        }else if(part){
          top=Math.max(top,part.top-.004);bottom=Math.min(bottom,part.bottom+.004);
          if(part.kind==='left'){mid=part.right;right=mid+.006;}
          if(part.kind==='right'){mid=part.left;left=mid-.006;}
        }
      }
      if(mode()==='column'){
        const width=Math.max(mid-left,right-mid)+.008;
        if(side())left=mid-.008;else left=mid+.008-width;
        right=left+width;
      }
      return {left,top,bottom,right,width:right-left,mid};
    }
    function home(el){
      const n=+el.dataset.n;
      if(adaptive()&&blocks(n)){
        seek(n);
        const part=blocks(n)[side()];
        el.dataset.autoPart=part.kind;
        el.dataset.blockIndex=side();
        paint(n);
      }
      const f=frame(n);
      if(el.dataset.autoPart==='region')
        el.style.setProperty('--region-inset',[f.top,1-f.right,1-f.bottom,f.left].map(v=>100*v+'%').join(' '));
      el.style.clipPath=mode()==='crop'?`inset(${f.top*100}% ${(1-f.right)*100}% ${(1-f.bottom)*100}% ${f.left*100}%)`:'';
      container.scrollLeft=el.offsetLeft+el.offsetWidth*f.left-12;
      const top=el.offsetTop+el.offsetHeight*f.top-10;
      if(adaptive()&&landAtEnd)el.toEnd=true;
      container.scrollTop=adaptive()&&el.toEnd?Math.max(top,el.offsetTop+el.offsetHeight*f.bottom-container.clientHeight+10):top;
      if(!adaptive()||blocks(n))el.toEnd=false;
    }
    function copy(e){
      if(!cleanEnabled()||!e.clipboardData||!container.isConnected)return;
      const text=selection(container,window.getSelection());
      if(!text)return;
      e.clipboardData.setData('text/plain',text);e.preventDefault();
    }
    document.addEventListener('copy',copy);
    paint();
    return {paint,active,mode,side,measure,frame,home,step,seek,reset:()=>{pages=new Map();regions.reset();paint();},
      close:()=>{regions.close();container.removeEventListener('wheel',wheel);document.removeEventListener('copy',copy);}};
  }
  return {bind,selection,clean,detect};
})();
