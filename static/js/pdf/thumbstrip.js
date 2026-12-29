'use strict';
// The strip reads the reader's live document, never a second copy of the PDF.
const ThumbStrip=(()=>{
  const colors={yellow:'#ffcd32',green:'#44bd88',blue:'#4797fc',red:'#f76168',purple:'#ab77f4'};
  const names={yellow:'黄色',green:'绿色',blue:'蓝色',red:'红色',purple:'紫色'};
  const filters={all:'全部页面',unseen:'未读',skim:'已浏览',deep:'长读或精读',marks:'有批注',questions:'待解疑问',figures:'收藏图表',...names};
  const figure='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="1.5" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2"/><path d="m2 11 4-4 4 4 2-2 2 2"/><circle cx="10.6" cy="5.9" r=".7"/></svg>';

  function bind({pane,container,rail,pages,getDoc,getPage,jump,temporary=false}){
    const step=171,items=new Map(),byPage=new Map();
    let doc,digest='',request=0,selected=0,filtered=null,frame=0;
    let busy=0,visible=false,hovered=0,drag=false,wait=0;
    let flags={figures:[],solved:[]};
    pages.classList.add('tm-pages');
    pages.innerHTML=`<select class="tm-filter" aria-label="筛选缩略图" ${temporary?'hidden':''}></select>
      <div class="tm-list" aria-label="页面缩略图" role="navigation"><div class="tm-track"></div>
      <p class="tm-empty" hidden>没有匹配的页面</p></div>`;
    const list=$('.tm-list',pages),track=$('.tm-track',pages),filter=$('.tm-filter',pages);
    const seek=document.createElement('div');
    seek.style.visibility='hidden';seek.className='tm-seek';seek.tabIndex=0;
    seek.setAttribute('role','slider');seek.setAttribute('aria-label','页面速览，拖动预览，松开跳转');
    seek.setAttribute('aria-orientation','vertical');seek.setAttribute('aria-valuemin','1');
    seek.innerHTML='<div class="tm-ticks"></div><i class="tm-handle"></i><div class="tm-float" hidden aria-hidden="true"></div>';
    const dwell=temporary?null:Lens.dwell(pane,seek,getPage,jump,n=>byPage.get(n));
    const floating=$('.tm-float',seek),handle=$('.tm-handle',seek),ticks=$('.tm-ticks',seek);
    container.after(seek);
    const markNav=temporary?null:MarkNav.bind(pane,container,seek,colors);

    // Metadata is indexed by PDF digest and page. A supplement can have its own page 1.
    function coverage(){
      if(!doc||!dwell)return;
      const counts={unseen:0,skim:0,deep:0};
      for(let i=1;i<=doc.numPages;i++)counts[dwell.status(i)]++;
      for(const k in counts){
        const opt=$('option[value="'+k+'"]',filter);
        if(opt)opt.textContent=filters[k]+' · '+counts[k];
      }
      if(Object.hasOwn(counts,filter.value))applyFilter(false);
      else for(const b of items.values())stamp(b,+b.dataset.page);
    }
    function stamp(node,n){
      if(!dwell)return;
      const tag=dwell.status(n),manual=PageAtlas.manual(digest,n);
      node.dataset.read=tag;
      const printed=PageAtlas.suffix(digest,n);
      const lab=(manual?'手动标记 · ':'')+(tag==='deep'&&manual?'已精读':filters[tag]);
      const text=caption(n)+printed+' · '+lab+' · 右键调整状态或刊页';
      node.title=text;node.setAttribute('aria-label',text);
      const elapsed=$('.ln-time',node);
      if(elapsed)elapsed.textContent=dwell.label(n);
      const badge=$('.pa-badge',node);
      if(badge)badge.textContent=printed?PageAtlas.label(digest,n):tag==='deep'?(manual?'精读':'长读'):tag==='skim'?'浏览':'未读';
    }
    pane.addEventListener('coveragechange',coverage);
    pane.addEventListener('atlaschange',coverage);
    const emptyRow=()=>({marks:[],figures:0,questions:0,colors:new Set()});
    function rebuild(){
      if(!doc)return;
      byPage.clear();
      const row=n=>{
        if(!byPage.has(n))byPage.set(n,emptyRow());
        return byPage.get(n);
      };
      const solved=new Set(flags.solved);
      for(const mark of pane.thumbMarks||[]){
        if(mark.digest!==digest||mark.page>doc.numPages)continue;
        const info=row(mark.page);
        info.marks.push(mark);info.colors.add(mark.tint);
        if(mark.tint==='red'&&!solved.has(mark.id))info.questions++;
      }
      for(const [n,count] of flags.figures)if(n<=doc.numPages)row(n).figures=count;
      const counts={all:doc.numPages};
      for(const info of byPage.values()){
        for(const k of ['marks','questions','figures',...info.colors]){
          if(k==='marks'?info.marks.length:info[k]||info.colors.has(k))counts[k]=(counts[k]||0)+1;
        }
      }
      const key=filter.value||'all';
      filter.replaceChildren(...Object.keys(filters).map(k=>new Option((names[k]?LinkDesk.label(k):filters[k])+' · '+(counts[k]||0),k)));
      filter.value=key;
      markNav?.update(digest,doc.numPages);
      distribution();applyFilter(false);coverage();
    }
    async function loadFlags(){
      if(!digest||temporary)return;
      const id=++request;
      try{
        const data=await api('thumbnail-flags/'+encodeURIComponent(digest));
        if(id===request){flags=data;rebuild();}
      }catch{if(id===request)filter.title='未读到图表收藏和疑问状态，请重新打开文献。';}
    }
    const figureSaved=e=>{if(e.detail===digest)loadFlags();};
    pane.addEventListener('thumbmarks',rebuild);
    if(!temporary){
      document.addEventListener('thumbfigures',figureSaved);
    }

    function caption(n){
      const info=byPage.get(n);
      let text='第 '+n+' 页';
      if(info?.marks.length)text+=' · '+info.marks.length+' 条批注（'+Array.from(info.colors,k=>names[k]).join('、')+'）';
      if(info?.questions)text+=' · '+info.questions+' 个待解疑问';
      if(info?.figures)text+=' · '+info.figures+' 张收藏图表';
      return text+(dwell?' · '+dwell.label(n):'');
    }
    function preview(node,n){
      const info=byPage.get(n);
      const badge=(info?.questions?'<b class="tm-ask">?</b>':'')+(info?.figures?'<b class="tm-figure">'+figure+'</b>':'');
      const dots=info?Array.from(info.colors,k=>`<i style="background:${colors[k]}"></i>`).join(''):'';
      node.dataset.page=n;
      node.innerHTML=`<span class="tm-paper"><canvas></canvas>${dwell?'<span class="pa-badge"></span>':''}<span class="tm-badges">${badge}</span></span>
        <span class="tm-caption"><strong>${n}</strong>${dwell?`<small class="ln-time">${dwell.label(n)}</small>`:''}${dots}${info?.marks.length?'<span>'+info.marks.length+'</span>':''}</span>`;
      stamp(node,n);
    }
    // Scale saved highlights into the thumbnail's own bitmap, never the reader canvas.
    function paint(canvas,n){
      const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
      for(const m of byPage.get(n)?.marks||[]){
        ctx.fillStyle=ctx.strokeStyle=colors[m.tint];
        ctx.lineWidth=2;
        for(const [x,y,u,v] of m.rects){
          if(m.style==='highlight'){
            ctx.globalAlpha=.53;
            ctx.fillRect(x*w,y*h,(u-x)*w,Math.max(2,(v-y)*h));
          }else{
            ctx.globalAlpha=.9;ctx.beginPath();
            ctx.moveTo(x*w,(m.style==='line'?y:v)*h);ctx.lineTo(u*w,v*h);ctx.stroke();
          }
        }
      }
    }
    function clear(node){
      node.stop?.();node.stop=null;
      const canvas=$('canvas',node);
      if(canvas)canvas.width=canvas.height=0;
    }
    async function render(node,large=false){
      const source=doc,n=+node.dataset.page,canvas=$('canvas',node);
      let stopped=false,job,pg;
      node.stop=()=>{stopped=true;job?.cancel();};
      try{
        pg=await source.getPage(n);
        if(stopped||source!==doc)return;
        const base=pg.getViewport({scale:1}),factor=large?1.8:1;
        const viewport=pg.getViewport({scale:Math.min(212/base.width,268/base.height)*factor});
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        job=pg.render({canvas,viewport});
        await job.promise;
        if(stopped||source!==doc)return;
        paint(canvas,n);canvas.classList.add('tm-ready');
      }catch{
        if(!stopped&&source===doc)canvas.replaceWith('暂无法预览');
      }finally{
        // Do not hold page image resources after rendering a distant preview.
        if(pg&&source===doc&&!(temporary?container.querySelector('.tmp-sheet[data-n="'+n+'"] canvas'):container.children[n-1]?.querySelector('canvas')))pg.cleanup();
      }
    }
    // At most two small page renders and one preview. No offscreen canvas per page.
    function pump(){
      if(!doc||!visible)return;
      for(const b of items.values()){
        if(busy>=2)break;
        if(!b.stop){
          busy++;
          render(b).finally(()=>{busy--;pump();});
        }
      }
    }
    function remove(b){clear(b);b.remove();}
    function empty(){
      for(const b of items.values())remove(b);
      items.clear();
    }
    const total=()=>filtered?filtered.length:doc.numPages;
    const nth=i=>filtered?filtered[i]:i+1;
    const indexOf=n=>filtered?filtered.indexOf(n):n-1;
    function windowed(){
      frame=0;
      if(!visible||!doc)return;
      const first=Math.max(0,Math.floor(list.scrollTop/step)-1);
      const last=Math.min(total(),Math.ceil((list.scrollTop+list.clientHeight)/step)+1);
      for(const [i,b] of items)if(i<first||i>=last){items.delete(i);remove(b);}
      for(let i=first;i<last;i++){
        const n=nth(i);
        let b=items.get(i);
        if(!b){
          b=document.createElement('button');b.type='button';b.className='pdf-thumb';
          b.style.top=i*step+'px';b.title=caption(n);b.setAttribute('aria-label',b.title);
          b.onclick=()=>jump(n);preview(b,n);
          if(dwell)b.oncontextmenu=e=>{e.preventDefault();pane.pageSettings?.(n);};
          track.insertBefore(b,items.get(i+1)||null);items.set(i,b);
        }
        b.classList.toggle('chosen',n===selected);
        if(n===selected)b.setAttribute('aria-current','page');
        else b.removeAttribute('aria-current');
      }
      pump();
    }
    function schedule(){if(!frame&&visible)frame=requestAnimationFrame(windowed);}
    function reveal(i){
      if(i<0)return;
      const y=i*step;
      if(y<list.scrollTop||y+step>list.scrollTop+list.clientHeight)
        list.scrollTop=y-Math.max(0,(list.clientHeight-step)/2);
    }
    list.onscroll=schedule;
    list.onkeydown=e=>{
      const b=e.target.closest('[data-page]');
      if(!b||!doc)return;
      const i=indexOf(+b.dataset.page);
      const next={ArrowDown:i+1,ArrowUp:i-1,Home:0,End:total()-1}[e.key];
      if(next===undefined)return;
      e.preventDefault();
      if(next>=0&&next<total()){reveal(next);windowed();items.get(next)?.focus({preventScroll:true});}
    };
    function applyFilter(follow=true){
      empty();
      const key=filter.value;
      filtered=key==='all'?null:['deep','unseen','skim'].includes(key)?
        Array.from({length:doc.numPages},(_,i)=>i+1).filter(n=>dwell.status(n)===key):Array.from(byPage).filter(([,v])=>
        key==='marks'?v.marks.length:v[key]||v.colors.has(key)).map(([n])=>n).sort((a,b)=>a-b);
      track.style.height=total()*step+'px';
      $('.tm-empty',list).hidden=!!total();
      if(follow){
        list.scrollTop=0;
        reveal(indexOf(selected));
      }
      schedule();
    }
    filter.onchange=()=>{if(doc)applyFilter();};

    // The separate page ruler leaves the native scrollbar available for precise scrolling.
    const percent=n=>100*(n-.5)/doc.numPages+'%';
    function distribution(){
      if(!doc||seek.hidden)return;
      const h=seek.clientHeight;
      const points=new Map();
      for(const [n,info] of byPage){
        // The adjacent annotation strip already shows exact positions within a page.
        if(markNav&&!info.figures)continue;
        const y=Math.floor((n-.5)*h/doc.numPages);
        const color=markNav?'var(--accent)':info.questions?colors.red:colors[info.colors.values().next().value]||'var(--accent)';
        if(!points.has(y)||info.questions)points.set(y,color);
      }
      ticks.innerHTML=Array.from(points,([y,c])=>`<i style="top:${y}px;background:${c}"></i>`).join('');
    }
    function indicator(n){
      handle.style.top=percent(n);
      seek.setAttribute('aria-valuenow',String(n));
      seek.setAttribute('aria-valuetext',caption(n));
    }
    function hover(e){
      if(!doc||seek.hidden)return;
      const rect=seek.getBoundingClientRect();
      const dy=Math.max(0,Math.min(rect.height,e.clientY-rect.top));
      const n=Math.min(doc.numPages,1+Math.floor(dy/rect.height*doc.numPages));
      floating.style.top=Math.max(0,Math.min(rect.height-floating.offsetHeight,dy-floating.offsetHeight/2))+'px';
      if(n===hovered)return;
      hovered=n;indicator(n);
      clearTimeout(wait);clear(floating);preview(floating,n);
      floating.hidden=false;
      floating.style.top=Math.max(0,Math.min(rect.height-floating.offsetHeight,dy-floating.offsetHeight/2))+'px';
      wait=setTimeout(()=>{if(doc&&hovered===n)render(floating,true);},70);
    }
    function hide(){
      clearTimeout(wait);hovered=0;drag=false;clear(floating);
      floating.hidden=true;floating.replaceChildren();
      if(doc&&selected)indicator(selected);
    }
    seek.onpointermove=hover;
    seek.onpointerdown=e=>{
      if(e.button!==0||!doc)return;
      seek.setPointerCapture(e.pointerId);drag=true;hover(e);
    };
    seek.onpointerleave=()=>{if(!drag)hide();};
    seek.onpointerup=()=>{
      const n=drag&&hovered;hide();
      if(n&&doc)jump(n);
    };
    seek.onpointercancel=hide;
    seek.onkeydown=e=>{
      if(!doc)return;
      const n={ArrowUp:selected-1,ArrowDown:selected+1,Home:1,End:doc.numPages,PageUp:selected-5,PageDown:selected+5}[e.key];
      if(n!==undefined){e.preventDefault();hide();jump(Math.max(1,Math.min(n,doc.numPages)));}
    };
    const resize=new ResizeObserver(()=>{distribution();schedule();});
    resize.observe(seek);resize.observe(list);
    function current(n){
      if(!doc||selected===n)return;
      selected=n;
      if(!hovered)indicator(n);
      if(visible){reveal(indexOf(n));schedule();}
    }
    function toggle(){
      visible=!!doc&&!rail.hidden&&!pages.hidden;
      if(visible){reveal(indexOf(selected));schedule();}
      else empty();
    }
    function ready(){
      doc=getDoc();if(!doc)return;
      digest=temporary?'':pane.snapshot()?.digest;
      seek.hidden=doc.numPages<2;seek.style.visibility='';
      seek.setAttribute('aria-valuemax',String(doc.numPages));
      dwell?.start(digest,doc.numPages);
      rebuild();current(getPage());toggle();
      if(!temporary)loadFlags();
    }
    function reset(){
      markNav?.reset();
      dwell?.stop();++request;doc=null;digest='';selected=0;visible=false;filtered=null;
      flags={figures:[],solved:[]};byPage.clear();empty();hide();
      seek.hidden=false;seek.style.visibility='hidden';filter.value='all';filter.title='';track.style.height='0px';list.scrollTop=0;
      cancelAnimationFrame(frame);frame=0;
    }
    function close(){
      reset();resize.disconnect();markNav?.close();
      pane.removeEventListener('thumbmarks',rebuild);
      pane.removeEventListener('coveragechange',coverage);
      pane.removeEventListener('atlaschange',coverage);
      document.removeEventListener('thumbfigures',figureSaved);
      seek.remove();
    }
    return {ready,current,toggle,reset,close};
  }
  return {bind};
})();
