'use strict';
const ReadingPlus=(()=>{
  const panel=(title,html,wide=false)=>{
    const d=TempStack.panel(title,html);
    d.classList.add('rp-dialog');if(wide)d.classList.add('rp-wide');return d;
  };
  const title=r=>code(r.id)+' · '+(r.alias||r.title);
  function incoming(r,pane){
    const box=panel('反向引用',`<p>${esc(title(r))}</p><div class="rp-back"></div>`,true);
    reverse(r,$('.rp-back',box),box,pane).catch(e=>$('[role=alert]',box).textContent=e.message);
  }
  async function reverse(r,content,box,pane){
    const epoch=state.epoch,send=(op,v={})=>api('reading-plus',{epoch,op,paper:r.id,...v});
    content.innerHTML=`<div class="rp-row"><small role="status">正在查询本地全文索引…</small><input type="search" placeholder="筛选文献或引用原句" aria-label="筛选反向引用"></div><div class="rp-list"></div>`;
    const status=$('small',content),list=$('.rp-list',content),search=$('input',content);
    const res=await send('shortlist'),hits=[];let errors=0;
    const alive=()=>box.open&&list.isConnected;
    const draw=()=>{
      const q=search.value.toLowerCase().trim();
      list.innerHTML=hits.map((x,i)=>{
        const a=record(x.paper);
        if(!a||![title(a),a.title,x.before,x.quote,x.after].join(' ').toLowerCase().includes(q))return '';
        const label=esc(x.label),line=esc(x.quote);
        return `<article><b>${esc(title(a))}</b><small>${x.kind==='正文'?'正文':esc(x.kind)} · 第 ${x.page} 页 · ${x.method==='DOI'?'DOI 匹配':'题名候选'}${x.bibliography?' · 仅文末条目':''}</small>
        <p>${esc(x.before)} <strong>${label?line.replace(label,()=>'<mark>'+label+'</mark>'):line}</strong> ${esc(x.after)}</p>
        ${x.ref?'<details><summary>核对文末条目</summary><small>'+esc(x.ref)+'</small></details>':''}
        <div class="rp-actions"><button data-context="${i}">${x.bibliography?'文末定位':'定位原句'}</button>${r.pdf?`<button data-context="${i}" data-read-both>并排阅读</button>`:''}</div></article>`;
      }).join('')||'<p>未找到匹配。只能定位有文字索引且能解析参考文献的本地 PDF。</p>';
    };
    search.oninput=draw;
    list.onclick=e=>{
      const el=e.target.closest('[data-context]');if(!el)return;
      const h=hits[+el.dataset.context],pos={digest:h.digest,page:h.page,proof:[h.rect],solo:true};
      box.close();
      if(el.hasAttribute('data-read-both'))StudioTabs.cited(r.id,h.paper,pane?.snapshot()||Reading.anchor(r),pos);
      else openDesk(h.paper,pos);
    };
    for(let i=0;i<res.files.length&&alive();i+=4){
      status.textContent='本机核对参考文献 '+(i+1)+' / '+res.files.length;
      const part=await send('citations',{ids:res.files.slice(i,i+4)});
      if(!alive())return;
      errors+=part.skipped;hits.push(...part.items);draw();
    }
    if(!alive())return;
    hits.sort((a,b)=>Number(a.bibliography)-Number(b.bibliography));
    draw();
    status.textContent=`${new Set(hits.map(x=>x.paper)).size} 篇 · ${hits.filter(x=>!x.bibliography).length} 处正文 · ${hits.filter(x=>x.bibliography).length} 条仅文末　索引 ${res.indexed}/${res.total}${errors?' · 跳过 '+errors+' 份':''}`;
  }
  function batch(src){
    if(!src?.digest)return toast('请先打开 PDF');
    const epoch=state.epoch,digest=src.digest;
    const doc=state.records.flatMap(r=>[r,...r.files]).find(f=>f.digest===digest);
    const box=panel('批量识字',`<small>${esc(doc?.edition_name||doc?.alias||doc?.title||'当前 PDF')} · 本机 OCR</small>
      <div class="rp-row rp-range"><label>起始页<input type="number" min="1" value="1"></label><label>结束页<input type="number" min="1" value="${src.total||src.page}"></label></div>
      <label><input type="checkbox" checked> 仅识别没有文字层的页面</label>
      <p>识别结果逐页加入全文检索，跳过已保存的 OCR 和人工校对。关闭后可用同一范围继续。</p>
      <progress value="0" max="1"></progress><p role="status">就绪</p>
      <footer><button class="primary" data-run>开始识别</button></footer>`);
    const [start,end,blank]=$$('input',box),btn=$('[data-run]',box),status=$('[role=status]',box),bar=$('progress',box);
    let pause=false,running=false;
    const go=async()=>{
      if(running){pause=true;btn.disabled=true;status.textContent='完成当前页后暂停';return;}
      const first=+start.value,last=+end.value;
      if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||first>last){status.textContent='请核对起止页';return;}
      running=true;pause=false;btn.textContent='暂停';status.textContent='检查文字层…';
      for(const el of [start,end,blank])el.disabled=true;
      try{
        const {pages}=await api('reading-plus',{epoch,op:'layers',digest,first,last,blank:blank.checked});
        let n=0;const failures=[];bar.max=pages.length||1;bar.value=0;
        for(const page of pages){
          if(!box.open||pause)break;
          if(state.epoch!==epoch)throw Error('文献库已更换，识别停止。');
          status.textContent=`识别第 ${page} 页 · 已保存 ${n} 页`;
          try{
            const rec=await api('recognize',{epoch,digest,page});
            if(!rec.saved&&rec.text.trim()){
              await api('recognize',{epoch,digest,page,text:rec.text,changed:'',save:true});n++;
            }else if(!rec.saved)failures.push(page);
          }catch(e){failures.push(page);$('[role=alert]',box).textContent=e.message;if(failures.length>=3){pause=true;break;}}
          bar.value++;
        }
        if(!pages.length)bar.value=1;
        status.textContent=`${pause?'已暂停':'完成'} · 新增 ${n} 页，跳过 ${last-first+1-pages.length} 页${failures.length?' · 待核对页 '+failures.join('、'):''}`;
      }catch(e){status.textContent=e.message;}
      finally{running=false;btn.disabled=false;btn.textContent=pause?'继续识别':'重新检查';for(const el of [start,end,blank])el.disabled=false;}
    };
    btn.onclick=()=>{$('[role=alert]',box).textContent='';go();};
  }
  const defaults={pan:'Space',clip:'KeyC',line:'KeyL',prev:'KeyJ',next:'KeyK',side:true};
  const labels={pan:'按住平移',clip:'按住框选',line:'按住画线',prev:'上一页',next:'下一页'};
  let prefs={...defaults};
  try{Object.assign(prefs,JSON.parse(localStorage.getItem('reading.shortcuts')));}catch{}
  function keys(){
    const box=panel('阅读手势与快捷键',`<small>双击图表放大，文字或公式上按 Alt 双击。拖动放大图可平移。</small>
      <div class="rp-keymap"></div><label><input type="checkbox"> 鼠标侧键后退 / 前进</label>
      <p>在阅读器内生效。输入笔记时不触发，按住工具键拖动后松开即可退出。</p>
      <footer><button data-reset>恢复默认</button><button class="primary" data-apply>保存</button></footer>`);
    function draw(obj){
      $('.rp-keymap',box).innerHTML=Object.keys(labels).map(k=>`<label>${labels[k]}<select data-code="${k}">${['','Space',...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(x=>'Key'+x)].map(x=>`<option value="${x}" ${x===obj[k]?'selected':''}>${x==='Space'?'空格':x.slice(3)||'关闭'}</option>`).join('')}</select></label>`).join('');
      $('input',box).checked=obj.side;
    }
    draw(prefs);$('[data-reset]',box).onclick=()=>draw(defaults);
    $('[data-apply]',box).onclick=()=>{
      const cfg=Object.fromEntries($$('select',box).map(s=>[s.dataset.code,s.value])),codes=Object.values(cfg).filter(Boolean);
      if(new Set(codes).size!==codes.length){$('[role=alert]',box).textContent='每个按键只能分配一次';return;}
      prefs={...cfg,side:$('input',box).checked};localStorage.setItem('reading.shortcuts',JSON.stringify(prefs));box.close();
    };
  }
  function gestures(space,focus){
    const stop=new AbortController(),on=(el,event,fn)=>el.addEventListener(event,fn,{capture:true,signal:stop.signal});
    const free=()=>space.isConnected&&!$('dialog[open]:not(#modal)')&&!$(':popover-open')&&!document.activeElement?.closest('input,select,textarea,[contenteditable=true],[role=textbox]');
    let held,drag;
    function release(){
      if(!held)return;
      const {view,tool,kind}=held;
      if(tool&&view.dataset.ink===kind)tool.click();
      view.classList.remove('rp-pan');held=drag=null;
    }
    on(window,'keydown',e=>{
      if(!free()||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing)return;
      if(e.code==='Space'&&e.target.closest('button:focus-visible'))return;
      const kind=Object.keys(labels).find(k=>prefs[k]===e.code);
      if(!kind)return;
      const pane=focus(),view=$('[data-part=paper-view]',pane);if(!view)return;
      e.preventDefault();e.stopImmediatePropagation();if(held||e.repeat||view.dataset.ink)return;
      if(kind==='next'||kind==='prev'){pane.turn(kind==='next'?1:-1);return;}
      const tool=kind==='pan'?null:$('[data-part='+(kind==='clip'?'clip-pdf':'draw-line')+']',pane);
      held={code:e.code,view,tool,kind};
      if(tool)tool.click();else view.classList.add('rp-pan');
    });
    on(window,'keyup',e=>{if(held?.code===e.code)release();});
    on(window,'blur',release);
    on(space,'pointerdown',e=>{
      if(!held||held.kind!=='pan'||!held.view.contains(e.target)||e.button!==0)return;
      e.stopImmediatePropagation();e.preventDefault();const v=held.view;
      v.setPointerCapture(e.pointerId);drag=[e.clientX+v.scrollLeft,e.clientY+v.scrollTop];
    });
    on(space,'pointermove',e=>{if(drag){e.stopImmediatePropagation();held.view.scrollTo(drag[0]-e.clientX,drag[1]-e.clientY);}});
    on(space,'pointerup',e=>{if(drag){e.stopImmediatePropagation();drag=null;}});
    on(space,'pointercancel',release);
    for(const event of ['mousedown','mouseup','auxclick'])on(space,event,e=>{
      if(!prefs.side||![3,4].includes(e.button)||!free())return;
      e.preventDefault();e.stopImmediatePropagation();if(event==='mouseup')Scenes.travel(e.button===3);
    });
    space.addEventListener('readerclose',()=>{release();stop.abort();},{once:true});
  }
  async function health(){
    const epoch=state.epoch;
    const box=panel('文献库健康检查',`<small>只读检查 · 不合并、不删除，也不改动原文件</small>
      <div class="rp-row rp-filters"></div><div class="rp-list"></div><footer><small role="status">正在核对书目信息…</small><button data-check>核对来源文件</button></footer>`,true);
    const nav=$('.rp-filters',box),list=$('.rp-list',box),msg=$('[role=status]',box),scan=$('[data-check]',box);
    const cats={similar:'疑似重复',supp:'附件归属',meta:'书目信息',alias:'别名与题名',source:'来源路径'};
    let current='similar',items=[],checked=false;
    function draw(){
      nav.innerHTML=Object.keys(cats).map(k=>`<button data-group="${k}" aria-pressed="${current===k}">${cats[k]} · ${!checked&&k==='source'?'待查':items.filter(x=>x.type===k).length}</button>`).join('');
      list.innerHTML=items.filter(x=>x.type===current).map(x=>`<article><small>${esc(x.hint)}</small>${[x.id,x.other].filter(id=>id&&record(id)).map(id=>`<button class="plain" data-jump="${id}">${esc(title(record(id)))}</button>`).join('')}
        ${(x.paths||[]).map(p=>`<small>${esc(p)}</small>`).join('')}</article>`).join('')||`<p>${current==='source'&&!checked?'点下方「核对来源文件」检查已保存的路径及文件内容。':'没有发现需要核对的项目。'}</p>`;
      list.scrollTop=0;
    }
    nav.onclick=e=>{if(e.target.dataset.group){current=e.target.dataset.group;draw();}};
    list.onclick=e=>{const b=e.target.closest('[data-jump]');if(b){box.close();detail(+b.dataset.jump);}};
    scan.disabled=true;
    try{
      items=(await api('reading-plus',{epoch,op:'health'})).items;
      const names=new Map();
      for(const r of state.records){
        const name=(r.alias||'').trim().toLowerCase();
        if(!name){if(/^[\d._ -]+$|�/.test(r.title))items.push({type:'alias',id:r.id,hint:'题名疑似编号或乱码'});continue;}
        if(names.has(name))items.push({type:'alias',id:r.id,other:names.get(name),hint:'多篇文献使用同一别名'});
        else names.set(name,r.id);
        if(/\.pdf$|^10\.\d{4,}\/|^[0-9._-]+$|[�]/i.test(name)||/^[\d._ -]+$|�/.test(r.title))
          items.push({type:'alias',id:r.id,hint:'别名或题名可能是文件编号、路径或乱码'});
      }
      current=items[0]?.type||'similar';draw();msg.textContent='点击条目打开文献，逐篇核对。';scan.disabled=false;
    }catch(e){msg.textContent=e.message;}
    scan.onclick=async()=>{
      scan.disabled=true;msg.textContent='正在核对本机路径和 PDF 内容…';
      try{
        const info=await api('versions',{op:'scan',epoch});checked=true;
        if(!box.open)return;
        for(const x of info.issues){
          const type=x.type==='duplicate'?'similar':x.type==='supplement'?'supp':'source';
          if(!items.some(y=>y.type===type&&y.id===x.id&&type==='supp'))items.push({...x,type});
        }
        current='source';draw();msg.textContent=`已核对 ${info.checked} 条本机路径，跳过 ${info.skipped} 条。`;
      }catch(e){msg.textContent=e.message;scan.disabled=false;}
    };
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.rpBack)incoming(record(b.dataset.rpBack));
    if(b.dataset.rpMove)Relocate.open(+b.dataset.rpMove);
    if(b.id==='rp-health'||b.id==='rp-keys'){$('#zone-options').hidePopover();if(b.id==='rp-health')health();else keys();}
  });
  return {incoming,reverse,batch,gestures,keys};
})();
