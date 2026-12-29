'use strict';
const TopicQueue=(()=>{
  const request=(q,op='list',body={})=>api('topic-queue',{
    id:q.id,rev:q.rev,stamp:q.stamp,epoch:state.epoch,op,...body
  });
  const title=i=>record(i)?.alias||record(i)?.title||code(i);
  const hint=(q,i)=>{
    const stop=ReadingStop.items(i)[0],r=record(i),p=r&&Reading.last(r).p.page;
    return [r&&Reading.phase(r),stop?'断点 p.'+stop.position.page:p?'上次 p.'+p:'',
      q.questions[i]?'待解疑问 '+q.questions[i]:''].filter(Boolean).join(' · ');
  };
  function visit(paper){
    const {tabs,current}=StudioTabs.layout(),key='single:'+paper;
    if(tabs.some(t=>t.key===key)){
      if(current!==key)StudioTabs.selectTab(key);
      return;
    }
    const r=record(paper);
    if(r?.pdf)openDesk(paper,Reading.anchor(r));
  }
  async function open(group,parent){
    const d=TempStack.panel('专题阅读队列',`<p class="tq-caption"></p>
      <div class="tq-list">正在读取…</div><footer><small>拖动或点箭头排序。完成仅计入本专题。</small>
      <button class="plain" data-tq-find disabled>关键词串读</button><button class="primary" data-tq-start disabled>继续连读</button></footer>`);
    d.classList.add('pn-panel','tq-panel');
    const list=$('.tq-list',d),start=$('[data-tq-start]',d),msg=$('[role=alert]',d);
    let q,drag=null,busy=false;
    try{q=await request(group);}catch(e){list.textContent=e.message;return;}
    const find=$('[data-tq-find]',d);
    find.disabled=!q.order.length;
    find.onclick=()=>{
      if(busy||!q.order.length)return;
      d.close();parent?.close();
      ScopeFind.search(record(q.order[0]),[],{},group.id);
    };
    function draw(){
      $('.tq-caption',d).textContent=group.layout.tabs[0].group.name+' · 已完成 '+q.done.length+' / '+q.order.length;
      start.disabled=!q.order.length;
      start.textContent=q.order.length&&q.done.length===q.order.length?'重新浏览':q.current&&q.stamp?'继续连读':'开始连读';
      list.innerHTML=q.order.map((i,n)=>{
        const done=q.done.includes(i),note=ReadingStop.items(i)[0]?.note;
        return `<article data-tq-item="${i}" draggable="true" class="${q.current===i?'tq-current':''}">
          <span>${n+1}</span><button class="plain" data-tq-toggle aria-pressed="${done}" title="${done?'撤回完成':'标记本专题已完成'}">${done?'✓':'○'}</button>
          <button class="plain" data-tq-read><b>${code(i)}　${esc(title(i))}</b><small>${esc(hint(q,i))}</small>
          ${note?`<small class="tq-note" title="${esc(note)}">${esc(note)}</small>`:''}</button>
          <button class="plain" data-tq-up title="上移" ${n===0?'disabled':''}>↑</button>
          <button class="plain" data-tq-down title="下移" ${n===q.order.length-1?'disabled':''}>↓</button></article>`;
      }).join('')||'<p>该专题暂时没有可用的 PDF。</p>';
    }
    draw();
    $('.tq-current',d)?.scrollIntoView({block:'nearest'});
    d.oncancel=e=>{if(busy)e.preventDefault();};
    async function perform(op,body){
      if(busy||!d.open)return;
      if(op==='select'&&StudioTabs.busy())return toast('请等待当前编辑完成');
      busy=true;d.setAttribute('aria-busy','true');msg.textContent='';
      $('header button',d).disabled=true;
      try{
        q=await request(q,op,body);
        if(op==='select'){
          if(!await StudioTabs.switchSpace(group))return;
          d.close();parent?.close();
          visit(q.current);
          mount(group.id);
        }else{
          draw();const id=body.paper;
          $('[data-tq-item="'+id+'"]',d)?.scrollIntoView({block:'nearest'});
          if(StudioTabs.space()===q.id)mount(q.id);
        }
      }catch(e){msg.textContent=e.message;}
      finally{busy=false;d.removeAttribute('aria-busy');$('header button',d).disabled=false;}
    }
    function move(paper,at){
      const order=q.order.slice(),from=order.indexOf(paper);
      if(from<0||at<0||at>=order.length||from===at)return;
      order.splice(from,1);order.splice(at,0,paper);
      perform('order',{order,paper});
    }
    start.onclick=()=>perform('select',{paper:!q.done.includes(q.current)?q.current:q.order.find(i=>!q.done.includes(i))||q.order[0]});
    list.onclick=e=>{
      const b=e.target.closest('button'),paper=+b?.closest('article')?.dataset.tqItem;
      if(!paper)return;
      if(b.hasAttribute('data-tq-read'))return perform('select',{paper});
      if(b.hasAttribute('data-tq-toggle'))return perform('toggle',{paper});
      move(paper,q.order.indexOf(paper)+(b.hasAttribute('data-tq-up')?-1:1));
    };
    list.ondragstart=e=>{
      drag=+e.target.closest('article').dataset.tqItem;e.dataTransfer.effectAllowed='move';
      e.dataTransfer.setData('text/plain',code(drag));
    };
    list.ondragover=e=>{
      if(!drag)return;e.preventDefault();
      $('.tq-over',list)?.classList.remove('tq-over');
      e.target.closest('article')?.classList.add('tq-over');
    };
    list.ondrop=e=>{
      if(!drag)return;e.preventDefault();
      move(drag,q.order.indexOf(+e.target.closest('article')?.dataset.tqItem));
    };
    list.ondragend=()=>{drag=null;$('.tq-over',list)?.classList.remove('tq-over');};
  }
  let sequence=0;
  async function mount(id){
    const turn=++sequence;
    $('.tq-bar',modal)?.remove();
    if(!id||!modal.open)return;
    let q;
    try{q=await request({id});}catch{return;}
    if(turn!==sequence||!modal.open||!q.active||!q.order.length||StudioTabs.space()!==id)return;
    const paper=Number(modal.dataset.tab?.split(':')[1]),n=q.order.indexOf(paper);
    const bar=document.createElement('div');bar.className='tq-bar';
    bar.innerHTML=`<button class="plain" data-tq-show title="查看队列和调整阅读顺序">连读 · ${q.done.length}/${q.order.length}</button>
      <span>${n<0?'当前文章不在队列中':esc(hint(q,paper))}</span>
      <button class="plain" data-tq-prev ${n<=0?'disabled':''}>上一篇</button>
      <button class="plain" data-tq-next ${n===q.order.length-1?'disabled':''}>${n<0?'回到队列':'下一篇'}</button>
      ${n>=0&&!q.done.includes(paper)?`<button data-tq-complete>${q.done.length+1===q.order.length?'完成队列':'完成并继续'}</button>`:''}
      <button class="plain" data-tq-pause title="暂停连读，保留队列与进度">${icon('close')}</button>`;
    $('header',modal).after(bar);
    bar.onclick=async e=>{
      const b=e.target.closest('button');
      if(!b||bar.inert||StudioTabs.busy())return;
      const key=b.dataset;
      bar.inert=true;
      try{
        if('tqShow' in key){
          const res=await api('folio',{op:'list',epoch:state.epoch});
          const group=res.groups.find(g=>g.id===id);
          if(group&&bar.isConnected)open(group);
          return;
        }
        if('tqPause' in key){
          await request(q,'pause');bar.remove();return;
        }
        const advance='tqComplete' in key;
        const next=n<0?q.current:q.order[n+('tqPrev' in key?-1:1)];
        const result=await request(q,advance?'advance':'select',{paper:advance?paper:next});
        if(!bar.isConnected||StudioTabs.busy())return;
        if(result.current===paper&&advance){toast('本专题队列已完成');mount(id);}
        else visit(result.current);
      }catch(e){toast(e.message);if(bar.isConnected)mount(id);}
      finally{bar.inert=false;}
    };
  }
  return {open,mount};
})();
