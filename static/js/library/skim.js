'use strict';
// A fixed set of ids keeps the queue stable even inside a filtered favorites list.
const Skim=(()=>{
  let choices={};
  async function start(rows){
    try{choices=(await Folio.send('list')).choices;}catch(e){return toast(e.message);}
    if(rows.some(r=>choices[r.id])){
      const d=TempStack.panel('快速筛读','<div class="ln-options"></div>');
      for(const key of ['未分类','参考','归档','全部']){
        const items=rows.filter(r=>key==='全部'||(choices[r.id]||'未分类')===key);
        if(!items.length)continue;
        const b=document.createElement('button');b.textContent=key+' · '+items.length+' 篇';
        b.onclick=()=>{d.close();begin(items);};$('.ln-options',d).append(b);
      }
    }else begin(rows);
  }
  function begin(rows){
    if(!rows.length)return toast('当前列表没有文献可供筛读');
    Browse.quick(rows[0],rows,false,true);
  }
  function attach(box,choose,abstract){
    box.setAttribute('aria-label','快速筛读');box.classList.add('sk-mode');
    const prev=$('[data-bq=prev]',box),next=$('[data-bq=next]',box);
    prev.title=prev.ariaLabel='上一篇 · ←';next.title=next.ariaLabel='下一篇 · →';
    prev.querySelector('svg').style.transform=next.querySelector('svg').style.transform='rotate(-90deg)';
    for(const [k,label] of [['back','上一页 · PgUp'],['forward','下一页 · PgDn']]){
      const b=$('[data-bq='+k+']',box);b.title=b.ariaLabel=label;
    }
    const viewer=$('.bq-viewport',box),bar=$('.bq-bar',box);
    viewer.insertAdjacentHTML('beforebegin','<div class="sk-line"><i></i></div><section class="sk-card"></section>');
    bar.insertAdjacentHTML('afterend',`<footer class="sk-foot">
      <button class="plain" data-sk="full">${icon('doc')}<span>全文预览</span><kbd>空格</kbd></button>
      <button data-sk="later">${icon('later')}<span></span><kbd>S</kbd></button>
      <button data-sk="参考">参考<kbd>R</kbd></button>
      <button data-sk="归档" title="只在筛读中标记归档，保留文献和原件">归档<kbd>A</kbd></button>
      <button data-sk="topic">专题<kbd>G</kbd></button>
      <button data-sk="project">项目<kbd>P</kbd></button>
      <button data-sk="favorite">${icon('star')}<span></span><kbd>F</kbd></button>
      <button class="plain" data-sk="undo" title="撤销上一步" disabled>撤销<kbd>Z</kbd></button>
      <small role="status">← → 切换文献</small></footer>`);
    const btn=k=>$('[data-sk="'+k+'"]',box),card=$('.sk-card',box),hint=$('.sk-foot small',box);
    const session=state.epoch,history=[];
    let current,idx=0,full=false,busy=false,dirty=false,timer;
    const flag=id=>state.reading.flags[id]||{queued:0,added:0};
    const normalHint=()=>choices[current?.id]?'已标记为'+choices[current.id]:full?'← → 切换文献　PgUp / PgDn 翻页':'← → 切换文献';
    function notice(text){
      clearTimeout(timer);hint.textContent=text;
      timer=setTimeout(()=>hint.textContent=normalHint(),2200);
    }
    function paint(){
      for(const [key,on,yes,no] of [['later',flag(current.id).queued,'已加稍后','稍后阅读'],['favorite',current.favorite,'已收藏','收藏']]){
        const b=btn(key);
        b.setAttribute('aria-pressed',String(!!on));
        b.disabled=busy;$('span',b).textContent=on?yes:no;
      }
      for(const k of ['参考','归档','topic','project']){
        btn(k).disabled=busy||(k==='topic'&&!current.pdf);
        btn(k).setAttribute('aria-pressed',String(choices[current.id]===k));
      }
      btn('undo').disabled=busy||!history.length;
    }
    async function act(key){
      if(busy||session!==state.epoch)return;
      const undo=key==='undo',last=history.at(-1);
      if(undo&&!last)return;
      const n=undo?last.index:idx,r=undo?record(last.id):current,action=undo?last.action:key;
      if(!r)return;
      const queued=action==='later',added=flag(r.id).added||0;
      const before=!!(queued?flag(r.id).queued:r.favorite);
      busy=true;paint();
      try{
        if(['参考','归档','topic','project'].includes(action)){
          const step={index:n,id:r.id,action};
          if(action==='topic'){
            if(undo){
              const {rev}=await Folio.undoGroup(last.group);
              const prior=history.slice(0,-1).reverse().find(h=>h.group?.id===last.group.id);
              if(prior&&prior.group.rev===last.group.old?.rev)prior.group.rev=rev;
            }else{
              step.group=await Folio.groups([r],[],true);if(!step.group)return;
            }
          }else if(action==='project'){
            if(!undo){
              const d=TempStack.panel('加入科研项目','<div class="ln-options"></div>');
              for(const p of state.projects){
                const b=document.createElement('button');b.textContent=p.name;b.disabled=r.projects.includes(p.id);
                b.onclick=()=>{step.project=p.id;d.close();};$('.ln-options',d).append(b);
              }
              await new Promise(resolve=>d.addEventListener('close',resolve,{once:true}));
              if(!step.project)return;
            }
            const res=await api('shelves/batch',{epoch:session,items:[{id:r.id,version:r.version}],op:undo?'project-remove':'project',value:String(undo?last.project:step.project)});
            if(!res.changed)return;
            Object.assign(r,res.records[0]);dirty=true;
          }else{
            step.before=choices[r.id]||'';
            const choice=undo?last.before:step.before===action?'':action;
            await Folio.send('decide',{paper:r.id,digest:r.digest,before:step.before,choice});
            choices[r.id]=choice;
          }
          if(undo){history.pop();choose(n);}
          else{history.push(step);choose(idx+1);}
          notice(code(r.id)+' · '+(undo?'已撤销':action==='topic'?'已加入专题':action==='project'?'已加入项目':choices[r.id]||'已清除'));
          return;
        }
        const res=await api('skim/'+r.id,{action,digest:r.digest,before,epoch:session,added,tick:undo?last.added:stamp()});
        if(session!==state.epoch)return;
        if(queued)Reading.reflect(r.id,res.flags);
        else{
          r.favorite=res.favorite;
          for(const b of $$('[data-star="'+r.id+'"]'))b.outerHTML=starButton(r);
        }
        dirty=true;
        if(undo){history.pop();if(idx!==n)choose(n);}
        else{history.push({index:n,id:r.id,action,added});if(queued&&!before)choose(idx+1);}
        notice(code(r.id)+'　'+(undo?'已撤销':queued?(before?'已移出稍后阅读':'已加入稍后阅读'):(before?'已取消收藏':'已收藏')));
      }catch(err){notice(err.message);}
      finally{busy=false;paint();}
    }
    for(const name of ['later','favorite','undo','参考','归档','topic','project'])btn(name).onclick=()=>act(name);
    btn('full').onclick=()=>{full=!full;choose(idx);};
    function show(r,n,total){
      idx=n;current=r;
      if(!r.pdf)full=false;
      clearTimeout(timer);hint.textContent=normalHint();
      $('.sk-line i',box).style.width=((idx+1)/total*100)+'%';
      btn('full').disabled=!r.pdf;
      $('span',btn('full')).textContent=full?'返回摘要':'全文预览';
      viewer.hidden=!full;card.hidden=full;bar.hidden=true;
      paint();
      if(full)return true;
      card.innerHTML=`<div class="sk-jacket">
          ${r.pdf?`<button data-sk-cover title="展开全文预览"><img src="/api/shelves/${r.id}/cover" alt="文献首页" decoding="async"></button>`:`<p>${icon('doc')} 暂无 PDF</p>`}
        </div><div class="sk-info"><small>${code(r.id)}　·　${esc(r.status)}${r.files.length?'　·　'+r.files.length+' 份附件':''}</small>
        ${r.alias&&r.alias!==r.title?`<h3>${esc(r.alias)}</h3>`:''}<h2>${esc(r.title)}</h2>
        <p>${esc([printJournal(r),r.category].filter(Boolean).join('　·　'))}</p>
        <div class="br-abstract"></div></div>`;
      card.scrollTop=0;
      const cover=$('[data-sk-cover]',card);
      if(cover){
        cover.onclick=()=>btn('full').click();
        $('img',cover).onerror=()=>{cover.textContent='打开 PDF 预览';};
      }
      const area=$('.br-abstract',card);
      area.textContent='正在读取摘要…';
      setTimeout(()=>{if(area.isConnected&&!card.hidden)abstract(area,r);},85);
      return false;
    }
    function keypress(e,turn){
      if(busy){e.preventDefault();return true;}
      const k=e.key.toLowerCase();
      const action=({' ':'full',s:'later',r:'参考',a:'归档',g:'topic',p:'project',f:'favorite',z:'undo'})[k];
      if(!action&&!['arrowleft','arrowright','pageup','pagedown'].includes(k))return false;
      e.preventDefault();
      if(action){if(!e.repeat)btn(action).click();}
      else if(k.startsWith('arrow'))choose(idx+(k==='arrowleft'?-1:1));
      else if(full)turn(k==='pageup'?-1:1);
      else card.scrollBy(0,(k==='pageup'?-1:1)*card.clientHeight*.75);
      return true;
    }
    return {show,keypress,busy:()=>busy,finish(){
      clearTimeout(timer);
      if(dirty)folders();
      if(dirty&&['search','library'].includes(view))results();
    }};
  }
  return {start,attach};
})();
