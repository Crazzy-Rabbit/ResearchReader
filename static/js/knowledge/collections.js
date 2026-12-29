'use strict';

async function showResources(){await studyLibrary('resources');}
async function showEvidence(){await studyLibrary('evidence');}
async function newResource(source){await studyLibrary('resources',source);}
async function newEvidence(source){await studyLibrary('evidence',source);}

document.addEventListener('click',e=>{
  const b=e.target.closest('[data-new-resource],[data-new-evidence]');
  if(!b)return;
  if(b.dataset.newResource)newResource({id:+b.dataset.newResource});
  if(b.dataset.newEvidence)newEvidence({id:+b.dataset.newEvidence});
});

const studyFilters = {};
async function studyLibrary(kind,seed){
  const epoch=state.epoch, base='collections/'+kind;
  const from=modal.open?modal.firstElementChild:null;
  const genre=kind==='evidence'?'name':'type', aspect=kind==='evidence'?'judgment':'ancestry';
  const {items,labels,order}=await api(base);
  if(state.epoch!==epoch||(!seed&&view!==kind)||(seed&&from&&(!modal.open||from!==modal.firstElementChild)))return;
  const evidence=kind==='evidence', name=evidence?'证据':'数据资源';
  const active=items.filter(r=>!r.archived), trash=items.filter(r=>r.archived);
  const pick=id=>items.find(r=>r.id===Number(id));
  const send=(op,body)=>api(base,{op,epoch,...body},op==='export');
  const title=(n)=>record(n)?.alias||record(n)?.title||'已移至回收站';
  const files=n=>record(n)?[record(n),...record(n).files].filter(f=>f.digest):[];
  const fileLabel=f=>f.edition_name||f.kind||'正文';
  const prefix='study-draft.'+epoch+'.'+kind+'.';
  const choices={
    name:evidence?[]:['GTEx','UKB-PPP','eQTLGen'],
    type:evidence?['Simulation','Real data','理论推导','系统综述']:['GWAS','eQTL','pQTL','sQTL','mQTL','LD 参考面板'],
    judgment:['支持','部分支持','不支持','存在局限','尚不明确'],
    access:['公开','需申请','受限','待核实'],build:['GRCh37','GRCh38','T2T-CHM13']
  };
  const entries=k=>unique([...active.map(x=>x.fields[k]),...(choices[k]||[])]);
  const label=it=>it.fields.name+(it.fields.release?' · '+it.fields.release:'');
  function makeSource(paper,info={}){
    const primary=files(paper)[0];
    return {paper,digest:info.digest||primary?.digest||'',page:info.page||'',shots:info.sha?[info.sha]:[]};
  }
  const citation=src=>{
    const f=files(src.paper).find(x=>x.digest===src.digest);
    return `<div class="study-citation"><button class="plain" data-record="${src.paper}" title="${esc(title(src.paper))}">${code(src.paper)}</button>${f&&src.page?sourceLink({...src,label:fileLabel(f)}):src.page?`<small>第 ${src.page} 页</small>`:''}</div>`;
  };
  if(seed){
    if(!record(seed.id)){toast('请先从回收站找回原文献');return;}
    if(evidence||!active.length)editEntry(null,seed);
    else{
      dialog('关联数据资源',`<div class="study-choice"><p>${code(seed.id)}　${esc(title(seed.id))}</p>
        <div class="row"><input type="search" id="study-resource-find" placeholder="搜索资源名称或版本"><button class="primary" id="study-create-linked">${icon('plus')}新建资源</button></div>
        <div id="study-resource-list"></div></div>`);
      const find=$('#study-resource-find'), list=$('#study-resource-list');
      $('#study-create-linked').onclick=()=>editEntry(null,seed);
      find.oninput=()=>{
        const q=find.value.trim().toLowerCase();
        list.innerHTML=active.filter(x=>label(x).toLowerCase().includes(q)).map(x=>
          `<button class="study-option" data-update="${x.id}">${esc(label(x))}<small>${x.sources.some(s=>s.paper===seed.id)?'已关联':'关联并编辑'}</small></button>`
        ).join('')||'<p class="empty">未找到匹配的资源</p>';
        $$('[data-update]',list).forEach(b=>b.onclick=()=>editEntry(pick(b.dataset.update),seed));
      };
      find.oninput();find.focus();
    }
    return;
  }

  const filters=studyFilters[prefix]??={};
  const categories=k=>unique(active.map(x=>x.fields[k]));
  for(const k of [genre,aspect])if(!categories(k).includes(filters[k]))filters[k]='';
  heading(evidence?'研究结论与证据库':'科研数据资源库',
    evidence?'按科学问题对照研究结论、证据类型与个人评价':'记录数据版本、样本来源和使用条件',
    `<button id="study-export">${icon('export')}导出 Excel</button><button id="study-create" class="primary">${icon('plus')}${evidence?'添加证据':'新建资源'}</button>`);
  page.innerHTML=`<div class="panel study-filters">
    <input id="study-search" aria-label="检索${name}" type="search" value="${esc(filters.q)}" placeholder="${evidence?'搜索结论、主题、文献或笔记':'搜索名称、组织、文献或数据版本'}">
    <select id="study-genre" aria-label="${labels[genre]}">${options(categories(genre),filters[genre],evidence?'全部主题':'全部数据类型')}</select>
    <select id="study-aspect" aria-label="${labels[aspect]}">${options(categories(aspect),filters[aspect],evidence?'全部评价':'全部祖源')}</select>
    <button class="plain" id="study-reset">重置</button></div>
    <div class="section study-line"><span class="muted" id="study-count"></span><div class="row"><button id="study-drafts" class="plain" hidden></button>
    ${trash.length?`<button class="plain" id="study-removed">已删除 · ${trash.length}</button>`:''}</div></div>
    <section id="study-board"></section>`;
  const board=$('#study-board'), find=$('#study-search'), group=$('#study-genre'), option=$('#study-aspect');
  const exportBtn=$('#study-export');
  let visible=[];
  function updateDrafts(){
    const button=$('#study-drafts');
    if(!button||view!==kind)return;
    const drafts=[];
    try{
      for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
        const item=JSON.parse(localStorage.getItem(key));
        if(item&&(!item.id||!pick(item.id)?.archived))drafts.push({key,item});
      }
    }catch{}
    button.hidden=!drafts.length;
    button.textContent='继续草稿 · '+drafts.length;
    button.onclick=()=>{
      dialog(name+'草稿',drafts.map(({item},i)=>`<button class="study-option" data-draft-number="${i}">${esc(label(item)||item.fields.claim||'未命名'+name)}<small>继续编辑</small></button>`).join(''));
      $$('[data-draft-number]',modal).forEach(b=>b.onclick=()=>{
        const d=drafts[+b.dataset.draftNumber];editEntry(pick(d.item.id),null,d);
      });
    };
  }
  updateDrafts();
  $('#study-create').onclick=()=>editEntry(null,{topic:evidence?group.value:''});
  if(trash.length)$('#study-removed').onclick=()=>{
    dialog('已删除的'+name,trash.map(r=>`<button class="study-option" data-restore-study="${r.id}">${esc(label(r))}<small>恢复</small></button>`).join(''));
    $$('[data-restore-study]',modal).forEach(b=>b.onclick=async()=>{
      const {id,version}=pick(b.dataset.restoreStudy);
      await send('recover',{id,version});modal.close();studyLibrary(kind);toast('已恢复');
    });
  };
  exportBtn.onclick=async()=>{
    exportBtn.disabled=true;
    try{
      const data=await send('export',{ids:visible.map(v=>v.id)}),a=document.createElement('a');
      a.href=URL.createObjectURL(data);a.download=(evidence?'研究结论与证据':'科研数据资源')+'-'+state.today+'.xlsx';
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }finally{exportBtn.disabled=false;}
  };
  $('#study-reset').onclick=()=>{find.value=group.value=option.value='';paint();};
  find.oninput=group.onchange=option.onchange=paint;
  function paint(){
    const q=find.value.trim().toLowerCase();
    Object.assign(filters,{q:find.value,[genre]:group.value,[aspect]:option.value});
    visible=active.filter(r=>(!group.value||r.fields[genre]===group.value)&&(!option.value||r.fields[aspect]===option.value)&&
      (!q||[...Object.values(r.fields),...r.sources.map(s=>[code(s.paper),title(s.paper),record(s.paper)?.title].join(' '))].join(' ').toLowerCase().includes(q)));
    $('#study-count').textContent=evidence?`${unique(visible.map(x=>x.fields.name)).length} 个主题 · ${visible.length} 条证据`:`${visible.length} 项数据资源`;
    exportBtn.disabled=!visible.length;
    if(!visible.length){
      board.innerHTML=active.length?'<div class="panel empty">没有符合条件的条目</div>':
        `<div class="panel methods-empty"><div class="starter-icon">${icon(evidence?'quote':'library')}</div>
          <strong>${evidence?'从一个科学问题开始':'从第一项数据资源开始'}</strong>
          <p>${evidence?'记录支持或反驳观点的证据，也可以从文献详情和知识摘录直接添加。':'把样本信息、数据版本和获取方式放在一起，随时追溯来源文献。'}</p>
          <button id="study-start">${icon('plus')}${evidence?'添加第一条证据':'新建第一项资源'}</button></div>`;
      if(!active.length)$('#study-start').onclick=()=>editEntry();
      return;
    }
    const groups=new Map();
    for(const r of visible){
      const topic=evidence?r.fields.name:'';
      if(!groups.has(topic))groups.set(topic,[]);
      groups.get(topic).push(r);
    }
    function row(r){
      const f=r.fields,keys=evidence?['type','judgment','notes']:['type','ancestry','sample','tissue'];
      const first=evidence?esc(f.claim):esc(f.name)+(f.release?`<small>${esc(f.release)}</small>`:'');
      const refs=r.sources.map(citation).join('');
      return `<tr data-study-row="${r.id}"><td><button class="study-title" data-study-detail="${r.id}">${first}</button></td>
       ${keys.map(k=>`<td>${k==='judgment'&&f[k]?`<span class="method-tag">${esc(f[k])}</span>`:esc(f[k]||'—')}</td>`).join('')}
       <td>${refs||'—'}</td><td><button class="plain" data-study-edit="${r.id}" aria-label="编辑">${icon('edit')}</button></td></tr>`;
    }
    board.innerHTML=Array.from(groups,([topic,rows],i)=>`<section class="study-topic">
     ${evidence?`<div class="row"><h3>${esc(topic)}</h3><button class="plain" data-add-proof="${i}">${icon('plus')}添加证据</button></div>`:''}
     <div class="table-wrap"><table class="study-table ${kind}"><thead><tr>${(evidence?['主要证据','证据类型','我的评价','我的理解','文献来源']:['资源名称','数据类型','祖源','样本量','组织','文献来源']).map(x=>`<th>${x}</th>`).join('')}<th></th></tr></thead>
     <tbody>${rows.map(row).join('')}</tbody></table></div></section>`).join('');
    $$('[data-add-proof]',board).forEach(b=>b.onclick=()=>editEntry(null,{topic:[...groups.keys()][+b.dataset.addProof]}));
    $$('[data-study-edit]',board).forEach(b=>b.onclick=()=>editEntry(pick(b.dataset.studyEdit)));
    $$('[data-study-row]',board).forEach(row=>row.onclick=e=>{
      if(!e.target.closest('button')||e.target.closest('[data-study-detail]'))details(pick(row.dataset.studyRow));
    });
  }
  paint();


  function details(r){
    const references=r.sources.map(src=>{
      const f=files(src.paper).find(x=>x.digest===src.digest);
      return `<section class="study-reference"><div class="row">
        <button class="plain study-paper" data-record="${src.paper}">${code(src.paper)} · ${esc(title(src.paper))}</button>
        ${f?sourceLink({...src,label:fileLabel(f),page:src.page||1}):src.page?`<small>第 ${src.page} 页</small>`:''}
        ${src.digest&&!f?'<small>原 PDF 版本不可用</small>':''}</div>
        ${gallery(src.shots.map(sha=>({sha,field:'image'})),'image')}</section>`;
    }).join('');
    dialog(name+'详情',`<h2 class="paper-title">${esc(r.fields.name)}</h2>
      <dl class="study-values">${order.filter(k=>k!=='name'&&r.fields[k]).map(k=>`<dt>${labels[k]}</dt><dd>${linkedNote(r.fields[k])}</dd>`).join('')}</dl>
      ${references?'<h3>文献来源</h3>'+references:''}
      <div class="section"><button class="plain red" id="study-remove">删除${name}</button>
      <button class="primary" id="study-edit">${icon('edit')}编辑</button></div>`);
    $('#study-edit').onclick=()=>editEntry(r);
    $('#study-remove').onclick=async()=>{
      if(!await ask('删除这条'+name+'？','仅移至本页的「已删除」列表，来源文献及截图都将保留。','确认删除',true))return;
      await send('remove',{id:r.id,version:r.version,confirm:r.id});
      modal.close();studyLibrary(kind);toast('已移至「已删除」');
    };
  }

  function editEntry(original,info={},resume){
    const draftKey=resume?.key||prefix+(original?'edit-'+original.id:'new-'+crypto.randomUUID());
    let saved=resume?.item;
    if(original&&!saved){
      try{saved=JSON.parse(localStorage.getItem(draftKey));}catch{}
    }
    const start=saved||original;
    const f=start?.fields||{name:info?.topic||'',claim:info?.text||record(info?.id)?.findings||''};
    const sources=structuredClone(start?.sources||[]);
    for(const n of [info?.id,info?.other])if(n&&record(n)&&!sources.some(s=>s.paper===+n))sources.push(makeSource(+n,n===info.id?info:{}));
    function field(k){
      const multi=['claim','notes','limits','overlap','summary'].includes(k);
      const wide=multi||['address','path'].includes(k)||(evidence&&k==='name');
      const must=k==='name'||k==='claim';
      const hints={name:evidence?'选择已有主题，或输入新的科学问题':'如 GTEx',claim:'记录原文结果或你的概括',sample:'可按人群分别记录',address:'仅保存地址，不自动访问',path:'仅记录本机路径',notes:evidence?'对这条证据的理解和局限':'记录相关说明'};
      const attrs=`name="${k}" placeholder="${hints[k]||'选填'}" ${must?'required':''}`;
      const suggestions=multi?[]:entries(k);
      const item=multi?`<textarea ${attrs} rows="${k==='claim'?3:2}">${esc(f[k])}</textarea>`:
        `<input ${attrs} value="${esc(f[k])}" ${suggestions.length?`list="study-values-${k}"`:''}>`;
      return `<label class="field ${wide?'study-wide':''}"><span>${labels[k]}${must?' <em>*</em>':''}</span>${item}</label>
        ${suggestions.length?`<datalist id="study-values-${k}">${options(suggestions)}</datalist>`:''}`;
    }
    const more=order.slice(8);
    dialog((original?'编辑':'添加')+name,`<form id="study-form" autocomplete="off">
      <div class="study-fields">${order.slice(0,8).map(field).join('')}</div>
      ${more.length?`<details ${more.some(k=>f[k])?'open':''}><summary>获取方式、本地路径与使用限制</summary><div class="study-fields">${more.map(field).join('')}</div></details>`:''}
      <div class="study-refs"><label class="field">关联文献<input id="study-paper-find" type="search" placeholder="搜索文献编号、标题或 PDF 别名，可关联多篇"></label>
        <div id="study-matches"></div><div id="study-linked"></div></div>
      <div class="error" hidden></div>
      <div class="study-actions"><span id="study-message" class="muted">${saved?'已恢复本机草稿':'仅 * 为必填项'}</span><button type="button" id="study-discard" class="plain">放弃修改</button><button type="submit" class="primary">保存${name}</button></div></form>`,!evidence);
    const form=$('#study-form'),query=$('#study-paper-find'),hits=$('#study-matches'),linked=$('#study-linked');
    const collect=()=>({id:original?.id,version:start?.version,sources,fields:Object.fromEntries(order.map(k=>[k,form.elements.namedItem(k).value]))});
    function cache(){
      $('.error',form).hidden=true;
      try{
        localStorage.setItem(draftKey,JSON.stringify(collect()));
        $('#study-message').textContent='草稿已保存在本机';
        updateDrafts();
      }catch{$('#study-message').textContent='暂存失败，请及时保存';}
    }
    function links(){
      linked.innerHTML=sources.map((src,i)=>{
        const docs=files(src.paper),images=record(src.paper)?.images||[];
        const photos=[...new Set([...images.map(im=>im.sha),...src.shots])];
        return `<section class="study-bound">
          <div class="row"><b>${code(src.paper)}</b><span>${esc(title(src.paper))}</span><button type="button" class="plain" aria-label="取消关联" data-unbind="${i}">${icon('close')}</button></div>
          ${evidence?`<div class="study-page"><select data-doc="${i}" aria-label="选择版本" ${!docs.length?'disabled':''}>
            ${!docs.some(f=>f.digest===src.digest)?`<option value="${esc(src.digest)}">${src.digest?'原 PDF 版本不可用':'未指定 PDF'}</option>`:''}
            ${docs.map(f=>`<option value="${esc(f.digest)}" ${f.digest===src.digest?'selected':''}>${esc(fileLabel(f))}</option>`).join('')}</select>
            <input type="number" data-page-index="${i}" aria-label="PDF 页码" min="1" max="9999999" placeholder="PDF 页码" value="${esc(src.page)}"></div>
            ${photos.length?`<details ${src.shots.length?'open':''}><summary>关联笔记截图 · ${photos.length} 张</summary><div class="study-photos">${photos.map(sha=>{
              const im=images.find(x=>x.sha===sha);
              return `<label><img loading="lazy" src="/api/images/${esc(sha)}" alt="笔记截图"><span><input type="checkbox" data-photo="${i}" value="${esc(sha)}" ${src.shots.includes(sha)?'checked':''}>${im?.page?'第 '+Number(im.page)+' 页':esc(fields[im?.field]||'截图')}</span></label>`;
            }).join('')}</div></details>`:''}`:''}
        </section>`;
      }).join('');
      $$('[data-unbind]',linked).forEach(b=>b.onclick=()=>{sources.splice(+b.dataset.unbind,1);links();cache();});
    }
    function match(){
      const q=query.value.trim().toLowerCase();
      hits.innerHTML=state.records.filter(r=>!sources.some(s=>s.paper===r.id)&&(nameMatches(r,q)||code(r.id).toLowerCase().includes(q))).slice(0,10)
        .map(r=>`<button type="button" class="study-option" data-bind-paper="${r.id}">${code(r.id)} · ${esc(r.alias||r.title)}</button>`).join('')||'<small>没有找到可添加的文献</small>';
      $$('[data-bind-paper]',hits).forEach(b=>b.onclick=()=>{
        sources.push(makeSource(+b.dataset.bindPaper));query.value='';hits.replaceChildren();links();cache();
      });
    }
    links();
    query.onfocus=query.oninput=match;
    query.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==='Enter'){e.preventDefault();$('[data-bind-paper]',hits)?.click();}
      if(e.key==='Escape'&&hits.childElementCount){e.preventDefault();hits.replaceChildren();}
    };
    form.onfocusin=e=>{if(e.target!==query&&!hits.contains(e.target))hits.replaceChildren();};
    form.oninput=e=>{
      const el=e.target;
      if(el===query)return;
      if(el.matches('[data-doc]'))sources[el.dataset.doc].digest=el.value;
      if(el.matches('[data-page-index]'))sources[el.dataset.pageIndex].page=el.value;
      if(el.matches('[data-photo]')){
        const i=+el.dataset.photo,src=sources[i];
        src.shots=$$('input[data-photo="'+i+'"]:checked',linked).map(c=>c.value);
        const img=record(src.paper)?.images.find(x=>x.sha===el.value);
        if(el.checked&&img?.page&&!src.page&&files(src.paper).some(f=>f.digest===img.digest)){
          src.page=img.page;src.digest=img.digest;
          $('[data-page-index="'+i+'"]',linked).value=img.page;
          $('[data-doc="'+i+'"]',linked).value=img.digest;
        }
      }
      cache();
    };
    $('#study-discard').onclick=async()=>{
      if(!await ask('放弃本次修改？','清除本次编辑的本机草稿，已保存的条目保持不变。','放弃修改',true))return;
      localStorage.removeItem(draftKey);modal.close();updateDrafts();
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      if(form.inert)return;
      cache();form.inert=true;
      try{
        await send('save',{item:collect()});
        localStorage.removeItem(draftKey);
        const stillHere=form.isConnected&&modal.open;
        if(stillHere)modal.close();
        if(seed&&stillHere){
          studyFilters[prefix]={};
          go(kind);
        }else if(view===kind){
          const current=studyFilters[prefix]||{};
          if(!original||current.q||current[genre]||current[aspect])studyFilters[prefix]={};
          await studyLibrary(kind);
        }
        toast(name+'已保存');
      }catch(err){
        const warn=$('.error',form);warn.textContent=err.message;warn.hidden=false;
      }finally{form.inert=false;}
    };
  }
}
