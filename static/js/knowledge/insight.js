'use strict';
const Insight=(()=>{
  const name=r=>r.alias||r.title;
  const links=x=>x.sources.map(o=>{
    const r=record(o.paper);
    if(!r)return '<small>来源已移入回收站</small>';
    const f=[r,...r.files].find(f=>f.digest===o.digest);
    if(!f||!o.page)return `<button class="plain" data-record="${r.id}">${code(r.id)} · 文献详情</button>`;
    return `<button class="plain" data-origin-ref="${r.id}" data-digest="${esc(o.digest)}" data-page="${o.page}">${icon('read')}${code(r.id)} · ${esc(f.kind||'正文')} 第 ${o.page} 页 ↗</button>`;
  }).join('');
  function explain(x){
    return `<section class="in-summary"><div><small>${esc(x.origin)} · ${esc(x.added.slice(0,10))}</small>${links(x)}</div>
      ${x.body?`<details ${x.origin==='Codex'?'open':''}><summary>${x.origin==='Codex'?'补充解读':'查看本地原文片段'}</summary><div class="dp-text">${x.origin==='Codex'?Depth.math(x.body):esc(x.body)}</div></details>`:''}</section>`;
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-origin-ref]');
    if(b)openDesk(+b.dataset.originRef,{digest:b.dataset.digest,page:+b.dataset.page});
  });
  function skill(kind){
    const method=kind==='method';
    const cmd=method?'$reader-method 帮我总结 L199 的 SMR 模型、原理和假设，存入科研方法库。':'$reader-knowledge 把这次关于 L199 的讨论整理成知识摘录，关联原文。';
    dialog(method?'科研方法库 · 总结入库':'知识摘录 · 总结入库',`<div class="in-guide"><p>在 Codex 中提出总结要求，可直接指定下面的 Skill。完成后重新进入本页，即可看到已保存的内容。</p>
      <div>${esc(cmd)}</div><button id="copy-skill">${icon('copy')}复制示例</button>
      <p>文献编号可替换。${method?'同名方法的新解读作为补充保存，不覆盖原卡。':'摘录单独保存，不改变已读状态或个人笔记。'} 请使用公开论文信息或在对话中主动提供的内容。程序不会向 Codex 发送 PDF 或私人笔记。</p></div>`);
    $('#copy-skill').onclick=async e=>{const btn=e.currentTarget;await navigator.clipboard.writeText(cmd);btn.textContent='已复制';};
  }
  async function relationships(r){
    const host=$('#paper-relations',modal);
    if(!host)return;
    const url='relationships/'+r.id,epoch=state.epoch;
    let stateRel=await api(url);
    function paint(){
      if(!host.isConnected)return;
      host.innerHTML=`<div class="in-rel-head"><b>关联阅读</b><button type="button" class="plain" data-rel-new>${icon('plus')}关联文献</button></div>
        ${stateRel.items.map(x=>{
          const other=record(x.a===r.id?x.b:x.a);if(!other)return '';
          const directional=stateRel.kinds.indexOf(x.kind)<2;
          return `<div class="in-rel" data-relation="${x.id}"><small>${esc(x.kind)}${directional?'　'+code(x.a)+' → '+code(x.b):''}</small>
          <button class="plain" data-record="${other.id}">${code(other.id)} · ${esc(name(other))}</button>
          ${x.note?`<p>${esc(x.note)}</p>`:''}
          <footer>${r.pdf&&other.pdf?`<button class="plain" data-rel-pair="${other.id}">${icon('pair')}双篇对读</button>`:''}<button class="plain" data-rel-edit>编辑</button></footer></div>`;
        }).join('')}<div class="rel-form"></div>`;
      $('[data-rel-new]',host).onclick=()=>edit();
      for(const b of $$('[data-rel-pair]',host))b.onclick=()=>compareDesk(r.id,+b.dataset.relPair);
      for(const b of $$('[data-rel-edit]',host))b.onclick=()=>edit(stateRel.items.find(x=>x.id===+b.closest('[data-relation]').dataset.relation));
    }
    function edit(old){
      let chosen=old?record(old.a===r.id?old.b:old.a):null;
      const box=$('.rel-form',host);
      box.innerHTML=`<form id="relationship-form">
        <input type="search" autocomplete="off" placeholder="选择另一篇文献，输入标题、别名或编号" value="${chosen?esc(name(chosen)):''}">
        <div class="rel-options"></div>
        <div><select name="kind" aria-label="关联类型">${options(stateRel.kinds,old?.kind)}</select>
        <select name="reverse" aria-label="关联方向"><option value="">本文 → 所选文献</option><option value="1">所选文献 → 本文</option></select></div>
        <textarea rows="2" maxlength="3000" name="note" placeholder="说明两篇论文的联系（选填）">${esc(old?.note)}</textarea>
        <small class="error"></small><footer>${old?'<button class="plain red" type="button" data-rel-remove>解除关联</button>':''}<button type="button" data-rel-cancel>取消</button><button class="primary" type="submit">保存关联</button></footer></form>`;
      const form=$('form',box),input=$('input',form),opts=$('.rel-options',form),{reverse,kind,note}=form.elements;
      reverse.value=old?.b===r.id?'1':'';
      kind.onchange=()=>reverse.hidden=stateRel.kinds.indexOf(kind.value)>1;kind.onchange();
      input.oninput=()=>{
        chosen=null;
        const q=input.value.trim().toLowerCase();
        opts.innerHTML=state.records.filter(v=>v.id!==r.id&&[v.alias,v.title,code(v.id)].join(' ').toLowerCase().includes(q)).slice(0,8)
          .map(v=>`<button type="button" class="plain" data-rel-target="${v.id}">${code(v.id)}　${esc(name(v))}</button>`).join('')||'<small>未找到文献</small>';
      };
      opts.onclick=e=>{
        const b=e.target.closest('[data-rel-target]');if(!b)return;
        chosen=record(+b.dataset.relTarget);input.value=name(chosen);opts.replaceChildren();
      };
      $('[data-rel-cancel]',box).onclick=paint;
      async function save(deleting=false){
        const error=$('.error',form);
        if(!chosen&&!deleting){error.textContent='请从列表选择文献。';return;}
        form.inert=true;
        try{
          stateRel=await api(url,{id:old?.id,rev:old?.rev,kind:kind.value,other:chosen?.id,reverse:!!reverse.value,note:note.value,delete:deleting,epoch});
          paint();
        }catch(e){error.textContent=e.message;}finally{form.inert=false;}
      }
      if(old)$('[data-rel-remove]',box).onclick=async()=>{
        if(await ask('解除这两篇文献的关联？','原文、笔记和阅读记录均会保留。','解除关联',true))save(true);
      };
      form.onsubmit=e=>{e.preventDefault();save();};
      input.focus();input.select();box.scrollIntoView({block:'nearest'});
    }
    paint();
  }
  return {skill,relationships,explain,links};
})();
