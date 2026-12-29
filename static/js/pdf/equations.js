'use strict';
// A temporary view into the current PDF. Never change the reader position just to preview it.
const Equations=(()=>{
  const bindings=new WeakMap();
  const norm=s=>s.normalize('NFKC').replace(/\s+/g,'').toUpperCase();
  function refs(text){
    const rx=/(?:(?:\beq(?:uation)?s?\.?|\bformulas?|公式|式)\s*[:：]?\s*[(（]?\s*([A-Za-z]?\s*\d{1,3}(?:[.\-]\d{1,3}){0,2}[a-zA-Z]?)\s*[)）]?(?!\d)|[(（]\s*([A-Za-z]?\s*\d{1,3}(?:[.\-]\d{1,3}){0,2}[a-zA-Z]?)\s*[)）](?=[.,]?\s*(?:\n|$)))/gi;
    const out=[];
    let m;
    while((m=rx.exec(text))){
      const before=text.slice(Math.max(0,m.index-100),m.index).trimEnd().split('\n').at(-1);
      if(m[2]&&(!/[=∼∝±∈≈≡]/.test(before)||/\b[a-z]{5,}\s+[a-z]{5,}\b/i.test(before)))continue;
      const raw=m[0].trimEnd();
      out.push({raw,eq:norm(m[1]||m[2]),start:m.index,end:m.index+raw.length});
      if(!m[1])continue;
      // Also bind the second and subsequent labels in 'Eqs. (2), (3) and (4)'.
      const more=/\s*(?:(?:[,，、–—-]\s*)?(?:and|or|与|及|和)|[,，、–—-])\s*([(（]\s*([A-Za-z]?\s*\d{1,3}(?:[.\-]\d{1,3}){0,2}[a-zA-Z]?)\s*[)）])/iy;
      more.lastIndex=rx.lastIndex;
      let next;
      while((next=more.exec(text))){
        const end=more.lastIndex;
        out.push({raw:next[1],eq:norm(next[2]),start:end-next[1].length,end});
        rx.lastIndex=end;
      }
    }
    return out;
  }
  function bind(pane,r,activeFile,jump){
    const epoch=state.epoch;
    let card,hover,clock,revision=0,current=null,pinned=false,peeking=0;
    const post=(file,body,blob=false)=>api('equations/'+r.id,{...body,digest:file.digest,epoch},blob);
    const q=(selector)=>$(selector,card);
    const catalog=new Map();
    function equations(file){
      if(!catalog.has(file.digest))catalog.set(file.digest,post(file,{op:'list'}).catch(err=>{
        catalog.delete(file.digest);throw err;
      }));
      return catalog.get(file.digest);
    }
    async function paint(file,item,host){
      const blob=await post(file,{op:'image',rect:item.rect,page:item.page},true);
      if(!host.isConnected)return;
      const image=new Image(),url=URL.createObjectURL(blob);
      image.alt=item.number?'原文公式 ('+item.number+')':'原文第 '+item.page+' 页选区';
      try{
        image.src=url;await image.decode();
        if(host.isConnected)host.replaceChildren(image);
      }finally{URL.revokeObjectURL(url);}
    }
    function preview(button){
      clearTimeout(clock);hover?.remove();hover=null;
      const id=++peeking,file=activeFile();
      if(!button||!file||!button.xr?.eq)return;
      clock=setTimeout(async()=>{
        try{
          const data=await equations(file);
          if(id!==peeking||!button.isConnected||file!==activeFile())return;
          const item=data.items.find(x=>norm(x.number)===button.xr.eq);
          if(!item)return;
          const tip=hover=document.createElement('div');
          tip.className='eq-peek';tip.setAttribute('role','tooltip');
          tip.innerHTML=`<small>公式 (${esc(item.number)})　·　第 ${item.page} 页　·　点击查看</small><div></div>`;
          tip.hidden=true;pane.append(tip);
          await paint(file,item,$('div',tip));
          if(!tip.isConnected||id!==peeking)return;
          tip.hidden=false;
          const host=pane.getBoundingClientRect(),b=button.getBoundingClientRect();
          const y=b.top-host.top-tip.offsetHeight-8;
          tip.style.left=Math.max(6,Math.min(host.width-tip.offsetWidth-6,b.left-host.left-14))+'px';
          tip.style.top=Math.max(5,Math.min(host.height-tip.offsetHeight-5,y<8?b.bottom-host.top+8:y))+'px';
        }catch{if(id===peeking)hover?.remove();}
      },350);
    }
    function dismiss(){
      ++revision;if(card)resize.unobserve(card);card?.remove();card=null;current=null;pinned=false;
    }
    function place(x,y){
      if(!card)return;
      card.style.left=Math.max(4,Math.min(pane.clientWidth-card.offsetWidth-5,x))+'px';
      card.style.top=Math.max(4,Math.min(pane.clientHeight-card.offsetHeight-5,y))+'px';
    }
    const resize=new ResizeObserver(()=>{if(card)place(card.offsetLeft,card.offsetTop);});
    resize.observe(pane);
    function outside(e){
      if(card&&!pinned&&!card.contains(e.target)&&!e.target.closest('.mark-popup'))dismiss();
    }
    function cancel(e){
      if(card&&(!pinned||card.contains(document.activeElement))){e.preventDefault();dismiss();}
    }
    pane.addEventListener('pointerdown',outside,true);
    modal.addEventListener('cancel',cancel);
    function setPin(value){
      pinned=value;
      card.classList.toggle('eq-pinned',pinned);
      const button=q('[data-eq-pin]');
      button.setAttribute('aria-pressed',String(pinned));
      button.innerHTML=icon('pin')+(pinned?'已固定':'固定');
      button.title=pinned?'取消固定':'固定在阅读器上方，可拖动标题栏';
      place(card.offsetLeft,card.offsetTop);
    }
    function contextJump(hit){
      dismiss();
      if(!pane.isConnected||epoch!==state.epoch)return;
      if(hit.f?.kind==='补充材料'&&activeFile()?.digest===r.digest&&!modal.classList.contains('pair')){
        openSupplement(r.id,hit.digest,pane.snapshot(),{digest:hit.digest,page:hit.page,proof:[hit.rect]});
      }else jump(hit,true);
    }
    async function sequence(){
      const file=activeFile();
      if(!file)return;
      const pos=pane.snapshot(),anchor=current;
      const d=TempStack.panel('逐行推导',`
        <div class="eq-direction" hidden><button class="plain" data-prev>← 上一行</button>
          <select aria-label="按页码和公式编号定位"></select><button class="plain" data-next>下一行 →</button></div>
        <div class="eq-flow">正在读取本机 PDF 的公式行…</div>
        <footer><small></small><button class="plain" data-eq-context hidden>上下文</button><button class="primary" data-origin hidden>定位原文</button></footer>`);
      d.classList.add('eq-sequence');
      const flow=$('.eq-flow',d),counter=$('footer small',d),select=$('select',d);
      let data;
      try{data=await post(file,{op:'steps'});}
      catch(e){flow.textContent=e.message;return;}
      if(!d.open||!pane.isConnected||epoch!==state.epoch)return;
      const rows=data.items;
      if(!rows.length){flow.textContent='此文件未识别出独立公式行。对于图片或手绘公式，可框选原式，再点「固定公式」。';return;}
      const prev=$('[data-prev]',d),next=$('[data-next]',d),go=$('[data-origin]',d);
      $('.eq-direction',d).hidden=go.hidden=$('[data-eq-context]',d).hidden=false;
      $('[data-eq-context]',d).onclick=()=>Around.open(r,{...rows[active],digest:file.digest},hit=>{
        d.close();contextJump(hit);
      });
      const label=(x,i)=>`第 ${x.page} 页　${x.number?'式 ('+x.number+')':'第 '+(i+1)+' 行'}`;
      rows.forEach((x,i)=>select.add(new Option(label(x,i),i)));
      let active;
      function show(index){
        if(!rows[index])return;
        active=index;select.value=String(index);
        prev.disabled=index===0;next.disabled=index===rows.length-1;
        flow.replaceChildren();
        counter.textContent=`${index+1} / ${rows.length}${data.truncated?'（已截取前 2500 行）':''}　按原页文字定位，请核对排版`;
        for(let i=Math.max(0,index-1);i<=Math.min(rows.length-1,index+1);i++){
          const row=rows[i],chosen=i===index;
          const line=document.createElement(chosen?'section':'button');
          line.className='eq-line';line.setAttribute('aria-current',String(chosen));
          line.innerHTML=`<small>${esc(label(row,i))}</small>
            ${chosen&&row.before?`<p>${esc(row.before)}</p>`:''}
            <div>读取原式…</div>${chosen&&row.after?`<p>${esc(row.after)}</p>`:''}`;
          if(!chosen)line.onclick=()=>show(i);
          flow.append(line);
          const host=$('div',line);
          if(chosen){
            const chips=document.createElement('div');
            chips.className='sy-chips';
            for(const term of SymbolTrack.variables(row.expression||'')){
              const b=document.createElement('button');
              b.className='plain';b.dataset.syTerm=term;b.textContent=term;b.title='追踪 '+term;
              b.onclick=()=>{
                d.close();dismiss();
                if(pane.isConnected&&epoch===state.epoch&&file===activeFile())
                  SymbolTrack.open(pane,r,file,jump,term,row);
              };
              chips.append(b);
            }
            if(chips.childElementCount){
              chips.prepend('追踪符号');host.after(chips);
            }
          }
          paint(file,row,host).catch(()=>host.textContent='本行图像暂不可用，可定位原文。');
        }
        flow.scrollTop=0;
      }
      prev.onclick=()=>show(active-1);next.onclick=()=>show(active+1);
      select.onchange=()=>show(+select.value);
      d.onkeydown=e=>{
        if(e.target===select||e.ctrlKey||e.metaKey||e.altKey)return;
        if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
        e.preventDefault();e.stopPropagation();show(active+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1));
      };
      go.onclick=()=>{
        if(epoch!==state.epoch||!pane.isConnected||file!==activeFile()){d.close();return;}
        const row=rows[active];d.close();dismiss();
        jump({digest:file.digest,page:row.page,rect:row.rect},true);
      };
      const target=anchor?.digest===file.digest&&anchor.page===pos?.page?anchor:null;
      const page=target?.page||pos?.page||1;
      let i=rows.findIndex(x=>target?.number&&x.number===target.number&&x.page===page);
      if(i<0)i=rows.findIndex(x=>x.page>=page);
      show(i<0?rows.length-1:i);
    }
    function build(){
      if(card)return;
      card=document.createElement('section');card.className='eq-card';
      card.setAttribute('role','region');card.setAttribute('aria-label','公式与符号');
      card.innerHTML=`<div class="eq-top"><strong></strong>
        <button class="plain" data-eq-steps>逐行推导</button><button class="plain" data-eq-pin></button><button class="plain" data-eq-close aria-label="关闭公式预览">${icon('close')}</button></div>
        <form class="eq-query"><input type="search" aria-label="输入公式编号或符号" placeholder="公式编号或符号，如 3、β" maxlength="40">
        <button type="submit" class="plain">查找</button><button type="button" class="plain" data-eq-track>追踪符号</button><button type="button" class="plain" data-eq-all>全部公式</button></form>
        <label class="cp-hover-pref"><input type="checkbox" data-hover-toggle> 悬停符号显示原文定义</label>
        <div class="eq-status" role="status"></div><div class="eq-results"></div>
        <div class="eq-bottom"><button class="plain" data-eq-context>上下文</button><button class="plain" data-eq-go></button>
        <button class="plain" data-eq-prev aria-label="上一条">${icon('left')}</button>
        <span></span><button class="plain" data-eq-next aria-label="下一条">${icon('right')}</button></div>`;
      pane.append(card);
      PDFCompanion.preference(q('[data-hover-toggle]'));
      q('[data-eq-close]').onclick=dismiss;
      q('[data-eq-steps]').onclick=sequence;
      q('[data-eq-all]').onclick=()=>open();
      q('[data-eq-track]').onclick=()=>{
        const term=q('input').value.trim();
        if(!term)return Lens.lookup(pane);
        const file=activeFile();
        dismiss();
        SymbolTrack.open(pane,r,file,jump,term);
      };
      q('.eq-query').onsubmit=e=>{
        e.preventDefault();
        const raw=q('input').value.trim();
        const m=raw.match(/^(?:eq(?:uation)?\.?|formula|公式|式)?\s*[(（]?\s*([A-Za-z]?\s*\d{1,3}(?:[.\-]\d{1,3}){0,2}[a-zA-Z]?)\s*[)）]?$/i);
        open(m?{eq:norm(m[1])}:{symbol:raw});
      };
      q('[data-eq-pin]').onclick=()=>setPin(!pinned);
      q('[data-eq-context]').onclick=()=>{
        if(current)Around.open(r,current,contextJump);
      };
      q('[data-eq-go]').onclick=()=>{
        if(!current)return;
        jump({page:current.page,digest:current.digest,rect:current.rect},true);
        if(!pinned)dismiss();
      };
      const bar=q('.eq-top');
      let offset;
      bar.onpointerdown=e=>{
        if(e.target.closest('button')||e.button!==0)return;
        bar.setPointerCapture(e.pointerId);offset=[e.clientX-card.offsetLeft,e.clientY-card.offsetTop];
      };
      bar.onpointermove=e=>{if(offset)place(e.clientX-offset[0],e.clientY-offset[1]);};
      bar.onlostpointercapture=()=>offset=null;
      resize.observe(card);
      place(pane.clientWidth-card.offsetWidth-14,58);
    }
    async function open(options={}){
      const file=activeFile();
      if(!file||!pane.isConnected)return;
      const {eq,symbol,crop}=options;
      SymbolTrack.stop(pane);preview(null);build();
      current=null;
      setPin(!!crop);
      const token=++revision;
      q('strong').textContent='公式与符号';
      q('input').value=eq||symbol||'';
      q('.eq-status').textContent='正在读取本机 PDF…';
      q('.eq-results').replaceChildren();
      q('.eq-bottom').hidden=true;q('[data-eq-pin]').disabled=true;
      let items;
      try{
        if(crop)items=[{page:crop.page,rect:crop.rects[0]}];
        else if(symbol)items=(await post(file,{op:'symbol',symbol})).items;
        else{
          items=(await equations(file)).items;
          if(eq)items=items.filter(x=>norm(x.number)===eq);
        }
      }catch(err){if(token===revision)q('.eq-status').textContent=err.message;return;}
      if(token!==revision)return;
      if(!items.length){
        const status=q('.eq-status');
        status.textContent=symbol?'未发现完全匹配的符号，可尝试更换字符或省略下标。':'未识别到对应公式。可在 PDF 中框选原式，点「固定公式」。';
        if(options.native){
          const link=document.createElement('button');
          link.type='button';link.className='plain';link.textContent='按 PDF 内嵌链接定位';
          link.onclick=()=>{dismiss();options.native();};status.append(link);
        }
        return;
      }
      const likely=items.filter(x=>x.likely).length;
      q('.eq-status').textContent=symbol?(likely?'按原文措辞匹配定义候选，请结合上下文核对。':'未匹配到定义措辞，按原文顺序展示相关段落。'):'';
      const prev=q('[data-eq-prev]'),next=q('[data-eq-next]');
      let n=0,display=0;
      async function show(index){
        n=index;
        const seq=++display,item=items[n];
        current={...item,digest:file.digest};
        q('strong').textContent=(symbol?(item.likely?(n?'定义候选':'首处定义候选'):'相关段落'):crop?'框选原式':'公式 ('+item.number+')')+' · 第 '+item.page+' 页';
        q('[data-eq-pin]').disabled=false;
        q('.eq-bottom').hidden=false;
        q('[data-eq-context]').hidden=!!symbol;
        q('.eq-bottom span').textContent=(n+1)+' / '+items.length;
        q('[data-eq-go]').textContent='查看原文';
        next.disabled=n>=items.length-1;prev.disabled=n===0;
        const results=q('.eq-results');
        results.replaceChildren();
        if(symbol){
          const p=document.createElement('p');
          const parts=item.text.split(symbol.normalize('NFKC'));
          parts.forEach((part,i)=>{
            if(i){const mark=document.createElement('mark');mark.textContent=symbol;p.append(mark);}
            p.append(part);
          });
          results.append(p);
        }else{
          const region=document.createElement('div');
          region.textContent='载入原式…';results.append(region);
          try{await paint(file,item,region);}
          catch(err){if(token===revision&&seq===display)region.textContent=err.message;}
        }
        if(token===revision&&seq===display){results.scrollTop=0;place(card.offsetLeft,card.offsetTop);}
      }
      prev.onclick=()=>{if(n>0)show(n-1);};next.onclick=()=>{if(n+1<items.length)show(n+1);};
      show(0);
    }
    bindings.set(pane,{open});
    return {preview,open,close(){
      SymbolTrack.stop(pane);dismiss();preview(null);resize.disconnect();catalog.clear();bindings.delete(pane);
      pane.removeEventListener('pointerdown',outside,true);modal.removeEventListener('cancel',cancel);
    }};
  }
  function open(pane,options){
    const target=pane||$('.reader.selected-pane',modal)||$('.reader',modal);
    bindings.get(target)?.open(options);
  }
  return {open,bind,refs};
})();
