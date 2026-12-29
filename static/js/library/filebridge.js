'use strict';
const FileBridge=(()=>{
  const post=b=>api('file-bridge',b);
  const absolute=p=>/^(?:[a-z]:[\\/]|\/)/i.test(p);
  const parts=f=>(f.source||'').split(/\r?\n/);
  const leaf=p=>p.split(/[\\/]/).at(-1);
  const fileName=f=>leaf(parts(f)[0])||f.pdf;
  const choices=r=>[r,...r.files].filter(f=>f.digest&&f.pdf);
  const blocked=()=>!!$('dialog[open]:not(#modal)')||
      (modal.open&&(!modal.classList.contains('desk')||StudioTabs.busy()));
  const waiting=[];
  let pending=false,selection='',search='',savedTop=0,lastEpoch='';
  function openAt(r,f,n){
    const pos=n?{digest:f.digest,page:n}:Reading.anchor(f)||{digest:f.digest};
    if(f.id!==r.id&&r.pdf)openSupplement(r.id,f.digest,null,pos);
    else openDesk(r.id,pos);
  }
  async function resolve(result){
    if(result.epoch!==state.epoch)throw Error('文献库已变更，请刷新后重新打开。');
    let r=record(result.id),f=r&&choices(r).find(o=>o.digest===result.digest);
    if(!f){
      r=result.record;
      if(!r){
        const updated=await api('state');
        if(updated.epoch!==state.epoch)throw Error('文献库已变更，请刷新后重新打开。');
        r=updated.records.find(o=>o.id===result.id);
      }
      f=r&&choices(r).find(o=>o.digest===result.digest);
      if(!f)throw Error('未找到目标 PDF，请刷新文献库。');
      replaceRecord(r);
      void Inbox.refresh();
      if(['library','search','originals','inbox'].includes(view))window.render();
    }
    return {r,f};
  }
  async function handoff(result,file,picked,n){
    if(result.epoch!==state.epoch)throw Error('文献库已变更，请刷新后重新打开。');
    if(!result.id||picked){
      const items=picked||[{file,info:result}];
      const importOne=async(item,later)=>{
        let data=item.info;
        if(data.epoch!==state.epoch)throw Error('文献库已变更，请刷新。');
        if(!data.ticket&&!data.digest)data=await dropped(item.file);
        if(!data.id)data=data.ticket?await post({op:'add',epoch:state.epoch,ticket:data.ticket}):
          await dropped(item.file,'add',data.digest);
        item.info={...data,name:item.info.name};
        const {r}=await resolve(data);
        if(item.marks.length||item.key)
          await LinkDesk.send({op:'transfer',digest:data.digest,marks:item.marks,key:item.key,stamp:item.stamp});
        if(later&&!Reading.progress(r).queued)await Reading.set(r.id,{queued:true});
        return data;
      };
      const kept=await TempStack.run(items,importOne);
      if(!kept)return;
      result=kept.info;n=kept.page;
    }
    const {r,f}=await resolve(result);
    if(blocked()){waiting.unshift({result,n});return;}
    openAt(r,f,n);
    if(result.created)toast(result.warning||'已加入 '+code(r.id)+'，原文件保持不变');
  }
  function preview(files,session={}){
    const picked=Array.from(files,file=>({file,info:{epoch:state.epoch,name:file.name},...session}));
    if(!picked.length)return;
    waiting.push({picked,result:picked[0].info});check();
  }
  async function dropped(file,op='check',digest=''){
    // For most drops the browser checks a fingerprint first. Known files never need copying.
    if(op==='check'&&file.size<=48*1024*1024&&window.crypto?.subtle){
      if(!(await file.slice(0,1024).text()).includes('%PDF-'))throw Error('无法识别该 PDF。');
      const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
      const digest=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
      const match=await post({op:'match',epoch:state.epoch,digest});
      if(!match.id)match.name=file.name;
      return match;
    }
    const form=new FormData();
    form.append('op',op);form.append('epoch',state.epoch);
    form.append('digest',digest);form.append('file',file);
    return post(form);
  }
  async function check(){
    if(pending||!state||document.hidden||(waiting.length&&blocked()))return;
    const item=waiting.shift();
    pending=true;
    try{
      const info=item?.result||(item?await dropped(item.file):await post({op:'next'}));
      if(info.id||info.name){
        if(blocked()){
          waiting.unshift({...item,result:info});
          toast('已收到 PDF，完成当前操作后将自动打开。');
          return;
        }
        await handoff(info,item?.file,item?.picked,item?.n);
      }
    }catch(e){
      if(item||e.message&&!/Failed to fetch|NetworkError/i.test(e.message))toast(e.message||'无法打开 PDF。');
    }finally{
      pending=false;
      if(waiting.length)setTimeout(check,240);
    }
  }
  async function reveal(f,i,managed=false){
    await post({op:'locate',file:f.id,index:i,managed,digest:f.digest,epoch:state.epoch});
  }
  async function locate(id){
    const r=record(id);
    if(!r)return;
    const options=[];
    for(const f of choices(r)){
      parts(f).forEach((p,i)=>{if(absolute(p))options.push({f,p,i});});
    }
    if(!choices(r).length){toast('未关联 PDF');return;}
    let message='';
    if(options.length===1&&choices(r).length===1){
      try{await reveal(options[0].f,options[0].i);return;}catch(e){message=e.message;}
    }
    const d=document.createElement('dialog');
    d.className='fb-locations';d.setAttribute('aria-label','定位文件');
    const list=[...options,...choices(r).map(f=>({f,p:f.pdf,i:0,managed:true}))];
    d.innerHTML=`<header><h2>在文件夹中定位</h2><button class="plain" aria-label="关闭">${icon('close')}</button></header>
      <p role="status" class="muted">${esc(message||(!options.length?'未记录原路径，可以打开归档副本所在目录。':'选择要在资源管理器中定位的 PDF。'))}</p>
      ${list.map(({f,p,managed},i)=>`<button class="plain fb-where" data-fb-where="${i}">
        ${icon('folder')}<span><b>${managed?'归档副本':'原文件'} · ${esc(f.id===r.id?'正文':f.edition_name||f.kind||'附件')}</b><small>${esc(p)}</small></span></button>`).join('')}`;
    document.body.append(d);$('header button',d).onclick=()=>d.close();
    d.onclose=()=>d.remove();
    for(const b of $$('[data-fb-where]',d))b.onclick=async()=>{
      const x=list[+b.dataset.fbWhere];
      try{await reveal(x.f,x.i,x.managed);d.close();}catch(e){$('p',d).textContent=e.message;}
    };
    d.showModal();
  }
  async function arrange({r,f,index,path}){
    const base={epoch:state.epoch,file:f.id,paper:r.id,source:path,index,digest:f.digest,version:r.version};
    const send=(op,body={})=>api('file-arrange',{op,...base,...body});
    let data;
    try{data=await send('options');}catch(e){toast(e.message);return;}
    const d=TempStack.panel('整理文件',`<section class="fa-fields">
      <label>库内显示名称<input maxlength="65" data-fa-label value="${esc(data.alias)}" placeholder="${esc(data.name)}"></label>
      <label class="fa-choice"><input type="checkbox" data-fa-disk ${data.dirs.length?'':'disabled'}> 同时移动或重命名原 PDF</label>
      <small>${data.dirs.length?'不勾选时只改显示名称，原文件和文件夹保持不变。':'只能调整同步目录中可访问的原件。这里可以修改库内显示名称。'}</small>
      <section data-fa-destination hidden>
        <label>目标文件夹<select data-fa-dir>${data.dirs.map(p=>`<option ${p===data.folder?'selected':''} value="${esc(p)}">${esc(p)}</option>`).join('')}</select></label>
        <label>文件名<input data-fa-name value="${esc(data.name)}"></label>
        <small>只移动这份 PDF。正文与附件的关联、分类和阅读记录不变。</small>
      </section>
      <footer><button data-fa-preview class="primary">预览修改</button></footer>
    </section>`);
    d.classList.add('fa-box');
    const q=sel=>$(sel,d),disk=q('[data-fa-disk]'),save=q('[data-fa-preview]'),err=q('[role=alert]');
    disk.onchange=()=>q('[data-fa-destination]').hidden=!disk.checked;
    save.onclick=async()=>{
      const fields={disk:disk.checked,alias:q('[data-fa-label]').value,folder:q('[data-fa-dir]').value,name:q('[data-fa-name]').value};
      save.disabled=true;err.textContent='';
      try{
        const {plan}=await send('preview',fields);
        const message=`显示名称　${plan.alias||'沿用文件名'}\n${plan.disk?`\n原位置\n${plan.source}\n\n新位置\n${plan.target}`:'原文件保持不变。'}`;
        if(!await ask(plan.disk?'确认调整磁盘上的原文件？':'修改库内显示名称？',message,plan.disk?'确认调整':'保存'))return;
        const result=await send('apply',{...fields,plan,confirm:true});
        state.records=state.records.map(x=>x.id===result.record.id?result.record:x);
        d.close();
        if(plan.disk){
          const parts=plan.target.split(/[\\/]/).filter(Boolean).slice(0,-1);
          selection='\\'+parts.join('\\').toLowerCase();search='';savedTop=0;
        }
        folders();render();
        toast(result.disk?'原文件位置已更新':'显示名称已更新');
      }catch(e){err.textContent=e.message;}
      finally{save.disabled=false;}
    };
  }
  function render(){
    if(lastEpoch!==state.epoch){selection=search='';savedTop=0;lastEpoch=state.epoch;}
    heading('原始文件夹','按原始存放位置浏览，打开本机归档副本。');
    const all={name:'全部位置',key:'',children:new Map(),entries:[]};
    const tree=new Map([['',all]]);
    for(const r of state.records)for(const f of choices(r)){
      const sources=parts(f),paths=sources.filter(absolute);
      if(!paths.length)paths.push(fileName(f));
      for(const path of new Set(paths)){
        const route=absolute(path)?path.split(/[\\/]/).filter(Boolean).slice(0,-1):['未记录原路径'];
        const entry={r,f,path,index:sources.indexOf(path)};
        let node=all;
        node.entries.push(entry);
        for(const name of route){
          const key=node.key+'\\'+name.toLowerCase();
          if(!tree.has(key)){
            const branch={name,key,children:new Map(),entries:[]};
            node.children.set(key,branch);tree.set(key,branch);
          }
          node=tree.get(key);node.entries.push(entry);
        }
      }
    }
    if(!tree.has(selection)){selection='';savedTop=0;}
    page.innerHTML=`<div class="fb-layout panel">
      <nav class="fb-tree fb-dirs" aria-label="原始文件夹目录"></nav>
      <section class="fb-content">
        <div class="fb-filter"><span></span><input id="fb-search" type="search" placeholder="查找文件、别名或标题" aria-label="检索当前目录" value="${esc(search)}"></div>
        <div class="fb-list fb-files"></div>
      </section></div>`;
    const rail=$('.fb-tree',page),list=$('.fb-list',page),query=$('.fb-filter input',page);
    const primary=Array.from(tree.values()).filter(node=>state.folders.roots.some(x=>leaf(x.path)===node.name));
    function folder(node){
      const children=Array.from(node.children.values()).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
      const parent=document.createElement(children.length?'details':'div');
      const row=document.createElement(children.length?'summary':'div');
      if(children.length)parent.open=node===all||selection.startsWith(node.key+'\\')||node.key===selection||node.children.size<2||
        primary.some(p=>p.key===node.key||p.key.startsWith(node.key+'\\'));
      row.innerHTML=`<button class="plain" title="${esc(node.key.slice(1)||node.name)}" data-fb-dir="${esc(node.key)}">${icon('folder')}<span>${esc(node.name)}</span><small>${node.entries.length}</small></button>`;
      $('button',row).onclick=e=>{
        e.preventDefault();selection=node.key;query.value=search='';savedTop=0;
        if(children.length)parent.open=true;
        draw();
      };
      parent.append(row);
      for(const child of children)parent.append(folder(child));
      return parent;
    }
    rail.append(folder(all));
    function draw(){
      for(const b of $$('[data-fb-dir]',rail))b.setAttribute('aria-pressed',String(b.dataset.fbDir===selection));
      const current=tree.get(selection),q=search.trim().toLowerCase();
      const rows=current.entries.filter(({r,f,path})=>[r.alias,r.title,code(r.id),code(f.id),path].join(' ').toLowerCase().includes(q));
      $('.fb-filter span',page).textContent=current.name+' · '+rows.length+' 份';
      const out=document.createElement('div');
      out.innerHTML=rows.map(({r,f,path},i)=>`<article>
        <button class="plain fb-open" data-fb-open="${i}" title="${esc(path)}">
          <small>${code(r.id)}　${esc(f===r?'正文':f.edition_name||f.kind||'附件')}</small>
          <b>${esc(f===r?r.nickname||leaf(path).replace(/\.pdf$/i,''):f.edition_name||leaf(path))}</b>
          <span>${esc(r.title)}</span><small>${esc(path)}</small>
        </button>
        ${absolute(path)?`<button class="plain fb-arrange" data-fb-arrange="${i}" title="调整库内名称或原文件位置">整理</button>`:''}
        <button class="plain" data-fb-show="${i}" title="定位所在文件夹" aria-label="定位所在文件夹">${icon('folder')}</button>
      </article>`).join('')||'<p class="empty">此处没有匹配的 PDF</p>';
      list.replaceChildren(out);
      list.scrollTop=savedTop;
      list.onclick=async e=>{
        const b=e.target.closest('button');if(!b)return;
        if(b.hasAttribute('data-fb-arrange')){await arrange(rows[+b.dataset.fbArrange]);return;}
        const {r,f,index,path}=rows[+(b.dataset.fbOpen??b.dataset.fbShow)];
        if(b.hasAttribute('data-fb-open')){openAt(r,f);return;}
        if(absolute(path)){
          try{await reveal(f,index);return;}catch{}
        }
        await locate(r.id);
      };
    }
    list.onscroll=()=>{savedTop=list.scrollTop;};
    query.oninput=()=>{search=query.value;savedTop=0;draw();};
    draw();
  }
  function mount(){
    const b=document.createElement('button');b.id='fb-originals';b.dataset.view='originals';
    b.innerHTML=icon('folder')+'原始文件夹';b.onclick=()=>go('originals');
    $('#class-tools').append(b);
    document.addEventListener('click',e=>{
      const button=e.target.closest('[data-fb-locate]');
      if(button)locate(+button.dataset.fbLocate);
    });
    function files(e){return e.dataTransfer?.types.includes('Files')&&!e.target.closest?.('input[type=file]');}
    window.addEventListener('dragover',e=>{
      if(!files(e))return;
      e.preventDefault();e.dataTransfer.dropEffect='copy';
      if([...e.dataTransfer.items].some(x=>x.kind==='file'&&(!x.type||x.type==='application/pdf')))
        document.body.classList.add('fb-dropping');
    },true);
    window.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('fb-dropping');},true);
    window.addEventListener('drop',e=>{
      document.body.classList.remove('fb-dropping');
      if(!files(e))return;
      const docs=[...e.dataTransfer.files].filter(f=>/\.pdf$/i.test(f.name));
      if(!docs.length){if(!e.target.closest?.('[contenteditable],textarea'))e.preventDefault();return;}
      e.preventDefault();e.stopPropagation();
      if(docs.length>1)preview(docs);else waiting.push({file:docs[0]});
      if(blocked())toast('请先完成当前操作，随后将打开拖入的 PDF。');
      check();
    },true);
    window.addEventListener('focus',check);
    document.addEventListener('visibilitychange',check);
    document.addEventListener('close',()=>{if(waiting.length)setTimeout(check,100);},true);
    setInterval(check,2000);
  }
  return {mount,locate,render,preview};
})();
