'use strict';
// Hover and side-by-side prompts never insert spans into the selectable PDF text layer.
const PDFCompanion=(()=>{
  const hoverKey='pdf.symbolHover',followKey='pdf.supplementFollow';
  const on=key=>localStorage.getItem(key)!=='0';
  function preference(input){
    input.checked=on(hoverKey);
    input.onchange=()=>localStorage.setItem(hoverKey,input.checked?'1':'0');
  }

  function termAt(x,y,view){
    const caret=document.caretPositionFromPoint?.(x,y);
    const point=caret?null:document.caretRangeFromPoint?.(x,y);
    const node=caret?.offsetNode||point?.startContainer,offset=caret?.offset??point?.startOffset;
    if(node?.nodeType!==Node.TEXT_NODE||!node.parentElement?.closest('.textLayer')||!view.contains(node))return;
    for(const m of node.data.matchAll(/[\p{Script=Latin}\p{Script=Greek}\p{N}_\p{Mark}]+|[∑∏∇∂∞ℓ∫]|[\u{1D400}-\u{1D7FF}]+/gu)){
      const token=m[0].normalize('NFKC');
      if(offset<m.index||offset>m.index+m[0].length||token.length>24)continue;
      if(!/[\p{Script=Greek}∑∏∇∂∞ℓ∫]|[A-Z].*[A-Z]|^[A-Za-z](?:[_\d]\w*)?$|^\w+_\w+$/u.test(token)&&
         !/^(?:alpha|beta|gamma|delta|lambda|sigma|theta|rho|tau|omega)$/i.test(token))continue;
      const range=document.createRange();
      range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length);
      const rect=range.getBoundingClientRect();
      if(x>=rect.left-1&&x<=rect.right+1&&y>=rect.top-1&&y<=rect.bottom+1)
        return {token,rect,node,page:Number(node.parentElement.closest('.sheet')?.dataset.n)};
    }
  }

  function bindHover(pane,view,r,activeFile,jump){
    const epoch=state.epoch,space=pane.closest('.workspace'),abort=new AbortController();
    const listen=(el,event,fn)=>el.addEventListener(event,fn,{signal:abort.signal,passive:true});
    let card,timer,leave,seq=0,spot;
    const blocked=()=>!on(hoverKey)||!modal.open||!view.isConnected||document.hidden||
      !!view.dataset.ink||view.classList.contains('over-figure')||!window.getSelection()?.isCollapsed||$('.eq-peek:not([hidden]),.xr-tip,.xr-peek:not(.kept),.sy-panel,.mark-popup:not([hidden])',pane)||
      $('dialog[open]:not(#modal)');
    function clear(){
      clearTimeout(timer);clearTimeout(leave);leave=null;seq++;card?.remove();card=spot=null;
    }
    function depart(){
      clearTimeout(timer);clearTimeout(leave);
      if(card)leave=setTimeout(clear,270);else clear();
    }
    async function reveal(x,y,serial){
      if(blocked()||serial!==seq)return;
      const file=activeFile(),hit=termAt(x,y,view);
      if(!file||!hit?.page)return;
      const partner=$$('.reader',space).find(p=>p!==pane)?.snapshot?.()?.digest;
      try{
        const {item}=await api('symbols/'+r.id,{epoch,op:'hint',digest:file.digest,
          partner,symbol:hit.token,page:hit.page});
        if(blocked()||seq!==serial||!hit.node.isConnected||activeFile()!==file)return;
        if(!item&&!/[=∼∝±∈≈≡∑∫∇∂]/.test(hit.node.data))return;
        const other=item&&r.files.find(f=>f.digest===item.digest);
        const name=item?.digest===r.digest?'正文':other?.edition_name||other?.alias||'附件';
        spot=hit.rect;
        card=document.createElement('section');
        card.className='cp-symbol';card.setAttribute('aria-label','符号释义');
        card.innerHTML=!item?`<div class="cp-symbol-head"><strong>${esc(hit.token)}</strong><button class="plain" data-hint-track>追踪符号</button><button class="plain" data-hint-all>文内速查</button><button class="plain" data-hint-hide aria-label="关闭">${icon('close')}</button></div>`:`<div class="cp-symbol-head"><strong>${esc(hit.token)}</strong><span>${item.confirmed?'已关联定义':'定义候选'}</span>
          <button class="plain" data-hint-hide aria-label="关闭释义">${icon('close')}</button></div>
          <p></p><div class="cp-symbol-foot"><button class="plain" data-hint-go></button>
          <button class="plain" data-hint-track>追踪</button><button class="plain" data-hint-all>${item.count>1?'更多定义':'文内速查'}</button></div>`;
        if(item){
          $('p',card).textContent=item.text;
          const go=$('[data-hint-go]',card);
          go.textContent=name+' · 第 '+item.page+' 页';go.title='定位原文';
          go.onclick=()=>{
            clear();
            if(!view.isConnected||activeFile()!==file)return;
            if(file.digest===r.digest&&item.digest!==file.digest&&!modal.classList.contains('pair')){
              const target={page:item.page,digest:item.digest,proof:[item.rect],dy:Math.max(0,item.rect[1]-.16)};
              openSupplement(r.id,item.digest,pane.snapshot(),target);
            }else jump({page:item.page,rect:item.rect,digest:item.digest},true);
          };
        }
        $('[data-hint-track]',card).onclick=()=>{
          clear();
          if(!hit.node.isConnected||file!==activeFile())return;
          const box=hit.node.parentElement.closest('.sheet').getBoundingClientRect();
          SymbolTrack.open(pane,r,file,jump,hit.token,{page:hit.page,
            rect:[(hit.rect.left-box.left)/box.width,(hit.rect.top-box.top)/box.height]});
        };
        $('[data-hint-all]',card).onclick=()=>{clear();Lens.lookup(pane,hit.token);};
        $('[data-hint-hide]',card).onclick=clear;
        card.onpointerenter=()=>{clearTimeout(timer);clearTimeout(leave);leave=null;};
        card.onpointerleave=depart;
        pane.append(card);
        const base=pane.getBoundingClientRect(),top=spot.top-base.top-card.offsetHeight-6;
        card.style.left=Math.max(5,Math.min(base.width-card.offsetWidth-5,spot.left-base.left-28))+'px';
        card.style.top=Math.max(5,Math.min(base.height-card.offsetHeight-5,top>4?top:spot.bottom-base.top+6))+'px';
      }catch{/* Unreadable PDFs still have the explicit lookup tool. */}
    }
    listen(view,'pointermove',e=>{
      if(e.buttons||e.pointerType==='touch'||view.dataset.ink){clear();return;}
      if(!on(hoverKey))return;
      const x=e.clientX,y=e.clientY;
      if(card){
        if(x>=spot.left-2&&x<=spot.right+2&&y>=spot.top-3&&y<=spot.bottom+3){clearTimeout(timer);clearTimeout(leave);leave=null;return;}
        if(!leave)leave=setTimeout(()=>{leave=null;card?.remove();card=spot=null;},270);
      }
      clearTimeout(timer);const serial=++seq;
      if(!e.target.closest('.textLayer'))return;
      timer=setTimeout(()=>reveal(x,y,serial),490);
    });
    listen(pane,'xrhover',e=>{if(e.detail)clear();});
    listen(view,'pointerleave',depart);
    listen(view,'scroll',clear);
    listen(modal,'pointerdown',e=>{if(!card?.contains(e.target))clear();});
    listen(document,'selectionchange',()=>{if(!window.getSelection()?.isCollapsed&&!card?.contains(window.getSelection()?.anchorNode))clear();});
    listen(window,'blur',clear);
    return ()=>{clear();abort.abort();};
  }

  function bindFollow(space,r,post,jump){
    const panes=$$('.reader',space);
    const titles=panes.map(p=>$('.pair-title',p));
    const toggle=document.createElement('button');
    toggle.className='plain cp-switch';toggle.dataset.followToggle='';
    toggle.setAttribute('aria-label','正文与附件双向跟随');
    titles[0].append(toggle);
    const abort=new AbortController();
    let timer,loading,seq=0,openMenu,enabled=on(followKey);
    const pills=titles.map((title,i)=>{
      const host=document.createElement('div');
      host.className='cp-match';host.hidden=true;
      host.innerHTML='<button class="plain" data-follow-go></button><button class="plain" data-follow-more aria-label="查看其他匹配">⌄</button>';
      title.append(host);
      return host;
    });
    const close=()=>{openMenu?.remove();openMenu=null;};
    function draw(i,items,source,dest){
      const host=pills[i];
      const current=items[0],target=i?'正文':'附件';
      host.hidden=!current;
      if(!current)return;
      const label=x=>(x.item.role==='proof'?'证明 · ':'')+x.label+' · '+target+' '+x.item.page+' 页';
      const go=hit=>{
        close();
        if(!enabled||panes[i].snapshot()?.digest!==source.digest||panes[i].snapshot()?.page!==source.page||
           panes[1-i].snapshot()?.digest!==dest.digest)return;
        jump({digest:dest.digest,page:hit.item.page,rect:hit.item.rect},true);
      };
      const first=$('[data-follow-go]',host),more=$('[data-follow-more]',host);
      first.textContent=label(current);first.title='定位'+target+'中的候选位置\n'+current.item.text;
      first.onclick=()=>go(current);
      more.hidden=items.length<2;
      more.textContent='+'+(items.length-1);
      more.onclick=()=>{
        const visible=openMenu?.parentNode===panes[i];close();if(visible)return;
        const menu=openMenu=document.createElement('div');menu.className='cp-choices';
        for(const hit of items){
          const b=document.createElement('button');
          b.className='plain';b.innerHTML='<strong></strong><span></span>';
          $('strong',b).textContent=label(hit);$('span',b).textContent=hit.item.text;
          b.onclick=()=>go(hit);menu.append(b);
        }
        panes[i].append(menu);
      };
    }
    async function update(){
      const id=++seq;
      if(!enabled||!space.isConnected)return;
      const [left,right]=panes.map(p=>p.snapshot?.());
      if(left?.digest!==r.digest||!right?.digest||right.digest===left.digest)return;
      if(loading?.digest!==right.digest){
        pills.forEach(el=>el.hidden=true);
        loading={digest:right.digest,request:post({op:'follow',origin:left.digest,digest:right.digest})};
      }
      try{
        const {pairs}=await loading.request;
        if(id!==seq||!enabled||!space.isConnected||panes[1].snapshot()?.digest!==right.digest)return;
        for(const i of [0,1]){
          const pos=i?right:left,source=i?'right':'left',dest=i?'left':'right';
          const result=[];
          for(const pair of pairs){
            const x=pair[source].find(x=>x.page===pos.page);
            if(!x)continue;
            for(const item of pair[dest]){
              if(x.role==='mention'&&item.role==='mention')continue;
              const label=x.role==='proof'?item.label:x.label;
              result.push({item,label,offset:Math.abs(x.rect[1]-(pos.dy||0)-.22)});
            }
          }
          result.sort((a,b)=>a.offset-b.offset||Number(b.item.role==='proof')-Number(a.item.role==='proof')||a.item.page-b.item.page);
          draw(i,result,pos,i?left:right);
        }
      }catch{
        if(id!==seq)return;
        loading=null;
        toggle.title='附件暂时无法解析，可关闭跟随后重新开启。';
      }
    }
    function schedule(){
      if(!enabled)return;
      clearTimeout(timer);timer=setTimeout(update,235);
    }
    const listen=(el,event,fn)=>el.addEventListener(event,fn,{signal:abort.signal,passive:true});
    for(const p of panes){
      listen($('[data-part=paper-view],#paper-view',p),'scroll',()=>{close();schedule();});
      listen(p,'pagejump',schedule);
      listen($('[data-part=edition],#edition',p),'change',()=>{close();pills.forEach(el=>el.hidden=true);schedule();});
    }
    listen(space,'locationchange',schedule);
    listen(modal,'pointerdown',e=>{if(!e.target.closest('.cp-match,.cp-choices'))close();});
    function set(){
      toggle.setAttribute('aria-pressed',String(enabled));
      toggle.textContent=enabled?'跟随中':'跟随';
      toggle.title='双向跟随 · 显示另一侧可能相关的章节、公式和图表，点击提示才会跳转';
      if(enabled)schedule();
      else{seq++;close();pills.forEach(el=>el.hidden=true);}
    }
    toggle.onclick=()=>{enabled=!enabled;localStorage.setItem(followKey,enabled?'1':'0');set();};
    set();
    return ()=>{seq++;clearTimeout(timer);close();abort.abort();};
  }
  return {bindHover,bindFollow,preference};
})();
