'use strict';
const ToolStrip=(()=>{
  const labels={nav:'目录',search:'文内查找',history:'后退与前进',files:'正文及附件',page:'翻页与页码',zoom:'缩放',
    columns:'版面适配',ink:'批注与框选',margins:'页边批注',equations:'公式与符号',references:'文内链接',pairs:'位置配对',
    compare:'版本差异',scan:'本地 OCR',layout:'阅读设置',external:'单独打开 PDF'};
  const profiles={single:'单篇阅读',pair:'并排对读',focus:'专注阅读'};
  const selectors={nav:'[data-reader=nav]',search:'[data-reader=search]',history:'[data-reader=back],[data-reader=forward]',
    files:'[data-part=edition]',page:'[data-part=prev-page],[data-part=folio],[data-part=total],[data-part=next-page]',
    zoom:'[data-part=minus],[data-part=fit],[data-part=plus]',columns:'[data-columns-menu]',ink:'.ink-tools',
    references:'[data-xref]',scan:'[data-recognize]',layout:'[data-layout-menu]',external:'[data-part=external]'};
  const defaults={single:'nav search history files page zoom columns ink margins equations layout',
    pair:'nav search history files page zoom ink',focus:'nav history files page zoom'};
  const key=m=>'pdf.tools.1.'+m;
  const mode=()=>modal.classList.contains('focus-paper')?'focus':modal.classList.contains('pair')?'pair':'single';
  function profile(m,reset=false){
    let data;
    if(!reset)try{data=JSON.parse(localStorage.getItem(key(m)));}catch{}
    const order=Array.isArray(data?.order)?data.order:[];
    const on=Array.isArray(data?.on)?data.on:defaults[m].split(' ');
    return {order:[...new Set([...order.filter(k=>Object.hasOwn(labels,k)),...Object.keys(labels)])],on:new Set([...on,'page','files'])};
  }
  function refresh(){
    for(const p of $$('.workspace .reader',modal))p.refreshTools?.();
  }
  function settings(){
    const d=document.createElement('dialog'),m=mode();
    let cfg=profile(m),drag='';
    d.className='ts-settings';d.setAttribute('aria-label','自定义工具栏');
    d.innerHTML=`<header><h2>自定义工具栏</h2><span>${profiles[m]}</span>
      <button class="plain" aria-label="取消">${icon('close')}</button></header>
      <p>拖动排序。取消勾选的工具保留在「更多」中。</p>
      <div class="ts-sort"></div>
      <footer><button class="plain" data-ts-reset>恢复默认</button><button data-ts-save class="primary">完成</button></footer>`;
    document.body.append(d);d.onclose=()=>d.remove();
    $('header button',d).onclick=()=>d.close();
    const list=$('.ts-sort',d);
    const render=()=>{
      const keys=cfg.order.filter(k=>k!=='pairs'||modal.classList.contains('same-paper'));
      list.innerHTML=keys.map((k,i)=>`<div draggable="true" data-ts-row="${k}">
        <span class="ts-grip" aria-hidden="true">⠿</span>
        <label><input type="checkbox" ${cfg.on.has(k)?'checked':''} ${['page','files'].includes(k)?'disabled':''}>${labels[k]}</label>
        <button class="plain" data-ts-step="-1" title="上移" ${i?'':'disabled'}>↑</button>
        <button class="plain" data-ts-step="1" title="下移" ${i===keys.length-1?'disabled':''}>↓</button></div>`).join('');
      function move(k,target){
        if(!keys.includes(k)||!keys.includes(target)||k===target)return;
        const idx=cfg.order.indexOf(target);
        cfg.order.splice(cfg.order.indexOf(k),1);cfg.order.splice(idx,0,k);render();
        $('[data-ts-row="'+k+'"]',list).scrollIntoView({block:'nearest'});
      }
      for(const row of list.children){
        const k=row.dataset.tsRow;
        $('input',row).onchange=e=>e.target.checked?cfg.on.add(k):cfg.on.delete(k);
        row.ondragstart=e=>{drag=k;e.dataTransfer.setData('text/plain',k);e.dataTransfer.effectAllowed='move';};
        row.ondragend=()=>{drag='';};
        row.ondragover=e=>{if(drag){e.preventDefault();row.classList.add('ts-hover');}};
        row.ondragleave=()=>row.classList.remove('ts-hover');
        row.ondrop=e=>{e.preventDefault();row.classList.remove('ts-hover');move(drag,k);drag='';};
        for(const b of $$('button',row))b.onclick=()=>move(k,keys[keys.indexOf(k)+Number(b.dataset.tsStep)]);
      }
    };
    $('[data-ts-reset]',d).onclick=()=>{cfg=profile(m,true);render();};
    $('[data-ts-save]',d).onclick=()=>{
      try{localStorage.setItem(key(m),JSON.stringify({order:cfg.order,on:[...cfg.on]}));}
      catch{toast('本机设置空间不足，未保存工具栏');return;}
      refresh();d.close();
    };
    render();d.showModal();
  }
  function mount(pane,r){
    const tools=$('.controls',pane),nodes={};
    for(const [k,sel] of Object.entries(selectors))nodes[k]=$$(sel,tools);
    function action(name,title,content,run){
      const b=document.createElement('button');
      b.className='ts-action';b.type='button';b.title=title;b.setAttribute('aria-label',title);
      b.innerHTML=content;b.dataset.ts=name;b.onclick=run;tools.append(b);nodes[name]=[b];return b;
    }
    action('margins',labels.margins,'<svg class="ico" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" fill="none"><path d="M3 4h18v13h-9l-5 4v-4H3zM7 9h10m-10 4h6"/></svg>',()=>Margins.toggle(pane));
    action('equations',labels.equations,'<span class="ts-symbol">∑</span>',()=>Equations.open(pane));
    action('compare',labels.compare,icon('pair'),()=>VersionDiff.open(r.id,pane.snapshot()?.digest));
    if(modal.classList.contains('same-paper'))action('pairs',labels.pairs,icon('clip'),()=>PairPoints.open(pane.closest('.workspace')));
    const more=action('more','更多阅读工具','<svg viewBox="0 0 18 18" width="17" height="17" fill="currentColor"><circle cx="3" cy="9" r="1.45"/><circle cx="9" cy="9" r="1.45"/><circle cx="15" cy="9" r="1.45"/></svg>',menu);
    more.setAttribute('aria-expanded','false');more.style.order=99;
    let popup;
    function menu(){
      if(popup?.matches(':popover-open')){popup.hidePopover();return;}
      const p=popup=document.createElement('div');
      p.className='ts-popup';p.setAttribute('popover','auto');pane.append(p);
      const cfg=profile(mode());
      function add(label,run,tool){
        const b=document.createElement('button');
        b.type='button';b.dataset.tsItem=tool;b.textContent=label;
        b.onclick=()=>{p.hidePopover();run();};p.append(b);
      }
      for(const k of cfg.order){
        if(cfg.on.has(k)||!nodes[k]?.length)continue;
        const items=k==='ink'?$$('button',nodes[k][0]):nodes[k];
        for(const item of items){
          const title=items.length===1?labels[k]:item.getAttribute('aria-label')||item.title||item.textContent;
          add(title,()=>item.click(),k);
          p.lastChild.disabled=!!item.disabled;
        }
      }
      add('阅读快照与布局…',()=>FocusUI.shelf(pane),'snapshots');
      add('阅读断点备注　Alt+N',()=>ReadingStop.edit(pane),'breakpoint');
      add('问 Codex　Alt+J',()=>FocusUI.question(),'codex');
      add('收藏本页与重要页面…',()=>Switcher.pages(pane),'favorites');
      add('快速切换　Ctrl+P',()=>Switcher.open(),'quick');
      add('局部放大镜　按住 M',()=>pane.loupe.toggle(),'loupe');
      add('本文件阅读时间线',()=>StudioUI.timeline(pane),'timeline');
      add('暂存当前位置　Alt+B',()=>Lens.pin(pane),'hold');
      add('速查与原文对照…',()=>Lens.tools(pane),'lens');
      add('反向引用',()=>ReadingPlus.incoming(r,pane),'reverse');
      add('批量识字',()=>ReadingPlus.batch({...pane.snapshot(),total:pane.pageCount()}),'batch');
      add('阅读手势与快捷键',ReadingPlus.keys,'keys');
      add('自定义工具栏…',settings,'settings');
      more.setAttribute('aria-expanded','true');
      p.ontoggle=()=>{if(!p.matches(':popover-open')){p.remove();more.setAttribute('aria-expanded','false');}};
      p.showPopover();
      const box=more.getBoundingClientRect();
      p.style.left=Math.max(6,Math.min(innerWidth-p.offsetWidth-6,box.right-p.offsetWidth))+'px';
      p.style.top=(box.bottom+6+p.offsetHeight>innerHeight?Math.max(5,box.top-6-p.offsetHeight):box.bottom+6)+'px';
    }
    pane.refreshTools=()=>{
      const cfg=profile(mode());
      cfg.order.forEach((k,i)=>{
        for(const node of nodes[k]||[]){
          node.style.order=String(i);node.classList.toggle('ts-tucked',!cfg.on.has(k));
        }
      });
    };
    pane.refreshTools();
  }
  return {mount,refresh};
})();
