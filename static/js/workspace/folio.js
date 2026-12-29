'use strict';
const Folio=(()=>{
  const send=(op,body={})=>api('folio',{epoch:state.epoch,op,...body});
  const book=d=>state.records.find(r=>r.digest===d||r.files.some(f=>f.digest===d));
  const name=r=>r?(r.alias||r.title):'原件暂不可用';
  const panel=(title,html)=>{
    const d=TempStack.panel(title,html);
    d.classList.add('ln-panel','fo-panel');
    return d;
  };
  const error=(d,e)=>{$('[role=alert]',d).textContent=e.message;};
  function tabMenu(d,g,t){
    $('header',d).insertAdjacentHTML('afterend',g?
      '<section><button data-fo-save>保存为专题阅读组</button><button data-fo-park>保存并关闭整组</button></section>':
      '<section><button data-fo-add>加入专题阅读组…</button></section>');
    if(!g){$('[data-fo-add]',d).onclick=()=>{d.close();groups([record(t.id)]);};return;}
    for(const b of $$('[data-fo-save],[data-fo-park]',d))b.onclick=async()=>{
      b.disabled=true;
      try{
        if(StudioTabs.busy())throw Error('请等待当前编辑完成');
        const {tabs,current}=structuredClone(StudioTabs.layout());
        const part=tabs.filter(t=>t.group?.id===g.id);
        const old=(await send('list')).groups.find(x=>x.id===g.id);
        if(part.some(t=>!t.sources?.some(Boolean)))throw Error('请等 PDF 载入后再保存。');
        const parking=b.hasAttribute('data-fo-park');
        const missing=old?.layout.tabs.filter(t=>!part.some(u=>u.key===t.key)).length;
        if(missing&&!await ask('更新专题的成员？','保存后有 '+missing+' 个旧标签将移出该专题。文献和笔记保留。','更新'))return;
        if(parking&&part.some(t=>t.pin)&&!await ask('同时收起固定标签？','恢复专题时会保留固定状态。','收起整组'))return;
        await send('save',{id:g.id,rev:old?.rev||'',layout:{tabs:part,current:part.some(t=>t.key===current)?current:part[0].key}});
        d.close();if(parking)StudioTabs.park(g.id);
        toast('已保存专题「'+g.name+'」');
      }catch(e){error(d,e);}finally{b.disabled=false;}
    };
  }
  async function groups(rows=[],project=[],screen=false){
    const items=rows.filter(r=>r?.pdf);
    if(rows.length&&!items.length){toast('请先关联 PDF');return;}
    const d=panel(items.length?'加入专题 · '+items.length+' 篇':'专题阅读组',
      `<p>${items.length?'保留已有页码，自动跳过重复标签和无 PDF 的记录。':'独立空间自动记住标签与进度。「合并」将专题快照加入当前窗口。'}</p>
       ${project.length?'<button data-project>将本项目的 PDF 加入专题…</button>':''}
       ${!items.length&&StudioTabs.space()?'<button data-default-room>返回默认工作空间</button>':''}
       <div class="fo-stack">正在读取…</div>${items.length?'<form class="fo-row"><input required maxlength="32" placeholder="新专题名称"><button disabled class="primary">创建并加入</button></form>':''}`);
    let result=null,locked=false;
    if(items.length)$('form',d).onsubmit=e=>e.preventDefault();
    const done=new Promise(resolve=>d.addEventListener('close',()=>resolve(result),{once:true}));
    d.oncancel=e=>{if(locked)e.preventDefault();};
    const host=$('.fo-stack',d);
    if($('[data-default-room]',d))$('[data-default-room]',d).onclick=async()=>{try{if(await StudioTabs.switchSpace(null))d.close();}catch(e){error(d,e);}};
    if(project.length)$('[data-project]',d).onclick=()=>{d.close();groups(project);};
    try{
      const all=(await send('list')).groups;
      const meta=x=>x.layout.tabs[0].group;
      host.innerHTML=all.map(({layout},i)=>{
        const {tabs}=layout,g=tabs[0].group;
        return `<article><div class="fo-row"><b>${esc(g.name)}</b><small>${tabs.length} 个标签</small>
         ${items.length?'':`<button class="plain" data-topic-queue="${i}">阅读队列</button><button class="plain" data-topic-map="${i}">阅读地图</button><button class="primary" data-room="${i}">${all[i].id===StudioTabs.space()?'当前空间':'独立打开'}</button>`}
         <button data-group="${i}">${items.length?'加入':'合并'}</button>${items.length?'':`<button class="plain" title="删除专题" data-drop="${i}">×</button>`}</div>
         <details><summary>${esc(name(record(tabs.find(t=>layout.current===t.key)?.id||tabs[0].id)))}</summary>
          ${tabs.map(t=>`<p>${esc([t.id,t.other].filter(Boolean).map(id=>name(record(id))).join(' / '))}　${t.sources.map(p=>p?'p.'+p.page:'').join(' ')}</p>`).join('')}</details></article>`;
      }).join('')||'<p>还没有专题。可从文献库多选加入，或在阅读器右键标签组保存。</p>';
      async function add(old){
        const title=$('input',d).value.trim();
        if(!old&&(!title||all.some(x=>meta(x).name===title)))throw Error('请输入新的专题名称');
        const group=old?meta(old):{name:title,id:crypto.randomUUID().replaceAll('-',''),color:['blue','teal','violet','rose','orange'][all.length%5]};
        const tabs=old?.layout.tabs.slice()||[];
        const open=StudioTabs.layout().tabs;
        for(const r of items){
          const key='single:'+r.id;
          if(tabs.some(t=>t.key===key))continue;
          const live=open.find(t=>t.key===key);
          tabs.push({...live,key,mode:'single',id:r.id,group,sources:live?.sources?.some(Boolean)?live.sources:[{digest:r.digest,page:state.positions[r.digest]||1}]});
        }
        if(old&&tabs.length===old.layout.tabs.length)throw Error('这些标签已在该专题中');
        if(tabs.length>250)throw Error('每个专题最多保存 250 个标签，请分组加入。');
        const id=group.id;
        const {rev}=await send('save',{id,rev:old?.rev||'',layout:{tabs,current:old?.layout.current||tabs[0].key}});
        result={id,rev,old};
        d.close();if(!screen)toast('已加入专题「'+group.name+'」');
      }
      const run=async fn=>{
        if(locked)return;
        locked=true;$('header button',d).disabled=true;
        try{await fn();}catch(e){error(d,e);}finally{locked=false;$('header button',d).disabled=false;}
      };
      if(items.length)$('form button',d).disabled=false;
      if(items.length)$('form',d).onsubmit=e=>{e.preventDefault();run(()=>add());};
      host.onclick=e=>run(async()=>{
        const b=e.target.closest('button');if(!b)return;
        if(b.hasAttribute('data-topic-map'))return TopicMap.open(all[+b.dataset.topicMap],d);
        if(b.hasAttribute('data-topic-queue'))return TopicQueue.open(all[+b.dataset.topicQueue],d);
        const x=all[+(b.dataset.room??b.dataset.group??b.dataset.drop)];
        if(b.hasAttribute('data-room')){if(await StudioTabs.switchSpace(x))d.close();return;}
        if(b.hasAttribute('data-drop')){
          if(x.id===StudioTabs.space())throw Error('请先返回默认空间，再删除本专题。');
          if(!await ask('删除专题「'+meta(x).name+'」？','保留文献、标签、笔记和 PDF。','删除专题',true))return;
          await send('delete',{id:x.id,rev:x.rev});b.closest('article').remove();
        }else if(items.length)await add(x);
        else if(await StudioTabs.topic(x.layout))d.close();
      });
    }catch(e){error(d,e);}
    return done;
  }
  const undoGroup=x=>send(x.old?'save':'delete',{id:x.id,rev:x.rev,layout:x.old?.layout});
  let floats=[],index=0,point={},fold=false,epoch,origin;
  function pin(x){
    if(floats.length>=6)return toast('最多同时悬浮 6 段，请先移除一段');
    floats.push(x);index=floats.length-1;fold=false;mount($('#modal .workspace'));
  }
  function mount(work){
    if(!work)return;
    if(epoch!==state.epoch){floats=[];origin=null;epoch=state.epoch;}
    $('.fo-float',work)?.remove();
    if(origin&&!$('.fo-return',work)){
      const b=document.createElement('button');b.className='fo-return';b.textContent='↩ 返回引用处';
      b.onclick=()=>{const t=origin;origin=null;b.remove();StudioTabs.visit(t);};
      work.append(b);
    }
    const x=floats[index],r=x&&book(x.digest);if(!x)return;
    const box=document.createElement('aside');box.className='fo-float'+(fold?' mini':'');
    box.innerHTML=`<div class="fo-row"><b>${r?code(r.id):'原文'} · p.${x.page}</b>
      ${floats.length>1?`<button title="上一段">‹</button><small>${index+1}/${floats.length}</small><button title="下一段">›</button>`:''}
      <button title="收放">${fold?'+':'−'}</button><button title="移除悬浮段落">×</button></div>
      ${fold?'':`<small>${esc(name(r))}</small><section>${esc(x.quote)}</section><div class="fo-row"><button data-locate>定位原文 ↗</button><button title="复制">复制</button></div>`}`;
    work.append(box);
    if(!fold&&point.width)Object.assign(box.style,{width:point.width+'px',height:point.height+'px'});
    const place=(x,y)=>{
      const rect=work.getBoundingClientRect();
      point.x=Math.max(rect.left+4,Math.min(rect.right-box.offsetWidth-4,x));
      point.y=Math.max(rect.top+4,Math.min(rect.bottom-box.offsetHeight-4,y));
      Object.assign(box.style,{left:point.x+'px',top:point.y+'px'});
    };
    const rect=work.getBoundingClientRect();
    place(point.x??rect.right-box.offsetWidth-22,point.y??rect.top+66);
    const bar=box.firstElementChild;
    bar.onpointerdown=e=>{
      if(e.target.closest('button'))return;
      const dx=e.clientX-point.x,dy=e.clientY-point.y;
      bar.setPointerCapture(e.pointerId);
      bar.onpointermove=e=>place(e.clientX-dx,e.clientY-dy);
      bar.onlostpointercapture=()=>bar.onpointermove=null;
    };
    box.onpointerup=()=>{if(!fold){point.width=box.offsetWidth;point.height=box.offsetHeight;}};
    box.onclick=async e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-locate'))return Lens.jump(x.digest,x.page,x.rects);
      if(b.title==='复制'){await navigator.clipboard.writeText(x.quote);b.textContent='已复制';return;}
      if(b.title==='移除悬浮段落')floats.splice(index,1);
      if(b.title==='收放')fold=!fold;
      if(b.title==='上一段')index--;
      if(b.title==='下一段')index++;
      index=floats.length?(index+floats.length)%floats.length:0;mount(work);
    };
  }
  window.addEventListener('resize',()=>{if(floats.length)mount($('#modal .workspace'));});

  const labels={theorem:'定理',lemma:'引理',assumption:'假设',appendix:'附录',proposition:'命题',definition:'定义',corollary:'推论',equation:'公式'};
  function refs(text){
    const re=/(?:\b(?:proof\s+of\s+(?:the\s+)?)?)?(theorem|thm|lemma|lem|assumption|appendix|app|proposition|prop|definition|corollary|定理|假设|引理|附录|命题|定义|推论)\.?\s*[(（]?([a-z]?\d+(?:[.-]\d+)*[a-z]?|[a-z](?:\.\d+)*)(?![a-z0-9])/gi;
    return Array.from(text.matchAll(re),m=>{
      const k=m[1].toLowerCase();
      const math=({thm:'theorem',lem:'lemma',app:'appendix',prop:'proposition'})[k]||Object.keys(labels).find(a=>labels[a]===k)||k;
      return {math,num:m[2].toUpperCase(),raw:m[0],start:m.index,end:m.index+m[0].length};
    });
  }
  function directory(pane){
    const r=book(pane.snapshot()?.digest);
    if(r)math(r,pane,{});
    else toast('请等待 PDF 载入');
  }
  function math(r,pane,ref,formula){
    const src=pane.snapshot();if(!src)return;
    const d=panel('公式、定理与证明',`<form class="fo-row"><select><option value="">全部类型</option>
      ${Object.entries(labels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
      <input placeholder="编号，如 S1、B.2"><button class="primary">定位</button></form>
      <div class="fo-row"><small></small>${ref.eq?'<button data-formula class="plain">本篇公式工具</button>':''}</div>
      <div class="fo-pairs"><div class="fo-stack"></div><div class="fo-preview"></div></div>
      <div class="fo-row"><small>按可选文字匹配，编号和证明请核对原页</small><button class="primary" data-go disabled>打开原页</button></div>`);
    d.classList.add('fo-wide');
    const kind=$('select',d),num=$('input',d),list=$('.fo-stack',d),page=$('.fo-preview',d),go=$('[data-go]',d);
    kind.value=ref.eq?'equation':ref.math||'';num.value=ref.eq||ref.num||'';
    if(ref.eq)$('[data-formula]',d).onclick=()=>{d.close();formula();};
    let active,seq=0;
    async function search(){
      const n=++seq;
      go.disabled=true;active=null;list.textContent='正在本地定位…';page.replaceChildren();
      try{
        const res=await send('math',{paper:r.id,digest:src.digest,kind:kind.value,num:num.value.trim().replace(/[()（）\s]/g,'')});
        if(n!==seq||!d.open)return;
        $('small',d).textContent='共 '+res.total+' 处'+(res.total>800?' · 显示前 800 处':'')+(res.skipped?' · 有 '+res.skipped+' 份文件无法读取':'');
        list.innerHTML=res.items.map((x,i)=>`<button data-hit="${i}"><small>${esc(x.file)} · ${code(x.fid)} · p.${x.page}</small>
         <b>${labels[x.kind]} ${esc(x.num)}${x.proof?' · 证明':''}</b>${esc(x.label)}</button>`).join('')||'<p>未找到匹配标题。可以清空编号，改查全部类型。扫描页或无编号证明可能无法识别。</p>';
        list.onclick=async e=>{
          const b=e.target.closest('button');if(!b)return;
          for(const u of $$('button',list))u.classList.toggle('on',u===b);
          const x=active=res.items[+b.dataset.hit];
          go.disabled=false;page.textContent='正在读取原页…';
          try{
            const {jpg}=await api('evidence-page',{epoch:state.epoch,paper:r.id,digest:x.digest,page:x.page});
            if(x!==active||!d.open)return;
            const [l,t,u,v]=x.rect;
            page.innerHTML=`<div><img alt="本地原页"><i style="left:${100*l}%;top:${100*t}%;width:${100*(u-l)}%;height:${100*(v-t)}%"></i></div>`;
            const img=$('img',page);
            img.onload=()=>page.scrollTop=img.height*t-page.clientHeight*.2;
            img.src='data:image/jpeg;base64,'+jpg;
          }catch(e){if(active===x)page.textContent=e.message;}
        };
        $('button',list)?.click();
      }catch(e){list.textContent=e.message;}
    }
    $('form',d).onsubmit=e=>{e.preventDefault();search();};kind.onchange=search;
    go.onclick=()=>{
      if(!active||StudioTabs.busy())return;
      origin=structuredClone(StudioTabs.capture());d.close();
      const x=active,target={digest:x.digest,page:x.page,dy:Math.max(0,x.rect[1]-.16),proof:[x.rect]};
      if(x.digest!==src.digest&&[src.digest,x.digest].includes(r.digest)){
        const [left,right]=src.digest===r.digest?[src,target]:[target,src];
        openSupplement(r.id,right.digest,left,right);
      }else Lens.jump(x.digest,x.page,[x.rect],null,pane);
      mount($('#modal .workspace'));
    };
    search();
  }
  async function links(id){
    const d=panel('关联批注',`<div class="fo-current"></div><div class="fo-row"><input placeholder="查找文献、原文或批注"><select><option>对照</option><option>补充</option><option>依据</option><option>疑问</option></select></div><div class="fo-stack"></div>`);
    const list=$('.fo-stack',d),input=$('input',d);
    let data;
    function paint(){
      const x=data.items.find(y=>y.id===id);
      if(!x)return error(d,Error('该批注已移除'));
      $('.fo-current',d).textContent=x.note||x.quote||'第 '+x.page+' 页的批注';
      const rel=new Map(data.edges.filter(e=>[e.a,e.b].includes(id)).map(e=>[e.a===id?e.b:e.a,e.kind]));
      const q=input.value.trim().toLowerCase();
      list.innerHTML=data.items.filter(m=>m.id!==id&&[code(m.paper),name(record(m.paper)),record(m.paper)?.title,m.note,m.quote].join(' ').toLowerCase().includes(q))
        .sort((a,b)=>Number(rel.has(b.id))-Number(rel.has(a.id))).map(m=>`<article data-edge="${m.id}">
          <small>${esc(name(record(m.paper)))} · p.${m.page}</small><p>${esc([m.quote,m.note].filter(Boolean).join('\n'))}</p>
          <div class="fo-row"><b>${rel.get(m.id)||''}</b><button data-jump>原页 ↗</button><button data-bind>${rel.has(m.id)?'解除':'关联'}</button></div></article>`).join('')||'<p>没有其他匹配的批注。</p>';
      list.onclick=async e=>{
        const b=e.target.closest('button');if(!b)return;
        const m=data.items.find(y=>y.id===+b.closest('article').dataset.edge);
        if(b.hasAttribute('data-jump')){d.close();return Lens.jump(m.digest,m.page,m.rects);}
        if(rel.has(m.id)&&!await ask('解除关联？','两条批注都会保留。','解除'))return;
        try{data=await send('link',{a:id,b:m.id,kind:rel.has(m.id)?'':$('select',d).value});paint();}
        catch(e){error(d,e);}
      };
    }
    try{data=await send('marks');paint();input.oninput=paint;}catch(e){error(d,e);}
  }
  return {groups,tabMenu,send,undoGroup,mount,pin,math,directory,refs,links};
})();
