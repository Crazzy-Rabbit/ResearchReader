'use strict';
const Versions=(()=>{
  const send=(op,params={})=>api('versions',{op,epoch:state.epoch,...params});
  const title=r=>r.alias||r.title;
  const kinds={duplicate:'相同文件',lost:'来源失效',changed:'来源变更',supplement:'补充材料待核对'};

  function render(){
    const task=showDuplicates();
    const check=$('#version-check');
    check.insertAdjacentHTML('beforebegin',`<button data-v-diff>版本差异</button><button data-v-transfer>迁移批注</button><button data-v-files>文件检查</button>`);
    $('[data-v-files]').onclick=inspect;
    $('[data-v-transfer]').onclick=()=>Relocate.open();
    return task;
  }

  async function inspect(){
    heading('文件检查','只读核对本机已记录的来源路径，保留所有原文件及入库副本。',
      `<button data-v-back>返回版本配对</button><button data-v-scan disabled>${icon('sync')}重新检查</button>`);
    const back=$('[data-v-back]'),scan=$('[data-v-scan]');
    back.onclick=render;scan.onclick=inspect;
    page.innerHTML=`<section class="panel v-inspect"><div role="status" class="empty">正在本机核对 PDF 内容和来源路径…</div></section>`;
    const box=$('.v-inspect',page);
    let data;
    try{data=await send('scan');}
    catch(err){if(box.isConnected)box.textContent=err.message;return;}
    finally{scan.disabled=false;}
    if(!box.isConnected)return;
    const issues=data.issues.filter(x=>record(x.id));
    let current=Object.keys(kinds).find(k=>issues.some(x=>x.type===k))||'duplicate';
    box.innerHTML=`<div class="v-filters"></div><div class="v-summary"></div>
      <div class="v-issues"></div><small class="v-foot"></small>`;
    const tabs=$('.v-filters',box),list=$('.v-issues',box);
    $('.v-foot',box).textContent=`已检查 ${data.checked} 个本机来源路径。${data.skipped?'跳过 '+data.skipped+' 个网络路径、链接或仅有文件名的来源。':''}${data.indexed?'':'本机正文索引不可用。'}`;
    const tips={
      duplicate:'路径不同，文件内容相同。每组只列出经核对一致的来源路径。',
      lost:'请核对路径、硬盘和文件访问权限。此处只检查来源，入库副本仍可单独打开。',
      changed:'原路径下的文件与入库时不同。可以在文献详情的「版本与附件」中添加其他版本。',
      supplement:'根据独立文件名和正文提及的图表编号提示。部分附件可能仅在线提供，请核对后处理。'
    };
    function draw(){
      tabs.innerHTML=Object.entries(kinds).map(([k,label])=>`<button data-v-filter="${k}" aria-pressed="${k===current}">${label}<span>${issues.filter(x=>x.type===k).length}</span></button>`).join('');
      $('.v-summary',box).textContent=tips[current];
      list.innerHTML=issues.filter(x=>x.type===current).map(x=>`<article>
        <div><button class="title-link" data-record="${x.id}"><b>${code(x.id)}</b>${esc(title(record(x.id)))}</button>
        <small>${esc(x.hint)}</small>${x.paths.map(p=>`<div class="v-path">${esc(p)}</div>`).join('')}</div>
        ${x.page?`<button data-v-locate="${x.id}" data-page="${x.page}">定位原文</button>`:`<button data-record="${x.id}">查看文献</button>`}</article>`
      ).join('')||`<div class="empty">没有需要核对的项目</div>`;
    }
    tabs.onclick=e=>{const b=e.target.closest('[data-v-filter]');if(b){current=b.dataset.vFilter;draw();}};
    list.onclick=e=>{
      const b=e.target.closest('[data-v-locate]');if(!b)return;
      const r=record(b.dataset.vLocate);openDesk(r.id,{digest:r.digest,page:+b.dataset.page});
    };
    draw();
  }

  return {render};
})();
