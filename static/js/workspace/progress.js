'use strict';
const ChapterProgress=(()=>{
  const names={unread:'未读',reading:'阅读中',finished:'已读',understood:'已理解',review:'需重读','':'自动判断'};
  const group=s=>s==='understood'?'finished':s==='review'?'reading':s;
  const count=24;
  const top=x=>Math.max(0,Math.min(.999,x.anchor?.dy??x.top??0));
  const sort=(a,b)=>a.page-b.page||top(a)-top(b);
  const key=x=>x.id?'user:'+x.id:'auto:'+x.page+':'+x.title.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase().slice(0,470);
  function range(a,b){
    const first=Math.max(0,Math.floor(a*count)),last=Math.min(count,Math.ceil(b*count));
    return last>first?2**last-2**first:0;
  }
  function watch(pane,container,outline){
    const start=pane.snapshot?.();
    if(!start?.digest)return;
    const digest=start.digest,epoch=state.epoch,url='chapter-progress/'+digest;
    const prior=Reading.anchor({digest});
    const visits=new Map(),marks=new Map(),pauses=new Map(),levels=new Map(),targets=new Map();
    let filter='',continuation;
    let active=true,timer,loading=false,loaded=false,dialog,panel,entries=[],shown=[],go;
    const current=()=>active&&epoch===state.epoch&&pane.isConnected;
    function merge([n,l,r]){
      const old=visits.get(n)||[0,0];
      visits.set(n,[old[0]|l,old[1]|r]);
    }
    function remember(pos){
      if(pos?.digest!==digest||!Number.isFinite(pos.dy)||!Number.isInteger(pos.page))return;
      pauses.delete(pos.page);
      pauses.set(pos.page,pos);
    }
    function changed(e){
      const m=e.detail;
      if(!current()||m.digest!==digest||m.epoch!==epoch)return;
      if(m.views)m.views.forEach(merge);
      if(m.section&&m.rev>(marks.get(m.section)?.rev||0))marks.set(m.section,m);
      refresh();
    }
    function announce(data){
      document.dispatchEvent(new CustomEvent('chapterprogress',{detail:{digest,epoch,...data}}));
    }
    // Brief scrolling, hidden tabs and off-screen prefetched pages do not count as browsing.
    async function sample(){
      if(!current()||document.hidden||!container.clientWidth||!container.clientHeight||$('dialog[open]:not(#modal)'))return;
      const port=container.getBoundingClientRect(),fresh=[];
      const drawn=$$('.sheet canvas[data-rendered]',container);
      if(!drawn.length)return;
      const pos=pane.snapshot?.();
      let paused=false;
      for(const canvas of drawn){
        const sheet=canvas.closest('.sheet'),rect=sheet.getBoundingClientRect();
        if(!rect.width||!rect.height||rect.right<=port.left||rect.left>=port.right||rect.bottom<=port.top||rect.top>=port.bottom)continue;
        const mask=range((port.top-rect.top)/rect.height,(port.bottom-rect.top)/rect.height);
        const n=+sheet.dataset.n,[l,r]=visits.get(n)||[0,0];
        if(n===pos?.page){remember(pos);paused=true;}
        const left=port.left<rect.left+rect.width*.47?mask&~l:0;
        const right=port.right>rect.left+rect.width*.53?mask&~r:0;
        if(n&&(left||right))fresh.push([n,left,right]);
      }
      if(paused&&loaded&&!fresh.length)refresh();
      if(!fresh.length)return;
      try{
        for(let i=0;i<fresh.length;i+=100){
          const batch=fresh.slice(i,i+100);
          await api(url,{op:'visit',epoch,visits:batch},false,true);
          announce({views:batch});
        }
      }catch{
        if(current()&&panel)$('[data-cp-result]',panel).textContent='浏览位置暂未保存';
      }
    }
    function schedule(){clearTimeout(timer);if(current())timer=setTimeout(sample,1050);}
    document.addEventListener('chapterprogress',changed);
    container.addEventListener('scroll',schedule,{passive:true});
    document.addEventListener('visibilitychange',schedule);
    const rendered=new MutationObserver(schedule);
    rendered.observe(container,{subtree:true,attributes:true,attributeFilter:['data-rendered']});
    schedule();
    function close(){
      active=false;
      clearTimeout(timer);
      document.removeEventListener('chapterprogress',changed);
      document.removeEventListener('visibilitychange',schedule);
      container.removeEventListener('scroll',schedule);
      rendered.disconnect();
      dialog?.close();
    }
    async function load(){
      if(loading)return;
      loading=true;
      try{
        const data=await api(url);
        if(!current()||data.epoch!==epoch)return;
        const session=[...pauses.values()];
        data.pauses?.forEach(remember);
        session.forEach(remember);
        data.views.forEach(merge);
        for(const [section,state,rev] of data.marks)if((marks.get(section)?.rev||0)<rev)marks.set(section,{state,rev});
        loaded=true;
        refresh();
      }catch{
        if(current()&&panel)$('[data-cp-result]',panel).textContent='进度读取失败，请收起后重试';
      }finally{loading=false;}
    }
    function viewed(x,end){
      const first=top(x),last=end?.page||container.children.length;
      for(let n=x.page;n<=last;n++){
        if(!visits.has(n))continue;
        const [l,r]=visits.get(n),mask=range(n===x.page?first:0,n===last?top(end):1);
        const visible=n===x.page&&x.left>.48?r:l|r;
        if(mask&visible)return true;
      }
      return false;
    }
    function at(pos){
      // Same visual tolerance as the PDF outline when jumping to a heading.
      const edge=(pos.dy||0)+.056;
      let lo=0,hi=entries.length;
      while(lo<hi){
        const mid=(lo+hi)>>1,x=entries[mid];
        if(x.page<pos.page||x.page===pos.page&&top(x)<=edge)lo=mid+1;
        else hi=mid;
      }
      const next=entries[lo];
      if(next?.page===pos.page&&top(next)<.16&&entries[lo-1]?.page!==pos.page)return next;
      return entries[lo-1];
    }
    function filterList(){
      const on=panel.open?filter:'';
      for(const b of $$('[data-cp-filter]',panel))b.setAttribute('aria-pressed',String(b.dataset.cpFilter===on));
      let visible=0;
      for(const b of $$('[data-cp-tag]',outline)){
        const row=b.closest('.ol-line');
        row.hidden=!!on&&group(b.dataset.level)!==on;
        if(!row.hidden)visible++;
      }
      $('[data-cp-empty]',panel).hidden=!on||!!visible;
    }
    function refresh(){
      if(!panel||!current())return;
      levels.clear();targets.clear();
      const counts={finished:0,reading:0,unread:0};
      let review=0;
      for(const pos of pauses.values()){
        const x=at(pos);
        if(!x)continue;
        targets.delete(x);targets.set(x,pos);
      }
      for(const [i,x] of entries.entries()){
        const status=marks.get(key(x))?.state||(targets.has(x)||viewed(x,entries[i+1])?'reading':'unread');
        counts[group(status)]++;
        if(status==='review')review++;
        levels.set(x,status);
      }
      const total=entries.length,done=counts.finished;
      $('[data-cp-total]',panel).textContent=loaded?done+' / '+total:'…';
      if(loaded)$('[data-cp-result]',panel).textContent=total?'':'请先添加目录节点';
      const bar=$('progress',panel);bar.max=total||1;bar.value=done;
      for(const b of $$('[data-cp-filter]',panel)){
        const status=b.dataset.cpFilter;
        b.textContent=names[status]+' '+counts[status];
        b.disabled=!loaded||!counts[status]&&filter!==status;
      }
      // Prefer deliberately marked reading over the page that happened to open first.
      const recent=[...targets.keys()].reverse();
      const manual=x=>marks.get(key(x))?.state==='reading';
      continuation=recent.find(manual)||entries.find(manual)||
                   recent.find(x=>levels.get(x)==='reading')||entries.find(x=>levels.get(x)==='reading');
      const resume=$('[data-cp-continue]',panel);
      resume.disabled=!loaded||!continuation;
      if(continuation){
        const p=targets.get(continuation)||continuation;
        resume.textContent='续读 · 第 '+p.page+' 页';
        resume.title='继续阅读 '+continuation.title;
      }
      $('[data-cp-next]',panel).disabled=!loaded||!counts.unread;
      $('[data-cp-review]',panel).disabled=!loaded||!review;
      for(const b of $$('[data-cp-tag]',outline)){
        const x=shown[+b.dataset.cpTag];
        if(!x)continue;
        const status=levels.get(x);
        b.disabled=!loaded;
        b.dataset.level=status;
        b.textContent=loaded?names[status]:'…';
        b.title=names[status]+' · 修改章节进度';
        b.setAttribute('aria-label',x.title+' · '+b.title);
      }
      filterList();
    }
    function openChapter(x,position){
      if(!x)return;
      filter='';filterList();
      const search=$('.ol-tools input',outline);
      if(search?.value){search.value='';search.dispatchEvent(new Event('input'));}
      if(position)container.jumpSource(position);else go(x);
      const row=$$('[data-cp-tag]',outline).find(b=>shown[+b.dataset.cpTag]===x)?.closest('.ol-line');
      if(row&&row.offsetTop>outline.scrollTop+outline.clientHeight-row.offsetHeight)
        outline.scrollTop=row.offsetTop-outline.clientHeight*.55;
    }
    function next(target){
      const i=entries.indexOf(at(pane.snapshot?.()||start));
      const ordered=entries.slice(i+1).concat(entries.slice(0,i+1));
      openChapter(ordered.find(x=>levels.get(x)===target));
    }
    function mark(x){
      const section=key(x),prior=marks.get(section)||{state:'',rev:0};
      const box=document.createElement('dialog');dialog=box;box.className='cp-editor';
      const point=targets.get(x);
      box.setAttribute('aria-label','章节进度');
      box.innerHTML=`<header><b>章节进度 · 第 ${x.page} 页</b><button type="button" class="plain" aria-label="关闭" data-cp-cancel>${icon('close')}</button></header>
        <p>${esc(x.title)}</p><div>${['unread','reading','finished','understood','review',''].map(k=>`<button type="button" data-cp-state="${k}" aria-pressed="${prior.state===k}">${names[k]}</button>`).join('')}</div>
        <small>自动判断只区分未读和阅读中。手动标记会一直保留，整篇文献的阅读记录不变。</small>
        ${point?`<button class="plain" data-cp-return>从第 ${point.page} 页继续阅读</button>`:''}`;
      if(point)$('[data-cp-return]',box).onclick=()=>{box.close();openChapter(x,point);};
      document.body.append(box);box.onclose=()=>{if(dialog===box)dialog=null;box.remove();};
      $('[data-cp-cancel]',box).onclick=()=>box.close();
      for(const b of $$('[data-cp-state]',box))b.onclick=async()=>{
        if(!current()||box.inert)return;
        if(prior.state===b.dataset.cpState){box.close();return;}
        try{
          box.inert=true;
          const saved=await api(url,{op:'mark',epoch,section,state:b.dataset.cpState,rev:prior.rev});
          announce({section,...saved});
          box.close();
        }catch(err){
          await load();
          if(current()){$('small',box).textContent=err.message;for(const b of $$('[data-cp-state]',box))b.disabled=true;}
        }finally{box.inert=false;}
      };
      box.showModal();
    }
    function bind(all,filtered,onJump){
      entries=all;shown=filtered;go=onJump;
      if(!panel){
        panel=document.createElement('details');panel.className='cp-panel';
        panel.innerHTML=`<summary title="已读 / 总章节"><span>章节进度</span><span data-cp-total></span></summary>
          <progress value="0" max="1" aria-label="已读章节"></progress>
          <div class="cp-filter">${['unread','reading','finished'].map(k=>`<button data-cp-filter="${k}" title="仅显示${names[k]}章节，再次点击取消">${names[k]}</button>`).join('')}</div>
          <div data-cp-result role="status">正在读取进度…</div>
          <div class="cp-actions"><button data-cp-continue disabled>续读</button><button data-cp-next disabled>下个未读</button><button data-cp-review disabled>重读</button>
            <button data-cp-resume>${prior?'回到上次':'打开位置'}</button></div>
          <div class="cp-hint">点章节旁的状态可修改进度。</div>
          <button class="plain" data-cp-empty hidden>无匹配章节，取消进度筛选</button>`;
        $('.ol-tools',outline).after(panel);
        const resume=$('[data-cp-resume]',panel);
        resume.title='回到第 '+(prior||start).page+' 页';
        resume.onclick=()=>container.jumpSource(prior||start);
        $('[data-cp-continue]',panel).onclick=()=>openChapter(continuation,targets.get(continuation));
        $('[data-cp-next]',panel).onclick=()=>next('unread');
        $('[data-cp-review]',panel).onclick=()=>next('review');
        for(const b of $$('[data-cp-filter]',panel))b.onclick=()=>{
          filter=filter===b.dataset.cpFilter?'':b.dataset.cpFilter;refresh();
        };
        $('[data-cp-empty]',panel).onclick=()=>{filter='';refresh();};
        try{panel.open=localStorage.getItem('reader.chapterPanel')!=='0';}catch{}
        panel.ontoggle=()=>{
          try{localStorage.setItem('reader.chapterPanel',panel.open?'1':'0');}catch{}
          if(!panel.open)filter='';
          filterList();
          if(panel.open&&!loaded)load();
        };
        load();
      }
      for(const b of $$('[data-cp-tag]',outline))b.onclick=e=>{
        e.stopPropagation();const x=shown[+b.dataset.cpTag];if(x&&loaded)mark(x);
      };
      refresh();
    }
    return {close,schedule,bind};
  }
  return {watch,sort};
})();
