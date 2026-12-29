'use strict';
// The selection, metadata editor, and report builder stay inside one modal.
function citations(ids){return paperOutput(ids,false);}
function meetingDeck(ids){return paperOutput(ids,true);}

async function paperOutput(ids,report){
  const articles=Array.from(new Set(ids.map(Number))).map(record).filter(Boolean);
  if(!articles.length){toast('当前列表中没有可导出的文献');return;}
  const selected=new Set(articles.map(r=>r.id));
  const formats={nature:'Nature',vancouver:'Vancouver',gb:'GB/T 7714',short:'PPT 简短引用',bibtex:'BibTeX',ris:'RIS'};
  const labels={title:'题名',authors:'作者',journal:'期刊',abbreviation:'期刊缩写',year:'年份',volume:'卷',issue:'期',pages:'页码或文章号',doi:'DOI',pmid:'PMID'};
  const epoch=state.epoch;
  const request=(op,data,blob=false)=>api('publications/'+op,{epoch,...data},blob);
  const extension=fmt=>({bibtex:'bib',ris:'ris'})[fmt]||'txt';
  let current=articles[0].id, filter='', serial=0, timer;
  const all=articles.map(r=>r.id);
  const meta=new Map(), materials=new Map();
  for(const r of articles)materials.set(r.id,{id:r.id,version:r.version,
    fields:notes.filter(k=>r[k]),images:r.images.map((_,i)=>i),discussion:''});
  dialog(report?'组会汇报素材':'参考文献导出',`<div class="pub-builder">
    <section class="pub-chooser">
      <input id="pub-find" type="search" placeholder="按编号、题名或别名查找">
      <div class="pub-tools-line"><label><input type="checkbox" id="pub-all" checked>全选匹配</label><span id="pub-count"></span></div>
      <div id="pub-picker" role="group" aria-label="勾选文献"></div>
    </section>
    <section class="pub-compose">
      ${report?'':`<div class="pub-head"><label for="citation-style">引文格式</label><select id="citation-style">${Object.entries(formats).map(([k,label])=>`<option value="${k}">${label}</option>`).join('')}</select></div>`}
      <div id="pub-focus"></div>
    </section></div>
    <div class="error" hidden></div>
    <div class="pub-final"><small>${report?'每篇含题名页，仅勾选的栏目和截图进入后续幻灯片':'按左侧顺序导出。未勾选的文献不进入结果'}</small>
    <div class="actions">${report?'':`<button id="copy-refs">${icon('copy')}复制</button>`}
    <button class="primary" id="pub-export">${icon('export')}${report?'导出 PowerPoint':'导出文件'}</button></div></div>`,true);
  const root=$('.pub-builder',modal), chooser=$('#pub-picker',root), master=$('#pub-all',root);
  const pane=$('#pub-focus',root), exp=$('#pub-export',modal), copy=$('#copy-refs',modal);
  const fmt=$('#citation-style',root);
  const chosen=()=>all.filter(i=>selected.has(i));
  const matching=()=>articles.filter(r=>!filter||nameMatches(r,filter)||code(r.id).toLowerCase().includes(filter));
  const missing=v=>(fmt.value==='short'?['authors','journal','year']:['authors','journal','year','volume','pages']).filter(k=>!v[k].trim());
  function counts(){
    const list=matching(), n=list.filter(r=>selected.has(r.id)).length;
    master.checked=!!n&&n===list.length;master.indeterminate=!!n&&n<list.length;
    master.disabled=!list.length;
    $('#pub-count',root).textContent='已选 '+selected.size+' 篇';
    const selection=$('.pub-title [data-selected]',pane);
    if(selection)selection.textContent=selected.has(current)?'':' · 未选中';
    exp.disabled=!selected.size||(!report&&!meta.size);
    if(copy)copy.disabled=exp.disabled;
    if(fmt&&meta.size){
      const count=chosen().filter(id=>missing(meta.get(id).values).length).length;
      $('.pub-final small',modal).textContent=count?`已选中 ${count} 篇信息不全的文献，导出时将略过缺失字段`:'按左侧顺序输出，请在投稿前核对期刊格式';
    }
  }
  function drawPicker(){
    const pos=chooser.scrollTop;
    chooser.innerHTML=matching().map(r=>`<div class="pub-item ${current===r.id?'pub-active':''}">
      <input type="checkbox" data-include="${r.id}" aria-label="选择 ${code(r.id)}" ${selected.has(r.id)?'checked':''}>
      <button data-paper="${r.id}" title="${esc(r.title)}"><span>${code(r.id)}${hasDraft(r.id)?' · 有草稿':''}${!report&&meta.size&&missing(meta.get(r.id).values).length?' · 待补齐':''}</span>
      <b>${esc(r.alias||r.title)}</b></button></div>`).join('')||'<div class="empty">未找到文献</div>';
    chooser.scrollTop=pos;counts();
  }
  $('#pub-find',root).oninput=e=>{filter=e.target.value.trim().toLowerCase();drawPicker();};
  master.onchange=()=>{for(const r of matching())master.checked?selected.add(r.id):selected.delete(r.id);drawPicker();};
  chooser.onchange=e=>{
    if(e.target.dataset.include){
      const id=+e.target.dataset.include;
      e.target.checked?selected.add(id):selected.delete(id);
      counts();
    }
  };
  chooser.onclick=e=>{
    const b=e.target.closest('[data-paper]');
    if(!b)return;
    current=+b.dataset.paper;
    drawPicker();focusEditor();
  };
  function focusEditor(){
    pane.scrollTop=0;
    const r=record(current);
    const head=`<div class="pub-title"><small>${code(r.id)}<span data-selected>${!selected.has(r.id)?' · 未选中':''}</span>${hasDraft(r.id)?' · 仅使用已保存的正式记录':''}</small><h3>${esc(r.title)}</h3></div>`;
    if(report){
      const m=materials.get(current);
      pane.innerHTML=head+`<div class="pub-subhead">笔记栏目</div>${notes.filter(k=>r[k]).map(k=>`<label class="pub-field">
        <input type="checkbox" data-section="${k}" ${m.fields.includes(k)?'checked':''}>
        <span><strong>${fields[k]}</strong><small>${esc(r[k])}</small></span></label>`).join('')||'<small>尚未保存文字笔记，可继续选择截图或填写讨论问题。</small>'}
        ${r.images.length?`<div class="pub-subhead">截图素材</div><div class="pub-pics">${r.images.map((im,i)=>`<label>
          <img loading="lazy" alt="笔记截图 ${i+1}" src="/api/images/${esc(im.sha)}">
          <span><input type="checkbox" data-pic="${i}" ${m.images.includes(i)?'checked':''}>${esc(fields[im.field]||'截图')}${im.page?' · 第 '+Number(im.page)+' 页':''}</span>
          </label>`).join('')}</div>`:''}
        <label class="pub-discuss">讨论问题 <small>本次导出可选</small><textarea rows="2" placeholder="留空则不生成讨论页">${esc(m.discussion)}</textarea></label>`;
      pane.onchange=()=>{
        m.fields=$$('[data-section]:checked',pane).map(v=>v.dataset.section);
        m.images=$$('[data-pic]:checked',pane).map(v=>+v.dataset.pic);
      };
      $('textarea',pane).oninput=e=>m.discussion=e.target.value;
      return;
    }
    const ref=meta.get(r.id);
    if(!ref){pane.innerHTML='<p class="empty">正在读取本机书目…</p>';return;}
    pane.innerHTML=head+`<div class="pub-preview" id="citation-preview"></div><div class="pub-missing"></div>
      <details class="pub-edit"><summary>核对与补充书目</summary>
      <div class="pub-inputs">${Object.entries(labels).map(([key,name])=>`<label class="pub-key-${key}">${name}
        ${['authors','title'].includes(key)?`<textarea data-key="${key}" rows="2" placeholder="${key==='authors'?'姓在前、名缩写在后，多位作者用逗号分隔，如 Yang J, Wu Y':''}">${esc(ref.values[key])}</textarea>`:`<input data-key="${key}" value="${esc(ref.values[key])}">`}</label>`).join('')}</div>
      <small>默认仅用于本次导出。保存校对后会用于后续引用和汇报，不改变正式笔记。</small>
      <div class="actions"><button id="reset-citation" class="plain">恢复原书目</button><button id="save-citation">保存校对</button></div></details>`;
    $$('[data-key]',pane).forEach(input=>input.oninput=()=>{
      ref.values[input.dataset.key]=input.value;
      $('#save-citation',pane).textContent='保存校对';preview();counts();
    });
    $('#reset-citation',pane).onclick=()=>{ref.values={...ref.base};focusEditor();$('.pub-edit',pane).open=true;drawPicker();};
    $('#save-citation',pane).onclick=async e=>{
      const button=e.currentTarget;
      button.disabled=true;
      try{
        const sent=JSON.stringify(ref.values);
        const updated=await request('edit',{id:ref.id,rev:ref.rev,values:ref.values});
        ref.rev=updated.rev;
        if(sent===JSON.stringify(ref.values))button.textContent='已保存';
        if(root.isConnected&&modal.open)drawPicker();
      }finally{button.disabled=false;}
    };
    preview();
  }
  function preview(){
    const row=meta.get(current);
    if(!row)return;
    const seq=++serial, out=$('#citation-preview',pane);
    const gaps=missing(row.values).map(k=>labels[k]);
    $('.pub-missing',pane).textContent=gaps.length?'待补齐　'+gaps.join('、'):'';
    clearTimeout(timer);
    timer=setTimeout(async()=>{
      if(!root.isConnected||!modal.open)return;
      try{
        const formatted=await request('format',{items:[row],style:fmt.value});
        if(seq===serial)out.textContent=formatted.text.trim();
      }catch(e){if(seq===serial)out.textContent=e.message;}
    },150);
  }
  if(fmt)fmt.onchange=()=>{preview();drawPicker();};
  function save(blob,name){
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  async function output(clipboard){
    const button=clipboard?copy:exp;
    const prior=button.innerHTML;
    button.disabled=true;button.textContent='正在生成…';
    const ids=chosen();
    try{
      if(report){
        const blob=await request('deck',{items:ids.map(id=>materials.get(id))},true);
        save(blob,'组会文献汇报-'+state.today+'.pptx');
      }else{
        const style=fmt.value;
        const result=await request('format',{items:ids.map(id=>({id,values:meta.get(id).values})),style});
        if(clipboard)await navigator.clipboard.writeText(result.text.trimEnd());
        else save(new Blob([result.text],{type:'text/plain;charset=utf-8'}),'参考文献-'+state.today+'.'+extension(style));
      }
      if(button.isConnected){
        button.textContent=clipboard?'已复制 '+ids.length+' 条':'已导出';
        setTimeout(()=>{button.innerHTML=prior;if(root.isConnected)counts();},1600);
      }
    }catch(e){button.innerHTML=prior;button.disabled=false;showError(e);}
  }
  exp.onclick=()=>output(false);
  if(copy)copy.onclick=()=>output(true);
  drawPicker();focusEditor();
  if(!report){
    const list=await request('list',{ids:all});
    if(!root.isConnected||!modal.open)return;
    for(const item of list)meta.set(item.id,item);
    drawPicker();focusEditor();
  }
}
