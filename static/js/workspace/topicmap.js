'use strict';
const TopicMap=(()=>{
  const label=r=>r.alias||r.title;
  const categories={all:'全部',cite:'引用',version:'版本',compare:'对照',manual:'手工关联'};
  async function open(group,parent){
    const {tabs}=group.layout;
    const d=TempStack.panel('专题阅读地图',`<div class="tp-summary"><strong>${esc(tabs[0].group.name)}</strong><span></span></div>
      <div class="tp-controls"><input type="search" aria-label="查找专题内文献" placeholder="查找标题、别名或编号">
      <div role="group" aria-label="关系类型"></div></div>
      <div class="tp-content"><nav aria-label="中心文献"></nav><div class="tp-tree">正在读取本机关联…</div></div>
      <small>左侧切换中心文献，点击图中文献打开原文。引用仅取自本地已缓存的标识匹配。</small>`);
    d.classList.add('tp-map');
    let data;
    try{data=await api('topic-map',{id:group.id,rev:group.rev,epoch:state.epoch});}
    catch(e){$('[role=alert]',d).textContent=e.message;$('.tp-content',d).remove();return;}
    if(!d.open)return;
    const ids=[...new Set(tabs.flatMap(t=>[t.id,t.other]))].filter(i=>data.ids.includes(i)&&record(i));
    if(!ids.length){$('.tp-content',d).textContent='专题中的原文暂不可用。';return;}
    const nav=$('nav',d),tree=$('.tp-tree',d),input=$('input',d),filters=$('[role=group]',d);
    let center,kind='all',neighbors;
    const edges=data.edges.filter(e=>ids.includes(e.a)&&ids.includes(e.b));
    const count=i=>neighbors.get(i).size;
    function list(){
      const q=input.value.trim().toLowerCase();
      nav.innerHTML=ids.filter(i=>[code(i),label(record(i)),record(i).title].join(' ').toLowerCase().includes(q))
        .sort((a,b)=>count(b)-count(a)).map(i=>`<button class="plain" data-tp-focus="${i}" aria-pressed="${i===center}" title="${esc(record(i).title)}">
          <span><small>${code(i)}</small>${esc(label(record(i)))}</span><small>${count(i)}</small></button>`).join('')||'<p>没有匹配的文献</p>';
    }
    function card(id,main=false){
      const r=record(id);
      return `<button class="tp-paper" data-tp-open="${id}" ${main?'data-tp-center':''} title="${esc(r.title)}" ${r.pdf?'':'disabled'}>
        <small>${code(id)} · ${r.pdf?'打开原文 ↗':'暂无原文'}</small>
        <b>${esc(label(r))}</b>${r.alias&&main&&r.alias!==r.title?`<small>${esc(r.title)}</small>`:''}</button>`;
    }
    function draw(){
      list();
      nav.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
      const links=[...neighbors.get(center)];
      tree.innerHTML=`<div class="tp-root">${card(center,true)}</div>`+(links.length?`<div class="tp-branches">${links.map(([i,reasons])=>`
        <article data-tp-edge="${i}"><div>${reasons.map(e=>`<span data-tp-type="${e.kind}">${esc(e.label)}${e.directed?'　'+code(e.a)+' → '+code(e.b):''}</span>`).join('')}</div>
          ${card(i)}
          <div><button class="plain" data-tp-focus="${i}">以此为中心</button>
          ${record(i).pdf&&record(center).pdf?`<button class="plain" data-tp-pair="${i}">并排阅读</button>`:''}</div></article>`).join('')}</div>`:
        `<p>${ids.length===1?'专题中目前只有一篇文献。':kind==='all'?'这篇文献在专题中还没有关联。可在文献详情的「关联阅读」中添加。':'当前文献没有这类关联。'}</p>`);
      tree.scrollTop=0;
    }
    function filter(k){
      kind=k;
      const chosen=edges.filter(e=>k==='all'||e.kind===k);
      neighbors=new Map(ids.map(i=>[i,new Map()]));
      for(const e of chosen){
        for(const [a,b] of [[e.a,e.b],[e.b,e.a]]){
          const m=neighbors.get(a);
          if(!m.has(b))m.set(b,[]);
          m.get(b).push(e);
        }
      }
      if(!center||!count(center))center=ids.slice().sort((a,b)=>count(b)-count(a))[0];
      $('.tp-summary span',d).textContent=ids.length+' 篇文献 · '+chosen.length+' 条关系';
      for(const b of $$('button',filters))b.setAttribute('aria-pressed',String(b.dataset.tpFilter===kind));
      draw();
    }
    filters.innerHTML=Object.entries(categories).map(([k,v])=>`<button class="plain" data-tp-filter="${k}">${v}</button>`).join('');
    input.oninput=list;
    d.addEventListener('click',e=>{
      const target=e.target.closest('button')?.dataset;if(!target)return;
      if(target.tpFilter)return filter(target.tpFilter);
      if(target.tpFocus){center=+target.tpFocus;input.value='';draw();return;}
      if(!target.tpOpen&&!target.tpPair)return;
      if(StudioTabs.busy())return toast('请等待当前编辑完成');
      d.close();parent.close();
      if(target.tpOpen)openDesk(+target.tpOpen);
      else compareDesk(center,+target.tpPair);
    });
    filter('all');
  }
  return {open};
})();
