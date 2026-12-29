'use strict';
const paperVariants={
  regular:{label:'普通论文',keys:{}},
  method:{label:'方法学论文',keys:{
    problem:'现有方法的问题',model:'核心原理与统计模型',assumptions:'模型假设',simulation:'Simulation 设计',
    comparison:'对比方法与评价指标',strengths:'方法优势',limitations:'主要局限',software:'软件地址'
  }},
  review:{label:'综述论文',keys:{
    background:'研究领域背景',progress:'主要研究进展',questions:'尚未解决的问题',reading:'值得追读的论文'
  }}
};
function setupTemplate(form,values,changed){
  const data=values.template||{}, kind=Object.hasOwn(paperVariants,data.kind)?data.kind:'regular';
  const control=document.createElement('label');
  control.className='paper-template';
  control.innerHTML=`<select aria-label="阅读模板" title="切换阅读模板">${Object.entries(paperVariants).map(([k,v])=>`<option value="${k}" ${k===kind?'selected':''}>${v.label}</option>`).join('')}</select>`;
  $('.paste-tip',form).append(control);
  const holder=document.createElement('div');
  holder.className='paper-extra';
  holder.innerHTML=Object.entries(paperVariants).map(([key,v])=>`
      <div data-sheet-kind="${key}" hidden>
      ${Object.entries(v.keys).map(([k,title])=>`<label class="field"><span>${title}</span><textarea rows="2" data-template-key="${k}" placeholder="${title}（选填）">${esc(data.fields?.[k])}</textarea></label>`).join('')}</div>`).join('');
  const legend=$('fieldset',form);
  if(legend)legend.before(holder);else $('.form-grid',form).append(holder);
  const select=$('select',control);
  function show(){
    holder.hidden=select.value==='regular';
    $$('[data-sheet-kind]',holder).forEach(div=>div.hidden=div.dataset.sheetKind!==select.value);
  }
  show();
  select.onchange=()=>{show();changed();};
}
function templateValues(form){
  const kind=$('.paper-template select',form)?.value||'regular';
  const fields={};
  for(const el of $$('[data-template-key]',form)){
    if(el.value)fields[el.dataset.templateKey]=el.value;
  }
  return kind==='regular'&&!Object.keys(fields).length?{}:{kind,fields};
}
function templateText(r){
  const data=r.template||{};
  return [paperVariants[data.kind]?.label||'',...Object.values(data.fields||{})].join(' ');
}
function templateDetail(r){
  const data=r.template||{};
  return Object.entries(paperVariants).map(([key,v])=>{
    const entries=Object.entries(v.keys).filter(([k])=>data.fields?.[k]);
    if(!entries.length&&!(key===data.kind&&key!=='regular'))return '';
    return `<section class="template-notes"><h3>${v.label}笔记</h3>
     ${entries.map(([k,t])=>`<div><b>${t}</b><p>${Writing.read(data.fields[k],r.rich_notes?.['t:'+k])}</p></div>`).join('')}</section>`;
  }).join('');
}

const MethodDesk=(()=>{
  let library=[],criteria={},order=[],selected=new Set(),search='',series='',epoch='';
  let simulation={},simOrder=[],axes=[];
  const visibleAxes=()=>axes.filter(a=>!a.hidden);
  const simKeys=()=>[...simOrder,...visibleAxes().map(a=>a.key)];
  const simLabel=k=>simulation[k]||axes.find(a=>a.key===k)?.label||criteria[k];
  const send=(op,body={},blob=false)=>api('methods/'+op,{...body,epoch:state.epoch},blob);
  const lookup=id=>library.find(m=>m.id===+id);
  const draftKey=key=>'method.'+state.epoch+'.'+key;
  function cached(key){
    try{return JSON.parse(localStorage.getItem(draftKey(key)));}catch{return null;}
  }
  function cache(key,obj,element){
    try{
      if(obj)localStorage.setItem(draftKey(key),JSON.stringify(obj));
      else localStorage.removeItem(draftKey(key));
      if(element)element.textContent=obj?'草稿已暂存于此窗口':'';
    }catch{if(element)element.textContent='暂存失败，请及时保存';}
  }
  let summaries=[];
  async function refresh(){
    const expected=state.epoch;
    const [res,all]=await Promise.all([api('methods'),api('reading-summaries')]);
    summaries=all.filter(x=>x.kind==='method');
    if(state.epoch!==expected)return;
    if(epoch!==expected){epoch=expected;selected.clear();search=series='';}
    library=res.items;order=res.order;criteria=res.criteria;
    simulation=res.simulation;simOrder=res.simulation_order;axes=res.axes;
    for(const id of selected)if(!lookup(id)||lookup(id).archived)selected.delete(id);
  }
  const listActive=()=>library.filter(m=>!m.archived);
  const methodGroups=()=>unique(listActive().map(m=>m.series).concat(['GWAS','SMR / MR','Fine-mapping','TWAS','Colocalization','QTL mapping','Heritability','PRS','Summary statistics imputation']));
  function readingLinks(card){
    return card.papers.map(n=>{
      const r=record(n);
      if(!r)return `<small>${code(n)} · 已移至回收站</small>`;
      return `<button class="method-link" data-record="${n}"><span>${code(n)}</span>${esc(r.alias||r.title)}</button>`;
    }).join('');
  }
  function compareLabel(){
    const button=$('#method-compare');
    if(!button)return;
    button.hidden=!selected.size;button.disabled=selected.size<2;
    $('#matrix-open').textContent=selected.size?'新建矩阵 · '+selected.size:'比较矩阵';
    button.textContent=selected.size?'横向比较 · '+selected.size:'横向比较';
    $('#clear-choice').hidden=!selected.size;
  }
  function drawBoard(){
    const available=listActive();
    const text=search.toLowerCase().trim();
    const filtered=available.filter(m=>(!series||m.series===series)&&[m.name,m.series,...Object.values(m.fields),...summaries.filter(x=>x.card===m.id&&x.origin==='Codex').map(x=>x.body),...m.papers.map(n=>[code(n),record(n)?.title,record(n)?.alias].join(' '))].join(' ').toLowerCase().includes(text));
    const board=$('.method-board');
    $('#method-count').textContent=`${filtered.length} 个方法`+(available.length>1?' · 勾选两张以上卡片，可比较方法与 Simulation 设计':'');
    board.innerHTML=filtered.map(m=>`<article class="method-item panel">
      <div><span class="method-tag">${esc(m.series||'未分类')}</span><label><input type="checkbox" data-choose="${m.id}" ${selected.has(m.id)?'checked':''}>对比</label></div>
      <button class="method-body" data-card="${m.id}"><strong>${esc(m.name)}</strong><span>${esc(m.fields.purpose||m.fields.model||'点击查看方法卡')}</span></button>
      <footer><span>${esc(m.fields.status||'初步归档')} · ${m.papers.filter(record).length} 篇文献</span><button class="plain" data-method-edit="${m.id}">${icon('edit')}${cached('card.'+m.id)?'继续编辑':'编辑'}</button></footer>
    </article>`).join('')||`<div class="methods-empty panel">${available.length?'<strong>没有匹配的方法</strong>':'<div class="starter-icon">'+icon('methods')+'</div><strong>从读过的论文开始整理方法</strong><p>创建方法卡，或直接在比较矩阵中选取多篇论文的笔记。</p><button id="first-method">创建第一张方法卡</button>'}</div>`;
    if($('#first-method'))$('#first-method').onclick=()=>editCard();
    $$('[data-card]',board).forEach(b=>b.onclick=()=>inspect(lookup(b.dataset.card)));
    $$('[data-method-edit]',board).forEach(b=>b.onclick=()=>editCard(lookup(b.dataset.methodEdit)));
    $$('[data-choose]',board).forEach(b=>b.onchange=()=>{
      if(b.checked)selected.add(+b.dataset.choose);else selected.delete(+b.dataset.choose);
      compareLabel();
    });
    compareLabel();
  }
  async function open(){
    await refresh();
    if(view!=='methods')return;
    const archived=library.filter(m=>m.archived);
    const groups=unique(listActive().map(m=>m.series));
    if(!groups.includes(series))series='';
    heading('科研方法库','方法原理、模型假设与关联文献。点开卡片可核对原文。',`
      <button class="plain" id="method-skill">${icon('journal')}总结入库</button><button class="plain" id="clear-choice" hidden>清空选择</button>
      <button id="method-compare" disabled hidden>横向比较</button>
      <button id="matrix-open" title="按项目保存独立的比较表，可从文献和笔记取材">比较矩阵</button>
      <button class="primary" id="new-method">${icon('plus')}${cached('card.new')?'继续新建':'新建方法'}</button>`);
    page.innerHTML=`<section class="method-filters panel"><input type="search" id="method-search" placeholder="搜索方法、模型、关联文献或编号" value="${esc(search)}">
        <select aria-label="方法分类" id="method-group">${options(groups,series,'所有分类')}</select></section>
        <div class="section"><span id="method-count" class="muted"></span>${archived.length?`<button class="plain" id="method-trash">已删除 · ${archived.length}</button>`:''}</div>
        <div class="method-board"></div>`;
    $('#method-skill').onclick=()=>Insight.skill('method');
    $('#new-method').onclick=()=>editCard();
    $('#method-compare').onclick=()=>compare();
    $('#matrix-open').onclick=()=>comparisonMatrix(listActive(),[...selected].map(lookup),
      {...criteria,...simulation,...Object.fromEntries(visibleAxes().map(a=>[a.key,a.label]))});
    $('#clear-choice').onclick=()=>{selected.clear();drawBoard();};
    $('#method-search').oninput=e=>{search=e.target.value;drawBoard();};
    $('#method-group').onchange=e=>{series=e.target.value;drawBoard();};
    if($('#method-trash'))$('#method-trash').onclick=()=>{
      dialog('已删除的方法卡',archived.map(m=>`<div class="snap">${esc(m.name)}<button data-recover-card="${m.id}">找回</button></div>`).join(''));
      $$('[data-recover-card]').forEach(b=>b.onclick=async()=>{
        const {id,version}=lookup(b.dataset.recoverCard);
        await send('recover',{id,version});modal.close();await open();toast('已找回方法卡');
      });
    };
    drawBoard();
  }
  function inspect(m){
    dialog('方法卡',`<div class="method-info"><span class="method-tag">${esc(m.series||'未分类')}</span>
      <h2>${esc(m.name)}</h2><div class="method-links">${readingLinks(m)}</div>
      <div class="depth-card"></div>
      <details class="dp-original"><summary>原始摘录与补充解读</summary>${summaries.filter(x=>x.card===m.id).map(Insight.explain).join('')}</details>
      <div class="section"><button class="plain red" id="remove-method">删除方法卡</button>
      <button class="primary" id="edit-method">编辑方法卡</button></div></div>`);
    Depth.card($('.depth-card',modal),m,{...criteria,...simulation,...Object.fromEntries(visibleAxes().map(a=>[a.key,a.label]))},()=>send('reveal',{id:m.id}));
    $('#edit-method').onclick=()=>editCard(m);

    $('#remove-method').onclick=async()=>{
      if(!await ask('删除这张方法卡？','可在方法库的「已删除」中找回。关联文献和原始文件会保留。','删除',true))return;
      await send('remove',{id:m.id,version:m.version,confirm:m.id});
      modal.close();await open();toast('已移到已删除的方法卡');
    };
  }
  function paperFields(r){
    const data=r.template?.fields||{};
    return {...data,purpose:data.problem||r.question,model:data.model||r.methods};
  }
  function editCard(original=null,source=null){
    const key='card.'+(original?.id||'new');
    const saved=cached(key);
    const m=saved||original||{papers:[],fields:{}};
    const linked=new Set(m.papers);
    if(source)linked.add(source.id);
    const group=(label,keys,expanded=false)=>`<details ${expanded?'open':''}><summary>${label}</summary>
       <div class="method-grid">${keys.map(k=>`<label class="field"><span>${esc(simLabel(k))}</span>
         <textarea rows="2" data-method-key="${k}" placeholder="${k==='path'?'粘贴本地脚本或文件夹的绝对路径':k==='software'?'https://…':'选填'}">${esc(m.fields[k])}</textarea></label>`).join('')}</div></details>`;
    dialog(original?'编辑方法卡':'新建方法卡',`<form id="method-edit" autocomplete="off">
      <div class="method-grid"><label class="field">方法名<input required maxlength="160" name="name" value="${esc(m.name)}" placeholder="例如 MultiSuSiE"></label>
      <label class="field">分类<input name="series" maxlength="100" list="method-series" value="${esc(m.series)}" placeholder="选择或输入自定义分类"></label></div>
      <datalist id="method-series">${options(methodGroups())}</datalist>
      <label class="field">核对进度<select data-method-key="status">${['初步归档','已详细解析','已核对原文'].map(v=>`<option ${m.fields.status===v?'selected':''}>${v}</option>`).join('')}</select></label>
      <section class="method-binder"><label class="field">关联文献<input type="search" id="method-find" placeholder="按题名、别名、编号搜索，可关联多篇"></label>
        <div id="method-matches"></div><div id="method-linked"></div></section>
      ${group('原理与数据',['purpose','symbols','model','assumptions','estimation','derivation','testing','input','output'],true)}
      ${group('跨族裔与数据条件',['multi','ld','heterogeneity','overlap','individual'])}
      ${group('Simulation 设计',['simulation',...simKeys()])}
      ${group('评价与局限',['comparison','strengths','limitations'])}
      ${group('出处与软件',['references','software','path'])}
      <div class="error" hidden></div>
      <div class="section"><span id="method-status">${saved?'已恢复本机草稿':'仅方法名必填'}</span>
      <button type="button" class="plain" id="reset-method">放弃修改</button><button type="submit" class="primary">保存方法卡</button></div></form>`,true);
    const form=$('#method-edit'), find=$('#method-find'),matches=$('#method-matches'), links=$('#method-linked');
    const data=()=>({id:m.id,version:m.version,name:form.elements.namedItem('name').value,series:form.elements.series.value,papers:[...linked],fields:Object.fromEntries($$('[data-method-key]',form).map(t=>[t.dataset.methodKey,t.value]))});
    function stashCard(){cache(key,data(),$('#method-status'));$('.error',form).hidden=true;}
    function fill(r){
      const values=paperFields(r);
      for(const t of $$('[data-method-key]',form)){
        if(!t.value.trim()&&values[t.dataset.methodKey])t.value=values[t.dataset.methodKey];
      }
      stashCard();$('#method-status').textContent='已引用笔记，仅填充空白项';
    }
    function linkedList(){
      links.innerHTML=[...linked].map(id=>`<div><span>${code(id)} · ${esc(record(id)?.alias||record(id)?.title||'已移至回收站')}</span>
        ${record(id)?`<button type="button" class="plain" data-use="${id}">引用笔记</button>`:''}
        <button type="button" aria-label="取消关联" class="plain" data-unlink="${id}">${icon('close')}</button></div>`).join('');
      $$('[data-use]',links).forEach(b=>b.onclick=()=>fill(record(b.dataset.use)));
      $$('[data-unlink]',links).forEach(b=>b.onclick=()=>{linked.delete(+b.dataset.unlink);linkedList();stashCard();});
    }
    linkedList();
    function match(){
      const q=find.value.trim().toLowerCase();
      matches.innerHTML=state.records.filter(r=>!linked.has(r.id)&&[code(r.id),r.title,r.alias].join(' ').toLowerCase().includes(q)).slice(0,12)
       .map(r=>`<button type="button" data-link="${r.id}"><b>${code(r.id)}</b>${esc(r.alias||r.title)}</button>`).join('')||'<small>没有匹配的文章</small>';
      $$('[data-link]',matches).forEach(b=>b.onclick=()=>{linked.add(+b.dataset.link);linkedList();stashCard();matches.replaceChildren();find.value='';});
    }
    find.onfocus=match;find.oninput=match;
    find.onkeydown=e=>{
      if(e.key==='Enter'){e.preventDefault();$('[data-link]',matches)?.click();}
      if(e.key==='Escape'&&matches.childElementCount){e.preventDefault();matches.replaceChildren();}
    };
    form.onfocusin=e=>{if(e.target!==find&&!matches.contains(e.target))matches.replaceChildren();};
    form.oninput=e=>{if(e.target!==find)stashCard();};
    if(source)fill(source);
    $('#reset-method').onclick=async()=>{
      if(await ask('放弃本次方法卡修改？','清除这张卡的本机编辑草稿。','放弃修改',true)){
        cache(key,null);modal.close();if(view==='methods')open();
      }
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      if(form.inert)return;
      form.inert=true;
      try{
        await send('save',{items:[data()]});
        cache(key,null);search=series='';
        if(form.isConnected)modal.close();
        if(view==='methods')await open();
        toast('方法卡已保存');
      }catch(err){const error=$('.error',form);error.hidden=false;error.textContent=err.message;error.scrollIntoView({block:'center'});}
      finally{form.inert=false;}
    };
  }
  async function fromPaper(id){
    await refresh();
    const r=record(id);
    if(!r)return;
    if(cached('card.new')&&!await ask('合并到未完成的方法卡？','将本篇文献关联到新建草稿，只填充空白项。','继续'))return;
    editCard(null,r);
  }
  function compare(isSim=false){
    const cards=[...selected].map(lookup);
    const key='compare.'+cards.map(c=>c.id).sort((a,b)=>a-b).join('.');
    let edits=cached(key)||{};
    dialog('方法横向比较',`<div class="method-controls">
      <div class="method-modes" role="group" aria-label="比较内容">
        <button id="method-regular">方法概览</button><button id="method-sim">Simulation 设计</button>
      </div>
      <button id="dp-toggle-edit" class="plain">编辑表格</button>
      <button id="sim-manage" class="plain" aria-controls="axis-editor" aria-expanded="false">${icon('plus')}自定义维度</button>
      <button id="method-revert" class="plain">放弃修改</button>
      <button id="method-save">保存修改</button>
      <button id="method-export" class="primary">${icon('export')}导出 Excel</button></div>
      <form id="axis-editor" hidden>
        <select id="axis-choice" aria-label="管理自定义维度"></select>
        <input id="axis-label" maxlength="80" aria-label="维度名称" required placeholder="维度名称，如重复次数">
        <button type="submit" id="axis-submit">添加</button>
        <button type="button" id="axis-visibility" class="plain" hidden>隐藏</button>
        <small>自定义维度应用于所有方法卡，修改后立即保存。隐藏保留已有内容。</small>
      </form>
      <div class="error" hidden></div>
      <div class="method-sheet"><table id="method-table"></table></div>
      <small id="compare-status" role="status">${Object.keys(edits).length?'已恢复比较草稿':'点击「编辑表格」修改内容。两个视图的修改一并保存，Excel 仅导出当前视图。'}</small>`,true);
    modal.classList.add('method-comparison');
    const grid=$('#method-table'), info=$('#compare-status'), sheet=$('.method-sheet'),controls=$('.method-controls');
    const general=$('#method-regular'),sim=$('#method-sim'),manage=$('#sim-manage'),editor=$('#axis-editor');
    const choice=$('#axis-choice'),label=$('#axis-label'),visibility=$('#axis-visibility'),error=$('.error',modal);
    let editing=false;
    const edit=$('#dp-toggle-edit');
    const offset=[0,0];
    function formatCells(){
      for(const box of $$('td textarea',grid)){
        let display=$('.dp-text',box.parentElement);
        if(!display){display=document.createElement('div');display.className='dp-text';box.after(display);}
        box.hidden=!editing;display.hidden=editing;
        if(!editing)display.innerHTML=Depth.math(box.value||'—');
      }
      edit.textContent=editing?'查看公式':'编辑表格';
    }
    edit.onclick=()=>{editing=!editing;formatCells();};
    function showEditor(open){
      editor.hidden=!open;
      manage.setAttribute('aria-expanded',String(open));
      if(open)label.focus();
    }
    function show(simMode){
      offset[Number(isSim)]=sheet.scrollTop;
      isSim=simMode;
      general.setAttribute('aria-pressed',String(!isSim));
      sim.setAttribute('aria-pressed',String(isSim));
      manage.hidden=!isSim;
      if(!isSim)showEditor(false);
      const names=isSim?simLabel:k=>criteria[k];
      const keys=isSim?[...simKeys(),'simulation']:order;
      grid.innerHTML=`<thead><tr><th>${isSim?'模拟维度':'比较维度'}</th>
        ${cards.map(c=>`<th>${esc(c.name)}<small>${esc(c.series)}</small></th>`).join('')}</tr></thead>
      <tbody>${keys.map(k=>`<tr><th>${esc(names(k))}</th>${cards.map(c=>`<td>
        <textarea rows="1" aria-label="${esc(c.name)} · ${esc(names(k))}" data-card-id="${c.id}" data-criterion="${k}" placeholder="—">${esc((edits[c.id]||c).fields[k])}</textarea></td>`).join('')}</tr>`).join('')}
      <tr><th>关联文献</th>${cards.map(c=>`<td>${readingLinks(c)}</td>`).join('')}</tr></tbody>`;
      formatCells();sheet.scrollTop=offset[Number(isSim)];
    }
    general.onclick=()=>show(false);sim.onclick=()=>show(true);
    show(isSim);
    grid.oninput=e=>{
      const {cardId,criterion}=e.target.dataset;
      if(!edits[cardId])edits[cardId]=structuredClone(lookup(cardId));
      edits[cardId].fields[criterion]=e.target.value;cache(key,edits,info);
    };
    const axis=()=>axes.find(a=>a.key===choice.value);
    choice.onchange=()=>{
      const a=axis();
      label.value=a?.label||'';
      $('#axis-submit').textContent=a?'改名':'添加';
      visibility.hidden=!a;
      visibility.textContent=a?.hidden?'恢复显示':'隐藏';
    };
    function axisOptions(key=''){
      choice.innerHTML='<option value="">新增维度</option>'+axes.map(a=>`<option value="${a.key}">${esc(a.label)}${a.hidden?' · 已隐藏':''}</option>`).join('');
      choice.value=key;choice.onchange();
    }
    manage.onclick=()=>{axisOptions();showEditor(editor.hidden);};
    async function updateDimension(toggle){
      const a=axis();
      if(toggle&&!a.hidden&&!await ask('隐藏这个维度？','所有方法卡和对比表将隐藏「'+a.label+'」。可从自定义维度中恢复。','隐藏'))return;
      const body={id:a?.id,original:a?.label,was_hidden:a?.hidden,label:toggle?a.label:label.value,hidden:toggle?!a.hidden:a?.hidden};
      editor.inert=controls.inert=true;error.hidden=true;
      try{
        const res=await send('dimension',body);
        if(!grid.isConnected)return;
        axes=res.axes;
        axisOptions(res.key);
        show(true);showEditor(false);
        const first=$('[data-criterion="'+res.key+'"]',grid);
        if(first){
          first.focus({preventScroll:true});
          first.scrollIntoView({block:'center',inline:'center'});
        }
        toast(!a?'已新增维度':toggle?(a.hidden?'已恢复维度':'已隐藏维度'):'已更改维度名');
      }catch(e){error.hidden=false;error.textContent=e.message;}
      finally{editor.inert=controls.inert=false;}
    }
    editor.onsubmit=e=>{e.preventDefault();updateDimension(false);};
    visibility.onclick=()=>updateDimension(true);
    async function save(exportFile=false){
      const items=Object.values(edits);
      error.hidden=true;
      grid.inert=editor.inert=controls.inert=true;
      try{
        if(items.length){
          const res=await send('save',{items});
          res.items.forEach(item=>Object.assign(lookup(item.id),item));
          edits={};cache(key,null);info.textContent='已同步至方法卡';drawBoard();
        }
        if(exportFile){
          const xlsx=await send('export',{ids:cards.map(c=>c.id),simulation:isSim},true);
          const a=document.createElement('a');a.href=URL.createObjectURL(xlsx);
          a.download=(isSim?'Simulation 设计':'方法比较')+'-'+state.today+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
        }
      }catch(e){error.hidden=false;error.textContent=e.message;}
      finally{grid.inert=editor.inert=controls.inert=false;}
    }
    $('#method-revert').onclick=async()=>{
      if(await ask('放弃两个视图的修改？','已保存的方法卡和自定义维度不会变化。','放弃修改',true)){cache(key,null);compare(isSim);}
    };
    $('#method-save').onclick=()=>save();
    $('#method-export').onclick=async()=>{
      if(Object.keys(edits).length&&!await ask('先同步修改再导出？','会将本次比较表中的改动写入对应方法卡。','保存并导出'))return;
      save(true);
    };
  }
  async function showCard(id){
    await refresh();
    const m=lookup(id);
    if(!m||m.archived)return toast('未找到该方法卡');
    inspect(m);
  }
  return {open,fromPaper,showCard};
})();
function methodLibrary(){return MethodDesk.open();}
document.addEventListener('click',e=>{
  const trigger=e.target.closest('[data-new-method]');
  if(trigger)MethodDesk.fromPaper(trigger.dataset.newMethod);
});
