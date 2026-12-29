'use strict';
const StudioUI=(()=>{
  const send=(op,fields={})=>api('studio',{epoch:state.epoch,op,...fields});
  function strip(strip,list,id,name,tabs){
    strip.insertAdjacentHTML('afterbegin',`<button class="plain su-toggle" title="切换横向或垂直标签栏" aria-label="切换垂直标签栏">
      <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="16" height="14" rx="3"/><path d="M8 3v14M4 7h2M4 10h2"/></svg></button>
      <button class="plain su-space" title="切换专题工作空间">${esc(id?name||'专题':'默认')} <span>⌄</span></button>`);
    const toggle=$('.su-toggle',strip);
    $('.su-space',strip).onclick=()=>Folio.groups();
    const vertical=localStorage.getItem('studio.vertical')==='1';
    Panes.rail(strip,list,tabs);
    TopicQueue.mount(id);
    modal.classList.toggle('su-vertical',vertical);
    toggle.setAttribute('aria-pressed',String(vertical));
    const line=$('header',modal);
    function height(){modal.style.setProperty('--su-top',line.offsetHeight+'px');}
    let width=Number(localStorage.getItem('studio.width'))||224;
    const size=()=>modal.style.setProperty('--su-width',width+'px');
    size();height();
    strip.watch?.disconnect();
    const observer=strip.watch=new ResizeObserver(height);observer.observe(line);
    $('.workspace',modal).addEventListener('readerclose',()=>observer.disconnect(),{once:true});
    const edge=document.createElement('div');edge.className='su-edge';edge.title='拖动调整标签栏宽度';strip.append(edge);
    edge.onpointerdown=e=>{
      edge.setPointerCapture(e.pointerId);
      edge.onpointermove=e=>{width=Math.max(166,Math.min(370,e.clientX-modal.getBoundingClientRect().left));size();};
      edge.onlostpointercapture=()=>{edge.onpointermove=null;localStorage.setItem('studio.width',width);};
    };
    toggle.onclick=()=>{
      const on=modal.classList.toggle('su-vertical');
      toggle.setAttribute('aria-pressed',String(on));localStorage.setItem('studio.vertical',on?'1':'0');
      height();
      $('.active:not([hidden]),.ln-group.ln-live[aria-expanded=false]',list)?.scrollIntoView({block:'nearest',inline:'nearest'});
    };
    for(const [i,el] of $$('.paper-tab',list).entries()){
      const t=tabs[i],btn=$('[role=tab]',el),r=record(t.id);
      const title=t.other?[r,record(t.other)].map(f=>f?.alias||f?.title).join(' / '):r.alias||r.title;
      const label=document.createElement('span');label.className='su-label';label.textContent=(t.mode==='supp'?'附件 · ':t.other?'对读 · ':'')+title;
      btn.append(label);el.title=title;FocusUI.preview(el,t);
    }
  }

  // Draw the visible pixels immediately, then render only the requested region from PDF.js.
  function loupe(pane,view,getDoc){
    const scope=new AbortController(),signal=scope.signal;
    const box=document.createElement('div');
    box.className='su-glass';box.hidden=true;
    box.innerHTML='<canvas width="640" height="396"></canvas><small></small>';
    pane.append(box);
    const glass=$('canvas',box),ctx=glass.getContext('2d');
    let locked=false,held=false,point=null,task,timer,serial=0,level=Number(localStorage.getItem('studio.mag'))||2.5;
    function cancel(){
      serial++;clearTimeout(timer);task?.cancel();task=null;box.hidden=true;
    }
    function paint(){
      cancel();
      if(!point||!(held||locked)||!modal.open||!pane.isConnected||$('dialog[open]:not(#modal)'))return;
      const {x,y}=point,sheet=document.elementFromPoint(x,y)?.closest('.sheet');
      if(!sheet||!view.contains(sheet))return;
      const src=$('canvas[data-rendered]',sheet),doc=getDoc();
      if(!src||!doc)return;
      const rect=src.getBoundingClientRect(),host=modal.getBoundingClientRect();
      const nx=(x-rect.left)/rect.width,ny=(y-rect.top)/rect.height;
      const w=glass.width,h=glass.height,sw=w*src.width/rect.width/level/2,sh=h*src.height/rect.height/level/2;
      box.hidden=false;
      const dx=x+box.offsetWidth+24<host.right?x+18:x-box.offsetWidth-18;
      box.style.left=Math.max(host.left+4,dx)+'px';
      box.style.top=Math.min(host.bottom-box.offsetHeight-5,Math.max(host.top+5,y-box.offsetHeight/2))+'px';
      $('small',box).textContent=level+'×　滚轮调节 · '+(locked?'Esc 退出':'松开 M 退出');
      glass.style.filter=getComputedStyle(src).filter;
      ctx.fillStyle='white';ctx.fillRect(0,0,w,h);
      ctx.drawImage(src,nx*src.width-sw/2,ny*src.height-sh/2,sw,sh,0,0,w,h);
      const id=serial;
      timer=setTimeout(async()=>{
        try{
          const page=await doc.getPage(+sheet.dataset.n);
          if(id!==serial)return;
          const scale=rect.width*level*2/page.getViewport({scale:1}).width;
          const viewport=page.getViewport({scale});
          const tile=document.createElement('canvas');tile.width=w;tile.height=h;
          task=page.render({canvas:tile,viewport,transform:[1,0,0,1,w/2-nx*viewport.width,h/2-ny*viewport.height]});
          await task.promise;
          if(id===serial){ctx.drawImage(tile,0,0);glass.dataset.sharp='1';task=null;}
        }catch{/* The existing page crop remains visible if the document changed. */}
      },65);
    }
    const stop=()=>{held=locked=false;cancel();};
    const listen=(el,key,fn,opts={})=>el.addEventListener(key,fn,{signal,...opts});
    listen(view,'pointermove',e=>{point={x:e.clientX,y:e.clientY};if(held||locked)paint();});
    listen(view,'pointerleave',()=>{point=null;cancel();});
    listen(view,'scroll',()=>{if(held||locked)paint();});
    listen(view,'wheel',e=>{
      if(box.hidden||!e.deltaY)return;
      e.preventDefault();e.stopImmediatePropagation();level=Math.max(1.5,Math.min(6,level+(e.deltaY>0?-.5:.5)));
      localStorage.setItem('studio.mag',level);paint();
    },{capture:true,passive:false});
    listen(window,'keydown',e=>{
      if(!pane.isConnected||!modal.open||$('dialog[open]:not(#modal)'))return;
      if(e.key==='Escape'&&(locked||held)){stop();e.preventDefault();e.stopImmediatePropagation();return;}
      if(!point||e.code!=='KeyM'||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.target.closest?.('textarea,input,select,[contenteditable]'))return;
      if(!e.repeat){held=true;paint();}e.preventDefault();e.stopImmediatePropagation();
    },{capture:true});
    listen(window,'keyup',e=>{if(e.code==='KeyM'){held=false;if(!locked)cancel();}});
    listen(window,'blur',stop);
    pane.loupe={toggle(){locked=!locked;if(locked)toast('将指针移到 PDF 上，滚轮调节倍率，Esc 退出');paint();},
      close(){stop();scope.abort();box.remove();}};
    return pane.loupe;
  }

  function fileOption(r){
    const paths=(r.source||'').split(/\r?\n/).filter(p=>/\.pdf$/i.test(p));
    if(!paths.length)return '';
    return `<div class="su-source"><select data-source-rename="${r.id}" aria-label="选择同步改名的原件">
      <option value="">仅修改库内别名</option>${paths.map(p=>`<option value="${esc(p)}">同步改名　${esc(p)}</option>`).join('')}</select>
      <button type="button" data-from-name="${r.id}" title="使用所选原件或首个原件文件名">取文件名</button></div>`;
  }

  function panel(title,html){
    const d=TempStack.panel(title,html);d.classList.add('su-panel','ln-panel');return d;
  }
  const duration=s=>s>=60?Math.floor(s/60)+' 分 '+s%60+' 秒':s+' 秒';
  async function timeline(pane){
    const pos=pane.snapshot();if(!pos)return;
    const digest=pos.digest;
    const d=panel('本文件阅读时间线',`<div class="su-map"></div><div class="fo-row"><small>正在读取…</small>
        <select><option value="">全部日期</option></select></div><div class="su-history"></div>`);
    try{
      const {events,marks,totals,visits}=await send('history',{digest});
      const pages=new Set([...events.map(x=>x.page),...Object.keys(totals).map(Number),...visits.map(x=>x.page),...marks.map(x=>x.page)]);
      const map=$('.su-map',d),dates=$('select',d),host=$('.su-history',d);
      const days=new Map();
      for(const x of [...events,...visits]){
        const time=x.stamp||x.minute,day=time.slice(0,10);
        if(!days.has(day))days.set(day,new Map());
        const log=days.get(day),entry=log.get(x.page)||{last:'',seconds:0};
        entry.seconds+=x.seconds||0;if(time>entry.last)entry.last=time;log.set(x.page,entry);
      }
      const sorted=[...days.keys()].sort().reverse();
      for(const day of sorted)dates.add(new Option(day,day));
      const count=n=>marks.filter(m=>m.page===n).length;
      const go=(page,rects=[])=>{d.close();Lens.jump(digest,+page,rects,null,pane);};
      function render(){
        const day=dates.value,log=days.get(day);
        map.innerHTML=Array.from({length:pane.pageCount()||0},(_,i)=>{
          const n=i+1,t=log?log.get(n)?.seconds||0:totals[n]||0;
          return `<button data-p="${n}" class="${count(n)?'marked':''}" style="--heat:${t?Math.min(92,28+Math.log2(t+1)*8):(log||pages).has(n)?18:0}%" title="第 ${n} 页 · ${duration(t)} · ${count(n)} 条批注" aria-label="第 ${n} 页"></button>`;
        }).join('');
        $('small',d).textContent=(log?log.size:pages.size)+' 页有记录 · '+duration(log?[...log.values()].reduce((a,b)=>a+b.seconds,0):Object.values(totals).reduce((a,b)=>a+b,0))+' · 圆点表示有批注';
        host.innerHTML=(day?[day]:sorted).map(k=>`<h3>${k}</h3><div class="su-times">${[...days.get(k)].sort((a,b)=>b[1].last.localeCompare(a[1].last)).map(([n,x])=>`<button data-p="${n}"><small>${x.last.slice(11,16)}</small>第 ${n} 页${x.seconds?' · '+duration(x.seconds):''}${count(n)?' •':''}</button>`).join('')}</div>`).join('')+
         (marks.length?'<h3>本文件全部批注</h3>':'')+marks.map(m=>`<button class="su-mark" data-mark="${m.id}">第 ${m.page} 页　${esc(m.note||m.quote||'定位批注')}</button>`).join('')+
         '<p>深色代表停留时间较长。日期按每页当天最后一条记录显示，旧版累计时长仅计入全部日期。</p>';
      }
      d.addEventListener('click',e=>{
        const b=e.target.closest('button');if(!b)return;
        if(b.dataset.p)go(b.dataset.p);
        if(b.dataset.mark){const m=marks.find(x=>x.id===+b.dataset.mark);go(m.page,m.rects);}
      });
      dates.onchange=render;render();
    }catch(e){$('[role=alert]',d).textContent=e.message;}
  }

  async function backlog(rows){
    const unread=rows.filter(r=>!r.read_date&&r.pdf);
    if(!unread.length)return toast('当前范围没有未读 PDF');
    const d=panel('未读整理',`<div class="fo-row"><select aria-label="范围"><option>未读与在读</option><option>未打开</option><option>已收藏</option><option>稍后阅读</option><option>30 天未打开</option><option>已归档</option></select>
      <select aria-label="排序"><option>最久未打开</option><option>最近打开</option><option>收藏时间</option><option>阅读进度</option><option>最早加入</option></select></div>
      <div class="fo-row"><button class="plain" data-all>全选</button><small></small><button class="primary" data-batch>快速筛读</button></div><div class="su-history"></div>`);
    const [filter,sort]=$$('select',d),host=$('.su-history',d),batch=$('[data-batch]',d);
    const selected=new Set();
    try{
      const {stars,last,decisions}=await send('backlog');
      const data=unread.map(r=>{
        const {file,p}=Reading.last(r);
        const opened=last[r.id]?Date.parse(last[r.id].replace(' ','T').slice(0,19)):Math.floor(p.tick/1000);
        return {r,p,file,time:opened||0,star:stars[r.id]||'',archive:decisions[r.id]==='归档'};
      });
      let items;
      const format=t=>t?new Date(t).toLocaleDateString('zh-CN'):'未打开';
      function update(){
        $('small',d).textContent=items.length+' 篇 · 已选 '+selected.size;
        batch.disabled=!items.length;batch.textContent=selected.size?'筛读所选':'筛读全部';
        $('[data-all]',d).textContent=selected.size&&selected.size===items.length?'取消全选':'全选';
      }
      function render(){
        selected.clear();
        items=data.filter(x=>(filter.selectedIndex===5?x.archive:!x.archive)&&
          [true,!x.time,x.r.favorite,x.p.queued,Date.now()-x.time>=2592000000,true][filter.selectedIndex]);
        items.sort((a,b)=>[a.time-b.time,b.time-a.time,Number(b.r.favorite)-Number(a.r.favorite)||b.star.localeCompare(a.star),b.p.percent-a.p.percent,
          String(a.r.added_at).localeCompare(String(b.r.added_at))][sort.selectedIndex]);
        host.innerHTML=items.map(({r,p,time,star})=>`<div class="su-unread"><input type="checkbox" aria-label="选择 ${code(r.id)}" value="${r.id}">
          <button data-open="${r.id}"><b>${esc(r.alias||r.title)}</b><small>${code(r.id)}　${Reading.phase(r)}　${format(time)}${r.favorite?'　收藏 '+(star.slice(0,10)||'时间未知'):''}　${p.page} / ${p.total||'–'} 页</small>
          <i style="--progress:${p.percent}%"></i></button></div>`).join('')||'<p>当前条件下没有文献。</p>';
        update();
      }
      host.onchange=e=>{if(e.target.checked)selected.add(+e.target.value);else selected.delete(+e.target.value);update();};
      host.onclick=e=>{
        const btn=e.target.closest('[data-open]');if(!btn)return;
        const {r,file}=items.find(x=>x.r.id===+btn.dataset.open);
        d.close();openDesk(r.id,Reading.anchor(file)||{digest:file.digest,page:1});
      };
      filter.onchange=sort.onchange=render;
      $('[data-all]',d).onclick=()=>{
        const on=selected.size!==items.length;selected.clear();
        for(const input of $$('input',host)){input.checked=on;if(on)selected.add(+input.value);}
        update();
      };
      batch.onclick=()=>{d.close();Skim.start(items.filter(x=>!selected.size||selected.has(x.r.id)).map(x=>x.r));};
      render();
    }catch(e){$('[role=alert]',d).textContent=e.message;}
  }
  return {send,strip,loupe,timeline,backlog,fileOption};
})();
