'use strict';
const PDFSync=(()=>{
  const active=()=>$('.workspace .reader.selected-pane',modal)||$('.workspace .reader',modal);
  const request=(op,digest,opts={})=>api('pdf-sync',{op,digest,epoch:state.epoch,...opts});
  let version=null,checking=false,refreshLibrary=false;
  function historyPanel(file,pane){
    const panel=TempStack.panel('批注历史',`<section class="ph-list"></section><button class="plain" data-ph-more hidden>查看更早的记录</button>`);
    panel.classList.add('ph-dialog');
    const list=$('.ph-list',panel),more=$('[data-ph-more]',panel),err=$('[role=alert]',panel);
    let cursor=null,latest=null;
    const types={highlight:'高亮',underline:'下划线',line:'画线'};
    const colors={yellow:'黄',green:'绿',blue:'蓝',purple:'紫',red:'红'};
    function version(row,key){
      const x=row[key];
      if(!x)return '';
      const text=row.prior&&row.saved?(key==='prior'?'修改前':'修改后'):(row.saved?'保存时':'删除前');
      return `<section class="ph-state">
        <small>${text}　${colors[x.tint]||''}色${types[x.style]||'批注'}</small>
        ${x.quote?`<p>${esc(x.quote)}</p>`:''}
        ${x.note?`<p class="ph-note">${esc(x.note)}</p>`:''}
        <button data-ph-restore="${row.id}" data-side="${key}">${row.saved?'恢复这个版本':'恢复已删除批注'}</button></section>`;
    }
    async function loadPage(){
      try{
        more.disabled=true;
        const result=await request('timeline',file,{before:cursor});
        if(!panel.open)return;
        if(cursor&&latest!==result.latest){err.textContent='批注已更新，请重新打开历史。';return;}
        latest=result.latest;cursor=result.before;
        if(!result.items.length&&!list.children.length)list.textContent='这份 PDF 还没有批注记录。';
        for(const row of result.items){
          const x=row.saved||row.prior;
          const el=document.createElement('details');
          const range=x.page===x.end?x.page:x.page+'–'+x.end;
          el.innerHTML=`<summary><strong>${esc(row.kind)}</strong>　第 ${range} 页 <time>${esc(row.stamp||'时间未知')}</time>
            <span>${esc(x.note||x.quote||types[x.style]||'批注')}</span></summary>
            ${version(row,'prior')}${version(row,'saved')}
            <button class="plain" data-ph-open="${x.page}">回到原文</button>`;
          list.append(el);
        }
        more.hidden=!cursor;
      }catch(e){err.textContent=e.message;}
      finally{more.disabled=false;}
    }
    list.onclick=async e=>{
      const b=e.target.closest('button');
      if(!b)return;
      if(b.dataset.phOpen){
        panel.close();
        $('[data-part=paper-view]',pane)?.jumpSource({digest:file,page:+b.dataset.phOpen});
        return;
      }
      if(!b.dataset.phRestore)return;
      if(!await ask('恢复所选批注？','本次恢复会记入历史。跨页标记将整段恢复。已开启 PDF 同步时，文件也会更新。','恢复批注'))return;
      b.disabled=true;
      try{
        const info=await request('restore',file,{side:b.dataset.side,id:+b.dataset.phRestore,latest,confirm:true});
        await pane.pdfSync?.refresh();
        panel.close();
        toast(info.error||'批注已恢复，可撤销');
      }catch(e){err.textContent=e.message;b.disabled=false;}
    };
    more.onclick=loadPage;loadPage();
  }
  function bind(pane,current,save,reload){
    const btn=$('[data-pdf-sync]',pane);
    const digest=()=>current()?.digest;
    const command=action=>save({digest:digest(),history:action});
    const repaint=async()=>{
      if(!pane.isConnected||!digest())return;
      const info=await request('status',digest());
      btn.classList.toggle('sync-problem',!!info.error);
      btn.title=info.error||'PDF 批注同步与撤销';
      return info;
    };
    pane.pdfSync={command,refresh:async()=>{await reload();await repaint();}};
    btn.onclick=async()=>{
      const file=digest();
      if(!file)return;
      const info=await repaint();
      if(!info||file!==digest())return;
      const d=TempStack.panel('PDF 批注',`
        <section class="ps-section">
          <div class="ps-history"><button data-hist="undo">撤销批注</button><button data-hist="redo">重做批注</button>
          <button data-ph-history>批注历史</button></div>
          <label><input type="checkbox" ${info.enabled?'checked':''}> 保存时同步写入本机 PDF</label>
          <p>已选同步目录中的 PDF 会写回原件。没有可用原件时会生成带批注副本。颜色、位置和批注文字会随文件分享，阅读笔记保留在库内。</p>
          <strong>${info.source?'原件':'批注副本'} · ${esc(info.name)}</strong>
          <div role="status"></div>
          <div class="ps-actions"><button data-sync-action="refresh">检查外部更改</button>
          <button data-sync-action="merge" hidden>合并外部批注</button><button data-sync-action="export">写入已有批注</button>
          <button data-sync-action="locate">所在目录</button><button data-sync-action="backup">写入前备份</button></div>
        </section>`);
      d.classList.add('ps-box');
      const check=$('input',d),status=$('[role=status]',d),err=$('[role=alert]',d);
      function draw(x){
        status.textContent=x.error||(!check.checked?'已关闭写入，可在本程序中继续批注。':x.pending?x.pending+' 条待写入':'已保存的外部修改会自动检查。');
        status.classList.toggle('sync-problem',!!x.error);
        $('[data-sync-action=merge]',d).hidden=!check.checked||!x.error.includes('合并外部批注');
        $('[data-sync-action=export]',d).disabled=!check.checked;
      }
      draw(info);
      $('[data-ph-history]',d).onclick=()=>{d.close();historyPanel(file,pane);};
      for(const b of $$('[data-hist]',d))b.onclick=()=>{d.close();command(b.dataset.hist);};
      check.onchange=async()=>{
        check.disabled=true;
        try{
          if(check.checked&&!await ask('开启本机 PDF 批注写入？','此开关适用于整个文献库。更新会写回所选同步目录下的原文件，写入前保留备份。','开启')){check.checked=false;return;}
          await request('enable',file,{enabled:check.checked});
          draw(await repaint());
        }catch(e){check.checked=!check.checked;err.textContent=e.message;}
        finally{check.disabled=false;}
      };
      for(const b of $$('[data-sync-action]',d))b.onclick=async()=>{
        const op=b.dataset.syncAction;
        if(op==='merge'&&!await ask('合并外部批注？','保留两边新增的批注。同一条冲突时保留库内修改，写入前备份外部 PDF。','合并保存'))return;
        if(op==='export'&&!await ask('将这份文件的现有批注写入 PDF？','这会包含批注备注，不包含阅读笔记。','确认写入'))return;
        b.disabled=true;err.textContent='';
        try{
          const next=await request(op,file);
          draw(next);
          if(['export','refresh','merge'].includes(op)){
            await pane.pdfSync?.refresh();
            if(!next.error)status.textContent=op==='export'?'已写入当前 PDF。':'已检查保存后的外部批注。';
          }
        }catch(e){err.textContent=e.message;}
        finally{b.disabled=false;}
      };
    };
    return repaint;
  }
  document.addEventListener('keydown',e=>{
    if(!modal.open||e.defaultPrevented||e.altKey||!(e.ctrlKey||e.metaKey)||e.isComposing||
        e.target.closest('input,textarea,select,[contenteditable],[role=textbox]')||$('dialog[open]:not(#modal)'))return;
    const key=e.key.toLowerCase(),pane=active();
    if(!pane?.pdfSync||!['z','y'].includes(key))return;
    e.stopImmediatePropagation();e.preventDefault();
    if(!e.repeat)pane.pdfSync.command(key==='y'||e.shiftKey?'redo':'undo');
  },true);

  async function poll(){
    if(checking||!state||document.hidden)return;
    checking=true;
    try{
      const next=await api('library-watch');
      ChangeBox.badge(next.pending);
      if(version&&next.marks!==version.marks){
        for(const pane of $$('.workspace .reader',modal))await pane.pdfSync?.refresh();
      }
      if(version&&next.library!==version.library){
        refreshLibrary=true;
        if(next.text&&next.pending===undefined)toast(next.text);
      }
      version=next;
      if(refreshLibrary&&!dirty.size&&!$('dialog[open]')&&!document.activeElement?.closest('input,textarea,select,[contenteditable]')){
        const latest=await api('state');
        if(latest.epoch!==state.epoch)return;
        state.records=latest.records;
        refreshLibrary=false;
        folders();
        if(['library','search','originals','inbox','continue','later'].includes(view))render();
        else if(view==='edit')homeHeader();
      }
    }catch{/* The app heartbeat reports service interruptions. */}
    finally{checking=false;}
  }
  setInterval(poll,4500);
  window.addEventListener('focus',poll);
  document.addEventListener('visibilitychange',poll);
  return {bind};
})();
