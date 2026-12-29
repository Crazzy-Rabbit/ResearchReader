'use strict';
// Keep only the current itinerary in memory. Reading progress and notes stay with their original PDFs.
const ChapterTour=(()=>{
  const labels={abstract:'Abstract · 摘要',intro:'Introduction · 引言',methods:'Methods · 方法',simulation:'Simulation · 模拟',
    results:'Results · 结果',discussion:'Discussion · 讨论',conclusions:'Conclusion · 结论',suppmethods:'Supplementary Methods · 补充方法'};
  let active;
  const route=(s,k)=>s.rows.filter(x=>x.chapters[k]);
  const options=(s,current)=>Object.entries(labels).map(([k,title])=>{
    const count=route(s,k).length;
    return `<option value="${k}" ${k===current?'selected':''} ${count?'':'disabled'}>${title} (${count})</option>`;
  }).join('');
  function name(row){
    const r=record(row.id);
    return code(row.id)+' · '+(r?.alias||r?.title||'文献已移除');
  }
  function label(row,k){
    const item=row.chapters[k];
    if(!item)return record(row.id)?.pdf?'未定位':'无 PDF';
    return (item.file===row.id?'正文':'附件')+' · 第 '+item.source.page+' 页';
  }
  async function start(ids){
    if(!ids.length)return;
    const s={rows:[],epoch:state.epoch,owned:null};
    const box=document.createElement('dialog');box.className='ct-picker';box.setAttribute('aria-label','按章节阅读');
    box.innerHTML=`<header><h2>按章节阅读</h2><button class="plain" aria-label="关闭" data-ct-dismiss>${icon('close')}</button></header>
      <p role="status"></p><div class="ct-body" hidden>
        <select data-ct-section aria-label="选择章节"></select>
        <div class="ct-list"></div>
        <small>按文献库当前顺序阅读。未定位的文献会跳过，可在 PDF 目录中手动添加同名节点。</small>
        <footer><button data-ct-compare>双篇对读</button><button class="primary" data-ct-start>开始阅读</button></footer>
      </div>`;
    document.body.append(box);box.onclose=()=>box.remove();
    $('[data-ct-dismiss]',box).onclick=()=>box.close();box.showModal();
    const info=$('p',box),select=$('[data-ct-section]',box),list=$('.ct-list',box),pair=$('[data-ct-compare]',box);
    try{
      const chunk=16;
      for(let n=0;n<ids.length;n+=chunk){
        info.textContent='正在本机定位章节　'+n+' / '+ids.length;
        const data=await api('chapter-tour',{ids:ids.slice(n,n+chunk),epoch:s.epoch});
        if(!box.open)return;
        if(data.epoch!==s.epoch||state.epoch!==s.epoch)throw Error('文献库发生变化，请重新选择。');
        s.rows.push(...data.items);
      }
    }catch(e){info.textContent=e.message;return;}
    const first=['methods','abstract','intro','simulation','results','discussion','conclusions','suppmethods'].find(k=>route(s,k).length);
    if(!first){
      info.textContent='未找到可定位的章节。请检查 PDF 或在目录中添加 Methods、Simulation 等同名节点后重试。';
      return;
    }
    select.innerHTML=options(s,first);$('.ct-body',box).hidden=false;
    const launch=(a,b)=>{
      if(visit(s,select.value,a,b))box.close();
    };
    function paint(){
      const k=select.value,matches=route(s,k);
      info.textContent=`可阅读 ${matches.length} / ${ids.length} 篇${ids.length===matches.length?'':'　·　跳过 '+(ids.length-matches.length)+' 篇'}`;
      list.innerHTML=s.rows.map((x,i)=>`<button type="button" data-ct-row="${i}" class="plain" ${x.chapters[k]?'':'disabled'}>
        <span>${esc(name(x))}</span><small>${label(x,k)}</small></button>`).join('');
      list.scrollTop=0;
      $('[data-ct-start]',box).onclick=()=>launch(matches[0]);
      pair.disabled=matches.length<2;
      pair.onclick=()=>launch(matches[0],matches[1]);
    }
    list.onclick=e=>{const b=e.target.closest('[data-ct-row]');if(b&&!b.disabled)launch(s.rows[+b.dataset.ctRow]);};
    select.onchange=paint;paint();
  }
  function visit(s,k,left,right=null){
    if(!left||StudioTabs.busy())return false;
    const ok=x=>{
      const r=record(x.id),p=x.chapters[k];
      return r?.pdf&&p&&[r,...r.files].some(f=>f.id===p.file&&f.digest===p.source.digest);
    };
    if(state.epoch!==s.epoch||!ok(left)||right&&(!ok(right)||left===right)){
      toast('文献或附件有变化，请重新选择。');return false;
    }
    const result=StudioTabs.result(left.id,left.chapters[k].source,s.owned,right?.id,right?.chapters[k].source,resume);
    if(!result)return false;
    Object.assign(s,result,{k,left,right});active=s;
    bar(s);return true;
  }
  function resume(tab){
    if(active?.tab===tab&&active.epoch===state.epoch&&!$('.ct-bar',modal))bar(active);
  }
  function bar(s){
    const {k,left,right}=s,items=route(s,k),index=items.indexOf(left);
    const line=document.createElement('div');line.className='ct-bar';
    line.setAttribute('role','group');line.setAttribute('aria-label','章节连续阅读');
    const chooser=(x,other,slot)=>`<select data-ct-paper="${slot}" aria-label="${slot?'右侧文献':'选择文献'}" title="${esc(name(x)+'　'+label(x,k))}">
      ${items.map((y,j)=>`<option value="${j}" ${y===x?'selected':''} ${y===other?'disabled':''}>${esc(name(y))}</option>`).join('')}</select>`;
    line.innerHTML=`<select data-ct-kind aria-label="切换章节">${options(s,k)}</select>
      ${right?'':`<button class="plain" data-ct-step="-1" aria-label="上一篇" title="上一篇 · Shift + F8" ${index===0?'disabled':''}>${icon('left')}</button>
        <span class="ct-index">${index+1} / ${items.length}</span>
        <button class="plain" data-ct-step="1" aria-label="下一篇" title="下一篇 · F8" ${index===items.length-1?'disabled':''}>${icon('right')}</button>`}
      ${chooser(left,right,0)}${right?chooser(right,left,1):`<small>${label(left,k)}</small>`}
      <button class="plain" data-ct-pair ${items.length<2?'disabled':''}>${icon('pair')}${right?'单篇':'对读'}</button>
      ${s.owned?'<button class="plain" data-ct-keep title="切换时保留本标签">保留标签</button>':''}
      <button class="plain" data-ct-close title="退出章节连续阅读" aria-label="退出章节连续阅读">${icon('close')}</button>`;
    $('header',modal).after(line);
    $('[data-ct-kind]',line).onchange=e=>{
      const target=e.target.value,available=route(s,target);
      const a=left.chapters[target]?left:available.find(x=>x!==right)||available[0];
      const b=right&&(right.chapters[target]&&right!==a?right:available.find(x=>x!==a));
      if(!visit(s,target,a,b)){e.target.value=k;return;}
      if(a!==left||right&&b!==right)toast('原文献未定位到该章节，已切换到可阅读的文献。');
    };
    for(const el of $$('[data-ct-step]',line))el.onclick=()=>visit(s,k,items[index+Number(el.dataset.ctStep)]);
    for(const pick of $$('[data-ct-paper]',line)){
      pick.onchange=()=>{
        const r=items[+pick.value],second=+pick.dataset.ctPaper===1;
        if(!visit(s,k,second?left:r,second?r:right))pick.value=String(items.indexOf(second?right:left));
      };
    }
    $('[data-ct-pair]',line).onclick=()=>visit(s,k,left,right?null:items[index+1]||items[0]);
    const keep=$('[data-ct-keep]',line);
    if(keep)keep.onclick=()=>{s.owned=null;keep.remove();toast('已保留当前标签');};
    $('[data-ct-close]',line).onclick=()=>{active=null;line.remove();};
  }
  document.addEventListener('keydown',e=>{
    if(!active||!modal.open||e.key!=='F8'||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||$('dialog[open]:not(#modal),:popover-open'))return;
    const btn=$('.ct-bar [data-ct-step="'+(e.shiftKey?-1:1)+'"]',modal);
    if(btn){e.preventDefault();if(!e.repeat)btn.click();}
  },true);
  document.getElementById('modal').addEventListener('close',()=>{active=null;});
  return {start,resume};
})();
