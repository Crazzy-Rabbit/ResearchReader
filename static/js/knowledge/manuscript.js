'use strict';
async function showManuscript(){await manuscriptDesk();}
async function addToManuscript(clip){await manuscriptDesk(clip);}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-to-paper]');
  if(b) addToManuscript({id:+b.dataset.toPaper});
});

async function manuscriptDesk(seed=null){
  const epoch=state.epoch,initial=modal.open?modal.firstElementChild:null;
  const key='workbench.'+epoch+'.';
  const scope=typeof folder==='string'&&folder.startsWith('project:')?+folder.slice(8):null;
  const byId=id=>state.projects.find(p=>p.id===Number(id));
  let project=byId(scope)||byId(record(seed?.id)?.projects[0])||byId(localStorage.getItem(key+'project'))||state.projects[0];
  let model,section,tree,sheet,projectBox;
  const path=()=> 'manuscript/'+project.id;
  const target=()=>model.outline.find(s=>s.id===section);
  const chapter=id=>model.outline.find(s=>s.id===id);
  const total=()=>model.outline.reduce((n,s)=>n+s.cards.length,0);
  const projectList=()=>state.projects.map(p=>`<option value="${p.id}" ${p===project?'selected':''}>${esc(p.name)}</option>`).join('');
  const trail=s=>s.parent?[...trail(chapter(s.parent)),s.title]:[s.title];
  const sectionList=(active,except=[])=>model.outline.filter(s=>!except.includes(s.id)).map(s=>`<option value="${s.id}" ${s.id===active?'selected':''}>${esc(trail(s).join(' / '))}</option>`).join('');
  const uid=()=>crypto.randomUUID();
  const draftKey=id=>key+project.id+'.draft.'+id;
  const send=(op,body,blob=false)=>api(path(),{epoch,rev:model.rev,op,...body},blob);
  async function loadProject(){
    model=await api(path());
    section=localStorage.getItem(key+project.id+'.section');
    if(!target())section=model.outline[0].id;
  }
  function remember(){
    localStorage.setItem(key+'project',project.id);
    localStorage.setItem(key+project.id+'.section',section);
  }
  await loadProject();
  if(state.epoch!==epoch||(seed?initial&&(!modal.open||initial!==modal.firstElementChild):view!=='manuscript'))return;
  if(seed){await picker();return;}
  heading('论文写作素材','按项目整理章节、笔记与参考文献',
    `<select id="ms-project" aria-label="科研项目">${projectList()}</select><button id="ms-refs">${icon('doc')}Word 引用</button><button id="ms-export">${icon('export')}导出文稿</button>`);
  page.innerHTML=`<div class="ms-layout">
    <section class="ms-outline panel"><div class="ms-outline-top"><b>章节目录</b><button id="ms-new-chapter" class="plain" title="新建章节" aria-label="新建章节">${icon('plus')}</button></div>
      <div id="ms-tree"></div><div class="ms-total"></div>
    </section><section id="ms-page"></section></div>`;
  tree=$('#ms-tree');sheet=$('#ms-page');projectBox=$('#ms-project');
  projectBox.onchange=async()=>{
    const previous=project;
    projectBox.disabled=true;
    try{
      project=byId(projectBox.value);await loadProject();
      if(tree.isConnected)paint();
    }catch(err){project=previous;projectBox.value=previous.id;throw err;}
    finally{projectBox.disabled=false;}
  };
  $('#ms-new-chapter').onclick=()=>editSection(true);
  $('#ms-refs').onclick=()=>WordRefs.open(project.id,model.outline);
  $('#ms-export').onclick=publish;
  paint();

  async function commit(change,focus=section,message='已保存'){
    const outline=structuredClone(model.outline),node=outline.find(s=>s.id===section);
    change(outline,node);
    const current=modal.open?modal.firstElementChild:null;
    const host=modal.open?modal:page;
    host.inert=true;
    try{
      model=await send('save',{outline});
      section=focus;remember();
      if(current&&modal.firstElementChild===current)modal.close();
      if(seed)go('manuscript');
      else if(tree?.isConnected)paint();
      toast(message);
    }finally{host.inert=false;}
  }
  function paint(){
    remember();
    const sec=target(),all=model.outline;
    $('#ms-export').disabled=!total();
    tree.innerHTML=all.map(s=>`<button data-section-key="${s.id}" class="${s===sec?'selected':s.parent?'ms-sub':''}" style="padding-left:${10+13*(trail(s).length-1)}px" title="${esc(trail(s).join(' / '))}">
      <span>${esc(s.title)}</span><small>${s.cards.length||''}</small></button>`).join('');
    for(const b of $$('[data-section-key]',tree))b.onclick=()=>{section=b.dataset.sectionKey;paint();};
    $('.ms-total').textContent=all.length+' 个章节　·　'+total()+' 份素材';
    const siblings=all.filter(x=>x.parent===sec.parent);
    const index=siblings.indexOf(sec);
    let draft=false;
    try{draft=!!localStorage.getItem(draftKey('new.'+section));}catch{}
    sheet.innerHTML=`<div class="ms-heading panel">
      <div class="ms-path">${esc(trail(sec).slice(0,-1).join(' / ')||project.name)}</div>
      <div class="ms-line"><h2>${esc(sec.title)}</h2><button id="ms-edit-section" class="plain" title="编辑章节">${icon('edit')}编辑章节</button></div>
      <div class="ms-line ms-tools"><button id="ms-add" class="primary">${icon('plus')}添加素材</button><button id="ms-compose">${icon('edit')}${draft?'继续草稿':'写段落'}</button>
        <div class="ms-sort"><button class="plain" data-section-step="-1" title="上移章节" ${index===0?'disabled':''}>↑</button>
        <button class="plain" data-section-step="1" title="下移章节" ${index===siblings.length-1?'disabled':''}>↓</button></div>
      </div></div>
      <div id="ms-cards">${sec.cards.map(material).join('')||
       `<div class="ms-empty panel"><div class="starter-icon">${icon('journal')}</div><h3>将已有内容放进这一节</h3>
       <p>可选取笔记、证据、图表或参考文献，也可以直接写段落。</p></div>`}</div>`;
    $('#ms-add').onclick=()=>picker();
    $('#ms-compose').onclick=()=>editCard();
    $('#ms-edit-section').onclick=()=>editSection(false);
    for(const b of $$('[data-section-step]',sheet))b.onclick=()=>{
      const other=siblings[index+Number(b.dataset.sectionStep)];
      commit(rows=>{
        const a=rows.findIndex(s=>s.id===section),b=rows.findIndex(s=>s.id===other.id);
        [rows[a],rows[b]]=[rows[b],rows[a]];
      });
    };
    for(const el of $$('[data-ms-card]',sheet)){
      const i=Number(el.dataset.msCard);
      for(const b of $$('[data-proof]',el)){
        b.onclick=()=>{
          const j=+b.dataset.proof;
          const card=sec.cards[i],ref=card.refs[j];
          Trace.view(ref,async updated=>commit((_,s)=>{s.cards[i].refs[j]=updated;},section,'原文位置已保存'),card);
        };
      }
      $('[data-ms-edit]',el).onclick=()=>editCard(sec.cards[i]);
      for(const b of $$('[data-move-card]',el))b.onclick=()=>commit((_,s)=>{
        const j=i+Number(b.dataset.moveCard);
        [s.cards[i],s.cards[j]]=[s.cards[j],s.cards[i]];
      });
    }
  }
  function material(card,i){
    const cites=card.refs.map((o,j)=>{
      const r=record(o.paper);
      if(!r)return `<small>${code(o.paper)} · 回收站</small>`;
      return Trace.row(o,j);
    }).join('');
    const images=card.images.map(im=>`<button class="ms-thumb" data-zoom="${esc(im.sha)}"><img src="/api/images/${esc(im.sha)}" loading="lazy" alt="${esc(im.label||'素材图片')}"></button>`).join('');
    return `<article class="ms-card panel" data-ms-card="${i}">
      <div class="ms-line"><small class="ms-badge">${esc(card.kind)}</small><div class="ms-sort">
      <button data-move-card="-1" title="上移" class="plain" ${!i?'disabled':''}>↑</button>
      <button data-move-card="1" title="下移" class="plain" ${i===target().cards.length-1?'disabled':''}>↓</button>
      <button class="plain" data-ms-edit title="编辑、移至其他章节或移除">${icon('edit')}编辑</button></div></div>
      ${card.title?`<h3>${esc(card.title)}</h3>`:''}
      ${card.text?`<div class="ms-text">${Writing.read(card.text,card.rich)}</div>`:''}
      ${images?`<div class="row ms-images">${images}</div>`:''}
      ${cites?`<div class="ms-line ms-references">${cites}</div>`:''}
    </article>`;
  }
  function editSection(isNew){
    const sec=target(),exclude=isNew?[]:[sec.id];
    if(!isNew)for(const s of model.outline)if(exclude.includes(s.parent))exclude.push(s.id);
    const removable=!isNew&&exclude.length===1&&!sec.cards.length&&model.outline.length>1&&!localStorage.getItem(draftKey('new.'+sec.id));
    dialog(isNew?'新建章节':'编辑章节',`<form id="ms-section-form" class="ms-form">
      <label class="field">章节名称<input name="title" value="${isNew?'':esc(sec.title)}" required maxlength="200" autofocus></label>
      <label class="field">所属章节<select name="parent"><option value="">顶级章节</option>${sectionList(isNew?'':sec.parent,exclude)}</select></label>
      <div class="error" hidden></div>
      <div class="ms-line">${removable?'<button type="button" class="plain red" id="ms-remove-section">删除空章节</button>':isNew?'':'<small>仅可删除没有素材、草稿或子章节的空章节。</small>'}
      <button class="primary" type="submit">保存章节</button></div></form>`);
    const form=$('#ms-section-form');
    form.onsubmit=async e=>{
      e.preventDefault();
      const title=form.elements.title.value.trim(),parent=form.elements.parent.value,id=isNew?uid():section;
      await commit((rows,node)=>{
        if(isNew)rows.push({id,parent,title,cards:[]});
        else Object.assign(node,{parent,title});
      },id);
    };
    if(removable)$('#ms-remove-section').onclick=async()=>{
      if(await ask('删除空章节？',sec.title,'删除',true)){
        const next=sec.parent||model.outline.find(s=>s.id!==section).id;
        await commit((rows,node)=>rows.splice(rows.indexOf(node),1),next,'已删除空章节');
      }
    };
  }
  function editCard(original){
    const key=draftKey(original?.id||'new.'+section);
    let local;
    try{local=JSON.parse(localStorage.getItem(key));}catch{}
    const src=local?.card||original||{id:uid(),kind:'段落',refs:[],images:[],title:'',text:'',rich:[]};
    const images=src.images.slice(),refs=src.refs.slice();
    dialog(original?'编辑写作素材':'写段落',`<form id="ms-edit-form" class="ms-form">
      <div class="ms-form-row"><label class="field">所属章节<select name="dest">${sectionList(chapter(local?.dest)?local.dest:section)}</select></label>
      <label class="field">小标题<input name="title" placeholder="选填" value="${esc(src.title)}"></label></div>
      <div class="field">正文<textarea name="content" placeholder="写下段落，按 Alt + M 插入公式">${esc(src.text)}</textarea></div>
      <div id="ms-thumbs"></div>
      <details id="ms-cite-tools"><summary>引用文献</summary><div id="ms-cited"></div>
        <input type="search" id="ms-cite-search" placeholder="输入文献编号、标题或别名" aria-label="查找引用文献">
        <div id="ms-cite-matches"></div>
      </details>
      <div class="error" hidden></div>
      <div class="ms-line">${original?'<button type="button" class="plain red" id="ms-remove">移除素材</button>':''}
        <button type="button" class="plain" id="ms-discard" ${local?'':'hidden'}>放弃草稿</button><small id="ms-hint">${local?'已恢复本机草稿':'仅修改工作台副本'}</small><button type="submit" class="primary">保存素材</button>
      </div></form>`,true);
    const form=$('#ms-edit-form'),body=form.elements.content;
    Writing.attach(body,src.rich,'素材正文');
    const values=()=>({dest:form.elements.dest.value,card:{...src,title:form.elements.title.value.trim(),text:body.value,rich:body.getRich(),images,refs}});
    const discard=$('#ms-discard');
    discard.onclick=async()=>{
      if(await ask('放弃未保存的修改？','这份草稿会从当前浏览器中清除，已保存的素材和来源笔记不受影响。','放弃草稿',true)){
        localStorage.removeItem(key);modal.close();paint();
      }
    };
    const cache=()=>{
      try{
        localStorage.setItem(key,JSON.stringify(values()));discard.hidden=false;
        $('#ms-hint').textContent='草稿已暂存于本机浏览器';
        if(!original)$('#ms-compose').lastChild.textContent='继续草稿';
      }
      catch{$('#ms-hint').textContent='暂存失败，请及时保存';}
    };
    body.oninput=cache;form.oninput=cache;
    function thumbs(){
      $('#ms-thumbs').innerHTML=images.map((x,i)=>`<button type="button" class="ms-thumb" data-trim="${i}" title="从此素材移除图片"><img src="/api/images/${esc(x.sha)}" alt="截图">×</button>`).join('');
      for(const b of $$('[data-trim]',form))b.onclick=()=>{images.splice(+b.dataset.trim,1);thumbs();cache();};
    }
    thumbs();
    const citeSearch=$('#ms-cite-search');
    const nameOf=o=>{
      const r=record(o.paper);
      return code(o.paper)+(o.page?' · 第 '+o.page+' 页':'')+'　'+(r?.alias||r?.title||'回收站');
    };
    function findCites(){
      const q=citeSearch.value.toLowerCase().trim(),list=$('#ms-cite-matches');
      const matches=state.records.filter(r=>!refs.some(o=>o.paper===r.id)&&
        [code(r.id),r.alias,r.title,r.journal].join(' ').toLowerCase().includes(q)).slice(0,8);
      list.innerHTML=matches.map(r=>`<button type="button" class="plain" data-ms-cite="${r.id}" title="${esc(r.title)}">＋ ${esc(nameOf({paper:r.id}))}</button>`).join('')||'<small>没有可添加的文献</small>';
      for(const b of $$('[data-ms-cite]',list))b.onclick=()=>{
        refs.push({paper:+b.dataset.msCite,page:0,digest:''});citeSearch.value='';cites();cache();
      };
    }
    function cites(){
      $('#ms-cite-tools summary').textContent='引用文献'+(refs.length?'（'+refs.length+'）':'');
      const list=$('#ms-cited');
      list.innerHTML=refs.map((o,i)=>`<div><span>${esc(nameOf(o))}</span>${record(o.paper)?.pdf?`<button type="button" class="plain" data-anchor="${i}">${o.page?'核对原文':'关联原文'}</button>${o.page?`<button type="button" class="plain" data-extra-anchor="${i}" title="同一文献添加另一处原文">＋</button>`:''}`:''}<button type="button" class="plain" data-uncite="${i}" title="取消此引用" aria-label="取消引用 ${code(o.paper)}">×</button></div>`).join('');
      for(const b of $$('[data-anchor]',list))b.onclick=()=>{
        const j=+b.dataset.anchor;
        Trace.view(refs[j],updated=>{refs[j]=updated;cites();cache();},values().card,true);
      };
      for(const b of $$('[data-extra-anchor]',list))b.onclick=()=>{
        const i=+b.dataset.extraAnchor;
        Trace.view({paper:refs[i].paper,digest:refs[i].digest,page:refs[i].page},updated=>{refs.splice(i+1,0,updated);cites();cache();},values().card,true);
      };
      for(const b of $$('[data-uncite]',list))b.onclick=()=>{refs.splice(+b.dataset.uncite,1);cites();cache();};
      findCites();
    }
    citeSearch.oninput=e=>{e.stopPropagation();findCites();};
    citeSearch.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
    cites();
    form.onkeydown=e=>{
      if(!e.isComposing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
        e.preventDefault();e.stopPropagation();if(!modal.inert)form.requestSubmit();
      }
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      const {dest,card}=values();
      await commit((rows,node)=>{
        if(original&&dest===section)node.cards[node.cards.findIndex(x=>x.id===card.id)]=card;
        else{
          if(original)node.cards=node.cards.filter(x=>x.id!==card.id);
          rows.find(s=>s.id===dest).cards.push(card);
        }
      },dest);
      localStorage.removeItem(key);
      if(!original&&sheet.isConnected)paint();
    };
    if(original)$('#ms-remove').onclick=async()=>{
      if(await ask('从本节移除素材？','只移除工作台中的副本，来源文献和笔记仍保留。','移除',true)){
        await commit((_,node)=>node.cards=node.cards.filter(x=>x.id!==original.id),section,'已移除');
        localStorage.removeItem(key);
      }
    };
  }
  async function picker(){
    const [facts,figs,excerpts]=await Promise.all([api('collections/evidence'),api('figures'),api('excerpts')]);
    if(state.epoch!==epoch||(seed?initial&&(!modal.open||initial!==modal.firstElementChild):view!=='manuscript'||!tree?.isConnected))return;
    const materials=[];
    const byPaper=new Map(state.records.map(r=>[r.id,r]));
    const ref=Trace.ref;
    function add(kind,title,text,refs,images=[],rich=[]){
      if(refs.length&&['笔记','摘录'].includes(kind)){
        refs=Trace.enrich(refs,text||'',images);
      }
      materials.push({kind,title:title||'',text:text||'',refs,images,rich:rich||[]});
    }
    if(seed?.text||seed?.sha){
      const refs=[ref(seed.id,seed)];
      if(seed.other&&seed.other!==seed.id)refs.push(ref(seed.other));
      add(seed.sha?'图表':'摘录',seed.label||seed.kind||'摘录',seed.text||'',refs,seed.sha?[{sha:seed.sha,page:seed.page||0,label:seed.label||''}]:[],seed.rich);
    }
    for(const r of state.records){
      for(const field of notes){
        const images=r.images.filter(im=>im.field===field);
        if(r[field]||images.length)add('笔记',fields[field],r[field]||'',[ref(r.id)],images,r.rich_notes?.[field]);
      }
      for(const variant of Object.values(paperVariants)){
        for(const [k,label] of Object.entries(variant.keys)){
          const text=r.template?.fields?.[k];
          if(text)add('笔记',label,text,[ref(r.id)],[],r.rich_notes?.['t:'+k]);
        }
      }
    }
    for(const r of state.records){
      for(const field of notes){
        for(const match of (r[field]||'').matchAll(/([^\n]*?)〔L(\d+) · (正文|补充材料|其他版本) · 第 (\d+) 页(?: · 刊页 [^〕\n]+)?〕/g)){
          const file=[r,...r.files].find(f=>f.id===+match[2]);
          if(match[1].trim())add('摘录',fields[field],match[1].trim(),[ref(r.id,{page:+match[4],digest:file?.digest,quote:match[1].trim()})]);
        }
      }
    }
    for(const x of excerpts.pairs){
      if(byPaper.has(x.a)&&byPaper.has(x.b))add('笔记',x.a===x.b?'正文与附件对照笔记':'双篇对比笔记',x.note,[...new Set([x.a,x.b])].map(id=>ref(id)),[],x.rich);
    }
    for(const x of excerpts.marks){
      if(byPaper.has(x.paper)&&(x.quote||x.note))add('批注',x.edition_name||x.kind||'PDF 批注',[x.quote,x.note].filter(Boolean).join('\n'),[ref(x.paper,x)]);
    }
    for(const x of facts.items.filter(x=>!x.archived)){
      const f=x.fields;
      add('证据',f.name,[f.claim,[f.type,f.judgment].filter(Boolean).join(' · '),f.notes].filter(Boolean).join('\n'),
        x.sources.map(o=>ref(o.paper,o)),x.sources.flatMap(o=>o.shots.map(sha=>({sha,page:o.page||0,label:'证据截图'}))));
    }
    for(const x of figs)add('图表',x.title||x.kind,x.note,[ref(x.paper,x)],[{sha:x.sha,page:x.page,label:x.kind}]);
    for(const r of state.records){
      for(const im of r.images)add('截图',fields[im.field]||'笔记截图','',[ref(r.id,im)],[im]);
      add('参考文献',r.title,r.journal,[ref(r.id)]);
    }
    if(seed&&!seed.text&&!seed.sha)materials.sort((a,b)=>Number(b.kind==='参考文献')-Number(a.kind==='参考文献'));
    const kinds=unique(materials.map(m=>m.kind));
    const chosen=new Set(seed?.text||seed?.sha?[0]:[]);
    dialog('添加写作素材',`<form id="ms-add-form" class="ms-form">
      <div class="ms-form-row"><label class="field">科研项目<select id="ms-dest-project" ${seed?'':'disabled'}>${projectList()}</select></label>
      <label class="field">放入章节<select id="ms-destination">${sectionList(section)}</select></label></div>
      <div class="ms-filters"><input id="ms-search" type="search" placeholder="搜索编号、标题、别名或内容"><select id="ms-type">${options(kinds,'','全部类型')}</select>
      <select id="ms-scope">${seed?'<option value="seed">当前文献</option>':''}<option value="all">全库</option><option value="project">本项目</option></select></div>
      <div id="ms-choices"></div><div class="error" hidden></div>
      <div class="ms-line"><span id="ms-count" class="muted"></span><small>保留副本及来源，编辑不会改动原笔记</small><button class="primary" type="submit">加入章节</button></div>
      </form>`,true);
    const form=$('#ms-add-form'),dest=$('#ms-destination'),list=$('#ms-choices');
    function count(){$('#ms-count').textContent='已选 '+chosen.size+' 项';$('[type=submit]',form).disabled=!chosen.size;}
    const line=(m,i)=>{
      const names=m.refs.map(o=>code(o.paper)+' · '+(byPaper.get(o.paper)?.alias||byPaper.get(o.paper)?.title||'回收站')).join('　');
      return `<label class="ms-option"><input type="checkbox" data-ms-select="${i}" ${chosen.has(i)?'checked':''}>
       <span><b>${esc(m.kind)}</b>${esc(m.title)}<small>${esc(m.text.slice(0,165))}</small><small>${esc(names)}</small></span>
       ${m.images.length?`<img loading="lazy" src="/api/images/${esc(m.images[0].sha)}" alt="${m.images.length} 张截图">`:''}</label>`;
    };
    function filter(){
      const q=$('#ms-search').value.trim().toLowerCase(),kind=$('#ms-type').value,source=$('#ms-scope').value;
      const indices=[];
      materials.forEach((m,i)=>{
        if(kind&&kind!==m.kind)return;
        if(source==='seed'&&!m.refs.some(o=>o.paper===+seed.id))return;
        if(source==='project'&&!m.refs.some(o=>byPaper.get(o.paper)?.projects.includes(project.id)))return;
        if(q&&![m.title,m.text,...m.refs.flatMap(o=>[code(o.paper),byPaper.get(o.paper)?.title,byPaper.get(o.paper)?.alias])].join(' ').toLowerCase().includes(q))return;
        indices.push(i);
      });
      list.innerHTML=indices.length?'':'<p class="empty">没有匹配的素材</p>';
      let shown=0;
      function more(){
        $('#ms-more',list)?.remove();
        const batch=indices.slice(shown,shown+80);
        list.insertAdjacentHTML('beforeend',batch.map(i=>line(materials[i],i)).join(''));
        shown+=batch.length;
        if(shown<indices.length){
          list.insertAdjacentHTML('beforeend','<button id="ms-more" type="button" class="plain">继续显示其余 '+(indices.length-shown)+' 项</button>');
          $('#ms-more',list).onclick=more;
        }
      }
      more();list.scrollTop=0;count();
    }
    $('#ms-dest-project').onchange=async e=>{
      const previous=project;
      form.inert=true;
      try{
        project=byId(e.target.value);await loadProject();
        if(form.isConnected){dest.innerHTML=sectionList(section);filter();}
      }catch(err){project=previous;e.target.value=previous.id;throw err;}
      finally{form.inert=false;}
    };
    list.onchange=e=>{const n=+e.target.dataset.msSelect;e.target.checked?chosen.add(n):chosen.delete(n);count();};
    for(const input of $$('.ms-filters>*',form))input.oninput=filter;
    filter();
    form.onsubmit=async e=>{
      e.preventDefault();
      if(!chosen.size||form.inert)return;
      const cards=[...chosen].map(i=>({...materials[i],id:uid()}));
      await commit(rows=>rows.find(s=>s.id===dest.value).cards.push(...cards),dest.value,'已加入 '+cards.length+' 份素材');
      if(!seed&&projectBox.isConnected)projectBox.value=project.id;
    };
  }
  function publish(){
    dialog('导出文稿',`<form id="ms-publish" class="ms-form">
      <label class="field">章节范围<select name="focus"><option value="">全部有内容的章节</option><option value="${section}">本节及其子章节</option></select></label>
      <label class="field">参考文献格式<select name="style"><option value="gb">GB/T 7714</option><option value="vancouver">Vancouver</option><option value="nature">Nature</option></select></label>
      <p class="muted">Word 导出保留引文标记，编辑后用「Word 引用」检查并更新编号。文末按引用顺序去重。文稿包含所选章节中的笔记和截图，公式保留为 LaTeX 源码。分享前请核对内容和书目信息。</p>
      <div class="error" hidden></div>
      <div class="actions"><button id="ms-md" value="md">Markdown</button><button class="primary" id="ms-word" value="docx">${icon('export')}Word</button></div></form>`);
    const form=$('#ms-publish');
    form.onsubmit=async e=>{
      e.preventDefault();if(form.inert)return;
      form.inert=true;
      try{
        const type=e.submitter.value,blob=await send(type,Object.fromEntries(new FormData(form)),true);
        const a=document.createElement('a');
        a.href=URL.createObjectURL(blob);
        a.download=project.name.replace(/[\\/:*?"<>|]/g,'_')+'-写作素材-'+state.today+'.'+type;
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      }finally{form.inert=false;}
    };
  }
}
