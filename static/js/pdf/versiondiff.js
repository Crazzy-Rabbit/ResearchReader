'use strict';
const VersionDiff=(()=>{
  const labels={front:'首页与未分节',abstract:'摘要',intro:'引言',methods:'Methods · 方法',
    suppmethods:'补充方法',simulation:'Simulation · 模拟',application:'应用与实例',
    results:'Results · 结果',discussion:'讨论',conclusions:'结论',references:'参考文献',other:'其他'};
  const kinds={all:'全部变化',edit:'修改',add:'新增',del:'删除',same:'相同'};
  const name=o=>o.f===o.r?(o.r.alias||o.r.title):
    o.f.edition_name||o.f.source?.split(/[\\/]/).pop()||'其他版本';
  const tag=o=>code(o.r.id)+' · '+(o.f===o.r?'正文':'其他版本');
  function windowBox(cls,title,html){
    const d=document.createElement('dialog');
    d.className=cls;d.setAttribute('aria-label',title);
    d.innerHTML=`<header><h2>${title}</h2><button type="button" class="plain" data-vd-close aria-label="关闭">${icon('close')}</button></header>${html}`;
    document.body.append(d);
    $('[data-vd-close]',d).onclick=()=>d.close();
    d.onclose=()=>d.remove();
    d.showModal();return d;
  }
  function choose(options,index,picks,groups,select){
    const other=picks[1-index];
    const rank=o=>!other?2:o.r===other.r?0:groups.has(o.r.id)?1:2;
    const entries=options.filter(o=>o.f.digest!==other?.f.digest).sort((a,b)=>rank(a)-rank(b));
    const d=windowBox('vd-picker',index?'选择对照版本':'选择原版本',`
      <input data-vd-search type="search" autocomplete="off" aria-label="筛选版本" placeholder="搜索编号、别名、标题或版本名">
      <div class="vd-options"></div>`);
    const input=$('input',d),list=$('.vd-options',d);
    function render(){
      const q=input.value.trim().toLowerCase();
      const visible=entries.filter(o=>[tag(o),name(o),o.r.title,o.r.alias,o.r.journal].join(' ').toLowerCase().includes(q));
      list.innerHTML=visible.map(o=>`<button class="plain" data-vd-id="${o.f.id}">
        <small>${tag(o)}${rank(o)<2?'　同组':''}</small><strong>${esc(name(o))}</strong>
        ${name(o)===o.r.title?'':'<span>'+esc(o.r.title)+'</span>'}</button>`).join('')
        ||'<p class="empty">没有可选版本。可在文献详情添加「其他版本」。</p>';
      list.scrollTop=0;
    }
    list.onclick=e=>{
      const b=e.target.closest('[data-vd-id]');if(!b)return;
      d.close();select(entries.find(o=>o.f.id===+b.dataset.vdId));
    };
    input.oninput=render;
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('button',list)?.click();};
    render();input.focus();
  }
  async function preview(box,o,p,epoch){
    const d=windowBox('vd-preview','原文 · 第 '+p.page+' 页',`
      <div class="vd-show"><span>${esc(name(o))}</span><button data-vd-open>打开阅读器</button></div>
      <div class="vd-paper" role="status">正在读取本机 PDF…</div>`);
    const area=$('.vd-paper',d);
    $('[data-vd-open]',d).onclick=()=>{
      if(state.epoch!==epoch)return;
      d.close();box.close();
      openDesk(o.r.id,{digest:o.f.digest,page:p.page,proof:[p.rect],solo:true});
    };
    try{
      const im=await api('evidence-page',{epoch,paper:o.r.id,digest:o.f.digest,page:p.page,rects:[p.rect]});
      if(!d.open)return;
      const [x,y,u,v]=p.rect;
      area.innerHTML=`<div class="v-raster"><img alt="原文第 ${p.page} 页" src="data:image/jpeg;base64,${im.jpg}">
        <i style="left:${x*100}%;top:${y*100}%;width:${100*(u-x)}%;height:${100*(v-y)}%"></i></div>`;
      await $('img',area).decode();
      area.scrollTop=y*area.scrollHeight-.25*area.clientHeight;
    }catch(e){area.textContent=e.message;}
  }
  function open(id,digest=''){
    if($('dialog.vd-box[open]'))return;
    const options=state.records.flatMap(r=>[r,...r.files.filter(f=>f.kind==='其他版本')]
      .filter(f=>f.digest).map(f=>({r,f})));
    if(options.length<2){toast('请先在文献详情添加其他版本，或导入另一份 PDF。');return;}
    const epoch=state.epoch;
    const picks=[options.find(x=>x.r.id===+id&&x.f.digest===digest)||options.find(x=>x.r.id===+id),null];
    const box=windowBox('vd-box','版本差异',`<div class="vd-choices">
      <button data-vd-pick="0"></button>
      <button class="plain" data-vd-swap aria-label="交换两个版本" title="交换两个版本">⇄</button>
      <button data-vd-pick="1"></button><button data-vd-run class="primary">比较版本</button>
      </div><div class="vd-hint" role="status"></div><div class="vd-filter"></div>
      <div class="vd-rows"></div><div class="vd-paging"></div>`);
    const q=sel=>$(sel,box),run=q('[data-vd-run]'),hint=q('.vd-hint'),filters=q('.vd-filter'),
      area=q('.vd-rows'),paging=q('.vd-paging'),choice=q('.vd-choices');
    let pairs=[],rows=[],page=0,section='',kind='all',phrase='',touched=false;
    function group(o){
      const ids=new Set(o?[o.r.id]:[]);
      for(let n=-1;n!==ids.size;){
        n=ids.size;
        for(const [a,b] of pairs)if(ids.has(a)||ids.has(b)){ids.add(a);ids.add(b);}
      }
      return ids;
    }
    function reset(){
      const classes=group(picks[0]);
      for(const [i,o] of picks.entries()){
        const b=q('[data-vd-pick="'+i+'"]');
        const label=i?'对照版本':'原版本';
        b.innerHTML=`<small>${label}${o?'　'+tag(o):''}</small><span>${o?esc(name(o)):'选择文献或版本…'}</span>`;
        b.title=o?name(o)+'\n'+o.r.title:label;
      }
      run.disabled=!picks.every(Boolean);
      q('[data-vd-swap]').disabled=run.disabled;
      hint.textContent=(run.disabled?'可直接选择另一篇独立文献。':classes.has(picks[1].r.id)?'同组版本。':'独立文献，请核对比较顺序。')+
        '左侧为原版本，右侧为对照版本。仅在本机比较 PDF 文字，不修改笔记、批注或分组。';
      filters.replaceChildren();area.replaceChildren();paging.replaceChildren();
      rows=[];kind='all';page=0;phrase='';section='';
      box.classList.remove('vd-active');
    }
    function suggest(){
      const first=picks[0];
      if(!first||picks[1])return;
      const ids=group(first);
      picks[1]=options.find(o=>o.r===first.r&&o.f.digest!==first.f.digest)
        ||options.find(o=>ids.has(o.r.id)&&o.f.digest!==first.f.digest)||null;
    }
    if(!id)picks[0]=options.find(o=>o.r.files.some(f=>f.kind==='其他版本'))||null;
    suggest();reset();
    api('versions',{op:'pairs',epoch}).then(data=>{
      pairs=data.groups;
      if(!box.open||touched||picks[1])return;
      if(!id&&!picks[0])picks[0]=options.find(o=>pairs.some(p=>p.includes(o.r.id)))||options[0];
      suggest();reset();
    }).catch(()=>{});
    for(const b of $$('[data-vd-pick]',box))b.onclick=()=>{
      const index=+b.dataset.vdPick;touched=true;
      choose(options,index,picks,group(picks[1-index]),o=>{
        picks[index]=o;
        if(!index&&!picks[1])suggest();
        reset();
      });
    };
    const migrate=document.createElement('button');migrate.textContent='迁移批注';migrate.dataset.rpPick='';
    run.after(migrate);migrate.onclick=()=>{if(!run.disabled)Relocate.open(picks[0].r.id,picks[0].f.digest,picks[1].f.id);else toast('请先选好两个版本');};
    q('[data-vd-swap]').onclick=()=>{touched=true;picks.reverse();reset();};
    const batch=24;
    function paint(){
      const matches=rows.filter(x=>(!section||x.section===section)&&(!phrase||x.sides.some(p=>p?.text.toLowerCase().includes(phrase))));
      const counts={all:0,edit:0,del:0,add:0,same:0};
      for(const x of matches){counts[x.kind]++;if(x.kind!=='same')counts.all++;}
      for(const b of $$('[data-vd-type]',filters)){
        b.setAttribute('aria-pressed',String(b.dataset.vdType===kind));
        $('small',b).textContent=counts[b.dataset.vdType];
      }
      const items=matches.filter(x=>kind==='all'?x.kind!=='same':x.kind===kind);
      const pages=Math.ceil(items.length/batch);
      const itemsHere=items.slice(page*batch,(page+1)*batch);
      area.innerHTML=itemsHere.map((x,n)=>`<article data-vd-kind="${x.kind}">
        <div class="vd-line"><b>${kinds[x.kind]}</b>${labels[x.section]||'未分节'}</div>
        <div class="vd-sides">${x.sides.map((p,i)=>!p?'<div class="vd-absent">—</div>':`<div>
          <button class="plain" data-vd-preview="${n}" data-side="${i}">${i?'对照':'原版'} · 第 ${p.page} 页 ${icon('arrow')}</button>
          <p>${p.chunks?p.chunks.map(([change,text])=>change?'<mark>'+esc(text)+'</mark>':esc(text)).join(''):esc(p.text)}</p>
          </div>`).join('')}</div></article>`).join('')||
          `<p class="empty">${kind==='all'&&counts.same?'未发现文字变化，可切换到「相同」核对。':'当前条件下没有段落。'}</p>`;
      area.scrollTop=0;
      area.onclick=e=>{
        const b=e.target.closest('[data-vd-preview]');if(!b)return;
        const i=+b.dataset.side;preview(box,picks[i],itemsHere[+b.dataset.vdPreview].sides[i],epoch);
      };
      paging.innerHTML=pages>1?`<button data-vd-prev ${page?'':'disabled'}>上一组</button>
          <span>${page+1} / ${pages}</span><button data-vd-next ${page+1<pages?'':'disabled'}>下一组</button>`:'';
      if(pages>1){
        q('[data-vd-prev]').onclick=()=>{page--;paint();};
        q('[data-vd-next]').onclick=()=>{page++;paint();};
      }
    }
    run.onclick=async()=>{
      touched=true;reset();choice.inert=true;
      hint.textContent='正在本机提取文字并按章节比对段落…';
      try{
        const data=await api('version-diff',{src:picks[0].f.id,dst:picks[1].f.id,epoch,digests:picks.map(o=>o.f.digest)});
        if(!box.open)return;
        rows=data.rows;
        const [a,b]=data.skipped;
        hint.textContent=(a+b?`无文字或无法读取的页面已略过（左 ${a} 页，右 ${b} 页）。`:'')+
          '按章节和文字相似度自动配对。分栏、跨页及格式变化可能影响对齐。点页码核对原文。';
        box.classList.add('vd-active');
        filters.innerHTML=`<select data-vd-section aria-label="按章节筛选"><option value="">全部章节</option>${[...new Set(rows.map(x=>x.section))]
          .map(k=>`<option value="${esc(k)}">${labels[k]||'未分节'}</option>`).join('')}</select>
          <div class="vd-types">${Object.entries(kinds).map(([k,v])=>`<button class="plain" data-vd-type="${k}">${v}<small></small></button>`).join('')}</div>
          <input type="search" data-vd-filter aria-label="筛选段落" placeholder="筛选段落">`;
        q('[data-vd-section]').onchange=e=>{section=e.target.value;page=0;paint();};
        q('[data-vd-filter]').oninput=e=>{phrase=e.target.value.trim().toLowerCase();page=0;paint();};
        for(const b of $$('[data-vd-type]',filters))b.onclick=()=>{kind=b.dataset.vdType;page=0;paint();};
        paint();
      }catch(e){hint.textContent=e.message;}
      finally{choice.inert=false;}
    };
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-v-diff]');if(b)open(+b.dataset.vDiff);
  });
  return {open};
})();
