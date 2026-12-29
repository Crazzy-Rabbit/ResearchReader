'use strict';
const studioIcons={
  pin:'M15 3l6 6m-5-5-7 4-2-1-2 2 10 10 2-2-1-2 4-7M3 21l7-7',
  adjust:'M3 6h3m4 0h11M3 18h11m4 0h3M3 12h9m4 0h5M6 4h4v4H6zM12 10h4v4h-4zM14 16h4v4h-4z',
  scan:'M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M8 9V8h8v1m-4-1v8m-2 0h4',
  manuscript:'M4 4h12v5M4 4v16h8m-4-12h4m-4 4h2m4 4 6-6 2 2-6 6-3 1z',
  network:'M9 6a3 3 0 1 0 6 0 3 3 0 1 0-6 0ZM2 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0ZM16 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0ZM6 15l4-6m4 0 4 6M8 18h8',
  duplicates:'M9 3h11v13h-4M4 8h11v13H4zm3 4h5m-5 4h3',
  return:'M10 5l-7 7 7 7M3 12h18',
  resources:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0Zm0 0v12a8 3 0 1 0 16 0V6M4 12a8 3 0 1 0 16 0',
  evidence:'M9 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-4M9 3h6v4H9zm-1 11 3 3 5-6',
  left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',
  expand:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  shrink:'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4',
  focus:'M9 4H6a2 2 0 0 0-2 2v3m0 6v3a2 2 0 0 0 2 2h3m6 0h3a2 2 0 0 0 2-2v-3m0-6V6a2 2 0 0 0-2-2h-3m-6 8a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  edit:'M12 5H6a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-6M9 15l.7-3.7 8.4-8.4a2.12 2.12 0 0 1 3 3l-8.4 8.4L9 15Zm7.2-10.2 3 3',
  library:'M4 4h4v16H4zM11 4v16M14.4 5.2 18.3 4 22 18.8 18 20Z M4 8h4M4 16h4',
  methods:'M8 3h8M10 3v6L4 19q-.8 2 1.5 2h13q2.3 0 1.5-2L14 9V3M8 13q2.5-1.5 4.5 0t4.5 0M10 17h.1',
  clips:'M7 4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V4ZM3 7v12a2 2 0 0 0 2 2h10M11 7h6m-6 4h4',
  stats:'M4 18v-5q0-1 1-1h1q1 0 1 1v5q0 1-1 1H5q-1 0-1-1ZM10 18V5q0-1 1-1h1q1 0 1 1v13q0 1-1 1h-1q-1 0-1-1ZM16 18V9q0-1 1-1h1q1 0 1 1v9q0 1-1 1h-1q-1 0-1-1Z',
  meeting:'M3 4h18M5 4v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4M12 16v2l-4 3m4-3 4 3M8 12l3-3 2 2 3-3',
  star:'m12 2 3.15 6.35 7 .99-5.06 5 1.19 7.04L12 18l-6.28 3.38 1.19-7.04-5.06-5 7-.99Z',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 13q.2 2 2 2h8q1.8 0 2-2l1-13M10 10v7m4-7v7',
  panel:'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2ZM9 3v18M6 7h.01M6 11h.01',
  quote:'M5 6h5v6q0 6-5 7v-2q3-1 3-5H4V6ZM15 6h5v6q0 6-5 7v-2q3-1 3-5h-4V6Z',
  pair:'M3 5h7v14H3ZM14 5h7v14h-7Z',
  question:'M5.5 17.5 4 21l5-1.5q1.3.5 3 .5a9 8.5 0 1 0-6.5-2.5M10 9a2.1 2.1 0 1 1 3 2q-1 .4-1 1.5M12 15.5h.01',
  findings:'m12 3 9 5-9 5-9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
  insight:'M9 17v-1.2a7 7 0 1 1 6 0V17zm1 4h4m-2-4v-6m-2-2 2 2 2-2',
  read:'M12 20c-3-2.5-6-3-10-2V5q6-2 10 2 4-4 10-2v13q-6-1.5-10 2V7',
  journal:'M6 4h13a1 1 0 0 1 1 1v15H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 4v16m4-11h4',
  lens:'M16 9.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM14 14l6.5 6.5',
  saved:'M3 16A5 5 0 0 1 6 8a7 7 0 0 1 13 1 5 5 0 0 1-1 10H8M9 14l2 2 4-5'
};
function studioBar(){
  document.body.dataset.view=view;
  $('#topbar').innerHTML=`<button id="hide-rail" title="收起或展开侧栏">${icon('panel')}</button>
  <span class="trail-label">${esc(scopeName()||views[view]||'回收站')}</span>
  <button id="universal">${icon('lens')}<span>搜索文献、笔记与 PDF 全文</span><kbd>Ctrl K</kbd></button>
  <button id="typography" title="笔记字体与行距" aria-label="笔记排版">Aa</button>
  <button id="appearance" title="切换外观">${icon(document.documentElement.dataset.theme==='dark'?'sun':'moon')}</button>`;
  Polish.toggleButton();
  $('#typography').onclick=e=>Comfort.menu(e.currentTarget);
  $('#appearance').onclick=()=>{theme(document.documentElement.dataset.theme==='dark'?'light':'dark');studioBar();};
  $('#universal').onclick=()=>globalSearch();
  $('#projects').ontoggle=()=>localStorage.setItem('project-open',$('#projects').open?'1':'0');
}
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&state&&!modal.open){
    e.preventDefault();globalSearch();
  }
});
function pickCompare(rows){
  const opts=rows.filter(r=>r.pdf);
  if(!opts.length){toast('请先选择有 PDF 的文献');return;}
  dialog('双篇对读 · 选择第一篇',`<input type="search" id="first-compare" placeholder="搜索标题、编号或别名"><div id="pair-first"></div>`);
  const el=$('#first-compare');
  el.oninput=()=>{
    const q=el.value.trim().toLowerCase();
    $('#pair-first').innerHTML=opts.filter(r=>nameMatches(r,q)||code(r.id).toLowerCase().includes(q)).map(r=>`<button class="card" data-first="${r.id}"><span class="num">${code(r.id)}</span><span>${aliasLabel(r)}${esc(r.title)}</span></button>`).join('');
  };
  $('#pair-first').onclick=e=>{const btn=e.target.closest('[data-first]');if(btn)compareDesk(+btn.dataset.first);};
  el.oninput();el.focus();
}
function globalSearch(initial=''){FindText.open(initial);}
function setupMentions(form,id){
  const panel=document.createElement('div');
  panel.className='mentions';panel.hidden=true;form.append(panel);
  let current=0,el,pos,end;
  function insert(index){
    const btn=panel.children[index];if(!btn)return;
    el.setRangeText('@'+code(btn.dataset.target)+' ',pos,end,'end');
    el.focus();el.dispatchEvent(new Event('input',{bubbles:true}));panel.hidden=true;
  }
  panel.onmousedown=e=>e.preventDefault();
  panel.onclick=e=>{const b=e.target.closest('button');if(b)insert(+b.dataset.i);};
  form.addEventListener('input',e=>{
    el=e.target;panel.hidden=true;
    if(el.richRoot||!el.matches('textarea:not([name=title])'))return;
    end=el.selectionStart;
    const match=el.value.slice(0,end).match(/[@＠]([^@＠\s]{0,48})$/u);
    if(!match)return;
    const q=match[1].toLowerCase();
    pos=end-match[0].length;
    const hits=state.records.filter(r=>r.id!==id&&(nameMatches(r,q)||code(r.id).toLowerCase().includes(q))).slice(0,6);
    if(!hits.length)return;
    panel.innerHTML=hits.map((r,i)=>`<button type="button" class="${i?'':'selected'}" data-i="${i}" data-target="${r.id}"><b>${code(r.id)}</b><span>${esc(r.alias||r.title)}</span></button>`).join('');
    current=0;panel.hidden=false;
    const b=el.getBoundingClientRect();
    panel.style.left=Math.max(6,Math.min(b.left,innerWidth-panel.offsetWidth-16))+'px';
    panel.style.top=Math.max(8,b.bottom+panel.offsetHeight+12<innerHeight?b.bottom+4:b.top-panel.offsetHeight-4)+'px';
  });
  form.addEventListener('focusout',()=>panel.hidden=true);
  form.addEventListener('keydown',e=>{
    if(panel.hidden||e.isComposing)return;
    if(['Enter','ArrowDown','ArrowUp','Escape'].includes(e.key)){
      e.preventDefault();e.stopPropagation();
      if(e.key==='Enter')insert(current);
      else if(e.key==='Escape')panel.hidden=true;
      else{
        const n=panel.children.length;current=(current+(e.key==='ArrowDown'?1:-1)+n)%n;
        Array.from(panel.children).forEach((b,j)=>b.classList.toggle('selected',current===j));
      }
    }
  });
}
function linkedNote(text){
  return esc(text).replace(/[@＠]L(\d+)\b/ig,(token,n)=>record(n)?`<button class="note-link" data-record="${+n}" title="${esc(record(n).title)}">${token}</button>`:token);
}
function backlinks(r){
  const refs=x=>[...([...notes.map(k=>x[k]),templateText(x)].join(' ')).matchAll(/[@＠]L(\d+)\b/ig)].map(m=>+m[1]);
  const targets=new Set(refs(r));
  const section=(title,rows)=>rows.length?`<div class="backlinks"><b>${title}</b>${rows.map(x=>`<button class="note-link" data-record="${x.id}">${code(x.id)} · ${esc(x.alias||x.title)}</button>`).join('')}</div>`:'';
  return section('笔记引用',state.records.filter(x=>targets.has(x.id)))+section('引用了本文',state.records.filter(x=>refs(x).includes(r.id)));
}
function versionPanel(r){
  const box=$('#versions');
  const files=[r,...r.files];
  box.innerHTML=`<div class="doc-list">${files.filter(f=>f.pdf).map(f=>`<div class="doc-row">
    <button data-file-read="${f.id}" class="plain">${icon('read')}${esc(f.edition_name||f.kind||'正文')}</button>
    <small>${esc((f.source||f.pdf).split('\n')[0].split(/[\\/]/).pop())}</small>
    <button data-file-rename="${f.id}" class="plain">改名</button></div>`).join('')}</div>
    <div id="extra-list"></div>
    <form class="extra-upload"><select name="kind"><option>补充材料</option><option>其他版本</option><option>其他附件</option></select>
    <input name="label" maxlength="65" placeholder="版本名，如 bioRxiv v2">
    <input name="doc" hidden type="file"><button>${icon('clip')}选择文件</button></form>
    <small>版本与补充材料使用 PDF。其他附件支持 Word、Excel、PPT、压缩包、图片和文本，单份不超过 100 MB。</small>
    <div class="error" hidden></div>`;
  const form=$('.extra-upload',box);
  const {kind,label,doc}=form.elements;
  function list(files){
    if(!box.isConnected)return;
    $('#extra-list',box).innerHTML=files.map(x=>`<a class="doc-row" href="/api/file/${x.id}" download>${icon('clip')}${esc(x.name)} <small>${Math.max(1,Math.round(x.size/1024))} KB · 下载</small></a>`).join('');
  }
  api('files/'+r.id).then(list);
  for(const el of $$('[data-file-read]',box))el.onclick=()=>{
    const f=files.find(f=>f.id===+el.dataset.fileRead);
    openDesk(r.id,Reading.anchor(f)||{digest:f.digest,page:1});
  };
  for(const el of $$('[data-file-rename]',box))el.onclick=()=>{
    const file=files.find(f=>f.id===+el.dataset.fileRename);
    const row=el.closest('.doc-row');
    row.innerHTML=`<input placeholder="仅更改显示名" maxlength="65" value="${esc(file.edition_name)}"><button>保存</button>`;
    $('input',row).focus();
    $('button',row).onclick=async()=>{
      replaceRecord(await api('edition/'+r.id,{epoch:state.epoch,file:file.id,name:$('input',row).value}));
      detail(r.id);$('.versions').open=true;
    };
  };
  kind.onchange=()=>label.hidden=kind.value==='其他附件';
  form.onsubmit=e=>{e.preventDefault();doc.accept=kind.value==='其他附件'?'.doc,.docx,.xlsx,.xls,.zip,.pptx,.ppt,.txt,.csv,.tsv,.png,.jpeg,.jpg,.rar,.7z,.gz,.ods,.odt,.rtf':'.pdf';doc.click();};
  doc.onchange=async()=>{
    if(!doc.files.length)return;
    const data=new FormData();data.append('file',doc.files[0]);data.append('epoch',state.epoch);
    form.inert=true;
    try{
      if(kind.value==='其他附件')list(await api('files/'+r.id,data));
      else{
        const info=await api('upload',data);
        const updated=await api('supplements/'+r.id,{...info,epoch:state.epoch,kind:kind.value,edition_name:label.value.trim()});
        replaceRecord(updated);
        if(box.isConnected&&modal.open){detail(r.id);$('.versions').open=true;}
      }
    }catch(err){const error=$('.error',box);error.hidden=false;error.textContent=err.message;}
    finally{form.inert=false;doc.value='';}
  };
}

async function showClips(){
  heading('知识摘录','自动汇总已保存的文字摘录、批注、截图和对比笔记');
  addFigureGallery();
  page.innerHTML='<div id="clips-container"></div>';
  const node=$('#clips-container');
  $('#heading .actions').insertAdjacentHTML('afterbegin',`<button id="knowledge-skill">${icon('journal')}总结入库</button>`);
  $('#knowledge-skill').onclick=()=>Insight.skill('knowledge');
  const [data,summaries]=await Promise.all([api('excerpts'),api('reading-summaries')]);
  if(!node.isConnected)return;
  const items=[];
  const tags=['重要结论','统计模型与公式','Simulation 设计','数据资源','研究局限','科研灵感','图片与表格'];
  function push(item){
    if(!record(item.id))return;
    item.tag=data.labels[item.id+':'+item.key]||'';
    items.push(item);
  }
  for(const x of summaries.filter(x=>x.kind==='knowledge')){
    const ref=x.sources.find(s=>record(s.paper));if(!ref)continue;
    push({id:ref.paper,key:'k'+x.id,kind:'知识总结',text:x.title+'\n\n'+x.body,label:'知识总结',summary:x});
  }
  for(const m of data.marks)push({id:m.paper,key:'m'+m.id,quote:m.quote,rects:m.rects,kind:'批注与标记',text:[m.quote,m.note].filter(Boolean).join('\n')||'画线',tint:m.tint,page:m.page,digest:m.digest,label:m.edition_name||m.kind||'正文'});
  for(const r of state.records){
    for(const im of r.images)push({...im,id:r.id,key:'s'+im.sha+im.field,kind:'图片与表格',text:fields[im.field]});
    for(const variant of Object.values(paperVariants)){
      for(const [key,label] of Object.entries(variant.keys)){
        const text=r.template?.fields?.[key];
        if(text?.trim())push({id:r.id,key:'t'+key,kind:'阅读笔记',text,label,rich:r.rich_notes?.['t:'+key]});
      }
    }
    for(const k of notes){
      for(const match of r[k].matchAll(/([^\n]*?)〔L(\d+) · (正文|补充材料|其他版本) · 第 (\d+) 页(?: · 刊页 [^〕\n]+)?〕/g)){
        const f=[r,...r.files].find(x=>x.id===+match[2]);
        push({id:r.id,key:'q'+k+match[2]+match[4]+match[1].slice(0,60),kind:'文字摘录',quote:match[1],text:match[1],digest:f?.digest,page:+match[4],label:f?.edition_name||match[3]});
      }
      if(r[k].trim())push({id:r.id,key:'n'+k,kind:'阅读笔记',text:r[k],label:fields[k],rich:r.rich_notes?.[k]});
    }
  }
  for(const p of data.pairs)if(record(p.b))push({id:p.a,key:'p'+p.b,kind:'对比笔记',text:p.note,other:p.b,rich:p.rich,label:code(p.b)});
  node.innerHTML=`<div id="clip-filters" class="panel">
    <input type="search" placeholder="检索内容、别名或标题">
    <select id="clip-kind">${options(['知识总结','文字摘录','批注与标记','图片与表格','阅读笔记','对比笔记'],'','全部类型')}</select>
    <select id="clip-tag">${options(tags,'','全部分类')}</select>
    <select id="clip-project"><option value="">全部项目</option>${state.projects.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
    </div><div class="section"><span class="muted" id="clip-result"></span></div><div id="clip-cards"></div>`;
  const grid=$('#clip-cards');
  function paint(){
    const q=$('#clip-filters input').value.toLowerCase(),k=$('#clip-kind').value,project=+$('#clip-project').value,tag=$('#clip-tag').value;
    const shown=items.filter(o=>{
      const r=record(o.id);
      return (!project||r.projects.includes(project))&&(!k||k===o.kind)&&(!tag||tag===o.tag||tag===o.kind)&&
        (!q||nameMatches(r,q)||[code(r.id),o.text,o.label].join(' ').toLowerCase().includes(q));
    });
    $('#clip-result').textContent='共 '+shown.length+' 项';
    grid.innerHTML=shown.map((o,i)=>{
      const r=record(o.id);
      return `<article class="panel clip-card" data-tint="${esc(o.tint)}">
        <div class="clip-meta">${o.kind}<select data-classify="${i}">${options(tags,o.tag,'添加分类')}</select></div>
        ${o.sha?`<button data-zoom="${esc(o.sha)}"><img alt="笔记图片" loading="lazy" src="/api/images/${esc(o.sha)}"></button>`:''}
        <div class="clip-text">${Writing.read(o.text,o.rich)}</div>${o.summary?`<div class="in-summary">${Insight.links(o.summary)}</div>`:''}
        <div class="clip-actions"><button class="plain" data-clip-write="${i}">${icon('manuscript')}加入写作</button>${o.sha?figureClipButton(o):''}<button class="plain" data-clip-proof="${i}">${icon('evidence')}记为证据</button></div>
        <div class="clip-bottom"><button class="plain" data-record="${r.id}">${code(r.id)}　${esc(r.alias||r.title)}</button>
        ${o.other?`<button class="plain" data-other="${i}">${o.id===o.other?'附件对读':'与 '+code(o.other)+' 对读'}</button>`:o.digest?sourceLink(o):`<small>${esc(o.label)}</small>`}</div></article>`;
    }).join('')||(items.length?'<p class="empty">没有符合筛选条件的摘录</p>':`<div class="panel first-clip"><div class="starter-icon">${icon('clips')}</div><strong>把重要的内容留在这里</strong><p>在并排阅读中标记一段文字或框选一张图，就能在这里回看。</p><button id="browse-papers">${icon('library')}选择文献</button></div>`);
    if($('#browse-papers'))$('#browse-papers').onclick=()=>go('library');
    $$('[data-classify]',grid).forEach(el=>el.onchange=async()=>{
      const o=shown[el.dataset.classify];
      await api('excerpts',{epoch:state.epoch,id:o.id,source:o.key,tag:el.value});o.tag=el.value;paint();
    });
    $$('[data-clip-write]',grid).forEach(b=>b.onclick=()=>addToManuscript(shown[+b.dataset.clipWrite]));
    $$('[data-clip-proof]',grid).forEach(b=>b.onclick=()=>newEvidence(shown[+b.dataset.clipProof]));
    $$('[data-other]',grid).forEach(b=>b.onclick=()=>{const o=shown[b.dataset.other];compareDesk(o.id,o.other);});
  }
  $('#clip-filters').oninput=paint;paint();
}
