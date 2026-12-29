
'use strict';
function readerShell(pair){
  const workspace=$('.workspace',modal), header=$('header',modal);
  let focused=$('.reader',workspace);
  function activate(pane){
    if(!pane)return;
    focused=pane;
    $$('.reader',workspace).forEach(el=>el.classList.toggle('selected-pane',el===pane));
  }
  for(const name of ['pointerdown','wheel','focusin'])workspace.addEventListener(name,e=>activate(e.target.closest('.reader')),{passive:true});
  activate(focused);
  workspace.activatePane=activate;
  header.insertAdjacentHTML('beforeend',`${pair?'':'<button class="plain" data-focus-paper>'+icon('focus')+'专注阅读</button>'}<button class="plain" data-fullscreen title="切换全屏">${icon("expand")}全屏</button>`);
  const fullscreen=$('[data-fullscreen]',header), focus=$('[data-focus-paper]',header);
  if(focus)focus.title='专注阅读或显示笔记';
  if(focus)focus.onclick=()=>{focus.innerHTML=modal.classList.toggle('focus-paper')?icon('panel')+'显示笔记':icon('focus')+'专注阅读';ToolStrip.refresh();};
  let expanded=false;
  function maximize(on){
    expanded=on;modal.classList.toggle('expanded',on);
    fullscreen.innerHTML=on?icon('shrink')+'退出全屏':icon('expand')+'全屏';
  }
  modal.resumeFull=()=>maximize(true);
  const fullChange=()=>maximize(!!document.fullscreenElement);
  fullscreen.onclick=async()=>{
    if(expanded){
      maximize(false);
      if(document.fullscreenElement)await document.exitFullscreen().catch(()=>{});
    }else{
      maximize(true);
      try{await document.documentElement.requestFullscreen();}catch{}
    }
  };
  function keys(e){
    if($('.ts-popup:popover-open')||$('.reading-options:popover-open')||!workspace.isConnected||$('dialog[open]:not(#modal)')||$('dialog[open]',modal)||confirmBox.open||$('#zoom-image').open)return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
      e.preventDefault();focused.findText();
    }
    if(e.altKey&&['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();e.stopPropagation();Scenes.travel(e.key==='ArrowLeft');return;
    }
    if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&!e.target.closest('input,textarea,select,[contenteditable],[role=separator],.st-files')){
      const pageKey=!focused.prefs.continuous&&focused.prefs.columnMode==='normal'&&['PageUp','PageDown'].includes(e.key);
      if(pageKey||['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault();focused.turn(['ArrowRight','PageDown'].includes(e.key)?1:-1);return;
      }
    }
    if(e.key==='Escape'&&focused.closeSearch()){
      e.preventDefault();e.stopPropagation();
    }
  }
  ReadingPlus.gestures(workspace,()=>focused);
  Lens.mount(workspace,()=>focused);Folio.mount(workspace);
  document.addEventListener('fullscreenchange',fullChange);
  document.addEventListener('keydown',keys,true);
  // Releasing another PDF opened through a note link does not always fire dialog.close.
  const change=new MutationObserver(()=>{if(!workspace.isConnected)finish();});
  change.observe(modal,{childList:true});
  modal.addEventListener('close',finish);
  workspace.release=finish;
  function finish(keepFull=false){
    if(!workspace.release)return;
    workspace.release=null;
    modal.resumeFull=null;
    change.disconnect();modal.removeEventListener('close',finish);
    workspace.dispatchEvent(new Event('readerclose'));
    document.removeEventListener('keydown',keys,true);
    document.removeEventListener('fullscreenchange',fullChange);
    if(keepFull!==true&&expanded&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});
    if(!modal.open)modal.className='';
  }
}

function renderPair(id,id2,left=null,right=null){
  const a=record(id),b=record(id2);
  if(!a?.pdf){toast('请先选择有 PDF 的文献');return;}
  if(!b?.pdf||a.id===b.id){
    dialog('选择对照文献',`<p class="muted">与 ${code(a.id)} · ${esc(a.alias||a.title)} 对照阅读</p>
      <input id="pair-lookup" type="search" placeholder="搜索另一篇文献的标题、别名、期刊或编号">
      <div id="pair-list"></div>`);
    const search=$('#pair-lookup'),list=$('#pair-list');
    search.oninput=()=>{
      const q=search.value.trim().toLowerCase();
      const options=state.records.filter(row=>row.pdf&&row.id!==a.id&&(nameMatches(row,q)||[code(row.id),row.journal,row.project_names,row.category].join(' ').toLowerCase().includes(q)));
      list.innerHTML=options.map(row=>`<button data-pair="${row.id}"><span class="num">${code(row.id)}</span><span>${aliasLabel(row)}${esc(row.title)}</span></button>`).join('')||'<p class="empty">没有可对照的 PDF</p>';
    };
    list.onclick=e=>{const choice=e.target.closest('[data-pair]');if(choice)compareDesk(a.id,choice.dataset.pair);};
    search.oninput();search.focus();return;
  }
  dialog('双篇对照',`<div class="workspace">
    <div class="reader"></div>
    <div id="splitter" role="separator" tabindex="0" aria-label="调整分栏" aria-orientation="vertical"></div>
    <div class="reader other-reader"></div>
    </div>
    <details class="pair-notes"><summary>对比笔记 <span class="muted">正在读取…</span></summary>
    <textarea disabled placeholder="比较两篇论文的模型假设、方法差异和局限。可从任一篇选择文字摘录至此。"></textarea></details>`);
  modal.className='desk pair';
  enableSplitter('reader.pair-width',50,28,72);
  const panes=$$('.reader',modal);
  attachReader(panes[0],a,left);
  attachReader(panes[1],b,right);
  readerShell(true);
  pairNotes(a.id,b.id);
}

async function pairNotes(a,b){
  const ids=[a,b].sort((x,y)=>x-y);
  const path='compare/'+ids.join('/'), epoch=state.epoch,key=path+'.'+epoch;
  const area=$('.pair-notes'),input=$('textarea',area), label=$('summary span',area);
  let draft=null,timer,closed=false;
  function persist(){
    const data=draft;
    if(!data)return;
    api(path,data,false,JSON.stringify(data).length<15000).then(saved=>{
      if(draft!==data)return;
      if(saved.tick>data.tick&&saved.note!==data.note){
        label.textContent='另一窗口有较新记录，请先复制本窗口内容';return;
      }
      draft=null;label.textContent='已保存';
      try{if(JSON.parse(localStorage.getItem(key))?.tick===data.tick)localStorage.removeItem(key);}catch{}
    }).catch(()=>{label.textContent='尚未写入数据库，请检查本地程序';});
  }
  input.oninput=()=>{
    draft={epoch,tick:stamp(),note:input.value,rich:input.getRich?.()||[]};
    try{localStorage.setItem(key,JSON.stringify(draft));}catch{}
    label.textContent='正在保存…';clearTimeout(timer);timer=setTimeout(persist,300);
  };
  window.addEventListener('pagehide',persist);
  $('.workspace',modal).addEventListener('readerclose',()=>{
    closed=true;window.removeEventListener('pagehide',persist);clearTimeout(timer);persist();
  },{once:true});
  try{
    const data=await api(path);if(closed)return;
    let local;
    try{local=JSON.parse(localStorage.getItem(key));}catch{}
    tick=Math.max(tick,Number(data.tick)||0,Number(local?.tick)||0);
    draft=local&&local.tick>data.tick?local:null;
    input.value=draft?.note??data.note??'';
    input.disabled=false;
    Writing.attach(input,draft?.rich??data.rich,'对比笔记');
    noteHistoryButton($('summary',area),a,b,()=>!!draft);
    label.textContent=input.value?'已恢复 · 自动保存':'自动保存';
    if(draft)persist();
  }catch{label.textContent='暂时无法读取，请重新打开';}
}

function readerTools(pane,container,getDoc,getPage,jump,paper){
  const toolbar=$('.controls',pane);
  const btn=(name,title,html)=>`<button data-reader="${name}" aria-label="${title}" title="${title}">${html}</button>`;
  const svg=path=>`<svg viewBox="0 0 20 20" width="16" height="16" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" fill="none"><path d="${path}"/></svg>`;
  toolbar.insertAdjacentHTML('afterbegin',btn('nav','目录与缩略图',svg('M2 3h16v14H2zM7 3v14M11 7h4m-4 3h4'))+
    btn('search','搜索 PDF · Ctrl + F',icon('search'))+
    btn('back','后退 · Alt + ←',svg('M8 5l-5 5 5 5m-5-5h14'))+
    btn('forward','前进 · Alt + →',svg('M12 5l5 5-5 5M3 10h14')));
  toolbar.insertAdjacentHTML('afterend',`<section class="pdf-search" hidden>
    <input type="search" placeholder="搜索 PDF 全文" maxlength="300" aria-label="搜索 PDF 全文">
    <span role="status"></span>${btn('previous','上一处 · Shift + Enter','↑')}${btn('next','下一处 · Enter','↓')}${btn('dismiss','关闭搜索',icon('close'))}</section>`);
  container.insertAdjacentHTML('beforebegin',`<section class="pdf-rail" hidden>
    <div><button data-rail="outline">目录</button><button data-rail="pages">缩略图</button></div>
    <nav class="outline"></nav><div class="pdf-pages" hidden></div></section>`);
  const find=$('.pdf-search',pane), input=$('input',find), counter=$('span',find);
  const rail=$('.pdf-rail',pane),outline=$('.outline',rail),pages=$('.pdf-pages',rail);
  const tool=s=>$('[data-reader="'+s+'"]',pane);
  const pageHits=new Map();
  let generation=0,querySeq=0,typing,goal,sectionCache=new Map(),activeNav='outline';
  let matches=[],chosen=-1,terms=[],scanning=false;
  const paintTrack=FocusUI.navigation(pane,container,moveMatch);
  function buttons(){
    if(!scanning||!matches.length||matches.length===1)paintTrack(find.hidden?[]:matches,chosen,getDoc()?.numPages||1);
    tool('previous').disabled=tool('next').disabled=!matches.length;
    counter.textContent=terms.length?(matches.length?`${chosen+1} / ${matches.length}${scanning?'…':''}`:scanning?'查找中…':'未找到'):'';
    multi.update(terms,matches[chosen]?.term);
  }
  function savePoint(){StudioTabs.beforeJump(pane);}
  Scenes.wire(pane);
  const fold=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\u00ad\u200b\ufeff]/gu,'').replace(/[‐‑–—−]/gu,'-');
  const multi=MultiFind.bind(find,input,fold,search,(term,step)=>{
    for(let i=1;i<=matches.length;i++){
      const index=(chosen+i*step+matches.length)%matches.length;
      if(matches[index].term===term){moveMatch(index);return;}
    }
  });
  pane.applyScope=({words,options={},term=0,ordinal=0,locate=false})=>{
    find.hidden=false;tool('search').setAttribute('aria-pressed','true');
    multi.apply(words,options);
    search(locate?{term,ordinal}:'stay');
  };
  ScopeFind.bind(pane,find,paper,multi);
  async function pageText(n){
    if(sectionCache.has(n))return sectionCache.get(n);
    const doc=getDoc(),cache=sectionCache;
    const task=doc.getPage(n).then(async pg=>{
      const data=await pg.getTextContent(),view=pg.getViewport({scale:1}),rows=[];
      let line='',first=null;
      for(const item of data.items){
        if(!first&&item.str?.trim())first=item;
        line+=item.str||'';
        if(item.hasEOL||item===data.items.at(-1)){
          if(first&&line.length<260){
            const [x,y]=view.convertToViewportPoint(first.transform[4],first.transform[5]);
            rows.push({title:line.trim(),top:y/view.height,left:x/view.width});
          }
          first=null;line='';
        }
      }
      const words=data.items.map(item=>item.str||'');
      const lines=data.items.map(item=>(item.str||'')+(item.hasEOL?'\n':'')).join('').split('\n');
      return {raw:lines.join(' '),rows,text:fold(words.join('')),lines:lines.filter(s=>s.length<260)};
    }).catch(()=>({text:'',lines:[]}));
    if(cache.size>=64)cache.delete(cache.keys().next().value);
    cache.set(n,task);return task;
  }
  function highlight(el){
    $('.pdf-paint',el)?.remove();
    const id=+el.dataset.n,local=pageHits.get(id)||[];
    if(!local.length)return;
    // Keep PDF.js text nodes intact so selecting or annotating highlighted passages still works.
    const spans=$$('.textLayer span:not(.markedContent)',el);
    if(!spans.length)return;
    const marks=document.createElement('div');marks.className='pdf-paint';
    const base=el.getBoundingClientRect();
    let start=0,next=0;
    for(const span of spans){
      if(next>=local.length)break;
      const node=span.firstChild;
      if(node?.nodeType!==Node.TEXT_NODE)continue;
      const s=node.nodeValue, len=fold(s).length, end=start+len;
      while(next<local.length&&local[next].offset+local[next].len<=start)next++;
      for(let i=next;i<local.length&&local[i].offset<end;i++){
        const hit=local[i],from=Math.max(0,hit.offset-start),to=Math.min(len,hit.offset+hit.len-start);
        if(to<=from)continue;
        let count=0,lo,hi;
        for(let p=0;p<s.length;p++){
          const size=fold(s[p]).length;
          if(size&&count+size>from&&lo===undefined)lo=p;
          count+=size;if(count>=to){hi=p+1;break;}
        }
        if(lo===undefined||hi===undefined)continue;
        const range=document.createRange();range.setStart(node,lo);range.setEnd(node,hi);
        const rect=range.getBoundingClientRect(),mark=document.createElement('i');
        mark.className='pdf-hit'+(hit===matches[chosen]?' current-hit':'');
        if(multi.active())mark.dataset.mfColor=hit.term.color;
        mark.style.cssText=`left:${rect.left-base.left}px;top:${rect.top-base.top}px;width:${rect.width}px;height:${rect.height}px`;
        marks.append(mark);
      }
      start=end;
    }
    el.append(marks);
    if(goal&&goal===matches[chosen]&&goal.n===id){
      const target=$('.current-hit',marks);
      if(!target)return;
      goal=null;
      container.scrollTop=el.offsetTop+target.offsetTop-container.clientHeight*.29;
      const left=el.offsetLeft+target.offsetLeft;
      if(left<container.scrollLeft||left+target.clientWidth>container.scrollLeft+container.clientWidth)
        container.scrollLeft=Math.max(0,left-container.clientWidth*.3);
    }
  }
  function paintVisible(){
    for(const el of $$('.sheet:has(canvas)',container))highlight(el);
  }
  function moveMatch(index){
    if(!matches.length)return;
    chosen=(index+matches.length)%matches.length;goal=matches[chosen];
    jump(goal.n);buttons();paintVisible();
  }
  async function search(pin=false,onePage=false){
    clearTimeout(typing);
    const seq=++querySeq,doc=getDoc();
    typing=null;
    const previous=pin==='stay'?matches[chosen]:null;
    terms=multi.query();multi.render(terms);
    pageHits.clear();matches=[];chosen=-1;goal=null;
    scanning=!!(doc&&terms.length);buttons();paintVisible();
    if(!scanning)return;
    const first=getPage();
    // Start from the page the user is on. Earlier pages come around after the end.
    for(let step=0;step<(onePage?1:doc.numPages);step++){
      const n=(first-1+step)%doc.numPages+1;
      const {text,raw}=await pageText(n);
      if(seq!==querySeq)return;
      const prior=matches.length,local=MultiFind.page(text,raw,n,terms,fold);
      if(local.length){
        for(const hit of local)matches.push(hit);
        pageHits.set(n,local);
        if(pin==='stay'){
          const old=previous?.n===n?local.findIndex(h=>h.offset===previous.offset&&h.term.key===previous.term.key):-1;
          if(old>=0)chosen=prior+old;
          else if(!prior)chosen=0;
          highlight(container.children[n-1]);
        }
        else if(!prior&&pin){
          chosen=0;
          if(n===first){
            if(typeof pin==='object'){
              const offsets=local.filter(h=>h.term===terms[pin.term]);
              const at=offsets[pin.ordinal]||offsets[0];
              if(at)chosen=local.indexOf(at);
            }
            goal=matches[chosen];
          }
          paintVisible();
        }
        else if(!prior&&!pin)moveMatch(0);
        else highlight(container.children[n-1]);
        buttons();
      }
      if(step%8===7)await new Promise(resolve=>setTimeout(resolve,0));
      if(seq!==querySeq)return;
    }
    scanning=false;buttons();
    if(pin==='stay')paintVisible();
  }
  pane.clearExcerpt=()=>{
    if(!find.hidden)return;
    querySeq++;terms=[];multi.reset();input.value='';pageHits.clear();matches=[];goal=null;paintTrack([]);paintVisible();
  };
  pane.findText=()=>{
    find.hidden=false;input.focus();input.select();
    tool('search').setAttribute('aria-pressed','true');
    if(input.value||multi.active())search(true);
  };
  pane.closeSearch=()=>{
    if(find.hidden)return false;
    find.hidden=true;tool('search').setAttribute('aria-pressed','false');
    querySeq++;clearTimeout(typing);typing=null;terms=[];pageHits.clear();matches=[];goal=null;paintTrack([]);paintVisible();
    if(find.contains(document.activeElement))container.focus();
    return true;
  };
  input.oninput=e=>{
    multi.edited(e);++querySeq;clearTimeout(typing);
    typing=e.isComposing?null:setTimeout(search,170);
  };
  input.oncompositionend=()=>{clearTimeout(typing);typing=setTimeout(search,170);};
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){
      e.preventDefault();
      if(e.altKey)multi.add();
      else if(typing)search();
      else moveMatch(chosen+(e.shiftKey?-1:1));
    }
  };
  tool('search').onclick=()=>{if(!pane.closeSearch())pane.findText();};
  tool('previous').onclick=()=>moveMatch(chosen-1);
  tool('next').onclick=()=>moveMatch(chosen+1);
  tool('dismiss').onclick=pane.closeSearch;

  let outlineSync,chapters;
  let resumeOutline;
  function continueOutline(){
    const resume=resumeOutline;resumeOutline=null;resume?.();
  }
  async function outlineList(){
    if(outline.childElementCount||!getDoc())return;
    const gen=generation,doc=getDoc(),pos=pane.snapshot?.();
    if(!pos)return;
    const currentDoc=()=>gen===generation&&getDoc()===doc&&outline.isConnected;
    const url='outline/'+pos.digest,epoch=state.epoch;
    const entries=[],seen=new Set();
    let personal=[],ready=false;
    outline.innerHTML=`<section class="ol-tools">
      <input type="search" placeholder="筛选章节" aria-label="筛选章节"><button class="plain" data-ol-add title="在当前位置添加目录节点" aria-label="添加目录节点">${icon('plus')}</button>
      </section><small class="ol-status">正在读取目录…</small><section class="ol-entries"></section>`;
    const filter=$('input',outline),list=$('.ol-entries',outline),status=$('.ol-status',outline);
    const idFor=x=>x.page+'|'+fold(x.title.replace(/^\s*[\d.]+\s*/,'').replace(/[.:：]$/,''));
    function add(x){
      const key=idFor(x);
      if(seen.has(key)||x.page<1||x.page>doc.numPages||!x.title.trim())return;
      seen.add(key);entries.push(x);
    }
    function render(){
      if(!currentDoc())return;
      const q=fold(filter.value),ordered=[...personal,...entries].sort(ChapterProgress.sort);
      const all=ordered.filter(x=>!q||fold(x.title).includes(q));
      list.innerHTML=all.map((x,i)=>`<div class="ol-line" data-n="${x.page}" data-top="${x.anchor?.dy??x.top??0}" style="--indent:${Math.min(3,x.depth||0)*8}px">
        <button class="plain" data-cp-tag="${i}" disabled></button>
        <button data-ol-go="${i}" title="${esc(x.title)}"><span>${x.id?'◆ ':''}${esc(x.title)}</span><small>${x.page}</small></button>
        ${x.id?`<button class="plain" data-ol-edit="${i}" title="修改或删除自定义节点">${icon('edit')}</button>`:''}</div>`).join('');
      if(ready)status.textContent=q?'匹配 '+all.length+' 项':all.length?(personal.length?'含 '+personal.length+' 个自定义节点':'共 '+all.length+' 个章节'):'没有识别到章节，可点 ＋ 添加';
      function goChapter(x){
        if(!x||!currentDoc())return;
        if(x.anchor){
          container.jumpSource({...x.anchor,page:x.page,digest:pos.digest});return;
        }
        const side=pane.prefs.columnMode==='column'&&x.left>.47?1:0;
        jump(x.page,true,side);
        if(x.top!=null&&!pane.prefs.fitPage){
          const sheet=container.children[x.page-1];
          if(sheet){
            container.scrollTop=sheet.offsetTop+Math.max(0,x.top-.045)*sheet.offsetHeight;
            if(pane.prefs.columnMode!=='normal')sheet.pendingOffset=pane.snapshot();
          }
        }
        highlightLine(x.page,x);
      }
      chapters?.bind(ordered,all,x=>{
        if(filter.value){filter.value='';render();}
        goChapter(x);
      });
      list.onclick=e=>{
        const b=e.target.closest('button');if(!b)return;
        if(b.dataset.olEdit!==undefined)return editNode(all[+b.dataset.olEdit]);
        if(b.dataset.olGo!==undefined)goChapter(all[+b.dataset.olGo]);
      };
      highlightLine(getPage());
    }
    function highlightLine(n,entry){
      if(!currentDoc())return;
      const rows=$$('.ol-line',list);
      const pos=(pane.snapshot?.()?.dy||0)+.056;
      const active=entry?rows.find(v=>+v.dataset.n===n&&$('[data-ol-go]',v)?.title===entry.title):
        rows.filter(v=>+v.dataset.n<n||(+v.dataset.n===n&&+v.dataset.top<=pos)).at(-1)||rows.find(v=>+v.dataset.n===n);
      const previous=$('.current',list);
      if(active!==previous){previous?.classList.remove('current');active?.classList.add('current');}
    }
    outlineSync=highlightLine;
    async function editNode(old=null){
      const point=old||pane.snapshot?.();if(!point||!currentDoc())return;
      const box=document.createElement('dialog');box.className='ol-editor';
      box.innerHTML=`<form><header><strong>${old?'编辑目录节点':'添加目录节点'} · 第 ${point.page} 页</strong><button type="button" class="plain" data-close>${icon('close')}</button></header>
      <input name="title" placeholder="例如 跨族裔模型假设" required maxlength="170" value="${esc(old?.title)}" autocomplete="off" autofocus>
      <select name="depth" aria-label="目录层级"><option value="0">一级标题</option><option value="1">二级标题</option><option value="2">三级标题</option></select>
      <small>保留本页滚动位置和缩放比例，原 PDF 保持不变。</small>
      <div class="error"></div><footer>${old?'<button class="plain red" type="button" data-ol-remove>删除节点</button>':''}<button class="primary" type="submit">保存</button></footer></form>`;
      document.body.append(box);box.showModal();box.onclose=()=>box.remove();
      const form=$('form',box);form.elements.depth.value=old?.depth||0;
      $('[data-close]',box).onclick=()=>box.close();
      async function save(remove){
        if(!currentDoc()||form.inert)return;
        form.inert=true;
        try{
          personal=await api(url,{...point,epoch,delete:remove,title:form.elements.title.value,depth:+form.elements.depth.value});
          filter.value='';render();box.close();
        }catch(err){$('.error',box).textContent=err.message;}finally{form.inert=false;}
      }
      form.onsubmit=e=>{e.preventDefault();save(false);};
      if(old)$('[data-ol-remove]',box).onclick=async()=>{
        if(await ask('删除这个自定义节点？',old.title,'删除',true))save(true);
      };
    }
    filter.oninput=render;
    const plus=$('[data-ol-add]',outline);plus.disabled=true;
    try{personal=await api(url);plus.disabled=false;plus.onclick=()=>editNode();}
    catch{status.textContent='自定义目录读取失败，请重新打开文献';}
    if(!currentDoc())return;render();
    const tree=await doc.getOutline().catch(()=>null);
    async function walk(items,depth=0){
      for(const item of items){
        if(!currentDoc())return;
        if(item.dest)try{
          const d=typeof item.dest==='string'?await doc.getDestination(item.dest):item.dest;
          const page=Number.isInteger(d[0])?d[0]+1:await doc.getPageIndex(d[0])+1;
          const y=d[1]?.name==='XYZ'?d[3]:d[1]?.name==='FitH'?d[2]:null;
          let top=null;
          if(Number.isFinite(y)){
            const v=(await doc.getPage(page)).getViewport({scale:1});
            top=v.convertToViewportPoint(0,y)[1]/v.height;
          }
          add({page,title:item.title||'',depth,top});
        }catch{}
        if(item.items?.length)await walk(item.items,depth+1);
      }
    }
    if(tree?.length)await walk(tree);
    render();
    const primary=/^(?:abstract|introduction|background|summary|methods(?: and materials)?|materials and methods|online methods|results(?: and discussion)?|discussion|conclusions?|references|limitations|supplement(?:ary|al) (?:methods|figures|tables|notes|information|data)|data availability|code availability|acknowledg[e]?ments|摘要|引言|前言|绪论|材料与方法|研究方法|方法|实验方法|结果|讨论|结论|参考文献|补充材料|附录.{0,24}|第[一二三四五六七八九十百零〇\d]+章.{0,65})$/i;
    const secondary=/^(?:(?:(?:statistical|simulation|sensitivity|secondary|association|stratified|bioinformatic|power|conditional|joint|meta|genetic|experimental|theoretical|additional)[ -])+(?:models?|methods?|analys[ei]s|framework|stud(?:y|ies)|design|scenarios?|experiments?|results?)|simulations?|study (?:population|design|participants|samples)|participants|genotyping(?: and imputation)?|quality control|model assumptions|model overview|fine[ -]?mapping|real[ -]data (?:application|analys[ei]s)|statistical inference|统计学?分析|模拟(?:实验|研究|设计|分析|结果)?|数据来源|数据处理|研究对象|研究设计|统计方法|敏感性分析|第.{1,5}节.{1,56})$/i;
    for(let n=1;n<=doc.numPages;n++){
      if(!currentDoc())return;
      if(rail.hidden||outline.hidden){
        await new Promise(resolve=>{resumeOutline=resolve;});
        if(!currentDoc())return;
      }
      if(n%12===1){status.textContent=`识别章节  ${n} / ${doc.numPages}`;if(n>1)render();await new Promise(resolve=>setTimeout(resolve,0));}
      const result=await pageText(n);
      if(!currentDoc())return;
      for(const entry of result.rows||[]){
        const title=entry.title.replace(/^((?:\d+[. ]+)?(?:Abstract|Background|Methods|Results|Discussion|Conclusions?|摘要|方法|结果|结论))\s*[:：.]\s*.+$/i,'$1').replace(/[.:：]$/,'');
        const text=title.replace(/^\s*(?:\d+(?:\.\d+)*[.)、]?|[IVX]+[.)])\s*/,'');
        const sub=secondary.test(text);
        const numbered=/^\d{1,2}\.\d{1,2}(?:\.\d{1,2})?\s+[A-Z\u3400-\u9fff]/.test(title)&&title.length<72&&!/[。；;.]$/.test(entry.title);
        if(!primary.test(text)&&!sub&&!numbered)continue;
        add({title,page:n,top:entry.top,left:entry.left,depth:numbered?Math.min(2,title.split(/\s/)[0].split('.').length-1):sub?1:0});
      }
    }
    ready=true;render();
  }
  const thumbs=ThumbStrip.bind({pane,container,rail,pages,getDoc,getPage,jump});
  function current(n){
    chapters?.schedule();thumbs.current(n);
    if(!rail.hidden&&!outline.hidden)outlineSync?.(n);
  }
  function nav(mode){
    activeNav=mode;
    for(const b of $$('[data-rail]',rail))b.setAttribute('aria-pressed',String(mode===b.dataset.rail));
    outline.hidden=mode!=='outline';pages.hidden=mode!=='pages';
    thumbs.toggle();
    if(mode==='outline'&&getDoc()){continueOutline();outlineList();}
  }
  for(const b of $$('[data-rail]',rail))b.onclick=()=>nav(b.dataset.rail);
  tool('nav').title='目录与缩略图 · Shift + 点击直接查看缩略图';
  tool('nav').onclick=e=>{
    rail.hidden=e.shiftKey?false:!rail.hidden;
    tool('nav').setAttribute('aria-pressed',String(!rail.hidden));
    if(!rail.hidden)nav(e.shiftKey?'pages':activeNav);
    else thumbs.toggle();
  };
  function reset(){
    ++generation;++querySeq;
    clearTimeout(typing);typing=null;matches=[];chosen=-1;goal=null;terms=[];scanning=false;multi.reset();
    find.hidden=true;input.value='';tool('search').setAttribute('aria-pressed','false');
    sectionCache=new Map();pageHits.clear();
    chapters?.close();chapters=null;
    outlineSync=null;continueOutline();thumbs.reset();
    outline.replaceChildren();buttons();
  }
  function ready(query,excerpt=false){
    thumbs.ready();
    chapters=ChapterProgress.watch(pane,container,outline);
    if(!rail.hidden)nav(activeNav);
    if(query&&excerpt){
      input.value=query;search(true,true);
    }else if(query){
      find.hidden=false;input.value=query;
      tool('search').setAttribute('aria-pressed','true');search(true);
    }else if(!find.hidden&&(input.value||multi.active()))search();
  }
  return {current,savePoint,reset,ready,paintMatches:highlight,close(){reset();thumbs.close();}};
}
