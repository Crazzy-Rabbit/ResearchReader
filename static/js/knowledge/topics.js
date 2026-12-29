'use strict';
const Topics=(()=>{
  let current=0, query='', lastEpoch='', collapsed=new Set();
  const normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  const prose=[['body','知识点正文'],['understanding','个人理解'],['debate','争议与待核对']];
  const defaults=['连锁不平衡 LD','SMR','跨族裔遗传分析','Fine-mapping','QTL mapping','统计遗传学基础'];
  const tags=['文献','文字摘录','批注','知识总结','阅读笔记','对比笔记'];
  const keyFor=(epoch,id)=>'reader.topic.'+epoch+'.'+(id||'new');
  function typeset(s){
    return s.split(/(\$\$[\s\S]{1,6000}?\$\$|\$[^$\n]{1,2400}?\$)/g).map((t,i)=>{
      if(i%2===0)return esc(t);
      const d=t.startsWith('$$')?2:1;
      try{return katex.renderToString(t.slice(d,-d),{displayMode:d===2,strict:'ignore',trust:false,throwOnError:true,maxExpand:600,maxSize:18});}
      catch{return esc(t);}
    }).join('');
  }
  function label(ref){
    const r=record(ref.paper);
    if(!r)return code(ref.paper)+' · 当前不在文献库';
    const f=ref.digest&&[r,...r.files].find(x=>x.digest===ref.digest);
    const pos=ref.page?(f?' · '+(f.edition_name||f.kind||'正文')+' 第 '+ref.page+' 页':' · 文件已变更'):'';
    return code(r.id)+pos+' · '+(r.alias||r.title);
  }
  function follow(ref){
    const r=record(ref.paper);
    if(!r)return toast('请检查文献回收站');
    if(!r.pdf||ref.digest&&![r,...r.files].some(x=>x.digest===ref.digest))return detail(r.id);
    openDesk(r.id,ref.page?{digest:ref.digest,page:ref.page}:null);
  }
  function loadDraft(epoch,id){
    try{return JSON.parse(localStorage.getItem(keyFor(epoch,id))||'null');}catch{return null;}
  }
  async function open(){
    const epoch=state.epoch;
    if(lastEpoch!==epoch){lastEpoch=epoch;current=0;query='';collapsed.clear();}
    heading('专题知识库','按问题整理知识点，保留每条来源。',`<button data-tp-clips>知识摘录</button>
      <button class="primary" data-tp-new disabled>${icon('plus')}新建专题</button>`);
    $('[data-tp-clips]').onclick=()=>go('clips');
    page.innerHTML=`<section class="tp-shell">
      <section class="tp-side"><div class="tp-search">${icon('search')}<input type="search" aria-label="搜索专题" placeholder="搜索专题、正文、来源" value="${esc(query)}"></div>
        <div class="tp-tree" aria-label="专题目录"></div><div class="tp-archive"></div></section>
      <section class="tp-detail" aria-label="专题详情">正在读取专题…</section></section>`;
    const shell=$('.tp-shell',page), tree=$('.tp-tree',shell), input=$('input',shell), info=$('.tp-detail',shell);
    let data=await api('topics'), pool, nodes, byId, children, materials;
    if(!shell.isConnected)return;
    if(data.epoch!==epoch)throw Error('文献库已恢复，请刷新页面。');
    function trail(id){
      const path=[];
      for(let node=byId.get(id);node;node=byId.get(node.parent))path.unshift(node);
      return path;
    }
    function rebuild(focus){
      pool=data.materials;
      materials=Object.entries(pool).map(([key,m])=>{
        const title=m.refs.map(label).join(' · ');
        const search=normalize([title,m.label,m.kind,m.text,m.note,...m.refs.map(ref=>record(ref.paper)?.title)].join(' '));
        return {key,title,m,search};
      });
      const sourceSearch=new Map(materials.map(r=>[r.key,r.search]));
      nodes=data.items.filter(n=>!n.archived);
      byId=new Map(nodes.map(n=>[n.id,n]));
      children=new Map();
      for(const n of nodes){
        if(!children.has(n.parent))children.set(n.parent,[]);
        children.get(n.parent).push(n);
        n.search=normalize([n.title,n.body,n.understanding,n.debate,...n.links.map(k=>sourceSearch.get(k))].join(' '));
      }
      current=byId.has(focus)?focus:nodes.find(n=>!n.parent)?.id||0;
      for(const n of trail(current))collapsed.delete(n.parent);
      $('[data-tp-new]').disabled=false;
      $('[data-tp-new]').onclick=()=>edit(null,0);
      $('[data-tp-new]').innerHTML=icon('plus')+(loadDraft(epoch,0)?'继续新建草稿':'新建专题');
      drawTree();draw();
    }
    function drawTree(){
      const words=normalize(query).split(' ').filter(Boolean);
      const matched=new Set(nodes.filter(n=>words.every(w=>n.search.includes(w))).map(n=>n.id));
      const visible=new Set();
      if(words.length)for(const id of matched)for(const n of trail(id))visible.add(n.id);
      const parts=[];
      function branch(id,level){
        for(const n of children.get(id)||[]){
          if(words.length&&!visible.has(n.id))continue;
          const has=children.has(n.id), expanded=has&&(words.length||!collapsed.has(n.id));
          const draft=loadDraft(epoch,n.id);
          parts.push(`<div class="tp-row" style="padding-left:${Math.min(level*15,96)}px" data-current="${current===n.id}">
            ${has?`<button class="plain" data-tp-fold="${n.id}" title="${expanded?'折叠':'展开'}" aria-expanded="${!!expanded}" ${words.length?'disabled':''}>${icon('down')}</button>`:'<span class="tp-dot"></span>'}
            <button class="plain" aria-current="${current===n.id}" data-tp-select="${n.id}"><span>${esc(n.title)}</span>${draft?'<i>草稿</i>':n.links.length?`<small>${n.links.length}</small>`:''}</button></div>`);
          if(expanded)branch(n.id,level+1);
        }
      }
      branch(0,0);
      tree.innerHTML=(words.length?`<small>匹配 ${matched.size} 项</small>`:'')+(parts.join('')||`<p>${words.length?'没有匹配的专题':'还没有专题'}</p>`);
      const archived=data.items.filter(n=>n.archived);
      $('.tp-archive',shell).innerHTML=archived.length?`<details><summary>已归档 · ${archived.length}</summary>${archived.map(n=>`<div><span>${esc(n.title)}</span><button class="plain" data-tp-restore="${n.id}">恢复</button></div>`).join('')}</details>`:'';
    }
    function draw(){
      const n=byId.get(current);
      if(!n){
        info.innerHTML=`<div class="tp-intro"><span>${icon('journal')}</span><h2>从一个问题开始</h2>
          <p>创建专题后，可继续添加子专题，关联多篇文献、批注与知识摘录。</p>
          <div>${defaults.map(t=>`<button data-tp-example="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
        return;
      }
      const path=trail(n.id).slice(0,-1), sub=children.get(n.id)||[];
      const parts=prose.filter(([k])=>n[k].trim());
      info.innerHTML=`<div class="tp-crumb">${path.map(p=>`<button class="plain" data-tp-select="${p.id}">${esc(p.title)}</button> / `).join('')}${n.touched.slice(0,10)} 更新</div>
        <div class="tp-title"><h2>${esc(n.title)}</h2><button class="plain" data-tp-edit>${icon('edit')}${loadDraft(epoch,n.id)?'继续草稿':'编辑'}</button>
          <button class="plain" data-tp-child>${icon('plus')}子专题</button></div>
        ${sub.length?`<div class="tp-sub">${sub.map(x=>`<button data-tp-select="${x.id}">${esc(x.title)}</button>`).join('')}</div>`:''}
        ${parts.map(([k,t])=>`<section class="tp-block"><h3>${t}</h3><div class="tp-text">${typeset(n[k])}</div></section>`).join('')}
        ${!parts.length&&!sub.length&&!n.links.length?'<p class="tp-help">这里还没有内容。点「编辑」填写知识点，或从下方关联来源。</p>':''}
        <section class="tp-block"><div class="tp-head"><h3>关联来源 · ${n.links.length}</h3>
          <button class="plain" data-tp-add>${icon('plus')}关联文献与摘录</button></div>
          ${n.links.map((id,index)=>{
            const m=pool[id];
            if(!m)return '<small>来源已移除或已修改。关联记录仍保留，可在编辑时取消。</small>';
            return `<article class="tp-material">
              ${m.kind==='文献'?'':`<strong>${esc(m.kind)}${m.label?' · '+esc(m.label):''}</strong>`}
              ${m.text?`<div class="tp-text">${typeset(m.text)}</div>`:''}
              ${m.note?`<div class="tp-note">批注　${esc(m.note)}</div>`:''}
              ${m.refs.map((ref,i)=>`<button class="plain" data-tp-source="${index}" data-tp-ref="${i}">${icon('doc')}<span>${esc(label(ref))} ↗</span></button>`).join('')}</article>`;
          }).join('')}</section>
          <footer><button class="plain" data-tp-archive ${sub.length?'disabled title="请先移走或归档子专题"':''}>归档专题</button></footer>`;
    }
    async function commit(body){
      const result=await api('topics',{epoch,...body});
      if(!shell.isConnected)return;
      data=result;
      query=input.value='';
      rebuild(result.focus);
    }
    input.oninput=()=>{query=input.value;drawTree();};
    shell.onclick=async e=>{
      const b=e.target.closest('button');if(!b)return;
      const d=b.dataset,n=byId.get(current);
      if(d.tpFold){
        const id=+d.tpFold;
        if(collapsed.has(id))collapsed.delete(id);else collapsed.add(id);
        drawTree();
      }else if(d.tpSelect){
        current=+d.tpSelect;
        for(const a of trail(current))collapsed.delete(a.parent);
        drawTree();draw();
        if(info.getBoundingClientRect().top<0||matchMedia('(max-width:840px)').matches)info.scrollIntoView({block:'start'});
      }else if(d.tpExample)edit(null,0,d.tpExample);
      else if(d.tpRestore){
        const row=data.items.find(x=>x.id===+d.tpRestore);
        await commit({id:row.id,rev:row.rev,action:'restore'});
        toast('专题已恢复');
      }else if(b.hasAttribute('data-tp-child'))edit(null,n.id);
      else if(b.hasAttribute('data-tp-edit')||b.hasAttribute('data-tp-add'))edit(n,n.parent,'',b.hasAttribute('data-tp-add'));
      else if(d.tpSource!==undefined)follow(pool[n.links[+d.tpSource]].refs[+d.tpRef]);
      else if(b.hasAttribute('data-tp-archive')&&await ask('归档「'+n.title+'」？','可从已归档恢复。文献、摘录及阅读笔记不会改变。','归档')){
        await commit({id:n.id,rev:n.rev,action:'archive'});toast('专题已归档');
      }
    };
    function edit(item,parent,example='',showPanel=false){
      const id=item?.id||0,draftKey=keyFor(epoch,id);
      const original={title:item?.title||example,parent,links:item?.links||[],...Object.fromEntries(prose.map(([k])=>[k,item?.[k]||'']))};
      const draft=loadDraft(epoch,id), conflict=draft&&draft.rev!==(item?.rev||0);
      const values=draft&&!conflict?draft.values:original;
      const selected=new Set(values.links);
      const choices=nodes.filter(n=>!id||!trail(n.id).some(p=>p.id===id));
      const box=document.createElement('dialog'), q=s=>$(s,box);
      box.className='tp-editor';box.setAttribute('aria-label','专题编辑');
      box.innerHTML=`<header><h2>${item?'编辑专题':parent?'新建子专题':'新建专题'}</h2>
        <button type="button" class="plain" data-tp-dismiss aria-label="关闭">${icon('close')}</button></header>
        <form><div class="tp-scroll">
          ${conflict?`<details class="tp-conflict" open><summary>专题已更新，请核对并手动合并旧草稿</summary>
          <p>${esc([draft.values.title,...prose.map(([k])=>draft.values[k]),...draft.values.links.map(key=>pool[key]?.refs.map(label).join(' ')||'来源已移除')].join('\n'))}</p>
          <button type="button" data-tp-merge>我已核对，继续编辑</button></details>`:''}
          <div class="tp-first"><label>专题名称<input name="title" maxlength="160" required value="${esc(values.title)}" placeholder="例如 HEIDI 的异质性检验"></label>
          <label>上级专题<select name="parent"><option value="0">顶层专题</option>${choices.map(n=>`<option value="${n.id}">${esc(trail(n.id).map(p=>p.title).join(' / '))}</option>`).join('')}</select></label></div>
          ${prose.map(([k,t],i)=>`<label>${t}<textarea name="${k}" rows="${i?2:4}" maxlength="140000" placeholder="${i?'可选':'记录定义、结论或推导，公式可使用 $…$ 和 $$…$$'}">${esc(values[k])}</textarea></label>`).join('')}
          <div class="tp-head"><b>关联来源</b><small>仅建立关联，原始内容保持不变。</small></div><div class="tp-picked"></div>
          <div class="tp-choose"><select aria-label="来源类型">${options(tags,'','全部来源')}</select>
          <input type="search" aria-label="查找来源" placeholder="查找文献、批注、知识总结或摘录"></div>
          <div class="tp-results"></div></div>
        <footer><small role="status"></small><button type="button" class="plain" data-tp-discard>放弃修改</button>
          <button type="submit" class="primary" ${conflict?'disabled':''}>保存专题</button></footer></form>`;
      document.body.append(box);box.showModal();box.onclose=()=>box.remove();
      const form=q('form'),f=form.elements, pick=q('input[type=search]'), filter=q('.tp-choose select'), results=q('.tp-results');
      const status=q('[role=status]');
      let busy=false, limit=25,pending=conflict;
      f.parent.value=values.parent;
      if(!f.parent.value)f.parent.value='0';
      const collect=()=>({title:f.title.value,parent:+f.parent.value,links:[...selected],...Object.fromEntries(prose.map(([k])=>[k,f[k].value]))});
      function backup(){
        if(pending){status.textContent='请先核对更新前的草稿';return false;}
        const v=collect(),changed=JSON.stringify(v)!==JSON.stringify(original);
        try{
          if(changed)localStorage.setItem(draftKey,JSON.stringify({values:v,rev:item?.rev||0}));
          else localStorage.removeItem(draftKey);
          status.textContent=changed?'草稿已暂存于本机':'Ctrl + S 保存';
          return true;
        }catch{status.textContent='草稿暂存失败，请先保存专题';return false;}
      }
      if(conflict)q('[data-tp-merge]').onclick=()=>{pending=false;q('button[type=submit]').disabled=false;q('.tp-conflict').remove();backup();};
      if(draft)status.textContent=conflict?'请先核对更新前的草稿':'已恢复上次草稿';
      else status.textContent='Ctrl + S 保存';
      const drawSelected=()=>{
        q('.tp-picked').innerHTML=[...selected].map(key=>{
          const m=pool[key];
          return `<div><span>${m?esc([m.kind,m.label,m.refs.map(label).join(' · '),m.text?.slice(0,70)].filter(Boolean).join(' · ')):'来源已移除或已修改'}</span>
            <button type="button" class="plain" title="取消关联" data-tp-remove="${esc(key)}">${icon('close')}</button></div>`;
        }).join('');
      };
      function drawMatches(){
        const words=normalize(pick.value).split(' ').filter(Boolean);
        const list=materials.filter(({key,m,search})=>!selected.has(key)&&(!filter.value||filter.value===m.kind)&&words.every(w=>search.includes(w)));
        results.innerHTML=list.slice(0,limit).map(({key,title,m})=>`<button type="button" class="plain" data-tp-pick="${esc(key)}">${icon('plus')}
          <span><b>${esc(m.kind)}</b>　${esc([m.label,title].filter(Boolean).join(' · '))}
          <small>${esc([m.text,m.note].filter(Boolean).join(' ').slice(0,165))}</small></span></button>`).join('')+
          (list.length>limit?'<button type="button" class="plain" data-tp-more>显示更多</button>':list.length?'':'<small>没有可选来源</small>');
      }
      pick.oninput=filter.onchange=()=>{limit=25;drawMatches();results.scrollTop=0;};
      pick.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
      form.oninput=e=>{if(e.target.name)backup();};
      form.onclick=e=>{
        const b=e.target.closest('button');if(!b)return;
        if(b.hasAttribute('data-tp-more')){limit+=25;drawMatches();return;}
        if(b.dataset.tpPick)selected.add(b.dataset.tpPick);
        else if(b.dataset.tpRemove)selected.delete(b.dataset.tpRemove);
        else return;
        drawSelected();drawMatches();backup();
      };
      form.onsubmit=async e=>{
        e.preventDefault();
        if(busy||pending)return;
        busy=form.inert=true;
        try{
          await commit({...collect(),id,rev:item?.rev});
          localStorage.removeItem(draftKey);box.close();
          if(shell.isConnected){rebuild(current);toast('专题已保存');}
        }catch(error){status.textContent=error.message;busy=form.inert=false;}
      };
      form.onkeydown=e=>{
        if(!e.isComposing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(!busy)form.requestSubmit();}
      };
      function dismiss(){
        if(busy||(!pending&&!backup()))return;
        box.close();if(shell.isConnected)rebuild(current);
      }
      q('[data-tp-dismiss]').onclick=dismiss;
      box.oncancel=e=>{e.preventDefault();dismiss();};
      q('[data-tp-discard]').onclick=async()=>{
        if(!await ask('放弃这次编辑？','将清除本专题未提交的草稿，已保存内容保持不变。','放弃修改',true))return;
        localStorage.removeItem(draftKey);box.close();if(shell.isConnected)rebuild(current);
      };
      drawSelected();drawMatches();
      if(showPanel){pick.focus();q('.tp-choose').scrollIntoView({block:'center'});}
      else f.title.focus();
    }
    rebuild(current);
  }
  return {open};
})();
