'use strict';
const SimLab=(()=>{
  let store,methods,checked=new Set(),epoch='',q='',archived=false;
  const get=id=>methods.find(m=>m.id===+id);
  const rows=()=>store.items.filter(x=>get(x.card)&&!!x.archived===archived);
  const send=(op,x)=>api('simlab',{epoch,op,...x},op==='export');
  const label=x=>`${code(x.paper)}${x.page?' · '+(record(x.paper)?.digest===x.digest?'正文':'附件')+' p.'+x.page:''}`;
  function source(x){
    const p=record(x.paper);
    if(!p)return toast('来源已移入回收站');
    if(x.digest&&![p,...p.files].some(f=>f.digest===x.digest))return toast('原 PDF 已更换，请核对场景出处');
    if(p.pdf)openDesk(p.id,{solo:true,digest:x.digest||p.digest,page:x.page||1,analysis:x.card});
    else MethodDesk.showCard(x.card);
  }
  async function open(){
    const [db,res]=await Promise.all([api('simlab'),api('methods')]);
    if(view!=='simlab')return;
    if(epoch!==state.epoch){q='';checked.clear();archived=false;}
    epoch=state.epoch;store=db;methods=res.items.filter(m=>!m.archived);
    heading('Simulation 资料库','按文献记录作者的模拟设定，空白表示尚未摘录。',`
      <button id="sl-archive" class="plain">${archived?'返回场景':'已移除'}</button>
      <button id="sl-compare" ${archived?'hidden':''}>横向比较</button>
      <button id="sl-add" class="primary">${icon('plus')}添加场景</button>`);
    page.innerHTML=`<section class="sl-tools"><input id="sl-filter" type="search" value="${esc(q)}" placeholder="搜索方法、文献编号、模拟参数或评价指标"><small></small></section><section id="sl-list"></section>`;
    $('#sl-add').onclick=()=>edit();
    $('#sl-archive').onclick=()=>{archived=!archived;checked.clear();open();};
    $('#sl-filter').oninput=e=>{q=e.target.value;draw();};
    $('#sl-compare').onclick=()=>matrix([...checked].map(i=>rows().find(r=>r.id===i)));
    draw();
  }
  function draw(){
    const matches=rows().filter(x=>q.trim().toLowerCase().split(/\s+/).every(term=>[code(x.paper),get(x.card).name,record(x.paper)?.title,...Object.values(x.fields)].join(' ').toLowerCase().includes(term)));
    const host=$('#sl-list');
    $('.sl-tools small').textContent=matches.length+' 个场景';
    host.innerHTML=matches.map(x=>`<article class="panel sl-item" data-sl-id="${x.id}">
      ${archived?'':`<input type="checkbox" aria-label="选择 ${esc(x.fields.name)}" ${checked.has(x.id)?'checked':''}>`}
      <button class="plain sl-body" data-go="show"><small>${esc(get(x.card).name)}</small><strong>${esc(x.fields.name)}</strong>
      <span>${esc([x.fields.n,x.fields.metrics||x.fields.comparison||x.fields.phenotype].filter(Boolean).join(' · '))}</span></button>
      <div><button class="plain" data-go="source">${label(x)} ↗</button><button data-go="edit">${archived?'恢复':'编辑'}</button></div></article>`).join('')||'<div class="panel empty">暂无匹配的模拟场景</div>';
    const update=()=>{
      const b=$('#sl-compare');b.disabled=checked.size<2;b.textContent='横向比较'+(checked.size?' · '+checked.size:'');
    };
    for(const i of checked)if(!rows().some(x=>x.id===i))checked.delete(i);
    update();
    host.onchange=e=>{
      const i=+e.target.closest('article').dataset.slId;
      if(e.target.checked)checked.add(i);else checked.delete(i);update();
    };
    host.onclick=async e=>{
      const b=e.target.closest('[data-go]');if(!b)return;
      const x=rows().find(z=>z.id===+b.closest('article').dataset.slId);
      if(b.dataset.go==='source')return source(x);
      if(b.dataset.go==='show')return matrix([x]);
      if(!archived)return edit(x);
      await send('restore',{id:x.id,card:x.card,rev:x.rev});toast('已恢复');await open();
    };
  }
  function matrix(xs){
    const line=(label,fn)=>`<tr><th>${label}</th>${xs.map(x=>`<td>${fn(x)}</td>`).join('')}</tr>`;
    dialog(xs.length>1?'模拟设计对比':'模拟场景',`<div class="sl-matrix"><table><thead><tr><th>比较维度</th>${xs.map(x=>`<th>${esc(get(x.card).name)}</th>`).join('')}</tr></thead>
      <tbody>${store.keys.filter(k=>xs.some(x=>x.fields[k])).map(k=>line(store.columns[k],x=>`<div class="dp-text">${Depth.math(x.fields[k]||'—')}</div>`)).join('')}
      ${line('原文',x=>`<button data-sl-source="${x.id}">${label(x)} ↗</button>`)}</tbody></table></div>
      <div class="actions">${archived?'':'<button id="sl-export">导出 Excel</button>'}${xs.length===1&&!archived?'<button class="primary" id="sl-update">编辑</button>':''}</div>`,true);
    for(const b of $$('[data-sl-source]',modal))b.onclick=()=>source(xs.find(x=>x.id===+b.dataset.slSource));
    if($('#sl-update'))$('#sl-update').onclick=()=>edit(xs[0]);
    if($('#sl-export'))$('#sl-export').onclick=async()=>{
      const url=URL.createObjectURL(await send('export',{ids:xs.map(x=>x.id)}));
      const a=document.createElement('a');a.download='模拟设计.xlsx';a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    };
  }
  function edit(original){
    const choices=methods.filter(m=>m.papers.some(n=>record(n)));
    if(!choices.length)return toast('请先为方法卡关联一篇文献。');
    const key='simlab.'+epoch+'.'+(original?.id||'new');
    let draft=null;
    try{draft=JSON.parse(localStorage.getItem(key));}catch{}
    if(original&&!choices.some(m=>m.id===original.card))return toast('方法卡缺少有效的关联文献，请先重新关联');
    if(draft&&draft.rev!==original?.rev){
      dialog('本机草稿与库中场景版本不同',`<p>先复制需要保留的内容，或关闭窗口继续保留旧草稿。</p><textarea readonly rows="14">${esc(store.keys.filter(k=>draft.fields[k]).map(k=>store.columns[k]+'\n'+draft.fields[k]).join('\n\n'))}</textarea><div class="actions"><button id="sl-old">放弃旧草稿并加载库中场景</button></div>`);
      $('#sl-old').onclick=async()=>{if(await ask('确认放弃旧草稿？','库中场景不会更改。','放弃草稿',true)){localStorage.removeItem(key);edit(original);}};
      return;
    }
    const x=draft?.rev===original?.rev&&draft||original||{fields:{}};
    const opt=(id,name,v)=>`<option value="${esc(id)}" ${id===v?'selected':''}>${esc(name)}</option>`;
    dialog(original?'编辑场景':'添加场景',`<form id="sl-editor">
      <label>方法<select name="card" ${original?'disabled':''}>${choices.map(m=>opt(m.id,m.name,x.card)).join('')}</select></label>
      <label>来源文献<select name="paper"></select></label>
      <div class="sl-source"><label>正文或附件<select name="digest"></select></label><label>PDF 页码<input type="number" min="1" name="page" value="${x.page||''}"></label></div>
      ${store.keys.map(k=>`<label>${store.columns[k]}<textarea maxlength="12000" name="${k}" rows="${['phenotype','causal'].includes(k)?3:1}" ${k==='name'?'required':''}>${esc(x.fields[k])}</textarea></label>`).join('')}
      <div class="actions"><small>${draft?'有本机草稿':'仅场景名必填'}</small>${original?'<button type="button" id="sl-remove" class="plain red">移除</button>':''}<button type="submit" class="primary">保存场景</button></div></form>`);
    const form=$('#sl-editor'),f=form.elements;
    function files(){
      const p=record(+f.paper.value);
      f.digest.innerHTML=[p,...p.files].filter(y=>y.digest).map(y=>opt(y.digest,y.edition_name||y.kind||'正文',x.digest)).join('');
      f.page.value='';
    }
    function papers(){
      f.paper.innerHTML=get(+f.card.value).papers.filter(record).map(n=>opt(n,code(n)+' · '+(record(n).alias||record(n).title),x.paper)).join('');files();
    }
    papers();f.page.value=x.paper===+f.paper.value&&x.digest===f.digest.value?x.page||'':'';
    if(x.page&&!f.page.value)$('small',form).textContent='原 PDF 已变更，请重新选择来源和页码';
    f.paper.onchange=files;f.card.onchange=papers;f.digest.onchange=()=>f.page.value='';
    const data=()=>({id:original?.id,rev:original?.rev,card:+f.card.value,paper:+f.paper.value,digest:f.page.value?f.digest.value:'',page:+f.page.value||null,
      fields:Object.fromEntries(store.keys.map(k=>[k,f.namedItem(k).value]))});
    form.oninput=form.onchange=()=>{
      try{localStorage.setItem(key,JSON.stringify(data()));$('small',form).textContent='草稿已暂存';}catch{$('small',form).textContent='草稿暂存失败，请及时保存';}
    };
    const done=async()=>{localStorage.removeItem(key);modal.close();archived=false;await open();};
    form.onsubmit=async e=>{
      e.preventDefault();if(form.inert)return;form.inert=true;
      try{await send('save',data());await done();toast('模拟场景已保存');}
      catch(err){$('small',form).textContent=err.message;}finally{form.inert=false;}
    };
    if(original)$('#sl-remove').onclick=async()=>{
      if(!await ask('移除模拟场景？','可在「已移除」中恢复，原文和方法卡将保留。','移除',true))return;
      await send('archive',{...data(),confirm:original.id});await done();
    };
  }
  return {open};
})();
