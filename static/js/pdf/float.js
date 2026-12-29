'use strict';
// Personal settings use PDF coordinates and an optimistic revision. Cached scans stay read-only.
const Floating=(()=>{
  const image=(r,it,mode='image')=>`/api/atlas/${r.id}/${it.f.digest}/${it.index}/${mode}?v=${it.personal?.rev||0}`;
  const sessions=new Map();
  const summary=(r,item)=>`${code(r.id)} · ${item.name} · 第 ${item.page} 页`;
  function session(r,item){
    const epoch=state.epoch,key='atlas.draft.'+epoch+'.'+item.f.digest+'.'+item.page+'.'+item.label;
    const base=item.personal||{idea:'',question:'',box:null,rev:0};
    let row=sessions.get(key);
    if(!row||(!row.busy&&base.rev>row.rev&&(!row.dirty||row.stored))){
      for(const [k,old] of sessions){
        if(!old.busy&&!old.dirty&&!old.status?.isConnected&&(sessions.size>=12||old.epoch!==epoch))sessions.delete(k);
      }
      row={...base,key,epoch,digest:item.f.digest,index:item.index,page:item.page,label:item.label,id:r.id};
      sessions.set(key,row);
      try{
        const draft=JSON.parse(localStorage.getItem(key));
        if(draft&&typeof draft.idea==='string'&&typeof draft.question==='string'){
          if(draft.idea!==row.idea||draft.question!==row.question){
            if(draft.rev!==row.rev)row.conflict=draft;
            else Object.assign(row,{dirty:true,idea:draft.idea,question:draft.question});
          }else localStorage.removeItem(key);
        }
      }catch{}
    }
    row.item=item;
    row.id=r.id;
    return row;
  }
  function setStatus(row,msg,failed=false){
    const status=row.status;
    if(status){status.textContent=msg;status.classList.toggle('af-error',failed);}
  }
  function local(row){
    try{
      if(row.dirty)localStorage.setItem(row.key,JSON.stringify({idea:row.idea,question:row.question,rev:row.rev}));
      else if(!row.conflict){
        const old=JSON.parse(localStorage.getItem(row.key));
        if(old?.idea===row.idea&&old?.question===row.question)localStorage.removeItem(row.key);
      }
      row.stored=true;
    }catch{row.stored=false;}
  }
  async function save(row,area,keep=false){
    clearTimeout(row.timer);
    while(row.busy)await row.busy;
    if(!row.dirty&&area===undefined)return;
    if(row.conflict||row.epoch!==state.epoch)throw Error('请先核对另一窗口的笔记。');
    const {id,digest,index,label,page,epoch,rev,idea,question}=row;
    const body={digest,index,label,page,epoch,rev,idea,question};
    if(area!==undefined)body.box=area;
    setStatus(row,'保存中…');
    row.busy=(async()=>{
      try{
        const res=await api('atlas/'+id+'/notes',body,false,keep);
        row.item.personal=res;
        row.rev=res.rev;row.box=res.box;
        row.dirty=row.idea!==idea||row.question!==question;
        local(row);
        setStatus(row,row.dirty?'待保存':'已保存');
        if(row.item.button&&area!==undefined)$('img',row.item.button).src=image({id},row.item,'thumb');
        if(area!==undefined)document.dispatchEvent(new CustomEvent('atlas-crop',{detail:{key:row.key,res}}));
      }catch(err){
        if(row.dirty)local(row);
        setStatus(row,row.stored&&row.dirty?'暂存本机 · 点击重试':'保存失败 · 点击重试',true);
        if(row.status)row.status.title=err.message;
        throw err;
      }finally{row.busy=null;}
    })();
    return row.busy;
  }
  function flush(keep=false){
    for(const row of sessions.values())if(row.dirty&&row.epoch===state.epoch&&!row.busy&&!row.conflict)
      save(row,undefined,keep).catch(()=>{});
  }
  window.addEventListener('pagehide',()=>flush(true));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush(true);});
  document.addEventListener('close',e=>{if(e.target.classList?.contains('atlas-dialog'))flush();},true);
  function notes(r,item,host){
    const row=session(r,item);
    host.innerHTML=`<div><b>图表笔记</b><button class="plain at-note-state" title="保存当前图表笔记"></button></div>
      <textarea data-atlas-note maxlength="20000" rows="2" aria-label="我的理解" placeholder="我的理解"></textarea>
      <textarea data-atlas-question maxlength="20000" rows="2" aria-label="图表疑问" placeholder="还需要核对的问题"></textarea>`;
    const idea=$('[data-atlas-note]',host),question=$('[data-atlas-question]',host);
    const status=row.status=$('.at-note-state',host);
    idea.value=row.idea;question.value=row.question;
    if(row.conflict){
      const old=row.conflict;
      idea.disabled=question.disabled=true;
      setStatus(row,'请核对暂存内容',true);
      const review=document.createElement('details');review.open=true;
      review.innerHTML=`<summary>本机草稿和库中笔记有差异</summary><p>${esc([old.idea,old.question].filter(Boolean).join('\n'))}</p>
        <button type="button">将暂存内容追加到笔记</button>`;
      host.append(review);
      $('button',review).onclick=()=>{
        row.conflict=null;
        idea.disabled=question.disabled=false;
        if(old.idea&&old.idea!==row.idea)idea.value+='\n'+old.idea;
        if(old.question&&old.question!==row.question)question.value+='\n'+old.question;
        review.remove();changed();
      };
      return;
    }
    setStatus(row,row.dirty?'待保存':row.rev?'已保存':'自动保存');
    const send=()=>save(row).catch(()=>{});
    function changed(){
      row.idea=idea.value;row.question=question.value;row.dirty=true;
      local(row);clearTimeout(row.timer);
      setStatus(row,'待保存');row.timer=setTimeout(send,260);
    }
    status.onclick=send;
    for(const el of [idea,question]){
      el.oninput=changed;
      el.onblur=send;
      el.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();send();}};
    }
    if(row.dirty&&!row.busy)send();
  }
  function pin(r,item,jump,manual,pane){
    if(!modal.open||!modal.classList.contains('desk'))return;
    $('.af-float',modal)?.destroy?.();
    const host=document.createElement('div');
    host.className='af-float';host.setAttribute('aria-label','固定图表');
    host.innerHTML=`<div class="af-bar"><strong>${icon('pin')}${esc(summary(r,item))}</strong>
      <button class="plain" title="收起图表" data-af-hide>−</button><button class="plain" title="关闭固定图表" data-af-close>${icon('close')}</button></div>
      <div class="af-panel"><button class="af-image" title="打开大图及独立笔记"><img alt="${esc(item.name)}"></button>
      <div class="af-caption">${esc(item.title)}</div>
      <div class="af-foot"><button class="plain" data-af-jump>定位原图</button>${manual?'<button class="plain" data-af-location>指定位置</button>':''}
      <button class="plain" data-af-compare>对比</button><button class="plain" data-af-more>图表与笔记 ↗</button></div></div>`;
    const q=s=>$(s,host),row=session(r,item),space=$('.workspace',modal);
    const bar=q('.af-bar');
    const img=q('img');
    img.src=image(r,item);
    img.onerror=()=>q('.af-caption').textContent='未能读取局部图像，请点「定位原图」查看。';
    img.ondragstart=()=>false;
    function changed(e){
      if(e.detail.key===row.key){
        item.personal=e.detail.res;
        img.src=image(r,item);
      }
    }
    function contain(x=host.offsetLeft,y=host.offsetTop){
      host.style.left=Math.max(5,Math.min(modal.clientWidth-host.offsetWidth-5,x))+'px';
      host.style.top=Math.max(5,Math.min(modal.clientHeight-host.offsetHeight-5,y))+'px';
    }
    host.sceneRef=()=>({id:r.id,digest:item.f.digest,index:item.index,page:item.page,
      x:Math.max(0,Math.min(1,host.offsetLeft/(modal.clientWidth||1))),y:Math.max(0,Math.min(1,host.offsetTop/(modal.clientHeight||1))),
      folded:host.classList.contains('af-fold')});
    const saveMove=()=>space.dispatchEvent(new Event('locationchange'));
    modal.append(host);saveMove();
    host.addEventListener('pointerup',saveMove);
    contain(pane?.classList.contains('other-reader')?14:modal.clientWidth-host.offsetWidth-14,58);
    const observer=new ResizeObserver(()=>contain());observer.observe(modal);observer.observe(host);
    let drag;
    bar.onpointerdown=e=>{
      if(e.target.closest('button')||e.button!==0)return;
      bar.setPointerCapture(e.pointerId);
      drag=[e.clientX-host.offsetLeft,e.clientY-host.offsetTop];
    };
    bar.onpointermove=e=>{if(drag&&bar.hasPointerCapture(e.pointerId))contain(e.clientX-drag[0],e.clientY-drag[1]);};
    bar.onlostpointercapture=()=>drag=null;
    q('[data-af-jump]').onclick=()=>{host.destroy();jump();};
    if(manual)q('[data-af-location]').onclick=manual;
    q('[data-af-compare]').onclick=()=>compare(r,item);
    q('[data-af-more]').onclick=q('.af-image').onclick=()=>Atlas.open(r.id,item.f.digest,item.label);
    q('[data-af-hide]').onclick=e=>{
      const folded=host.classList.toggle('af-fold');
      e.currentTarget.textContent=folded?'+':'−';e.currentTarget.title=folded?'展开图表':'收起图表';
    };
    q('[data-af-close]').onclick=host.destroy=()=>{
      document.removeEventListener('atlas-crop',changed);
      space.removeEventListener('readerclose',host.destroy);
      observer.disconnect();host.remove();saveMove();
    };
    document.addEventListener('atlas-crop',changed);
    space.addEventListener('readerclose',host.destroy);
  }
  // A disposable pin holds at most one local crop and one text selection.
  // It is deliberately independent of the saved atlas figure and of scene snapshots.
  function temporary(r,pane,src,asset){
    const work=$('.workspace',modal);
    if(!work||!modal.open||!src.digest)return;
    let host=$('.af-temporary',modal);
    if(host&&host.paper!==r.id){host.destroy();host=null;}
    if(!host){
      host=document.createElement('section');
      host.className='af-temporary';host.setAttribute('aria-label','临时图表与图注');
      host.paper=r.id;
      host.innerHTML=`<div class="af-bar"><strong title="拖动移动 · 右下角调整大小"></strong>
        <button class="plain" data-temp-left title="切换到另一侧" aria-label="切换到另一侧">⇄</button>
        <button class="plain" data-temp-fold title="收起" aria-label="收起或展开">−</button>
        <button class="plain" data-temp-close title="关闭临时固定" aria-label="关闭临时固定">${icon('close')}</button></div>
        <div class="af-panel">
          <div class="af-ref-image" hidden><img draggable="false" alt="临时固定的图表"></div>
          <div class="af-ref-text" hidden></div>
          <div class="af-foot">
            <button class="plain" data-temp-figure hidden></button>
            <button class="plain" data-temp-caption hidden></button>
            <button class="plain" data-temp-mode hidden>只看图</button>
            <button class="plain" data-temp-zoom hidden>放大</button>
          </div>
        </div>`;
      modal.append(host);
      const q=s=>$(s,host),bar=q('.af-bar'),image=q('.af-ref-image'),img=q('img'),caption=q('.af-ref-text');
      const jumpPic=q('[data-temp-figure]'),jumpText=q('[data-temp-caption]'),zoom=q('[data-temp-zoom]'),mode=q('[data-temp-mode]');
      let pic=null,txt=null,url='',drag,side=pane?.classList.contains('other-reader')||!!$('.af-float',modal);
      function contain(x=host.offsetLeft,y=host.offsetTop){
        host.style.left=Math.max(4,Math.min(modal.clientWidth-host.offsetWidth-4,x))+'px';
        host.style.top=Math.max(4,Math.min(modal.clientHeight-host.offsetHeight-4,y))+'px';
      }
      const dock=()=>contain(side?12:modal.clientWidth-host.offsetWidth-12,62);
      dock();
      const observer=new ResizeObserver(()=>contain());observer.observe(host);observer.observe(modal);
      q('[data-temp-left]').onclick=()=>{side=!side;dock();};
      bar.onpointerdown=e=>{
        if(e.button!==0||e.target.closest('button'))return;
        bar.setPointerCapture(e.pointerId);
        drag=[e.clientX-host.offsetLeft,e.clientY-host.offsetTop];
      };
      bar.onpointermove=e=>{if(drag&&bar.hasPointerCapture(e.pointerId))contain(e.clientX-drag[0],e.clientY-drag[1]);};
      bar.onlostpointercapture=()=>drag=null;
      q('[data-temp-fold]').onclick=e=>{
        const folded=host.classList.toggle('af-fold');
        e.currentTarget.textContent=folded?'+':'−';e.currentTarget.title=folded?'展开':'收起';
      };
      q('[data-temp-close]').onclick=host.destroy=()=>{
        work.removeEventListener('readerclose',host.destroy);
        if(url)URL.revokeObjectURL(url);
        observer.disconnect();host.remove();
      };
      work.addEventListener('readerclose',host.destroy);
      let view=0;
      function render(){
        q('strong').innerHTML=icon('pin')+code(r.id)+' · 临时'+(pic&&txt?'图表与图注':pic?'图表':'图注');
        caption.hidden=!txt||view===1;image.hidden=!pic||view===2;
        zoom.hidden=image.hidden;
        jumpPic.hidden=!pic;jumpText.hidden=!txt;
        mode.hidden=!pic||!txt;
        mode.textContent=['只看图','只看图注','图文一起'][view];
        if(pic)jumpPic.textContent='原图 p.'+pic.page;
        if(txt)jumpText.textContent='图注 p.'+txt.page;
        host.classList.toggle('af-solo',image.hidden);
        host.classList.remove('af-fold');q('[data-temp-fold]').textContent='−';
      }
      function follow(x){Lens.jump(x.digest,x.page,x.rects||[],null,pane);}
      jumpPic.onclick=()=>follow(pic);jumpText.onclick=()=>follow(txt);
      zoom.onclick=image.ondblclick=()=>{
        const enlarged=image.classList.toggle('af-large');
        zoom.textContent=enlarged?'适应':'放大';
      };
      mode.onclick=()=>{view=(view+1)%3;render();};
      img.onerror=()=>toast('图表未加载，请点原图返回核对。');
      host.replaceRef=(pos,value)=>{
        view=0;
        if(value.blob||value.image){
          pic=pos;
          if(url)URL.revokeObjectURL(url);
          url=value.blob?URL.createObjectURL(value.blob):'';
          img.src=url||value.image;
          image.classList.remove('af-large');zoom.textContent='放大';
          // Keep standalone captions selected first, but don't pair the previous figure's legend with a new crop.
          if(!value.caption&&txt&&host.hasImage){txt=null;caption.textContent='';}
          host.hasImage=true;
        }
        if(value.caption){
          txt=pos;caption.textContent=value.caption;caption.scrollTop=0;
        }
        render();
      };
    }
    host.replaceRef(src,asset);
  }
  function windowBox(kind,title,content){
    const box=document.createElement('dialog');
    box.className='af-window af-'+kind;
    box.innerHTML=`<header><strong>${esc(title)}</strong><button class="plain" aria-label="关闭" data-af-dismiss>${icon('close')}</button></header>${content}`;
    document.body.append(box);box.showModal();
    $('[data-af-dismiss]',box).onclick=()=>box.close();
    box.onclose=()=>box.remove();
    return box;
  }

  function partCaption(title,key){
    const enclosed=Array.from(title.matchAll(/\(([a-z])\)\s*/gi));
    const labels=enclosed.length?enclosed:Array.from(title.matchAll(/(?:^|(?<=[.:;|])\s+)\b([a-z])[,.:|]\s+/gi));
    const i=labels.findIndex(m=>(m[1]||m[2]).toLowerCase()===key);
    if(i<0)return '';
    return title.slice(labels[i].index+labels[i][0].length,labels[i+1]?.index).trim();
  }
  function crop(r,item,after,part){
    const panel=part!==undefined,old=item.parts?.[part],epoch=state.epoch;
    const letter=part||Array.from('abcdefghijklmnopqrstuvwxyz').find(c=>!item.parts?.[c])||'';
    const row=session(r,item);
    const box=windowBox('crop',summary(r,item),`
      <div class="af-sheet"><div class="af-canvas"><img alt="整页图像" draggable="false"><i hidden></i></div></div>
      ${panel?`<div class="af-part-fields"><label>子图 <input aria-label="子图编号" maxlength="1" value="${letter}" ${old?'readonly':''}></label>
        <textarea maxlength="5000" rows="2" aria-label="子图图注" placeholder="子图图注（可编辑）">${esc(old?.caption??partCaption(item.title,letter))}</textarea></div>`:''}
      <div class="af-save"><small>${panel?'在整页上拖动框选子图，可修改图注。':'拖动框选图表所在区域，只调整显示范围。'}</small>
      <button class="plain" data-crop-reset>恢复自动裁切</button><button class="primary" data-crop-save disabled>保存范围</button></div>`);
    const q=s=>$(s,box),canvas=q('.af-canvas'),img=q('img'),border=q('i'),saveBtn=q('[data-crop-save]'),reset=q('[data-crop-reset]');
    img.src=image(r,item,'page');
    img.onerror=()=>q('small').textContent='整页读取失败，请返回原文核对。';
    let point,area=panel?old?.box:row.box;
    if(panel){
      box.classList.add('af-part');
      saveBtn.textContent='保存子图';
      reset.textContent='移除子图';reset.hidden=!old;
      const field=q('input'),note=q('textarea');
      let edited=false;
      note.oninput=()=>edited=true;
      field.oninput=()=>{
        field.value=field.value.toLowerCase().replace(/[^a-z]/g,'');
        if(!edited)note.value=partCaption(item.title,field.value);
      };
    }
    reset.disabled=!area;
    function draw(){
      border.hidden=!area;
      if(!area)return;
      const [x,y,x2,y2]=area;
      border.style.cssText=`left:${x*100}%;top:${y*100}%;width:${100*(x2-x)}%;height:${100*(y2-y)}%`;
      saveBtn.disabled=x2-x<.015||y2-y<.015;
    }
    function norm(e){
      const rect=img.getBoundingClientRect(),bound=v=>Math.min(1,Math.max(0,v));
      return [bound((e.clientX-rect.left)/rect.width),bound((e.clientY-rect.top)/rect.height)];
    }
    canvas.onpointerdown=e=>{
      if(!img.naturalWidth||e.button!==0)return;
      canvas.setPointerCapture(e.pointerId);point=norm(e);area=null;draw();saveBtn.disabled=true;
    };
    canvas.onpointermove=e=>{
      if(!point||!canvas.hasPointerCapture(e.pointerId))return;
      const [x,y]=norm(e),[a,b]=point;
      area=[Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b)];draw();
    };
    canvas.onlostpointercapture=()=>point=null;
    draw();
    async function apply(value){
      box.inert=true;
      try{
        if(panel){
          const key=q('input').value;
          if(!key)throw Error('请填写子图编号 a 到 z。');
          const res=await api('atlas/'+r.id,{epoch,digest:item.f.digest,index:item.index,
            label:item.label,page:item.page,op:value?'part-save':'part-remove',part:key,
            stamp:old?.stamp||'',box:value,caption:q('textarea').value});
          item.parts=res.parts;
          if(box.open){box.close();after(value?key:'');}
          return;
        }
        await save(row,value);
        if(!box.open)return;
        box.close();after();
      }catch(err){q('small').textContent=err.message;}
      finally{box.inert=false;}
    }
    saveBtn.onclick=()=>apply(area);reset.onclick=()=>{if(!panel||confirm('移除此子图的框选和图注？已收藏的副本将保留。'))apply(null);};
  }
  function compare(r,item){
    const parent=$('.atlas-dialog[open]');
    const papers=state.records.filter(x=>x.id!==r.id&&(x.pdf||x.files.some(y=>y.pdf)));
    const box=windowBox('compare','图表对比',`
      <div class="af-pickers">
        <input type="search" placeholder="检索编号、别名、标题" aria-label="查找另一篇文献">
        <select id="af-paper" aria-label="对照论文"></select>
        <select id="af-file" aria-label="对照文件"></select>
        <select id="af-figure" aria-label="对照图表"></select>
      </div>
      <div class="af-panes"><section></section><section></section></div>`);
    const q=s=>$(s,box),[left,right]=$$('section',box);
    const search=q('input'),paper=q('#af-paper'),file=q('#af-file'),figure=q('#af-figure');
    const recent=state.recent||[];
    papers.sort((a,b)=>(recent.includes(a.id)?recent.indexOf(a.id):1000)-(recent.includes(b.id)?recent.indexOf(b.id):1000));
    const name=x=>x.alias||x.title;
    let token=0;
    function show(p,it,target){
      target.innerHTML=`<div class="af-tools"><b>${esc(summary(p,it))}</b>
        <button class="plain" data-cm-minus aria-label="缩小">−</button>
        <button class="plain" data-cm-fit>适应</button>
        <button class="plain" data-cm-plus aria-label="放大">+</button>
        <button class="plain" data-cm-open title="打开此图的图注和笔记">图表 ↗</button></div>
        <div class="af-view"><img alt="${esc(it.name)}" draggable="false"></div>
        <div class="af-description"><b>${esc(name(p))}</b><p>${esc(it.title)}</p></div>`;
      const img=$('img',target),view=$('.af-view',target);
      img.src=image(p,it);let z=1;
      const scale=v=>{
        z=Math.max(1,Math.min(8,v));
        img.style.width=img.style.height=(z*100)+'%';
        $('[data-cm-fit]',target).textContent=z===1?'适应':Math.round(z*100)+'%';
        view.scrollLeft=(view.scrollWidth-view.clientWidth)/2;
        view.scrollTop=(view.scrollHeight-view.clientHeight)/2;
      };
      $('[data-cm-minus]',target).onclick=()=>scale(z/1.4);
      $('[data-cm-plus]',target).onclick=()=>scale(z*1.4);
      $('[data-cm-fit]',target).onclick=()=>scale(1);
      img.ondblclick=()=>scale(z===1?2:1);
      $('[data-cm-open]',target).onclick=()=>{box.close();parent?.close();Atlas.open(p.id,it.f.digest,it.label);};
    }
    show(r,item,left);
    function clear(msg){
      token++;right.innerHTML=`<div class="af-message">${esc(msg)}</div>`;
      figure.replaceChildren();figure.disabled=true;
    }
    function change(){
      const p=record(+paper.value);
      if(!p){
        file.replaceChildren();file.disabled=true;clear('选择另一篇文献与左图对照。');return;
      }
      const docs=[p,...p.files].filter(x=>x.pdf&&x.digest);
      file.innerHTML=docs.map((f,i)=>`<option value="${i}">${esc(f===p?'正文':f.edition_name||f.source?.split('\n')[0].split(/[\\/]/).pop()||f.kind)}</option>`).join('');
      file.disabled=docs.length<2;
      file.onchange=async()=>{
        const f=docs[+file.value];
        clear('正在本机读取图表…');
        const turn=token;
        try{
          const data=await api('atlas/'+p.id,{epoch:state.epoch,digest:f.digest});
          if(!box.open||turn!==token)return;
          if(!data.items.length){clear('此文件未识别到图表。可切换附件或其他文献。');return;}
          figure.disabled=false;
          figure.innerHTML=data.items.map((x,i)=>`<option value="${i}">${esc(x.name)} · 第 ${x.page} 页</option>`).join('');
          figure.onchange=()=>show(p,{...data.items[+figure.value],index:+figure.value,f},right);
          figure.onchange();
        }catch(err){if(token===turn)clear(err.message);}
      };
      file.onchange();
    }
    paper.onchange=change;
    search.oninput=()=>{
      const word=search.value.trim().toLowerCase();
      const matches=papers.filter(p=>[code(p.id),p.title,p.alias].join(' ').toLowerCase().includes(word));
      paper.innerHTML='<option value="">选择另一篇文献</option>'+matches.map(p=>`<option value="${p.id}">${code(p.id)} · ${esc(name(p))}</option>`).join('');
      if(matches.length===1)paper.value=String(matches[0].id);
      change();
      if(!matches.length)clear(papers.length?'没有符合条件的文献。':'暂时没有其他带 PDF 的文献。');
    };
    search.oninput();
  }
  return {pin,notes,compare,crop,temporary};
})();
