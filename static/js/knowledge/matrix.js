'use strict';

// A matrix owns its editable copies. Selecting a note or card never updates its source.
async function comparisonMatrix(cards,selected,dimensions){
  const epoch=state.epoch,key='matrix.'+epoch+'.',last=key+'last';
  const defaults=['purpose','model','assumptions','ld','heterogeneity','overlap','simulation','limitations'];
  const catalog={...dimensions,ld:'LD 处理方式',heterogeneity:'祖源与效应异质性',findings:'核心发现',inspiration:'研究启发'};
  const ordered=[...new Set([...defaults,'strengths','findings','inspiration',...Object.keys(catalog)])];
  const projectName=id=>state.projects.find(p=>p.id===id)?.name||'不限项目';
  const projectOptions=(id,label)=>`<option value="0">${label}</option>`+state.projects.map(p=>`<option value="${p.id}" ${p.id===id?'selected':''}>${esc(p.name)}</option>`).join('');
  const active=()=>model.rows.filter(row=>!row.hidden);
  const cleanTitle=r=>r.alias||r.title;
  const catalogRows=()=>ordered.map(id=>({id,label:catalog[id],hidden:!defaults.includes(id)}));
  const articles=state.records,session=crypto.randomUUID();
  const byId=new Map(articles.map(r=>[r.id,r]));
  const library=await api('matrices');
  if(view!=='methods'||state.epoch!==epoch)return;
  let id,rev,model,changed=false,busy,timer;
  const remember=(k,obj)=>{
    try{
      if(obj===null)localStorage.removeItem(k);
      else localStorage.setItem(k,JSON.stringify(obj));
      return true;
    }catch{return false;}
  };
  function cached(k){
    try{return JSON.parse(localStorage.getItem(k));}catch{return null;}
  }
  const target=()=>library.find(m=>m.id===id);
  const request=(op,args={},blob=false)=>api('matrices/'+id,{epoch,rev,op,...args},blob);
  heading('方法比较矩阵','按项目比较研究方法，编辑副本不会修改原笔记',
    `<button class="plain" id="mx-back">← 方法库</button>
     <select aria-label="切换矩阵" id="mx-switch"></select>
     <button id="mx-new">${icon('plus')}新建矩阵</button>`);
  page.innerHTML=`<section id="mx" class="panel">
    <div class="mx-head"><input id="mx-name" maxlength="120" aria-label="矩阵名称">
      <small role="status" id="mx-status"></small><button class="plain" id="mx-copy" hidden>另存副本</button>
      <select id="mx-project" aria-label="归属项目"></select></div>
    <div class="mx-tools">
      <button id="mx-add" class="primary">${icon('plus')}添加方法</button>
      <button id="mx-axes">${icon('adjust')}比较维度</button>
      <button id="mx-export">${icon('export')}导出 Excel</button>
      <button id="mx-archive" class="plain" title="移到已归档">归档</button>
    </div>
    <div id="mx-grid"></div><footer id="mx-info"></footer>
  </section>`;
  const area=$('#mx'),name=$('#mx-name'),grid=$('#mx-grid'),project=$('#mx-project');
  const choice=$('#mx-switch'),status=$('#mx-status'),copy=$('#mx-copy');
  const draftKey=()=>key+'draft.'+id;
  function clearMine(){
    if(cached(draftKey())?.session===session)remember(draftKey(),null);
  }
  function updateMenu(){
    const opts=library.filter(item=>!item.archived);
    choice.innerHTML=(!target()?`<option value="${id}">当前矩阵</option>`:'')+
      opts.map(item=>`<option value="${item.id}">${esc(item.name)} · ${esc(projectName(item.project))}</option>`).join('')+
      (library.some(i=>i.archived)?'<option value="archived">已归档…</option>':'');
    choice.value=id;
    choice.hidden=choice.options.length===1;
    $('#mx-archive',area).disabled=!rev;
  }
  function queue(immediate=false){
    changed=true;
    status.textContent=remember(draftKey(),{rev,model,session})?'正在保存…':'临时空间不足，正在保存…';
    status.classList.remove('mx-error');
    clearTimeout(timer);
    timer=setTimeout(flush,immediate?0:460);
  }
  async function flush(){
    if(busy)return busy;
    if(!changed)return true;
    clearTimeout(timer);
    busy=(async()=>{
      try{
        do{
          changed=false;
          const current=structuredClone(model);
          const result=await request('save',{model:current});
          rev=result.rev;
          const summary={id,rev,name:current.name,project:current.project,changed:result.changed};
          if(target())Object.assign(target(),summary);
          else library.unshift(summary);
          if(area.isConnected)updateMenu();
          if(changed)remember(draftKey(),{rev,model,session});
        }while(changed);
        clearMine();
        status.textContent='已保存';status.classList.remove('mx-error');copy.hidden=true;
        return true;
      }catch(e){
        changed=true;status.textContent=e.message;status.classList.add('mx-error');copy.hidden=false;
        return false;
      }finally{busy=null;}
    })();
    return busy;
  }
  function saveCopy(){
    clearMine();id=crypto.randomUUID();rev=0;
    model.name=model.name.slice(0,114)+' · 副本';
    show();queue(true);
  }
  copy.onclick=()=>{if(!busy)saveCopy();};
  async function load(next){
    const draft=next&&cached(key+'draft.'+next);
    const known=library.find(m=>m.id===next&&!m.archived);
    const data=known?await api('matrices/'+next):null;
    if(!area.isConnected)return;
    id=known||draft?next:crypto.randomUUID();
    rev=data?.rev||0;
    model=draft?.model||data?.model||{name:'方法比较 '+(library.length+1),project:0,columns:[],rows:catalogRows()};
    if(draft&&draft.rev!==rev&&(!data||JSON.stringify(data.model)!==JSON.stringify(draft.model))){
      remember(draftKey(),null);
      saveCopy();toast('已保留其他窗口的版本，并将本机草稿另存为副本');return;
    }
    if(data){
      const existing=new Set(model.rows.map(r=>r.id));
      for(const row of catalogRows())if(!existing.has(row.id)&&model.rows.length<160)model.rows.push({...row,hidden:true});
    }
    show();
    if(draft)queue(true);
  }
  function show(){
    name.value=model.name;
    project.innerHTML=projectOptions(model.project,'不限项目');
    project.value=String(model.project);
    status.textContent=rev?'已保存':'编辑后自动保存';
    status.classList.remove('mx-error');copy.hidden=true;
    remember(last,id);updateMenu();paint();
  }
  function append(items){
    model.columns.push(...items);
    for(const row of model.rows)if(!row.manual&&items.some(c=>c.cells[row.id]?.trim()))row.hidden=false;
  }
  async function switchTo(next){
    const host=$('#heading');
    area.inert=host.inert=true;
    try{
      if(!await flush())return;
      if(next==='archived'){
        dialog('已归档的矩阵',library.filter(item=>item.archived).map(item=>`<div class="snap"><span>${esc(item.name)} · ${esc(projectName(item.project))}</span>
          <button data-mx-recover="${item.id}">恢复</button></div>`).join(''));
        for(const b of $$('[data-mx-recover]',modal))b.onclick=async()=>{
          const item=library.find(m=>m.id===b.dataset.mxRecover);
          await api('matrices/'+item.id,{op:'recover',epoch,confirm:item.id,rev:item.rev});
          item.archived=0;modal.close();await switchTo(item.id);
        };
      }else await load(next);
    }finally{area.inert=host.inert=false;}
  }
  choice.onchange=()=>{const next=choice.value;choice.value=id;switchTo(next);};
  $('#mx-new').onclick=()=>switchTo(null);
  $('#mx-back').onclick=async()=>{if(await flush()&&area.isConnected)methodLibrary();};
  name.oninput=()=>{model.name=name.value.trim()||'未命名矩阵';queue();};
  name.onblur=()=>name.value=model.name;
  project.onchange=()=>{model.project=+project.value;queue(true);};
  $('#mx-archive').onclick=async()=>{
    if(!await ask('归档当前矩阵？','可在矩阵切换菜单的「已归档」中找回。','归档'))return;
    const host=$('#heading');
    area.inert=host.inert=true;
    try{
      if(!await flush())return;
      await request('archive',{confirm:id});target().archived=1;target().rev++;
      await load(library.find(i=>!i.archived)?.id);
    }finally{area.inert=host.inert=false;}
  };
  $('#mx-export').onclick=async()=>{
    if(!await flush())return;
    const result=await request('export',{},true);
    const a=document.createElement('a');a.href=URL.createObjectURL(result);
    a.download=model.name.replace(/[\\/:*?"<>|]/g,'_')+'-'+state.today+'.xlsx';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  function reference(n,label=''){
    const r=byId.get(n);
    return r?`<button class="plain mx-ref" data-record="${n}" title="${esc(r.title)}">${code(n)}${label?' · '+esc(label):''}</button>`:`<small>${code(n)} · 回收站</small>`;
  }
  function refsFor(r,text,label){
    const pages=[];
    for(const match of text.matchAll(/〔L(\d+) · [^〕\n]+? · 第 (\d+) 页(?: · 刊页 [^〕\n]+)?〕/g)){
      const file=[r,...r.files].find(f=>f.id===+match[1]);
      if(file?.digest)pages.push({paper:r.id,page:+match[2],digest:file.digest,label});
    }
    return pages.length?pages:[{paper:r.id,label}];
  }
  const blank=title=>({name:title,papers:[],cells:{},refs:{}});
  function fromPaper(r){
    const c=blank(cleanTitle(r).slice(0,500));
    c.papers=[r.id];
    const t=r.template?.fields||{};
    const fieldsFor={purpose:'question',model:'methods',findings:'findings',inspiration:'insight'};
    for(const row of model.rows){
      const k=row.id,field=fieldsFor[k],v=t[k]||r[field];
      if(!v?.trim())continue;
      c.cells[k]=v;c.refs[k]=refsFor(r,v,t[k]?row.label:fields[field]);
    }
    return c;
  }
  function fromCard(card){
    const c=blank(card.name);
    c.papers=card.papers.slice();
    for(const row of model.rows)if(card.fields[row.id])c.cells[row.id]=card.fields[row.id];
    return c;
  }
  function sources(refs,key,col){
    if(!refs?.length)return '';
    return `<div class="mx-refs">${refs.map((ref,i)=>{
      const r=byId.get(ref.paper);
      const f=r&&[r,...r.files].find(item=>item.digest===ref.digest);
      const label=f&&ref.page?'第 '+ref.page+' 页':ref.page?'核对来源':'关联原文';
      return reference(ref.paper,ref.label)+(r?.pdf?`<button class="plain mx-ref" data-mx-proof="${i}" data-key="${key}" data-col="${col}" title="定位、核对或补充原文出处">${label}</button>`:'');
    }).join('')}</div>`;
  }
  function paint(){
    const columns=model.columns,rows=active(),n=columns.length;
    const offset=[grid.scrollLeft,grid.scrollTop];
    $('#mx-export').disabled=!n;
    $('#mx-info').textContent=n?`${n} 个方法 · ${rows.length} 个维度　　点击单元格编辑，使用右侧的「＋」引用笔记或 PDF 批注。`:'';
    grid.innerHTML=!n?`<div class="mx-intro"><div class="starter-icon">${icon('methods')}</div>
      <h3>从一篇论文开始比较</h3><p>每列一个方法，每行一个比较维度。可以直接引用阅读笔记，也可以使用已有方法卡。</p>
      <button id="mx-first">从文献选取</button></div>`:
      `<table id="mx-table"><thead><tr><th>比较维度</th>${columns.map((c,i)=>`<th>
        <div class="mx-col"><button class="plain" data-mx-col="${i}" title="改名、调整位置或移除">${esc(c.name)}${icon('edit')}</button></div>
        ${c.papers.length?`<div class="mx-refs">${c.papers.map(p=>reference(p)).join('')}</div>`:''}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row=>`<tr><th scope="row">${esc(row.label)}</th>${columns.map((c,i)=>`<td>
        <div class="mx-input"><textarea rows="1" data-col="${i}" data-cell="${row.id}" aria-label="${esc(c.name)} · ${esc(row.label)}" placeholder="—">${esc(c.cells[row.id])}</textarea>
        <button class="plain" data-mx-note="${row.id}" data-col="${i}" aria-label="引用笔记或批注" title="引用笔记或批注">${icon('plus')}</button></div>
        ${sources(c.refs[row.id],row.id,i)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    grid.scrollLeft=offset[0];grid.scrollTop=offset[1];
  }
  grid.oninput=e=>{
    const {cell,col}=e.target.dataset;
    if(!cell)return;
    model.columns[col].cells[cell]=e.target.value;queue();
  };
  grid.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.mxProof!==undefined){
      const c=model.columns[+b.dataset.col],key=b.dataset.key,ref=c.refs[key][+b.dataset.mxProof];
      Trace.view(ref,updated=>{
        c.refs[key][+b.dataset.mxProof]={...updated,label:ref.label};
        paint();queue(true);
      },{text:c.cells[key]});
    }
    else if(b.id==='mx-first')picker();
    else if(b.dataset.mxCol!==undefined)editColumn(+b.dataset.mxCol);
    else if(b.dataset.mxNote)pickNote(model.columns[+b.dataset.col],b.dataset.mxNote);
  };
  area.onkeydown=e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();flush();}
  };
  function done(){
    modal.close();paint();queue(true);
  }
  function editColumn(i){
    const c=model.columns[i];
    dialog('编辑方法列',`<form id="mx-col-form" class="mx-form">
      <label class="field">方法名<input name="name" required maxlength="500" value="${esc(c.name)}"></label>
      <label class="field">列位置<select name="index">${model.columns.map((_,j)=>`<option value="${j}" ${i===j?'selected':''}>第 ${j+1} 列</option>`).join('')}</select></label>
      <div class="mx-line"><button type="button" class="plain red" id="mx-remove">移除此列</button><button type="submit" class="primary">保存</button></div>
    </form>`);
    $('#mx-col-form').onsubmit=e=>{
      e.preventDefault();const f=e.target.elements;
      if(!f.namedItem('name').value.trim())return;
      c.name=f.namedItem('name').value.trim();
      model.columns.splice(i,1);model.columns.splice(+f.index.value,0,c);done();
    };
    $('#mx-remove').onclick=async()=>{
      if(!await ask('移除「'+c.name+'」？','此列及其比较内容将从当前矩阵移除，原笔记和方法卡会保留。','移除',true))return;
      model.columns.splice(i,1);done();
    };
  }

  function matchPaper(r,q,scope){
    return (!scope||r.projects.includes(scope))&&(!q||code(r.id).toLowerCase().includes(q)||nameMatches(r,q)||
      [r.journal,...notes.map(k=>r[k]),templateText(r)].join(' ').toLowerCase().includes(q));
  }
  function picker(){
    dialog('添加方法',`<div class="mx-form">
      <div class="method-modes"><button data-mx-mode="paper">从文献</button>
        <button data-mx-mode="card">方法卡</button><button data-mx-mode="blank">手动添加</button></div>
      <div id="mx-filter"><input type="search" id="mx-search" placeholder="搜索编号、标题、别名、笔记或方法名">
      <select id="mx-scope" aria-label="筛选文献">${projectOptions(model.project,'所有项目')}</select></div>
      <input id="mx-manual" maxlength="500" placeholder="输入方法名" hidden>
      <div id="mx-results"></div>
      <small>每项单独成列，带入已有笔记或方法卡内容。点击列名可改名或调序。</small>
      <div class="mx-line"><small id="mx-total"></small><button id="mx-insert" class="primary">加入矩阵</button></div></div>`,true);
    const find=$('#mx-search'),scope=$('#mx-scope'),list=$('#mx-results'),manual=$('#mx-manual');
    let mode='paper',limit=50;
    const chosen=new Map();
    function count(){
      const total=chosen.size+Number(!!manual.value.trim());
      $('#mx-total').textContent='已选择 '+total+' 项';$('#mx-insert').disabled=!total;
    }
    function draw(){
      const q=find.value.trim().toLowerCase(),pid=+scope.value;
      const isCard=mode==='card',blank=mode==='blank';
      list.hidden=$('#mx-filter').hidden=blank;manual.hidden=!blank;
      $$('[data-mx-mode]',modal).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mxMode===mode)));
      if(blank){count();manual.focus();return;}
      const hits=isCard?cards.filter(m=>(!pid||m.papers.some(n=>byId.get(n)?.projects.includes(pid)))&&
        [m.name,m.series,...Object.values(m.fields)].join(' ').toLowerCase().includes(q)):articles.filter(r=>matchPaper(r,q,pid));
      list.innerHTML=hits.slice(0,limit).map(x=>{
        const tag=isCard?x.series||'方法卡':code(x.id),desc=isCard?x.name:cleanTitle(x);
        const line=isCard?x.papers.map(code).join(' '):[x.alias?x.title:'',x.journal].filter(Boolean).join(' · ');
        return `<label class="mx-option"><input type="checkbox" data-mx-${mode}="${x.id}" ${chosen.has(mode+x.id)?'checked':''}>
          <div><b>${esc(tag)}</b>${esc(desc)}${line?`<small>${esc(line)}</small>`:''}</div></label>`;
      }).join('')||'<p class="muted">暂无匹配项，请更换关键词或切换到所有项目。</p>';
      if(hits.length>limit){
        list.insertAdjacentHTML('beforeend','<button class="plain" id="mx-more">查看更多</button>');
        $('#mx-more').onclick=()=>{limit+=50;draw();};
      }
      for(const [i,b] of $$('input',list).entries())b.onchange=()=>{
        const x=hits[i],id=mode+x.id;
        if(b.checked)chosen.set(id,isCard?fromCard(x):fromPaper(x));else chosen.delete(id);
        count();
      };
      count();
    }
    manual.oninput=count;
    manual.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('#mx-insert').click();};
    for(const b of $$('[data-mx-mode]',modal))b.onclick=()=>{mode=b.dataset.mxMode;limit=50;find.value='';draw();};
    find.oninput=scope.onchange=()=>{limit=50;draw();};
    $('#mx-insert').onclick=()=>{
      const items=[...chosen.values()];
      if(manual.value.trim())items.push(blank(manual.value.trim()));
      if(items.length+model.columns.length>200){toast('每张矩阵最多 200 个方法');return;}
      append(items);done();grid.scrollLeft=grid.scrollWidth;
    };
    draw();find.focus();
  }
  async function pickNote(c,k){
    const label=model.rows.find(r=>r.id===k).label;
    const sourcesForCell=c.refs[k]||[];
    const linked=new Set([...c.papers,...sourcesForCell.map(r=>r.paper)]);
    dialog('引用至 '+label,`<div class="mx-form">
      <small>${esc(c.name)} · 点击一条笔记或批注，引用内容和出处。保留原文中的页码标记。</small>
      <div id="mx-filter"><input id="mx-find-note" type="search" placeholder="搜索文献或笔记内容">
        <select id="mx-note-scope" aria-label="筛选来源">${linked.size?'<option value="-1">关联文献</option>':''}${projectOptions(0,'所有项目')}</select></div>
      <div id="mx-notes"></div>
      <div class="mx-line">${sourcesForCell.length?'<button class="plain red" id="mx-unlink">清除本格出处</button>':'<span></span>'}
        <select id="mx-note-action" aria-label="填入方式"><option value="append">追加到单元格</option><option value="replace">替换本格内容与出处</option></select></div>
    </div>`,true);
    const list=$('#mx-notes'),find=$('#mx-find-note'),scope=$('#mx-note-scope'),action=$('#mx-note-action');
    if(!linked.size)scope.value='0';
    const items=[];
    for(const r of articles){
      for(const field of notes){
        const v=r[field];if(v?.trim())items.push({r,text:v,label:fields[field],refs:refsFor(r,v,fields[field])});
      }
      for(const variant of Object.values(paperVariants)){
        for(const [field,name] of Object.entries(variant.keys)){
          const v=r.template?.fields?.[field];if(v?.trim())items.push({r,text:v,label:name,refs:refsFor(r,v,name)});
        }
      }
    }
    let limit=40;
    function draw(){
      const q=find.value.trim().toLowerCase(),pid=+scope.value;
      const hits=items.filter(o=>(pid===-1?linked.has(o.r.id):!pid||o.r.projects.includes(pid))&&
        [code(o.r.id),o.r.title,o.r.alias,o.label,o.text].join(' ').toLowerCase().includes(q));
      list.innerHTML=hits.slice(0,limit).map((o,i)=>`<button class="mx-option" data-mx-fill="${i}"><div>
        <b>${code(o.r.id)} · ${esc(o.label)}</b>${esc(cleanTitle(o.r))}
        <p>${esc(o.text)}</p></div></button>`).join('')||'<p class="muted">这里还没有匹配的笔记。可切换到「所有项目」或搜索其他文章。</p>';
      if(hits.length>limit){
        list.insertAdjacentHTML('beforeend','<button class="plain" id="mx-more">查看更多</button>');
        $('#mx-more').onclick=()=>{limit+=40;draw();};
      }
      for(const [i,b] of $$('[data-mx-fill]',list).entries())b.onclick=async()=>{
        const entry=hits[i],replace=action.value==='replace';
        if(replace&&c.cells[k]&&!await ask('替换当前单元格？','本格已有文字和出处会被替换。','替换'))return;
        c.cells[k]=replace?entry.text:[c.cells[k],entry.text].filter(Boolean).join('\n\n');
        const combined=[...(replace?[]:sourcesForCell),...entry.refs];
        c.refs[k]=Array.from(new Map(combined.map(ref=>[JSON.stringify(ref),ref])).values());
        done();
      };
    }
    const unlink=$('#mx-unlink');
    if(unlink)unlink.onclick=async()=>{
      if(await ask('清除本格出处？','此操作保留文字，只移除来源链接。','清除',true)){delete c.refs[k];done();}
    };
    find.oninput=scope.onchange=()=>{limit=40;draw();};
    draw();find.focus();
    const excerpts=await api('excerpts');if(!list.isConnected)return;
    for(const mark of excerpts.marks){
      const r=byId.get(mark.paper);if(!r||!mark.quote&&!mark.note)continue;
      const tag='PDF 批注 · 第 '+mark.page+' 页';
      items.push({r,text:[mark.quote,mark.note].filter(Boolean).join('\n'),label:tag,refs:[{...Trace.ref(r.id,mark),label:'PDF 批注'}]});
    }
    draw();
  }
  function dimensionsEditor(){
    const rows=structuredClone(model.rows).sort((a,b)=>Number(a.hidden)-Number(b.hidden));
    dialog('比较维度',`<div class="mx-form">
      <form class="mx-line" id="mx-custom"><input id="mx-axis-name" required maxlength="100" placeholder="新增维度，如多效性假设"><button id="mx-axis-plus" type="submit">添加</button></form>
      <div class="mx-line"><small>可改名和排序，取消勾选会隐藏此行并保留内容。</small><button class="plain" id="mx-all">全部显示</button></div>
      <div id="mx-rows"></div><div class="error" hidden></div>
      <div class="mx-line"><small id="mx-row-status"></small><button class="primary" id="mx-apply">应用维度</button></div></div>`);
    const list=$('#mx-rows'),error=$('.error',modal),input=$('#mx-axis-name');
    function count(){
      error.hidden=true;
      const n=rows.filter(row=>!row.hidden).length;
      $('#mx-row-status').textContent='显示 '+n+' / '+rows.length+' 个维度';
      $('#mx-apply').disabled=!n;
    }
    function draw(){
      list.innerHTML=rows.map((row,i)=>`<div class="mx-line"><input type="checkbox" aria-label="显示维度" ${row.hidden?'':'checked'}>
        <input type="text" aria-label="维度名称" maxlength="100" value="${esc(row.label)}">
        <button class="plain" data-step="-1" ${i?'':'disabled'} title="上移">↑</button><button class="plain" data-step="1" ${i===rows.length-1?'disabled':''} title="下移">↓</button></div>`).join('');
      for(const [i,item] of $$('.mx-line',list).entries()){
        $('input[type=checkbox]',item).onchange=e=>{rows[i].hidden=!e.target.checked;count();};
        $('input[type=text]',item).oninput=e=>{rows[i].label=e.target.value.trim();count();};
        for(const b of $$('button',item))b.onclick=()=>{
          const j=i+Number(b.dataset.step);
          [rows[i],rows[j]]=[rows[j],rows[i]];draw();list.children[j].scrollIntoView({block:'nearest'});
        };
      }
      count();
    }
    function fail(message){error.hidden=false;error.textContent=message;}
    $('#mx-all').onclick=()=>{for(const row of rows)row.hidden=false;draw();};
    $('#mx-custom').onsubmit=e=>{
      e.preventDefault();
      const label=input.value.trim();
      if(!label||rows.some(row=>row.label.toLowerCase()===label.toLowerCase()))return fail('请输入尚未使用的维度名');
      if(rows.length>=160)return fail('每张矩阵最多 160 个维度');
      let i=rows.findIndex(row=>row.hidden);if(i<0)i=rows.length;
      rows.splice(i,0,{id:'custom_'+crypto.randomUUID(),label});input.value='';draw();list.children[i].scrollIntoView({block:'center'});
    };
    $('#mx-apply').onclick=()=>{
      if(rows.some(row=>!row.label))return fail('维度名不能为空');
      if(new Set(rows.map(row=>row.label.toLowerCase())).size!==rows.length)return fail('请检查重复的维度名');
      for(const row of rows)row.manual=true;
      model.rows=rows;done();
    };
    draw();
  }
  $('#mx-add').onclick=picker;
  $('#mx-axes').onclick=dimensionsEditor;
  const recent=cached(last);
  const existing=library.find(m=>!m.archived);
  const resume=library.some(m=>m.id===recent&&!m.archived)||cached(key+'draft.'+recent)?recent:existing?.id;
  area.inert=true;
  try{
    await load(selected.length?null:resume);
    if(selected.length){append(selected.map(fromCard));paint();queue(true);}
  }finally{area.inert=false;}
}
