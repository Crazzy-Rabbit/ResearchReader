'use strict';
const LinkDesk=(()=>{
  let data={lists:[],sessions:[],colors:{},topics:[],presented:{}},marks=new Map(),seq=0;
  const tones={yellow:'黄',blue:'蓝',green:'绿',red:'红',purple:'紫'};
  const label=k=>tones[k]+' · '+(data.colors[k]?.[0]||'高亮');
  const get=id=>data.lists.find(x=>'smart:'+x.key===id);
  const match=(r,id)=>accepts(r,get(id));
  function accepts(r,f){
    if(!f||!matchesFilters(r,f))return false;
    if(f.scope&&(f.scope.startsWith('smart:')||!within(r,f.scope)))return false;
    if(f.flag==='star'&&!r.favorite||f.flag==='later'&&!Reading.progress(r).queued||f.flag==='new'&&r.read_date||f.flag==='read'&&!r.read_date)return false;
    if(f.mark&&!marks.get(r.id)?.has(f.mark))return false;
    if(f.topic&&!marks.get(r.id)?.has('topic:'+f.topic))return false;
    if(f.depth&&Reading.progress(r).depth!==f.depth)return false;
    if(f.presented&&(f.presented==='yes')!==!!data.presented[r.id])return false;
    if(f.days){
      const date=new Date(state.today+'T12:00:00');date.setDate(date.getDate()-Number(f.days)+1);
      if(!r.added_at||new Date(r.added_at.slice(0,10)+'T12:00:00')<date)return false;
    }
    return true;
  }
  async function send(body){
    const token=++seq;
    const next=await api('linkdesk',body&&!(body instanceof FormData)?{...body,epoch:state.epoch}:body);
    if(token!==seq)return next;
    data=next;marks.clear();
    for(const [id,t,q,topic] of data.marks){
      if(!marks.has(id))marks.set(id,new Set(['all']));
      const labels=marks.get(id);
      labels.add(t);if(q)labels.add('question');
      labels.add('topic:'+(topic||'none'));
      const [meaning,field]=data.colors[t]||[];
      const model=topic==='模型定义'||(!topic&&/模型|建模|公式|model|formula/i.test(meaning));
      if(model)labels.add('topic:model');
      if(model||['统计假设','参数估计','模拟设计'].includes(topic)||(!topic&&field==='methods'))labels.add('topic:method');
    }
    return next;
  }
  function render(){
    const nav=$('#smart-items');
    nav.innerHTML=data.lists.map(x=>`<div><button class="plain ${folder==='smart:'+x.key?'active':''}" data-smart="${x.key}"><span>${esc(x.name)}</span><small>${state.records.filter(r=>match(r,'smart:'+x.key)).length}</small></button><button class="plain" data-change="${x.key}" aria-label="编辑集合">···</button></div>`).join('');
    nav.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.change)edit(get('smart:'+b.dataset.change));else go('library','smart:'+b.dataset.smart);
    };
    $('#smart-new').onclick=()=>edit();
    const b=$('#lk-held');if(b){b.hidden=!data.sessions.length;b.textContent='暂存 · '+data.sessions.length;b.onclick=held;}
  }
  function refresh(){
    if(!state||!data.lists.length)return;
    render();
    if(folder.startsWith('smart:')&&$('#rows'))results();
  }
  async function reload(){
    try{await send();render();if(folder.startsWith('smart:')&&$('#rows'))results();}catch{toast('暂时无法刷新动态集合');}
  }
  function meetings(){
    for(const el of $$('[data-grade]')){
      const id=+el.dataset.grade;
      const button=document.createElement('button');
      button.type='button';button.className='plain';button.dataset.presented=id;
      function paint(){
        const done=!!data.presented[id];
        button.textContent=done?'已汇报 ✓':'标记已汇报';
        button.title=done?'点击撤销汇报标记':'仅记录汇报状态，保留组会评价';
        button.setAttribute('aria-pressed',String(done));
      }
      paint();el.after(button);
      button.onclick=async()=>{
        button.disabled=true;
        try{
          await send({op:'presentation',paper:id,done:!data.presented[id],previous:data.presented[id]||null});
          paint();refresh();
        }catch(e){toast(e.message);}
        finally{button.disabled=false;}
      };
    }
  }
  const presets={
    recent:{name:'近 30 天新增未读',days:'30',flag:'new',status:'未读'},
    question:{name:'精读中的未解决疑问',depth:'精读',mark:'question'},
    method:{name:'方法与模型批注',topic:'method'},
    model:{name:'含统计模型批注',topic:'model'},
    meeting:{name:'组会推荐待汇报',meeting:'推荐',presented:'no'}
  };
  function edit(old){
    const scoped=['library','search'].includes(view);
    const item=old||{...(scoped?filters:{}),scope:scoped&&!folder.startsWith('smart:')?folder:''};
    const input=(k,t,type='text')=>`<label>${t}<input name="${k}" type="${type}" value="${esc(item[k]||'')}"></label>`;
    const sel=(k,t,opts)=>`<label>${t}<select name="${k}"><option value="">全部</option>${opts.map(([id,v])=>`<option value="${esc(id)}" ${id===item[k]?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
    const scopes=[...state.sections,'学位论文',...categories().filter(pubName)].map(x=>[x,x]).concat(Hierarchy.pathList(), state.projects.map(p=>['project:'+p.id,p.name]),[['★','我的收藏']]);
    if(item.scope&&!scopes.some(x=>x[0]===item.scope))scopes.push([item.scope,item.scope]);
    const box=TempStack.panel(old?'编辑动态集合':'新建动态集合',`<form id="smart-form">
      ${old?input('name','集合名称'):`<div class="lk-grid">${input('name','集合名称')}
        <label>常用组合<select data-smart-preset><option value="">当前筛选</option>${Object.entries(presets).map(([k,v])=>`<option value="${k}">${v.name}</option>`).join('')}</select></label></div>`}
      ${input('any','全文条件 · 题名、别名、笔记等')}
      <div class="lk-grid">${sel('scope','分类或项目',scopes)}
      ${sel('flag','阅读与收藏',[['new','未记已读'],['read','已读'],['star','收藏'],['later','稍后阅读']])}
      ${sel('days','最近添加',[['7','近 7 天'],['30','近 30 天'],['90','近 90 天'],['365','近一年']])}
      ${sel('mark','批注',[['all','有批注'],['question','未解决的红色疑问'],...Object.keys(tones).map(k=>[k,label(k)])])}
      ${sel('status','阅读状态',['未读','在读','已读','精读','粗读',...state.records.map(r=>r.status)].filter((x,i,a)=>x&&a.indexOf(x)===i).map(v=>[v,v]))}
      ${sel('depth','阅读方式',[['精读','精读'],['粗读','粗读']])}
      ${sel('topic','批注分类',[['method','方法与模型'],['model','统计模型'],...data.topics.map(x=>[x,x]),['none','未分类批注']])}
      ${sel('meeting','组会评价',choices.meeting.map(v=>[v,v]))}
      ${sel('presented','组会汇报',[['no','未标记汇报'],['yes','已汇报']])}</div>
      <small data-smart-tip></small>
      <details ${['title','journal','text','tag','year','category','from','to'].some(k=>item[k])?'open':''}><summary>更多条件</summary><div class="lk-grid">
      ${input('title','标题或别名')}${input('journal','期刊')}${input('year','发表年份')}${input('tag','标签')}${input('text','笔记')}${input('category','分类名称')}${input('from','起始阅读日期','date')}${input('to','结束阅读日期','date')}</div></details>
      <footer>${old?'<button type="button" data-del class="plain red">移除集合</button>':''}<small data-smart-count aria-live="polite"></small><button class="primary">保存集合</button></footer></form>`);
    const form=$('form',box);form.elements.namedItem('name').required=true;
    const read=()=>Object.fromEntries(new FormData(form));
    function preview(){
      const rule=read(),hints=[];
      const count=state.records.filter(r=>accepts(r,rule)).length;
      $('[data-smart-count]',form).textContent='满足全部条件 · '+count+' 篇 · 自动更新';
      if(rule.topic==='model')hints.push('模型定义，以及颜色含义为模型或公式的未分类批注');
      if(rule.topic==='method')hints.push('模型定义、统计假设、参数估计、模拟设计，以及使用方法或模型配色的未分类批注');
      if(rule.presented)hints.push('汇报状态由你在组会页手动标记');
      $('[data-smart-tip]',form).textContent=hints.join('。');
    }
    if(!old){
      const preset=$('[data-smart-preset]',form);
      const original=read();
      let previous={};
      preset.onchange=()=>{
        const pick=presets[preset.value]||{};
        for(const field of new Set([...Object.keys(previous),...Object.keys(pick)])){
          const el=form.elements.namedItem(field);
          const customized=el.value!==previous[field];
          if(field==='name'&&el.value&&customized)continue;
          if(field in pick)el.value=pick[field];
          else if(!customized)el.value=original[field];
        }
        previous=pick;
        preview();
      };
    }
    form.oninput=preview;preview();
    async function change(op){
      form.inert=true;
      try{
        const v={...item,...Object.fromEntries(new FormData(form))};
        await send({op,item:v});box.close();
        const target=op==='save'?data.lists.find(x=>x.name===v.name.trim()):null;
        filters={};listPage=0;
        go('library',target?'smart:'+target.key:'');filters={};listPage=0;library();
      }catch(e){$('[role=alert]',box).textContent=e.message;}finally{form.inert=false;}
    }
    form.onsubmit=e=>{e.preventDefault();change('save');};
    if(old)$('[data-del]',box).onclick=async()=>{if(await ask('移除这个集合？','只移除筛选规则，保留全部文献和笔记。','移除'))change('delete');};
  }
  function held(){
    const box=TempStack.panel('暂存的临时阅读',`<div class="lk-items">${data.sessions.map((x,i)=>`<div><button data-resume="${i}" class="plain">${esc(x.name)}<small>${esc(x.stamp.slice(0,16))}</small></button><button class="plain red" data-discard="${i}">删除</button></div>`).join('')}</div>`);
    $('.lk-items',box).onclick=async e=>{
      const b=e.target.closest('button');if(!b)return;
      const x=data.sessions[+(b.dataset.resume??b.dataset.discard)];box.inert=true;
      try{
        if(b.dataset.discard!=null){
          if(!await ask('删除这份暂存？','将移除暂存 PDF 和临时批注，不影响原文件或正式记录。','删除',true))return;
          await send({op:'discard',...x});box.close();render();if(data.sessions.length)held();return;
        }
        const url=part=>'preview-session/'+x.key+'/'+part+'?rev='+encodeURIComponent(x.stamp);
        const [file,progress]=await Promise.all([api(url('pdf'),undefined,true),api(url('data'))]);
        box.close();FileBridge.preview([new File([file],x.name,{type:'application/pdf'})],{...x,...progress});
      }catch(err){$('[role=alert]',box).textContent=err.message;}finally{box.inert=false;}
    };
  }
  async function palette(){
    const p=await api('mark-palette'),box=TempStack.panel('批注颜色',`<p>统一更新缩略图、临时阅读和批注库。红色仍用于跟踪待解决的疑问。</p><div id="lk-colors"></div>
      <footer><button data-model>科研阅读配色</button><button data-reset>恢复默认</button><button class="primary" data-store>保存</button></footer>`);
    const draw=c=>$('#lk-colors',box).innerHTML=Object.keys(tones).map(k=>`<label>${tones[k]}色<input maxlength="24" value="${esc(c[k][0])}"><select>${notes.map(n=>`<option value="${n}" ${n===c[k][1]?'selected':''}>${fields[n]}</option>`).join('')}</select></label>`).join('');
    draw(p.colors);$('[data-reset]',box).onclick=()=>draw(p.defaults);
    $('[data-model]',box).onclick=()=>draw({yellow:['重要结论','findings'],blue:['模型与公式','methods'],green:['数据与研究设计','methods'],red:['疑问与局限性','question'],purple:['进一步阅读','insight']});
    $('[data-store]',box).onclick=async()=>{
      const colors=Object.fromEntries($$('label',box).map((l,i)=>[Object.keys(tones)[i],[$('input',l).value,$('select',l).value]]));
      try{await api('mark-palette',{epoch:state.epoch,colors,rev:p.rev});box.close();await reload();if(view==='study')Study.render(view);}
      catch(e){$('[role=alert]',box).textContent=e.message;}
    };
  }
  document.addEventListener('close',e=>{if(['modal','temporary'].includes(e.target.id)&&!e.target.open&&state)reload();},true);
  return {send,render,reload,refresh,meetings,label,get,match,palette,setColors:p=>data.colors=p.colors};
})();
