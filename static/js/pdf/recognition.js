'use strict';
const LocalText=(()=>{
  function open(src,blob=null){
    const epoch=state.epoch;
    const whole=src.digest&&!blob;
    const box=document.createElement('dialog');
    box.className='ocr-box';
    const form=$('#desk-editor form');
    const comparison=modal.open&&src.digest&&$('.pair-notes textarea',modal);
    const addTo=modal.open&&modal.classList.contains('desk')&&form&&src.id===form.paperId;
    box.innerHTML=`<header><h2>本地文字识别 <small>${src.page?'第 '+Number(src.page)+' 页'+(blob?' · 选区':''):'笔记图片'}</small></h2>
       <button class="plain" aria-label="关闭">${icon('close')}</button></header>
      <div class="ocr-caption">${icon('scan')}<span>正在本机识别…</span></div>
      <textarea rows="10" aria-label="识别结果" spellcheck="false" disabled placeholder="在这里核对识别结果"></textarea>
      <div class="ocr-note">请核对缩写、上下标和数字。${whole?'保存后可以用 Ctrl + K 检索本页文字。':''}原文件保持不变。</div>
      <div class="actions">${whole?'<button data-batch>批量识字</button>':''}<button data-again class="plain">重新识别</button>
      <button data-copy>${icon('copy')}复制文字</button>
      ${addTo?`<select aria-label="摘录到笔记"><option value="">摘录到…</option>${notes.map(k=>`<option value="${k}">${fields[k]}</option>`).join('')}</select>`:''}
      ${comparison?'<button data-compare>摘录到对比笔记</button>':''}
      ${whole?'<button class="primary" data-save>保存到全文检索</button>':''}</div>`;
    document.body.append(box);box.showModal();
    const field=$('textarea',box),message=$('.ocr-caption span',box);
    let changed='',cached='',busy=false;
    const again=$('[data-again]',box),copy=$('[data-copy]',box),save=$('[data-save]',box);
    function status(v){
      busy=v;field.disabled=v;again.disabled=v;copy.disabled=v||!field.value.trim();
      if(save)save.disabled=v||!field.value.trim();
      if(addTo)$('select',box).disabled=copy.disabled;
      if(comparison)$('[data-compare]',box).disabled=copy.disabled;
    }
    async function run(force=false){
      if(force&&field.value!==cached&&!await ask('重新识别当前内容？','尚未保存的校对会被替换。','重新识别'))return;
      status(true);message.textContent='正在本机识别…';
      const payload=blob?new FormData():{epoch,digest:src.digest,page:src.page,sha:src.sha,again:force};
      if(blob){payload.append('epoch',epoch);payload.append('image',blob,'crop.png');}
      try{
        const res=await api('recognize',payload);
        field.value=cached=res.text;changed=res.changed||'';
        message.textContent=res.saved?'已载入本地校对文字':res.text?'识别完成 · '+res.language:'未检测到文字，可尝试框选后识别';
      }catch(err){message.textContent=err.message;}
      finally{status(false);}
    }
    async function finish(){
      if(busy&&field.value!==cached)return;
      if(!busy&&field.value!==cached&&!await ask('关闭文字识别？','未保存的校对将丢失。','关闭'))return;
      box.close();
    }
    $('header button',box).onclick=finish;
    box.oncancel=e=>{e.preventDefault();finish();};
    box.onclose=()=>box.remove();
    field.oninput=()=>status(false);
    if(whole)$('[data-batch]',box).onclick=()=>ReadingPlus.batch(src);
    again.onclick=()=>run(true);
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(field.value);message.textContent='文字已复制';}
      catch{field.select();message.textContent='请按 Ctrl + C 复制';}
    };
    if(save)save.onclick=async()=>{
      status(true);
      try{
        const res=await api('recognize',{epoch,digest:src.digest,page:src.page,save:true,text:field.value,changed});
        changed=res.changed;cached=field.value;message.textContent='已保存，可在全库搜索中查找';
      }catch(e){message.textContent=e.message;}
      finally{status(false);}
    };
    function extract(input){
      $('#desk-editor')?.showReadingNotes?.();
      input.value+=(input.value?'\n\n':'')+field.value.trim()+' 〔'+code(src.fileId)+' · '+src.kind+' · 第 '+src.page+' 页'+PageAtlas.suffix(src.digest,src.page)+'〕';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      box.close();
      if(modal.classList.contains('focus-paper'))$('[data-focus-paper]',modal).click();
      (input.richRoot||input).scrollIntoView({block:'center'});
    }
    if(addTo)$('select',box).onchange=e=>{
      const k=e.target.value;
      if(notes.includes(k)&&!form.busy&&!form.inert)extract(form.elements[k]);
    };
    if(comparison)$('[data-compare]',box).onclick=()=>{
      if(comparison.disabled){message.textContent='对比笔记正在载入，请稍后再试';return;}
      $('.pair-notes',modal).open=true;
      extract(comparison);
    };
    run();
  }
  return {open};
})();
