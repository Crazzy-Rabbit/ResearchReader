'use strict';
const CompareSpots=(()=>{
  const send=(op='list',fields={})=>api('spot-boards',{op,epoch:state.epoch,...fields});
  const position=x=>x.view.sources[0];
  const info=x=>{
    const a=record(x.paper),p=position(x);
    return code(x.paper)+' · '+(a?.alias||a?.title||'来源已移除')+' · '+(a?.digest===p.digest?'正文':'附件')+' p.'+p.page;
  };

  function attach(shelf,pane,image){
    const host=document.createElement('section');host.className='cp-picker';
    $('.fx-list',shelf).before(host);
    host.innerHTML=`<div class="cp-bar"><strong>选择 2–4 个区域</strong><button class="plain" data-unpick>清空</button>
      <button class="primary" data-compare>开始对照</button></div>
      <div class="cp-selected"></div><div class="cp-saved"></div><div class="cp-spots"></div>`;
    const list=$('.cp-spots',host),sets=$('.cp-saved',host),picks=$('.cp-selected',host),start=$('[data-compare]',host);
    const chosen=new Map(ClipShelf.items().map(x=>[x.id,x]));
    let entries=[],saved=[],watch,loaded=false;
    function update(){
      start.disabled=chosen.size<2;start.textContent=chosen.size?'开始对照 · '+chosen.size:'开始对照';
      $('[data-unpick]',host).hidden=!chosen.size;
      picks.innerHTML=[...chosen.values()].map(x=>`<button class="plain" data-pick-spot="${x.id}" title="${esc(info(x))}"><span>${esc(x.title)}</span> ×</button>`).join('');
      for(const b of $$('[data-pick-spot]',list)){
        const id=+b.dataset.pickSpot,selected=chosen.has(id);
        b.disabled=!selected&&chosen.size===4;
        b.setAttribute('aria-pressed',String(selected));
        $('em',b).textContent=selected?[...chosen.keys()].indexOf(id)+1:'+';
      }
    }
    function collection(rows){
      saved=rows;
      sets.innerHTML=rows.length?`<details open><summary>已收藏的对照 · ${rows.length}</summary>${rows.map(x=>`<div>
        <button class="plain" data-board="${x.id}"><b>${esc(x.title)}</b><small>${x.items.map(a=>code(a.paper)).join(' / ')}</small></button>
        <button class="plain" data-erase="${x.id}" aria-label="移除对照收藏">移除</button></div>`).join('')}</details>`:'';
    }
    function open(items,layout,title){
      board(items,layout,title,collection,(x)=>{
        shelf.close();ClipShelf.jump(x,pane);
      });
    }
    host.onclick=async e=>{
      const b=e.target.closest('button');if(!b)return;
      const k=b.dataset;
      if(k.pickSpot){
        const id=+k.pickSpot,x=entries.find(a=>a.id===id);
        if(chosen.has(id))chosen.delete(id);else if(x&&chosen.size<4)chosen.set(id,x);
        update();
      }else if('unpick' in k){chosen.clear();ClipShelf.clear();show(true,entries.filter(x=>x.id>0),'');}
      else if('compare' in k)open([...chosen.values()],'auto','');
      else if(k.board||k.erase){
        const x=saved.find(o=>o.id===+(k.board||k.erase));
        if(!x)return;
        if(k.board)open(x.items,x.layout,x.title);
        else if(await ask('移除「'+x.title+'」？','仅移除对照收藏，保留各篇文献与原快照。','移除',true)){
          try{collection((await send('remove',{id:x.id,stamp:x.stamp})).items);}
          catch(err){toast(err.message);}
        }
      }
    };
    shelf.addEventListener('close',()=>watch?.disconnect());
    function show(active,items,query){
      watch?.disconnect();host.hidden=!active;
      if(!active)return;
      if(!loaded){
        loaded=true;
        send().then(res=>collection(res.items)).catch(e=>{loaded=false;sets.textContent=e.message;});
      }
      entries=[...ClipShelf.items(),...items.filter(x=>x.kind==='spot'&&Scenes.valid(x.view))];
      for(const id of chosen.keys())if(!entries.some(x=>x.id===id))chosen.delete(id);
      const rows=entries.filter(x=>[info(x),record(x.paper)?.title,x.title].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
      list.innerHTML=rows.map(x=>`<button class="plain" data-pick-spot="${x.id}">
        <i></i><span><b>${esc(x.title)}</b><small>${esc(info(x))}</small></span><em></em></button>`).join('')||
        `<p class="empty">${entries.length?'没有匹配的区域':'先在「区域快照」保存两处原文，再来这里对照。'}</p>`;
      update();
      watch=new IntersectionObserver(records=>{
        for(const {target,isIntersecting} of records)if(isIntersecting){
          watch.unobserve(target);
          const x=rows.find(o=>o.id===+target.dataset.pickSpot);
          if(x)image($('i',target),x.paper,position(x),x.rect);
        }
      },{root:list});
      for(const b of $$('button',list))watch.observe(b);
    }
    return {show};
  }

  function board(items,layout,title,onSave,jump){
    const n=items.length,entries=new Map();
    const d=TempStack.panel('跨文献对照',`<div class="cp-tools">
      <span>${esc(title||'拖动标题交换位置 · Ctrl / ⌘ + 滚轮缩放')}</span>
      <button class="plain" data-cp-sync aria-pressed="false">同步缩放</button>
      <button class="plain" data-cp-hide aria-pressed="false">隐藏来源</button>
      <select aria-label="排列方式"><option value="auto">自动排列</option><option value="row">横向并排</option><option value="column">上下排列</option></select>
      <button data-save-board ${title?'hidden':''}>${title?'另存对照':'收藏对照'}</button></div>
      <div class="cp-grid" data-size="${n}"></div>`);
    d.classList.add('cp-board');
    const grid=$('.cp-grid',d),sel=$('select',d),save=$('[data-save-board]',d);
    const sync=$('[data-cp-sync]',d),hide=$('[data-cp-hide]',d);
    let drag=null,synced=false,ratio=1;
    const arranged=()=>Array.from(grid.children,card=>entries.get(card));
    function exchange(a,b){
      if(!a||!b||a===b)return;
      const place=document.createComment('swap');
      a.replaceWith(place);b.replaceWith(a);place.replaceWith(b);
      save.hidden=false;
    }
    sel.value=grid.dataset.flow=layout;
    sel.onchange=()=>{grid.dataset.flow=sel.value;save.hidden=false;};
    hide.onclick=()=>{
      const value=grid.classList.toggle('cp-minimal');
      hide.setAttribute('aria-pressed',String(value));hide.textContent=value?'显示来源':'隐藏来源';
    };
    sync.onclick=()=>{
      synced=!synced;sync.setAttribute('aria-pressed',String(synced));
      if(synced){
        ratio=arranged()[0].scale;
        for(const row of entries.values())row.zoom?.(ratio);
      }
    };
    save.onclick=()=>{
      const box=TempStack.panel('收藏对照','<form class="fx-save"><input required maxlength="80" aria-label="对照名称" placeholder="例如，不同模型的适用假设"><button class="primary">收藏</button></form>');
      const field=$('input',box);field.focus();
      $('form',box).onsubmit=async e=>{
        e.preventDefault();
        if(!field.value.trim()||$('form button',box).disabled)return;
        $('form button',box).disabled=true;
        try{
          // Named snapshots keep their ids, edits to the board are saved as separate coordinates.
          const frames={},ids=arranged().map(({item:x},i)=>{
            if(x.id>0)return x.id;
            const id=-(i+1);
            frames[id]={kind:'spot',framed:!!x.view.framed,title:x.title,rect:x.rect,view:x.view};
            return id;
          });
          const res=await send('save',{ids,frames,layout:sel.value,title:field.value.trim()});
          onSave(res.items);$('.cp-tools span',d).textContent=field.value.trim();save.hidden=true;save.textContent='另存对照';box.close();
        }catch(err){$('[role=alert]',box).textContent=err.message;}
        finally{$('form button',box).disabled=false;}
      };
    };
    items.forEach(x=>{
      const card=document.createElement('article'),p=position(x);
      const row={item:x,scale:1};
      entries.set(card,row);
      card.innerHTML=`<div class="cp-caption"><div draggable="true" title="拖到其他区域交换位置"><strong>${esc(x.title)}</strong><small>${esc(info(x))}</small></div>
        <button class="plain" data-cp-swap title="与下一个区域交换位置">交换</button>
        <button class="plain" data-cs-edit>微调</button>
        <button class="plain" data-original>原文 ↗</button></div>
        <div class="cp-viewport">载入本地原文…</div>
        <div class="cp-scale"><button aria-label="缩小">−</button><button title="重置缩放">适应</button><button aria-label="放大">＋</button></div>`;
      grid.append(card);
      const view=$('.cp-viewport',card),back=$('[data-original]',card),edit=$('[data-cs-edit]',card);
      $('[data-cp-swap]',card).onclick=()=>exchange(card,card.nextElementSibling||grid.firstElementChild);
      card.ondragstart=e=>{
        if(!e.target.closest('[draggable]'))return;
        drag=card;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain','');
      };
      card.ondragend=()=>{drag=null;};
      card.ondragover=e=>{if(drag)e.preventDefault();};
      card.ondrop=e=>{if(drag){e.preventDefault();exchange(drag,card);drag=null;}};
      back.disabled=edit.disabled=!Scenes.valid(x.view);
      back.onclick=()=>{if(!StudioTabs.busy()){d.close();jump(row.item);}};
      if(back.disabled){view.textContent='原文件已失效';return;}
      let img,dx=0,dy=0,grab=null;
      const [out,reset,plus]=$$('button', $('.cp-scale',card));
      function paint(){
        if(!img)return;
        const w=view.clientWidth,h=view.clientHeight;
        const ratio=Math.min(w/img.naturalWidth,h/img.naturalHeight)*row.scale;
        const limit=(v,m)=>Math.max(-m,Math.min(m,v));
        const width=img.naturalWidth*ratio,height=img.naturalHeight*ratio;
        dx=limit(dx,Math.max(0,(width-w)/2));dy=limit(dy,Math.max(0,(height-h)/2));
        img.style.width=width+'px';img.style.height=height+'px';
        img.style.transform=`translate(${dx-width/2}px,${dy-height/2}px)`;
        view.classList.toggle('cp-zoom',row.scale>1);
        reset.textContent=row.scale===1?'适应':Math.round(row.scale*100)+'%';
        out.disabled=row.scale===1;plus.disabled=row.scale>=6;
      }
      row.zoom=(next,x=0,y=0)=>{
        dx=x+(dx-x)*next/row.scale;dy=y+(dy-y)*next/row.scale;row.scale=next;paint();
      };
      function zoom(to,x=0,y=0){
        ratio=Math.max(1,Math.min(6,to));
        row.zoom(ratio,x,y);
        if(synced)for(const other of entries.values())if(other!==row)other.zoom?.(ratio);
      }
      plus.onclick=()=>zoom(row.scale*1.3);out.onclick=()=>zoom(row.scale/1.3);reset.onclick=()=>zoom(1);
      view.ondblclick=()=>zoom(row.scale===1?2:1);
      view.onwheel=e=>{
        if(!e.ctrlKey&&!e.metaKey)return;
        e.preventDefault();const box=view.getBoundingClientRect();
        zoom(row.scale*(e.deltaY<0?1.15:1/1.15),e.clientX-box.left-box.width/2,e.clientY-box.top-box.height/2);
      };
      view.onpointerdown=e=>{
        if(e.button||row.scale===1)return;
        view.setPointerCapture(e.pointerId);grab=[e.clientX-dx,e.clientY-dy];
      };
      view.onpointermove=e=>{if(grab){dx=e.clientX-grab[0];dy=e.clientY-grab[1];paint();}};
      view.onlostpointercapture=()=>grab=null;
      const observer=new ResizeObserver(paint);observer.observe(view);
      d.addEventListener('close',()=>observer.disconnect(),{once:true});
      async function load(next){
        let url;
        edit.disabled=true;
        try{
          const blob=await api('spot-image',{epoch:state.epoch,paper:x.paper,digest:p.digest,page:p.page,rect:next.rect},true);
          if(!d.open)return;
          const image=new Image();image.draggable=false;image.alt=x.title;
          image.src=url=URL.createObjectURL(blob);await image.decode();
          if(!d.open)return;
          if(next!==x){
            row.item={...next,id:null};
            if(x.id<0)Object.assign(x,next);
            save.hidden=false;dx=dy=0;
          }
          img=image;view.replaceChildren(img);paint();
        }catch(err){
          if(img)toast(err.message||'快照更新失败');
          else view.textContent=err.message||'本机快照读取失败';
        }finally{if(url)URL.revokeObjectURL(url);edit.disabled=false;}
      }
      edit.onclick=()=>ClipShelf.adjust(row.item,load);
      load(x);
    });
  }
  return {attach,board};
})();
