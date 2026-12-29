'use strict';
const TabGroups=(()=>{
  const colors={blue:['蓝','#356bd2'],teal:['青','#087e80'],violet:['紫','#7953c6'],rose:['粉','#b63d70'],orange:['橙','#b55a1b'],green:['绿','#30794e'],slate:['灰','#5d6c81']};
  // Group members stay adjacent even after dragging, pinning or reopening a tab.
  function arrange(tabs){
    const ordered=[],seen=new Map();
    for(const t of tabs){
      const g=t.group;
      if(!g){ordered.push(t);continue;}
      if(seen.has(g.id))continue;
      seen.set(g.id,g);
      for(const u of tabs)if(u.group?.id===g.id){u.group=g;ordered.push(u);}
    }
    tabs.splice(0,tabs.length,...ordered);
  }
  function wire(list,tabs,closed,draw,save){
    const groups=[...new Map(tabs.filter(t=>t.group).map(t=>[t.group.id,t.group])).values()];
    const members=id=>[...tabs,...closed].filter(t=>t.group?.id===id);
    function update(){draw();save();}
    function join(t,g){
      if(g){t.group=g;g.fold=false;}
      else delete t.group;
      update();
    }
    function edit(t,group){
      const other=groups.filter(g=>g.id!==t?.group?.id);
      const title=group?'编辑标签组':'标签分组';
      let tint=group?.color||Object.keys(colors)[groups.length%Object.keys(colors).length];
      const box=TempStack.panel(title,`${t?`<p>${code(t.id)}　${esc(record(t.id).alias||record(t.id).title)}</p>
        <section>${t.group?`<button data-out>移出「${esc(t.group.name)}」</button>`:''}
          ${other.map(g=>`<button data-join="${g.id}"><i style="background:${colors[g.color][1]}"></i>加入 ${esc(g.name)}</button>`).join('')}</section>`:''}
        <form><label>${group?'标签组名称':'新建标签组'}<input required maxlength="32" placeholder="例如　跨族裔 SMR" value="${esc(group?.name||'')}"></label>
          <div class="ln-swatches">${Object.entries(colors).map(([id,[label,c]])=>`<button type="button" data-color="${id}" title="${label}色" aria-label="${label}色" style="--tab-ink:${c}"></button>`).join('')}</div>
          <footer>${group?'<button class="plain red" type="button" data-disband>解散组，保留标签</button>':''}
            <button class="primary" type="submit">${group?'保存':'创建并加入'}</button></footer></form>`);
      box.classList.add('ln-panel','ln-group-box');
      Folio.tabMenu(box,group,t);
      const swatches=$$('[data-color]',box);
      const paint=()=>swatches.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.color===tint)));
      paint();
      for(const b of swatches)b.onclick=()=>{tint=b.dataset.color;paint();};
      for(const b of $$('[data-join]',box))b.onclick=()=>{box.close();join(t,groups.find(g=>g.id===b.dataset.join));};
      if(t?.group)$('[data-out]',box).onclick=()=>{box.close();join(t,null);};
      if(group)$('[data-disband]',box).onclick=()=>{for(const u of members(group.id))delete u.group;box.close();update();};
      const input=$('input',box);input.select();
      $('form',box).onsubmit=e=>{
        e.preventDefault();
        const name=input.value.trim();
        if(!name||groups.some(g=>g!==group&&g.name===name)){$('[role=alert]',box).textContent='请输入未使用的组名';return;}
        box.close();
        if(group){
          Object.assign(group,{name,color:tint});
          for(const u of members(group.id))u.group=group;
          update();
        }else join(t,{name,color:tint,id:crypto.randomUUID().replaceAll('-',''),fold:false});
      };
    }
    let prev=null,moving,rail,dragGroup;
    const reorder=(e,target)=>{
      if(!dragGroup||dragGroup===target.group)return;
      e.preventDefault();e.stopPropagation();
      const block=tabs.filter(u=>u.group===dragGroup);
      const rest=tabs.filter(u=>u.group!==dragGroup);
      const peers=target.group?rest.filter(u=>u.group===target.group):[target];
      const after=tabs.indexOf(block[0])<tabs.indexOf(target);
      const i=after?rest.indexOf(peers.at(-1))+1:rest.indexOf(peers[0]);
      rest.splice(i,0,...block);
      tabs.splice(0,tabs.length,...rest);
      dragGroup=null;update();
    };
    const nodes=$$('.paper-tab',list);
    for(const [i,node] of nodes.entries()){
      const t=tabs[i],g=t.group;
      node.addEventListener('dragover',e=>{if(dragGroup)e.preventDefault();});
      node.addEventListener('drop',e=>reorder(e,t));
      node.oncontextmenu=e=>{e.preventDefault();edit(t,null);};
      $('button[role=tab]',node).title+=' · 右键分组';
      node.addEventListener('dragstart',()=>moving=t);
      node.addEventListener('dragend',()=>moving=null);
      if(g){
        node.classList.add('ln-member');node.style.setProperty('--tab-ink',colors[g.color][1]);
        node.hidden=!!g.fold;
        if(g!==prev){
          const pill=document.createElement('button');
          pill.className='ln-group';pill.style.setProperty('--tab-ink',colors[g.color][1]);
          pill.setAttribute('aria-expanded',String(!g.fold));
          const items=tabs.filter(u=>u.group===g);
          pill.title=g.name+' · 单击展开或折叠，右键编辑，拖入标签加入此组';
          pill.innerHTML=`<span>${esc(g.name)}</span><small>${items.length}</small>`;
          if(items.some(u=>u.key===modal.dataset.tab))pill.classList.add('ln-live');
          pill.draggable=true;
          pill.ondragstart=e=>{dragGroup=g;e.dataTransfer.setData('text/plain',g.name);e.dataTransfer.effectAllowed='move';};
          pill.ondragend=()=>{dragGroup=null;};
          pill.onclick=()=>{
            const left=pill.getBoundingClientRect().left;
            g.fold=!g.fold;
            pill.setAttribute('aria-expanded',String(!g.fold));
            for(const child of $$('.paper-tab',pill.parentNode))child.hidden=g.fold;
            if(modal.classList.contains('su-vertical')){
              pill.scrollIntoView({block:'nearest',inline:'nearest'});
            }else if(!g.fold){
              const start=list.getBoundingClientRect().left;
              const goal=Math.min(left,start+Math.max(0,list.clientWidth-pill.offsetWidth-145));
              list.scrollLeft+=pill.parentNode.getBoundingClientRect().left-goal;
              const active=$('.paper-tab.active',pill.parentNode);
              if(active){
                const delta=active.getBoundingClientRect().right-list.getBoundingClientRect().right;
                if(delta>0)list.scrollLeft+=delta+3;
              }
            }else list.scrollLeft+=pill.getBoundingClientRect().left-left;
            pill.focus({preventScroll:true});
            save();
          };
          pill.oncontextmenu=e=>{e.preventDefault();edit(null,g);};
          pill.ondragover=e=>{if(moving||dragGroup){e.preventDefault();e.dataTransfer.dropEffect='move';}};
          pill.ondrop=e=>{if(dragGroup)return reorder(e,t);if(moving){e.preventDefault();e.stopPropagation();join(moving,g);}};
          rail=document.createElement('div');rail.className='fo-rail';
          node.before(rail);rail.append(pill);
        }
        rail.append(node);
      }
      prev=g;
    }
    const live=$('.ln-group.ln-live[aria-expanded=false]',list);
    if(live)live.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  return {arrange,wire};
})();
