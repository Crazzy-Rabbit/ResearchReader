'use strict';
const FocusUI=(()=>{
  const send=(op='list',fields={})=>api('focus',{epoch:state.epoch,op,...fields});
  const names={rows:'上下',columns:'左右',three:'主次三区',four:'四宫格'};
  const source=p=>p&&state.records.find(r=>r.digest===p.digest||r.files.some(f=>f.digest===p.digest));
  const clamp=x=>Math.min(1,Math.max(0,x));
  const label=(r,p)=>(r.digest===p.digest?'正文':'附件')+' p.'+p.page;
  function viewport(pane,pos){
    const view=$('[data-part=paper-view]',pane),page=view?.children[pos.page-1];
    if(!page?.offsetHeight)return null;
    const a=page.getBoundingClientRect(),b=view.getBoundingClientRect();
    const rect=[(b.left-a.left)/a.width,(b.top-a.top)/a.height,
      (b.left+view.clientWidth-a.left)/a.width,(b.top+view.clientHeight-a.top)/a.height].map(clamp);
    return rect[2]>rect[0]&&rect[3]>rect[1]?rect:null;
  }
  async function image(host,paper,p,rect){
    try{
      if(!host.isConnected)return;
      const {jpg}=await api('evidence-page',{epoch:state.epoch,paper,digest:p.digest,page:p.page});
      if(!host.isConnected)return;
      const img=new Image();img.src='data:image/jpeg;base64,'+jpg;await img.decode();
      const [l,t,r,b]=rect?.length?rect:[0,0,1,1],w=(r-l)*img.width,h=(b-t)*img.height;
      const canvas=document.createElement('canvas'),scale=Math.min(1,440/w,560/h);
      canvas.width=Math.max(1,w*scale);canvas.height=Math.max(1,h*scale);
      canvas.getContext('2d').drawImage(img,l*img.width,t*img.height,w,h,0,0,canvas.width,canvas.height);
      host.replaceChildren(canvas);
    }catch{host.textContent='暂无预览';}
  }
  async function choices(paper){
    const {items}=await send();
    return items.filter(x=>x.paper===paper&&x.kind==='spot'&&Scenes.valid(x.view)).map(x=>({
      ...x.view.sources[0],position:x.view.sources[0],title:'快照 · '+x.title,id:-x.id
    }));
  }
  async function shelf(pane,start='spot'){
    const pos=pane?.snapshot?.(),r=source(pos),rect=r&&viewport(pane,pos);
    const current=r?structuredClone(StudioTabs.capture()):null;
    const multi=current?.mode==='single'&&current.split&&current.id===r.id&&current.sources.every(Boolean);
    const d=TempStack.panel('阅读快照与布局',`<div class="fx-tabs">
      <button data-kind="spot">区域快照</button><button data-kind="layout">对照布局</button><button data-kind="compare">跨文献对照</button>
      ${r?'<label><input type="checkbox" checked> 仅本文</label>':''}</div>
      <form class="fx-save"><div><small></small><input aria-label="收藏名称" required maxlength="80"></div><button class="primary">保存</button></form>
      <input type="search" placeholder="搜索名称、标题、别名或编号" aria-label="搜索收藏">
      <div class="fx-list"></div>`);
    d.classList.add('pn-panel','fx-shelf');
    const list=$('.fx-list',d),form=$('form',d),title=$('input',form),q=$('input[type=search]',d);
    const only=$('input[type=checkbox]',d),msg=$('[role=alert]',d);
    let kind=start,items=[],busy=false,observer;
    const compare=CompareSpots.attach(d,pane,image);
    function render(){
      observer?.disconnect();
      compare.show(kind==='compare',items,q.value);
      if(kind==='compare'){list.replaceChildren();return;}
      const rows=items.filter(x=>{
        const a=record(x.paper);
        return a&&x.kind===kind&&(!only?.checked||r.id===x.paper)&&
          [x.title,a.alias,a.title,code(x.paper)].join(' ').toLowerCase().includes(q.value.trim().toLowerCase());
      });
      list.innerHTML=rows.map(x=>{
        const a=record(x.paper),t=x.view,p=t.sources[0],ok=Scenes.valid(t);
        const detail=kind==='layout'?names[t.regions]+' · '+t.sources.map(s=>label(a,s)).join(' / '):
          label(a,p)+' · '+Math.round(p.zoom*100)+'%';
        return `<article data-save-id="${x.id}">
          <button class="plain fx-open" ${ok?'':'disabled'}><span class="fx-art" data-art="${t.regions||'one'}">${t.sources.map(()=>'<i></i>').join('')}</span>
          <span><b>${esc(x.title)}</b><small>${esc(ok?detail:'原文件已变更')}</small>
          <small>${code(x.paper)} · ${esc(a.alias||a.title)}</small></span></button>
          ${ok&&kind==='spot'?'<button class="plain" data-cs-edit>微调</button>':''}
          <button class="plain" data-rename>改名</button><button class="plain" data-remove>移除</button></article>`;
      }).join('')||`<p class="empty">${q.value?'未找到匹配项':kind==='spot'?'将页面缩放到合适位置，保存当前可见区域。':'在「分屏」中设置好各区后，即可收藏布局。'}</p>`;
      observer=new IntersectionObserver(entries=>{
        for(const {target,isIntersecting} of entries)if(isIntersecting){
          observer.unobserve(target);
          const x=rows.find(o=>o.id===+target.dataset.saveId);
          if(x&&Scenes.valid(x.view))$$('.fx-art i',target).forEach((host,i)=>image(host,x.paper,x.view.sources[i],x.rect));
        }
      },{root:list});
      for(const card of $$('article',list))observer.observe(card);
    }
    d.addEventListener('close',()=>observer?.disconnect());
    function mode(k){
      kind=k;
      for(const b of $$('[data-kind]',d))b.setAttribute('aria-pressed',String(k===b.dataset.kind));
      if(only)only.parentNode.hidden=k==='compare';
      form.hidden=k==='compare'||!(k==='spot'?rect:multi);
      if(!form.hidden){
        $('small',form).textContent=k==='spot'?label(r,pos)+' · 保存当前页可见区域':names[current.regions]+' · 保存各区位置、缩放和分隔比例';
        title.placeholder=k==='spot'?'如 公式 3 · 协方差矩阵':'如 方法、参数与结果';
      }
      render();
    }
    for(const b of $$('[data-kind]',d))b.onclick=()=>mode(b.dataset.kind);
    if(only)only.onchange=render;
    q.oninput=render;
    async function change(op,fields){
      if(busy)return;
      busy=true;msg.textContent='';$('button',form).disabled=true;
      try{
        items=(await send(op,fields)).items;
        if(op==='save'){title.value=q.value='';toast('已保存到本机');}
        render();
      }catch(err){msg.textContent=err.message;}
      finally{busy=false;$('button',form).disabled=false;}
    }
    form.onsubmit=e=>{
      e.preventDefault();if(form.hidden||busy)return;
      change('save',{kind,title:title.value,rect,view:kind==='spot'?{id:r.id,mode:'single',sources:[pos]}:current});
    };
    list.onclick=async e=>{
      const b=e.target.closest('button'),x=items.find(x=>x.id===+b?.closest('article')?.dataset.saveId);
      if(!x||busy)return;
      const key={id:x.id,stamp:x.stamp};
      if(b.matches('[data-cs-edit]')){
        ClipShelf.adjust(x,next=>change('crop',{...key,rect:next.rect}));
      }else if(b.matches('[data-remove]')){
        if(await ask('移除「'+x.title+'」？','仅移除这项收藏，原文和笔记都会保留。','移除',true))change('remove',key);
      }else if(b.matches('[data-rename]')){
        const panel=TempStack.panel('重命名收藏','<form class="fx-save"><input required maxlength="80" aria-label="新名称"><button class="primary">确定</button></form>');
        const field=$('input',panel);field.value=x.title;field.select();
        $('form',panel).onsubmit=evt=>{evt.preventDefault();if(!field.value.trim())return;panel.close();change('rename',{...key,title:field.value});};
      }else if(!StudioTabs.busy()){
        d.close();
        if(x.kind==='spot'){
          ClipShelf.jump(x,pane);
        }else{
          if(modal.open&&modal.classList.contains('desk')){StudioTabs.persist();const old=StudioTabs.capture();if(old)Scenes.point(old);}
          StudioTabs.visit(x.view,true);
        }
      }
    };
    mode(start);await change('list');
  }

  function preview(el,t){
    const button=$('[role=tab]',el),title=button.title;
    let timer,card;
    function clear(){
      clearTimeout(timer);card?.remove();card=null;
      button.title=title;el.title=title;
    }
    el.addEventListener('pointerenter',e=>{
      if(e.buttons||!modal.classList.contains('su-vertical'))return;
      el.removeAttribute('title');button.removeAttribute('title');
      timer=setTimeout(()=>{
        if(!el.isConnected||!el.matches(':hover')||!modal.classList.contains('su-vertical'))return;
        const tab=el.classList.contains('active')?StudioTabs.capture()||t:t;
        const i=tab.selectedPane||0,r=record(i&&tab.other?tab.other:tab.id);
        if(!r)return;
        const p=tab.sources?.[i]||{digest:r.digest,page:state.positions[r.digest]||1};
        card=document.createElement('div');card.className='fx-tab-card';
        card.innerHTML=`<small>${code(r.id)}　${esc(label(r,p))}</small><strong>${esc(r.alias||r.title)}</strong>
          <div></div>${r.alias&&r.title!==r.alias?`<small>${esc(r.title)}</small>`:''}`;
        $('.workspace',modal).append(card);
        const box=el.getBoundingClientRect(),edge=el.closest('.paper-tabs').getBoundingClientRect();
        card.style.left=Math.min(edge.right+8,innerWidth-246)+'px';
        card.style.top=Math.max(8,Math.min(innerHeight-card.offsetHeight-10,box.top-28))+'px';
        image($('div',card),r.id,p);
      },400);
    });
    for(const evt of ['pointerleave','pointerdown','dragstart','pointercancel'])el.addEventListener(evt,clear);
    const track=el.closest('.paper-tabs');
    el.addEventListener('pointerenter',()=>track.addEventListener('scroll',clear,true));
    el.addEventListener('pointerleave',()=>track.removeEventListener('scroll',clear,true));
  }

  // Map the whitespace-insensitive offsets used by PDF search back to readable text.
  function textMap(raw,fold){
    const offsets=[];let i=0;
    for(const ch of raw){
      const count=ch.charCodeAt(0)<128?(ch.trim()?1:0):fold(ch).length;
      for(let n=count;n>0;n--)offsets.push(i);
      i+=ch.length;
    }
    offsets.push(i);
    return (offset,n)=>{
      const a=offsets[offset]??offset,b=offsets[offset+n]??a+n;
      const match=raw.slice(a,b).trimEnd();
      return [raw.slice(Math.max(0,a-52),a),match,raw.slice(a+match.length,b+72)];
    };
  }
  function navigation(pane,container,move){
    const bar=document.createElement('div');
    bar.className='fx-track';bar.hidden=true;container.after(bar);
    let raf=0,bubble,closeTimer;
    const close=()=>{bubble?.remove();bubble=null;};
    const later=()=>{clearTimeout(closeTimer);closeTimer=setTimeout(close,150);};
    function paint(hits,current,total){
      cancelAnimationFrame(raf);close();
      if(!hits.length){bar.hidden=true;bar.replaceChildren();return;}
      bar.hidden=false;
      raf=requestAnimationFrame(()=>{
        if(!bar.isConnected)return;
        const bins=new Map(),count=Math.max(1,Math.floor(bar.clientHeight/12));
        hits.forEach((hit,i)=>{
          const k=Math.min(count-1,Math.floor(count*(hit.n-1+hit.y)/total));
          if(!bins.has(k))bins.set(k,[]);
          bins.get(k).push(i);
        });
        bar.replaceChildren();
        for(const [k,indices] of [...bins].sort(([a],[b])=>a-b)){
          const btn=document.createElement('button'),first=indices[0],hit=hits[first];
          btn.type='button';btn.className='plain';btn.style.top=100*(k+.5)/count+'%';
          btn.ariaLabel='第 '+hit.n+' 页附近 · '+indices.length+' 处匹配';
          if(hit.term?.chip){
            const colors=[...new Set(indices.map(i=>hits[i].term.color))];
            btn.dataset.mfColor=hit.term.color;
            if(colors.length>1){
              const stops=colors.map((c,i)=>'var(--mf-'+c+') '+(i*100/colors.length)+'% '+((i+1)*100/colors.length)+'%');
              btn.style.setProperty('--mf-fill','linear-gradient(90deg,'+stops.join(',')+')');
            }
          }
          if(indices.includes(current))btn.setAttribute('aria-current','true');
          function show(){
            clearTimeout(closeTimer);close();
            bubble=document.createElement('div');bubble.className='fx-hits';
            const add=(from=0)=>{
              for(const index of indices.slice(from,from+20)){
                const h=hits[index],item=document.createElement('button');
                item.className='plain';
                if(h.term?.chip)item.dataset.mfColor=h.term.color;
                const [before,match,after]=h.context();
                item.innerHTML=`<b>第 ${h.n} 页 · 第 ${index+1} 处</b><span>${esc(before)}<mark>${esc(match)}</mark>${esc(after)}</span>`;
                item.onclick=()=>move(index);bubble.append(item);
              }
              if(indices.length>from+20){
                const more=document.createElement('button');more.textContent='更多匹配';
                more.onclick=()=>{more.remove();add(from+20);};bubble.append(more);
              }
            };
            add();bar.append(bubble);
            bubble.style.top=Math.max(0,Math.min(bar.clientHeight-bubble.offsetHeight,btn.offsetTop-36))+'px';
            bubble.onpointerenter=()=>clearTimeout(closeTimer);bubble.onpointerleave=later;
            bubble.onfocusin=()=>clearTimeout(closeTimer);
          }
          btn.onpointerenter=btn.onfocus=show;
          btn.onpointerleave=btn.onblur=later;
          btn.onclick=()=>move(indices.includes(current)?indices[(indices.indexOf(current)+1)%indices.length]:first);
          bar.append(btn);
        }
      });
    }
    pane.addEventListener('readerclose',()=>{cancelAnimationFrame(raf);clearTimeout(closeTimer);close();},{once:true});
    return paint;
  }

  // The free-text request never reads the PDF, text selection, clipboard or editor state.
  let answer='',pending=false,problem='';
  function question(){
    const old=$('.fx-ask',modal);
    if(old){old.remove();return;}
    const panel=document.createElement('div');panel.className='fx-ask';panel.setAttribute('role','complementary');
    panel.innerHTML=`<div><strong>问 Codex</strong><button class="plain" aria-label="收起">${icon('close')}</button></div>
      <small>联网 · 不附加文献、选区或笔记。请勿输入隐私内容。Codex 可能附带全局指令与运行环境信息。</small>
      <textarea aria-label="输入问题" maxlength="800" rows="3" spellcheck="false" autocomplete="off" placeholder="例如，如何理解随机效应模型的假设？"></textarea>
      <div><button class="plain" data-clean>清空</button><button class="primary" data-send>预览问题</button></div>
      <section aria-live="polite"></section>`;
    modal.append(panel);
    const input=$('textarea',panel),send=$('[data-send]',panel);
    const form=ResearchQuestion.attach(panel);
    form.menu.onchange=()=>{form.select();answer=problem='';update();input.focus();};
    $('button',panel).onclick=()=>panel.remove();
    input.oninput=form.other.oninput=()=>{form.change();send.disabled=!form.prompt()||pending;};
    form.other.ondrop=form.other.onpaste=input.ondrop=input.onpaste=e=>{e.preventDefault();toast('为保护文献和笔记，请手动输入问题');};
    panel.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();panel.remove();}};
    $('[data-clean]',panel).onclick=()=>{form.clear();answer=problem='';update();};
    function update(){
      send.disabled=pending||!form.prompt();input.disabled=form.other.disabled=form.menu.disabled=pending;$('[data-clean]',panel).disabled=pending;
      $('section',panel).textContent=pending?'正在等待 Codex，可收起继续阅读…':problem||answer;
    }
    panel.update=update;update();input.focus();
    send.onclick=async()=>{
      const question=form.prompt();
      if(!question||pending)return;
      if(!await ask('将下列问题发给在线 Codex？',question,'确认发送'))return;
      pending=true;answer=problem='';update();
      try{answer=(await api('reader-ask',{epoch:state.epoch,question,confirm:true})).answer;}
      catch(err){problem=err.message;}
      finally{
        pending=false;
        const open=$('.fx-ask',modal);
        if(open)open.update();else toast(problem||'Codex 已回答 · Alt+J 查看');
      }
    };
  }
  document.addEventListener('keydown',e=>{
    if(e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&e.code==='KeyJ'&&modal.open&&
       modal.classList.contains('desk')&&!$('dialog[open]:not(#modal)')){
      e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)question();
    }
  },true);
  return {shelf,preview,choices,navigation,textMap,question};
})();
