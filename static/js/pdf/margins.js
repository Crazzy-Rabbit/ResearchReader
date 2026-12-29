'use strict';
// Each viewer owns its rail. A draft never updates a saved mark without explicit confirmation.
const Margins=(()=>{
  const views=new WeakMap();
  const pending=new Map();
  const glyph='<svg viewBox="0 0 24 24" class="ico" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v13H9l-5 4zM8 9h8M8 13h5"/></svg>';
  function bind({reader,container,book,activeFile,notify,editMark,save}){
    const space=reader.closest('.workspace'),body=container.closest('.pdf-body'),epoch=state.epoch;
    const rail=document.createElement('section');
    rail.className='ms-rail';rail.hidden=true;rail.setAttribute('aria-label','页边批注');
    rail.innerHTML=`<div class="ms-head"><strong>页边批注</strong>
      <button type="button" class="plain" data-ms-drafts hidden></button>
      <button type="button" class="plain" data-ms-page aria-pressed="false" title="切换当前页全部批注与屏幕可见批注">仅本页</button>
      <button type="button" class="plain" data-ms-close title="隐藏页边批注" aria-label="隐藏页边批注">${icon('close')}</button></div>
      <div class="ms-list"></div>`;
    body.append(rail);
    const q=s=>$(s,rail),list=q('.ms-list'),page=q('[data-ms-page]'),drafts=q('[data-ms-drafts]');
    const menu=$('.mb-tools',space);
    let shortcut;
    if(menu&&!reader.classList.contains('split-copy')){
      shortcut=document.createElement('button');
      shortcut.type='button';shortcut.dataset.msToggle='';shortcut.className='plain';shortcut.title='显示或隐藏页边批注';
      shortcut.setAttribute('aria-label','页边批注');shortcut.setAttribute('aria-pressed','false');
      shortcut.innerHTML=glyph;shortcut.onclick=toggle;
      menu.insertBefore(shortcut,$('[data-mb-settings]',menu));
    }
    let marks=[],selected=0,editing=null,compact=false,byPage=false,closed=false,queued=0,
      revisit=0,version=0,previous='',lastDigest='',auto=true,checked='';
    const visible=()=>!rail.hidden;
    const key=m=>'reader.margin.'+epoch+'.'+m.digest+'.'+m.id;
    function draft(m){
      const k=key(m);
      if(pending.has(k))return pending.get(k);
      try{
        const saved=JSON.parse(localStorage.getItem(k));
        return saved&&typeof saved.text==='string'&&saved.text!==m.note?saved:null;
      }catch{return null;}
    }
    function forget(m,value){
      const k=key(m);
      if(pending.get(k)?.text===value)pending.delete(k);
      try{if(JSON.parse(localStorage.getItem(k))?.text===value)localStorage.removeItem(k);}catch{}
    }
    function remember(item){
      const {m,input,status}=item,k=key(m),text=input.value;
      if(text===m.note){
        forget(m,item.last);status.textContent='';item.last=text;return;
      }
      const data={text,rev:m.rev};
      try{
        const prior=JSON.parse(localStorage.getItem(k));
        if(prior&&prior.text!==item.last&&prior.text!==text&&prior.text!==m.note){
          pending.set(k,data);status.textContent='另一个窗口有草稿，请保存后退出。';
        }else{
          localStorage.setItem(k,JSON.stringify(data));
          pending.delete(k);
          status.textContent='草稿已存本机';
        }
      }catch{
        pending.set(k,data);status.textContent='草稿暂留内存，请保存后退出。';
      }
      item.last=text;
    }
    function onLeave(e){
      if(pending.size){e.preventDefault();e.returnValue=true;}
    }
    function indicate(){
      for(const b of [shortcut,$('[data-ts=margins]',reader)])b?.setAttribute('aria-pressed',String(visible()));
    }
    function dock(){
      if(closed||!visible())return;
      const outline=$('.pdf-rail',reader);
      const narrow=body.clientWidth-(outline?.offsetWidth||0)<620;
      if(narrow===compact)return;
      compact=narrow;
      rail.classList.toggle('ms-bottom',narrow);
      const parent=narrow?reader:body;
      if(parent.moveBefore&&parent.isConnected)parent.moveBefore(rail,null);else parent.append(rail);
      previous='';
    }
    function toggle(){
      auto=false;
      if(visible()){
        rail.hidden=true;selected=0;editing=null;list.replaceChildren();previous='';pointTo(0);
      }else{rail.hidden=false;dock();schedule();}
      indicate();
    }
    function reveal(m){
      if(!m||closed||m.digest!==activeFile()?.digest)return;
      lastDigest=m.digest;
      if(!visible())toggle();
      if(editing&&editing.m.id!==m.id)editing=null;
      selected=revisit=m.id;
      if(!m.note||draft(m))edit(m);
      else{previous='';schedule();}
    }
    function edit(m){
      if(editing?.m.id===m.id){editing.input.focus();return;}
      const draftData=draft(m),conflict=draftData&&draftData.rev!==m.rev;
      const form=document.createElement('form');form.className='ms-draft';
      form.innerHTML=`<textarea rows="4" maxlength="100000" aria-label="页边批注内容" placeholder="写下批注…"></textarea>
        <small role="status"></small><div>
        <button type="button" class="plain" data-ms-cancel>取消</button>
        <button type="submit" class="primary" data-ms-save title="保存批注 · Ctrl + Enter">保存</button></div>`;
      const input=$('textarea',form),status=$('small',form),submit=$('[data-ms-save]',form);
      input.value=draftData?.text??m.note;
      const item=editing={m,input,form,status,last:input.value};
      if(draftData)status.textContent='已恢复草稿';
      if(conflict){
        submit.disabled=true;input.readOnly=true;
        status.textContent='原批注已修改。请复制草稿，再取消并核对原文。';
      }
      input.oninput=()=>{remember(item);schedule();};
      input.onkeydown=e=>{
        if(e.isComposing)return;
        if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();if(!submit.disabled)form.requestSubmit();}
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();editing=null;previous='';schedule();}
      };
      $('[data-ms-cancel]',form).onclick=async()=>{
        if(input.value!==m.note&&!await ask('放弃这份批注草稿？','已保存的批注会保留。','放弃草稿',true))return;
        forget(m,input.value);
        if(editing===item){editing=null;previous='';schedule();}
      };
      form.onsubmit=async e=>{
        e.preventDefault();
        if(submit.disabled||form.inert||epoch!==state.epoch)return;
        const text=input.value;
        if(text!==m.note){
          form.inert=true;status.textContent='正在保存…';
          try{await save({...m,note:text},true);}
          catch(err){
            status.textContent=err.message;schedule();
            if(editing!==item)notify(err.message);
            return;
          }
          finally{form.inert=false;}
        }
        forget(m,text);
        if(editing===item){editing=null;previous='';schedule();}
      };
      selected=revisit=m.id;previous='';schedule();
    }
    function card(m){
      const article=document.createElement('article');
      article.dataset.msId=m.id;article.dataset.tint=m.tint;
      const active=selected===m.id,open=editing?.m.id===m.id;
      article.className='ms-card'+(active?' ms-active':'');
      const text=m.note||m.quote||'手动画线';
      const hasDraft=!!draft(m);
      article.innerHTML=`<div class="ms-row">
        <button class="plain ms-at" data-ms-jump type="button" title="定位原文">${m.page} 页</button>
        <button class="plain" data-ms-edit type="button" title="编辑页边批注">${hasDraft?'草稿':m.note?'编辑':'写批注'}</button>
        <button class="plain" data-ms-detail type="button" aria-label="样式与更多" title="更改样式或删除批注">···</button></div>
        <button type="button" class="plain ms-text" data-ms-expand aria-expanded="${active}" title="${active?'收起':'展开'}">${esc(text)}</button>`;
      if((active&&m.note||open)&&m.quote){
        const quote=document.createElement('blockquote');quote.textContent=m.quote;
        $('[data-ms-expand]',article).before(quote);
      }
      if(open){
        $('[data-ms-expand]',article).remove();
        $('.ms-row',article).hidden=true;
        article.append(editing.form);
      }
      return article;
    }
    function layout(){
      queued=0;
      if(closed||!reader.isConnected)return;
      const pos=reader.snapshot?.(),digest=pos?.digest;
      if(!digest)return;
      if(!visible()&&checked===digest)return;
      if(digest!==lastDigest){
        selected=0;editing=null;previous='';lastDigest=digest;
      }
      const all=marks.filter(m=>m.digest===digest);
      if(!visible()){
        checked=digest;
        if(auto&&all.some(m=>draft(m)))toggle();
        return;
      }
      dock();
      const base=list.getBoundingClientRect(),view=container.getBoundingClientRect(),rows=[];
      const current=pos.page,pages=new Map();
      for(const m of all){
        if(!m.rects.length)continue;
        if(!pages.has(m.page)){
          const sheet=container.children[m.page-1];
          pages.set(m.page,sheet?.offsetWidth&&!sheet.hidden?sheet.getBoundingClientRect():null);
        }
        const rect=pages.get(m.page);
        if(!rect)continue;
        const a=m.rects[0],z=m.rects.at(-1),top=rect.top+rect.height*Math.min(a[1],a[3]),bottom=rect.top+rect.height*Math.max(z[1],z[3]);
        if(m.id!==revisit){
          if(byPage&&m.page!==current)continue;
          if(!byPage&&m.id!==editing?.m.id&&(bottom<view.top||top>view.bottom||rect.right<view.left||rect.left>view.right))continue;
        }
        rows.push({m,y:top-base.top});
      }
      rows.sort((a,b)=>a.y-b.y||a.m.page-b.m.page||a.m.id-b.m.id);
      const sig=[version,selected,editing?.m.id,byPage,compact,...rows.map(o=>o.m.id)].join(':');
      const rebuilding=previous!==sig;
      if(rebuilding){
        previous=sig;
        pointTo(selected);
        const saved=all.filter(m=>draft(m));
        drafts.hidden=!saved.length;drafts.textContent='草稿 '+saved.length;
        drafts.onclick=()=>{const m=saved[0];book.jump(m);reveal(m);};
        const keep=editing&&list.contains(editing.form)&&rows.find(o=>o.m.id===editing.m.id);
        const old=keep?editing.form.parentNode:null;
        for(const child of [...list.children])if(child!==old)child.remove();
        if(!rows.length){
          const hint=document.createElement('p');hint.className='ms-empty';
          hint.textContent=all.length?(byPage?'本页还没有批注':'可见区域没有批注'):'选中文字添加高亮或批注，也可点击已有标记。';
          list.append(hint);
        }
        for(const row of rows){
          if(old&&row===keep)continue;
          list.insertBefore(card(row.m),old&&row.y<keep.y?old:null);
        }
        list.scrollTop=0;
      }
      if(!rows.length)return;
      const nodes=new Map([...list.children].map(node=>[+node.dataset.msId,node]));
      const crowded=rows.length*(compact?69:90)>base.height;
      list.classList.toggle('ms-crowded',crowded);
      const cards=rows.map(o=>nodes.get(o.m.id));
      const heights=cards.map(n=>n.offsetHeight),gap=6;
      let y=7;
      const starts=rows.map((o,i)=>{
        const top=compact?y:Math.max(y,Math.round(o.y)-8);
        y=top+heights[i]+gap;
        return top;
      });
      let limit=Math.max(base.height,heights.reduce((a,b)=>a+b+gap,14))-6;
      for(let i=rows.length-1;i>=0;i--){
        starts[i]=Math.min(starts[i],limit-heights[i]);
        limit=starts[i]-gap;
      }
      for(const [i,n] of cards.entries())n.style.top=starts[i]+'px';
      if(revisit){
        const node=nodes.get(revisit);
        if(node){
          if(node.offsetTop+node.offsetHeight>list.clientHeight+list.scrollTop||node.offsetTop<list.scrollTop)
            list.scrollTop=node.offsetTop-6;
          if(editing?.m.id===revisit)editing.input.focus({preventScroll:true});
          revisit=0;
        }
      }
    }
    function schedule(){
      if(!queued&&!closed&&(visible()||auto&&marks.length&&checked!==activeFile()?.digest))queued=requestAnimationFrame(layout);
    }
    function refresh(next){
      marks=next;version++;checked='';
      if(!marks.some(m=>m.id===selected))selected=0;
      schedule();
    }
    function pointTo(id){
      for(const part of $$('.ms-linked',container))part.classList.remove('ms-linked');
      if(id)for(const part of $$('[data-mark="'+id+'"]',container))part.classList.add('ms-linked');
    }
    list.onpointerover=e=>{
      const row=e.target.closest('[data-ms-id]');
      if(row&&!row.contains(e.relatedTarget))pointTo(+row.dataset.msId);
    };
    list.onpointerleave=()=>pointTo(selected);
    list.onclick=e=>{
      const row=e.target.closest('[data-ms-id]');if(!row)return;
      const m=marks.find(x=>x.id===+row.dataset.msId);
      if(!m)return;
      if(e.target.closest('[data-ms-edit]'))edit(m);
      if(e.target.closest('[data-ms-jump]')){book.jump(m);selected=revisit=m.id;schedule();}
      if(e.target.closest('[data-ms-detail]'))editMark(m);
      if(e.target.closest('[data-ms-expand]')){
        editing=null;selected=selected===m.id?0:m.id;revisit=selected;schedule();
      }
    };
    q('[data-ms-close]').onclick=toggle;
    page.onclick=()=>{
      byPage=!byPage;page.setAttribute('aria-pressed',String(byPage));schedule();
    };
    const size=new ResizeObserver(schedule);
    for(const el of [reader,container,list])size.observe(el);
    container.addEventListener('scroll',schedule,{passive:true});
    space.addEventListener('locationchange',schedule);
    window.addEventListener('beforeunload',onLeave);
    const api={toggle,visible,reveal,schedule,refresh,close(){
      closed=true;views.delete(reader);size.disconnect();cancelAnimationFrame(queued);
      container.removeEventListener('scroll',schedule);
      space.removeEventListener('locationchange',schedule);
      window.removeEventListener('beforeunload',onLeave);
      shortcut?.remove();rail.remove();
    }};
    views.set(reader,api);
    return api;
  }
  return {bind,toggle:p=>views.get(p)?.toggle()};
})();
