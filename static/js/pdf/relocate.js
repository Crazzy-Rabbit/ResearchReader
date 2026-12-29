'use strict';
const Relocate=(()=>{
  async function open(id,digest='',target=0){
    const epoch=state.epoch;
    const box=TempStack.panel('迁移批注',`<div class="rp-editions"><label>原版<select data-from></select></label><button title="交换方向" data-swap>⇄</button>
      <label>目标版<select data-to></select></label><button data-preview>匹配原文</button></div>
      <p role="status">正在读取版本…</p><div class="rp-review" hidden><div class="rp-marks"></div><div class="rp-paper"></div></div>
      <footer><small>仅复制所选批注，保留原版和笔记。</small><button data-commit class="primary" disabled>确认迁移</button></footer>`);
    box.classList.add('rp-dialog','rp-move');
    const el=q=>$(q,box),from=el('[data-from]'),to=el('[data-to]'),preview=el('[data-preview]'),commit=el('[data-commit]'),
      msg=el('[role=status]'),list=el('.rp-marks'),viewer=el('.rp-paper'),review=el('.rp-review');
    const docs=state.records.flatMap(r=>[r,...r.files.filter(f=>f.kind==='其他版本')].filter(f=>f.digest).map(f=>({r,f})));
    const name=o=>code(o.r.id)+' · '+(o.r.alias||o.r.title)+' · '+(o.f===o.r?'正文':o.f.edition_name||o.f.pdf);
    const find=n=>docs.find(o=>o.f.id===+n);
    let a,b,rows=[],serial=0,idx=0,groups,counts;
    function busy(on){for(const c of [from,to,preview,el('[data-swap]')])c.disabled=on;}
    const send=(op,body={})=>api('relocate',{op,epoch,src:a.f.id,dst:b.f.id,...body});
    busy(true);
    if(docs.length<2){msg.textContent='请先添加另一个版本的 PDF。';return;}
    try{({groups,counts}=await api('versions',{op:'pairs',epoch}));}
    catch(e){msg.textContent=e.message;return;}
    const count=o=>counts[o.f.digest]||0;
    docs.sort((a,b)=>count(b)-count(a));
    const related=o=>o.r===a.r||groups.some(g=>g.includes(a.r.id)&&g.includes(o.r.id));
    const option=o=>`<option value="${o.f.id}">${esc(name(o))} · ${count(o)} 条</option>`;
    from.innerHTML=docs.map(option).join('');
    from.value=(docs.find(o=>o.f.digest===digest)||docs.find(o=>o.r.id===id)||docs[0]).f.id;
    function targets(next){
      a=find(from.value);
      const files=docs.filter(o=>o.f.digest!==a.f.digest).sort((x,y)=>Number(related(y))-Number(related(x)));
      to.innerHTML='<option value="">选择目标版本…</option>'+files.map(option).join('');
      to.value=files.find(o=>o.f.id===next)?.f.id||files.find(related)?.f.id||'';
      reset();
    }
    function reset(){
      serial++;rows=[];review.hidden=true;commit.disabled=true;commit.textContent='确认迁移';
      b=find(to.value);busy(false);preview.disabled=!b||!count(a);
      from.title=name(a);to.title=b?name(b):'选择目标版本';
      msg.textContent=!count(a)?'该原版暂无批注，请更换来源。':!b?'选择正式版或其他版本，不会合并文献。':
        (related(b)?'同组版本。':'独立文献，请核对是否属于同一研究。')+' 匹配原文后逐条选择，确认前不会写入。';
    }
    from.onchange=()=>targets();to.onchange=reset;
    el('[data-swap]').onclick=()=>{if(b){const old=a.f.id;from.value=b.f.id;targets(old);}};
    targets(target);
    const picked=()=>rows.filter(m=>m.checked);
    function countUp(){
      commit.disabled=!picked().length;
      commit.textContent='确认迁移'+(picked().length?' · '+picked().length:'');
      msg.textContent=`共 ${rows.length} 条 · ${rows.filter(x=>x.hits.length===1&&x.hits[0].exact&&!x.manual).length} 条原句唯一匹配 · 请核对改写和重复段落。`;
    }
    function label(m){return m.reason|| (m.manual?'手动定位':m.hits.length>1?'多处匹配':m.hits[0].exact?'原句匹配':'改写候选');}
    function draw(){
      list.innerHTML=rows.map((m,i)=>`<button data-mark-row="${i}" aria-pressed="${i===idx}"><small>${m.checked?'✓ ':''}原版 p.${m.page} · ${esc(label(m))}</small>
        <span>${esc(m.quote||'手绘线')}</span>${m.note?`<small>${esc(m.note)}</small>`:''}</button>`).join('');
      countUp();
    }
    async function image(host,o,page,rects,turn){
      try{
        const result=await api('evidence-page',{epoch,paper:o.r.id,digest:o.f.digest,page});
        if(turn!==serial||!host.isConnected)return;
        host.innerHTML=`<div class="v-raster"><img alt="原文第 ${page} 页" src="data:image/jpeg;base64,${result.jpg}">
          ${rects.map(([x,y,u,v])=>`<i style="left:${100*x}%;top:${100*y}%;width:${100*(u-x)}%;height:${100*(v-y)}%"></i>`).join('')}</div>`;
        await $('img',host).decode();
        if(turn===serial)host.scrollTop=rects[0][1]*host.scrollHeight-host.clientHeight*.28;
      }catch{host.textContent='无法预览，请先核对 PDF。';}
    }
    function focus(i){
      const m=rows[idx=i],h=m.hits[m.hit],turn=++serial;
      draw();
      viewer.innerHTML=`<div class="rp-row"><b>原版 p.${m.page}</b> → ${h?`<select aria-label="选择目标位置" data-position>${m.hits.map((x,j)=>`<option value="${j}" ${j===m.hit?'selected':''}>${j+1} · 目标 p.${x.page} · ${x.exact?'原句':x.score+'% 相似'}${x.duplicate?' · 已存在':''}</option>`).join('')}</select>`:'<small>'+esc(m.reason)+'</small>'}</div>
      <div class="rp-sheets"><div>原版…</div><div>${h?'目标版…':'未定位'}</div></div>
      <div class="rp-row"><small>${h?'目标原文　'+esc(h.quote):'没有可靠候选时，可输入目标 PDF 中的原句。'}</small></div>
      ${m.style==='line'?'':`<form class="rp-row"><input aria-label="目标版原句" placeholder="输入目标版原句，手动查找…" required maxlength="1500"><button>查找</button></form>`}
      <label class="rp-tick"><input type="checkbox" data-tick ${m.checked?'checked':''} ${!h||h.duplicate?'disabled':''}> ${h?.duplicate?'目标已存在该批注':'已核对，复制到这个位置'}</label>`;
      const [left,right]=$$('.rp-sheets>div',viewer);
      image(left,a,m.page,m.original,turn);
      if(h){
        image(right,b,h.page,h.rects,turn);
        el('[data-position]').onchange=e=>{m.hit=+e.target.value;m.checked=false;focus(i);};
        el('[data-tick]').onchange=e=>{m.checked=e.target.checked;draw();};
      }
      const form=$('form',viewer);
      if(form)form.onsubmit=async e=>{
        e.preventDefault();form.inert=true;
        try{
          const data=await send('preview',{mark:m.id,phrase:$('input',form).value});
          if(turn!==serial)return;
          if(!data.items[0]?.hits.length){msg.textContent='未找到目标原句。请缩短查找内容后重试。';return;}
          rows[i]={...data.items[0],token:data.token,hit:0,manual:true};focus(i);
        }catch(err){msg.textContent=err.message;}finally{form.inert=false;}
      };
    }
    list.onclick=e=>{const b=e.target.closest('[data-mark-row]');if(b)focus(+b.dataset.markRow);};
    preview.onclick=async()=>{
      busy(true);commit.disabled=true;review.hidden=true;msg.textContent='正在本机核对文字和页内位置…';
      try{
        const data=await send('preview');
        if(!box.open)return;
        rows=data.items.map(m=>({...m,token:data.token,hit:0}));
        if(!rows.length){msg.textContent='没有可迁移的批注。';return;}
        review.hidden=false;focus(0);
      }catch(e){msg.textContent=e.message;}finally{busy(false);}
    };
    commit.onclick=async()=>{
      const choices=picked().map(({token,id,hit})=>({token,id,hit}));
      if(!choices.length||!await ask('确认复制 '+choices.length+' 条批注？',name(a)+' → '+name(b)+'。只复制选定位置，原版保留。','确认复制'))return;
      box.inert=true;box.oncancel=e=>e.preventDefault();
      try{
        const res=await send('apply',{choices,confirm:true});
        box.close();toast(`已迁移 ${res.added} 条，跳过 ${choices.length-res.added} 条重复批注`);
        LinkDesk.reload();
        const workspace=$('.workspace',modal);
        if(workspace){
          const rows=await api('annotations/'+b.r.id);
          workspace.dispatchEvent(new CustomEvent('annotationchange',{detail:{paper:b.r.id,rows}}));
        }
      }catch(e){msg.textContent=e.message;}finally{box.inert=false;box.oncancel=null;}
    };
  }
  return {open};
})();
