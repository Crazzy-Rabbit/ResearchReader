'use strict';
const FindText=(()=>{
  const scopes={all:'全部内容',pdf:'PDF 全文',notes:'仅阅读笔记',methods:'仅科研方法库',marks:'仅批注',meta:'书目与摘要'};
  const modes={all:'全部词',paragraph:'同段全部词',any:'任一词',phrase:'完整短语'};
  const sections={body:'不含参考文献',methods:'Methods · 方法',discussion:'Discussion · 讨论',simulation:'Simulation · 模拟',suppmethods:'Supplementary Methods · 补充方法',captions:'图注与表注',abstract:'Abstract · 摘要',intro:'Introduction · 引言',results:'Results · 结果',conclusions:'Conclusion · 结论',references:'References · 参考文献',other:'其他章节'};
  const choices=data=>Object.entries(data).map(([k,v])=>`<option value="${esc(k)}">${esc(v)}</option>`).join('');
  function mark(text,terms){
    const pattern=terms.map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).sort((a,b)=>b.length-a.length).join('|');
    if(!pattern)return esc(text);
    const re=new RegExp('('+pattern+')','giu');
    return text.split(re).map((s,i)=>i%2?'<mark>'+esc(s)+'</mark>':esc(s)).join('');
  }
  function open(initial='',overlay=false,prior=null,at=0){
    const clipped=overlay&&initial.length>250;
    if(clipped)initial=initial.slice(0,250);
    if(prior)initial=prior.q;
    const body=`<form id="all-search">
      <input name="q" required maxlength="250" type="search" aria-label="全库搜索" placeholder="关键词用空格分隔，短语可加双引号" value="${esc(initial)}">
      <select name="scope" aria-label="搜索范围">${choices(scopes)}</select>
      <button class="primary" type="submit">${icon('lens')}搜索</button>
      <div class="ft-options">
       <select name="mode" aria-label="匹配方式">${choices(modes)}</select>
       <select name="section" aria-label="PDF 章节">${choices({'':'全部章节',...sections})}</select>
       <select name="project" aria-label="限定科研项目"><option value="">全部项目</option>${state.projects.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
       <select name="category" aria-label="限定文献分类">${options(unique([...categories(),...state.records.map(r=>r.section)]),'','全部分类')}</select>
       <button type="button" id="ft-store" class="plain">${icon('later')}保存条件</button>
      </div></form>
      <div id="ft-saved"></div><div id="index-progress"></div><div id="full-results"></div>`;
    const host=overlay?document.createElement('dialog'):modal;
    if(overlay){
      host.className='wide ft-overlay';
      host.innerHTML='<header><h2>全库搜索</h2><button class="plain" data-ft-close aria-label="关闭搜索">'+icon('close')+'</button></header>'+body;
      if(clipped)$('header h2',host).textContent='全库搜索 · 已取开头 250 字，可在搜索框中调整';
      document.body.append(host);
      $('[data-ft-close]',host).onclick=()=>host.close();
      host.onclose=()=>host.remove();
      host.showModal();
    }else dialog('全库搜索',body,true);
    const form=$('#all-search',host),fields=form.elements,area=$('#full-results',host),info=$('#index-progress',host),shelf=$('#ft-saved',host);
    const inp=fields.q,scope=fields.scope,section=fields.section,epoch=state.epoch;
    let seq=0;
    const params=()=>Object.fromEntries(new FormData(form));
    async function index(){
      const ix=await api('index-status');
      if(!form.isConnected||!host.open)return;
      info.innerHTML=`${ix.busy?'正在建立本地索引':'本地索引'}　${ix.indexed} / ${ix.total} 份 PDF · ${ix.pages.toLocaleString()} 个文字页 · 已分析 ${ix.classified} 份目录　
        ${ix.empty?ix.empty+' 份无文字层　':''}${ix.busy?'':'<button class="plain" id="check-index">检查更新</button>'}`;
      if(ix.busy)setTimeout(index,2200);
      else $('#check-index',host).onclick=async()=>{await api('index-refresh',{});index();};
    }
    async function find(p=1){
      const body=params(),i=++seq;
      if(!body.q.trim()){area.replaceChildren();return;}
      area.innerHTML='<p class="empty">正在搜索本地文献…</p>';
      let res;
      try{res=await api('fulltext',{...body,page:p});}
      catch(e){if(seq===i)area.textContent=e.message;return;}
      if(seq!==i||!form.isConnected)return;
      const summary=[res.papers?res.papers+' 篇文献':'',res.cards?res.cards+' 张方法卡':'',res.total+' 条结果'].filter(Boolean);
      const note=body.mode==='paragraph'?'按 PDF 文字块或单个笔记、方法字段匹配。':section.value?'按本地文字层识别章节，非标准排版可能有遗漏。':'';
      area.innerHTML=`<div class="search-total">${summary.join(' · ')} <small>${note}</small>${res.pdf_count?`<button type="button" id="pt-start" title="依次浏览匹配的 PDF 原文">${icon('read')}连续阅读 · ${res.pdf_count}</button>`:''}</div>`+
        res.items.map((h,j)=>{
          const r=record(h.id);
          const labels=[r?code(r.id):'',h.label,sections[h.section],h.caption,h.page?'第 '+h.page+' 页':''].filter(Boolean);
          return (r||h.card)?`<button class="full-hit" data-hit="${j}">
            <span>${labels.map(x=>esc(x)).join(' · ')}</span>
            <b>${esc(h.card?h.title:r.alias||r.title)}</b><span>${mark(h.text,res.terms)}</span></button>`:'';
        }).join('')+(res.total?`<div class="web-pager">${p>1?'<button data-dir="-1">上一页</button>':''}${res.total>p*30?'<button data-dir="1">下一页</button>':''}</div>`:'<div class="empty">未找到结果。可改为「任一词」或取消章节限定。</div>');
      const launch=(n,hit)=>{
        if(StudioTabs.busy())return;
        if(overlay)host.close();
        Passages.start(body,res,n,hit);
      };
      const read=$('#pt-start',area);
      if(read)read.onclick=()=>launch(0,res.items.find(h=>h.pdf_index===0));
      if(prior){
        const target=$('[data-hit="'+res.items.findIndex(h=>h.pdf_index===at)+'"]',area);
        if(target){target.classList.add('pt-return');requestAnimationFrame(()=>target.scrollIntoView({block:'center'}));}
        prior=null;
      }
      for(const el of $$('[data-hit]',area))el.onclick=()=>{
        const h=res.items[el.dataset.hit];
        if(h.pdf_index!=null){launch(h.pdf_index,h);return;}
        if(overlay){
          if($('[data-pasting],form[inert]',modal))return;
          host.close();
        }
        if(h.card)MethodDesk.showCard(h.card);
        else if(h.page)openDesk(h.id,{digest:h.digest,page:h.page,proof:h.proof,query:h.proof?.length||h.label.endsWith('OCR')?'':h.query});
        else if(h.label.startsWith('对读 L'))compareDesk(h.id,+h.label.slice(4));else detail(h.id);
      };
      for(const b of $$('[data-dir]',area))b.onclick=()=>find(p+Number(b.dataset.dir));
      host.scrollTop=0;
    }
    function saved(){
      const saved=state.reading.queries;
      shelf.hidden=!saved.length;
      shelf.innerHTML=saved.map((s,i)=>{
        const context=[modes[s.mode],scopes[s.scope],sections[s.section],state.projects.find(p=>String(p.id)===s.project)?.name,s.category].filter(Boolean);
        const suffix=sections[s.section]?.split(' · ')[0]||(s.scope==='methods'?'方法库':'');
        return `<div><button class="plain" data-recall="${i}" title="${esc(context.join(' · '))}">${esc(s.q)}${suffix?' · '+esc(suffix):''}</button><button class="plain" title="移除检索条件" data-drop-filter="${s.id}">×</button></div>`;
      }).join('');
      for(const b of $$('[data-recall]',shelf))b.onclick=()=>{
        let absent=false;
        for(const [k,v] of Object.entries(saved[+b.dataset.recall]))if(k!=='id'){
          fields[k].value=v;
          if(v&&!fields[k].value){absent=true;fields[k].selectedIndex=0;}
        }
        if(absent){area.textContent='原项目或分类已更名，请重新选择。';return;}
        find();
      };
      for(const b of $$('[data-drop-filter]',shelf))b.onclick=()=>sync({remove:+b.dataset.dropFilter});
    }
    async function sync(data){
      const rows=await api('saved-search',{...data,epoch});
      if(epoch!==state.epoch)return;
      state.reading.queries=rows;saved();
    }
    $('#ft-store',host).onclick=()=>{if(form.reportValidity())sync(params());};
    form.onsubmit=e=>{e.preventDefault();find();};
    form.onchange=e=>{
      if(e.target===inp)return;
      if(e.target===section&&section.value)scope.value='pdf';
      if(e.target===scope&&scope.value!=='pdf')section.value='';
      find();
    };
    if(prior){
      for(const k of ['scope','mode','section','project','category'])fields[k].value=prior[k]||'';
    }else if(overlay)fields.mode.value='phrase';
    inp.focus();saved();index();if(initial)find(Math.floor(at/30)+1);
  }
  return {open,mark,sections};
})();
