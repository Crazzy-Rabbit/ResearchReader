'use strict';

// This independent dialog leaves the underlying reader, scroll position and drafts in place.
function noteHistoryButton(host,first,second=0,pending=()=>false){
  if(!host||$('.note-history-open',host))return;
  const button=document.createElement('button');
  button.type='button';button.className='plain note-history-open';
  button.dataset.historyFor=first+(second?'-'+second:'');
  button.title='笔记历史';button.setAttribute('aria-label','笔记历史');
  button.innerHTML=icon('backup')+'<span>历史版本</span>';
  if(host.matches('.form-bottom'))host.insertBefore(button,$('button[type=submit]',host));
  else host.append(button);
  button.onclick=async e=>{
    e.preventDefault();e.stopPropagation();
    if(button.disabled)return;
    button.disabled=true;
    try{
      if(second&&pending())await new Promise(resolve=>setTimeout(resolve,440));
      if(button.isConnected)await openNoteHistory(first,second,pending);
    }finally{button.disabled=false;}
  };
}

async function openNoteHistory(first,second,pending){
  const path='note-history/'+first+'/'+second, epoch=state.epoch;
  const box=document.createElement('dialog');
  box.className='note-history';
  const subject=second?(first===second?code(first)+' · 正文与附件':code(first)+' / '+code(second)):code(first);
  box.innerHTML=`<header><h2>笔记历史 <small>${subject}</small></h2>
    <button type="button" class="plain history-close" aria-label="关闭历史">${icon('close')}</button></header>
    <div class="history-body"><p class="empty">正在读取本机版本…</p></div>`;
  document.body.append(box);
  box.onclose=()=>box.remove();
  const shut=$('.history-close',box);
  shut.onclick=()=>box.close();
  box.showModal();
  const area=$('.history-body',box);
  let data;
  try{data=await api(path);}catch(e){area.textContent=e.message;return;}
  if(!box.open)return;
  const {items,version}=data;
  if(!items.length){
    area.innerHTML='<p class="empty">还没有保存过笔记。保存后的内容会按时间保留在这里。</p>';
    return;
  }
  const latest=items[0].id,number=id=>items.length-items.findIndex(x=>x.id===id);
  const option=x=>`<option value="${x.id}">第 ${number(x.id)} 版　${esc(x.saved.slice(0,19))}${x.id===latest?' · 当前':''}</option>`;
  const draft=()=>!second&&(data.draft||hasDraft(String(first))||dirty.has(String(first)));
  const caption=second?'只恢复此对照笔记，原版本可随时找回。':'只恢复正文笔记、扩展笔记及截图，保留书目和阅读记录。';
  area.innerHTML=`<div class="history-switch">
      <span>${items.length} 个版本</span>
      <div role="group" aria-label="显示方式"><button type="button" data-history-mode="preview" aria-pressed="true">内容预览</button><button type="button" data-history-mode="diff" aria-pressed="false">查看差异</button></div>
    </div>
    <div class="history-selectors">
      <label>所选版本<select aria-label="所选版本" id="history-left">${items.map(option).join('')}</select></label>
      <label>对照版本<select aria-label="对照版本" id="history-right">${items.map(option).join('')}</select></label>
    </div>
    <div class="history-view"></div>
    <div class="history-footer"><div role="status"></div><button type="button" class="primary" id="history-restore" disabled>恢复所选版本</button></div>`;
  const left=$('#history-left',box),right=$('#history-right',box);
  const target=$('.history-view',box),restore=$('#history-restore',box),notice=$('[role=status]',box);
  const headingFor=id=>{
    const x=items.find(item=>item.id===id);
    return x.restored_from?'从第 '+number(x.restored_from)+' 版恢复':x.kind;
  };
  left.value=String((items[1]||items[0]).id);
  const main=second?['note']:notes;
  const labels={...fields,note:'对照笔记'};
  for(const variant of Object.values(paperVariants)){
    for(const [k,label] of Object.entries(variant.keys))labels['t:'+k]=label;
  }
  const value=(d,k)=>k.startsWith('t:')?d.template?.fields?.[k]||'':d[k]||'';
  const ops=(d,k)=>k==='note'?d.formatting:d.rich_notes?.[k];
  const images=(d,k)=>(d.images||[]).filter(x=>x.field===k);
  const same=(u,v)=>JSON.stringify(u||[])===JSON.stringify(v||[]);
  const template=d=>paperVariants[d.template?.kind||'regular']?.label||'普通论文';
  function cell(d,k,side,delta){
    const content=value(d,k),shots=images(d,k);
    const text=delta?delta.filter(([type])=>type!==(side?'remove':'add')).map(([type,t])=>
      type==='same'?esc(t):`<mark class="history-${type}">${esc(t)}</mark>`).join(''):Writing.read(content,ops(d,k));
    const thumbs=shots.map(im=>`<button type="button" data-zoom="${esc(im.sha)}" title="查看截图"><img loading="lazy" src="/api/images/${esc(im.sha)}" alt="笔记截图"></button>`).join('');
    return `<div class="history-cell"><div>${text||(!thumbs?'—':'')}</div>${thumbs?'<div class="history-thumbs">'+thumbs+'</div>':''}</div>`;
  }
  let mode='preview',loading=0,comparison;
  function draw(){
    if(!comparison)return;
    const {left:a,right:b,diff}=comparison;
    const keys=[...main,...new Set([a,b].flatMap(x=>Object.keys(x.template?.fields||{}).map(k=>'t:'+k)))];
    const meta=d=>second?'':' · '+esc(template(d));
    let html=`<div class="history-row history-meta"><div>${esc(headingFor(+left.value))}${meta(a)}</div><div>${esc(headingFor(+right.value))}${meta(b)}</div></div>`;
    let count=0;
    for(const k of keys){
      const textDiff=diff[k],photoDiff=!same(images(a,k),images(b,k));
      const formatDiff=!textDiff&&!same(ops(a,k),ops(b,k));
      if(!textDiff&&!formatDiff&&!photoDiff&&(mode==='diff'||(!value(a,k)&&!images(a,k).length)))continue;
      const changes=[textDiff?'文字':'',formatDiff?'格式':'',photoDiff?'截图':''].filter(Boolean).join('、');
      const delta=mode==='diff'&&textDiff;
      html+=`<section><h3>${esc(labels[k]||k)}${changes?'<small>'+changes+'不同</small>':''}</h3>
        <div class="history-row">${cell(a,k,0,delta)}${cell(b,k,1,delta)}</div></section>`;
      count++;
    }
    if(!count)html+='<p class="empty">'+(template(a)!==template(b)?'两个版本的阅读模板不同。':mode==='diff'?'两个版本的笔记相同。':'这两版均没有笔记内容。')+'</p>';
    target.innerHTML=html;
    // The history view is read-only. Following @ links must not replace an editor underneath it.
    $$('.note-link',target).forEach(b=>b.replaceWith(document.createTextNode(b.textContent)));
    target.scrollTop=0;
    const block=draft()?'有未提交的草稿，请先保存修改再恢复。':pending()?'对比笔记还未保存，请稍后重开历史。':'';
    restore.disabled=!!block||+left.value===latest||(+right.value===latest&&same(a,b));
    restore.textContent=+left.value===latest?'当前版本':'恢复第 '+number(+left.value)+' 版';
    notice.textContent=block||caption;
  }
  const refresh=async()=>{
    const seq=++loading;
    restore.disabled=true;comparison=null;
    target.innerHTML='<p class="empty">正在读取版本…</p>';
    try{
      const res=await api(path+'?left='+left.value+'&right='+right.value);
      if(seq!==loading||!box.open)return;
      comparison=res;draw();
    }catch(e){if(seq===loading)target.textContent=e.message;}
  };
  left.onchange=right.onchange=refresh;
  $$('[data-history-mode]',box).forEach(btn=>btn.onclick=()=>{
    mode=btn.dataset.historyMode;
    $$('[data-history-mode]',box).forEach(b=>b.setAttribute('aria-pressed',b===btn?'true':'false'));
    draw();
  });
  let restoring=false;
  box.oncancel=e=>{if(restoring)e.preventDefault();};
  restore.onclick=async()=>{
    if(restore.disabled||draft()||pending()||restoring)return;
    const revision=+left.value;
    if(!await ask('恢复第 '+number(revision)+' 版笔记？',caption+' 恢复前的内容仍会保留在历史中。','确认恢复'))return;
    restoring=true;box.inert=true;
    try{
      const result=await api(path,{epoch,revision,confirm:revision,version,latest});
      box.close();
      if(second){
        tick=Math.max(tick,result.tick);
        compareDesk(first,second);
      }else{
        replaceRecord(result.record);
        const parent=$('#desk-editor',modal)||$('#edit-area',modal);
        if(parent){
          const offset=parent.scrollTop;
          editor(parent,result.record);parent.scrollTop=offset;
          $('.save-state',parent).textContent='历史笔记已恢复';
        }else detail(first);
      }
      render();
      toast('笔记已恢复，原版本仍保留在历史中');
    }catch(e){
      notice.textContent=e.message;restore.disabled=true;
    }finally{box.inert=false;restoring=false;}
  };
  await refresh();
}
