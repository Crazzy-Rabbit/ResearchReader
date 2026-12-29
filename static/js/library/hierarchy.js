'use strict';
const Hierarchy=(()=>{
  const key=id=>'tree:'+id;
  const idOf=k=>Number(k.slice(5));
  const custom=k=>/^tree:\d+$/.test(k);
  let rev=0,rows=[],entries=new Map(),children=new Map(),folded=new Set(),storage='';
  const get=k=>entries.get(idOf(k));
  const name=k=>get(k)?.path;
  const pathList=()=>rows.map(x=>[key(x.id),x.path]);
  const match=(paper,k)=>get(k)?.all.has(paper.id)||false;
  const names=id=>rows.filter(x=>x.direct.has(id)).map(x=>x.path);
  function update(data){
    if(data.epoch!==state.epoch)throw new Error('文献库已更新，请刷新。');
    rev=data.rev;entries=new Map();children=new Map();rows=[];
    for(const n of data.nodes){
      n.all=new Set();n.direct=new Set();
      entries.set(n.id,n);
      if(!children.has(n.parent))children.set(n.parent,[]);
      children.get(n.parent).push(n.id);
    }
    const stack=[...(children.get(0)||[])].reverse();
    while(stack.length){
      const id=stack.pop(),n=entries.get(id),parent=entries.get(n.parent);
      n.level=parent?parent.level+1:0;
      n.path=parent?parent.path+' / '+n.name:n.name;
      rows.push(n);
      for(const sub of [...(children.get(id)||[])].reverse())stack.push(sub);
    }
    for(const [id,p] of data.links)entries.get(id)?.direct.add(p);
    for(let i=rows.length-1;i>=0;--i){
      const n=rows[i],parent=entries.get(n.parent);
      for(const p of n.direct)n.all.add(p);
      if(parent)for(const p of n.all)parent.all.add(p);
    }
  }
  async function send(op,body={}){
    const data=await api('hierarchy',{epoch:state.epoch,rev,op,...body});
    update(data);
    return data;
  }
  async function hydrate(){
    storage='catalog.fold.'+state.epoch;
    try{folded=new Set(JSON.parse(localStorage.getItem(storage)||'[]'));}catch{folded=new Set();}
    await send('list');
  }
  function reveal(id){
    let n=entries.get(id);
    while(n){folded.delete(n.id);n=entries.get(n.parent);}
    localStorage.setItem(storage,JSON.stringify([...folded]));
  }
  function mount(){
    $('.catalog-tabs').insertAdjacentHTML('afterbegin','<button data-mode-catalog="tree">我的分类</button>');
  }
  function draw(host){
    const live=new Set(state.records.map(r=>r.id));
    const hidden=new Set(),html=[];
    for(const n of rows){
      if(hidden.has(n.parent)){hidden.add(n.id);continue;}
      const count=[...n.all].filter(i=>live.has(i)).length;
      const branch=children.has(n.id),open=!folded.has(n.id);
      if(!open)hidden.add(n.id);
      html.push(`<div class="hc-node" style="--hc-level:${Math.min(n.level,6)}">
        ${branch?`<button class="plain" data-hc-fold="${n.id}" aria-label="${open?'收起':'展开'}${esc(n.name)}" aria-expanded="${open}">${icon('down')}</button>`:'<i></i>'}
        <button data-folder-key="${key(n.id)}" class="${folder===key(n.id)?'active':''}" title="${esc(n.path)}"><span>${esc(n.name)}</span><small>${count}</small></button>
      </div>`);
    }
    host.innerHTML=`<div class="hc-tree">${html.join('')}<button class="plain" id="hc-manage">${rows.length?'管理分类':'＋ 创建分类'}</button></div>`;
    $('#hc-manage',host).onclick=()=>manage();
    for(const b of $$('[data-hc-fold]',host))b.onclick=()=>{
      const id=+b.dataset.hcFold;
      if(folded.has(id))folded.delete(id);else folded.add(id);
      localStorage.setItem(storage,JSON.stringify([...folded]));draw(host);
    };
    $('.hc-tree',host).oncontextmenu=e=>{
      const row=e.target.closest('[data-folder-key]');
      if(row){e.preventDefault();manage(idOf(row.dataset.folderKey));}
    };
  }
  function refresh(){
    if(custom(folder)&&!get(folder)){folder='';listPage=0;filters={};}
    folders();
    if(['library','search'].includes(view)&&$('#rows'))library();
    if(modal.open&&$('#hc-file',modal)){
      const id=+$('#hc-file',modal).dataset.paper;
      $('#hc-file',modal).textContent=badge(id);
      $('#hc-memberships',modal).textContent=names(id).join('　·　');
    }
  }
  function panel(label,html){
    const d=TempStack.panel(label,html);
    d.classList.add('hc-modal');
    let pending=false;
    d.oncancel=e=>{if(pending)e.preventDefault();};
    d.submitChange=async(op,b,done)=>{
      if(pending)return;
      pending=true;d.inert=true;
      try{
        const data=await send(op,b);
        if(d.open)done(data);
        refresh();
      }catch(e){$('[role=alert]',d).textContent=e.message;}
      finally{d.inert=false;pending=false;}
    };
    return d;
  }
  function manage(edit=0,after){
    const d=panel('管理我的分类',`<small>文献可放入多个分类。上级汇总下级文献，原有分类和 PDF 保持不变。</small>
      <div class="hc-list"></div>
      <form>
        <label>分类名<input required maxlength="80" aria-label="分类名" placeholder="例如 群体遗传学"></label>
        <label>上级分类<select aria-label="上级分类"></select></label>
        <footer><button type="button" class="plain" data-hc-dismiss>完成</button><button type="button" class="plain" data-hc-clear>取消编辑</button><button class="primary" data-hc-save>新建</button></footer>
      </form>`);
    const list=$('.hc-list',d),name=$('form input',d),parent=$('select',d);
    if(after)d.addEventListener('close',after);
    let editing=0;
    function form(id=0,under=0){
      editing=id;const n=entries.get(id);
      $('[role=alert]',d).textContent='';
      name.value=n?.name||'';
      const skip=new Set([id]);
      parent.replaceChildren(new Option('顶层分类','0'));
      for(const x of rows){
        if(id&&skip.has(x.parent))skip.add(x.id);
        if(!skip.has(x.id))parent.add(new Option(x.path,String(x.id)));
      }
      parent.value=String(n?n.parent:under);
      $('[data-hc-clear]',d).hidden=!n;
      $('[data-hc-save]',d).textContent=n?'保存修改':'新建分类';
      name.focus();name.select();
    }
    function paint(){
      const scroll=list.scrollTop;
      list.innerHTML=rows.map(x=>{
        const sib=children.get(x.parent);
        return `<div data-hc-row="${x.id}" style="--hc-level:${Math.min(8,x.level)}">
          <button class="plain hc-name" data-do="edit" title="重命名或移动分类">${esc(x.name)}</button>
          <button class="plain" data-do="up" aria-label="上移" ${x.id===sib[0]?'disabled':''}>↑</button>
          <button class="plain" data-do="down" aria-label="下移" ${x.id===sib.at(-1)?'disabled':''}>↓</button>
          <button class="plain" data-do="child">加下级</button>
          <button class="plain" data-do="edit">编辑</button>
          <button class="plain" data-do="delete">删除</button>
        </div>`;
      }).join('');
      list.hidden=!rows.length;list.scrollTop=scroll;
    }
    list.onclick=async e=>{
      const b=e.target.closest('[data-do]');if(!b)return;
      const id=+b.closest('[data-hc-row]').dataset.hcRow,n=entries.get(id),op=b.dataset.do;
      if(op==='child')return form(0,id);
      if(op==='edit')return form(id);
      if(op==='delete'){
        const msg=n.parent?'下级分类和直接归属的文献将移到上一级。':'下级分类将移到顶层，仅解除本分类中的直接归属。';
        if(!await ask('删除「'+n.name+'」？',msg+'保留文献、PDF 和阅读记录。','删除分类',true))return;
        d.submitChange('delete',{id,confirm:true},()=>{paint();form();});
      }else d.submitChange('move',{id,step:op==='up'?-1:1},paint);
    };
    $('[data-hc-dismiss]',d).onclick=()=>d.close();
    $('[data-hc-clear]',d).onclick=()=>form();
    $('form',d).onsubmit=e=>{
      e.preventDefault();
      d.submitChange('save',{id:editing,name:name.value,parent:+parent.value},x=>{
        reveal(x.saved);paint();form();
        $('[data-hc-row="'+x.saved+'"]',d)?.scrollIntoView({block:'nearest'});
      });
    };
    paint();form(edit);
  }
  function assign(ids){
    if(!rows.length)return manage(0,()=>{if(rows.length)assign(ids);});
    const d=panel('我的分类',`<small>已选 ${ids.length} 篇。仅调整勾选过的分类，部分勾选表示其中一些文献已经加入。</small>
      <div class="hc-list">${rows.map(n=>`<label><input type="checkbox" data-hc-pick="${n.id}"><span>${esc(n.path)}</span></label>`).join('')}</div>
      <footer><button class="plain" data-hc-more>管理分类</button><button class="primary" data-hc-apply disabled>保存</button></footer>`);
    const apply=$('[data-hc-apply]',d);
    const all=$$('[data-hc-pick]',d);
    for(const b of all){
      const n=entries.get(+b.dataset.hcPick),count=ids.filter(id=>n.direct.has(id)).length;
      b.checked=count===ids.length;b.indeterminate=count>0&&count<ids.length;
      b.onchange=()=>{apply.disabled=false;b.dataset.touched='1';};
    }
    $('[data-hc-more]',d).onclick=async()=>{
      if(!apply.disabled&&!await ask('丢弃未保存的勾选？','管理分类会重置当前选择。','继续'))return;
      d.close();manage(0,()=>{if(rows.length)assign(ids);});
    };
    apply.onclick=()=>{
      const changes=all.filter(b=>b.dataset.touched).map(b=>({node:+b.dataset.hcPick,[b.checked?'add':'remove']:ids}));
      d.submitChange('assign',{changes},()=>{d.close();toast('已更新我的分类');});
    };
  }
  function select(id){
    const n=entries.get(id),chosen=new Set(n.direct);
    const d=panel('选择文献',`<small>${esc(n.path)}　仅调整直接归属。下级分类的文献仍会计入本类。</small>
      <input type="search" placeholder="搜索别名、题名、期刊或编号">
      <div class="hc-list"></div>
      <footer><small></small><button class="primary" data-hc-update disabled>保存</button></footer>`);
    const search=$('input',d),list=$('.hc-list',d),save=$('[data-hc-update]',d);
    function label(){$('footer small',d).textContent='已选 '+chosen.size+' 篇';}
    function draw(){
      const q=search.value.toLowerCase().trim();
      const items=state.records.filter(r=>!q||nameMatches(r,q)||(r.journal+' '+code(r.id)).toLowerCase().includes(q));
      list.innerHTML=items.map(r=>`<label><input type="checkbox" data-hc-item="${r.id}" ${chosen.has(r.id)?'checked':''}>
       <span>${code(r.id)}　${esc(r.alias||r.title)}${r.alias?`<small>${esc(r.title)}</small>`:''}</span></label>`).join('')||'<small>没有匹配的文献</small>';
    }
    search.oninput=draw;draw();label();
    list.onchange=e=>{
      const b=e.target;
      if(b.checked)chosen.add(+b.dataset.hcItem);else chosen.delete(+b.dataset.hcItem);
      label();save.disabled=false;
    };
    save.onclick=()=>{
      const item={node:id,add:[...chosen].filter(x=>!n.direct.has(x)),remove:[...n.direct].filter(x=>!chosen.has(x))};
      d.submitChange('assign',{changes:[item]},()=>{d.close();toast('已更新分类文献');});
    };
    search.focus();
  }
  function toolbar(k){
    const n=get(k);if(!n)return;
    const btn=$('#sync');
    btn.textContent='选择文献';btn.title='加入或移除本分类的文献';btn.onclick=()=>select(n.id);
    $('#heading h1').insertAdjacentHTML('beforeend',`<button class="plain" id="hc-edit" aria-label="编辑分类">${icon('edit')}</button>`);
    $('#hc-edit').onclick=()=>manage(n.id);
  }
  const badge=id=>'我的分类'+(names(id).length?' · '+names(id).length:'');
  async function drop(k,ids){
    try{
      await send('assign',{changes:[{node:idOf(k),add:ids}]});
      refresh();toast('已加入「'+name(k)+'」');
    }catch(e){toast(e.message);}
  }
  return {custom,name,pathList,match,names,hydrate,mount,draw,toolbar,manage,assign,badge,drop};
})();
