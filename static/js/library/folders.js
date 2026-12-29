'use strict';
const FolderSetup=(()=>{
  const send=(op,opts={})=>api('folders',{op,epoch:state.epoch,...opts});
  function show(first=false){
    const d=TempStack.panel(first?'从已有文献开始':'导入与同步文件夹',`
      <section class="ds-body"><p>选择一个包含分类子文件夹的目录。PDF 会复制到文献库，保留原件和文件名。以后打开时自动检查新增文件。</p>
      <div class="ds-roots"></div>
      <form><label for="ds-path">文献目录</label>
        <div class="ds-row"><input id="ds-path" required placeholder="选择文件夹，或粘贴完整路径" autocomplete="off">
        <button type="button" id="ds-pick">${icon('folder')} 选择文件夹</button></div>
        <label class="ds-check"><input type="checkbox" checked>沿用已有分类</label>
        <small id="ds-hint"></small>
        <div id="ds-preview" hidden></div>
        <footer><button type="button" class="plain" id="ds-skip">${first?'稍后导入':'完成'}</button>
          <button class="primary" type="submit">预览目录</button></footer>
      </form></section>`);
    d.classList.add('ds-dialog');
    const form=$('form',d),input=$('#ds-path',d),choice=$('input[type=checkbox]',d),list=$('.ds-roots',d);
    const main=$('button.primary',form),summary=$('#ds-preview',d),msg=$('[role=alert]',d);
    let preview,busy=false;
    function draw(){
      list.innerHTML=state.folders.roots.map((x,i)=>`<div><span title="${esc(x.path)}">${esc(x.path)}<small>${x.folders?'沿用文件夹分类':'按内容分类'} · 自动同步</small></span>
        <button type="button" data-stop="${i}" class="plain">停止同步</button></div>`).join('');
    }
    function hint(){
      $('#ds-hint',d).textContent=choice.checked?'第一层子文件夹作为分类，更深的目录作为标签。根目录中的文献按目录名归类。':'按标题和文件名尝试归类，保留原始目录层级供浏览。';
    }
    function reset(){preview=null;summary.hidden=true;msg.textContent='';main.textContent='预览目录';}
    async function run(fn){
      if(busy)return;
      busy=true;d.setAttribute('aria-busy','true');d.inert=true;msg.textContent='';
      try{await fn();}catch(e){msg.textContent=e.message;main.textContent=preview?'确认导入':'预览目录';}
      finally{d.inert=false;busy=false;d.removeAttribute('aria-busy');}
    }
    input.oninput=reset;choice.onchange=hint;
    $('#ds-pick',d).onclick=()=>run(async()=>{
      const r=await send('pick');
      if(r.path){input.value=r.path;reset();}
    }).then(()=>{if(!preview&&input.value&&!msg.textContent)form.requestSubmit();});
    list.onclick=async e=>{
      const b=e.target.closest('[data-stop]');if(!b)return;
      const path=state.folders.roots[+b.dataset.stop].path;
      if(await ask('停止同步这个目录？','已入库的 PDF、笔记和原始文件都将保留。','停止同步'))
        run(async()=>{state.folders=await send('remove',{path});draw();reset();});
    };
    form.onsubmit=e=>{
      e.preventDefault();
      run(async()=>{
        await flushAll();
        if(!preview){
          main.textContent='正在扫描…';
          preview=await send('preview',{path:input.value});
          summary.innerHTML=`<strong>${preview.count} 份 PDF · ${preview.groups.length} 个目录</strong><small>导入时会合并相同文件，未读文献不计入阅读量。</small>${preview.groups.map(([k,n])=>`<div><span>${esc(k)}</span><b>${n}</b></div>`).join('')}`;
          summary.hidden=false;main.textContent='确认导入';return;
        }
        main.textContent='正在导入，请保留窗口…';
        const item=preview;preview=null;
        state.folders=await send('add',{path:item.path,count:item.count,folders:choice.checked});
        input.value='';draw();
        await syncLibrary(true);d.close();go('library');
      });
    };
    function skip(){run(async()=>{if(first)state.folders=await send('skip');d.close();});}
    d.oncancel=e=>{e.preventDefault();skip();};
    $('#ds-skip',d).onclick=$('header button',d).onclick=skip;
    draw();hint();
  }
  function welcome(){
    if(!state.folders.skip&&!state.records.length&&!state.folders.roots.length&&!state.trash.length)show(true);
  }
  $('#zone-folders').onclick=()=>{$('#zone-options').hidePopover();show();};
  return {show,welcome};
})();
