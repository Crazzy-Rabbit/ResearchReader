'use strict';
const Study=(()=>{
  function tools(header,t,r){
    if($('[data-study-tools]',header))return;
    const wrap=document.createElement('div');wrap.dataset.studyTools='';
    const target=$('[data-split-pdf],[data-supp-compare],[data-focus-paper],[data-fullscreen]',header);
    header.insertBefore(wrap,target);
    const current=()=>{
      const panes=$$('.reader',modal),pane=$('.reader.selected-pane',modal)||panes[0];
      return [t.mode==='pair'&&pane===panes[1]?record(t.other):r,pane.snapshot?.()];
    };
    wrap.innerHTML=`<button class="plain" data-reader-atlas title="浏览当前论文的图表和图注" aria-label="图表浏览">${icon('atlas')}<span>图表</span></button>
      <button class="plain" data-reader-pins aria-label="页内书签" title="添加或查看页内书签">${icon('pin')}<span>书签</span></button>
      ${t.mode==='supp'?`<button class="plain" data-return-notes title="保留左侧正文位置，返回笔记">${icon('read')}正文笔记</button>`:''}`;
    $('[data-reader-atlas]',wrap).onclick=()=>{const [paper,pos]=current();Atlas.open(paper.id,pos?.digest);};
    $('[data-reader-pins]',wrap).onclick=()=>{const [paper,pos]=current();if(!pos)return toast('请等待 PDF 打开');Study.pins(paper,pos);};
    if(t.mode==='single'&&r.files.length){
      const pane=$('.reader',modal),edition=$('[data-part=edition]',pane);
      edition.addEventListener('change',e=>{
        const f=r.files[+edition.value-1],pos=pane.snapshot?.();
        if(f&&(!pos||pos.digest===r.digest)&&!$('.split-copy',modal)){
          e.stopImmediatePropagation();edition.value='0';
          openSupplement(r.id,f.digest,pos,Reading.anchor(f)||{digest:f.digest,page:1});
        }
      },true);
    }
    if(t.mode==='supp'){
      const [left,right]=$$('.reader',modal);
      $('[data-return-notes]',wrap).onclick=()=>openDesk(r.id,left.snapshot?.());
      const b=document.createElement('button');b.className='plain study-side-note';b.textContent='附件与笔记';
      b.title='单独打开右侧 PDF，旁边显示本文的笔记';
      b.onclick=()=>{const pos=right.snapshot?.();if(pos)openDesk(r.id,{...pos,solo:true});};
      $('.pair-title',right).append(b);
    }
  }
  return {tools};
})();


(()=>{
  const docOf=(r,m)=>[r,...r.files].find(f=>f.digest===m.digest);
  const label=(r,m)=>{
    const f=docOf(r,m);
    return (f===r?'正文':f?.edition_name||f?.source?.split('\n')[0].split(/[\\/]/).pop()||f?.kind||'附件')+' · 第 '+m.page+' 页';
  };
  const source=m=>({digest:m.digest,page:m.page,...m.position,proof:m.rects});
  function visit(m){
    const r=record(m.paper),position=source(m);
    if(!r||!docOf(r,m))return toast('原 PDF 不在当前文献库，请刷新后再试。');
    if(m.position&&modal.open&&modal.classList.contains('desk')){
      const pane=$$('.reader',modal).find(el=>el.snapshot?.()?.digest===m.digest);
      if(pane){$('[data-part=paper-view]',pane).jumpSource(position);return;}
    }
    openDesk(r.id,position);
  }
  const pinsApi=(id,data)=>api('bookmarks/'+id,data?{...data,epoch:state.epoch}:undefined);
  async function drop(item){
    if(!await ask('删除这个书签？',item.title+' · 只移除书签，保留阅读位置和笔记。','删除书签',true))return;
    return pinsApi(item.paper,{id:item.id,rev:item.rev,digest:item.digest,delete:true});
  }
  Study.pins=async(r,pos)=>{
    const epoch=state.epoch,box=document.createElement('dialog');
    box.className='study-pins';box.setAttribute('aria-label','页内书签');
    const q=s=>$(s,box);
    box.innerHTML=`<header><strong>${icon('pin')} 页内书签</strong><button class="plain" title="关闭书签" data-pin-close>${icon('close')}</button></header>
      <div class="pin-top"><p></p><form><input name="title" placeholder="书签名，例如 LD 参考面板" required maxlength="120" autocomplete="off" autofocus><button class="primary" type="submit">添加书签</button></form>
      <div class="error" role="status"></div></div>
      <button class="plain" data-pn-pages>收藏当前页 · 查看跨文献重要页面</button><div class="pin-list"><p>正在打开书签…</p></div>`;
    document.body.append(box);box.showModal();
    q('[data-pn-pages]').onclick=()=>{box.close();Switcher.pages($('.reader.selected-pane',modal)||$('.reader',modal));};
    q('[data-pin-close]').onclick=()=>box.close();box.onclose=()=>box.remove();
    let data=[],edit=null;
    const form=q('form'),name=form.elements.title,submit=q('[type=submit]'),list=q('.pin-list'),error=q('.error');
    const prepare=m=>{
      edit=m;
      q('.pin-top p').textContent=code(r.id)+'   ·   '+label(r,m||pos);
      name.value=m?.title||'';name.focus();name.select();
      submit.textContent=m?'保存名称':'添加书签';error.textContent='';
    };
    const draw=rows=>{
      data=rows;list.innerHTML=rows.length?rows.map(m=>`<div data-pin="${m.id}"><button class="plain" data-pin-go><b>${esc(m.title)}</b><small>${esc(label(r,m))}</small></button>
        <button class="plain" data-pin-edit title="修改书签名">${icon('edit')}</button><button class="plain" data-pin-remove title="删除书签">${icon('close')}</button></div>`).join(''):'<p>在同一篇文献中可以保存多个位置，正文和附件分别记录。</p>';
    };
    form.onsubmit=async e=>{
      e.preventDefault();if(submit.disabled||state.epoch!==epoch)return;
      if(!name.value.trim()){error.textContent='请填写书签名';return;}
      submit.disabled=true;
      try{
        const target=edit?{id:edit.id,digest:edit.digest,rev:edit.rev}:pos;
        draw(await pinsApi(r.id,{...target,title:name.value.trim()}));prepare(null);
      }catch(err){error.textContent=err.message;}finally{submit.disabled=false;}
    };
    list.onclick=async e=>{
      const row=e.target.closest('[data-pin]');if(!row||epoch!==state.epoch||submit.disabled)return;
      const m=data.find(v=>v.id===+row.dataset.pin);
      if(e.target.closest('[data-pin-go]')){box.close();visit(m);}
      if(e.target.closest('[data-pin-edit]'))prepare(m);
      if(e.target.closest('[data-pin-remove]')){
        try{const rows=await drop(m);if(rows){draw(rows);prepare(null);}}catch(err){error.textContent=err.message;}
      }
    };
    prepare(null);submit.disabled=true;
    try{draw(await pinsApi(r.id));}catch(err){error.textContent=err.message;}finally{submit.disabled=false;}
  };
  const settings={study:{mode:'marks',q:'',project:'',tint:'',category:'',topic:'',solved:'',sort:'new',limit:36},review:{mode:'notes',q:'',project:'',limit:32}};
  let seq=0,instance;
  const projectOptions=()=>'<option value="">全部项目</option>'+state.projects.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
  const input=(placeholder)=>`<label class="st-search">${icon('search')}<input type="search" data-st-field="q" placeholder="${placeholder}" aria-label="${placeholder}"></label>`;
  function toolbar(root,form,update){
    for(const f of $$('[data-st-field]',root)){
      const k=f.dataset.stField;
      f.value=form[k];
      if(f.value!==form[k])f.value=form[k]='';
      f[f.tagName==='SELECT'?'onchange':'oninput']=()=>{form[k]=f.value;form.limit=36;update();};
    }
  }
  function tabs(modes,f){
    return `<div class="st-tabs">${modes.map(([k,label])=>`<button data-st-tab="${k}" aria-pressed="${f.mode===k}">${label}</button>`).join('')}</div>`;
  }
  function paint(value,q){
    if(!q.trim())return esc(value);
    const pattern=new RegExp('('+q.trim().replace(/[.*+?^$`{}()|[\]\\]/g,'\\$&')+')','ig');
    return String(value||'').split(pattern).map((x,i)=>i%2?`<mark>${esc(x)}</mark>`:esc(x)).join('');
  }
  const match=(r,term,more='')=>[r.title,r.alias,code(r.id),r.journal,r.category,r.tags,more].join('\n').toLowerCase().includes(term.trim().toLowerCase());
  const more=(len,n)=>len>n?`<button class="st-more" data-st-more>再显示 ${Math.min(len-n,36)} 条</button>`:'';
  const noResults=`<div class="st-blank"><strong>没有符合条件的记录</strong><button class="plain" data-st-reset>清除筛选</button></div>`;
  const reset=f=>{Object.assign(f,{q:'',project:'',tint:'',category:'',topic:'',solved:'',limit:36});};
  function showLibrary(root,data,palette){
    const f=settings.study,colors=palette.colors;
    const mode=f.mode,books=mode==='bookmarks',questions=mode==='questions';
    const all=(books?data.bookmarks:data.marks).filter(m=>record(m.paper)&&(!questions||m.tint==='red'));
    const modes=[['marks','全部批注'],['questions','阅读疑问'],['bookmarks','页内书签']];
    const colorNames=Object.keys(colors);
    root.innerHTML=`<div class="st-line">${tabs(modes,f)}
      <select data-st-field="sort" aria-label="排序"><option value="new">最近添加</option><option value="paper">按文献与页码</option><option value="time">按阅读日期</option></select></div>
      <div class="st-filter">${input(books?'搜索书签名、文献或别名':'搜索原文、个人批注、标题或别名')}
      <select data-st-field="project" aria-label="科研项目">${projectOptions()}</select>
      <select data-st-field="category" aria-label="文献分类">${options(categories(),'','全部分类')}</select>
      ${books?'':`<select aria-label="批注分类" data-st-field="topic"><option value="">全部批注分类</option><option value="none">未分类</option>${data.topics.map(k=>`<option>${esc(k)}</option>`).join('')}</select>`}
      ${questions?'<select data-st-field="solved" aria-label="疑问状态"><option value="">全部状态</option><option value="active">待理解</option><option value="done">已解决</option></select>':''}</div>
      <div class="st-line st-meta"><div class="st-tones">${mode!=='marks'?'':['',...colorNames].map(t=>`<button class="plain" data-st-tint="${t}" data-tint="${t}" aria-pressed="${f.tint===t}">${t?`<i></i>${esc(colors[t][0])}`:'全部颜色'}</button>`).join('')}</div><span class="st-count"></span></div>
      <section class="st-results"></section>`;
    const result=$('.st-results',root);
    function filtered(m){
      const r=record(m.paper);
      if(f.project&&!r.projects.includes(+f.project))return false;
      if(f.category&&![r.category,r.section,...r.files.map(x=>x.category),...tagsOf(r),...alsoPub(r)].includes(f.category))return false;
      if(!books&&f.topic&&f.topic!==(m.topic||'none'))return false;
      if(mode==='marks'&&f.tint&&f.tint!==m.tint)return false;
      if(questions&&f.solved&&(f.solved==='done')!==!!m.solved_at)return false;
      return match(r,f.q,[m.title,m.quote,m.note,label(r,m),colors[m.tint]?.[0]].join('\n'));
    }
    function draw(){
      const rows=all.filter(filtered);
      if(f.sort==='paper')rows.sort((a,b)=>a.paper-b.paper||a.digest.localeCompare(b.digest)||a.page-b.page);
      if(f.sort==='time')rows.sort((a,b)=>record(b.paper).read_date.localeCompare(record(a.paper).read_date));
      $('.st-count',root).textContent=new Set(rows.map(m=>m.paper)).size+' 篇文献 · '+rows.length+' 条';
      for(const b of $$('[data-st-tint]',root))b.setAttribute('aria-pressed',String(f.tint===b.dataset.stTint));
      if(!rows.length){
        result.innerHTML=all.length?noResults:`<section class="st-blank">${icon(books?'pin':questions?'question':'study')}
          <strong>${books?'把常看的段落留在这里':questions?'用红色标记值得再想一想的地方':'把不同文章的批注放在一起看'}</strong>
          <span>${books?'在阅读器顶部选择「书签」，输入名称即可。':questions?'在 PDF 中标红后，可以在这里切换「待理解」与「已解决」。':'打开文献，选中文字并标记颜色。摘录与个人理解会自动汇集到这里。'}</span>
          <button data-st-library>${icon('library')}浏览文献</button></section>`;return;
      }
      result.innerHTML=`<div class="st-grid ${books?'st-short':''}">${rows.slice(0,f.limit).map(m=>{
        const r=record(m.paper);
        return `<article class="st-card" data-st-item="${m.id}" data-tint="${m.tint||'bookmark'}">
          <div class="st-label"><span><i></i>${books?'页内书签':esc(colors[m.tint]?.[0])}</span>
          <button class="plain" data-st-open title="返回对应的 PDF 位置">${esc(label(r,m))} ↗</button></div>
          <button class="plain st-quote" data-st-open>${paint(books?m.title:m.quote||'手绘标记 · 查看原页',f.q)}</button>
          ${m.note?`<div class="st-comment">${paint(m.note,f.q)}</div>`:''}
          <footer><button class="plain st-source" data-record="${r.id}" title="${esc(r.title)}"><b>${code(r.id)}</b> ${paint(r.alias||r.title,f.q)}</button>
          <div>${books?'':`<select aria-label="设置批注分类" data-mark-topic><option value="">未分类</option>${data.topics.map(k=>`<option ${m.topic===k?'selected':''}>${esc(k)}</option>`).join('')}</select><button class="plain" data-st-copy title="复制原文与个人批注">${icon('copy')}</button>`}
          ${m.tint==='red'?`<button class="plain st-solved" data-st-solve aria-pressed="${!!m.solved_at}" title="${m.solved_at?'改为待理解':'标为已解决'}">${m.solved_at?'已解决':'待理解'}</button>`:''}
          ${books?'<button class="plain" data-st-remove>删除</button>':''}</div></footer></article>`;
      }).join('')}</div>`+more(rows.length,f.limit);
    }
    toolbar(root,f,draw);draw();
    result.onchange=async e=>{
      const field=e.target.closest('[data-mark-topic]');if(!field)return;
      const m=all.find(x=>x.id===+field.closest('article').dataset.stItem);
      field.disabled=true;
      try{
        const res=await api('focus',{epoch:data.epoch,op:'topic',mark:m.id,rev:m.rev,previous:m.topic,topic:field.value});
        m.topic=res.topic;LinkDesk.reload();
        if(result.isConnected)draw();
        if(view==='study')await Study.render('study');
      }catch(err){field.value=m.topic;toast(err.message);}
      finally{field.disabled=false;}
    };
    root.onclick=async e=>{
      const b=e.target.closest('button');if(!b)return;
      const d=b.dataset;
      if(d.stTab){f.mode=d.stTab;f.limit=36;showLibrary(root,data,palette);return;}
      if(d.stTint!==undefined){f.tint=d.stTint;f.limit=36;draw();return;}
      if('stReset' in d){reset(f);showLibrary(root,data,palette);return;}
      if('stMore' in d){f.limit+=36;draw();return;}
      if('stLibrary' in d){go('library');return;}
      const m=all.find(v=>v.id===+b.closest('article')?.dataset.stItem);
      if(!m)return;
      if('stOpen' in d)visit(m);
      if('stCopy' in d){
        const r=record(m.paper);
        await navigator.clipboard.writeText([m.quote,m.note,code(r.id)+' · '+r.title+' · '+label(r,m)].filter(Boolean).join('\n'));
        toast('已复制到剪贴板');
      }
      if('stSolve' in d){
        b.disabled=true;
        try{
          const res=await api('question/'+m.id,{epoch:data.epoch,rev:m.rev,previous:m.solved_at,solved:!m.solved_at});
          m.solved_at=res.solved_at;LinkDesk.reload();draw();toast(m.solved_at?'已标为已解决':'已恢复为待理解');
        }finally{b.disabled=false;}
      }
      if('stRemove' in d&&await drop(m))Study.render('study');
    };
  }
  function showReview(root,data){
    const f=settings.review,totals=new Map();
    for(const m of data.marks){
      const stats=totals.get(m.paper)||{count:0,key:0};
      stats.count++;if(m.tint==='yellow')stats.key++;
      totals.set(m.paper,stats);
    }
    const end=new Date(state.today+'T23:59:59.999'),start=new Date(end);
    start.setDate(start.getDate()-30);
    const cutoff=new Date(end);cutoff.setDate(1);cutoff.setMonth(cutoff.getMonth()-1);
    cutoff.setDate(Math.min(end.getDate(),new Date(end.getFullYear(),end.getMonth(),0).getDate()));
    const info=state.records.map(r=>{
      const docs=[r,...r.files].sort((a,b)=>Reading.progress(b).tick-Reading.progress(a).tick);
      const last=docs[0],progress=Reading.progress(last),day=r.read_date?new Date(r.read_date+'T12:00:00').getTime():0;
      const when=Math.max(day,Math.floor((progress.tick||0)/1000));
      const stats=totals.get(r.id)||{count:0,key:0},draft=state.drafts[r.id]?.data||{};
      const written=[r,draft].some(obj=>notes.some(k=>obj[k]?.trim())||obj.images?.length||
          Object.values(obj.template?.fields||{}).some(x=>String(x||'').trim()));
      return {r,last,progress,when,stats,written,day};
    }).sort((a,b)=>b.when-a.when);
    const modes=[
      ['notes','待整理','近 30 天打开或标为已读，尚未写笔记的文献。',o=>o.when>start&&!o.written],
      ['star','收藏未读','已收藏，尚未标为已读。',o=>o.r.favorite&&!o.r.read_date],
      ['key','重点待精读','有黄色批注，尚未标为精读。',o=>o.stats.key&&Reading.progress(o.r).depth!=='精读'],
      ['month','一个月前','以阅读日期为准，查看至少一个月前读过的文章。',o=>o.day&&o.day<=cutoff],
      ['project','按项目回顾','按最近阅读顺序汇集所选项目的文献。',o=>o.r.projects.length]
    ];
    const active=modes.find(m=>m[0]===f.mode);
    root.innerHTML=`<div class="st-line">${tabs(modes,f)}</div><div class="st-filter">
      ${input('检索文献编号、别名、标题或期刊')}<select data-st-field="project" aria-label="科研项目">${projectOptions()}</select></div>
      <div class="st-line st-meta"><span>${active[2]}</span><span class="st-count"></span></div><div class="st-review"></div>`;
    const board=$('.st-review',root);
    function draw(){
      const rows=info.filter(o=>active[3](o)&&(!f.project||o.r.projects.includes(+f.project))&&match(o.r,f.q));
      $('.st-count',root).textContent=rows.length+' 篇';
      if(!rows.length){
        board.innerHTML=f.project||f.q?noResults:`<div class="st-blank">${icon('review')}<strong>这里暂时没有文献</strong><span>试试上方其他回顾方式，或到文献总表打开一篇。</span><button data-st-library>文献总表</button></div>`;return;
      }
      board.innerHTML=`<div class="panel st-sheet">${rows.slice(0,f.limit).map(({r,last,progress,when,stats,written})=>{
        const name=r.alias||r.title;
        const recent=when?new Date(when).toLocaleDateString('zh-CN',{year:'numeric',month:'numeric',day:'numeric'}):'未打开';
        return `<article data-st-paper="${r.id}">
          <div><small><b>${code(r.id)}</b> ${esc(r.journal||r.category)} · ${recent}</small>
          <button class="plain st-title" data-record="${r.id}">${paint(name,f.q)}</button>
          ${name===r.title?'':`<small>${paint(r.title,f.q)}</small>`}
          <div class="st-facts">${[r.project_names,progress.page?label(r,{digest:last.digest,page:progress.page}):'',stats.count?stats.count+' 条批注':'',hasDraft(r.id)?'有草稿':written?'已记录笔记':'',Reading.progress(r).depth].filter(Boolean).map(v=>`<span>${esc(v)}</span>`).join('')}</div></div>
          <div>${Reading.queueButton(r)}${r.pdf?`<button data-st-resume="${r.id}">${icon('read')}${progress.page?'继续阅读':'打开文献'}</button>`:`<button data-edit="${r.id}">阅读笔记</button>`}</div></article>`;
      }).join('')}</div>`+more(rows.length,f.limit);
    }
    toolbar(root,f,draw);draw();
    root.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      const d=b.dataset;
      if(d.stTab){f.mode=d.stTab;f.limit=36;showReview(root,data);}
      if('stReset' in d){reset(f);showReview(root,data);}
      if('stMore' in d){f.limit+=36;draw();}
      if('stLibrary' in d)go('library');
      if(d.stResume){
        const row=info.find(x=>x.r.id===+d.stResume);
        openDesk(row.r.id,Reading.anchor(row.last));
      }
    };
  }
  Study.render=async mode=>{
    const review=mode==='review',token=++seq;
    heading(review?'阅读回顾':'批注库',review?'回到读过的文章，或挑一篇收藏继续。':'在不同文献之间查找原文、批注与书签。',
      review?`<button data-study-list>${icon('study')}批注库</button>`:`<button data-study-clips>${icon('clips')}知识摘录</button>`);
    $('#heading [data-study-list],#heading [data-study-clips]').onclick=()=>go(review?'study':'clips');
    if(!instance?.isConnected||instance.dataset.studyPage!==mode){
      instance=document.createElement('div');instance.dataset.studyPage=mode;
      instance.innerHTML='<p class="empty">正在打开本地记录…</p>';page.replaceChildren(instance);
    }
    const root=instance;
    const [data,palette]=await Promise.all([api('study'),review?null:api('mark-palette')]);
    if(!root.isConnected||seq!==token||data.epoch!==state.epoch)return;
    if(review)showReview(root,data);else showLibrary(root,data,palette);
  };
  document.addEventListener('close',e=>{
    if(e.target.id==='modal'&&!e.target.open&&instance?.isConnected&&['review','study'].includes(view))Study.render(view);
  },true);
})();
