'use strict';
// Overlay the PDF gutter only. A pane's own digest, geometry and filter are independent.
const MarkNav=(()=>{
  const modes={all:'全部批注',formula:'公式线索',model:'模型线索',questions:'未解决疑问',note:'有备注'};
  function tags(m){
    const labels=['all',m.tint],text=[m.topic,m.quote,m.note,LinkDesk.label(m.tint)].join(' ');
    if(/公式|方程|等式|不等式|\b(?:eqs?|equations?|formulae?)\b|[=≈≡∝∑∫≤≥]/iu.test(text))labels.push('formula');
    if(/模型|统计假设|参数估计|\bmodels?\b/iu.test(text))labels.push('model');
    if(m.tint==='red'&&!m.solved_at)labels.push('questions');
    if(m.note.trim())labels.push('note');
    return labels;
  }
  function bind(pane,container,seek,colors){
    const rail=document.createElement('div');
    rail.className='mn-column';rail.hidden=true;
    rail.innerHTML=`<label class="mn-menu">
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"><path d="M2 4h12M4.5 8h7m-4.5 4h2"/></svg>
      <select class="mn-filter" aria-label="筛选批注导航"></select></label>
      <div class="mn-track" role="navigation" aria-label="PDF 历史批注位置"></div>`;
    seek.before(rail);
    const track=$('.mn-track',rail),filter=$('.mn-filter',rail);
    let digest='',rows=[],active=0,bubble,timer;
    function hide(){clearTimeout(timer);bubble?.remove();bubble=null;}
    function leave(){clearTimeout(timer);timer=setTimeout(hide,180);}
    function jump(m){
      hide();
      if(pane.snapshot()?.digest!==m.digest)return;
      active=m.id;
      Lens.jump(m.digest,m.page,m.rects,null,pane);
      paint();
    }
    function preview(button,group){
      hide();bubble=document.createElement('div');
      bubble.className='mn-preview';bubble.style.width=Math.min(330,Math.max(128,container.clientWidth-36))+'px';
      const addBatch=start=>{
        for(const {m} of group.slice(start,start+16)){
          const b=document.createElement('button');b.type='button';b.className='plain';
          b.dataset.mnJump=m.id;b.dataset.tint=m.tint;
          const label=m.topic||LinkDesk.label(m.tint);
          b.innerHTML=`<b>第 ${m.page} 页 · ${esc(label)}${m.tint==='red'?(m.solved_at?' · 已解决':' · 待理解'):''}</b>
            <span>${esc(m.quote.slice(0,600)||'手动画线')}</span>${m.note?`<em>${esc(m.note.slice(0,600))}</em>`:''}`;
          b.onclick=()=>jump(m);bubble.append(b);
        }
        if(start+16<group.length){
          const more=document.createElement('button');more.type='button';more.textContent='更多批注';
          more.onclick=()=>{more.remove();addBatch(start+16);};bubble.append(more);
        }
      };
      track.append(bubble);addBatch(0);
      bubble.style.top=Math.max(0,Math.min(track.clientHeight-bubble.offsetHeight,button.offsetTop-32))+'px';
      bubble.onpointerenter=bubble.onfocusin=()=>clearTimeout(timer);
      bubble.onpointerleave=bubble.onfocusout=leave;
    }
    function paint(){
      hide();track.replaceChildren();
      if(rail.hidden||!track.clientHeight)return;
      const f=filter.value;
      rail.classList.toggle('mn-active',f!=='all');
      filter.title='筛选批注导航 · '+filter.selectedOptions[0].textContent;
      const count=Math.max(1,Math.floor(track.clientHeight/14)),bins=new Map();
      for(const row of rows){
        if(!row.labels.includes(f))continue;
        const k=Math.min(count-1,Math.floor(row.fraction*count));
        if(!bins.has(k))bins.set(k,[]);
        bins.get(k).push(row);
      }
      for(const [k,group] of bins){
        const button=document.createElement('button');button.type='button';button.className='plain';
        const {m}=group[0];
        button.dataset.mnHit=m.id;
        button.style.top=100*(k+.5)/count+'%';
        button.ariaLabel='第 '+m.page+' 页附近 · '+group.length+' 条批注';
        if(group.some(row=>row.m.id===active))button.setAttribute('aria-current','true');
        for(const tint of new Set(group.map(x=>x.m.tint))){
          const dot=document.createElement('i');dot.style.background=colors[tint];button.append(dot);
        }
        button.onpointerenter=button.onfocus=()=>preview(button,group);
        button.onpointerleave=button.onblur=leave;
        button.onclick=()=>jump(group[(group.findIndex(row=>row.m.id===active)+1)%group.length].m);
        track.append(button);
      }
    }
    function update(sha,total){
      const mode=digest===sha?filter.value:'all';
      digest=sha;
      rows=(pane.thumbMarks||[]).filter(m=>m.digest===sha&&m.page<=total&&m.rects?.length).map(m=>{
        const [,a,,b]=m.rects[0];
        return {m,labels:tags(m),fraction:(m.page-1+Math.min(a,b))/total};
      }).sort((a,b)=>a.fraction-b.fraction||a.m.id-b.m.id);
      rail.hidden=!rows.length;
      const options={...modes};
      for(const tint in colors)options[tint]=LinkDesk.label(tint);
      filter.replaceChildren(...Object.entries(options).map(([k,name])=>new Option(name+' · '+rows.filter(x=>x.labels.includes(k)).length,k)));
      filter.add(new Option('隐藏标记','hide'));
      filter.value=mode||'all';paint();
    }
    filter.onchange=paint;
    rail.onkeydown=e=>{if(e.key==='Escape'&&bubble){e.stopPropagation();e.preventDefault();hide();}};
    const resize=new ResizeObserver(paint);resize.observe(track);
    function reset(){hide();rail.hidden=true;digest='';rows=[];active=0;track.replaceChildren();}
    return {update,reset,close(){resize.disconnect();rail.remove();}};
  }
  return {bind};
})();
