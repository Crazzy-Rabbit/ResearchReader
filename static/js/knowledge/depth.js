'use strict';
const Depth=(()=>{
  const blocks=[
    ['模型与假设',['purpose','symbols','model','assumptions']],
    ['推导与推断',['estimation','derivation','testing']],
    ['数据与适用条件',['input','output','ld','overlap','heterogeneity','multi','individual']],
    ['模拟与比较',['simulation','comparison']],
    ['优势与局限',['strengths','limitations']],
    ['文献与软件',['references','software','path']]
  ];
  function math(raw){
    const str=String(raw||'').replace(/\n(?=\$\$)/g,'').replace(/(\$\$)\n/g,'$1');
    const re=/\$\$([\s\S]+?)\$\$|\$([^\n$]+)\$/g;
    let html='',off=0;
    for(const m of str.matchAll(re)){
      html+=esc(str.slice(off,m.index));off=m.index+m[0].length;
      try{html+=katex.renderToString(m[1]||m[2],{displayMode:!!m[1],throwOnError:true,trust:false,maxExpand:500,maxSize:10,strict:false});}
      catch{html+=esc(m[0]);}
    }
    return html+esc(str.slice(off));
  }
  function read(m,ref){
    const id=ref?.paper||m.papers.find(n=>record(n)?.pdf);
    if(!id||!record(id)?.pdf)return toast('关联的 PDF 已移除');
    openDesk(id,{...(ref||{}),solo:true,analysis:m.id});
  }
  function paint(host,m,labels,data,ctx){
    const all=data.anchors.filter(a=>a.card===m.id&&m.papers.includes(a.paper)&&[record(a.paper),...(record(a.paper)?.files||[])].some(f=>f?.digest===a.digest));
    const own=all.filter(a=>!ctx||a.paper===ctx.r.id);
    const designs=data.items.filter(x=>x.card===m.id&&!x.archived);
    const first=own.find(a=>a.part==='model')||own[0];
    const groups=blocks.map(([g,k])=>[g,[...k]]);
    groups[3][1].push(...Object.keys(m.fields).filter(k=>labels[k]&&k!=='status'&&!blocks.some(b=>b[1].includes(k))));
    const entry=k=>{
      const ref=own.find(a=>a.part===k);
      const content=m.fields[k];
      const value=k==='software'&&/^https?:\/\//i.test(content)?`<a href="${esc(content)}" target="_blank" rel="noreferrer">${esc(content)}</a>`:math(content);
      const bind=ctx&&!k.startsWith('sim_')&&!k.startsWith('axis_')&&!['power','error','software','path'].includes(k);
      return `<section class="dp-item">
        <div><b>${esc(labels[k]||k)}</b><span>
          ${ref?`<button class="plain dp-ref" data-dp-ref="${k}" title="${ref.manual?'手动定位':'按关键词匹配，需核对'}">${!ref.manual?'候选 · ':''}${record(ref.paper)?.digest===ref.digest?'正文':'附件'} p.${ref.page} ↗</button>`:''}
          ${bind?`<button class="plain dp-bind" data-dp-bind="${k}" title="保存左侧当前页和阅读位置" aria-label="关联${esc(labels[k])}到当前页">${ref?'改定位':'关联此页'}</button>`:''}
        </span></div><div class="dp-text">${value}</div>${k==='path'&&!ctx?'<button class="plain" data-dp-show>打开所在文件夹</button>':''}
      </section>`;
    };
    let extras='';
    if(designs.length)extras=`<details class="dp-section"><summary>模拟场景 · ${designs.length}</summary>${designs.map(x=>`<h4>${esc(x.fields.name)}${x.page?` <button class="plain dp-ref" data-dp-scene="${x.id}">p.${x.page} ↗</button>`:''}</h4>
      ${data.keys.filter(k=>k!=='name'&&x.fields[k]).map(k=>`<div class="dp-item"><b>${esc(data.columns[k])}</b><div class="dp-text">${math(x.fields[k])}</div></div>`).join('')}`).join('')}</details>`;
    host.innerHTML=`<div class="dp-row"><small>${esc(m.fields.status||'初步归档')}</small>
       ${!ctx&&m.papers.some(n=>record(n)?.pdf)?'<button class="primary" data-dp-read>与 PDF 并排</button>':''}
       <button class="plain" data-dp-toggle>全部展开</button></div>
      ${groups.map(([title,keys],i)=>{
        const filled=keys.filter(k=>m.fields[k]);
        if(!filled.length)return '';
        return `<details class="dp-section" ${i===0?'open':''}><summary>${title}</summary>${filled.map(entry).join('')}</details>`;
      }).join('')}${extras}`;
    const toggle=$('[data-dp-toggle]',host);
    toggle.onclick=()=>{
      const el=$$('details',host),open=el.some(x=>!x.open);
      for(const x of el)x.open=open;
      toggle.textContent=open?'全部收起':'全部展开';
    };
    if($('[data-dp-read]',host))$('[data-dp-read]',host).onclick=()=>read(m,first);
    const goRef=ref=>{
      if(ctx&&ref.paper===ctx.r.id)ctx.container.jumpSource(ref);
      else read(m,ref);
    };
    for(const b of $$('[data-dp-ref]',host))b.onclick=()=>goRef(own.find(a=>a.part===b.dataset.dpRef));
    for(const b of $$('[data-dp-scene]',host))b.onclick=()=>{
      const {paper,page,digest}=designs.find(x=>x.id===+b.dataset.dpScene);goRef({paper,page,digest});
    };
    for(const b of $$('[data-dp-bind]',host))b.onclick=async()=>{
      const pos=ctx.reader.snapshot?.(),part=b.dataset.dpBind;
      if(!pos?.page)return toast('请等待 PDF 加载完成');
      const last=data.anchors.find(a=>a.card===m.id&&a.part===part);
      if(last&&!await ask('替换当前定位？',`将「${labels[part]}」关联到左侧 PDF 第 ${pos.page} 页。`,'替换'))return;
      if(!host.isConnected)return;
      const open=$$('details',host).map(x=>x.open);
      const anchor=await api('simlab',{op:'pin',epoch:state.epoch,card:m.id,part,paper:ctx.r.id,digest:pos.digest,page:pos.page,dy:pos.dy,rev:last?.rev||0});
      data.anchors=data.anchors.filter(x=>x.card!==m.id||x.part!==part).concat(anchor);
      paint(host,m,labels,data,ctx);
      $$('details',host).forEach((x,i)=>x.open=open[i]);toast('已关联到当前阅读位置');
    };
  }
  async function card(host,m,labels,reveal){
    paint(host,m,labels,{items:[],anchors:[]});
    const data=await api('simlab');
    if(!host.isConnected)return;
    const flags=$$('details',host).map(d=>d.open);
    paint(host,m,labels,data);
    $$('details',host).forEach((d,i)=>{if(i<flags.length)d.open=flags[i];});
    if($('[data-dp-show]',host))$('[data-dp-show]',host).onclick=reveal;
  }
  async function side(area,r,reader,container){
    if(area.childElementCount)return;
    area.innerHTML='<p class="muted">正在读取关联方法…</p>';
    try{
      const [methods,data,links]=await Promise.all([api('methods'),api('simlab'),api('reading-summaries')]);
      if(!area.isConnected)return;
      const papers=methods.items.filter(m=>m.papers.includes(r.id)&&!m.archived);
      if(!papers.length){
        area.innerHTML=`<div class="mb-empty"><b>这篇文献还没有关联方法</b><p>新建方法卡，或在科研方法库编辑已有卡片，关联 ${code(r.id)}。</p><button data-new-method="${r.id}">新建方法卡</button></div>`;return;
      }
      area.innerHTML=`<select aria-label="选择方法解析">${papers.map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select><div class="depth-card"></div><div class="dp-add"></div>`;
      const select=$('select',area);
      if(papers.some(m=>m.id===+area.dataset.card))select.value=area.dataset.card;
      select.onchange=()=>{
        area.dataset.card=select.value;area.scrollTop=0;
        const m=papers.find(m=>m.id===+select.value);
        paint($('.depth-card',area),m,{...methods.criteria,...methods.simulation,...Object.fromEntries(methods.axes.filter(a=>!a.hidden).map(a=>[a.key,a.label]))},data,{r,reader,container});
        $('.dp-add',area).innerHTML=links.filter(x=>x.card===m.id&&x.origin==='Codex').map(x=>`<details class="dp-section"><summary>补充解读 · ${esc(x.added.slice(0,10))}</summary><div class="dp-text">${math(x.body)}</div></details>`).join('');
        if(area.restoreSection){
          const {flags,top}=area.restoreSection;delete area.restoreSection;
          $$('details',area).forEach((node,i)=>{if(i<flags.length)node.open=flags[i];});
          area.scrollTop=top;
        }
      };select.onchange();
    }catch{area.innerHTML='<p>读取失败，请重新打开文献。</p>';}
  }
  return {card,side,math};
})();
