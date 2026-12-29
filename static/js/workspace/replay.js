'use strict';
const Replay=(()=>{
  const kinds={read:'阅读',figure:'图表',highlight:'高亮',mark:'标记',change:'修改批注'};
  let active=null;
  function pick(day){
    if(active?.open)return;
    const epoch=state.epoch;
    const d=active=TempStack.panel('阅读时间线',`<div class="rpl-head">
      <button data-rpl-day="-1" title="前一天" aria-label="前一天">‹</button>
      <input type="date" aria-label="日期" max="${state.today}">
      <button data-rpl-day="1" aria-label="后一天" title="后一天">›</button>
      <input type="search" placeholder="筛选标题、别名或图号" aria-label="筛选足迹">
      <select aria-label="活动类型"><option value="">全部活动</option><option value="extra">附件</option><option value="figure">图表</option><option value="mark">批注</option></select>
      </div><div class="rpl-grid"><div class="rpl-log"></div>
      <div class="rpl-stage"><div class="rpl-paper"></div><div class="rpl-info"></div></div></div>
      <div class="rpl-foot"><span class="muted"></span><button data-rpl-prev>上一步</button>
        <button data-rpl-play>播放</button><button data-rpl-next>下一步</button>
        <button class="primary" data-rpl-go>回到现场</button></div>`);
    d.classList.add('replay-panel');
    const q=s=>$(s,d),date=q('[type=date]'),log=q('.rpl-log'),stage=q('.rpl-paper'),info=q('.rpl-info');
    const play=q('[data-rpl-play]'),prev=q('[data-rpl-prev]'),next=q('[data-rpl-next]'),go=q('[data-rpl-go]');
    const title=x=>{const r=record(x.paper);return r?.alias||r?.title||code(x.paper);};
    const label=x=>[x.extra?'附件':'正文','第 '+x.page+' 页',x.tag||kinds[x.kind]].filter(Boolean).join(' · ');
    let all=[],rows=[],i=0,timer,auto=false,generation=0,requestId=0;
    date.value=day||state.today;
    function toggle(on=false){
      clearTimeout(timer);auto=on;
      play.textContent=on?'暂停':'播放';play.setAttribute('aria-pressed',String(on));
    }
    d.addEventListener('close',()=>{toggle();if(active===d)active=null;});
    async function show(idx){
      const ticket=++generation;
      clearTimeout(timer);
      i=idx;
      const x=rows[i];
      prev.disabled=i<=0;next.disabled=i>=rows.length-1;play.disabled=rows.length<2;
      go.disabled=!x||!record(x.paper);
      q('.rpl-foot span').textContent=x?(i+1)+' / '+rows.length:'';
      q('[data-step][aria-current]')?.removeAttribute('aria-current');
      const b=q('[data-step="'+idx+'"]');
      if(b){b.setAttribute('aria-current','step');b.scrollIntoView({block:'nearest'});}
      stage.replaceChildren();info.textContent='';
      if(!x)return;
      const layout=x.scene?.mode==='supp'?'正文与附件':x.scene?.mode==='pair'?'双篇对读':'';
      info.textContent=[label(x),layout,!x.id?'旧版页码记录':''].filter(Boolean).join(' · ');
      const im=new Image();im.alt=title(x)+' 第 '+x.page+' 页';
      try{
        const {jpg}=await api('evidence-page',{epoch,paper:x.paper,digest:x.digest,page:x.page});
        im.src='data:image/jpeg;base64,'+jpg;
        await im.decode();
        if(ticket!==generation||!d.open)return;
        stage.replaceChildren(im);
      }catch{
        if(ticket!==generation||!d.open)return;
        stage.textContent='这一页暂时无法预览';
      }
      if(auto&&i<rows.length-1)timer=setTimeout(()=>show(i+1),2300);
      else toggle();
    }
    function filter(){
      toggle();
      const needle=q('[type=search]').value.trim().toLowerCase(),type=q('select').value;
      rows=all.filter(x=>{
        if(type==='extra'&&!x.extra||type==='figure'&&x.kind!=='figure'||type==='mark'&&!['mark','change','highlight'].includes(x.kind))return false;
        const r=record(x.paper);
        return [title(x),r?.title,code(x.paper),x.tag].join(' ').toLowerCase().includes(needle);
      });
      log.innerHTML=rows.map((x,j)=>`<button class="plain" data-step="${j}"><time>${esc(x.stamp.slice(11,16))}</time><span>${esc(title(x))}<small>${esc(label(x))}</small></span></button>`).join('')||'<p class="muted">'+(all.length?'没有匹配的足迹':'这天还没有阅读足迹')+'</p>';
      show(0);
    }
    async function load(){
      if(!date.value||!date.validity.valid)return;
      const ticket=++requestId;
      q('[data-rpl-day="1"]').disabled=date.value>=state.today;
      q('[role=alert]').textContent='';all=[];filter();log.textContent='正在读取…';
      try{
        const result=await api('reading-log',{epoch,op:'day',day:date.value});
        if(d.open&&ticket===requestId){all=result.items;filter();}
      }catch(err){if(ticket===requestId){log.textContent='';q('[role=alert]').textContent=err.message;}}
    }
    for(const b of $$('[data-rpl-day]',d))b.onclick=()=>{date.stepUp(+b.dataset.rplDay);load();};
    date.onchange=load;q('[type=search]').oninput=filter;q('select').onchange=filter;
    log.onclick=e=>{const b=e.target.closest('[data-step]');if(b){toggle();show(+b.dataset.step);}};
    play.onclick=()=>{toggle(!auto);if(auto)show(i===rows.length-1?0:i);};
    prev.onclick=()=>{toggle();show(i-1);};next.onclick=()=>{toggle();show(i+1);};
    go.onclick=()=>{
      const x=rows[i];if(epoch!==state.epoch||!x)return;
      toggle();d.close();
      if(x.scene?.key&&Scenes.valid(x.scene))StudioTabs.visit(x.scene,true);
      else openDesk(x.paper,{...x.pos,digest:x.digest,page:x.page});
    };
    load();
  }
  return {pick,playing:()=>!!active?.open};
})();
