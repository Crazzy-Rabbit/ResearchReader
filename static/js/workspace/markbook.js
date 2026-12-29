'use strict';
// Independent from the editor's form so autosave and history restores can rebuild that form.
function readingMarks({r,files,reader,container,getMarks,editMark,panel,showPanel,notify,figures,pair}){
  const space=reader.closest('.workspace'),area=$('#desk-editor',space);
  const colorNames={yellow:'黄',blue:'蓝',green:'绿',red:'红',purple:'紫'};
  const columns={question:'科学问题',methods:'数据与研究方法',findings:'核心发现',insight:'研究启发'};
  const epoch=state.epoch;
  let palette,sequence=0,closed=false,jumpToken=0;
  const current=()=>!closed&&space.isConnected&&state.epoch===epoch;
  const meaning=t=>palette?.colors[t]?.[0]||colorNames[t]+'色高亮';
  const dot=t=>`<i class="mb-dot" data-tint="${t}"></i>`;
  const fieldOptions=key=>Object.entries(columns).map(([k,text])=>`<option value="${k}"${key===k?' selected':''}>${text}</option>`).join('');
  const source=m=>{
    const f=files.find(file=>file.digest===m.digest);
    if(!f)return '原文件已更换';
    return (f.edition_name||f.kind||'正文')+' · 第 '+m.page+' 页';
  };
  function refreshColors(data){
    if(!current()||palette&&data.rev<palette.rev)return;
    palette=data;LinkDesk.setColors(data);reader.dispatchEvent(new Event('thumbmarks'));
    if(area)space.markBook?.refresh();
  }
  function watch(e){refreshColors(e.detail);}
  space.addEventListener('palettechange',watch);
  async function getPalette(){
    try{
      const p=await api('mark-palette');
      refreshColors(p);
      return true;
    }catch{if(current())notify('颜色设置暂时无法读取，请稍后重试');return false;}
  }
  getPalette();

  async function settings(){
    if(!await getPalette()||!current())return;
    const rev=palette.rev;
    showPanel('高亮颜色与笔记',`<div class="mb-settings">
      <p>自定义每种颜色的含义和默认摘录栏目。已有高亮按颜色重新归类，不改动原文和笔记。</p>
      <div class="mb-hints"><span>颜色含义</span><span>默认摘录到</span></div>
      <div class="mb-pref"></div>
      <div class="ink-actions"><button class="plain" data-mb-reset>恢复默认</button><button class="primary" data-mb-save>保存设置</button></div>
      <div role="status" class="mark-error"></div>
      </div>`);
    const place=$('.mb-pref',panel);
    function draw(colors){
      place.innerHTML=Object.keys(colorNames).map(k=>{
        const [label,target]=colors[k];
        return `<div class="mb-colorline" data-mb-color="${k}">
          <label>${dot(k)}<input maxlength="24" value="${esc(label)}" aria-label="${colorNames[k]}色含义"></label>
          <select aria-label="${colorNames[k]}色默认栏目">${fieldOptions(target)}</select></div>`;
      }).join('');
    }
    draw(palette.colors);
    $('[data-mb-reset]',panel).onclick=()=>draw(palette.defaults);
    $('[data-mb-save]',panel).onclick=async()=>{
      const colors=Object.fromEntries($$('[data-mb-color]',panel).map(row=>[
        row.dataset.mbColor,[$('input',row).value.trim(),$('select',row).value]
      ]));
      panel.inert=true;
      try{
        const data=await api('mark-palette',{epoch,rev,colors});
        if(!current())return;
        space.dispatchEvent(new CustomEvent('palettechange',{detail:data}));
        panel.close();notify('高亮设置已保存');
      }catch(e){$('.mark-error',panel).textContent=e.message;}
      finally{panel.inert=false;}
    };
  }
  // Position the viewport at the annotation, not just at the top of its PDF page.
  function jump(mark){
    const dest=figures.jump(mark,true)||container,pane=dest.closest('.reader');
    const rect=mark.rects?.[0],token=++jumpToken;
    if(!rect)return;
    function reveal(attempt){
      if(!current()||!dest.isConnected||token!==jumpToken)return;
      const leaf=dest.children[mark.page-1];
      if(!leaf?.offsetHeight||pane.snapshot?.()?.digest!==mark.digest){
        if(attempt<70)setTimeout(()=>reveal(attempt+1),100);
        return;
      }
      const [x,y,u,v]=rect;
      if(!pane.prefs?.fitPage)dest.scrollTop=leaf.offsetTop+Math.min(y,v)*leaf.offsetHeight-dest.clientHeight*.25;
      const left=leaf.offsetLeft+Math.min(x,u)*leaf.offsetWidth;
      if(left<dest.scrollLeft||left+Math.abs(x-u)*leaf.offsetWidth>dest.scrollLeft+dest.clientWidth)
        dest.scrollLeft=Math.max(0,left-dest.clientWidth*.15);
      for(const node of $$('.mb-pointer',dest))node.remove();
      const frame=document.createElement('span');frame.className='mb-pointer';
      frame.style.cssText=`left:${100*Math.min(x,u)}%;top:${100*Math.min(y,v)}%;width:${100*Math.abs(x-u)}%;height:${100*Math.abs(y-v)}%`;
      // PDF.js may replace children during first paint.
      const indicate=(attempt=0)=>{
        if(token!==jumpToken||!leaf.isConnected)return;
        if(!$('canvas[data-rendered]',leaf)&&attempt<40){setTimeout(()=>indicate(attempt+1),90);return;}
        leaf.append(frame);setTimeout(()=>frame.remove(),2400);
      };
      indicate();
    }
    requestAnimationFrame(()=>reveal(0));
  }
  function showNotes(){
    if(modal.classList.contains('focus-paper'))$('[data-focus-paper]',modal)?.click();
    area?.showReadingNotes?.();
  }
  function append(m,key){
    const f=files.find(v=>v.digest===m.digest),form=area&&$('form',area);
    if(!f){notify('原 PDF 已更换，请重新打开文献');return;}
    if(!current()||form?.busy||form?.inert){notify('请等待本次笔记保存完成');return;}
    const input=pair?$('.pair-notes textarea',modal):form?.elements[key];
    if(!input||input.disabled){notify('笔记正在载入，请稍后再试');return;}
    const cite=`〔${code(f.id)} · ${f.kind||'正文'} · 第 ${m.page} 页${PageAtlas.suffix(f.digest,m.page)}〕`;
    const parts=[(m.quote||'画线')+' '+cite];
    if(m.note?.trim())parts.push(m.note.trim());
    const add=parts.join('\n').replace(/\r\n?/g,'\n');
    if(input.value.includes(add)){notify('此栏已有这条摘录');return;}
    if(pair)$('.pair-notes',modal).open=true;
    else showNotes();
    const root=input.richRoot||input;
    input.value+=(input.value?'\n\n':'')+add;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    root.scrollIntoView({block:'center',inline:'nearest'});
    if(!pair)flush(String(r.id),form);
    notify(pair?'已摘录至对比笔记':'已加入「'+columns[key]+'」草稿');
  }
  function close(){
    closed=true;sequence++;
    space.removeEventListener('palettechange',watch);
  }
  const kit={meaning,settings,jump,append,showNotes,close,colorNames};
  if(pair||!area||reader.classList.contains('split-copy')||space.markBook)return kit;

  const folder=document.createElement('div');folder.className='mb-folder';
  area.before(folder);
  folder.innerHTML=`<div class="mb-switch" role="group" aria-label="阅读侧栏">
    <button type="button" data-mb-tab="notes" aria-pressed="true">阅读笔记</button>
    <button type="button" data-mb-tab="analysis" aria-pressed="false">方法解析</button>
    <button type="button" data-mb-tab="marks" aria-pressed="false">全部批注<small></small></button>
    <button type="button" data-mb-tab="figures" aria-pressed="false">图表收藏</button>
    </div><div class="mb-pane" hidden>
      <div class="mb-tools">
        <div class="mb-search">${icon('search')}<input type="search" aria-label="在批注中查找" placeholder="查找批注或原文"></div>
        <select aria-label="筛选颜色" data-mb-filter></select>
        <select aria-label="批注排序" data-mb-sort><option value="group">按颜色</option><option value="page">按页码</option><option value="new">最新添加</option></select>
        <button class="plain" title="高亮含义与默认摘录栏目" aria-label="高亮设置" data-mb-settings>${icon('adjust')}</button>
      </div>
      <div class="mb-list"></div>
    </div>`;
  const analysis=document.createElement('div');
  analysis.className='depth-pane';analysis.hidden=true;
  folder.append(area,analysis);
  const pane=$('.mb-pane',folder),list=$('.mb-list',folder),search=$('input',pane);
  const filter=$('[data-mb-filter]',pane),sort=$('[data-mb-sort]',pane);
  let tab='notes',savedFigures=[],figureQuery='',markQuery='';
  const count=$('[data-mb-tab="marks"] small',folder);
  const choices=new Map();
  const empty=(title,hint)=>`<div class="mb-empty"><b>${title}</b><p>${hint}</p></div>`;
  function markHtml(m){
    const key=choices.get(m.id)||palette?.colors[m.tint]?.[1]||'findings';
    const style=m.style==='line'?'画线':m.style==='underline'?'下划线':'高亮';
    return `<article class="mb-card" data-mb-id="${m.id}" data-tint="${m.tint}">
      <div class="mb-line"><button class="plain mb-origin" data-mb-goto title="定位到原文选区">${dot(m.tint)}${esc(source(m))} ↗</button>
        <button class="plain" data-fo-link>关联</button><button class="plain mb-edit" data-mb-edit>${m.note?'编辑':'写批注'}</button></div>
      <button class="plain mb-quote" data-mb-goto title="${style} · ${esc(meaning(m.tint))}">${esc(m.quote||'手动画线')}</button>
      ${m.note?`<div class="mb-comment">${esc(m.note)}</div>`:''}
      <div class="mb-send"><select aria-label="摘录到笔记栏目" data-mb-target>${fieldOptions(key)}</select>
        <button type="button" data-mb-add>${icon('plus')}加入笔记</button>
      </div></article>`;
  }
  function showMarks(){
    const all=getMarks(),q=search.value.trim().toLowerCase();
    const rows=all.filter(m=>(!filter.value||m.tint===filter.value)&&
      (!q||[m.quote,m.note,meaning(m.tint),source(m)].join('\n').toLowerCase().includes(q)));
    rows.sort((a,b)=>sort.value==='new'?b.id-a.id:
      files.findIndex(f=>f.digest===a.digest)-files.findIndex(f=>f.digest===b.digest)||
      a.page-b.page||Math.min(a.rects[0][1],a.rects[0][3])-Math.min(b.rects[0][1],b.rects[0][3])||a.id-b.id);
    if(!rows.length){
      list.innerHTML=all.length?empty('未找到匹配的批注','试试其他颜色或关键词。'):
        empty('选中原文，标记重点','在 PDF 中选中文字并点击高亮颜色，也可以给扫描页画线。');
      return;
    }
    if(sort.value!=='group'){list.innerHTML=rows.map(markHtml).join('');return;}
    list.innerHTML=Object.keys(colorNames).map(k=>{
      const same=rows.filter(m=>m.tint===k);
      return same.length?`<div class="mb-group">${dot(k)}${esc(meaning(k))}<small>${same.length}</small></div>${same.map(markHtml).join('')}`:'';
    }).join('');
  }
  function showFigures(){
    const q=search.value.trim().toLowerCase();
    const rows=savedFigures.filter(o=>!q||[o.title,o.kind,o.note,o.method,figureLocation(r,o)].join('\n').toLowerCase().includes(q));
    list.innerHTML=rows.map(o=>`<article class="mb-card mb-figure" data-mb-figure="${o.id}">
      <div class="mb-line">${figureFile(r,o)?`<button class="plain mb-origin" data-mb-goto>${esc(figureLocation(r,o))} ↗</button>`:`<small>${esc(figureLocation(r,o))}</small>`}
      <button class="plain mb-edit" data-mb-edit>编辑</button></div>
      <button class="plain mb-picture" data-zoom="${esc(o.sha)}" title="放大图片"><img loading="lazy" src="/api/images/${esc(o.sha)}" alt="${esc(o.title||o.kind)}"></button>
      <div class="mb-caption"><small>${esc(o.kind)}</small> ${esc(o.title||o.method)}</div>
      ${o.note?`<div class="mb-comment">${esc(o.note)}</div>`:''}</article>`).join('')||
       (q?empty('未找到图表','试试其他关键词。'):empty('本篇还没有图表','点 PDF 工具栏「框选」，选取图表后点「收藏」。'));
  }
  async function loadFigures(){
    if(tab!=='figures')return;
    const ticket=++sequence;
    try{
      const data=await api('figures');
      if(!current()||ticket!==sequence||tab!=='figures')return;
      savedFigures=data.filter(o=>o.paper===r.id);
      showFigures();
    }catch{if(current()&&tab==='figures')list.innerHTML=empty('图表加载失败','请稍后重新打开图表收藏。');}
  }
  function refresh(){
    count.textContent=getMarks().length||'';
    for(const links of $$('.quote-links',area))links.refresh?.();
    const previous=filter.value;
    filter.innerHTML='<option value="">全部颜色</option>'+Object.keys(colorNames).map(t=>`<option value="${t}">${colorNames[t]} · ${esc(meaning(t))}</option>`).join('');
    filter.value=previous;
    if(tab==='marks')showMarks();
  }
  function switchTo(next){
    if(tab==='figures')figureQuery=search.value;
    if(tab==='marks')markQuery=search.value;
    tab=next;
    for(const b of $$('[data-mb-tab]',folder))b.setAttribute('aria-pressed',String(b.dataset.mbTab===tab));
    area.hidden=tab!=='notes';pane.hidden=['notes','analysis'].includes(tab);
    analysis.hidden=tab!=='analysis';
    if(!analysis.hidden){Depth.side(analysis,r,reader,container);return;}
    if(tab==='notes')return;
    folder.dataset.side=tab;
    search.placeholder=tab==='marks'?'查找原文或批注':'查找本篇图表';
    search.setAttribute('aria-label',search.placeholder);
    search.value=tab==='marks'?markQuery:figureQuery;
    list.scrollTop=0;
    if(tab==='marks')refresh();
    else{list.replaceChildren();loadFigures();}
  }
  for(const b of $$('[data-mb-tab]',folder))b.onclick=()=>switchTo(b.dataset.mbTab);
  area.showReadingNotes=()=>switchTo('notes');
  $('[data-mb-settings]',folder).onclick=settings;
  search.oninput=()=>{list.scrollTop=0;if(tab==='marks')showMarks();else showFigures();};
  filter.onchange=sort.onchange=()=>{list.scrollTop=0;showMarks();};
  list.onchange=e=>{
    const select=e.target.closest('[data-mb-target]');
    if(select)choices.set(+select.closest('[data-mb-id]').dataset.mbId,select.value);
  };
  list.onclick=e=>{
    const row=e.target.closest('.mb-card');if(!row)return;
    const m=row.dataset.mbId?getMarks().find(o=>o.id===+row.dataset.mbId):savedFigures.find(o=>o.id===+row.dataset.mbFigure);
    if(!m)return;
    if(e.target.closest('[data-fo-link]'))return Folio.links(m.id);
    if(e.target.closest('[data-mb-goto]'))jump(m);
    if(e.target.closest('[data-mb-edit]'))row.dataset.mbId?editMark(m):editFigure(m,null,loadFigures);
    if(e.target.closest('[data-mb-add]'))append(m,$('select',row).value);
  };
  function findExcerpt(digest,page,till){
    const matches=getMarks().filter(m=>m.page===page&&m.digest===digest&&m.quote&&till.endsWith(m.quote.trim().replace(/\r\n?/g,'\n')));
    return matches.length===1?matches[0]:null;
  }
  space.markBook={refresh,loadFigures,jump,findExcerpt,open:()=>{
    if(modal.classList.contains('focus-paper'))$('[data-focus-paper]',modal)?.click();
    switchTo('marks');
  }};
  refresh();
  return kit;
}
