'use strict';
// Only structured runs and the readable text are persisted. Pasted HTML is never stored.
const Writing=(()=>{
  const formats=['bold','italic','underline','strike','script','list','formula'];
  const mathOptions={throwOnError:false,trust:false,strict:'ignore',maxExpand:600,maxSize:16};
  const formula=x=>{try{return katex.renderToString(x,mathOptions);}catch{return esc(x);}};
  const plain=ops=>ops.map(o=>typeof o.insert==='string'?o.insert:'$'+o.insert.formula+'$').join('').replace(/\n$/,'');
  const valid=(ops,value)=>Array.isArray(ops)&&ops.length&&plain(ops).trim()===value.trim();
  const tools=[
    ['bold','加粗 · Ctrl B','<b>B</b>'],['italic','斜体 · Ctrl I','<i>I</i>'],
    ['super','上标','x²'],['sub','下标','x₂'],
    ['bullet','项目符号','<svg viewBox="0 0 20 20"><path d="M7 5h10M7 10h10M7 15h10M3 5h.1M3 10h.1M3 15h.1"/></svg>'],
    ['ordered','编号列表','<svg viewBox="0 0 20 20"><path d="M8 6h9M8 14h9M3 4l1-1v5m-2 4q2-2 3 0c.5 1-1 2-3 4h3"/></svg>'],
    ['formula','插入 LaTeX 公式 · Alt M','∑'],['clean','清除格式','Tₓ']
  ];
  function read(text,ops){
    if(!valid(ops,text||''))return linkedNote(text||'');
    let n=0,line='',content='';
    for(const op of ops){
      const a=op.attributes||{};
      if(typeof op.insert!=='string'){
        line+='<span class="read-math" title="'+esc(op.insert.formula)+'">'+formula(op.insert.formula)+'</span>';continue;
      }
      op.insert.split('\n').forEach((chunk,i)=>{
        if(i){
          n=a.list==='ordered'?n+1:0;
          content+='<span class="read-line">'+(a.list==='bullet'?'•　':n?n+'. ':'')+(line||'<br>')+'</span>';
          line='';
        }
        let v=linkedNote(chunk);
        for(const [k,t] of [['bold','strong'],['italic','em'],['underline','u'],['strike','s']])if(a[k])v='<'+t+'>'+v+'</'+t+'>';
        if(a.script==='super')v='<sup>'+v+'</sup>';if(a.script==='sub')v='<sub>'+v+'</sub>';
        line+=v;
      });
    }
    return '<span class="formatted">'+content+line+'</span>';
  }
  function mathBox(q,range,initial=''){
    const box=document.createElement('dialog');
    box.className='math-entry';
    box.innerHTML=`<header><h2>LaTeX 公式</h2><button class="plain" aria-label="关闭">${icon('close')}</button></header>
      <textarea spellcheck="false" aria-label="输入 LaTeX" placeholder="例如  \\hat{\\beta} = \\frac{\\beta_Y}{\\beta_X}" rows="3"></textarea>
      <div class="math-samples"></div><div class="math-preview" aria-live="polite"></div>
      <div class="section"><small>Ctrl + Enter 确认</small><button class="primary">${initial?'更新公式':'插入公式'}</button></div>`;
    document.body.append(box);
    const field=$('textarea',box), preview=$('.math-preview',box),ok=$('.primary',box);
    function value(){return field.value.trim().replace(/^\${1,2}([\s\S]*?)\${1,2}$/,'$1').trim();}
    function update(){
      const src=value();ok.disabled=true;
      if(!src){preview.textContent='公式预览';return;}
      try{
        katex.render(src,preview,{...mathOptions,throwOnError:true,displayMode:true});
        ok.disabled=false;
      }catch(err){preview.textContent='请检查 LaTeX 语法或括号是否完整';}
    }
    for(const [label,sample] of [['分数','\\frac{a}{b}'],['上下标','x_i^{2}'],['求和','\\sum_{i=1}^{n} x_i'],['希腊字母','\\beta'],['矩阵','\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}']]){
      const b=document.createElement('button');b.textContent=label;b.className='plain';$('.math-samples',box).append(b);
      b.onclick=()=>{field.setRangeText(sample,field.selectionStart,field.selectionEnd,'end');field.focus();update();};
    }
    field.value=initial;
    $('header button',box).onclick=()=>box.close();
    field.oninput=update;
    field.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();ok.click();}};
    let caret=range.index;
    ok.onclick=()=>{
      if(ok.disabled)return;
      const Delta=Quill.import('delta');
      q.history.cutoff();
      q.updateContents(new Delta().retain(range.index).delete(range.length).insert({formula:value()}),'user');
      q.history.cutoff();caret++;box.close();
    };
    box.onclose=()=>{box.remove();if(q.root.isConnected){q.focus({preventScroll:true});q.setSelection(caret,0,'silent');}};
    box.showModal();update();field.focus();field.select();
  }
  function attach(input,ops,caption,form=null){
    if(input.richRoot)return;
    const wrapper=document.createElement('div');
    wrapper.className='writing';wrapper.dataset.writer=input.name||input.dataset.templateKey||'pair';
    wrapper.innerHTML=`<div class="writing-bar" role="toolbar" aria-label="笔记格式">${tools.map(([k,t,v])=>`<button type="button" data-format="${k}" title="${t}" aria-label="${t}">${v}</button>`).join('')}</div><div class="writing-pad"></div>`;
    // Keep native textarea values for the existing draft, clipping and export paths.
    const host=input.closest('label');
    if(host&&host.parentElement.classList.contains('field'))host.after(wrapper);
    else input.after(wrapper);
    const q=new Quill($('.writing-pad',wrapper),{formats,theme:null,modules:{toolbar:false,history:{delay:500,userOnly:true}},placeholder:input.placeholder});
    const root=q.root,bar=$('.writing-bar',wrapper);
    input.hidden=true;input.richRoot=root;root.role='textbox';root.setAttribute('aria-label',caption);
    root.setAttribute('aria-multiline','true');root.setAttribute('spellcheck','false');
    if(valid(ops,input.value))q.setContents(ops,'silent');else q.setText(input.value,'silent');
    q.history.clear();
    let before=input.value,last={index:Math.max(0,q.getLength()-1),length:0},synchronizing=false;
    function encoded(){
      const arr=q.getContents().ops;
      return arr.some(o=>o.attributes||typeof o.insert!=='string')?arr:[];
    }
    input.getRich=encoded;
    function updateBar(){
      const a=q.getFormat(last.index,last.length);
      $$('button',bar).forEach(b=>{
        const k=b.dataset.format;
        b.classList.toggle('lit',!!a[k]||a.script===k||a.list===k);
      });
    }
    q.on('selection-change',r=>{if(r){last=r;updateBar();}});
    function format(k){
      const r=q.getSelection()||last;
      if(k==='formula'){mathBox(q,r);return;}
      q.focus({preventScroll:true});q.setSelection(r,'silent');
      if(k==='clean'){
        if(r.length)q.removeFormat(r.index,r.length,'user');
        else for(const name of formats.slice(0,-1))q.format(name,false,'user');
      }else{
        const name=['super','sub'].includes(k)?'script':['bullet','ordered'].includes(k)?'list':k;
        const current=q.getFormat(r.index,r.length)[name],value=name===k?true:k;
        q.format(name,current===value?false:value,'user');
      }
      updateBar();
    }
    bar.onmousedown=e=>e.preventDefault();
    bar.onclick=e=>{const b=e.target.closest('button');if(b)format(b.dataset.format);};
    root.addEventListener('click',e=>{
      const node=e.target.closest('.ql-formula');if(!node)return;
      const blot=Quill.find(node);
      if(blot)mathBox(q,{index:q.getIndex(blot),length:1},node.dataset.value);
    });
    root.addEventListener('paste',e=>{
      const images=Array.from(e.clipboardData.files||[]).filter(f=>f.type.startsWith('image/'));
      if(images.length){
        e.preventDefault();e.stopImmediatePropagation();
        if(form&&notes.includes(input.name))form.addShots(input.name,images);
        else toast('截图可粘贴到科学问题、研究方法、核心发现或研究启发中');
      }
    },true);
    root.addEventListener('drop',e=>e.preventDefault(),true);
    // The mention popup uses the editor's document offsets (one unit per formula).
    const panel=form?$('.mentions',form):null;
    let match=null,index=0;
    function mention(){
      if(!panel)return;
      const r=q.getSelection();
      if(!r||r.length||!q.hasFocus())return;
      const m=q.getText(Math.max(0,r.index-55),Math.min(55,r.index)).match(/[@＠]([^@＠\s]{0,48})$/u);
      panel.hidden=true;match=null;
      if(!m)return;
      const query=m[1].toLowerCase();
      const hits=state.records.filter(row=>row.id!==form.paperId&&(nameMatches(row,query)||code(row.id).toLowerCase().includes(query))).slice(0,6);
      if(!hits.length)return;
      index=0;match={hits,from:r.index-m[0].length,len:m[0].length};
      panel.innerHTML=hits.map((row,i)=>`<button type="button" data-rich-choice="${i}" class="${i?'':'selected'}"><b>${code(row.id)}</b><span>${esc(row.alias||row.title)}</span></button>`).join('');
      panel.hidden=false;
      const b=root.getBoundingClientRect(),spot=q.getBounds(r.index);
      const left=b.left+(spot?.left||0),y=b.top+(spot?.bottom||18);
      panel.style.left=Math.max(6,Math.min(left,innerWidth-panel.offsetWidth-12))+'px';
      panel.style.top=Math.max(8,y+panel.offsetHeight+8<innerHeight?y+5:y-panel.offsetHeight-28)+'px';
      $$('button',panel).forEach(btn=>btn.onclick=e=>{e.stopPropagation();insert(+btn.dataset.richChoice);});
    }
    function insert(i){
      const m=match;if(!m)return;
      match=null;panel.hidden=true;
      const v='@'+code(m.hits[i].id)+' ',Delta=Quill.import('delta');
      q.updateContents(new Delta().retain(m.from).delete(m.len).insert(v),'user');
      q.setSelection(m.from+v.length,0,'silent');
    }
    root.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(e.altKey&&e.key.toLowerCase()==='m'){e.preventDefault();format('formula');return;}
      if(!match||panel.hidden||!['Enter','ArrowDown','ArrowUp','Escape'].includes(e.key))return;
      e.preventDefault();e.stopImmediatePropagation();
      if(e.key==='Enter')insert(index);
      else if(e.key==='Escape'){panel.hidden=true;match=null;}
      else{
        const n=match.hits.length;index=(index+(e.key==='ArrowDown'?1:-1)+n)%n;
        Array.from(panel.children).forEach((b,i)=>b.classList.toggle('selected',i===index));
      }
    },true);
    root.addEventListener('input',e=>e.stopPropagation());
    q.on('text-change',()=>{
      if(synchronizing)return;
      input.value=before=plain(q.getContents().ops);
      synchronizing=true;
      try{
        if(form)input.dispatchEvent(new Event('input',{bubbles:true}));else input.oninput?.();
      }finally{synchronizing=false;}
      requestAnimationFrame(()=>{if(root.isConnected&&q.hasFocus()){last=q.getSelection()||last;updateBar();mention();}});
    });
    input.addEventListener('input',()=>{
      if(synchronizing||input.value===before)return;
      synchronizing=true;
      const v=input.value;
      if(v.startsWith(before))q.insertText(q.getLength()-1,v.slice(before.length),'user');
      else q.setText(v,'user');
      before=v;synchronizing=false;
      q.setSelection(q.getLength()-1,0,'silent');
    },true);
    root.addEventListener('focus',()=>{wrapper.classList.add('writing-active');});
    root.addEventListener('blur',()=>{wrapper.classList.remove('writing-active');});
  }
  function install(form,r,id){
    form.paperId=id;
    const rich=r.rich_notes||{};
    const fieldsToBind=()=>$$('textarea:not([name=title])',form).filter(t=>t.name||t.dataset.templateKey);
    function setup(){
      for(const t of fieldsToBind()){
        if(t.richRoot||t.closest('[data-sheet-kind][hidden]'))continue;
        const key=t.name||'t:'+t.dataset.templateKey;
        attach(t,rich[key],fields[t.name]||t.placeholder,form);
      }
    }
    form.getRich=()=>{
      const out={};
      for(const t of fieldsToBind()){
        const key=t.name||'t:'+t.dataset.templateKey;
        const arr=t.getRich?t.getRich():rich[key];
        if(arr?.length)out[key]=arr;
      }
      return out;
    };
    setup();
    $('.paper-template select',form).addEventListener('change',setup);
    form.addEventListener('keydown',e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
        e.preventDefault();if(!e.isComposing&&!form.inert)form.requestSubmit();
      }
    });
  }
  return {install,read,attach};
})();
