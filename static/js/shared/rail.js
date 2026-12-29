'use strict';
const Rail=(()=>{
  const tools='#reading-group,#notebooks,#overview,#lab';
  const scroll={papers:0,tools:0};
  function choose(group){
    const side=$('#reading-rail'),area=$('.rail-scroll',side);
    if(group===side.dataset.space)return;
    if(side.dataset.space)scroll[side.dataset.space]=area.scrollTop;
    side.dataset.space=group;
    for(const b of $$('[data-rail-space]'))b.setAttribute('aria-pressed',String(b.dataset.railSpace===group));
    area.scrollTop=scroll[group];
    localStorage.setItem('reader.sidebar',group);
  }
  function reveal(key,selected){
    const b=$('#reading-rail [data-view="'+CSS.escape(key)+'"]');
    if(b||selected)choose(!selected&&b?.closest(tools)?'tools':'papers');
  }
  function sync(){
    const side=$('#reading-rail'),active=$('.rail-scroll .active',side);
    for(const b of $$('[data-rail-space]')){
      b.classList.toggle('rail-away',!!active&&b.getAttribute('aria-pressed')==='false'&&
        b.dataset.railSpace===(active.closest(tools)?'tools':'papers'));
    }
  }
  function find(){
    if(!state)return;
    const nodes=$$('#reading-rail .rail-scroll :is(button[data-view],button[data-folder-key],button[data-scope],#favorites,#zone-gallery,#smart-new,[data-org-scope]),#trash,#zone-options button[id]');
    const d=TempStack.panel('查找功能','<input type="search" autocomplete="off" class="rail-query" placeholder="输入功能或分类名称，如批注、备份"><div class="rail-results"></div>');
    const box=$('.rail-results',d),input=$('input',d);
    const shortcuts=new Map([['文件变动',()=>ChangeBox.open()],['阅读时间线',()=>{go('footprints');Replay.pick();}]]);
    const list=nodes.filter(n=>!n.hidden&&n.textContent.trim()).map(n=>({
      name:n.querySelector('span')?.textContent||n.textContent.trim(),
      group:n.closest('details')?.querySelector('summary')?.textContent.trim()||(n.closest('#zone-options')?'设置':'文献库'),
      run:()=>{
        choose(n.closest(tools)?'tools':'papers');
        const section=n.closest('details');if(section)section.open=true;
        if(n.closest('#zone-options'))$('#zone-options').showPopover();
        n.click();
      }
    }));
    for(const [name,run] of shortcuts)list.push({name,run,group:'阅读与同步'});
    const filter=()=>{
      const q=input.value.trim().toLowerCase();
      box.innerHTML=list.map(({name,group},i)=>(name+' '+group).toLowerCase().includes(q)?
        `<button class="plain" data-dest="${i}"><span>${esc(name)}</span><small>${esc(group)}</small></button>`:'').join('')||'<p class="muted">没有找到相应功能</p>';
      box.scrollTop=0;
    };
    input.oninput=filter;filter();input.focus();
    box.onclick=e=>{const b=e.target.closest('[data-dest]');if(b){d.close();list[+b.dataset.dest].run();}};
    d.addEventListener('keydown',e=>{
      const b=$$('button',box),i=b.indexOf(document.activeElement);
      if(e.isComposing)return;
      if(e.key==='Enter'&&e.target===input)b[0]?.click();
      if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();(b[i+(e.key==='ArrowDown'?1:-1)]||input).focus();}
    });
  }
  function mount(){
    $('#rail-find').innerHTML=icon('search');$('#rail-find').onclick=find;
    for(const b of $$('[data-rail-space]')){
      b.innerHTML=icon(b.dataset.railSpace==='papers'?'library':'journal')+'<span>'+b.textContent+'</span>';
      b.onclick=()=>{choose(b.dataset.railSpace);sync();};
    }
    choose(localStorage.getItem('reader.sidebar')==='tools'?'tools':'papers');

  }
  return {mount,sync,reveal};
})();
