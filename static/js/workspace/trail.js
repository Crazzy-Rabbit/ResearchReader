'use strict';
const Trail=(()=>{
  let prefs={},epoch='';
  const labels={read:'正文与附件',figure:'图表',highlight:'新增高亮',mark:'新增标记',change:'修改批注',note:'笔记版本'};
  const send=(id,position,key,figure='')=>{
    if(state.epoch!==key||!position)return;
    if(Replay.playing())return;
    const scene=figure?null:StudioTabs.capture();
    api('trail',{id,position,epoch:key,figure,scene:scene?.id===id||scene?.other===id?scene:null},false,true).catch(()=>{
      if(state.epoch===key&&!send.warned){send.warned=true;toast('部分阅读足迹暂未写入本机，请检查本地连接。');}
    });
  };
  function watch(pane,r,container){
    const key=state.epoch,space=pane.closest('.workspace');
    let timer,prior='',seen=false;
    const save=()=>{
      clearTimeout(timer);
      const pos=pane.snapshot?.();
      if(!pos||pos.dy==null||!pane.canReturnTo?.(pos)||!container.querySelector('canvas[data-rendered]'))return;
      const signature=[pos.digest,pos.page,pos.dy.toFixed(3),pos.dx?.toFixed(3),pos.zoom,pos.prefs?.columnSide].join('/');
      if(prior===signature)return;
      prior=signature;seen=true;send(r.id,pos,key);
    };
    const schedule=()=>{
      clearTimeout(timer);
      if(!document.hidden)timer=setTimeout(save,800);
    };
    const onHide=()=>{if(document.hidden){clearTimeout(timer);if(seen)save();}else schedule();};
    container.addEventListener('scroll',schedule,{passive:true});
    space.addEventListener('locationchange',schedule);
    space.addEventListener('supplementchange',schedule);
    document.addEventListener('visibilitychange',onHide);
    const finish=()=>{
      clearTimeout(timer);
      container.removeEventListener('scroll',schedule);
      document.removeEventListener('visibilitychange',onHide);
      space.removeEventListener('locationchange',schedule);
      space.removeEventListener('supplementchange',schedule);
      space.removeEventListener('readerclose',finish);pane.removeEventListener('readerclose',finish);
    };
    space.addEventListener('readerclose',finish);pane.addEventListener('readerclose',finish);
  }
  function figure(r,item){
    if(item.label)send(r.id,{digest:item.f.digest,page:item.page},state.epoch,String(item.label).slice(0,100));
  }
  const names=x=>(x.sections||[]).map(k=>FindText.sections[k]||({application:'应用分析'})[k]).filter(Boolean);
  async function render(){
    if(epoch!==state.epoch){prefs={};epoch=state.epoch;}
    heading('阅读足迹','按日期找回停留过的页面、图表、批注和笔记版本。','<button data-open-replay>'+icon('footprints')+'时间线回放</button>');
    $('[data-open-replay]').onclick=()=>Replay.pick($('.tr-filters [name=day]')?.value||'');
    page.innerHTML=`<form class="tr-filters panel">
      <label>日期<input type="date" name="day"></label>
      <label>科研项目<select name="project"><option value="">全部项目</option>${state.projects.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      <label>来源<select name="extra"><option value="">全部文献</option><option value="yes">看过附件</option><option value="no">未看附件</option></select></label>
      <label>活动<select name="activity"><option value="">全部活动</option><option value="read">阅读页面</option><option value="figure">查看图表</option><option value="mark">高亮与批注</option><option value="note">保存笔记</option></select></label>
      <label>检索<input type="search" name="term" placeholder="期刊、别名、标题或章节"></label>
      <button type="reset" class="plain">重置</button>
    </form><div id="tr-results" aria-live="polite"></div>`;
    const form=$('.tr-filters'),area=$('#tr-results');
    for(const k in prefs)if(form.elements[k])form.elements[k].value=prefs[k];
    form.onsubmit=e=>e.preventDefault();
    let data;
    try{data=await api('trail');}catch(e){area.textContent=e.message;return;}
    if(!area.isConnected||data.epoch!==state.epoch)return;
    const groups=new Map();
    for(const x of data.items){
      const r=record(x.paper);if(!r)continue;
      const key=x.day+'/'+x.paper;
      if(!groups.has(key))groups.set(key,{r,day:x.day,events:[],seen:false});
      const group=groups.get(key);
      group.events.push(x);group.seen||=!!x.extra;
    }
    let limit=40;
    const eventLabel=x=>{
      if(x.kind==='note')return (x.other?'对读笔记':'阅读笔记')+' · '+x.count+' 个版本';
      const what=x.kind==='figure'?x.tag:x.kind==='read'?names(x).join(' / '):labels[x.kind];
      return [x.extra?'附件':'正文','第 '+x.page+' 页',what].filter(Boolean).join(' · ');
    };
    function open(x){
      if(x.kind==='note'){
        if(x.other===x.paper&&record(x.paper)?.files.length)openSupplement(x.paper);
        else if(x.other&&record(x.other)?.pdf)compareDesk(x.paper,x.other);
        else detail(x.paper);
      }else if(x.kind==='figure')Atlas.open(x.paper,x.digest,x.tag);
      else openDesk(x.paper,{...x.pos,digest:x.digest,page:x.page});
    }
    function paint(){
      const f=prefs=Object.fromEntries(new FormData(form)),q=f.term.trim().toLowerCase();
      let html='',day='',count=0;const events=[];
      for(const g of groups.values()){
        const r=g.r;
        if(f.day&&f.day!==g.day||f.project&&!r.projects.includes(+f.project)||f.extra&&g.seen!==(f.extra==='yes'))continue;
        const hit=[code(r.id),r.alias,r.title,r.journal].join(' ').toLowerCase().includes(q);
        const rows=g.events.filter(x=>(hit||eventLabel(x).toLowerCase().includes(q))&&(!f.activity||(f.activity==='mark'?['mark','change','highlight'].includes(x.kind):x.kind===f.activity)));
        if(!rows.length||++count>limit)continue;
        if(day!==g.day){day=g.day;html+=`<h2>${day===state.today?'今天　':''}${esc(day)}</h2>`;}
        const latest=rows.find(x=>x.kind==='read')||rows[0];
        const action=(x,body)=>`<button class="plain" data-tr-index="${events.push(x)-1}">${body}</button>`;
        const types=new Map();
        for(const x of rows){const label=x.kind==='read'?'阅读页':labels[x.kind];types.set(label,(types.get(label)||0)+1);}
        html+=`<article class="tr-item panel">
          <div><small>${esc(rows[0].stamp.slice(11,16))}　${code(r.id)}</small>
            <button class="plain tr-name" data-tr-paper="${r.id}">${esc(r.alias||r.title)}</button>
            <small>${esc(r.journal||'')}${g.seen?'　·　已查看附件':''}</small>
          </div>${action(latest,icon('read')+esc(latest.kind==='read'?'上次位置 · 第 '+latest.page+' 页':'查看'))}
          <details><summary>${[...types].map(([k,n])=>k+' '+n).join('　·　')}</summary>
            ${rows.map(x=>action(x,`<time>${esc(x.stamp.slice(11,16))}</time>${esc(eventLabel(x))}`)).join('')}
          </details></article>`;
      }
      area.innerHTML=html+(count>limit?'<button id="tr-more">加载更多</button>':'')||'<p class="empty">暂无匹配的足迹。打开 PDF 并停留后会自动记录，不会标为已读。</p>';
      area.onclick=e=>{
        const b=e.target.closest('button');if(!b)return;
        if(b.id==='tr-more'){limit+=40;paint();}
        else if(b.dataset.trPaper)detail(+b.dataset.trPaper);
        else if(b.dataset.trIndex!=null)open(events[+b.dataset.trIndex]);
      };
    }
    form.oninput=()=>{limit=40;paint();};form.onreset=()=>setTimeout(paint,0);
    paint();
  }
  return {watch,figure,render};
})();
