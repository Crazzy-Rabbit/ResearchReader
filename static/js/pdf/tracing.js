'use strict';
const Trace=(()=>{
  const documents=r=>[r,...r.files].filter(f=>f.pdf&&f.digest);
  const label=f=>f.edition_name||f.kind||'正文';
  function ref(paper,o={}){
    const link={paper:+paper,page:+o.page||0,digest:o.digest||''};
    if(o.quote)link.quote=o.quote;
    let rects=o.rects;
    if(typeof rects==='string'){try{rects=JSON.parse(rects);}catch{rects=[];}}
    if(Array.isArray(rects)&&rects.length)link.rects=rects;
    return link;
  }
  function enrich(links,text,images){
    const out=[];
    for(const item of links){
      if(item.page){out.push(item);continue;}
      const r=record(item.paper);
      if(!r){out.push(item);continue;}
      const files=documents(r),specific=[];
      for(const m of text.matchAll(/([^\n〔]*?)〔L(\d+) · [^〕\n]+ · 第 (\d+) 页(?: · 刊页 [^〕\n]+)?〕/g)){
        const f=files.find(x=>x.id===+m[2]);
        if(f)specific.push(ref(item.paper,{digest:f.digest,page:+m[3],quote:m[1].trim()}));
      }
      for(const im of images)if(im.page&&files.some(f=>f.digest===im.digest))specific.push(ref(item.paper,im));
      out.push(...(specific.length?specific:[item]));
    }
    return out;
  }
  async function send(r,src,blob){
    const space=$('.workspace',modal);
    const key=state.epoch;
    if(!space||$('form[inert],[data-pasting]',modal))return;
    const seed={id:r.id,...src,text:src.quote||'',label:blob?'图表摘录':'原文摘录'};
    if(blob){
      const body=new FormData();body.append('image',blob,'clip.png');body.append('epoch',key);
      seed.sha=(await api('images',body)).sha;
    }
    await flushAll();
    if(space.isConnected&&key===state.epoch)await addToManuscript(seed);
  }
  function row(o,i){
    const r=record(o.paper),f=documents(r).find(x=>x.digest===o.digest);
    const name=f&&o.page?label(f)+' · 第 '+o.page+' 页':o.page?'来源需核对':'关联原文';
    return `<div class="ev-row"><button class="plain ms-cite" data-record="${r.id}" title="${esc(r.title)}">${code(r.id)} · ${esc(r.alias||r.title)}</button>
       ${r.pdf||o.page?`<button class="plain ev-link" data-proof="${i}" title="核对原文与截图">${icon('search')}${esc(name)}</button>`:''}</div>`;
  }
  function paint(host,rects){
    for(const el of $$('.ev-highlight',host))el.remove();
    for(const [x,y,u,v] of rects){
      const tag=document.createElement('span');
      tag.className='ev-highlight';
      Object.assign(tag.style,{top:Math.min(y,v)*100+'%',left:Math.min(x,u)*100+'%',width:Math.abs(u-x)*100+'%',height:Math.abs(v-y)*100+'%'});
      host.append(tag);
    }
  }
  function locate(o){
    const r=record(o.paper);
    if(!r||!documents(r).some(f=>f.digest===o.digest))return toast('原文件已更换或不在库中');
    openDesk(o.paper,{digest:o.digest,page:o.page,proof:o.rects||[]});
  }
  function view(link,onSave=null,card={},editing=false){
    const r=record(link.paper);
    if(!r)return toast('文献已移至回收站');
    const files=documents(r),epoch=state.epoch;
    const box=document.createElement('dialog');box.className='ev-dialog';
    box.innerHTML=`<header><div><small>${code(r.id)}　/　证据溯源</small><h2>${esc(r.alias||r.title)}</h2></div>
      <button class="plain" data-ev-close aria-label="关闭">${icon('close')}</button></header>
      <div class="ev-grid"><section class="ev-document"><div class="ev-bar">
        <select aria-label="选择 PDF" id="ev-file">${files.map(f=>`<option value="${esc(f.digest)}">${esc(label(f))} · ${code(f.id)}</option>`).join('')}</select>
        <button class="plain" data-ev-turn="-1" title="上一页">‹</button>
        <input type="number" aria-label="页码" min="1" id="ev-page" value="${+link.page||1}"><small id="ev-count"></small>
        <button class="plain" data-ev-turn="1" title="下一页">›</button>
        <form id="ev-find"><input type="search" placeholder="在 PDF 中查找" maxlength="200"><button title="查找下一处" aria-label="查找原文">${icon('search')}</button></form>
      </div><div class="ev-scroll"><div class="ev-canvas"><img alt="" draggable="false"></div></div></section>
      <aside class="ev-side"><div class="ev-body">
      ${card.text?`<h3>写作素材</h3><div class="ev-pass">${esc(card.text)}</div>`:''}
      ${link.quote?`<h3>保存的摘录</h3><blockquote>${esc(link.quote)}</blockquote>`:''}
      <h3 id="ev-label">原文预览</h3><div id="ev-excerpt"></div>
      <p id="ev-status" role="status"></p>
      <p>${onSave?'在左侧拖动框选原文或图表，保存后可直接回到此处。':''}页码按 PDF 文件计算。</p>
      </div><div class="ev-buttons">
        ${onSave?`<button class="plain" id="ev-clear">取消框选</button><button class="primary" id="ev-save">${editing?'关联到草稿':'保存位置'}</button>`:''}
        ${editing?'':'<button id="ev-open">在阅读器打开</button>'}
      </div></aside></div>`;
    document.body.append(box);box.showModal();
    box.onclose=()=>box.remove();
    const q=s=>$(s,box),file=q('#ev-file'),folio=q('#ev-page'),can=q('.ev-canvas'),img=q('.ev-canvas img'),scroll=q('.ev-scroll'),status=q('#ev-status');
    const same=files.some(x=>x.digest===link.digest);
    if(same)file.value=link.digest;
    if(!same&&link.digest)file.selectedIndex=-1;
    let result,lastFind='',busy=false,start=null;
    const close=()=>box.close();
    q('[data-ev-close]').onclick=close;
    function lock(working){
      busy=working;
      for(const node of $$('.ev-bar input,.ev-bar button,.ev-bar select,.ev-buttons button',box))node.disabled=working;
      for(const node of $$('.ev-buttons button',box))node.disabled=working||!result;
      if(q('#ev-clear'))q('#ev-clear').hidden=!result?.rects?.length;
      if(q('#ev-save'))q('#ev-save').disabled=working||!result||!onSave;
    }
    function anchor(){
      return ref(r.id,{digest:result.digest,page:result.page,rects:result.rects,
         quote:result.rects.length?result.text:''});
    }
    async function draw(page,rects=[],find='',clip=false){
      if(busy)return;
      if(!file.value){status.textContent='原文件已更换。请选择对应版本后重新关联。';lock(false);return;}
      const digest=file.value;
      lock(true);status.textContent='正在读取本地 PDF…';
      try{
        const data=await api('evidence-page',{paper:r.id,epoch,page,digest,rects,find,clip});
        if(!box.open)return;
        if(data.jpg){
          img.src='data:image/jpeg;base64,'+data.jpg;
          await img.decode();delete data.jpg;
        }
        result={...data,digest};lastFind=find;
        folio.max=data.total;folio.value=data.page;q('#ev-count').textContent='/ '+data.total;
        paint(can,data.rects);
        const selected=data.rects.length>0;
        q('#ev-label').textContent=selected?'选区文字':'本页文字';
        q('#ev-excerpt').textContent=data.text||'此区域没有可提取的文字，可保留图像位置。';
        status.textContent=find?'已标出本页匹配位置，再次查找可跳到下一页。':selected?'已定位到选区':'已定位到第 '+data.page+' 页';
        if(!clip)scroll.scrollTop=selected?Math.max(0,data.rects[0][1]*can.offsetHeight-scroll.clientHeight*.25):0;
      }catch(e){
        status.textContent=e.message;
        if(result){folio.value=result.page;file.value=result.digest;paint(can,result.rects);}
      }finally{lock(false);}
    }
    file.onchange=()=>draw(1);
    folio.onchange=()=>draw(+folio.value);
    folio.onkeydown=e=>{if(e.key==='Enter')folio.blur();};
    for(const b of $$('[data-ev-turn]',box))b.onclick=()=>draw(Math.min(result?.total||1,Math.max(1,(result?.page||1)+Number(b.dataset.evTurn))));
    q('#ev-find').onsubmit=e=>{
      e.preventDefault();const word=q('#ev-find input').value.trim();
      if(word)draw(lastFind===word&&result?result.page%result.total+1:1,[],word);
    };
    if(q('#ev-open'))q('#ev-open').onclick=()=>{const o=anchor();close();locate(o);};
    if(onSave){
      q('#ev-save').onclick=async()=>{
        lock(true);box.inert=true;
        try{await onSave(anchor());close();}
        catch(e){status.textContent=e.message;}
        finally{box.inert=false;lock(false);}
      };
      q('#ev-clear').onclick=()=>draw(result.page);
      const pt=e=>{
        const b=can.getBoundingClientRect(),unit=x=>Math.max(0,Math.min(1,x));
        return [unit((e.clientX-b.left)/b.width),unit((e.clientY-b.top)/b.height)];
      };
      const area=e=>{
        const [x,y]=pt(e),[a,b]=start;
        return [Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b)];
      };
      can.onpointerdown=e=>{
        if(busy||!result||e.button!==0)return;
        e.preventDefault();can.setPointerCapture(e.pointerId);start=pt(e);
      };
      can.onpointermove=e=>{if(start)paint(can,[area(e)]);};
      can.onpointercancel=()=>{start=null;if(result)paint(can,result.rects);};
      can.onpointerup=e=>{
        if(!start)return;
        const bounds=area(e);start=null;
        if(bounds[2]-bounds[0]>.005&&bounds[3]-bounds[1]>.003)draw(result.page,[bounds],'',true);
        else paint(can,result.rects);
      };
    }
    draw(same&&link.page?link.page:1,same?link.rects||[]:[]);
  }
  return {row,ref,enrich,send,view,locate,paint};
})();
