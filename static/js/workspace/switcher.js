'use strict';
const Switcher=(()=>{
  const name=r=>r.alias||r.title;
  const normal=s=>s.normalize('NFKC').toLowerCase().replace(/[\s_\-./]+/g,'');
  const send=(op='list',entry={})=>api('favorite-pages',{...entry,op,epoch:state.epoch});
  const docOf=digest=>state.records.find(r=>r.digest===digest||r.files.some(f=>f.digest===digest));
  const source=x=>({...x.position,digest:x.digest,page:x.page});
  function visit(x){
    const pane=$('.reader.selected-pane',modal);
    Lens.jump(x.digest,x.page,[],source(x),pane);
  }
  const category=['公式','方法','图表','结果','其他'];
  async function pages(pane){
    const pos=pane?.snapshot?.(),paper=pos&&docOf(pos.digest);
    const d=TempStack.panel('重要页面',`${paper?`<form class="pn-save"><small>${code(paper.id)} · ${pos.digest===paper.digest?'正文':'附件'} · 第 ${pos.page} 页</small>
      <div><select aria-label="本页分类">${category.map(c=>`<option>${c}</option>`).join('')}</select>
      <input placeholder="本页重点（可选）" maxlength="140"><button disabled class="primary">收藏本页</button></div></form>`:''}
      <div class="pn-filter"><input type="search" placeholder="查找页面、文献或编号"><select aria-label="筛选重要页面"><option value="">所有分类</option>${category.map(c=>`<option>${c}</option>`).join('')}</select></div>
      <div class="pn-pages">正在读取…</div>`);
    d.classList.add('pn-panel','pn-album');
    $('.pn-filter',d).insertAdjacentHTML('beforeend','<button class="plain" data-shelf>快照与布局</button>');
    $('[data-shelf]',d).onclick=()=>{d.close();FocusUI.shelf(pane);};
    const list=$('.pn-pages',d),q=$('.pn-filter input',d),kind=$('.pn-filter select',d),form=$('form',d);
    let all=[],busy=false,revision=0;
    const here=()=>all.find(x=>x.digest===pos?.digest&&x.page===pos?.page);
    function render(){
      const token=++revision;
      const items=all.filter(x=>{
        const r=record(x.paper);
        return r&&(!kind.value||kind.value===x.kind)&&normal([name(r),r.title,code(r.id),x.title,x.kind,x.page].join(' ')).includes(normal(q.value));
      });
      list.innerHTML=items.map(x=>{
        const r=record(x.paper);
        return `<article><button data-page="${x.id}"><span class="pn-thumb"></span>
         <small>${esc(x.kind)} · ${code(r.id)} · ${x.digest===r.digest?'正文':'附件'} p.${x.page}</small>
         <b>${esc(x.title||name(r))}</b>${x.title?`<span>${esc(name(r))}</span>`:''}</button>
         <button class="plain" data-forget="${x.id}" title="取消页面收藏" aria-label="取消页面收藏">×</button></article>`;
      }).join('')||'<p>没有匹配的页面。可在阅读器「…」中收藏当前页。</p>';
      let queue=Promise.resolve();
      const observe=new IntersectionObserver(entries=>{
        for(const entry of entries)if(entry.isIntersecting){
          const el=entry.target;observe.unobserve(el);
          const x=items.find(v=>v.id===+el.parentNode.dataset.page);
          queue=queue.then(async()=>{
            if(!d.open||token!==revision)return;
            try{
              const {jpg}=await api('evidence-page',{epoch:state.epoch,paper:x.paper,digest:x.digest,page:x.page});
              if(!d.open||token!==revision)return;
              const img=new Image();img.src='data:image/jpeg;base64,'+jpg;await img.decode();
              const c=document.createElement('canvas');c.width=260;c.height=330;
              const k=Math.min(c.width/img.width,c.height/img.height);
              c.getContext('2d').drawImage(img,(260-img.width*k)/2,0,img.width*k,img.height*k);
              el.replaceChildren(c);
            }catch{el.textContent='预览暂不可用';}
          });
        }
      },{root:list});
      list.watch?.disconnect();list.watch=observe;
      for(const el of $$('.pn-thumb',list))observe.observe(el);
    }
    function refresh(data){
      all=data.items;
      if(form){
        const x=here();$('input',form).value=x?.title||'';$('select',form).value=x?.kind||'公式';
        $('button',form).textContent=x?'更新本页':'收藏本页';$('button',form).disabled=false;
      }
      render();
    }
    const report=e=>$('[role=alert]',d).textContent=e.message;
    d.addEventListener('close',()=>list.watch?.disconnect());
    q.oninput=kind.onchange=render;
    if(form)form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;busy=true;
      try{
        const data=await send('save',{...pos,paper:paper.id,kind:$('select',form).value,title:$('input',form).value,saved:here()?.saved});
        q.value=kind.value='';refresh(data);
        $('button',form).textContent='已保存';
      }catch(e){report(e);}finally{busy=false;}
    };
    list.onclick=async e=>{
      const b=e.target.closest('button');if(!b||busy)return;
      const x=all.find(x=>x.id===+(b.dataset.page||b.dataset.forget));if(!x)return;
      if(b.dataset.page){d.close();visit(x);return;}
      if(!await ask('取消该页收藏？','仅移出重要页面，保留 PDF、书签和批注。','取消收藏'))return;
      busy=true;
      try{refresh(await send('remove',{paper:x.paper,digest:x.digest,page:x.page,saved:x.saved}));}
      catch(e){report(e);}finally{busy=false;}
    };
    try{refresh(await send());}catch(e){report(e);}
  }

  function open(){
    if(!state?.records||StudioTabs.busy()||$('dialog[open]:not(#modal)')||modal.open&&!modal.classList.contains('desk'))return false;
    const d=TempStack.panel('快速切换',`<input class="pn-query" type="search" autocomplete="off" placeholder="标题、别名、编号、标签组或专题…" aria-label="快速查找">
      <div class="pn-filters">${['全部','标签','标签组','专题','最近','重要页','文献'].map(k=>`<button class="plain">${k}</button>`).join('')}</div>
      <div class="pn-results" role="listbox" aria-label="切换结果"></div>
      <footer><small>↑ ↓ 选择　Enter 打开　Esc 返回</small><button class="plain" data-album>重要页面</button></footer>`);
    d.classList.add('pn-panel','pn-switcher');
    const q=$('.pn-query',d),host=$('.pn-results',d),rows=[],{tabs,current}=StudioTabs.layout();
    let index=0,filter='全部',shown=[],locked=false;
    function add(type,title,sub,fn,terms=''){
      rows.push({type,title,sub,fn,key:normal([title,sub,terms].join(' '))});
    }
    const use=t=>StudioTabs.selectTab(t.key);
    const groups=new Map();
    for(const t of tabs){
      if(t.group&&!groups.has(t.group.id))groups.set(t.group.id,t);
      const r=record(t.id);if(!r)continue;
      const pos=t.sources?.[t.selectedPane||0]||t.sources?.[0];
      const label=t.mode==='supp'?'正文与附件 · ':t.mode==='pair'?'对读 · ':'';
      add('标签',label+name(r)+(t.other?' / '+name(record(t.other)):''),[code(t.id),t.group?.name,pos?'p.'+pos.page:'',current===t.key?'当前':''].filter(Boolean).join(' · '),()=>use(t),r.title);
    }
    for(const t of groups.values()){
      const group=tabs.filter(u=>u.group?.id===t.group.id);
      add('标签组',t.group.name,group.length+' 个标签',()=>use(group.find(u=>u.key===current)||t));
    }
    if(StudioTabs.space())add('专题','默认工作空间','返回',()=>StudioTabs.switchSpace(null));
    for(const r of state.records){
      const matching=tabs.find(t=>t.id===r.id&&t.mode==='single');
      add('文献',name(r),code(r.id)+' · '+(r.journal||r.title),()=>matching?use(matching):r.pdf?openDesk(r.id):detail(r.id),
        [r.title,r.category,r.project_names,r.origins].join(' '));
    }
    function highlight(){
      for(const [i,row] of [...host.children].entries())row.setAttribute('aria-selected',String(i===index));
      host.children[index]?.scrollIntoView({block:'nearest'});
    }
    function draw(keep=false){
      const terms=q.value.trim().split(/\s+/).map(normal),old=keep?shown[index]:null;
      const order=['标签','标签组','专题','最近','重要页','文献'];
      shown=rows.filter(x=>(filter==='全部'||filter===x.type)&&terms.every(t=>x.key.includes(t)))
        .sort((a,b)=>order.indexOf(a.type)-order.indexOf(b.type));
      index=Math.max(0,shown.indexOf(old));
      for(const b of $$('.pn-filters button',d))b.setAttribute('aria-pressed',String(b.textContent===filter));
      host.innerHTML=shown.map((x,i)=>`<button role="option" data-pick="${i}" tabindex="-1"><small>${x.type}</small><span><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span></button>`).join('')||'<p>没有匹配结果</p>';
      highlight();
    }
    async function run(n){
      if(!shown[n]||locked)return;locked=true;
      try{const ok=await shown[n].fn();if(ok!==false)d.close();}
      catch(e){$('[role=alert]',d).textContent=e.message;}finally{locked=false;}
    }
    for(const b of $$('.pn-filters button',d))b.onclick=()=>{filter=b.textContent;draw();q.focus();};
    $('[data-album]',d).onclick=()=>{d.close();pages();};
    host.onclick=e=>{const b=e.target.closest('[data-pick]');if(b)run(+b.dataset.pick);};
    q.oninput=()=>draw();
    q.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();d.close();}
      else if(e.key==='Enter'){e.preventDefault();run(index);}
      else if(['ArrowUp','ArrowDown'].includes(e.key)&&shown.length){
        e.preventDefault();index=(index+(e.key==='ArrowDown'?1:-1)+shown.length)%shown.length;highlight();
      }
    };
    q.focus();draw();
    Promise.all([Folio.send('list'),api('trail'),send()]).then(([data,trail,pinned])=>{
      if(!d.open||trail.epoch!==state.epoch)return;
      for(const group of data.groups)add('专题',group.layout.tabs[0].group.name,group.layout.tabs.length+' 个标签 · 独立空间',()=>StudioTabs.switchSpace(group));
      for(const x of trail.items.filter(x=>x.kind==='read'&&record(x.paper)).slice(0,80)){
        const r=record(x.paper);
        add('最近',name(r),code(r.id)+' · '+(x.extra?'附件':'正文')+' p.'+x.page+' · '+x.stamp.slice(0,16),
          ()=>visit({...x,position:x.pos}),r.title);
      }
      for(const x of pinned.items){
        const r=record(x.paper);if(!r)continue;
        add('重要页',x.title||name(r),x.kind+' · '+code(r.id)+' · p.'+x.page+' · '+name(r),()=>visit(x),r.title);
      }
      draw(true);
    }).catch(e=>$('[role=alert]',d).textContent=e.message);
    return true;
  }
  window.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='p'&&!e.isComposing){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat&&!open()&&!$('.pn-switcher[open]'))toast('先完成当前对话框操作，再快速切换');
    }
  },true);
  return {open,pages};
})();
