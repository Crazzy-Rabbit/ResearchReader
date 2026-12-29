'use strict';
// A paper and its local attachments share one atlas. The reader below is kept intact.
const Atlas=(()=>{
  function open(id,digest,requested=null,requestedPart=''){
    const r=record(id);
    if(!r)return;
    const files=[r,...r.files].filter(f=>f.pdf&&f.digest);
    if(!files.length){toast('请先关联本地 PDF。');return;}
    const epoch=state.epoch, sets=new Map(), problems=[];
    const name=f=>f===r?'正文':f.edition_name||f.source?.split('\n')[0].split(/[\\/]/).at(-1)||f.kind;
    const file=f=>f===r?'正文':f.edition_name||f.kind||'附件';
    const box=document.createElement('dialog'),q=s=>$(s,box);
    box.className='atlas-dialog';
    box.setAttribute('aria-label','图表浏览');
    box.innerHTML=`<header>
      <div><b>图表浏览</b><span title="${esc(r.title)}">${code(r.id)} · ${esc(r.alias||r.title)}</span></div>
      <div class="at-kinds">${[['all','全部'],['F','图'],['T','表']].map(([k,v])=>`<button data-atlas-kind="${k}" aria-pressed="${k==='all'}">${v}</button>`).join('')}</div>
      ${files.length>1?`<select aria-label="来源文件" data-atlas-file><option value="">全部文件</option>${files.map((f,i)=>`<option value="${i}">${esc(name(f))}</option>`).join('')}</select>`:''}
      <button type="button" class="plain" data-atlas-close title="关闭图表浏览" aria-label="关闭图表浏览">${icon('close')}</button>
    </header>
    <div class="at-body">
      <div class="at-side">
        <label>${icon('search')}<input type="search" aria-label="搜索图表" placeholder="编号或图注"></label>
        <div class="at-list"></div>
        <div class="at-status" role="status"></div>
      </div>
      <div class="at-middle">
        <div class="at-controls" hidden>
          <button class="plain" data-atlas-prev title="上一项 · ←">${icon('arrow')}</button>
          <span class="at-index"></span>
          <button class="plain" data-atlas-next title="下一项 · →">${icon('arrow')}</button>
          <div></div>
          <button class="plain" data-atlas-minus title="缩小">−</button>
          <button class="plain" data-atlas-fit title="适合窗口"></button>
          <button class="plain" data-atlas-plus title="放大">+</button>
          <button class="plain" data-atlas-crop title="手动框选或恢复自动范围">裁切</button>
          <button data-atlas-page>看整页</button>
        </div>
        <div class="atlas-view"></div>
      </div>
      <div class="at-info"></div>
    </div>`;
    document.body.append(box);box.showModal();
    const list=q('.at-list'),info=q('.at-info'),view=q('.atlas-view'),selector=q('[data-atlas-file]'),
      search=q('input'),controls=q('.at-controls'),status=q('.at-status');
    let part='',kind='all',items=[],current,zoom=1,whole=false,turn=0,loaded=0,url='',drag,abort;
    q('[data-atlas-close]').onclick=()=>box.close();
    function cleanup(){
      turn++;abort?.abort();
      if(url)URL.revokeObjectURL(url);
      url='';
    }
    box.onclose=()=>{cleanup();observer.disconnect();box.remove();};
    function source(hit){
      return {digest:hit.f.digest,page:hit.page,proof:[hit.rect]};
    }
    function follow(hit){
      if(epoch!==state.epoch||!record(r.id)){box.close();toast('文献已变化，请重新打开。');return;}
      box.close();
      if(hit.f!==r&&r.pdf){
        const leftRef=current?.f===r?current:references(current).find(x=>x.f===r);
        const left=leftRef?source(leftRef):null;
        openSupplement(r.id,hit.f.digest,left,source(hit));
      }else if(hit.f===r&&current?.f!==r&&current?.f.kind==='补充材料'){
        openSupplement(r.id,current.f.digest,source(hit),source(current));
      }else openDesk(r.id,source(hit));
    }
    function references(item){
      const refs=[];
      for(const f of files){
        const data=sets.get(f.digest);if(!data)continue;
        if(f!==item.f&&(f!==r||item.f.kind!=='补充材料'))continue;
        const key=f===item.f?item.label:item.label.replace(/^main:/,'sup:');
        for(const ref of data.contexts[key]||[])refs.push({...ref,f});
      }
      return refs;
    }
    function pin(){
      const item=current;
      if(!item)return;
      box.close();
      if(!modal.open||!modal.classList.contains('desk'))openDesk(r.id,Reading.anchor(item.f));
      Floating.pin(r,item,()=>openDesk(r.id,source(item)));
    }
    q('[data-atlas-crop]').onclick=()=>{
      if(part)return Floating.crop(r,current,choosePart,part);
      if(current)Floating.crop(r,current,()=>{
        whole=false;preview();update(true);
      });
    };
    function choosePart(key){
      part=key;whole=false;preview();showInfo();
    }
    function showInfo(){
      if(!current){info.replaceChildren();return;}
      const refs=references(current),item=current,panel=item.parts?.[part];
      q('[data-atlas-crop]').textContent=panel?'编辑子图':item.personal?.box?'调整裁切':'裁切';
      const scroll=info.scrollTop;
      if(info.currentItem===item&&info.contains(document.activeElement)&&document.activeElement.tagName==='TEXTAREA'){
        // A later attachment can finish loading while the user is typing. Leave the editor mounted.
        return;
      }
      info.currentItem=item;
      info.innerHTML=`<div class="at-source">${esc(name(item.f))} · 第 ${item.page} 页</div>
        <h2>${esc(item.name)}${part}</h2>
        ${item.kind==='F'?`<div class="at-parts">
          ${['',...Object.keys(item.parts||{})].map(key=>`<button data-part-key="${key}" aria-pressed="${part===key}">${key||'整图'}</button>`).join('')}
          <button data-add-part>＋ 子图</button></div>`:''}
        <div class="at-tasks"><button class="primary" data-atlas-origin>回到原文</button><button data-atlas-context>上下文</button>
        <button data-atlas-temp title="临时固定图表与图注，关闭阅读器即清除">临时固定</button>${panel?'<button data-part-star>收藏子图</button>':`<button data-atlas-pin title="悬浮在阅读器中，随阅读现场恢复">${icon('pin')}固定</button><button data-atlas-compare title="选择另一篇论文的图表">${icon('pair')}对比</button>`}</div>
        <div class="at-personal"></div>
        <p class="at-caption">${esc(panel?.caption||item.title.slice(item.name.length).replace(/^\s*[|.:：—–-]?\s*/,''))}</p>
        <h3>引用段落 <span>${refs.length}</span></h3>${refs.length?refs.map((x,i)=>`<button class="at-cite" data-atlas-ref="${i}">
          <span>${esc(file(x.f))} · 第 ${x.page} 页 ${icon('arrow')}</span>${esc(x.text)}</button>`).join(''):
          `<p class="at-help">${loaded<files.length?'正在查找文内引用…':'未找到编号匹配的段落。'}</p>`}`;
      q('[data-atlas-origin]').onclick=()=>follow(panel?{...item,rect:panel.box}:item);
      q('[data-atlas-context]').onclick=()=>{
        const [group,key]=item.label.split(':');
        Around.open(r,{...source(item),rect:item.rect,kind:item.kind,group,number:key.slice(1),
          name:item.name+part,caption:panel?.caption||item.title,image:imagePath(item,'image',part)},follow);
      };
      for(const b of $$('[data-part-key]',box))b.onclick=()=>choosePart(b.dataset.partKey);
      if(item.kind==='F')q('[data-add-part]').onclick=()=>Floating.crop(r,item,choosePart,'');
      if(panel){
        q('[data-part-star]').onclick=async()=>{
          try{
            const res=await fetch(imagePath(item,'image',panel.part));
            if(!res.ok)throw Error('无法读取子图。');
            const blob=await res.blob();
            if(box.open&&epoch===state.epoch&&item===current&&part===panel.part)
              editFigure({paper:r.id,digest:item.f.digest,page:item.page,rects:[panel.box],kind:'图',
                title:item.name+part,note:panel.caption},blob);
          }catch(e){toast(e.message);}
        };
      }else{
        q('[data-atlas-pin]').onclick=pin;
        q('[data-atlas-compare]').onclick=()=>Floating.compare(r,item);
        Floating.notes(r,item,q('.at-personal'));
      }
      q('[data-atlas-temp]').onclick=()=>{
        box.close();
        if(!modal.open||!modal.classList.contains('desk'))openDesk(r.id,Reading.anchor(item.f));
        const pane=$$('.workspace .reader',modal).find(p=>p.snapshot()?.digest===item.f.digest);
        Floating.temporary(r,pane,{digest:item.f.digest,page:item.page,rects:[panel?.box||item.rect]},
          {image:imagePath(item,'image',part),caption:panel?.caption||item.title});
      };
      for(const b of $$('[data-atlas-ref]',box))b.onclick=()=>follow(refs[+b.dataset.atlasRef]);
      info.scrollTop=scroll;
    }
    function scale(next=zoom,x=view.clientWidth/2,y=view.clientHeight/2){
      const img=q('.atlas-view img');
      if(!img?.naturalWidth)return;
      const v=view.getBoundingClientRect(),rect=img.getBoundingClientRect();
      const px=(x+v.left-rect.left)/rect.width,py=(y+v.top-rect.top)/rect.height;
      zoom=Math.min(8,Math.max(1,next));
      const w=Math.max(1,view.clientWidth-34),h=Math.max(1,view.clientHeight-34);
      img.style.width=Math.round(Math.min(w,h*img.naturalWidth/img.naturalHeight)*zoom)+'px';
      img.style.cursor=zoom>1?'grab':'zoom-in';
      const now=img.getBoundingClientRect();
      view.scrollLeft+=now.left-v.left+px*now.width-x;
      view.scrollTop+=now.top-v.top+py*now.height-y;
      q('[data-atlas-fit]').textContent=zoom===1?'适应':Math.round(zoom*100)+'%';
      q('[data-atlas-minus]').disabled=zoom<=1;q('[data-atlas-plus]').disabled=zoom>=8;
    }
    const observer=new ResizeObserver(()=>scale());
    observer.observe(view);
    view.onwheel=e=>{
      if(!e.ctrlKey&&!e.metaKey)return;
      e.preventDefault();
      const v=view.getBoundingClientRect();
      scale(zoom*Math.exp(-e.deltaY*.002),e.clientX-v.left,e.clientY-v.top);
    };
    view.ondblclick=e=>{
      const v=view.getBoundingClientRect();
      scale(zoom>1?1:2,e.clientX-v.left,e.clientY-v.top);
    };
    view.onpointerdown=e=>{
      if(zoom===1||e.button!==0||e.target.tagName!=='IMG')return;
      view.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,view.scrollLeft,view.scrollTop];
    };
    view.onpointermove=e=>{
      if(drag&&view.hasPointerCapture(e.pointerId)){
        view.scrollLeft=drag[2]+drag[0]-e.clientX;view.scrollTop=drag[3]+drag[1]-e.clientY;
      }
    };
    view.onlostpointercapture=()=>drag=null;
    q('[data-atlas-plus]').onclick=()=>scale(zoom*1.4);
    q('[data-atlas-minus]').onclick=()=>scale(zoom/1.4);
    q('[data-atlas-fit]').onclick=()=>scale(1);
    q('[data-atlas-page]').onclick=()=>{whole=!whole;preview();};
    function imagePath(x,mode,key=''){return `/api/atlas/${r.id}/${x.f.digest}/${x.index}/${mode}`+(mode==='image'&&key?'?part='+key:'');}
    async function preview(){
      cleanup();zoom=1;
      const token=turn,item=current;
      view.textContent='正在生成本地高清预览…';
      const full=q('[data-atlas-page]');
      full.hidden=false;full.textContent=whole?'看局部':'看整页';
      q('[data-atlas-fit]').textContent='适应';
      abort=new AbortController();
      try{
        const res=await fetch(imagePath(item,whole?'page':'image',part),{signal:abort.signal});
        if(!res.ok)throw Error();
        const blob=await res.blob();if(token!==turn)return;
        full.hidden=!whole&&res.headers.get('X-Full-Page')==='1';
        const img=new Image();url=URL.createObjectURL(blob);img.src=url;img.draggable=false;
        img.alt=item.name;img.title='双击放大或还原 · 放大后拖动查看';
        await img.decode();if(token!==turn)return;
        view.replaceChildren(img);scale(1);
        if(box.open&&current===item)Trail.figure(r,item);
      }catch(e){if(token===turn)view.textContent='此处未能生成预览，请点击「回到原文」查看。';}
    }
    function choose(i,refresh=false){
      const changed=current!==items[i];
      current=items[i];
      controls.hidden=!current;
      if(!current){
        cleanup();info.replaceChildren();
        view.textContent=loaded<files.length?'正在本机识别图表…':search.value||kind!=='all'?'未找到匹配的图表。':'未识别到带编号的图表。扫描件可在阅读器中手动框选收藏。';
        return;
      }
      q('.at-index').textContent=(i+1)+' / '+items.length;
      q('[data-atlas-prev]').disabled=!i;q('[data-atlas-next]').disabled=i===items.length-1;
      for(const b of $$('[data-atlas-item]',box))b.setAttribute('aria-current',String(+b.dataset.atlasItem===i));
      if(!refresh||changed||loaded===files.length)q('[aria-current=true]').scrollIntoView({block:'nearest'});
      q('[data-atlas-crop]').textContent=current.personal?.box?'调整裁切':'裁切';
      if(changed){part='';whole=false;info.scrollTop=0;preview();}
      showInfo();
    }
    function step(delta){const i=items.indexOf(current)+delta;if(items[i])choose(i);}
    q('[data-atlas-prev]').onclick=()=>step(-1);q('[data-atlas-next]').onclick=()=>step(1);
    box.addEventListener('keydown',e=>{
      if(e.target.matches('input,select,textarea')||e.altKey||e.ctrlKey||e.metaKey)return;
      if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();e.stopPropagation();step(e.key==='ArrowLeft'?-1:1);}
    });
    function update(background=false){
      const word=search.value.trim().toLowerCase();
      items=files.flatMap((f,i)=>selector?.value&&+selector.value!==i?[]:sets.get(f.digest)?.items||[])
        .filter(x=>(kind==='all'||x.kind===kind)&&(!word||x.title.toLowerCase().includes(word)||x.label.toLowerCase().includes(word)));
      const rows=items.map((x,i)=>{
        if(!x.button){
          x.button=document.createElement('button');x.button.title=x.title;
          x.button.innerHTML=`<img loading="lazy" decoding="async" alt="" src="${imagePath(x,'thumb')}">
            <span><b>${esc(x.name)}</b><small>${esc(file(x.f))} · 第 ${x.page} 页</small></span>`;
        }
        x.button.dataset.atlasItem=i;
        return x.button;
      });
      list.replaceChildren(...rows);
      status.textContent=`${items.length} 项 · ${loaded<files.length?'解析中 '+loaded+'/'+files.length:problems.length?problems.length+' 份未能解析':'本机识别'}`;
      status.title=problems.join('\n');
      const wanted=requested&&items.find(x=>x.f.digest===digest&&x.label===requested);
      if(wanted)requested=null;
      choose(Math.max(0,items.indexOf(wanted||current)),background);
      if(wanted?.parts?.[requestedPart])choosePart(requestedPart);
    }
    list.onclick=e=>{const b=e.target.closest('[data-atlas-item]');if(b)choose(+b.dataset.atlasItem);};
    search.oninput=()=>update();
    if(selector)selector.onchange=()=>update();
    for(const b of $$('[data-atlas-kind]',box))b.onclick=()=>{
      kind=b.dataset.atlasKind;
      for(const t of $$('[data-atlas-kind]',box))t.setAttribute('aria-pressed',String(t===b));
      update();
    };
    update();
    (async()=>{
      for(const f of [...files].sort((a,b)=>Number(b.digest===digest)-Number(a.digest===digest))){
        if(!box.open||epoch!==state.epoch)break;
        try{
          const data=await api('atlas/'+r.id,{epoch,digest:f.digest});
          data.items.forEach((item,index)=>Object.assign(item,{index,f}));
          sets.set(f.digest,data);
        }catch(e){problems.push(name(f)+' · '+e.message);}
        loaded++;if(box.open)update(true);
      }
    })();
  }
  return {open};
})();
