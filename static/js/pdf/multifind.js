'use strict';
// Each pane keeps a private set. Phrases stay intact, including Chinese and spaces.
const MultiFind=(()=>{
  const limit=6;
  function bind(find,input,fold,refresh,go){
    input.insertAdjacentHTML('afterend','<button type="button" class="plain" data-mf-add aria-label="添加关键词" title="保留此词，继续添加 · Alt + Enter">＋</button>');
    find.insertAdjacentHTML('beforeend','<div class="mf-row" hidden><div class="mf-terms"></div><button type="button" class="plain" data-mf-clear>清空</button></div>');
    const plus=$('[data-mf-add]',find),row=$('.mf-row',find),list=$('.mf-terms',row);
    let pinned=[],literal=true,options={};
    input.placeholder='搜索全文 · 多词用分号隔开';
    input.title='短语可含空格。用分号分隔，或按 Alt + Enter 保留关键词，最多 6 个。';
    function read(){
      const terms=[...pinned];
      const labels=literal?[input.value]:input.value.split(/[;；]/u);
      for(const value of labels){
        const label=value.trim(),key=options.case?label:fold(label);
        if(!key||terms.some(t=>t.key===key))continue;
        const color=Array.from({length:limit},(_,i)=>i).find(i=>terms.every(t=>t.color!==i));
        terms.push({label,key,color,options,literal});
      }
      return terms;
    }
    function reset(){
      pinned=[];literal=true;options={};input.readOnly=false;row.hidden=true;
      list.replaceChildren();input.placeholder='搜索全文 · 多词用分号隔开';
    }
    function keep(terms){
      if(terms.length>limit){toast('最多同时高亮 6 个关键词，请删去多余的词');return;}
      if(!terms.length)options={};
      pinned=terms;input.value='';literal=false;
      input.readOnly=pinned.length===limit;
      input.placeholder=input.readOnly?'已添加 6 个词':pinned.length?'继续输入关键词':'搜索全文 · 多词用分号隔开';
      refresh('stay');input.focus();
    }
    function add(){
      if(!fold(input.value)){input.focus();toast(input.readOnly?'已添加 6 个词，请先移除一个':'输入关键词后，点 ＋ 保留并继续添加');return;}
      keep(read());
    }
    plus.onclick=add;
    $('[data-mf-clear]',row).onclick=()=>keep([]);
    function render(terms){
      list.replaceChildren();
      row.hidden=!pinned.length&&terms.length<2;
      if(row.hidden)return;
      for(const term of terms){
        const chip=document.createElement('div');
        chip.className='mf-chip';chip.dataset.mfColor=term.color;
        chip.innerHTML='<button type="button" class="plain" data-mf-next><span></span><b class="mf-count">0</b></button><button type="button" class="plain" data-mf-remove>×</button>';
        const next=$('[data-mf-next]',chip),remove=$('[data-mf-remove]',chip);
        next.title=term.label+' · 点击到下一处，Shift + 点击到上一处';
        $('span',chip).textContent=term.label;
        remove.title=remove.ariaLabel='移除「'+term.label+'」';
        next.onclick=e=>go(term,e.shiftKey?-1:1);
        remove.onclick=()=>keep(terms.filter(t=>t!==term));
        list.append(chip);term.chip=chip;
      }
    }
    function update(terms,current){
      if(row.hidden)return;
      for(const t of terms){
        if(!t.chip)continue;
        const count=$('.mf-count',t.chip);
        if(count.textContent!==String(t.count))count.textContent=t.count;
        const b=$('[data-mf-next]',t.chip);
        b.disabled=!t.count;
        t.chip.classList.toggle('mf-current',current===t);
      }
    }
    function query(){
      const terms=read();
      if(terms.length>limit)toast('最多同时高亮 6 个关键词，当前显示前 6 个');
      for(const term of terms)term.count=0;
      return terms.slice(0,limit);
    }
    function edited(e){
      // The annotation toolbar injects a literal quote with a synthetic input event.
      if(!e.isTrusted&&e.constructor===Event)reset();
      else literal=false;
    }
    function apply(labels,opts={}){
      reset();literal=false;options=opts;
      pinned=labels.map((label,color)=>({label,key:options.case?label:fold(label),color,options}));
      input.value='';input.readOnly=pinned.length===limit;
      input.placeholder=input.readOnly?'已添加 6 个词':'继续输入关键词';
    }
    return {query,add,render,update,edited,reset,apply,options:()=>options,labels:()=>read().map(t=>t.label),active:()=>!row.hidden};
  }

  function page(text,raw,n,terms,fold){
    const hits=[],opts=terms[0]?.options||{};
    if(!text||!terms.length)return hits;
    let snippet,map;
    let value=opts.case?raw.normalize('NFKC').replace(/[\s\u00ad\u200b\ufeff]/gu,'').replace(/[‐‑–—−]/gu,'-'):text;
    if(opts.hyphens&&value.includes('-')){
      map=[];
      for(let i=0;i<value.length;i++)if(value[i]!=='-')map.push(i);
      value=value.replaceAll('-','');
    }
    function matches(label,literal){
      const rows=[];
      for(const part of literal?[label]:label.split('|')){
        const v=part.trim(),abbr=/^[A-Z][A-Z0-9]{1,9}$/.test(v);
        let key=opts.case?v.normalize('NFKC').replace(/[\s\u00ad\u200b\ufeff]/gu,'').replace(/[‐‑–—−]/gu,'-'):fold(v);
        if(opts.hyphens)key=key.replaceAll('-','');
        if(!key)continue;
        let pos=0;
        while((pos=value.indexOf(key,pos))!==-1){
          const offset=map?map[pos]:pos,end=map?map[pos+key.length-1]+1:pos+key.length,len=end-offset;
          pos++;
          if(abbr||opts.whole){
            snippet||=FocusUI.textMap(raw,fold);
            const [left,match,right]=snippet(offset,len);
            if(/[a-z0-9]$/i.test(left)||/^[a-z0-9]/i.test(right))continue;
            if(abbr&&/\s/.test(match)&&!/[‐‑–—−-]/.test(match))continue;
          }
          rows.push({offset,len});
          pos+=key.length-1;
        }
      }
      if(!literal&&label.includes('|')){
        let end=0;
        return rows.sort((a,b)=>a.offset-b.offset||b.len-a.len).filter(row=>{
          if(row.offset<end)return false;
          end=row.offset+row.len;return true;
        });
      }
      return rows;
    }
    if(opts.exclude?.some(v=>matches(v).length))return [];
    const groups=terms.map(term=>matches(term.label,term.literal));
    if(opts.all&&groups.some(rows=>!rows.length))return [];
    for(const [i,term] of terms.entries()){
      for(const {offset,len} of groups[i]){
        hits.push({n,offset,len,term,y:offset/text.length,context:()=>{
          snippet||=FocusUI.textMap(raw,fold);
          return snippet(offset,len);
        }});
        term.count++;
      }
    }
    if(terms.length>1)hits.sort((a,b)=>a.offset-b.offset||b.len-a.len);
    return hits;
  }
  return {bind,page};
})();
