'use strict';
const Lens=(()=>{
  const send=(op,fields={},keep=false)=>api('lens',{epoch:state.epoch,op,...fields},false,keep);
  const panel=(name,body,cls='')=>{
    const box=TempStack.panel(name,body);
    box.classList.add('ln-panel');if(cls)box.classList.add(cls);
    return box;
  };
  const source=id=>state.records.find(r=>r.digest===id||r.files.some(f=>f.digest===id));
  const named=(r,d)=>r?.digest===d?'正文':r?.files.find(f=>f.digest===d)?.edition_name||'附件';
  function jump(digest,page,rects=[],pos=null,preferred=null){
    const r=source(digest);
    if(!r)return toast('该文件不在当前文献库中');
    const target=pos||{digest,page,proof:rects,dy:rects.length?Math.max(0,rects[0][1]-.16):0};
    const pane=[preferred,...$$('#modal .workspace .reader')].find(p=>p?.isConnected&&p.snapshot?.()?.digest===digest);
    if(!pane||!modal.open)return openDesk(r.id,target);
    const view=$('[data-part=paper-view]',pane);
    view.jumpSource(target);
    pane.closest('.workspace').activatePane?.(pane);
    if(!rects.length)return;
    const light=(retry=0)=>{
      if(!view.isConnected||pane.snapshot()?.digest!==digest)return;
      const leaf=view.children[page-1];
      if(!leaf?.querySelector('canvas[data-rendered]')){if(retry<70)setTimeout(()=>light(retry+1),60);return;}
      const x=leaf.offsetLeft+rects[0][0]*leaf.offsetWidth;
      if(x<view.scrollLeft||x>view.scrollLeft+view.clientWidth*.9)view.scrollLeft=x-view.clientWidth*.12;
      Trace.paint(leaf,rects);
    };
    requestAnimationFrame(()=>light());
  }

  const symbols=(r,epoch,digest,op,fields={})=>api('symbols/'+r.id,{epoch,digest,op,...fields});
  function bindSymbol(src,quote){
    const r=source(src.digest),epoch=state.epoch;
    if(!r||!src.rects?.length)return;
    const d=panel('将选段设为定义',`<form class="ln-query"><input aria-label="关联符号" maxlength="64" placeholder="输入符号，如 β、N_eff" required>
      <button class="primary" data-sym-save>关联</button></form>
      <div class="ln-sub">适用于本文与附件 · 区分大小写 · 同名符号可以有多处定义</div>
      <section class="ln-hits"><div class="ln-own"><b>${esc(named(r,src.digest))} · 第 ${src.page} 页</b>${esc(quote)}</div></section>`);
    const input=$('input',d),form=$('form',d);
    form.onsubmit=async e=>{
      e.preventDefault();if(form.inert)return;
      const term=input.value.trim();
      form.inert=true;
      try{
        await symbols(r,epoch,src.digest,'bind',{symbol:term,page:src.page,rects:src.rects,quote});
        d.close();toast('已关联 '+term+' · Alt + Q 可查看本文定义');
      }catch(err){$('[role=alert]',d).textContent=err.message;}
      finally{form.inert=false;}
    };
    input.focus();
  }
  async function lookup(pane,term='',selected=null){
    const pos=selected||pane.snapshot();
    if(!pos?.digest)return;
    const r=source(pos.digest),epoch=state.epoch;if(!r)return;
    const d=panel('文内速查',`<form class="ln-query"><input aria-label="缩写或符号" maxlength="64" value="${esc(term)}" placeholder="输入 LD、β、h² 或 N_eff" required><button class="primary">查找</button></form>
      <div class="ln-sub">${code(r.id)}　正文与附件 · 区分大小写 · 选中原文可设为定义</div>
      <section class="ln-hits"></section>
      <footer><button class="plain" data-sym-list>已关联定义</button><button class="plain" data-term>术语与全库</button><button class="plain" data-formulas>公式回看</button><button data-note>记录释义</button></footer>`,'ln-lookup');
    const input=$('input',d),out=$('.ln-hits',d),error=$('[role=alert]',d);
    const ref={paper:r.id,digest:pos.digest,page:pos.page};
    const leave=fn=>{if(!input.value.trim())return input.focus();d.close();fn(input.value.trim());};
    $('[data-term]',d).onclick=()=>leave(q=>Consult.term(q,ref));
    $('[data-formulas]',d).onclick=()=>leave(q=>Equations.open(pane,{symbol:q}));
    $('[data-note]',d).onclick=()=>leave(q=>Lexicon.open(q,ref));
    const fileName=id=>id===r.digest?'正文':r.files.find(f=>f.digest===id)?.alias||named(r,id);
    function follow(x){
      d.close();
      const rects=x.rects||(x.rect?[x.rect]:[]);
      if(pos.digest===r.digest&&x.digest!==r.digest&&!$$('.workspace .reader',modal).some(p=>p.snapshot()?.digest===x.digest)){
        return openSupplement(r.id,x.digest,pane.snapshot(),{digest:x.digest,page:x.page,proof:rects,dy:Math.max(0,(rects[0]?.[1]||0)-.12)});
      }
      jump(x.digest,x.page,rects,null,pane);
    }
    let seq=0,links;
    function confirmed(list,all=false){
      const el=$('.sym-links',d);
      el.innerHTML=list.length?`<h3>${all?'本文已关联定义':'已确认的定义'} · ${list.length}</h3>`+list.map((x,i)=>`<div class="sym-row">
        <button class="ln-hit" data-sym-follow="${i}"><small>${esc(x.symbol)}　·　${esc(fileName(x.digest))} · 第 ${x.page} 页</small><span>${esc(x.quote)}</span></button>
        <button class="plain" data-sym-del="${i}" title="解除关联">解除</button></div>`).join(''):all?'<p>尚未关联符号。选中定义所在的句子，点「设为定义」并输入符号。</p>':'';
      el.onclick=async e=>{
        const b=e.target.closest('button');if(!b)return;
        const x=list[+(b.dataset.symFollow??b.dataset.symDel)];
        if(b.dataset.symFollow!=null)return follow(x);
        if(await ask('解除这条定义关联？','原文、笔记和其他定义均保留。','解除',true)){
          try{
            links=await symbols(r,epoch,x.digest,'unlink',{id:x.id});
            if(el.isConnected)confirmed(all?links:links.filter(t=>t.symbol===x.symbol),all);
          }catch(err){error.textContent=err.message;}
        }
      };
    }
    async function run(all=false){
      const q=input.value.trim(),token=++seq;
      error.textContent='';
      out.innerHTML='<div class="sym-links"></div><div class="sym-main"></div><div class="sym-other"></div><div class="sym-rest"></div>';
      const main=$('.sym-main',out),other=$('.sym-other',out),rest=$('.sym-rest',out);
      try{
        links=await symbols(r,epoch,pos.digest,'links');
        if(!d.open||token!==seq)return;
        if(all||!q){confirmed(links,true);return;}
        const symbol=q.normalize('NFKC').replace(/\u00ad/g,'').replace(/\s+/g,' ');
        const renderLinks=()=>confirmed(links.filter(t=>t.symbol===symbol));
        renderLinks();
        main.textContent='正在本机查找原句…';
        const data=await send('lookup',{epoch,digest:pos.digest,term:q});
        if(!d.open||token!==seq)return;
        let list=data.items.map(x=>({...x,digest:pos.digest}));
        const first=list.find(x=>x.tag)||list[0],others=list.filter(x=>x!==first);
        const hit=x=>`<div class="sym-row"><button class="ln-hit" data-idx="${list.indexOf(x)}"><small>${esc(fileName(x.digest))} · 第 ${x.page} 页${x.ocr?' · OCR':''} · ${esc(x.tag||'出现位置')}</small><span>${esc(x.before)}<mark>${esc(x.word)}</mark>${esc(x.after)}</span></button>
          ${x.rect?`<button class="plain" data-sym-bind="${list.indexOf(x)}" title="确认此处是定义">关联</button>`:''}</div>`;
        main.innerHTML=`${data.terms.map(t=>`<div class="ln-own"><b>我的释义　${esc(t.full||t.term)}</b><p>${esc(t.meaning)}</p></div>`).join('')}
          ${first?`<h3>${first.tag?'当前文件 · 首处定义候选':'当前文件 · 首次出现'}</h3>${hit(first)}`:'<p>当前文件未找到符号，可尝试省略下标或先进行本地识字。</p>'}`;
        rest.innerHTML=`${data.excerpts.map(x=>`<div class="ln-own"><b>我的笔记 · ${esc(x.label)}</b><p>${esc(x.text)}</p></div>`).join('')}
          ${data.notes.length?`<h3>本文批注</h3>${data.notes.map(m=>`<button class="ln-hit" data-note-page="${m.page}"><small>第 ${m.page} 页</small>${esc(m.note)}</button>`).join('')}`:''}
          <div class="ln-more"></div>`;
        let n=0;
        const more=()=>{
          $('.ln-more button[data-more]',out)?.remove();
          const host=$('.ln-more',out);
          if(!n&&others.length)host.innerHTML=`<h3>当前文件其余原文 · ${others.length} 处</h3>`;
          host.insertAdjacentHTML('beforeend',others.slice(n,n+30).map(hit).join(''));n+=30;
          if(n<others.length)host.insertAdjacentHTML('beforeend','<button data-more>更多原文</button>');
        };
        more();
        out.onclick=async e=>{
          const b=e.target.closest('button');if(!b||b.closest('.sym-links')||token!==seq)return;
          if(b.hasAttribute('data-more'))return more();
          if(b.dataset.notePage)return follow({digest:pos.digest,page:+b.dataset.notePage});
          const x=list[+(b.dataset.idx??b.dataset.symBind)];
          if(b.dataset.idx!=null)return follow(x);
          if(!x?.rect)return;
          b.disabled=true;
          try{
            links=await symbols(r,epoch,x.digest,'bind',{symbol,page:x.page,rects:[x.rect],quote:x.before+x.word+x.after});
            if(d.open&&token===seq){renderLinks();b.textContent='已关联';out.scrollTop=0;}
          }catch(err){error.textContent=err.message;b.disabled=false;}
        };
        if(r.files.some(f=>f.pdf)){
          other.textContent='正在本机查找其他文件…';
          const data=await symbols(r,epoch,pos.digest,'scan',{symbol});
          if(!d.open||token!==seq)return;
          list.push(...data.items);
          other.innerHTML=(data.items.length?`<h3>其他文件 · 定义候选或首次出现</h3>${data.items.map(hit).join('')}`:'<small>其他文件没有匹配结果。</small>')+
            (data.skipped?`<small>有 ${data.skipped} 份文件无法读取。</small>`:'');
        }
      }catch(e){if(token===seq){error.textContent=e.message;if(!main.childElementCount)main.textContent='';other.textContent='';}}
    }
    $('[data-sym-list]',d).onclick=()=>run(true);
    $('form',d).onsubmit=e=>{e.preventDefault();run();};
    run();if(!term)input.focus();
  }

  let clips=[],sequence=0,epoch;
  const slot=()=>'lens.positions.'+state.epoch;
  function pins(){
    try{return (JSON.parse(sessionStorage.getItem(slot()))||[]).filter(p=>source(p.pos.digest));}catch{return [];}
  }
  function save(arr){
    sessionStorage.setItem(slot(),JSON.stringify(arr));
    sessionStorage.removeItem(slot()+'.hidden');draw();
  }
  function pin(pane){
    const pos=pane?.snapshot?.();if(!pos||!pane.pageCount())return toast('请等待 PDF 加载');
    const list=pins(),r=source(pos.digest);
    const same=list.findIndex(x=>x.pos.digest===pos.digest&&x.pos.page===pos.page&&Math.abs((x.pos.dy||0)-(pos.dy||0))<.015&&Math.abs((x.pos.dx||0)-(pos.dx||0))<.015);
    if(same!==-1){sessionStorage.removeItem(slot()+'.hidden');draw();return toast('这个位置已经暂存');}
    list.push({pos,label:code(r.id)+' · '+(pos.digest===r.digest?'':'附件 ')+'p.'+pos.page});
    save(list);
    const bar=$('.ln-pins',modal);if(bar)bar.scrollLeft=bar.scrollWidth;
  }
  function draw(){
    const bar=$('.ln-dock',modal);if(!bar)return;
    const items=pins();
    bar.hidden=!items.length&&!clips.length||sessionStorage.getItem(slot()+'.hidden')==='1';
    if(bar.hidden)return;
    bar.innerHTML=`<button class="plain" data-add-pos title="暂存当前页内位置 · Alt + B">＋ 位置</button>
      <div class="ln-pins">${items.map(({pos,label},i)=>`<span><button data-pos="${i}" title="${esc(source(pos.digest).alias||source(pos.digest).title)} · 第 ${pos.page} 页 · 右键改名${i<9?' · Alt + '+(i+1):''}">${esc(label)}</button><button data-edit-pos="${i}" aria-label="编辑暂存位置">···</button></span>`).join('')}</div>
      ${clips.length?`<button data-compare-text>原文对照 · ${clips.length}</button>`:''}
      <button class="plain" data-fold title="隐藏位置栏 · 在更多阅读工具中恢复" aria-label="隐藏位置栏">⌄</button>`;
    const edit=i=>{
      const p=items[i],d=panel('暂存位置',`<form><input maxlength="60" aria-label="位置名称" required value="${esc(p.label)}">
        <p>${esc(source(p.pos.digest).title)} · 第 ${p.pos.page} 页</p>
        <p>仅保留在当前窗口。需要长期保存时，请使用书签。</p>
        <footer><button type="button" data-del class="plain red">移除位置</button><button class="primary">保存名称</button></footer></form>`);
      const field=$('input',d);field.select();
      $('form',d).onsubmit=e=>{e.preventDefault();if(!field.value.trim())return;p.label=field.value.trim();save(items);d.close();};
      $('[data-del]',d).onclick=()=>{items.splice(i,1);save(items);d.close();};
    };
    bar.oncontextmenu=e=>{const b=e.target.closest('[data-pos]');if(b){e.preventDefault();edit(+b.dataset.pos);}};
    bar.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-fold')){sessionStorage.setItem(slot()+'.hidden','1');bar.hidden=true;}
      else if(b.hasAttribute('data-add-pos'))pin($('.reader.selected-pane',modal)||$('.reader',modal));
      else if(b.hasAttribute('data-compare-text'))compare();
      else if(b.dataset.editPos!=null)edit(+b.dataset.editPos);
      else if(b.dataset.pos!=null)recall(items[+b.dataset.pos]);
    };
  }
  function recall(x){if(x)jump(x.pos.digest,x.pos.page,[],x.pos);}
  function reveal(){sessionStorage.removeItem(slot()+'.hidden');draw();if(!pins().length&&!clips.length)toast('按 Alt + B 暂存当前位置');}
  async function refresh(op='clips',params={}){
    const id=++sequence,rev=state.epoch;
    const data=await send(op,params);
    if(id===sequence&&rev===state.epoch){clips=data.items;draw();}
    return data;
  }
  async function collect(src,quote){
    try{
      sessionStorage.removeItem(slot()+'.hidden');
      const data=await refresh('add',{digest:src.digest,page:src.page,last:src.last,rects:src.rects,quote});
      toast(data.added?'已加入原文对照 · '+data.items.length+' 段':'已经加入过这段原文');
    }catch(e){toast(e.message);}
  }
  async function compare(){
    const d=panel('原文对照',`<div class="ln-row"><input type="search" aria-label="筛选对照片段" placeholder="筛选关键词、文献编号或别名"><small></small></div><div class="ln-cards"></div>
      <footer><small>按加入顺序并排显示 · 选中 PDF 文字后点「对照」</small><button data-return>继续选取</button></footer>`,'ln-compare');
    const input=$('input',d),host=$('.ln-cards',d);
    $('[data-return]',d).onclick=()=>d.close();
    function paint(){
      const q=input.value.trim().toLowerCase();
      const list=clips.filter(x=>{
        const r=record(x.paper);return r&&[code(r.id),r.alias,r.title,x.quote].join(' ').toLowerCase().includes(q);
      });
      $('.ln-row small',d).textContent=new Set(list.map(x=>x.paper)).size+' 篇 · '+list.length+' 段';
      host.innerHTML=list.map(x=>{
        const r=record(x.paper);
        return `<article data-clip="${x.id}"><div class="ln-row"><small>${code(r.id)} · ${esc(named(r,x.digest))} · p.${x.page}${x.last_page>x.page?'–'+x.last_page:''}</small><button class="plain" data-remove aria-label="移出对照" title="移出对照">×</button></div>
          <b>${esc(r.alias||r.title)}</b>${r.alias&&r.title!==r.alias?`<small>${esc(r.title)}</small>`:''}
          <div class="ln-quote">${esc(x.quote)}</div>
          <div class="ln-row"><button data-float>悬浮</button><button data-copy class="plain">复制原文</button><button data-source>定位原文 ↗</button></div></article>`;
      }).join('')||'<p>暂无匹配的原文。可在不同 PDF 中选中文字，点「对照」加入。</p>';
    }
    host.onclick=async e=>{
      const b=e.target.closest('button');if(!b)return;
      const x=clips.find(c=>c.id===b.closest('article').dataset.clip);if(!x)return;
      try{
        if(b.hasAttribute('data-float')){d.close();Folio.pin(x);}
        if(b.hasAttribute('data-copy')){await navigator.clipboard.writeText(x.quote);b.textContent='已复制';}
        if(b.hasAttribute('data-source')){d.close();jump(x.digest,x.page,x.rects);}
        if(b.hasAttribute('data-remove')&&await ask('从对照中移除这段文字？','仅移除此处的摘录，保留 PDF、笔记和批注。','移除')){
          await refresh('remove',{id:x.id});paint();
        }
      }catch(e){$('[role=alert]',d).textContent=e.message;}
    };
    input.oninput=paint;
    try{await refresh();paint();}catch(e){host.textContent=e.message;}
  }
  function mount(work,focus){
    if(epoch!==state.epoch){epoch=state.epoch;clips=[];}
    work.insertAdjacentHTML('afterend','<div class="ln-dock" hidden></div>');draw();
    refresh().catch(()=>toast('暂时无法读取对照摘录'));
    function keys(e){
      if(!work.isConnected||!modal.open||!e.altKey||e.ctrlKey||e.shiftKey||e.metaKey||e.repeat||e.isComposing||$('dialog[open]:not(#modal),:popover-open')||e.target.closest('input,select,textarea,[contenteditable=true]'))return;
      if(e.code==='KeyB')pin(focus());
      else if(e.code==='KeyQ')lookup(focus());
      else if(e.code==='KeyV')compare();
      else if(/^Digit[1-9]$/.test(e.code))recall(pins()[+e.code.at(-1)-1]);
      else return;
      e.preventDefault();e.stopImmediatePropagation();
    }
    window.addEventListener('keydown',keys,true);
    work.addEventListener('readerclose',()=>window.removeEventListener('keydown',keys,true),{once:true});
  }
  function tools(pane){
    const d=panel('阅读辅助',`<div class="ln-options">
      <button>文内速查 <small>Alt + Q</small></button>
      <button>原文对照 · ${clips.length} <small>Alt + V</small></button>
      <button>暂存当前位置 <small>Alt + B</small></button>
      <button>显示位置栏 <small>Alt + 1–9 跳转</small></button>
      <button>页面浏览分布 <small>停留、批注与疑问</small></button><button>公式、定理与证明 <small>正文及附件</small></button><button>专题阅读组 <small>保存与恢复</small></button></div>`);
    const actions=[()=>lookup(pane),compare,()=>pin(pane),reveal,()=>pane.lensMap?.(),()=>Folio.directory(pane),()=>Folio.groups()];
    $$('.ln-options button',d).forEach((b,i)=>b.onclick=()=>{d.close();actions[i]();});
  }
  function dwell(pane,seek,getPage,go,info){
    const epoch=state.epoch;
    let totals={},pending={},digest='',total=0,timer,turn=0,active=Date.now(),before=0;
    const bar=document.createElement('div');bar.className='ln-heat';seek.prepend(bar);
    const activity=()=>active=Date.now();
    function label(n){
      const set=PageAtlas.manual(digest,n);
      if(set)return ({unseen:'未读',deep:'已精读',skim:'已浏览'})[set];
      return totals[n]>=30?'停留 '+totals[n]+' 秒':totals[n]>0?totals[n]+' 秒':n in totals?'已浏览':'未浏览';}
    function status(n){return PageAtlas.level(digest,n,totals[n]);}
    function level(n){return ({deep:2,skim:1,unseen:0})[status(n)];}
    function paint(){
      const marks=[];
      for(const n in totals)marks.push(`<i data-level="${level(n)}" style="top:${(n-1)*100/total}%;height:${100/total}%"></i>`);
      bar.innerHTML=marks.join('');
      for(const el of $$('.tm-track [data-page],.tm-float',pane)){
        const time=$('.ln-time',el);if(time)time.textContent=label(+el.dataset.page);
      }
    }
    function flush(){
      if(!digest||!Object.keys(pending).length)return;
      const visits=Object.entries(pending).map(([n,t])=>[+n,t]);pending={};
      const id=turn;
      send('time',{epoch,digest,visits},true).catch(()=>{
        if(id===turn)for(const [n,t] of visits)pending[n]=Math.min(180,(pending[n]||0)+t);
      });
    }
    function tick(){
      const n=getPage();
      if(!digest||!n||document.hidden||!document.hasFocus()||Date.now()-active>90000||
        !modal.open||!pane.isConnected||!pane.classList.contains('selected-pane')||
        $('dialog[open]:not(#modal),:popover-open')||document.activeElement?.closest('input,textarea,[contenteditable=true]')||
        !$('.sheet[data-n="'+n+'"] canvas[data-rendered]',pane))return;
      const previous=status(n);
      totals[n]=(totals[n]||0)+1;pending[n]=(pending[n]||0)+1;
      if(before!==n||totals[n]===30||totals[n]%5===0)paint();
      if(before!==n||pending[n]>=10)flush();
      if(status(n)!==previous)pane.dispatchEvent(new Event('coveragechange'));
      before=n;
    }
    function start(sha,count){
      digest=sha;total=count;const id=++turn;
      activity();
      for(const k of ['pointermove','wheel','keydown','pointerdown'])window.addEventListener(k,activity,{passive:true});
      window.addEventListener('pagehide',flush);window.addEventListener('blur',flush);
      send('times',{epoch,digest}).then(({seconds})=>{
        if(id!==turn)return;
        totals=seconds;paint();pane.dispatchEvent(new Event('coveragechange'));timer=setInterval(tick,1000);
      }).catch(()=>{});
    }
    function stop(){
      flush();++turn;clearInterval(timer);digest='';totals={};before=0;bar.replaceChildren();
      for(const k of ['pointermove','wheel','keydown','pointerdown'])window.removeEventListener(k,activity);
      window.removeEventListener('pagehide',flush);window.removeEventListener('blur',flush);
    }
    pane.lensMap=()=>{
      if(!digest)return toast('正在打开 PDF');
      const buttons=Array.from({length:total},(_,i)=>{
        const n=i+1,m=info(n),tag=m?.questions?'question':m?.marks.length?'marked':level(n);
        return `<button data-page="${n}" data-level="${tag}" aria-current="${getPage()===n}" title="第 ${n} 页 · ${label(n)} · ${m?.marks.length||0} 条批注 · ${m?.questions||0} 处疑问">${n}${m?.questions?'?':''}</button>`;
      });
      const d=panel('页面浏览分布',`<p>${buttons.filter((_,i)=>level(i+1)>0).length} / ${total} 页已浏览 · 点击页码定位</p>
        <div class="ln-legend"><span>未浏览</span><span data-level="1">浏览</span><span data-level="2">长读或精读</span><span data-level="marked">有批注</span><span data-level="question">待解疑问</span></div>
        <div class="ln-grid">${buttons.join('')}</div><small>前台停留满 30 秒计为长读，连续 90 秒无操作暂停。右键缩略图可修正。停留时间不改变已读状态。</small>`,'ln-map');
      $('.ln-grid',d).onclick=e=>{if(e.target.dataset.page){d.close();go(+e.target.dataset.page);}};
      $('[aria-current=true]',d)?.scrollIntoView({block:'nearest'});
    };
    return {start,stop,label,status};
  }
  return {jump,mount,pin,reveal,collect,compare,lookup,bindSymbol,dwell,tools};
})();
