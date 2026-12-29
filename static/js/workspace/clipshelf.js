'use strict';
// The temporary tray lives in this window. Only the user-selected coordinates are saved.
const ClipShelf=(()=>{
  let epoch='',tray=[],uid=0;
  function items(){
    if(epoch!==state.epoch){tray=[];epoch=state.epoch;}
    tray=tray.filter(x=>Scenes.valid(x.view));
    return tray;
  }
  function flash(){
    for(const pane of $$('.workspace .reader',modal))indicate(pane);
  }
  function clear(){tray=[];flash();}
  function jump(x,pane){
    const p=x.view.sources[0];
    if(!x.view.framed)return Lens.jump(p.digest,p.page,[],p,pane);
    const rect=x.rect;
    const target={...p,dy:Math.max(0,rect[1]-.12),dx:Math.max(0,rect[0]-.06),proof:[rect]};
    Lens.jump(p.digest,p.page,[rect],target,pane);
  }
  function indicate(pane){
    $('.cs-tray',pane)?.remove();
    const count=items().length;
    if(!count||pane!==$('.workspace .reader',modal))return;
    const box=document.createElement('div');box.className='cs-tray';
    box.innerHTML=`<button class="plain" data-clip-list>临时对照 · ${count}/4</button>
      <button class="plain" data-clip-empty title="清空临时对照" aria-label="清空临时对照">${icon('close')}</button>`;
    $('.pdf-body',pane).append(box);
    $('[data-clip-list]',box).onclick=()=>FocusUI.shelf(pane,'compare');
    $('[data-clip-empty]',box).onclick=clear;
  }
  function add(pane,x){
    const list=items();
    if(list.length>=4){
      toast('已选 4 个区域，可在对照面板清空后重新选择。');
      return FocusUI.shelf(pane,'compare');
    }
    list.push(x);flash();
    if(list.length<2)return toast('已加入临时对照 · 再框选一处即可并排查看');
    CompareSpots.board([...list],'auto','',()=>toast('已收藏对照'),item=>jump(item,pane));
  }
  // Edit in original page coordinates. The reader's zoom, columns and clipping do not enter the math.
  async function adjust(x,apply){
    const p=x.view.sources[0],original=x.rect.slice();
    const d=TempStack.panel('微调快照',`<div class="cs-controls">
      <small>拖动边框或内部 · 方向键微调 · Shift 加速</small>
      <button class="plain" data-cs-view disabled>整页</button>
      <button class="plain" data-cs-reset disabled>还原</button>
      <button class="primary" data-cs-apply disabled>应用</button></div>
      <div class="cs-scroll"><small>正在读取本地 PDF…</small></div>`);
    d.classList.add('cs-adjust');
    const host=$('.cs-scroll',d),view=$('[data-cs-view]',d),reset=$('[data-cs-reset]',d),ok=$('[data-cs-apply]',d);
    let url;
    try{
      const blob=await api('spot-image',{epoch:state.epoch,paper:x.paper,digest:p.digest,page:p.page,rect:[0,0,1,1]},true);
      if(!d.open)return;
      const image=new Image();image.alt='原文第 '+p.page+' 页';image.draggable=false;
      image.src=url=URL.createObjectURL(blob);await image.decode();
      if(!d.open)return;
      const page=document.createElement('div');page.className='cs-page';
      const frame=document.createElement('div');frame.className='cs-frame';frame.tabIndex=0;
      frame.setAttribute('role','group');frame.ariaLabel='移动选框';
      const edges={n:'上',s:'下',w:'左',e:'右',nw:'左上',ne:'右上',sw:'左下',se:'右下'};
      for(const [edge,name] of Object.entries(edges)){
        const b=document.createElement('button');b.type='button';b.dataset.edge=edge;
        b.ariaLabel='调整'+name+'边界';b.title=b.ariaLabel;frame.append(b);
      }
      page.append(image,frame);host.replaceChildren(page);
      const w=image.naturalWidth,h=image.naturalHeight;
      let rect=original.slice(),full=false,drag=null;
      function paint(){
        const [l,t,r,b]=rect;
        Object.assign(frame.style,{left:l*100+'%',top:t*100+'%',width:(r-l)*100+'%',height:(b-t)*100+'%'});
      }
      function center(){
        const [l,t,r,b]=rect;
        const width=Math.max(80,host.clientWidth-40),height=Math.max(80,host.clientHeight-40);
        const scale=full?Math.min(width/w,height/h):
          Math.min(2,width/(w*Math.min(1,(r-l)*1.4)),height/(h*Math.min(1,(b-t)*1.4)));
        page.style.width=w*scale+'px';page.style.height=h*scale+'px';
        host.scrollLeft=(l+r)*.5*page.offsetWidth+16-host.clientWidth*.5;
        host.scrollTop=(t+b)*.5*page.offsetHeight+16-host.clientHeight*.5;
        view.textContent=full?'看选区':'整页';
      }
      const limit=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
      function change([l,t,r,b],edge,dx,dy){
        if(!edge){
          dx=limit(dx,-l,1-r);dy=limit(dy,-t,1-b);
          rect=[l+dx,t+dy,r+dx,b+dy];
        }else{
          const mw=Math.min(4/w,r-l),mh=Math.min(4/h,b-t);
          if(edge.includes('w'))l=limit(l+dx,0,r-mw);
          if(edge.includes('e'))r=limit(r+dx,l+mw,1);
          if(edge.includes('n'))t=limit(t+dy,0,b-mh);
          if(edge.includes('s'))b=limit(b+dy,t+mh,1);
          rect=[l,t,r,b];
        }
        paint();
      }
      frame.onpointerdown=e=>{
        if(e.button||drag)return;
        e.preventDefault();e.target.focus({preventScroll:true});
        drag={x:e.clientX,y:e.clientY,edge:e.target.dataset.edge,from:rect.slice(),id:e.pointerId};
        frame.setPointerCapture(e.pointerId);
      };
      frame.onpointermove=e=>{
        if(drag?.id===e.pointerId)change(drag.from,drag.edge,(e.clientX-drag.x)/page.offsetWidth,(e.clientY-drag.y)/page.offsetHeight);
      };
      frame.onlostpointercapture=()=>{drag=null;};
      frame.onkeydown=e=>{
        const shift={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
        if(!shift||drag)return;
        e.preventDefault();e.stopPropagation();
        const step=e.shiftKey?10:1;
        change(rect,e.target.dataset.edge,shift[0]*step/w,shift[1]*step/h);
        e.target.scrollIntoView({block:'nearest',inline:'nearest'});
      };
      ok.disabled=reset.disabled=view.disabled=false;
      view.onclick=()=>{full=!full;center();frame.focus({preventScroll:true});};
      reset.onclick=()=>{rect=original.slice();paint();center();frame.focus({preventScroll:true});};
      ok.onclick=()=>{
        const pos={...p,dx:Math.max(0,rect[0]-.06),dy:Math.max(0,rect[1]-.12)};
        d.close();apply({...x,kind:'spot',framed:true,rect,view:{...x.view,framed:true,sources:[pos]}});
      };
      paint();center();frame.focus({preventScroll:true});
      const resize=new ResizeObserver(center);resize.observe(host);
      d.addEventListener('close',()=>resize.disconnect(),{once:true});
    }catch(err){host.textContent=err.message||'无法读取本机 PDF';}
    finally{if(url)URL.revokeObjectURL(url);}
  }
  function actions(popup,pane,r,src,reset){
    const p=pane.snapshot();
    const id=--uid;
    let x={id,kind:'spot',framed:true,paper:r.id,title:code(r.id)+' · '+(r.digest===src.digest?'正文':'附件')+' p.'+src.page+' · 区域 '+(-id),
      view:{mode:'single',key:'single:'+r.id,id:r.id,framed:true,sources:[{...p,digest:src.digest,page:src.page,
        dx:Math.max(0,src.rects[0][0]-.06),dy:Math.max(0,src.rects[0][1]-.12)}]},rect:src.rects[0]};
    $('[data-clip-add]',popup).onclick=()=>{reset();add(pane,x);};
    $('[data-clip-save]',popup).onclick=()=>{
      reset();
      const d=TempStack.panel('保存框选快照',`<div class="cs-preview">正在读取原文…</div>
        <form class="fx-save"><div><small>${esc(code(r.id))} · 第 ${src.page} 页</small>
        <input aria-label="快照名称" maxlength="80" required></div><button type="button" data-cs-edit>微调</button><button class="primary">保存</button></form>`);
      d.classList.add('pn-panel','cs-editor');
      const field=$('input',d),save=$('form .primary',d),edit=$('[data-cs-edit]',d);
      field.value=x.title;field.select();
      const p=x.view.sources[0],host=$('.cs-preview',d);
      let url,seq=0;
      d.addEventListener('close',()=>{if(url)URL.revokeObjectURL(url);});
      function preview(){
        const n=++seq;
        api('spot-image',{epoch:state.epoch,paper:r.id,digest:p.digest,page:p.page,rect:x.rect},true).then(blob=>{
          if(!d.open||n!==seq)return;
          if(url)URL.revokeObjectURL(url);
          const img=new Image();img.alt='框选区域预览';img.src=url=URL.createObjectURL(blob);host.replaceChildren(img);
        }).catch(err=>{if(n===seq)host.textContent=err.message;});
      }
      preview();
      edit.onclick=()=>adjust(x,next=>{x=next;preview();});
      $('form',d).onsubmit=async e=>{
        e.preventDefault();if(save.disabled)return;
        save.disabled=edit.disabled=true;
        try{
          await api('focus',{epoch:state.epoch,op:'save',kind:'spot',framed:true,view:x.view,rect:x.rect,title:field.value});
          d.close();toast('已保存到「阅读快照与布局」');
        }catch(err){$('[role=alert]',d).textContent=err.message;}
        finally{save.disabled=edit.disabled=false;}
      };
    };
  }
  return {items,actions,jump,indicate,clear,adjust};
})();
