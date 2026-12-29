'use strict';
const Consult=(()=>{
  function cite(refs){
    return refs.map(ref=>`<section><strong>${ref.number>0?'['+ref.number+']':'参考文献'}　${ref.matches.length?(ref.method==='DOI'?'本机 DOI 匹配':'本机题名候选'):'未匹配到本地记录'}</strong>
      <p>${esc(ref.text)}</p>${ref.matches.map(id=>{
        const r=record(id);if(!r)return '';
        const memo=notes.filter(k=>r[k]).map(k=>`<p><b>${fields[k]}</b>　${esc(r[k])}</p>`).join('');
        return `<div class="lk-local"><b>${esc(r.title)}</b><small>${esc(printJournal(r))} · ${r.read_date?'已读 '+esc(r.read_date):esc(r.status)}</small>
          ${memo?'<details><summary>我的笔记</summary>'+memo+'</details>':'<small>暂无已保存笔记</small>'}
          ${r.pdf?`<button data-cited="${id}" data-rp-pair>并排阅读</button>`:''} <button data-cited="${id}">${code(id)} · ${r.pdf?'打开文献':'查看记录'}</button></div>`;
      }).join('')}</section>`).join('');
  }
  async function term(word,source){
    const q=word.trim().replace(/\s+/g,' ');
    if(!q||q.length>120)return Lexicon.open(word,source);
    const box=TempStack.panel('术语速查','<div class="lk-head"><h3></h3><button data-word>编辑或收藏词条</button></div><div class="lk-scroll">正在查找本地原文…</div>');
    box.classList.add('lk-consult');
    $('h3',box).textContent=q;
    $('[data-word]',box).onclick=()=>{box.close();Lexicon.open(q,source);};
    const out=$('.lk-scroll',box);
    try{
      const terms=await api('lexicon'),t=terms.find(t=>[t.term,t.full].some(x=>x?.toLowerCase()===q.toLowerCase()));
      const r=await api('lexicon/occurrences',{term:t?.term||q,full:t?.full||'',epoch:state.epoch,digest:source.digest,consult:true});
      if(!box.open)return;
      const hits=[],here=r.items.find(x=>x.digest===source.digest),other=r.items.filter(x=>x!==here);
      const link=x=>`<button class="plain" data-hit="${hits.push(x)-1}"><b>${code(x.paper)} · ${x.page?'第 '+x.page+' 页':'阅读笔记'}　${esc(record(x.paper)?.alias||record(x.paper)?.title)}</b><span>${esc(x.context||x.text||x.before+x.word+x.after)}</span></button>`;
      const related=[...r.clips];
      const words=[q,t?.full].filter(Boolean);
      for(const p of state.records)for(const k of notes){
        const text=p[k]||'',start=words.map(w=>text.toLowerCase().indexOf(w.toLowerCase())).find(i=>i>=0);
        if(start!=null)related.push({paper:p.id,text:fields[k]+'　'+text.slice(Math.max(0,start-65),start+150)});
      }
      out.innerHTML=`${t?'<p>'+esc([t.full,t.meaning].filter(Boolean).join(' · '))+'</p>':''}
        <h4>${r.definition?'本文定义候选 · 原文':'本文首次出现'}</h4>
        ${r.definition||here?link(r.definition||here):'<small>未找到可检索原文</small>'}
        <h4>相关方法卡 · ${r.cards.length}</h4>
        ${r.cards.map(m=>`<button data-method-link="${m.id}">${esc(m.name)}</button>`).join('')}
        <h4>批注与笔记 · ${related.length}</h4>${related.map(link).join('')}
        <h4>其他 PDF · ${other.length}</h4>${other.map(link).join('')}`;
      out.onclick=e=>{
        const b=e.target.closest('button');if(!b)return;
        box.close();
        if(b.dataset.methodLink)return MethodDesk.showCard(+b.dataset.methodLink);
        const x=hits[+b.dataset.hit];if(!x.page)return detail(x.paper);
        openDesk(x.paper,{digest:x.digest,page:x.page,query:x.query||''});
      };
    }catch(e){out.textContent=e.message;}
  }
  return {cite,term};
})();
