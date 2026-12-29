'use strict';
const TempStack=(()=>{
  const colors={yellow:'#edbd19',blue:'#398aea',green:'#28b575',red:'#e34f62',purple:'#9861da'};
  function panel(title,html){
    const d=document.createElement('dialog');d.className='lk-dialog';
    d.innerHTML=`<header><h2>${title}</h2><button class="plain" aria-label="返回">${icon('close')}</button></header>${html}<small role="alert"></small>`;
    $('header button',d).onclick=()=>d.close();document.body.append(d);d.showModal();d.onclose=()=>d.remove();return d;
  }
  async function run(items,importOne){
    const epoch=state.epoch;
    let i=0,finish=false,openNext=null,locked=false;
    for(const x of items){x.marks=x.marks||[];x.chosen=false;}
    const dirty=()=>items.some(x=>!x.saved&&(x.dirty||x.marks.length&&!x.key));
    const guard=e=>{if(dirty()||locked){e.preventDefault();e.returnValue=true;}};
    window.addEventListener('beforeunload',guard);
    try{
      while(items.length&&!finish){
        const item=items[i];
        let d,getPage,overlay;
        const end=()=>{item.page=getPage();overlay?.close();d.close();};
        const jump=n=>{if(!locked&&n>=0&&n<items.length){i=n;end();}};
        function pick(){
          if(locked)return;
          const box=overlay=panel('临时队列',`<div class="lk-items">${items.map((x,n)=>`<div>
            <input type="checkbox" aria-label="选择第 ${n+1} 份" ${x.chosen?'checked':''} ${x.saved?'disabled':''}>
            <button class="plain" data-queue="${n}" aria-pressed="${n===i}">${esc(x.info.name)}</button>
            <small>${x.saved?'已入库':x.marks.length+' 条批注'}</small></div>`).join('')}</div>
            <footer><button data-all>全选</button><button class="primary" data-import>选中入库</button></footer>`);
          const checks=$$('input',box);
          const update=()=>{$('[data-import]',box).textContent='选中入库 · '+items.filter(x=>x.chosen).length;};
          checks.forEach((el,n)=>{el.onchange=()=>{items[n].chosen=el.checked;update();};});
          $('[data-all]',box).onclick=()=>{const value=items.some(x=>!x.saved&&!x.chosen);for(const el of checks)if(!el.disabled){el.checked=value;el.onchange();}};
          for(const b of $$('[data-queue]',box))b.onclick=()=>jump(+b.dataset.queue);
          $('[data-import]',box).onclick=()=>commit(items.filter(x=>x.chosen),false,false);
          update();
        }
        async function commit(rows,later,leave){
          if(locked||!rows.length)return;
          locked=true;d.inert=true;
          if(overlay?.open){overlay.inert=true;overlay.oncancel=e=>e.preventDefault();}
          const status=overlay?.open?$('[role=alert]',overlay):$('.tmp-tip',d);
          let count=0;
          try{
            for(const x of rows){
              status.textContent='正在本机保存 '+(count+1)+' / '+rows.length;
              if(state.epoch!==epoch)throw Error('文献库已变更，请重新打开。');
              await importOne(x,later);
              x.saved=true;x.chosen=x.dirty=false;count++;
            }
            if(leave||items.every(x=>x.saved)){
              finish=true;if(!later&&items.length===1)openNext=item;
            }else if(item.saved)i=items.findIndex(x=>!x.saved);
            end();
            if(!openNext)toast('已在本机保存 '+count+' 份 PDF');
          }catch(e){
            status.textContent=(count?'已保存 '+count+' 份。':'')+e.message;
            if(overlay?.open){overlay.inert=false;overlay.oncancel=null;
              $$('.lk-items input',overlay).forEach((c,n)=>{if(items[n].saved){c.disabled=true;c.checked=false;}});}
          }finally{locked=false;d.inert=false;}
        }
        async function suspend(){
          if(locked)return;
          locked=true;overlay.inert=true;overlay.oncancel=e=>e.preventDefault();
          try{
            item.page=getPage();
            for(const x of items.filter(x=>!x.saved&&(x.dirty||!x.key&&x.marks.length))){
              const body=new FormData();
              for(const [k,v] of Object.entries({op:'suspend',epoch,key:x.key||'',stamp:x.stamp||'',data:JSON.stringify({page:x.page||1,marks:x.marks})}))body.append(k,v);
              body.append('file',x.file||x.blob,x.info.name);
              const reply=await LinkDesk.send(body);
              Object.assign(x,reply.saved,{dirty:false});
            }
            finish=true;end();toast('已暂存在本机，可在「全部文献」继续');
          }catch(err){$('[role=alert]',overlay).textContent=err.message;}
          finally{locked=false;overlay.inert=false;overlay.oncancel=null;}
        }
        function close(){
          if(locked)return;
          if(!dirty()){finish=true;end();return;}
          const rows=items.filter(x=>!x.saved&&(x.dirty||!x.key&&x.marks.length));
          const box=overlay=panel('保留临时批注？',`<p>有 ${rows.length} 份 PDF 的批注尚未保存。暂存会在本机数据库保留这些文件和进度，不计入文献库。</p>
            <footer><button data-drop class="plain red">放弃本次修改</button><button data-hold>暂存</button><button class="primary" data-saveall>带批注入库</button></footer>`);
          $('[data-drop]',box).onclick=()=>{finish=true;end();};
          $('[data-hold]',box).onclick=suspend;
          $('[data-saveall]',box).onclick=()=>commit(rows,false,true);
        }
        const queue={init(dialog,page){
          d=dialog;getPage=page;
          if(items.length<2)return;
          const label=$('.tmp-title b',d);
          label.outerHTML=`<button data-stack title="选择多份 PDF 入库">队列 ${i+1} / ${items.length}</button>
            <button class="plain" data-earlier aria-label="上一份" ${i?'':'disabled'}>‹</button><button class="plain" data-later aria-label="下一份" ${i+1<items.length?'':'disabled'}>›</button>`;
          $('[data-stack]',d).onclick=pick;$('[data-earlier]',d).onclick=()=>jump(i-1);$('[data-later]',d).onclick=()=>jump(i+1);
        },close,keep:later=>commit([item],later,false)};
        await Temporary.open(item,queue);
      }
    }finally{window.removeEventListener('beforeunload',guard);}
    return openNext;
  }
  function tools(d,item,queue,page){
    queue.init(d,page);
    const area=$('.tmp-pages',d),tip=$('.tmp-tip',d),marks=item.marks;
    tip.insertAdjacentHTML('beforebegin',`<i></i><button data-shot>${icon('scan')}截图</button><button data-notes>批注</button>`);
    let drawing=false,drag=null,box,pop;
    const shot=$('[data-shot]',d),notes=$('[data-notes]',d);
    const palette=(t)=>Object.keys(colors).map(k=>`<button data-hue="${k}" style="--color:${colors[k]}" aria-pressed="${k===t}" title="${esc(LinkDesk.label(k))}"></button>`).join('');
    function paint(el){
      $$('.lk-ink',el).forEach(b=>b.remove());
      for(const m of marks.filter(m=>m.page===+el.dataset.n)){
        for(const [x,y,u,v] of m.rects){
          const a=document.createElement('span');a.className='lk-ink '+(m.shot?'lk-crop':m.style);
          a.style.cssText=`left:${100*x}%;top:${100*y}%;width:${100*(u-x)}%;height:${100*(v-y)}%;--color:${colors[m.tint]}`;
          a.title=m.note||m.quote;a.onclick=()=>edit(m);el.append(a);
        }
      }
    }
    function refresh(change=false){
      if(change){item.saved=false;item.dirty=true;}
      notes.textContent='批注'+(marks.length?' · '+marks.length:'');
      tip.textContent=item.saved?'已入库':item.dirty?'临时批注未保存':item.key?'已暂存':'仅临时查看';
      for(const el of $$('.tmp-sheet',d))paint(el);
      d.thumbMarks=marks.map(m=>({...m,digest:''}));d.dispatchEvent(new Event('thumbmarks'));
    }
    function edit(m){
      const i=marks.indexOf(m),a=panel('第 '+m.page+' 页 · 临时批注',`${m.shot?'<img class="lk-img" alt="截图">':'<blockquote>'+esc(m.quote)+'</blockquote>'}
        <div class="lk-palette">${palette(m.tint)}${m.shot?'':'<select><option value="highlight">高亮</option><option value="underline">下划线</option></select>'}</div>
        <textarea maxlength="20000" rows="4" placeholder="写下批注，可留空"></textarea><footer>${i>=0?'<button data-remove class="plain red">移除</button>':''}<button class="primary" data-apply>保存到临时阅读</button></footer>`);
      if(m.shot)$('img',a).src='data:image/png;base64,'+m.shot;else $('select',a).value=m.style;
      const input=$('textarea',a);input.value=m.note;input.focus();
      for(const b of $$('[data-hue]',a))b.onclick=()=>{for(const h of $$('[data-hue]',a))h.setAttribute('aria-pressed',String(b===h));};
      $('[data-apply]',a).onclick=()=>{
        marks[i<0?marks.length:i]={...m,note:input.value,style:$('select',a)?.value||'highlight',tint:$('[aria-pressed=true]',a).dataset.hue};
        refresh(true);a.close();
      };
      if(i>=0)$('[data-remove]',a).onclick=()=>{marks.splice(i,1);refresh(true);a.close();};
    }
    notes.onclick=()=>{
      const a=panel('临时批注',`<div class="lk-items">${marks.map((m,i)=>`<div><button class="plain" data-m="${i}">第 ${m.page} 页　${esc(m.note||m.quote||'截图')}</button></div>`).join('')||'<p>选中一段原文添加高亮或批注，也可用「截图」框选区域。</p>'}</div>`);
      for(const b of $$('[data-m]',a))b.onclick=()=>{a.close();edit(marks[+b.dataset.m]);};
    };
    const clear=()=>{pop?.remove();pop=null;};
    area.addEventListener('pointerdown',clear);
    area.addEventListener('scroll',clear);
    area.addEventListener('pointerup',()=>{
      if(drawing)return;
      requestAnimationFrame(()=>{
        const sel=getSelection();if(!d.open||!sel.rangeCount||sel.isCollapsed||!sel.toString().trim())return;
        const range=sel.getRangeAt(0),el=sel.anchorNode.parentElement.closest('.tmp-sheet');if(!el||!el.contains(sel.focusNode))return;
        const r=el.getBoundingClientRect(),clamp=n=>Math.max(0,Math.min(1,n));
        const rects=Array.from(range.getClientRects()).filter(b=>b.width>1&&b.height>0).map(b=>[clamp((b.left-r.left)/r.width),clamp((b.top-r.top)/r.height),clamp((b.right-r.left)/r.width),clamp((b.bottom-r.top)/r.height)]).filter(([x,y,u,v])=>x<u&&y<v);
        if(!rects.length)return;
        const m={page:+el.dataset.n,rects,style:'highlight',tint:'yellow',quote:sel.toString().trim(),note:''};
        clear();pop=document.createElement('div');pop.className='lk-palette lk-float';
        pop.innerHTML=palette('')+'<button data-write>批注</button>';d.append(pop);
        const at=range.getBoundingClientRect(),host=d.getBoundingClientRect();
        pop.style.left=Math.max(2,Math.min(d.clientWidth-pop.offsetWidth-5,at.left-host.left))+'px';
        pop.style.top=Math.max(4,at.top-host.top-48)+'px';
        pop.onclick=e=>{const b=e.target.closest('button');if(!b)return;clear();sel.removeAllRanges();
          if(b.dataset.hue){m.tint=b.dataset.hue;marks.push(m);refresh(true);}else edit(m);};
      });
    });
    const reset=()=>{drawing=false;area.classList.remove('lk-drawing');shot.setAttribute('aria-pressed','false');box?.remove();drag=null;};
    shot.onclick=()=>{if(drawing)return reset();clear();drawing=true;area.classList.add('lk-drawing');shot.setAttribute('aria-pressed','true');};
    area.addEventListener('pointerdown',e=>{
      const el=e.target.closest('.tmp-sheet');if(!el||!drawing||!$('canvas[data-rendered]',el))return;
      e.preventDefault();el.setPointerCapture(e.pointerId);const r=el.getBoundingClientRect();
      drag={el,r,x:e.clientX-r.left,y:e.clientY-r.top};box=document.createElement('div');box.className='lk-box';el.append(box);
    });
    area.addEventListener('pointermove',e=>{
      if(!drag)return;
      const {r,x,y}=drag,u=Math.min(r.width,Math.max(0,e.clientX-r.left)),v=Math.min(r.height,Math.max(0,e.clientY-r.top));
      box.style.cssText=`left:${Math.min(x,u)}px;top:${Math.min(y,v)}px;width:${Math.abs(u-x)}px;height:${Math.abs(v-y)}px`;
    });
    area.addEventListener('pointercancel',reset);
    area.addEventListener('pointerup',()=>{
      if(!drag)return;
      const {r,el}=drag,c=$('canvas',el),x=box.offsetLeft/r.width,y=box.offsetTop/r.height,w=box.offsetWidth/r.width,h=box.offsetHeight/r.height;reset();
      if(!c||w*r.width<5||h*r.height<5)return;
      const img=document.createElement('canvas'),scale=Math.min(1,1800/Math.max(w*c.width,h*c.height));
      img.width=w*c.width*scale;img.height=h*c.height*scale;img.getContext('2d').drawImage(c,x*c.width,y*c.height,w*c.width,h*c.height,0,0,img.width,img.height);
      edit({page:+el.dataset.n,rects:[[x,y,Math.min(1,x+w),Math.min(1,y+h)]],shot:img.toDataURL().split(',')[1],quote:'',note:'',style:'highlight',tint:'blue'});
    });
    return {paint,refresh,dispose:clear};
  }
  return {run,tools,panel};
})();
