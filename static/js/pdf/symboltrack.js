'use strict';
// A paper-local, disposable tracker. Never edit PDF.js text spans or create annotations.
const SymbolTrack=(()=>{
  const key='reader-symbol';
  let active;
  function variables(expression){
    const terms=expression.normalize('NFKC').match(/[\p{Script=Latin}\p{Script=Greek}][\p{Script=Latin}\p{Script=Greek}\p{Mark}\d_]*|[∑∏∇∂∞ℓ∫]/gu)||[];
    return [...new Set(terms.filter(t=>t.length<=24&&(/^[A-Za-z](?:[\d_]\w*)?$|[∑∏∇∂∞ℓ∫\p{Script=Greek}]|^[A-Z]{2,}$|^(?:alpha|beta|gamma|delta|lambda|sigma|theta|rho|tau|omega)$/u.test(t))))];
  }
  function stop(pane){
    if(active&&(!pane||pane===active.pane))active.close();
  }

  // Match case-sensitive tokens. Keep the original UTF-16 offsets for mathematical italics.
  function ranges(layer,symbol){
    const found=[],goal=symbol.replace(/[\s_^{}]/g,'');
    if(!goal||goal.length>64)return found;
    const re=new RegExp('(?<![A-Za-z0-9α-ωΑ-Ω])'+[...goal].map(t=>t.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')).join('[ _^{}]{0,3}')+'(?![A-Za-z0-9α-ωΑ-Ω])','gu');
    const walk=document.createTreeWalker(layer,NodeFilter.SHOW_TEXT);
    for(let n=walk.nextNode();n;n=walk.nextNode()){
      const original=n.data,t=original.normalize('NFKC');
      if(!t||!t.includes(goal[0]))continue;
      let offsets;
      for(const m of t.matchAll(re)){
        if(!offsets&&t.length!==original.length){
          offsets=[];
          let start=0;
          for(const ch of original){
            for(let j=0;j<ch.normalize('NFKC').length;j++)offsets.push(start);
            start+=ch.length;
          }
          offsets.push(start);
        }
        const a=m.index,b=a+m[0].length,r=document.createRange();
        r.setStart(n,offsets?offsets[a]:a);r.setEnd(n,offsets?offsets[b]:b);
        found.push(r);
      }
    }
    return found;
  }

  async function open(pane,r,file,jump,term,where){
    const symbol=term.trim().normalize('NFKC');
    if(!symbol||!file||!pane.isConnected)return;
    stop();
    const space=pane.closest('.workspace'),epoch=state.epoch,origin=where||pane.snapshot()||{page:1};
    const card=document.createElement('section');
    card.className='sy-panel';card.setAttribute('aria-label','符号追踪');
    card.innerHTML='<div class="sy-bar"><strong></strong><small role="status"></small>'+
      '<button class="plain" data-sy-prev aria-label="上一个位置">'+icon('left')+'</button>'+
      '<button class="plain" data-sy-next aria-label="下一个位置">'+icon('right')+'</button>'+
      '<button class="plain" data-sy-fold aria-label="折叠追踪" aria-expanded="true">⌃</button>'+
      '<button class="plain" data-sy-done aria-label="关闭追踪">'+icon('close')+'</button></div>'+
      '<div class="sy-body"><div class="sy-tools"><select aria-label="查找范围" data-sy-range>'+
      '<option value="near">当前推导</option><option value="file">当前文件</option>'+
      '<option value="all">正文和附件</option></select>'+
      '<select aria-label="筛选位置" data-sy-kind><option value="">全部位置</option>'+
      '<option value="formula">只看公式</option><option value="defs">只看定义</option></select>'+
      '<button class="plain" data-sy-link>速查</button></div>'+
      '<div class="sy-list"></div><div class="sy-foot"></div></div>';
    pane.append(card);
    const q=s=>$(s,card),status=q('small'),list=q('.sy-list'),scope=q('[data-sy-range]'),kind=q('[data-sy-kind]');
    const prev=q('[data-sy-prev]'),next=q('[data-sy-next]'),fold=q('[data-sy-fold]'),footer=q('.sy-foot');
    const controller=new AbortController(),cache=new WeakMap(),stops=new Map();
    const allFiles=[file,...[r,...r.files].filter(x=>x.digest&&x.digest!==file.digest)];
    if(allFiles.length===1)$('[value=all]',scope).disabled=true;
    let hits=[],shown=[],start,index=-1,frame=0,limit=90,loading=false,truncated=false,skipped=0;
    const listen=(el,event,fn)=>el.addEventListener(event,fn,{signal:controller.signal});
    const bar=q('.sy-bar');
    let drag;
    function position(left,top){
      card.style.right=Math.max(5,Math.min(pane.clientWidth-card.offsetWidth-5,pane.clientWidth-card.offsetWidth-left))+'px';
      card.style.top=Math.max(5,Math.min(pane.clientHeight-card.offsetHeight-5,top))+'px';
    }
    const resize=new ResizeObserver(()=>{if(card.style.top)position(card.offsetLeft,card.offsetTop);});
    resize.observe(card);resize.observe(pane);
    bar.onpointerdown=e=>{
      if(e.target.closest('button')||e.button!==0)return;
      bar.setPointerCapture(e.pointerId);
      drag=[e.clientX-card.offsetLeft,e.clientY-card.offsetTop];
    };
    bar.onpointermove=e=>{if(drag)position(e.clientX-drag[0],e.clientY-drag[1]);};
    bar.onlostpointercapture=()=>drag=null;
    function close(){
      resize.disconnect();
      controller.abort();observer.disconnect();cancelAnimationFrame(frame);card.remove();
      CSS.highlights?.delete(key);active=null;
    }
    const still=()=>!controller.signal.aborted&&card.isConnected&&epoch===state.epoch;
    function illuminate(){
      frame=0;
      if(!still()||!CSS.highlights||!window.Highlight)return;
      const light=new Highlight();
      for(const p of $$('.reader',space)){
        const sha=p.snapshot?.()?.digest;
        if(!sha)continue;
        for(const layer of $$('.sheet .textLayer',p)){
          const page=layer.closest('.sheet'),n=+page.dataset.n;
          const lines=stops.get(sha+':'+n);
          if(!lines)continue;
          let spans=cache.get(layer);
          if(!spans){
            spans=ranges(layer,symbol);
            if(spans.length)cache.set(layer,spans);
          }
          const b=page.getBoundingClientRect();
          if(!b.width||!b.height)continue;
          for(const range of spans){
            const box=range.getBoundingClientRect();
            const x=((box.left+box.right)/2-b.left)/b.width,y=((box.top+box.bottom)/2-b.top)/b.height;
            if(lines.some(({rect:a})=>a[0]-.006<=x&&x<=a[2]+.006&&a[1]-.004<=y&&y<=a[3]+.004))
              light.add(range);
          }
        }
      }
      CSS.highlights.set(key,light);
    }
    function repaint(){if(!frame)frame=requestAnimationFrame(illuminate);}
    const observer=new MutationObserver(changes=>{
      for(const change of changes){
        const layer=change.target.closest?.('.textLayer');
        if(layer)cache.delete(layer);
      }
      repaint();
    });
    for(const view of $$('[data-part=paper-view],#paper-view',space))
      observer.observe(view,{childList:true,subtree:true});
    listen(space,'locationchange',repaint);
    active={pane,close};
    q('strong').textContent='追踪 '+symbol;
    q('strong').title=symbol;
    status.textContent='查找中…';
    q('[data-sy-done]').onclick=close;
    q('[data-sy-link]').onclick=()=>{close();Lens.lookup(pane,symbol);};
    function collapse(value){
      fold.setAttribute('aria-expanded',String(!value));
      fold.setAttribute('aria-label',value?'展开追踪':'折叠追踪');
      fold.textContent=value?'⌄':'⌃';
      q('.sy-body').hidden=value;
      card.classList.toggle('sy-small',value);
      if(!value)reveal();
    }
    fold.onclick=()=>collapse(!q('.sy-body').hidden);
    listen(modal,'cancel',e=>{e.preventDefault();close();});
    const name=sha=>{
      if(sha===r.digest)return '正文';
      const other=r.files.find(x=>x.digest===sha);
      return other?.edition_name||other?.alias||'附件';
    };
    const title=row=>(row.kind==='confirmed'?'已关联定义':row.kind==='candidate'?'定义候选':row.formula?'公式':'原文')+(row.number?' ('+row.number+')':'');
    function reveal(){
      status.textContent=shown.length?(index+1)+' / '+shown.length:'无匹配';
      prev.disabled=index<=0;next.disabled=index<0||index>=shown.length-1;
      const old=$('[aria-current=true]',list);
      old?.removeAttribute('aria-current');
      const cur=$('[data-sy-hit="'+index+'"]',list);
      if(!cur)return;
      cur.setAttribute('aria-current','true');
      if(cur.offsetTop<list.scrollTop||cur.offsetTop+cur.offsetHeight>list.scrollTop+list.clientHeight)
        list.scrollTop=cur.offsetTop-list.clientHeight*.28;
    }
    function go(i){
      const x=shown[i];
      if(!x||!still())return;
      index=i;
      if(!q('[data-sy-hit="'+i+'"]'))draw();else reveal();
      collapse(true);
      jump({page:x.page,rect:x.rect,digest:x.digest},true);
      repaint();
    }
    prev.onclick=()=>go(index-1);next.onclick=()=>go(index+1);
    function draw(){
      list.replaceChildren();
      if(!shown.length){
        const msg=document.createElement('p');
        msg.textContent=loading?'正在查找附件…':'此范围没有匹配。试试切换范围或筛选条件。';
        list.append(msg);
      }
      const lo=Math.max(0,index-limit+14),hi=Math.min(shown.length,lo+limit);
      const more=(i,caption)=>{
        const b=document.createElement('button');b.className='plain';b.textContent=caption;
        b.onclick=()=>go(i);list.append(b);
      };
      if(lo)more(lo-1,'更早的位置');
      for(let i=lo;i<hi;i++){
        const x=shown[i],before=shown[i-1];
        if(i===lo||x.digest!==before.digest||x.scope!==before.scope){
          const header=document.createElement('div');
          header.textContent=name(x.digest)+(x.section?' · '+x.section:'')+
            (before&&x.digest===before.digest&&x.region===before.region?' · 新的定义线索':'');
          header.title=header.textContent;list.append(header);
        }
        const b=document.createElement('button');
        b.dataset.syHit=i;b.className='plain';
        const label=document.createElement('small'),line=document.createElement('span'),mark=document.createElement('mark');
        label.textContent=title(x)+'　·　第 '+x.page+' 页';
        mark.textContent=x.word;
        line.append(x.before,mark,x.after);
        b.append(label,line);b.title=line.textContent;
        b.onclick=()=>go(i);list.append(b);
      }
      if(hi<shown.length)more(hi,'后面的位置');
      reveal();
    }
    function choose(){
      const was=shown[index];
      shown=hits.filter(x=>(scope.value==='all'||(x.digest===file.digest&&(scope.value==='file'||x.scope===start?.scope)))&&
        (kind.value==='formula'?x.formula:kind.value==='defs'?x.kind!=='use':true));
      stops.clear();
      for(const x of shown){
        const k=x.digest+':'+x.page;
        if(!stops.has(k))stops.set(k,[]);
        stops.get(k).push(x);
      }
      index=shown.indexOf(was||start);
      if(index<0&&shown.length)index=0;
      footer.textContent=loading?'正在查找正文和附件…':skipped?'有 '+skipped+' 份文件暂时无法读取。':
        truncated?'单份文件最多显示前 1600 行。':scope.value==='near'?'按章节和邻近定义划分，请核对原文。':'同名符号的含义可能不同。';
      draw();repaint();
    }
    const scanned=new Set();
    async function read(f){
      if(scanned.has(f.digest))return;
      scanned.add(f.digest);
      try{
        const data=await api('symbols/'+r.id,{op:'trace',epoch,digest:f.digest,symbol});
        if(!still())return;
        truncated||=data.truncated;
        for(const row of data.items)hits.push({...row,digest:f.digest});
      }catch{skipped++;}
    }
    scope.disabled=kind.disabled=prev.disabled=next.disabled=true;
    await read(file);
    if(!still())return;
    const distance=x=>Math.abs(x.page-origin.page)*3+Math.abs(x.rect[1]-(origin.rect?.[1]??origin.dy??0))+
      (origin.rect?Math.abs(x.rect[0]-origin.rect[0])*.08:0);
    start=hits.reduce((a,x)=>!a||distance(x)<distance(a)?x:a,null);
    if(!start){$('[value=near]',scope).disabled=true;scope.value='file';}
    scope.disabled=kind.disabled=false;
    scope.onchange=async()=>{
      choose();
      if(scope.value!=='all'||loading||scanned.size===allFiles.length)return;
      loading=true;choose();
      for(const f of allFiles){
        if(!still()||scope.value!=='all')break;
        await read(f);
        if(still())choose();
      }
      loading=false;
      if(still())choose();
    };
    kind.onchange=choose;
    choose();
  }
  return {open,stop,variables};
})();
