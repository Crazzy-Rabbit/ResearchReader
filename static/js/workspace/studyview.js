'use strict';
// A position for the whole file and a position for each section are independent.
const ReadingStop=(()=>{
  let notes=[],scope='',serial=0;
  const items=id=>notes.filter(x=>x.paper===id);
  const active=()=>$('.workspace .selected-pane.reader',modal)||$('.workspace .reader',modal);
  const key=(digest,section='')=>'reader.stop.'+state.epoch+'.'+digest+(section?'.'+section:'');
  const filename=x=>{
    const r=record(x.paper);
    if(r?.digest===x.digest)return '正文';
    const f=r?.files?.find(f=>f.digest===x.digest);
    return f?.edition_name||f?.alias||f?.title||'附件';
  };
  async function refresh(op='list',fields={}){
    const epoch=state.epoch;
    if(scope!==epoch){scope=epoch;notes=[];}
    const n=++serial,res=await api('reading-stops',{epoch,op,...fields});
    if(epoch!==state.epoch||n!==serial)return;
    notes=res.items;
  }
  function resume(id,digest,section='',pane){
    const x=items(id).find(o=>o.digest===digest&&o.section===section);
    if(!x)return toast('断点已更新，请重新打开');
    const body=$$('.workspace .reader',modal).find(o=>o.snapshot?.()?.digest===record(id)?.digest);
    if(body&&digest!==record(id)?.digest&&!$$('.workspace .reader',modal).some(o=>o.snapshot?.()?.digest===digest)){
      if(!StudioTabs.busy())openSupplement(id,digest,body.snapshot(),x.position);
    }else Lens.jump(digest,x.position.page,[],x.position,pane);
  }
  function links(id){
    return items(id).map(x=>`<button type="button" class="plain bp-link" data-stop-paper="${id}" data-digest="${x.digest}" data-stop-section="${esc(x.section)}" title="${esc(x.note)}">
      <b>${esc(filename(x))}${x.section?' · '+esc(x.section):''} p.${x.position.page}</b><span>${esc(x.note)}</span></button>`).join('');
  }
  function show(pane){
    $('.bp-note',pane)?.remove();
    const p=pane.snapshot?.(),x=notes.find(x=>x.digest===p?.digest);
    if(!x||!pane.isConnected)return;
    if(pane.classList.contains('split-copy')&&$$('.reader',pane.closest('.workspace')).some(
      other=>other!==pane&&other.snapshot?.()?.digest===x.digest&&$('.bp-note',other)))return;
    const bar=document.createElement('div');bar.className='bp-note';
    bar.innerHTML=`<button class="plain" data-stop-jump title="返回断点 · ${esc(x.note)}"><b>${esc(x.section||'断点')} · p.${x.position.page}</b>
      <span>${esc(x.note)}</span></button><button class="plain" data-stop-edit>编辑</button><button class="plain" data-stop-hide title="本次收起">${icon('close')}</button>`;
    $('.pdf-body',pane).append(bar);
    $('[data-stop-jump]',bar).onclick=()=>{resume(x.paper,x.digest,x.section,pane);bar.remove();};
    $('[data-stop-edit]',bar).onclick=()=>edit(pane,false,true,x.section);
    $('[data-stop-hide]',bar).onclick=()=>bar.remove();
  }
  function shortcut(close){
    if($('[data-stop-return]',close.parentNode))return;
    const b=document.createElement('button');
    b.className='plain';b.dataset.stopReturn='';
    b.title=b.ariaLabel='留断点并返回 · Alt+N';b.innerHTML=icon('down');
    b.onclick=()=>edit(active(),true);close.after(b);
  }
  async function edit(pane=active(),exit=false,keep=false,initial=''){
    const pos=pane?.snapshot?.();
    if(!pos||!pane.pageCount?.())return toast('请等待 PDF 打开');
    const r=state.records.find(a=>a.digest===pos.digest||a.files.some(f=>f.digest===pos.digest));
    if(!r)return;
    const digest=pos.digest,body=digest===r.digest,all=items(r.id),here=all.filter(x=>x.digest===digest);
    const d=TempStack.panel('阅读断点',`<form>
      <p>${code(r.id)} · ${esc(r.alias||r.title)}</p>
      <div class="bp-choose">
        <select aria-label="断点章节" data-bp-section><option value="">文件断点</option></select>
        <button type="button" class="plain" data-bp-new>＋ 自定义章节</button>
      </div>
      <textarea aria-label="断点备注" maxlength="500" rows="4" placeholder="下次从哪里继续？例如，接着看附录 S2 中的假设。"></textarea>
      <div class="bp-state"><span>${body?'正文':'附件'} · 第 ${pos.page} 页</span><small></small></div>
      <label hidden><input type="checkbox"> <span></span></label>
      ${all.length?`<details class="bp-history" ${all.some(x=>x.section)?'open':''}><summary>跳到正文或附件断点 · ${all.length}</summary><div>${links(r.id)}</div></details>`:''}
      <footer><button type="button" class="plain" data-stop-end hidden>完成断点</button>
      <button type="submit" data-action="${exit?'stay':'exit'}">${exit?'保存':'保存并返回'}</button>
      <button type="submit" class="primary" data-action="${exit?'exit':'stay'}">${exit?'保存并返回':'保存断点'}</button></footer></form>`);
    d.classList.add('pn-panel','bp-editor');
    const input=$('textarea',d),msg=$('[role=alert]',d),status=$('.bp-state small',d);
    const sel=$('[data-bp-section]',d),anchor=$('input[type=checkbox]',d),end=$('[data-stop-end]',d);
    const options=new Set(['']);
    function option(name){
      if(!name||options.has(name))return;
      options.add(name);
      const x=here.find(o=>o.section===name);
      sel.add(new Option(name+(x?'　· p.'+x.position.page:''),name));
    }
    here.forEach(x=>option(x.section));
    const heading=$('.outline .ol-line.current [data-ol-go]',pane)?.title;
    if(heading)option(heading.replace(/\s+/g,' ').trim().slice(0,120));
    (body?['Introduction','Methods','Results','Discussion','Simulation','Proof','Appendix']:
      ['Supplementary Methods','Simulation','Proof','Supplementary Figures','Supplementary Tables','Appendix']).forEach(option);
    try{
      const prefix=key(digest)+'.';
      for(const k of Object.keys(localStorage))if(k.startsWith(prefix))option(k.slice(prefix.length));
    }catch{}
    let old,draftKey,busy=false;
    function select(section,retain=false){
      old=here.find(x=>x.section===section);draftKey=key(digest,section);
      sel.value=section;end.hidden=anchor.parentNode.hidden=!old;anchor.checked=!!old&&retain;
      if(old)$('label span',d).textContent='保留原位置（第 '+old.position.page+' 页），只改备注';
      input.value=old?.note||'';status.textContent='';msg.textContent='';
      let draft;
      try{draft=JSON.parse(localStorage.getItem(draftKey));}catch{}
      if(draft?.text&&draft.stamp===(old?.stamp||null)){
        input.value=draft.text;status.textContent='已恢复草稿';
      }
    }
    select(initial,keep);
    input.focus();input.setSelectionRange(input.value.length,input.value.length);
    sel.onchange=()=>{select(sel.value);input.focus();};
    $('[data-bp-new]',d).onclick=()=>{
      const box=TempStack.panel('自定义章节',`<form class="fx-save"><input required maxlength="120" aria-label="章节名" placeholder="例如 Appendix S2"><button class="primary">选用</button></form>`);
      const title=$('input',box);title.focus();
      $('form',box).onsubmit=e=>{
        e.preventDefault();
        const name=title.value.trim();
        if(!name)return title.focus();
        option(name);select(name);box.close();input.focus();
      };
    };
    const history=$('.bp-history',d);
    if(history)history.onclick=e=>{
      const b=e.target.closest('[data-stop-paper]');if(!b||busy)return;
      const k=b.dataset;d.close();resume(r.id,k.digest,k.stopSection,pane);
    };
    input.oninput=()=>{
      try{
        if(input.value.trim())localStorage.setItem(draftKey,JSON.stringify({text:input.value,stamp:old?.stamp||null}));
        else localStorage.removeItem(draftKey);
        status.textContent=input.value.trim()?'草稿已保存在本机':'';
      }catch{status.textContent='暂时无法保存草稿';}
    };
    d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    async function submit(action){
      if(busy)return;
      const finish=action==='finish';
      if(!finish&&!input.value.trim()){msg.textContent='请写下断点备注。';return;}
      if(finish&&!await ask('完成这个断点？','移除这条断点备注，保留其他断点、阅读进度与个人笔记。','确认完成'))return;
      busy=true;input.disabled=sel.disabled=true;
      for(const b of $$('button',d))b.disabled=true;
      try{
        const position=old&&anchor.checked?old.position:pos;
        await refresh(finish?'finish':'save',{paper:r.id,position,section:sel.value,previous:old?.stamp||null,note:input.value});
        try{localStorage.removeItem(draftKey);}catch{}
        d.close();
        for(const p of $$('.workspace .reader',modal))if(p.snapshot()?.digest===pos.digest)show(p);
        if(action==='exit'&&pane.isConnected)$('#close',modal)?.click();
        toast(finish?'断点已完成':'断点已保存 · 第 '+position.page+' 页');
      }catch(err){msg.textContent=err.message;}
      finally{busy=false;input.disabled=sel.disabled=false;for(const b of $$('button',d))b.disabled=false;}
    }
    end.onclick=()=>submit('finish');
    $('form',d).onsubmit=e=>{e.preventDefault();submit(e.submitter?.dataset.action||'stay');};
    input.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing){e.preventDefault();submit(exit?'exit':'stay');}};
  }
  document.addEventListener('keydown',e=>{
    if(e.code==='KeyN'&&e.altKey&&!e.ctrlKey&&!e.shiftKey&&!e.metaKey&&!e.isComposing&&modal.open&&modal.classList.contains('desk')&&!$('dialog[open]:not(#modal)')){
      e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)edit();
    }
  },true);
  return {edit,show,shortcut,links,items,resume,refresh};
})();

// Template fields come exclusively from this panel, with no selection or note binding.
const ResearchQuestion=(()=>{
  const templates={
    free:['自由提问','输入一个一般性问题'],
    model:['统计模型','模型或方法名称','说明该模型的研究对象、数学表达式和每个变量的含义，分清固定量、随机量及估计目标。'],
    assumptions:['模型假设','模型或检验名称','逐条说明该方法的统计假设、假设的作用、违反时的影响，以及常用的检查方式。'],
    symbols:['数学符号','符号和一般数学语境','说明这个记号的定义、维度、常见运算及可能的歧义，用一个简短示例说明。'],
    compare:['比较方法','第一种方法','按目标量、输入、模型假设、估计原理、适用范围及局限性对照说明两种方法。'],
    parameter:['参数含义','模型名称和参数','解释该参数的统计含义、尺度、取值范围、估计及不确定性，区分参数和估计量。']
  };
  const values={};
  let kind='free';
  function attach(panel){
    const input=$('textarea',panel);
    input.insertAdjacentHTML('beforebegin',`<select aria-label="科研提问模板" data-ask-type>${Object.entries(templates).map(([k,v])=>`<option value="${k}">${v[0]}</option>`).join('')}</select>
      <input type="text" data-ask-second maxlength="250" autocomplete="off" spellcheck="false" aria-label="第二种方法" placeholder="第二种方法" hidden>`);
    const other=$('[data-ask-second]',panel),menu=$('[data-ask-type]',panel);
    input.after(other);
    menu.value=kind;
    const explain='请用中文回答。仅讨论通用原理，若信息不足或有多种定义，请说明并先澄清。';
    function prompt(){
      const a=input.value.trim(),b=other.value.trim();
      if(!a||kind==='compare'&&!b)return '';
      if(kind==='free')return a;
      return (kind==='compare'?'方法 A：'+a+'\n方法 B：'+b:templates[kind][1]+'：'+a)+'\n'+templates[kind][2]+explain;
    }
    function select(){
      kind=menu.value;
      const [a,b]=values[kind]||['',''];
      input.value=a;other.value=b;other.hidden=kind!=='compare';
      input.placeholder=templates[kind][1];input.maxLength=kind==='free'?800:kind==='compare'?250:600;
      input.rows=kind==='compare'?2:3;
    }
    select();
    return {prompt,menu,other,select,change:()=>{values[kind]=[input.value,other.value];},
      clear:()=>{for(const k of Object.keys(values))delete values[k];select();}};
  }
  return {attach};
})();
