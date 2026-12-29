'use strict';
const ScopeFind=(()=>{
  const send=(op,fields={})=>api('scope-find',{epoch:state.epoch,op,...fields});
  const examples=[
    {name:'跨族裔 SMR',words:['heterogeneity','pleiotropy','instrument','HEIDI']},
    {name:'跨族裔 GWAS',words:['ancestry','LD','fine-mapping','transferability']},
    {name:'多组学 QTL',words:['cis-QTL','trans-QTL','colocalization','mediation']}
  ];
  const sectionNames={abstract:'摘要',intro:'引言',methods:'方法',results:'结果',discussion:'讨论',
    simulation:'模拟',suppmethods:'补充方法',captions:'图表',conclusions:'结论',references:'参考文献',other:'其他章节'};
  const read=value=>[...new Set(value.split(/[;；\n]/u).map(s=>s.trim()).filter(Boolean))];
  const chips=words=>words.map((w,i)=>`<span data-mf-color="${i}">${esc(w)}</span>`).join('');
  const settings=()=>`<details class="sf-settings"><summary>匹配选项</summary>
    <div class="sf-line">
      <label><input type="checkbox" data-sf-whole> 整词</label>
      <label><input type="checkbox" data-sf-case> 区分大小写</label>
      <label><input type="checkbox" data-sf-hyphens> 忽略连字符与换行</label>
    </div>
    <input type="text" data-sf-exclude aria-label="排除词" placeholder="排除含下列词的整页，多词用分号隔开">
    <small>同义词用 | 连接，共用一种颜色。例如 eQTL | expression quantitative trait loci</small>
  </details>`;
  function getOptions(d){
    const opts={};
    for(const k of ['case','whole','hyphens','all'])if($('[data-sf-'+k+']',d).checked)opts[k]=true;
    const excluded=read($('[data-sf-exclude]',d).value);
    if(excluded.length)opts.exclude=excluded;
    return opts;
  }
  function putOptions(d,o={}){
    for(const k of ['case','whole','hyphens','all'])$('[data-sf-'+k+']',d).checked=!!o[k];
    $('[data-sf-exclude]',d).value=(o.exclude||[]).join('；');
    describe(d);
  }
  function describe(d){
    const o=getOptions(d);
    const names=[o.case&&'大小写',o.whole&&'整词',o.hyphens&&'忽略连字符',o.exclude?.length&&'排除 '+o.exclude.length+' 组'].filter(Boolean);
    $('.sf-settings summary',d).textContent=names.length?names.join(' · '):'匹配选项';
  }
  function bind(pane,find,r,multi){
    $('[data-mf-add]',find).insertAdjacentHTML('afterend',`<button class="plain sf-trigger" data-sf-sets title="专题关键词方案">方案</button>
      <button class="plain sf-trigger" data-sf-search title="在本文及所有关联 PDF 中查找"><span>正文＋附件</span><b>合搜</b></button>`);
    $('[data-sf-sets]',find).onclick=()=>sets(multi.labels(),(words,options)=>pane.applyScope({words,options}),multi.options());
    $('[data-sf-search]',find).onclick=()=>search(r,multi.labels(),multi.options());
  }
  async function sets(words,apply,options={},current=StudioTabs.space()){
    const d=TempStack.panel('专题关键词方案',`<div class="sf-line"><small>选择方案应用高亮，切换论文后可再次使用。</small>
      <button class="primary" data-sf-new>${words.length?'保存当前关键词':'新建方案'}</button></div>
      <form hidden><input required maxlength="50" aria-label="方案名称" placeholder="方案名称">
      <select aria-label="归属专题"></select>
      <textarea rows="3" required aria-label="方案关键词" placeholder="最多 6 个词或短语，用分号或换行隔开"></textarea>
      <label class="sf-all"><input type="checkbox" data-sf-all> 同页包含全部词</label>${settings()}
      <footer><small>不自动附加原文或笔记</small><button type="button" class="plain" data-sf-cancel>取消</button><button class="primary">保存并应用</button></footer></form>
      <div class="sf-sets">正在读取本地方案…</div>`);
    d.classList.add('sf-panel','pn-panel');
    const form=$('form',d),list=$('.sf-sets',d),add=$('[data-sf-new]',d),msg=$('[role=alert]',d);
    const title=$('input',form),text=$('textarea',form),topic=$('select',form),space=current;
    let data,editing,busy=false;
    add.disabled=true;
    function draw(){
      const all=[...data.items].sort((a,b)=>Number(b.topic===space)-Number(a.topic===space));
      const row=(x,i)=>`<article><button class="plain sf-apply" data-use-set="${i}"><strong>${esc(x.name)}${x.id?`<small>${esc(x.topic?(data.topics[x.topic]||'原专题已移除'):'通用')}</small>`:''}</strong>
        <div class="sf-chips">${chips(x.words)}</div></button>
        <button class="plain" data-edit-set="${i}">${x.id?'编辑':'另存'}</button>
        ${x.id?`<button class="plain" data-del-set="${i}">删除</button>`:''}</article>`;
      list.innerHTML=(all.length?'<h3>我的方案</h3>'+all.map(row).join(''):'')+
        '<h3>内置示例</h3>'+examples.map((x,i)=>row(x,all.length+i)).join('');
      list.onclick=async e=>{
        const b=e.target.closest('button');if(!b||busy)return;
        const k=b.dataset,x=[...all,...examples][+(k.useSet??k.editSet??k.delSet)];
        if(!x)return;
        if(k.useSet!=null){d.close();apply(x.words,x.options);}
        if(k.editSet!=null)edit(x);
        if(k.delSet!=null&&await ask('删除「'+x.name+'」？','只移除此检索方案，文献和批注不会改变。','删除',true)){
          busy=true;
          try{data=await send('remove',{id:x.id,stamp:x.stamp});draw();}
          catch(err){msg.textContent=err.message;}finally{busy=false;}
        }
      };
    }
    function edit(x){
      editing=x;
      form.hidden=false;list.hidden=true;$('.sf-line',d).hidden=true;msg.textContent='';
      putOptions(form,x.options);title.value=x.name||'';text.value=x.words.join('；');
      topic.innerHTML='<option value="">通用 · 所有文献可用</option>';
      for(const [id,name] of Object.entries(data.topics))topic.add(new Option(name,id));
      const id=x.id?x.topic:space;
      topic.value=data.topics[id]?id:'';
      title.focus();
    }
    $('[data-sf-cancel]',d).onclick=()=>{if(!busy){form.hidden=true;list.hidden=false;$('.sf-line',d).hidden=false;msg.textContent='';}};
    add.onclick=()=>edit({words,options});
    $(".sf-settings",form).oninput=()=>describe(form);
    form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;
      busy=true;form.inert=true;
      try{
        const name=title.value.trim();
        const res=await send('save',{id:editing.id,stamp:editing.stamp,name,words:read(text.value),topic:topic.value,options:getOptions(form)});
        const x=res.items.find(v=>v.name===name&&v.topic===topic.value);
        if(d.open){d.close();apply(x.words,x.options);}
      }catch(err){msg.textContent=err.message;}
      finally{busy=false;form.inert=false;}
    };
    try{data=await send('list');if(d.open){add.disabled=false;draw();}}
    catch(err){list.textContent=err.message;}
  }

  function openHit(r,file,hit,words,options){
    if(StudioTabs.busy())return;
    const pos={digest:file.digest,page:hit.page,findScope:{words,options,term:hit.term,ordinal:hit.ordinal,locate:true}};
    const isBody=file.digest===r.digest;
    const readers=$$('.workspace .reader',modal);
    const body=readers.find(p=>p.snapshot()?.digest===r.digest);
    if(!isBody){
      const left=body?.snapshot()||Reading.anchor(r)||{digest:r.digest,page:1};
      openSupplement(r.id,file.digest,left,pos);
      $('.workspace',modal)?.activatePane?.($('.other-reader',modal));
    }else if(body?.pageCount?.()&&!$('.workspace',modal)?.linked){
      Lens.jump(r.digest,hit.page,[],pos,body);body.applyScope(pos.findScope);
    }else if(body&&modal.classList.contains('same-paper')){
      const right=readers[1]?.snapshot();
      openSupplement(r.id,right?.digest,pos,right);
    }else openDesk(r.id,pos);
    if(hit.ocr)toast('已跳到本地识字命中页，扫描页可能无法逐字高亮');
    return !isBody?$('.other-reader',modal):body?.isConnected?body:$('.workspace .reader',modal);
  }
  const paperName=id=>code(id)+'　'+(record(id)?.alias||record(id)?.title||'');
  const context=x=>esc(x.before)+'<mark data-mf-color="'+x.term+'">'+esc(x.hit)+'</mark>'+esc(x.after);
  const chapter=x=>x.caption||sectionNames[x.section]||'其他章节';
  function fileName(file){
    const r=record(file.paper);
    const f=r?.files.find(x=>x.digest===file.digest);
    return f?'附件 · '+(f.edition_name||f.alias||f.title||f.kind||'补充材料'):'正文';
  }
  function search(r,words=[],options={},initialTopic=''){
    const d=TempStack.panel('全文检索',`<div class="sf-tabs" role="group" aria-label="检索范围">
      <button class="plain" data-sf-single aria-pressed="true">正文＋附件</button>
      <button class="plain" data-sf-series aria-pressed="false">专题串读</button></div>
      <div class="sf-line sf-topics" hidden><select data-sf-topic aria-label="串读专题"></select>
        <label><input type="checkbox" data-sf-attachments checked> 含附件</label></div>
      <details class="sf-pick" hidden><summary></summary><div></div></details>
      <form class="sf-query">
      <input type="search" aria-label="统一检索关键词" placeholder="用分号分组，同义词用 | 连接">
      <button type="button" class="plain" data-sf-use>方案</button><button class="primary">检索</button></form>
      <div class="sf-line sf-tools"><label><input type="checkbox" data-sf-all> 同页包含全部词</label>
      <select aria-label="筛选章节"><option value="">所有章节</option></select></div>
      ${settings()}
      <div class="sf-total" role="status"></div><div class="sf-results"></div>
      <small data-sf-tips>检索本机文字索引及已识字页。打开附件命中时，左侧保留正文位置。</small>`);
    d.classList.add('pn-panel','sf-panel','sf-unified');
    const form=$('form',d),input=$('input',form),all=$('[data-sf-all]',d),sel=$('.sf-tools select',d);
    const list=$('.sf-results',d),total=$('.sf-total',d),topic=$('[data-sf-topic]',d),pick=$('.sf-pick',d);
    const single=$('[data-sf-single]',d),series=$('[data-sf-series]',d),attachments=$('[data-sf-attachments]',d);
    const epoch=state.epoch;
    input.value=words.join('；');putOptions(d,options);
    let seq=0,data=null,results=[],at=0,order=[],mode=false,generation=0;
    function summary(){
      const count=$$('input:checked',pick).length;
      $('summary',pick).textContent=`选择文献 · ${count} / ${order.length} 篇`;
    }
    async function members(){
      clear();order=[];pick.hidden=true;
      if(!topic.value)return;
      const job=++generation;
      try{
        const q=await api('topic-queue',{epoch,id:topic.value,op:'list'});
        if(!d.open||job!==generation||!mode)return;
        order=q.order;
        if(!order.length){total.textContent='该专题暂无可用的文献。';return;}
        $('div',pick).innerHTML='<button class="plain" data-sf-check>全选 / 清空</button>'+
          order.map(i=>`<label><input type="checkbox" value="${i}" checked> ${esc(paperName(i))}</label>`).join('');
        summary();pick.hidden=false;pick.open=false;
        if(input.value.trim())run();
      }catch(e){if(job===generation)total.textContent=e.message;}
    }
    async function switchMode(on){
      clear();mode=on;
      const job=++generation;
      $('.sf-topics',d).hidden=!on;pick.hidden=true;
      series.setAttribute('aria-pressed',on);single.setAttribute('aria-pressed',!on);
      $('[data-sf-tips]',d).textContent=on?'按专题队列顺序串读。用 ← → 切换片段，可随时打开原文。':'检索本机文字索引及已识字页。打开附件命中时，左侧保留正文位置。';
      if(!on){if(input.value.trim())run();return;}
      const last=topic.value||initialTopic||StudioTabs.space();
      topic.replaceChildren();
      try{
        const {topics}=await send('list');
        if(!d.open||job!==generation)return;
        for(const [id,name] of Object.entries(topics))topic.add(new Option(name,id));
        if(!topic.length){total.textContent='请在文献库勾选文章，创建专题阅读组后再串读。';return;}
        if(topics[last])topic.value=last;
        members();
      }catch(e){if(job===generation)total.textContent=e.message;}
    }
    function visit(n){
      const item=results[n];
      if(!item||StudioTabs.busy())return;
      const {file,hit}=item,r=record(file.paper);
      if(state.epoch!==epoch||!r||![r,...r.files].some(f=>f.digest===file.digest))return toast('文献已变化，请重新检索');
      at=n;
      if(d.open)d.close();
      $$('.sf-reading',modal).forEach(x=>x.remove());
      const pane=openHit(r,file,hit,data.words,data.options);
      const find=pane&&$('.pdf-search',pane);
      if(!find||!mode)return;
      const bar=document.createElement('div');bar.className='sf-reading';
      bar.innerHTML=`<button class="plain" data-sf-back>专题串读 · ${n+1}/${results.length}</button>
        <button class="plain" data-sf-before ${n?'':'disabled'}>上段</button>
        <button class="plain" data-sf-after ${n+1<results.length?'':'disabled'}>下段</button>
        <button class="plain" data-sf-end aria-label="退出串读">×</button>`;
      find.append(bar);
      $('[data-sf-back]',bar).onclick=()=>{document.body.append(d);d.showModal();show(n);};
      $('[data-sf-before]',bar).onclick=()=>visit(n-1);
      $('[data-sf-after]',bar).onclick=()=>visit(n+1);
      $('[data-sf-end]',bar).onclick=()=>bar.remove();
    }
    function show(n){
      if(!results[n])return;
      at=n;
      const {file,hit}=results[at];
      list.innerHTML=`<article class="sf-passage"><div class="sf-line">
          <select aria-label="切换命中文献" data-sf-paper></select>
          <small>${n+1} / ${results.length}</small></div>
          <small>${esc(fileName(file))}　·　${esc(chapter(hit))}　·　p.${hit.page}${hit.ocr?' · OCR':''}</small>
          <p>${context(hit)}</p>
          <footer><button class="plain" data-sf-prev ${n?'':'disabled'}>← 上一段</button>
            <button class="plain" data-sf-next ${n+1<results.length?'':'disabled'}>下一段 →</button>
            <button class="primary" data-sf-origin>打开原文</button></footer></article>`;
      d.tabIndex=-1;d.focus({preventScroll:true});const choose=$('[data-sf-paper]',list);
      for(const [i,x] of results.entries())if(!i||results[i-1].file.paper!==x.file.paper)
        choose.add(new Option(paperName(x.file.paper),String(i),false,x.file.paper===file.paper));
      choose.title=paperName(file.paper);
      choose.onchange=()=>show(+choose.value);
      $('[data-sf-prev]',list).onclick=()=>show(n-1);
      $('[data-sf-next]',list).onclick=()=>show(n+1);
      $('[data-sf-origin]',list).onclick=()=>visit(n);
    }
    function render(){
      if(!data)return;
      let pages=0,num=0,files=0;
      results=[];at=0;list.replaceChildren();
      const matched=new Set();
      for(const [index,file] of data.files.entries()){
        const rows=[];
        let last='',matches=0,count=0;
        for(const page of file.pages){
          const sections=page.sections.filter(x=>!sel.value||x.section===sel.value);
          if(!sections.length)continue;
          count++;matched.add(file.paper);
          for(const x of sections){
            const n=x.counts.reduce((a,b)=>a+b,0);matches+=n;
            const id=results.length;
            results.push({file,hit:{...x,page:page.page,ocr:page.ocr}});
            if(mode)continue;
            const label=chapter(x);
            if(label!==last){rows.push(`<h4>${esc(label)}</h4>`);last=label;}
            rows.push(`<button class="plain" data-sf-file="${index}" data-sf-row="${id}" data-sf-page="${page.page}" data-sf-section="${page.sections.indexOf(x)}">
              <b>p.${page.page}${page.ocr?' · OCR':''}</b><span>${context(x)}</span>
              <small>${n} 处</small></button>`);
          }
        }
        num+=matches;pages+=count;if(matches)files++;
        if(mode)continue;
        list.insertAdjacentHTML('beforeend',`<details ${matches?'open':''}><summary><strong>${esc(fileName(file))}</strong><small>${file.readable?count+' 页 · '+matches+' 处':'无文字层'}</small></summary>
          ${rows.join('')||`<p>${file.readable?'没有符合条件的内容':'可在阅读器中先对该文件进行本地识字。'}</p>`}</details>`);
      }
      const empty=data.files.filter(file=>!file.readable).length;
      const scope=mode?`${matched.size} / ${data.papers.length} 篇文献命中 · ${results.length} 段`:`${files} / ${data.files.length} 份 PDF 命中`;
      total.textContent=scope+' · '+pages+' 页 · '+num+' 处'+(mode&&empty?' · '+empty+' 份 PDF 无文字层':'');
      if(mode&&results.length)show(0);
    }
    function clear(){
      seq++;data=null;results=[];list.replaceChildren();total.textContent='';
      sel.replaceChildren(new Option('所有章节',''));
    }
    async function run(){
      clear();const job=seq,values=read(input.value);
      if(!values.length){total.textContent='请输入关键词，或从方案中选择。';input.focus();return;}
      if(values.length>6){total.textContent='最多同时查找 6 组关键词。';return;}
      const papers=mode?$$('input:checked',pick).map(el=>+el.value):[r.id];
      if(mode&&(!topic.value||!order.length||!papers.length)){total.textContent='请选择专题和至少一篇文献。';return;}
      const options=getOptions(d);
      const body={words:values,options,...(mode?{topic:topic.value,attachments:attachments.checked}:{paper:r.id})};
      pick.open=false;
      total.textContent='正在检索本机文件…';
      try{
        const allFiles=[];
        let result;
        for(let i=0;i<papers.length;i+=20){
          if(mode)total.textContent=`正在检索专题 · ${i} / ${papers.length} 篇…`;
          result=await send('search',{...body,papers:papers.slice(i,i+20)});
          if(!d.open||job!==seq||epoch!==state.epoch)return;
          allFiles.push(...result.files);
        }
        data={...result,files:allFiles,papers};
        const available=new Set(data.files.flatMap(f=>f.pages.flatMap(p=>p.sections.map(s=>s.section))));
        for(const k of available)sel.add(new Option(sectionNames[k]||k,k));
        render();
      }catch(err){if(job===seq)total.textContent=err.message;}
    }
    form.onsubmit=e=>{e.preventDefault();run();};
    input.oninput=clear;all.onchange=run;sel.onchange=render;
    single.onclick=()=>switchMode(false);series.onclick=()=>switchMode(true);topic.onchange=members;
    attachments.onchange=()=>{if(input.value.trim())run();};
    pick.onchange=()=>{summary();clear();};
    pick.onclick=e=>{
      if(!e.target.closest('[data-sf-check]'))return;
      const all=$('input',pick),checked=all.some(x=>!x.checked);
      for(const el of all)el.checked=checked;
      summary();clear();
    };
    $('.sf-settings',d).oninput=()=>{describe(d);clear();};
    $('.sf-settings',d).onchange=()=>{if(input.value.trim())run();};
    $('[data-sf-use]',d).onclick=()=>sets(read(input.value),(v,o)=>{
      input.value=v.join('；');putOptions(d,o);run();
    },getOptions(d),mode?topic.value:undefined);
    list.onclick=e=>{const el=e.target.closest('[data-sf-row]');if(el)visit(+el.dataset.sfRow);};
    d.addEventListener('keydown',e=>{
      if(!mode||!results.length||e.target.matches('select,input,textarea')||e.altKey||e.ctrlKey||e.metaKey)return;
      if(['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault();e.stopPropagation();show(at+(e.key==='ArrowLeft'?-1:1));
      }
    });
    d.onclose=()=>{if(!d.open)d.remove();};
    if(initialTopic)switchMode(true);else if(words.length)run();
    if(!words.length)input.focus();
  }
  return {bind,search};
})();
