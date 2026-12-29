'use strict';
const VaultPanel=(()=>{
  const nameTime=s=>s?`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)} ${s.slice(9,11)}:${s.slice(11,13)}`:'尚无备份';
  async function mount(){
    const node=document.createElement('section');
    node.className='panel block vault-box';page.prepend(node);
    node.innerHTML=`<div class="section"><h2>数据安全中心</h2><div class="row"><button id="vault-move">整库迁移</button>
      <button id="vault-check">${icon('check')}立即检查</button></div></div><div id="vault-info"></div>`;
    const check=$('#vault-check'),move=$('#vault-move'),area=$('#vault-info');
    let timer;
    async function update(){
      const data=await api('vault');
      if(!node.isConnected)return;
      clearTimeout(timer);
      const r=data.report,done=r.when;
      const item=(k,v,alert=false)=>`<div ${alert?'class="vault-alert"':''}><small>${k}</small><b>${esc(v)}</b></div>`;
      const missed=(r.missing||[]),warnings=[...(r.errors||[])];
      if(r.second===false)warnings.push('第二份备份未通过校验，请检查硬盘后重新备份。');
      if(data.latest&&!data.mirror&&state.second)warnings.push('最近一次快照尚未同步至第二块磁盘。');
      if(missed.length)warnings.push(missed.length+' 份 PDF 缺失或已更改，建议先核对原文件。');
      area.innerHTML=`<div class="vault-stats">
        ${item('最近备份',nameTime(data.latest),!data.latest)}
        ${item('文献库',done?r.live?'完整性通过':'需核查':'待检查',done&&!r.live)}
        ${item('本地 PDF',done&&r.live?(r.checked-missed.length)+' / '+r.checked+' 份一致':'待检查',missed.length)}
        ${item('恢复演练',done?r.trial?r.recovered+' 篇可读':'需核查':'待演练',done&&!r.trial)}
        </div><small class="vault-hint">${done?'上次检查 '+esc(r.when)+(r.name!==data.latest?' · 有更新的快照':'')+(r.second?' · 双盘校验通过':'')+'　':''}每周在程序运行时自动演练，使用临时副本。</small>
        ${warnings.map(w=>`<p class="vault-alert">${esc(w)}</p>`).join('')}
        ${missed.length?`<details><summary>查看异常文件</summary>${missed.map(x=>`<p>${esc(x)}</p>`).join('')}</details>`:''}`;
      check.disabled=data.busy;move.disabled=data.busy;
      if(data.busy){check.textContent='检查中…';timer=setTimeout(update,2000);}
      else check.innerHTML=icon('check')+'立即检查';
    }
    check.onclick=async()=>{
      check.disabled=move.disabled=true;check.textContent='检查中…';
      try{await flushAll();await api('vault/audit',{epoch:state.epoch});}
      finally{await update();}
    };
    move.onclick=transfer;
    await update();
  }
  async function transfer(){
    const epoch=state.epoch;
    dialog('整库迁移',`<div class="vault-migrate">
      <p>打包当前文献库、PDF、截图和已保存的草稿。写作或汇报中的临时草稿请先保存。过往整库快照和窗口偏好不打包。</p>
      <div class="vault-folder"></div>
      <div class="row"><button data-folder="migration">${icon('folder')}迁移目录</button><button id="vault-pack" class="primary">创建迁移包</button></div>
      <h3>在新电脑上接收</h3><p>将自己导出的 ZIP 放入上方目录，刷新后先校验，确认恢复才会替换当前库。请妥善保管未加密的迁移包。</p>
      <div class="row"><select id="vault-list" aria-label="迁移包"></select><button id="vault-refresh">刷新</button></div>
      <div id="vault-msg" role="status"></div><div class="actions"><button id="vault-stage">校验并加入备份</button></div>
    </div>`);
    const root=$('.vault-migrate'),msg=$('#vault-msg'),list=$('#vault-list'),stage=$('#vault-stage');
    async function refresh(){
      const data=await api('vault');
      if(!root.isConnected)return;
      $('.vault-folder',root).textContent=data.directory;
      list.innerHTML=data.archives.map(x=>`<option value="${esc(x.name)}">${esc(x.name)} · ${(x.size/1048576).toFixed(1)} MB</option>`).join('')||'<option value="">未找到迁移包</option>';
      stage.disabled=!data.archives.length;
    }
    async function run(op){
      const name=list.value;
      if(op==='stage'&&!await ask('校验这个迁移包？','请只接收自己创建的文件。此步只添加一份备份，不覆盖现有文献。','校验'))return;
      msg.textContent=op==='pack'?'正在备份和打包，请稍候…':'正在校验清单、数据库及所有附件…';
      root.inert=true;
      try{
        await flushAll();
        const data=await api('vault/'+op,{epoch,name});
        if(!root.isConnected)return;
        if(op==='pack'){
          await refresh();list.value=data.name;msg.textContent='迁移包已创建，可以打开迁移目录复制到移动硬盘。';
        }else{
          modal.close();await backups();
          const b=$('[data-restore="'+data.name+'"]');
          if(b){b.scrollIntoView({block:'center'});b.focus();}
          toast(`已校验 ${data.count} 篇文献、${data.total} 份 PDF。点击「迁移包 · 待恢复」旁的恢复以继续。`);
        }
      }catch(e){msg.textContent=e.message;}
      finally{root.inert=false;}
    }
    $('#vault-pack').onclick=()=>run('pack');stage.onclick=()=>run('stage');
    $('#vault-refresh').onclick=refresh;
    await refresh();
  }
  return {mount};
})();
