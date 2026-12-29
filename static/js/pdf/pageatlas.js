'use strict';
// Physical page numbers remain the stable coordinates in links, reading positions and PDF annotations.
const PageAtlas=(()=>{
  const tables=new Map();
  const names={auto:'按停留时间',deep:'已精读',skim:'已浏览',unseen:'未读'};
  const clean=v=>/^[\p{L}\p{N}_.-]{1,16}$/u.test(v||'')?v:'';
  const advance=(v,n)=>v.replace(/\d+$/,s=>String(Number(s)+n).padStart(s.length,'0'));
  function label(digest,n){
    const t=tables.get(digest);
    if(!t)return '';
    const segment=t.ranges.find(x=>x.page<=n&&x.end>=n);
    return segment?advance(segment.label,n-segment.page):t.native[n-1]||'';
  }
  function suffix(digest,n){
    const l=label(digest,n);
    return l&&l!==String(n)?' · 刊页 '+l:'';
  }
  const level=(digest,n,seconds)=>tables.get(digest)?.overrides[n]||
    (seconds>=30?'deep':seconds==null?'unseen':'skim');
  function bind(pane,input,total,current,jump,notify){
    let key='',seq=0,count=0,box;
    total.classList.add('pa-total');
    total.setAttribute('role','button');total.tabIndex=0;
    total.setAttribute('aria-label','刊页与 PDF 页码');
    input.inputMode='text';input.title='输入 PDF 页码或 S1 等刊页，右键设置页码';
    function show(n){
      if(!key)return;
      const l=suffix(key,n);
      const content='/ '+count+(l?'\n'+l.slice(3):'');
      if(total.textContent!==content){
        total.textContent=content;total.classList.toggle('pa-mapped',!!l);
      }
      total.title='PDF 第 '+n+' 页'+l+' · 点击设置刊页或跳转';
      input.title=total.title+'，也可在页码框右键打开';
    }
    const update=e=>{
      if(key&&e.detail===key){show(current());pane.dispatchEvent(new Event('atlaschange'));}
    };
    document.addEventListener('atlasupdate',update);
    function reset(){
      seq++;key='';count=0;box?.close();box=null;
    }
    const announce=sha=>document.dispatchEvent(new CustomEvent('atlasupdate',{detail:sha}));
    async function open(doc,digest){
      reset();key=digest;count=doc.numPages;
      const run=seq;show(current());
      const native=doc.getPageLabels().catch(()=>null);
      try{
        const [data,list]=await Promise.all([api('lens',{op:'atlas',epoch:state.epoch,digest}),native]);
        if(seq!==run)return;
        const old=tables.get(digest);
        if(!old||old.revision<=data.revision)tables.set(digest,{...data,native:(list||[]).map(clean)});
        announce(digest);
      }catch{if(seq===run)total.title='页码对应暂不可用，仍可输入 PDF 页码';}
    }
    function lookup(value){
      const v=value.trim().toLowerCase(),hits=[];
      for(let n=1;n<=count;n++){
        const t=label(key,n);
        if(t&&t.toLowerCase()===v)hits.push(n);
      }
      return hits;
    }
    function goto(v){
      const text=v.trim();input.value=current();
      if(!key||!text)return;
      if(/^\d+$/.test(text)&&+text>=1&&+text<=count){jump(+text);return;}
      const hits=lookup(text);
      if(hits.length===1)jump(hits[0]);
      else if(hits.length)settings(current(),text);
      else notify('找不到这个页码。右键点击页码框，可设置刊页。');
    }
    function settings(page=current(),query=''){
      const digest=key,t=tables.get(key);
      if(!digest||!t)return notify('请等 PDF 和页码加载完成');
      const qlabel=suffix(key,page);
      const rows=t.ranges.map((s,i)=>`<div class="pa-range"><button data-edit="${i}">PDF ${s.page}–${s.end}　刊页 ${s.label}–${advance(s.label,s.end-s.page)}</button><button data-cut="${i}" title="移除此段对应关系">移除</button></div>`).join('');
      const d=box=TempStack.panel('页码与阅读状态',`
        <div class="pa-wrap">
          <div class="pa-meta">PDF 第 ${page} / ${count} 页${qlabel}</div>
          <form class="pa-go"><input aria-label="查找刊页" placeholder="输入刊页，如 1356 或 S1" maxlength="16" required>
            <button class="primary" type="submit">跳转</button></form>
          <div class="pa-results"></div>
          <section><b>本页阅读状态</b><div class="pa-choice">${Object.keys(names).map(k=>`<button data-state="${k}" aria-pressed="${(t.overrides[page]||'auto')===k}">${names[k]}</button>`).join('')}</div>
          <small>自动模式下，前台停留满 30 秒计为长读。只影响本页的显示。</small></section>
          <section><b>刊页对应</b>${rows}
          <form class="pa-set">
            <label>PDF 起页<input name="start" type="number" min="1" max="${count}" required value="${page}"></label>
            <label>PDF 末页<input name="end" type="number" min="1" max="${count}" required value="${count}"></label>
            <label>起始刊页<input name="first" placeholder="如 S1" maxlength="13" required></label>
            <button type="submit">保存</button></form>
            <small>例如 PDF 第 3 页印着 1356，就从第 3 页起填 1356。正文和附件分别设置。</small>
          </section><div class="pa-error" role="alert"></div>
        </div>`);
      const q=sel=>$(sel,d),error=q('.pa-error'),form=q('.pa-set'),go=q('.pa-go');
      const choose=n=>{d.close();if(key===digest)jump(n);};
      go.onsubmit=e=>{
        e.preventDefault();const hits=lookup($('input',go).value);
        if(hits.length===1)return choose(hits[0]);
        q('.pa-results').innerHTML=hits.length?hits.map(n=>`<button data-hit="${n}">PDF 第 ${n} 页</button>`).join(''):'未找到对应刊页，请先核对下方设置。';
      };
      let original;
      const edit=x=>{
        original=x.page;
        form.elements.start.value=x.page;form.elements.end.value=x.end;form.elements.first.value=x.label;
      };
      const active=t.ranges.find(x=>x.page<=page&&x.end>=page);
      if(active)edit(active);
      let busy=false;
      async function save(body){
        if(busy||key!==digest)return;
        busy=true;
        try{
          const result=await api('lens',{epoch:state.epoch,digest,op:'atlas-save',revision:t.revision,...body});
          tables.set(digest,{...result,native:t.native});announce(digest);
          if(d.isConnected){d.close();notify('已保存');}
        }catch(err){error.textContent=err.message;}finally{busy=false;}
      }
      form.onsubmit=e=>{e.preventDefault();save({replace:original,page:+form.elements.start.value,end:+form.elements.end.value,label:form.elements.first.value.trim()});};
      d.addEventListener('click',e=>{
        const a=e.target.dataset;
        if(a.hit)choose(+a.hit);
        if(a.state)save({page,state:a.state});
        if(a.edit!=null)edit(t.ranges[+a.edit]);
        if(a.cut!=null)save({page:t.ranges[+a.cut].page,remove:true});
      });
      if(query){$('input',go).value=query;go.requestSubmit();}
      else $('input',go).focus();
    }
    total.onclick=()=>settings();
    total.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();settings();}};
    input.oncontextmenu=e=>{e.preventDefault();settings();};
    pane.pageSettings=settings;
    return {open,show,input:goto,reset,close(){reset();document.removeEventListener('atlasupdate',update);}};
  }
  return {bind,level,suffix,label,manual:(key,n)=>tables.get(key)?.overrides[n]};
})();
