'use strict';
// Clipped images and quotations refer to their exact source document, including supplements.
function sourceLink(src){
  if(!src.digest||!src.page)return '';
  return `<button type="button" class="source-link" data-jump-file="${esc(src.digest)}" data-jump-page="${Number(src.page)}" title="回到原文">${esc(src.label||'正文')} · 第 ${Number(src.page)} 页${PageAtlas.suffix(src.digest,src.page)} ↗</button>`;
}
function bindExcerptLinks(form,id){
  const r=record(id), files=[r,...r.files],space=form.closest('.workspace');
  for(const name of notes){
    const input=form.elements[name], links=document.createElement('div');
    links.className='quote-links';
    input.closest('label').after(links);
    const renderLinks=()=>{
      const displayed=new Map();
      for(const match of input.value.matchAll(/〔L(\d+) · (正文|补充材料|其他版本) · 第 (\d+) 页(?: · 刊页 [^〕\n]+)?〕/g)){
        const file=files.find(f=>f.id===+match[1]);
        if(!file)continue;
        const page=+match[3],link=sourceLink({digest:file.digest,label:file.edition_name||match[2],page});
        const mark=space?.markBook?.findExcerpt(file.digest,page,input.value.slice(0,match.index).trimEnd());
        displayed.set(mark?.id||link,{link,mark});
      }
      const items=[...displayed.values()];
      links.innerHTML=items.map(x=>x.link).join('');
      for(const [i,button] of $$('button',links).entries()){
        const m=items[i].mark;
        if(!m)continue;
        button.dataset.tint=m.tint;
        button.title='回到高亮原文 · '+m.quote.slice(0,110);
        button.onclick=e=>{e.preventDefault();e.stopPropagation();space.markBook.jump(m);};
      }
    };
    links.refresh=renderLinks;
    renderLinks();input.addEventListener('input',renderLinks);
  }
}

function initAnnotations(container,r,files,activeFile,getDoc){
  const reader=container.closest('.reader'), controls=$('.controls',reader);
  const tintTitle=k=>colors[k]+'色 · '+book.meaning(k);
  const palette=()=>Object.entries(colors).map(([k,v])=>`<button type="button" class="tint" data-tint="${k}" aria-label="${v}色高亮" title="${esc(tintTitle(k))}"></button>`).join('');
  const label=f=>f.kind||'正文';
  const endpoint='annotations/'+r.id;
  const clamp=x=>Math.max(0,Math.min(1,x));
  const svg=path=>`<svg viewBox="0 0 20 20" width="16" height="16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${path}"/></svg>`;
  controls.querySelector('#external').insertAdjacentHTML('beforebegin',`
    <span class="ink-tools">
    <button id="draw-line" title="在 PDF 上拖动画线" aria-label="画线">${svg('M4 16L16 4M2 15L5 18M15 2L18 5')}</button>
    <button id="clip-pdf" aria-label="框选截图" title="框选原文至快照、对照、笔记或图表">${svg('M5 7V4h3m4 0h3v3m0 6v3h-3m-4 0H5v-3M4 10H1m18 0h-3')}框选</button>
    <button id="mark-list" title="选中文字即可高亮、划线、添加批注或摘录">批注</button>
    <button data-pdf-sync aria-label="PDF 批注同步与撤销" title="PDF 批注同步与撤销">${svg('M3 8a7 7 0 0 1 12-3l2 2m0-5v5h-5m5 5a7 7 0 0 1-12 3l-2-2m0 5v-5h5')}</button>
    </span>`);
  reader.insertAdjacentHTML('beforeend',`
    <div class="mark-popup" hidden role="toolbar" aria-label="标注和摘录"></div>
    <div class="ink-tip" hidden role="status"></div>
    <dialog class="mark-dialog"></dialog>`);
  const popup=$('.mark-popup',reader), tip=$('.ink-tip',reader), panel=$('.mark-dialog',reader);
  const clip=$('#clip-pdf',reader), draw=$('#draw-line',reader), list=$('#mark-list',reader);
  const pair=modal.classList.contains('pair');
  const figures=figureNavigation(container,r,files,activeFile,getDoc,notify);
  const workspace=reader.closest('.workspace');
  let marks=[],mode='',dragged=null,timer,serial=0,disposed=false,saving=false,selectionRun=0;
  const book=readingMarks({r,files,reader,container,getMarks:()=>marks,editMark,panel,showPanel,notify,figures,pair});
  const colors=book.colorNames;
  const margins=Margins.bind({reader,container,book,activeFile,notify,editMark,save});
  function notify(message,delay=2400){
    clearTimeout(timer);tip.hidden=false;tip.textContent=message;
    if(delay)timer=setTimeout(()=>tip.hidden=true,delay);
  }
  function reset(){
    ++selectionRun;delete container.excerptForCopy;
    dragged?.overlay.remove();dragged=null;
    mode='';delete container.dataset.ink;
    clip.setAttribute('aria-pressed','false');draw.setAttribute('aria-pressed','false');
    popup.hidden=true;popup.replaceChildren();tip.hidden=true;
  }
  function close(){
    margins.close();book.close();figures.close();
    workspace.removeEventListener('annotationchange',changedElsewhere);
    disposed=true;reset();clearTimeout(timer);
    modal.removeEventListener('cancel',cancel);
    modal.removeEventListener('pointerdown',outside);
  }
  function outside(e){
    if(!reader.contains(e.target))reset();
  }
  function cancel(e){
    if(mode||!popup.hidden){e.preventDefault();reset();window.getSelection()?.removeAllRanges();}
  }
  modal.addEventListener('cancel',cancel);modal.addEventListener('pointerdown',outside);
  function toggle(next){
    const off=mode===next;reset();if(off)return;
    mode=container.dataset.ink=next;window.getSelection()?.removeAllRanges();
    (mode==='clip'?clip:draw).setAttribute('aria-pressed','true');
    notify((mode==='clip'?'拖动框选图片':'拖动画线')+' · Esc 取消',0);
  }
  draw.onclick=()=>toggle('line');clip.onclick=()=>toggle('clip');

  // Coordinates are fractions of a rendered page, independent of zoom and DPI.
  const where=(e,b)=>[clamp((e.clientX-b.left)/b.width),clamp((e.clientY-b.top)/b.height)];
  const box=(a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];
  function shape(target,coords,line){
    const [x,y,u,v]=coords;
    target.style.left=x*100+'%';target.style.top=y*100+'%';
    if(line){
      const dx=(u-x)*target.parentNode.clientWidth,dy=(v-y)*target.parentNode.clientHeight;
      target.style.width=Math.hypot(dx,dy)+'px';target.style.transform='rotate('+Math.atan2(dy,dx)+'rad)';
    }else{
      target.style.width=(u-x)*100+'%';target.style.height=(v-y)*100+'%';
    }
  }
  function paint(sheet){
    margins.schedule();
    $('.ink-layer',sheet)?.remove();
    const pageMarks=marks.filter(m=>m.digest===activeFile()?.digest&&m.page===+sheet.dataset.n);
    if(!pageMarks.length)return;
    const layer=document.createElement('div');layer.className='ink-layer';sheet.append(layer);
    for(const m of pageMarks){
      for(const rect of m.rects){
        const item=document.createElement('i');
        item.className='ink-'+m.style;
        item.dataset.mark=m.id;item.dataset.tint=m.tint;layer.append(item);
        shape(item,rect,m.style==='line');
      }
      if(m.note){
        const flag=document.createElement('span');
        flag.className='ink-flag';flag.dataset.tint=m.tint;
        flag.style.top=m.rects[0][1]*100+'%';layer.append(flag);
      }
    }
  }
  function refresh(next){
    marks=next;
    reader.thumbMarks=next;
    reader.dispatchEvent(new Event('thumbmarks'));
    margins.refresh(next);
    if(!reader.classList.contains('split-copy'))workspace.markBook?.refresh();
    list.textContent='批注'+(marks.length?' '+marks.length:'');
    for(const sheet of $$('.sheet:has(canvas)',container))paint(sheet);
  }
  function changedElsewhere(e){
    if(e.detail.from===reader||e.detail.paper!==r.id)return;
    ++serial;
    refresh(e.detail.rows);
  }
  workspace.addEventListener('annotationchange',changedElsewhere);
  async function reload(){
    if(saving||disposed)return;
    const read=++serial;
    const rows=await api(endpoint);
    if(read===serial&&!disposed)refresh(rows);
  }
  const syncState=PDFSync.bind(reader,activeFile,save,reload);
  reload().catch(()=>notify('批注暂未加载，请重新打开文献'));
  async function save(mark,inline=false){
    if(saving){
      if(inline)throw Error('其他批注正在保存，请稍后再试。');
      return;
    }
    saving=true;++serial;popup.inert=panel.inert=true;
    const live=panel.open?panel:popup;
    try{
      const payload=mark.pages?{digest:mark.digest,pages:mark.pages,tint:mark.tint,style:mark.style,note:mark.note}:mark;
      const rows=await api(endpoint,{...payload,epoch:state.epoch});
      if(disposed)return;
      refresh(rows);
      if(!inline){reset();panel.close();window.getSelection()?.removeAllRanges();}
      workspace.dispatchEvent(new CustomEvent('annotationchange',{detail:{from:reader,paper:r.id,rows}}));
      const result=await syncState().catch(()=>null);
      const title=mark.history==='undo'?'已撤销批注':mark.history==='redo'?'已重做批注':mark.delete?'已删除批注':
        mark.pages?'已标注 '+mark.pages.length+' 页，可一次撤销':'已保存批注';
      if(result?.error)notify('已存入文献库。'+result.error,6500);
      else notify(title+(result?.enabled?(result?.source?' · 原 PDF 已同步':' · 批注副本已同步'):' · 仅文献库'),1800);
    }catch(err){
      if(inline)throw err;
      if(disposed)return;
      if(live.hidden||mark.history)notify(err.message);
      else{
        $('.mark-error',live)?.remove();
        const warning=document.createElement('span');
        warning.className='mark-error';warning.textContent=err.message;live.append(warning);
      }
    }finally{saving=false;popup.inert=panel.inert=false;}
  }

  function showPanel(title,html){
    reset();panel.innerHTML=`<div class="mark-head"><b>${title}</b><button class="plain" aria-label="关闭面板">${icon('close')}</button></div>${html}`;
    $('.mark-head button',panel).onclick=()=>panel.close();
    if(!panel.open)panel.showModal();panel.scrollTop=0;
  }
  function editMark(source){
    const m={...source};
    const f=files.find(file=>file.digest===m.digest);
    showPanel(`${esc(label(f))} · 第 ${m.page}${m.pages?'–'+m.last:''} 页${PageAtlas.suffix(m.digest,m.page)}`,`
      ${m.quote?`<blockquote>${esc(m.quote)}</blockquote>`:''}
      <div class="ink-appearance">${palette()}${m.style==='line'?'':`<button data-style="highlight">高亮</button><button data-style="underline">下划线</button>`}</div>
      <div class="mb-purpose"></div>
      <textarea placeholder="${m.pages?'批注写在选段起始页…':'写下你的批注…'}" aria-label="批注内容">${esc(m.note)}</textarea>
      <div class="ink-actions">${m.id?'<button class="red plain" data-remove>删除</button>':''}
      <button class="primary" data-save>保存批注</button></div>`);
    function indicate(){
      $('.mb-purpose',panel).textContent=tintTitle(m.tint);
      for(const b of $$('[data-tint],[data-style]',panel))b.setAttribute('aria-pressed',b.dataset.tint===m.tint||b.dataset.style===m.style);
    }
    indicate();
    $$('[data-tint]',panel).forEach(b=>b.onclick=()=>{m.tint=b.dataset.tint;indicate();});
    $$('[data-style]',panel).forEach(b=>b.onclick=()=>{m.style=b.dataset.style;indicate();});
    $('textarea',panel).focus();
    $('[data-save]',panel).onclick=()=>save({...m,note:$('textarea',panel).value});
    if(m.id)$('[data-remove]',panel).onclick=async()=>{
      if(await ask('删除这条批注？','文献和已摘录的笔记不会受到影响。','删除批注',true))save({...m,delete:true});
    };
  }
  list.onclick=()=>{
    if(workspace.markBook){workspace.markBook.open();return;}
    showPanel('批注与标记','<button class="plain" data-mb-settings>高亮设置</button>'+(marks.map((m,i)=>{
      const f=files.find(file=>file.digest===m.digest);
      const info=f===r?'正文':label(f)+' '+files.indexOf(f);
      return `<div class="mark-row"><button data-goto="${i}"><span><i data-tint="${m.tint}"></i>${esc(book.meaning(m.tint))} · ${esc(info)} · 第 ${m.page} 页${PageAtlas.suffix(m.digest,m.page)}</span>
        <strong>${esc(m.quote||'画线')}</strong>${m.note?`<em>${esc(m.note)}</em>`:''}</button><button class="plain" data-mb-pair="${i}" title="加入对比笔记">${icon('plus')}</button><button class="plain" data-modify="${i}">编辑</button></div>`;
    }).join('')||'<div class="mark-empty">选中正文即可高亮、加下划线或批注。<br>扫描版 PDF 可以使用画线或框选工具。</div>'));
    $('[data-mb-settings]',panel).onclick=book.settings;
    const side=document.createElement('button');
    side.type='button';side.className='plain';side.dataset.msToggle='';
    side.textContent=margins.visible()?'隐藏页边批注':'显示页边批注';
    side.onclick=()=>{panel.close();margins.toggle();};
    $('[data-mb-settings]',panel).after(side);
    $$('[data-mb-pair]',panel).forEach(b=>b.onclick=()=>{panel.close();book.append(marks[+b.dataset.mbPair]);});
    $$('[data-goto]',panel).forEach(b=>b.onclick=()=>{panel.close();book.jump(marks[b.dataset.goto]);});
    $$('[data-modify]',panel).forEach(b=>b.onclick=()=>editMark(marks[b.dataset.modify]));
  };
  function float(content,x,y){
    popup.innerHTML=content;popup.hidden=false;
    const b=reader.getBoundingClientRect();
    popup.style.left=Math.max(6,Math.min(b.width-popup.offsetWidth-6,x-b.left-popup.offsetWidth/2))+'px';
    const top=y-b.top-popup.offsetHeight-15;
    popup.style.top=Math.max(6,Math.min(b.height-popup.offsetHeight-6,top<8?y-b.top+18:top))+'px';
  }
  function chooseField(source,x,y,shot=null){
    const f=files.find(item=>item.digest===source.digest);
    // Reuse existing source markers, keeping the complete passage together and
    // letting each page link independently navigate back to the original.
    const excerpt=()=>source.quote+' '+(source.pages||[source]).map(p=>
      `〔${code(f.id)} · ${label(f)} · 第 ${p.page} 页${PageAtlas.suffix(f.digest,p.page)}〕`).join(' ');
    const bookmark=()=>{
      reset();
      editFigure({paper:r.id,page:source.page,digest:f.digest,rects:source.rects},shot,()=>{workspace.markBook?.loadFigures();notify('已保存到知识摘录 · 图表收藏');});
    };
    if(shot&&pair){
      float(`<button data-clip-save>保存快照</button><button data-clip-add>加入对照</button><button data-clip-pin>固定图表</button><button data-eq-crop>固定公式</button><button data-save-figure>${icon('star')}收藏图表</button><button data-ocr-crop>${icon('scan')}识字</button><button data-proof-clip>加入写作</button>`,x,y);
      ClipShelf.actions(popup,reader,r,source,reset);
      $('[data-clip-pin]',popup).onclick=()=>{reset();Floating.temporary(r,reader,source,{blob:shot});notify('可选中图注，点「固定图注」一起查看');};
      $('[data-eq-crop]',popup).onclick=()=>{reset();Equations.open(reader,{crop:source});};
      $('[data-save-figure]',popup).onclick=bookmark;
      $('[data-proof-clip]',popup).onclick=()=>{reset();Trace.send(r,source,shot);};
      $('[data-ocr-crop]',popup).onclick=()=>{reset();LocalText.open({digest:f.digest,page:source.page,id:r.id,fileId:f.id,kind:label(f)},shot);};
      return;
    }
    if(pair){
      const input=$('.pair-notes textarea');
      if(!input||input.disabled){notify('对比笔记正在加载');return;}
      reset();window.getSelection()?.removeAllRanges();
      $('.pair-notes').open=true;
      input.value+=(input.value?'\n\n':'')+excerpt();
      input.dispatchEvent(new Event('input',{bubbles:true}));
      const root=input.richRoot||input;root.focus();root.scrollTop=root.scrollHeight;
      notify('已摘录至对比笔记');return;
    }
    const ref={digest:f.digest,page:source.page,label:label(f),rects:source.rects};
    float(`<span>${shot?'截图至':'摘录至'}</span>${notes.map(k=>`<button data-target="${k}">${k==='insight'?'研究启发':fields[k]}</button>`).join('')}${shot?`<button data-clip-save>保存快照</button><button data-clip-add>加入对照</button><button data-clip-pin>固定图表</button><button data-eq-crop>固定公式</button><button data-save-figure>${icon('star')}收藏</button><button data-ocr-crop>${icon('scan')}识字</button><button data-proof-clip>加入写作</button>`:''}`,x,y);
    if(shot){
      ClipShelf.actions(popup,reader,r,source,reset);
      $('[data-clip-pin]',popup).onclick=()=>{reset();Floating.temporary(r,reader,source,{blob:shot});notify('可选中图注，点「固定图注」一起查看');};
      $('[data-eq-crop]',popup).onclick=()=>{reset();Equations.open(reader,{crop:source});};
      $('[data-save-figure]',popup).onclick=bookmark;
      $('[data-proof-clip]',popup).onclick=()=>{reset();Trace.send(r,source,shot);};
      $('[data-ocr-crop]',popup).onclick=()=>{reset();LocalText.open({digest:f.digest,page:source.page,id:r.id,fileId:f.id,kind:label(f)},shot);};
    }
    $$('[data-target]',popup).forEach(b=>b.onclick=async()=>{
      const form=$('#desk-editor form'),field=b.dataset.target,input=form.elements[field];
      if(form.busy||form.inert){notify('请等待上次保存完成');return;}
      window.getSelection()?.removeAllRanges();reset();
      book.showNotes();
      if(shot){
        if(!await form.addShots(field,[shot],ref)){notify('截图未保存，请重新框选');return;}
      }else{
        const text=excerpt();
        if(input.value.includes(text)){notify('此栏已有这条摘录');return;}
        input.value+=(input.value?'\n\n':'')+text;
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.setSelectionRange(input.value.length,input.value.length);
        (input.richRoot||input).focus({preventScroll:true});
      }
      const destination=shot?$('[data-field="'+field+'"]',form):(input.richRoot||input);
      destination.scrollIntoView({block:'center',inline:'nearest'});
      notify((shot?'截图':'文字')+'已加入「'+fields[field]+'」草稿');
    });
  }
  function actions(quote,src,x,y,multi=false){
    const tool=(action,title,iconText,caption='')=>`<button type="button" ${action} title="${title}" aria-label="${title}">${iconText}${caption}</button>`;
    const copy=tool(multi?'data-multi-copy':'data-quick-copy',multi?'复制跨页文字':'复制所选文字',icon('copy'),multi?'复制跨页':'');
    const tools=copy+tool('data-xf-preview','对比原文换行与整理后的段落','','摘录预览')+tool('data-quick-pdf','在当前 PDF 搜索',icon('lens'))+
      tool('data-quick-all','在全库搜索',icon('library'),'全库')+
      tool('data-lookup-lex','查看其他原文与方法卡',icon('journal'),quote.length<=64?'':'术语')+
      (quote.length<=64?tool('data-eq-symbol','文内缩写与符号速查 · Alt + Q','','速查'):'')+
      (multi?'':tool('data-sym-new','将选段设为公式符号的定义','','设为定义')+
        tool('data-pin-caption','临时固定所选文字，或配到已固定的图表下方','','固定图注'))+
      tool('data-ln-collect','加入跨文献原文对照',icon('pair'),'对照')+
      tool('data-float-quote','悬浮对照',icon('pin'),'悬浮');
    const annotate=palette()+tool('data-underline','下划线',svg('M5 3v6a5 5 0 0 0 10 0V3M3 17h14'))+
      tool('data-annotate','添加批注',svg('M3 3h14v11H9l-5 3v-3H3zM7 7h6M7 10h4'),'批注')+
      tool('data-excerpt','加入笔记',icon('plus'),'笔记');
    float(`<div class="ink-quick">${multi?'<small>第 '+src.page+'–'+src.last+' 页</small>':''}${annotate}<i></i>${tools}
      ${multi?'':tool('data-proof-clip','加入写作',icon('manuscript'))}</div>`,x,y);
    function release(){
      reset();window.getSelection()?.removeAllRanges();
    }
    $('[data-quick-copy],[data-multi-copy]',popup).onclick=async()=>{
      try{await navigator.clipboard.writeText(quote);release();notify('已复制所选文字');}
      catch{notify('请按 Ctrl + C 复制');}
    };
    $('[data-quick-pdf]',popup).onclick=()=>{
      release();
      const input=$('.pdf-search input',reader);
      reader.findText();input.value=quote.slice(0,300);
      input.dispatchEvent(new Event('input',{bubbles:true}));
      if(quote.length>300)notify('已取开头 300 字，可在搜索框中调整');
    };
    $('[data-quick-all]',popup).onclick=()=>{
      release();FindText.open(quote,true);
    };
    const symbol=$('[data-eq-symbol]',popup);
    if(symbol)symbol.onclick=()=>{release();Lens.lookup(reader,quote,src);};
    if(!multi){
      $('[data-sym-new]',popup).onclick=()=>{release();Lens.bindSymbol(src,quote);};
      $('[data-pin-caption]',popup).onclick=()=>{release();Floating.temporary(r,reader,src,{caption:quote});};
    }
    $('[data-float-quote]',popup).onclick=()=>{release();Folio.pin({...src,quote});};
    $('[data-ln-collect]',popup).onclick=()=>{release();Lens.collect(src,quote);};
    $('[data-lookup-lex]',popup).onclick=()=>{
      release();
      Consult.term(quote,{paper:r.id,digest:src.digest,page:src.page});
    };
  }
  // Restrict each range to actual glyphs. The browser's full range can also
  // include the entire intervening canvas, link buttons and annotation layers.
  function selectedPage(range,sheet,multi){
    const layer=$('.textLayer',sheet);
    if(!layer||!range.intersectsNode(layer))return;
    const b=sheet.getBoundingClientRect(),rects=[],pieces=[],margins=[],span=document.createRange();
    const chars=document.createTreeWalker(layer,NodeFilter.SHOW_TEXT);
    while(chars.nextNode()){
      const node=chars.currentNode;
      if(!node.length)continue;
      if(!range.intersectsNode(node)){
        // Unselected running heads on the first/last page help identify a
        // duplicate at the page break, without including them in the excerpt.
        if(multi){
          span.selectNodeContents(node);
          const rec=span.getBoundingClientRect(),cy=((rec.top+rec.bottom)/2-b.top)/b.height;
          if((cy<.078||cy>.92)&&rec.height>.5)margins.push({text:node.data,cy,h:rec.height/b.height,
            x:(rec.left-b.left)/b.height,end:(rec.right-b.left)/b.height});
        }
        continue;
      }
      span.setStart(node,node===range.startContainer?range.startOffset:0);
      span.setEnd(node,node===range.endContainer?range.endOffset:node.length);
      if(span.collapsed)continue;
      let included=false;
      for(const rect of span.getClientRects()){
        if(rect.width<.5||rect.height<.5)continue;
        const coords=[clamp((rect.left-b.left)/b.width),clamp((rect.top-b.top)/b.height),
          clamp((rect.right-b.left)/b.width),clamp((rect.bottom-b.top)/b.height)];
        if(coords[2]<=coords[0]||coords[3]<=coords[1])continue;
        if(!included){pieces.push([node.data.slice(span.startOffset,span.endOffset),coords.slice()]);included=true;}
        const prev=rects.at(-1);
        if(prev&&Math.abs(prev[1]-coords[1])*b.height<1&&Math.abs(prev[3]-coords[3])*b.height<1&&
           Math.abs(prev[2]-coords[0])*b.width<1.5)prev[2]=Math.max(prev[2],coords[2]);
        else rects.push(coords);
      }
    }
    if(!rects.length)return;
    const part=document.createRange();
    part.selectNodeContents(layer);
    if(layer.contains(range.startContainer))part.setStart(range.startContainer,range.startOffset);
    if(layer.contains(range.endContainer))part.setEnd(range.endContainer,range.endOffset);
    const fragment=part.cloneContents();
    for(const br of fragment.querySelectorAll('br'))br.replaceWith('\n');
    const quote=fragment.textContent.trim();
    if(!quote)return;
    const page=+sheet.dataset.n;
    const blocks=pieces.length>1?(container.adaptiveBlocks?.(page)||(typeof AutoColumn!=='undefined'&&AutoColumn.fromLayer(sheet)) || null):null;
    return {page,rects,quote,runs:{...ExcerptFlow.pageRuns(pieces,b,blocks,margins),fallback:quote}};
  }
  function selected(e){
    const sel=window.getSelection();
    if(!sel?.rangeCount||sel.isCollapsed)return false;
    const range=sel.getRangeAt(0).cloneRange();
    if(!container.contains(range.startContainer)||!container.contains(range.endContainer))return false;
    const parent=node=>(node.nodeType===1?node:node.parentElement)?.closest('.sheet');
    const first=parent(range.startContainer)||container.children[range.startOffset];
    const last=parent(range.endContainer)||container.children[range.endOffset-1];
    if(!first?.matches('.sheet')||!last?.matches('.sheet'))return false;
    const start=+first.dataset.n,end=+last.dataset.n;
    if(end-start>=80){notify('选区过长，请按段落分次标注。');return true;}
    const token=++selectionRun,digest=activeFile().digest;
    async function finish(){
      const a=$('.textLayer',first),b=$('.textLayer',last);
      if(start!==end&&container.ensureSelectionText){
        const ok=await container.ensureSelectionText(start,end);
        if(disposed||token!==selectionRun||digest!==activeFile()?.digest||sel.isCollapsed)return;
        if(!ok||!a?.isConnected||!b?.isConnected||a!==$('.textLayer',first)||b!==$('.textLayer',last)){
          notify('文字还没加载完整，请稍后重新选择。');return;
        }
        const live=sel.getRangeAt(0);
        if(live.compareBoundaryPoints(Range.START_TO_START,range)||live.compareBoundaryPoints(Range.END_TO_END,range))return;
      }
      const pages=[];
      for(let n=start;n<=end;n++){
        const page=selectedPage(range,container.children[n-1],start!==end);
        if(page)pages.push(page);
      }
      if(!pages.length)return;
      const variants=ExcerptFlow.prepare(pages.map(p=>p.runs)),format=ExcerptFlow.preferred();
      const quote=variants[format];
      container.excerptForCopy=other=>{
        if(range.compareBoundaryPoints(Range.START_TO_START,other)||range.compareBoundaryPoints(Range.END_TO_END,other))return '';
        return variants[ExcerptFlow.preferred()];
      };
      for(const [i,p] of pages.entries()){
        p.quote=variants.perPage[i][format];delete p.runs;
      }
      const m={digest,...pages[0],quote,style:'highlight',tint:'yellow',note:''};
      if(pages.length>1){m.pages=pages;m.last=pages.at(-1).page;}
      const bounds=(sel.focusNode===range.startContainer?first:last).getBoundingClientRect();
      const x=e.clientX||bounds.left+bounds.width/2,y=e.clientY||Math.max(bounds.top,container.getBoundingClientRect().top+54);
      showSelection(m,x,y,variants);
    }
    finish().catch(()=>{if(!disposed&&token===selectionRun)notify('当前选区暂时无法标注，请重新选择文字。');});
    return true;
  }
  function showSelection(m,x,y,variants){
    actions(m.quote,m,x,y,!!m.pages);
    $$('[data-tint]',popup).forEach(b=>b.onclick=()=>save({...m,tint:b.dataset.tint}));
    $('[data-underline]',popup).onclick=()=>save({...m,style:'underline',tint:'blue'});
    $('[data-annotate]',popup).onclick=()=>editMark(m);
    $('[data-excerpt]',popup).onclick=()=>chooseField(m,x,y);
    $('[data-xf-preview]',popup).onclick=()=>{
      ExcerptFlow.preview(m,variants,()=>{
        reset();window.getSelection()?.removeAllRanges();notify('已复制摘录');
      },quote=>chooseField({...m,quote},x,y));
    };
    if(!m.pages)$('[data-proof-clip]',popup).onclick=()=>{reset();Trace.send(r,m);};
  }
  // Keep the current text selection visible when the floating toolbar takes a click.
  popup.onmousedown=e=>e.preventDefault();
  container.addEventListener('keyup',e=>{if(e.shiftKey||e.key==='Shift')selected(e);});
  container.addEventListener('pointerdown',e=>{
    ++selectionRun;delete container.excerptForCopy;
    popup.hidden=true;
    if(e.button!==0||!mode||dragged)return;
    const sheet=e.target.closest('.sheet');
    if(!sheet||!$('canvas[data-rendered]',sheet)){notify('请从已显示的 PDF 页面开始拖动');return;}
    e.preventDefault();tip.hidden=true;
    const overlay=document.createElement('div');
    overlay.className=mode==='clip'?'crop-frame':'ink-line';
    overlay.dataset.tint='red';sheet.append(overlay);
    const start=where(e,sheet.getBoundingClientRect());
    dragged={sheet,overlay,start,id:e.pointerId};
    container.setPointerCapture(e.pointerId);
  });
  function update(e){
    const {sheet,start,overlay}=dragged;
    const end=where(e,sheet.getBoundingClientRect());
    const coords=mode==='clip'?box(start,end):[...start,...end];
    shape(overlay,coords,mode==='line');
    return coords;
  }
  container.addEventListener('pointermove',e=>{
    if(dragged&&dragged.id===e.pointerId&&dragged.overlay.isConnected)update(e);
  });
  container.addEventListener('pointercancel',reset);
  container.addEventListener('pointerup',e=>{
    if(e.button!==0)return;
    if(!mode){
      if(selected(e))return;
      const sheet=e.target.closest('.sheet');if(!sheet)return;
      for(const piece of $$('[data-mark]',sheet).reverse()){
        const {left,right,top,bottom}=piece.getBoundingClientRect();
        if(e.clientX<left-2||e.clientX>right+2||e.clientY<top-3||e.clientY>bottom+3)continue;
        const m=marks.find(row=>row.id===+piece.dataset.mark);
        if(m.style==='line'){
          const [a,b,c,d]=m.rects[0],pos=where(e,sheet.getBoundingClientRect());
          const dx=(c-a)*sheet.clientWidth,dy=(d-b)*sheet.clientHeight;
          const distance=Math.abs(dx*(pos[1]-b)*sheet.clientHeight-dy*(pos[0]-a)*sheet.clientWidth)/Math.hypot(dx,dy);
          if(distance>5)continue;
        }
        margins.reveal(m);return;
      }
      figures.activate(e,sheet);
      return;
    }
    if(!dragged||dragged.id!==e.pointerId)return;
    const {sheet,overlay}=dragged,tool=mode;
    if(!overlay.isConnected){reset();return;}
    const rect=update(e), canvas=$('canvas',sheet);
    reset();
    const [x,y,u,v]=rect,source={digest:activeFile().digest,page:+sheet.dataset.n,rects:[rect]};
    const w=(u-x)*canvas.width,h=(v-y)*canvas.height;
    if(tool==='line'){
      if(Math.hypot(w,h)<8)return;
      const m={...source,rects:[rect],style:'line',quote:'',note:'',tint:'red'};
      float(`${palette()}<button data-annotate>批注</button>`,e.clientX,e.clientY);
      $$('[data-tint]',popup).forEach(b=>{b.title=tintTitle(b.dataset.tint)+' · 画线';b.onclick=()=>save({...m,tint:b.dataset.tint});});
      $('[data-annotate]',popup).onclick=()=>editMark(m);
      return;
    }
    if(w<8||h<8){notify('选区太小，请重新框选');return;}
    const crop=document.createElement('canvas');
    crop.width=Math.round(w);crop.height=Math.round(h);
    crop.getContext('2d').drawImage(canvas,x*canvas.width,y*canvas.height,w,h,0,0,crop.width,crop.height);
    crop.toBlob(blob=>{
      if(disposed||activeFile()?.digest!==source.digest)return;
      if(!blob){notify('无法生成截图，请缩小选区');return;}
      chooseField(source,e.clientX,e.clientY,blob);
    },'image/png');
  });
  return {paint,notify,reset,close,linkFigures:figures.link};
}
