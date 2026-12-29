'use strict';
const Organizer=(()=>{
  let data={pins:[],presets:[],synonyms:{},ids:[]},groups=new Map();
  const display=['cover','spacing'];
  const scales=['小','中','大'],spaces=['紧凑','标准','宽松'];
  function choices(k){
    return ['0','1','2'].includes(localStorage.getItem('org.'+k))?localStorage.getItem('org.'+k):'1';
  }
  function update(info){
    data=info;
    groups=new Map();
    const map=new Map();
    for(const [a,b] of Object.entries(info.synonyms)){
      if(!map.has(b))map.set(b,[b]);
      map.get(b).push(a);
    }
    for(const set of map.values())for(const t of set)groups.set(t,set);
    if(info.records?.length){
      const updates=new Map(info.records.map(r=>[r.id,r]));
      state.records=state.records.map(r=>updates.get(r.id)||r);
    }
  }
  async function hydrate(){
    const info=await api('organizer');
    if(info.epoch===state.epoch)update(info);
  }
  function searchTags(r){return Array.from(new Set(tagsOf(r).flatMap(t=>groups.get(t)||[t])));}
  async function submit(op,params){
    const result=await api('organizer',{op,...params,epoch:data.epoch});
    if(result.epoch!==state.epoch)throw new Error('文献库已更新，请刷新。');
    update(result);
  }
  const nameOf=k=>Hierarchy.custom(k)?Hierarchy.name(k):k.startsWith('project:')?state.projects.find(p=>p.id===+k.slice(8))?.name:k==='★'?'我的收藏':k;
  function pins(){
    let nav=$('#org-pins');
    if(!nav){
      nav=document.createElement('nav');nav.id='org-pins';
      $('#projects').before(nav);
    }
    const list=data.pins.filter(nameOf);
    nav.hidden=!list.length;
    nav.innerHTML=list.map(key=>`<button data-org-scope="${esc(key)}" title="${esc(nameOf(key))}" class="${folder===key?'active':''}">${icon('pin')}<span>${esc(nameOf(key))}</span></button>`).join('');
    nav.onclick=e=>{
      const b=e.target.closest('[data-org-scope]');
      if(b)go('library',b.dataset.orgScope);
    };
  }
  function toggleBatch(){
    filters={...filters,syncBatch:filters.syncBatch?'':'1'};
    listPage=0;library();
  }
  function install(controls){
    if(folder&&folder!=='★'&&!folder.startsWith('smart:')){
      const h=$('#heading h1');
      h.insertAdjacentHTML('beforeend',`<button id="org-pin" class="plain">${icon('pin')}</button>`);
      const b=$('#org-pin'),key=folder;
      const refresh=()=>{
        b.title=data.pins.includes(key)?'从侧栏取消固定':'在侧栏固定此项目或分类';
        b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',String(data.pins.includes(key)));
      };
      refresh();
      b.onclick=async()=>{
        b.disabled=true;
        try{await submit(data.pins.includes(key)?'unpin':'pin',{scope:key});refresh();pins();}
        finally{b.disabled=false;}
      };
    }
    const synced=!!filters.syncBatch;
    controls.insertAdjacentHTML('beforeend',`<button class="plain" id="org-open" title="常用筛选、标签与视图" aria-label="常用筛选、标签与视图">${icon('adjust')}</button>`);
    $('#result-count').insertAdjacentHTML('afterend',`<button class="plain" id="org-recent" aria-pressed="${synced}">最近同步</button>`);
    $('#org-open').onclick=()=>tools('presets');
    $('#org-recent').onclick=toggleBatch;
    if(synced){
      $('#filters').insertAdjacentHTML('beforeend','<input type="hidden" name="syncBatch" value="1">');
      const label=data.latest?data.latest.slice(0,16)+' · 最近一次有新增 PDF 的同步，含补充材料所属文献':'升级后暂无新增同步批次，暂按添加时间展示最近 20 篇来自同步目录的文献。';
      $('#filters').insertAdjacentHTML('beforebegin',`<div class="org-recent-note">${icon('sync')}<span>${esc(label)}</span><button class="plain" id="org-exit">取消筛选</button></div>`);
      $('#org-exit').onclick=toggleBatch;
    }
  }
  function apply(host){
    for(const k of display)host.dataset[k]=choices(k);
    if(!filters.syncBatch)return;
    const recent=new Set(data.latest?data.ids:state.records.filter(r=>state.folders.roots.some(x=>r.origins.includes(x.path))).slice(0,20).map(r=>r.id));
    shown=shown.filter(r=>recent.has(r.id));
  }
  function tools(tab){
    const names={presets:'常用筛选',tags:'标签管理',layout:'视图设置'};
    dialog('文献整理',`<div class="org-tabs">${Object.entries(names).map(([k,v])=>`<button class="plain" data-org-tab="${k}" aria-pressed="${tab===k}">${v}</button>`).join('')}</div><section id="org-body"></section>`);
    for(const b of $$('[data-org-tab]'))b.onclick=()=>tools(b.dataset.orgTab);
    const box=$('#org-body');
    if(tab==='presets')presets(box);
    else if(tab==='tags')tagEditor(box);
    else layout(box);
  }
  function layout(box){
    const group=(k,title,values)=>`<div class="org-layout"><b>${title}</b><div>${values.map((v,i)=>`<button class="plain" data-org-size="${k}" data-size="${i}" aria-pressed="${choices(k)===String(i)}">${v}</button>`).join('')}</div></div>`;
    box.innerHTML=group('cover','封面大小',scales)+group('spacing','显示密度',spaces)+
      '<p>封面大小应用于封面视图。三种密度同时调整行距、别名和标题排版。紧凑列表每页显示 50 篇。设置保存在本机窗口。</p>';
    box.onclick=e=>{
      const b=e.target.closest('[data-org-size]');if(!b)return;
      localStorage.setItem('org.'+b.dataset.orgSize,b.dataset.size);
      results();layout(box);
    };
  }
  const description=(f,s,k)=>[nameOf(s)||views[k],...Object.entries(f).filter(([,v])=>v).map(([name,v])=>name==='syncBatch'?'最近同步':v)].join(' · ');
  function presets(box){
    const values={view,scope:folder,filters:{...filters}};
    box.innerHTML=`<p>当前范围　${esc(description(filters,folder,view))}</p>
      <form id="org-save-form"><input id="org-preset-name" maxlength="64" placeholder="给当前筛选命名" required><button id="org-save" class="primary">保存筛选</button></form>
      <div class="error"></div><div class="org-list">${data.presets.map(p=>`<div>
      <button class="plain org-name" data-org-preset="${p.id}"><b>${esc(p.name)}</b><small>${esc(description(p.filters,p.scope,p.view))}</small></button>
      <button class="plain" data-org-delete="${p.id}" title="删除常用筛选">${icon('close')}</button></div>`).join('')||'<p>保存项目、分类与检索条件，后续自动匹配新加入的文献。</p>'}</div>`;
    if(data.pins.length)box.insertAdjacentHTML('beforeend',`<b>固定在侧栏</b><div class="org-list">${data.pins.map(k=>`<div><span>${esc(nameOf(k)||'项目已删除')}</span><button class="plain" data-org-unpin="${esc(k)}">取消固定</button></div>`).join('')}</div>`);
    $('#org-save-form',box).onsubmit=async e=>{
      e.preventDefault();const b=$('#org-save',box);b.disabled=true;
      try{await submit('preset',{...values,name:$('#org-preset-name',box).value});presets(box);}
      catch(err){$('.error',box).textContent=err.message;}finally{b.disabled=false;}
    };
    box.onclick=async e=>{
      const d=e.target.closest('button')?.dataset;if(!d)return;
      if(d.orgPreset){
        const p=data.presets.find(x=>x.id===+d.orgPreset);
        if(p.scope&&!nameOf(p.scope)){toast('该项目已删除。');return;}
        modal.close();folder=p.scope;view=p.view;filters={...p.filters};listPage=0;render();
      }
      if(d.orgDelete&&await ask('删除常用筛选？','保留文献与笔记。','删除',true)){
        await submit('remove',{id:+d.orgDelete});presets(box);
      }
      if(d.orgUnpin){
        await submit('unpin',{scope:d.orgUnpin});pins();presets(box);
        if(folder===d.orgUnpin&&$('#org-pin')){
          const b=$('#org-pin');b.title='在侧栏固定此项目或分类';b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed','false');
        }
      }
    };
  }
  const disabled=r=>hasDraft(r.id)||dirty.has(String(r.id));
  function aliases(rows){
    const available=rows.filter(r=>!disabled(r));
    if(!available.length)return toast('所选文献均有未提交的草稿，请先保存。');
    dialog('批量修改别名',`<section id="org-aliases">
      <p>编辑显示名称，留空时恢复原 PDF 文件名或标题。默认仅改显示名称。选择原件后，将在同一目录内同步改名，正式标题与托管副本不变。${rows.length>available.length?`已跳过 ${rows.length-available.length} 篇有草稿的文献。`:''}</p>
      <div class="org-fields"><input id="org-find" placeholder="查找文本"><input id="org-replace" placeholder="替换为"><button id="org-replace-all">替换输入框内容</button></div>
      <div class="org-list">${available.map(r=>`<label><span><b>${code(r.id)}</b> ${esc(r.title)}</span>
       <input data-org-alias="${r.id}" maxlength="300" value="${esc(r.nickname)}" placeholder="${esc(r.original_names||r.title)}"></label>${StudioUI.fileOption(r)} `).join('')}</div>
       <div class="org-preview" hidden></div><div class="error"></div>
       <div class="actions"><button id="org-cancel">返回编辑</button><button id="org-preview" class="primary">预览修改</button><button id="org-apply" class="primary">确认修改</button></div>
      </section>`,true);
    const root=$('#org-aliases'),error=$('.error',root),preview=$('.org-preview',root);
    const inputs=$$('[data-org-alias]',root);
    for(const b of $$('[data-from-name]',root))b.onclick=()=>{
      const id=b.dataset.fromName,field=$('[data-source-rename="'+id+'"]',root);
      $('[data-org-alias="'+id+'"]',root).value=(field.value||field.options[1].value).split(/[\\/]/).pop().replace(/\.pdf$/i,'');
    };
    let updates=[],plan=[],items=[];
    function review(yes){
      error.textContent='';preview.hidden=!yes;
      for(const e of $$('.org-list,.org-fields,#org-preview',root))e.hidden=yes;
      for(const e of $$('#org-cancel,#org-apply',root))e.hidden=!yes;
    }
    review(false);
    $('#org-replace-all').onclick=()=>{
      const q=$('#org-find').value,to=$('#org-replace').value;
      if(!q){error.textContent='请填写要替换的文本。';return;}
      let count=0;
      inputs.forEach((el,i)=>{
        const from=el.value||available[i].original_names;
        if(from.includes(q)){el.value=from.split(q).join(to);count++;}
      });
      error.textContent=count?'':'未找到该文本。';
    };
    $('#org-cancel').onclick=()=>review(false);
    $('#org-preview').onclick=async()=>{
      updates=inputs.map((el,i)=>({r:available[i],name:el.value.trim(),path:$('[data-source-rename="'+available[i].id+'"]',root)?.value||''})).filter(o=>o.name!==o.r.nickname||o.path);
      items=updates.map(({r,name,path})=>({id:r.id,version:r.version,nickname:name,path}));
      if(!updates.length){error.textContent='请先修改至少一个别名。';return;}
      if(updates.some(o=>o.name.length>300)){error.textContent='每个别名最多 300 字。';return;}
      preview.innerHTML=updates.map(({r,name})=>`<div><b>${code(r.id)}</b><span>${esc(r.alias||r.title)}</span>→<strong>${esc(name||r.original_names||r.title)}</strong></div>`).join('');
      plan=[];
      if(items.some(x=>x.path)){
        root.inert=true;
        try{
          plan=(await StudioUI.send('preview',{items})).plan;
          for(const [a,b] of plan)preview.insertAdjacentHTML('beforeend',`<p class="su-rename">原始 PDF<br>${esc(a)}<br>→ ${esc(b)}</p>`);
        }catch(e){error.textContent=e.message;return;}finally{root.inert=false;}
      }
      review(true);
    };
    $('#org-apply').onclick=async()=>{
      if(!updates.length||!await ask('确认修改 '+updates.length+' 篇文献的别名？',plan.length?'将同时修改 '+plan.length+' 个原始 PDF 的文件名。外部软件中的旧路径可能失效。':'只修改当前预览中的显示名称。',plan.length?'确认重命名原件':'确认修改',!!plan.length))return;
      root.inert=true;
      try{
        if(plan.length)update(await StudioUI.send('rename',{confirm:true,items,plan}));
        else await submit('alias',{confirm:true,items});
        modal.close();library();draftNav();toast('已修改 '+updates.length+' 篇文献的别名');
      }catch(err){error.textContent=err.message;}finally{root.inert=false;}
    };
  }
  function tagEditor(box){
    function regular(t){return !pubName(t)&&t!=='学位论文';}
    const available=unique(state.records.flatMap(tagsOf).filter(regular));
    box.innerHTML=`<p>同义词在总表和分类检索中一起匹配。合并会替换原有标签，并保留同义词关系。</p>
      <form id="org-tags">
       <label class="field">原标签或同义词<input name="labels" placeholder="一个或多个，逗号分隔" maxlength="2000" required list="org-known"></label>
       <label class="field">统一标签<input name="target" placeholder="保留的标签名" maxlength="120" required list="org-known"></label>
       <datalist id="org-known">${options(available)}</datalist>
       <div class="org-tag-matches"></div>
       <div class="actions"><button name="op" value="merge">合并标签</button><button name="op" value="synonym" class="primary">仅关联同义词</button></div>
      </form><div class="error"></div>
      <div class="org-list">${Object.entries(data.synonyms).map(([a,b])=>`<div><span>${esc(a)} → ${esc(b)}</span><button class="plain" data-org-unlink="${esc(a)}">解除</button></div>`).join('')}</div>`;
    const form=$('#org-tags',box),field=form.elements,err=$('.error',box),summary=$('.org-tag-matches',box);
    let rows=[];
    form.oninput=()=>{
      err.textContent='';
      const old=field.labels.value.split(/[,，、;；]/).map(x=>x.trim()).filter(Boolean);
      rows=state.records.filter(r=>tagsOf(r).some(t=>old.includes(t)));
      summary.textContent=old.length?`匹配 ${rows.length} 篇 · ${rows.slice(0,8).map(r=>code(r.id)).join('、')}${rows.length>8?'…':''}`:'';
    };
    form.onsubmit=async e=>{
      e.preventDefault();form.oninput();
      const op=e.submitter?.value||'synonym',merge=op==='merge';
      const labels=field.labels.value.trim(),target=field.target.value.trim();
      if(merge&&rows.some(disabled)){err.textContent='匹配文献中有未提交草稿，请先保存或仅关联同义词。';return;}
      if(!await ask(merge?'确认合并 '+rows.length+' 篇的标签？':'保存同义词关系？',labels+' → '+target+(merge?'。仅修改标签，保留原文和笔记。':'。保留原有标签。'),merge?'确认合并':'保存'))return;
      form.inert=true;
      try{
        await submit(op,{confirm:true,labels,target,items:merge?rows.map(r=>({id:r.id,version:r.version})):[]});
        if(merge&&filters.tag&&labels.split(/[,，、;；]/).some(t=>t.trim()===filters.tag))filters.tag=target;
        library();folders();tagEditor(box);toast(merge?'标签已合并':'已关联同义词');
      }catch(error){err.textContent=error.message;}finally{form.inert=false;}
    };
    for(const b of $$('[data-org-unlink]',box))b.onclick=async()=>{
      const label=b.dataset.orgUnlink;
      if(!await ask('解除同义词关系？','不会撤销先前已合并的标签。','解除'))return;
      await submit('unlink',{label,target:data.synonyms[label]});library();tagEditor(box);
    };
  }
  return {hydrate,searchTags,pins,apply,install,aliases};
})();
