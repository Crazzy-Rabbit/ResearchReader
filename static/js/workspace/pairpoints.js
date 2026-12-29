'use strict';
// A pairing holds two independent reader snapshots. Neither pane follows normal scrolling.
const PairPoints=(()=>{
  const readers=new WeakMap();
  const linkIcon='<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M10 14l4-4m-2-4 2-2a4.25 4.25 0 1 1 6 6l-4 4a4.2 4.2 0 0 1-6 0M12 18l-2 2a4.25 4.25 0 1 1-6-6l4-4a4.2 4.2 0 0 1 6 0"/></svg>';
  function open(space=$('.workspace',modal)){
    const view=readers.get(space);
    if(view)view();
    else toast('请先打开正文与附件对读。');
  }
  function mount(space,r){
    if(!space||readers.has(space))return;
    const panes=$$('.reader',space);
    if(panes.length!==2)return;
    const path='pair-points/'+r.id,epoch=state.epoch;
    const file=d=>r.files.find(f=>f.digest===d);
    const available=x=>x.left.digest===r.digest&&!!file(x.right.digest);
    const match=(pos,here)=>pos&&here&&pos.digest===here.digest&&pos.page===here.page;
    const places=()=>panes.map(p=>p.snapshot?.());
    const ready=curr=>curr.every((p,i)=>p&&panes[i].canReturnTo?.(p)&&p.dy!=null);
    function caption(left,right){
      const f=file(right.digest);
      const label=f?(f.edition_name||(f.source||f.pdf).split('\n')[0].split(/[\\/]/).pop()||f.kind):'附件已移除';
      return `正文第 ${left.page} 页　↔　${label} 第 ${right.page} 页`;
    }
    let items=[],box,queued=0,sequence=0,closed=false;
    const manage=document.createElement('button');
    manage.type='button';manage.className='plain pp-manage';manage.dataset.ppManage='';
    manage.innerHTML=linkIcon+'位置配对';
    manage.onclick=()=>editor();
    $('.pair-title',panes[0]).append(manage);
    const markers=panes.map((p,i)=>{
      const b=document.createElement('button');
      b.className='plain pp-mark';b.type='button';b.dataset.ppMark=i;b.hidden=true;
      $('.pair-title',p).append(b);
      b.onclick=()=>{
        const hits=local(i,places());
        if(hits.length===1)visit(hits[0],i);
        else editor(hits.length?i:null);
      };
      return b;
    });
    function local(i,current){
      return items.filter(x=>available(x)&&match(i?x.right:x.left,current[i]));
    }
    let last='';
    function markersNow(){
      queued=0;
      if(closed)return;
      const here=places(),loaded=ready(here),key=here.map(p=>p?.digest+'@'+p?.page).join('/')+loaded;
      if(last===key)return;
      last=key;
      manage.title='配对两侧当前位置，管理已有配对（'+items.length+'）';
      for(const [i,b] of markers.entries()){
        const matches=local(i,here);
        b.hidden=!matches.length;b.disabled=!loaded;
        if(!matches.length)continue;
        const first=matches[0],target=i?first.left:first.right;
        b.textContent=(i?'← 正文':'附件 →')+' '+(matches.length===1?target.page+' 页':matches.length+' 处');
        b.title=matches.length===1?first.title+'\n'+caption(first.left,first.right):'本页有多处配对，选择跳转位置';
        b.setAttribute('aria-label',b.textContent+'，'+b.title);
      }
    }
    function schedule(){if(!queued)queued=requestAnimationFrame(markersNow);}
    function visit(x,from=null){
      if(closed||state.epoch!==epoch||!available(x))return toast('配对的 PDF 已变化，请重新打开文献。');
      if(StudioTabs.busy()||!ready(places()))return toast('请等待两侧 PDF 加载完成。');
      // Record one history step for a coordinated jump. jumpSource already records
      // the starting layout when switching to a different attachment.
      const [a,b]=panes;
      box?.close();
      if(from!==1&&!b.canReturnTo(x.right)){
        $('[data-part=paper-view]',b).jumpSource(x.right);
        b.indicateEdition?.();
      }else{
        StudioTabs.beforeJump(from===1?b:a);
        if(from!==1)b.returnTo(x.right);
      }
      if(from!==0)a.returnTo(x.left);
      space.activatePane?.(from===0?b:a);
      StudioTabs.persist();schedule();
    }
    async function refresh(){
      const seq=++sequence;
      const response=await api(path);
      if(closed||seq!==sequence)return;
      if(response.epoch!==epoch)throw Error('文献库已恢复，请刷新页面。');
      items=response.items;last='';schedule();
    }
    function editor(from=null){
      if(box?.open||closed)return;
      const d=box=document.createElement('dialog');
      d.className='pp-window';d.setAttribute('aria-label','正文与附件位置配对');
      d.innerHTML=`<header><h2>位置配对</h2><button type="button" class="plain" data-pp-close aria-label="关闭">${icon('close')}</button></header>
        <form><p class="pp-location"></p>
          <div class="pp-input"><input maxlength="100" aria-label="配对名称" placeholder="名称（可选），如图 2 与补充实验"><button type="submit" class="primary" data-pp-save>配对当前位置</button></div>
          <div class="pp-change" hidden><label><input type="checkbox"> 同时更新为当前两侧位置</label><button type="button" class="plain" data-pp-cancel>取消编辑</button></div>
        </form>
        <div class="pp-status" role="status"></div>
        <div class="pp-scope"><b></b><button type="button" class="plain" data-pp-all>查看全部</button></div>
        <div class="pp-list"></div>`;
      document.body.append(d);
      const q=s=>$(s,d),list=q('.pp-list'),status=q('.pp-status'),form=q('form'),input=q('.pp-input input');
      const update=q('[type=checkbox]'),submit=q('[data-pp-save]');
      let editing=null,busy=false;
      function updateHere(){
        const here=places(),ok=ready(here);
        q('.pp-location').textContent=ok?caption(...here):'正在读取两侧位置…';
        submit.disabled=!ok&&!editing;
        update.disabled=!ok;
      }
      function draw(){
        const rows=from==null?items:local(from,places());
        q('.pp-scope b').textContent=(from==null?'全部配对':from?'本页对应的正文':'本页对应的附件')+' · '+rows.length;
        q('[data-pp-all]').hidden=from==null;
        list.innerHTML=rows.map(x=>`<article data-pp-id="${x.id}">
          <button class="plain pp-go" title="${from==null?'定位两侧':from?'定位正文':'定位附件'}" ${available(x)?'':'disabled'}>
            <strong>${esc(x.title)}</strong><small>${esc(caption(x.left,x.right))}</small></button>
          <button class="plain" data-pp-edit title="编辑配对" aria-label="编辑配对">${icon('edit')}</button>
          <button class="plain" data-pp-remove title="删除配对" aria-label="删除配对">${icon('trash')}</button>
        </article>`).join('')||'<p class="pp-empty">将两侧滚动到对应段落后，点击「配对当前位置」。同一页可以关联多份附件。</p>';
      }
      function edit(row){
        editing=row;
        input.value=row?.title||'';
        input.required=!!row;update.checked=false;
        q('.pp-change').hidden=!row;
        submit.textContent=row?'保存修改':'配对当前位置';
        updateHere();
        if(row){input.focus();input.select();}
      }
      async function write(body){
        if(busy)return;
        busy=true;d.inert=true;status.textContent='';
        try{
          await api(path,{epoch,...body});
          if(!d.open)return;
          edit(null);from=null;
          await refresh();draw();
          status.textContent=body.op==='delete'?'已删除配对':body.op==='edit'?'已保存修改':'已保存。点击标题栏上的页码即可跳到另一侧。';
        }catch(e){status.textContent=e.message;}
        finally{d.inert=false;busy=false;}
      }
      form.onsubmit=e=>{
        e.preventDefault();
        const here=places(),replace=!editing||update.checked;
        if(replace&&!ready(here)){status.textContent='请等待两侧 PDF 加载完成。';return;}
        if(editing&&!input.value.trim()){status.textContent='请输入配对名称。';input.focus();return;}
        const title=input.value.trim()||('正文第 '+here[0].page+' 页 ↔ 附件第 '+here[1].page+' 页');
        write({op:editing?'edit':'add',title,id:editing?.id,rev:editing?.rev,
          ...(replace?{left:here[0],right:here[1]}:{})});
      };
      list.onclick=async e=>{
        const row=e.target.closest('[data-pp-id]');if(!row||busy)return;
        const x=items.find(item=>item.id===+row.dataset.ppId);if(!x)return;
        if(e.target.closest('[data-pp-edit]'))edit(x);
        else if(e.target.closest('[data-pp-remove]')){
          if(await ask('删除「'+x.title+'」？','仅删除这一条位置配对。两侧 PDF 及笔记都会保留。','删除配对',true))
            write({op:'delete',id:x.id,rev:x.rev,confirm:x.id});
        }else if(e.target.closest('.pp-go')){
          if(!ready(places())){status.textContent='请等待两侧 PDF 加载完成。';return;}
          visit(x,from);
        }
      };
      q('[data-pp-all]').onclick=()=>{from=null;draw();};
      q('[data-pp-close]').onclick=()=>d.close();
      q('[data-pp-cancel]').onclick=()=>edit(null);
      d.oncancel=e=>{if(busy)e.preventDefault();};
      d.onclose=()=>{space.removeEventListener('locationchange',updateHere);d.remove();};
      space.addEventListener('locationchange',updateHere);
      updateHere();d.showModal();
      if(from==null)input.focus();
      refresh().then(()=>{
        draw();
        if(from!=null&&d.open)$('.pp-go',list)?.focus();
      }).catch(e=>{status.textContent=e.message;});
    }
    readers.set(space,editor);
    space.addEventListener('locationchange',schedule);
    for(const p of panes)$('[data-part=paper-view]',p).addEventListener('scroll',schedule,{passive:true});
    const sync=()=>{if(!box?.open)refresh().catch(()=>{manage.title='读取配对失败，点击重试';});};
    window.addEventListener('focus',sync);
    space.addEventListener('readerclose',()=>{
      window.removeEventListener('focus',sync);
      closed=true;readers.delete(space);cancelAnimationFrame(queued);box?.close();
    },{once:true});
    sync();
  }
  return {mount,open};
})();
