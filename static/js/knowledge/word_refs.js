'use strict';
// Everything here talks only to the local loopback service.
const WordRefs=(()=>{
  function open(projectId, outline){
    const epoch=state.epoch;
    const project=state.projects.find(p=>p.id===projectId);
    const manuscript=[...new Set(outline.flatMap(s=>s.cards.flatMap(c=>c.refs.map(r=>r.paper))))];
    const projectIds=state.records.filter(r=>r.projects.includes(projectId)).map(r=>r.id);
    const all=state.records.map(r=>r.id), selection=new Set();
    const projectName=esc(project?.name||'');
    let serial=0, report=null, source=null;
    dialog('Word 引用管理',`<div id="wr-hub">
      <div class="wr-tabs" role="group" aria-label="引用工具">
        <button data-wr-tab="doc" aria-pressed="true">检查与重排</button>
        <button data-wr-tab="picker">插入引用</button>
        <button data-wr-tab="zotero">Zotero 交换</button>
      </div>
      <section data-wr-screen="doc">
        <div class="wr-file-row">
          <label class="field">本机 Word 文件<input type="file" id="wr-file" accept=".docx"></label>
          <label class="field">引用格式<select id="wr-style"><option value="gb">GB/T 7714 · [1]</option>
            <option value="vancouver">Vancouver · (1)</option><option value="nature">Nature · 上标</option></select></label>
        </div>
        <div class="wr-line"><label class="wr-check"><input id="wr-merge" type="checkbox" checked>同一 DOI 共用编号</label>
          <button id="wr-review" class="plain" disabled>重新检查</button></div>
        <div id="wr-report" aria-live="polite"></div>
        <div class="wr-foot"><small>仅处理正文和表格中的本程序引文，保留普通编号和其他引文域。请核对生成的副本。</small>
          <button class="primary" id="wr-update" disabled>${icon('export')}生成 Word 副本</button></div>
      </section>
      <section data-wr-screen="picker" hidden>
        <div class="wr-file-row">
          <input type="search" id="wr-search" aria-label="检索文献" placeholder="搜索编号、题名、别名或 DOI">
          <select id="wr-scope" aria-label="来源范围"><option value="all">全部文献</option>
            <option value="project">当前项目 · ${projectIds.length}</option><option value="draft">文稿引用 · ${manuscript.length}</option>
            <option value="selected">仅看已选</option></select>
        </div>
        <div class="wr-line"><label class="wr-check"><input type="checkbox" id="wr-all">全选匹配</label><small id="wr-count"></small>
          <button id="wr-clear" class="plain">清空已选</button></div>
        <div id="wr-list" class="wr-scroll"></div>
        <div class="wr-file-row"><input id="wr-code" readonly aria-label="引用标记" placeholder="勾选文献以生成引用标记"><button class="primary" id="wr-copy">${icon('copy')}复制引用标记</button></div>
        <p class="wr-caption">将标记粘贴到 Word 正文或表格。保存文稿后，返回「检查与重排」重新选择文件。仅在本机处理，无需 Word 插件。</p>
      </section>
      <section data-wr-screen="zotero" hidden>
        <h3>导出书目给 Zotero</h3>
        <div class="wr-line wr-export-row">
          <select id="wr-source" aria-label="导出范围"></select>
          <select id="wr-format" aria-label="文件格式"><option value="csl">CSL JSON</option><option value="ris">RIS</option><option value="bibtex">BibTeX</option></select>
          <button id="wr-export">${icon('export')}导出书目</button>
        </div>
        <p class="wr-caption">仅包含书目信息，不含 PDF、文件路径或笔记。可在「插入引用」勾选多篇。</p>
        <h3>从 Zotero 导入</h3>
        <p class="wr-caption">在 Zotero 里将选中文献导出为 CSL JSON，然后选择该文件。新条目存入「${projectName}」，默认为未读、仅本地。已有条目只补充空白引用字段。</p>
        <input type="file" id="wr-json" accept=".json,.csljson,application/json" aria-label="选择 CSL JSON">
        <div id="wr-import-box"></div>
      </section>
      <div class="error" role="alert" hidden></div>
    </div>`,true);
    const hub=$('#wr-hub'),q=k=>$(k,hub);
    const invoke=(op,fields,blob=false)=>api('word-refs/'+op,fields instanceof FormData?fields:{...fields,epoch},blob);
    const error=message=>{q('.error').textContent=message;q('.error').hidden=!message;};
    const doc=q('#wr-file'),style=q('#wr-style'),merge=q('#wr-merge'),update=q('#wr-update'),review=q('#wr-review'),results=q('#wr-report');
    const codebox=q('#wr-code'),scope=q('#wr-scope'),lookup=q('#wr-search'),list=q('#wr-list');
    function download(blob,name){
      const link=document.createElement('a');
      link.download=name;link.href=URL.createObjectURL(blob);link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }
    function switchTo(key){
      error('');
      for(const b of $$('[data-wr-tab]',hub))b.setAttribute('aria-pressed',String(b.dataset.wrTab===key));
      for(const el of $$('[data-wr-screen]',hub))el.hidden=el.dataset.wrScreen!==key;
      if(key==='picker'){paintPicker();lookup.focus();}
      if(key==='zotero')exportChoices();
    }
    for(const b of $$('[data-wr-tab]',hub))b.onclick=()=>switchTo(b.dataset.wrTab);
    function welcome(){
      results.innerHTML=`<div class="wr-welcome">
        <h3>改动段落后，按正文顺序重新编号</h3>
        <p>选取工作台导出的 .docx，程序会检查重复引用、缺失字段及文献编号。移动段落时请连同引文控件一起移动。</p>
        <p>已有 Word 文档也能使用。在引用位置粘贴 <code>{{L001}}</code> 等标记，保存后选取文档，即可生成文末参考文献。</p>
        <button id="wr-pick">${icon('quote')}选择文献并复制标记</button>
      </div>`;
      q('#wr-pick').onclick=()=>switchTo('picker');
    }
    function payload(){
      const data=new FormData();
      data.set('epoch',epoch);data.set('file',source);data.set('style',style.value);data.set('merge',merge.checked?'1':'0');
      if(report)data.set('signature',report.signature);
      return data;
    }
    async function inspect(){
      error('');const seq=++serial;
      source=doc.files[0];report=null;update.disabled=true;review.disabled=!source;
      if(!source){welcome();return;}
      if(!/\.docx$/i.test(source.name)||source.size>125*1024*1024){results.replaceChildren();error('请先选择不超过 125 MB 的 .docx 文件。');return;}
      results.textContent='正在本机核对引用…';
      try{
        const info=await invoke('check',payload());
        if(seq!==serial||!hub.isConnected)return;
        report=info;
        const missing=info.entries.filter(e=>e.missing.length);
        results.innerHTML=`<div id="wr-summary">${info.count} 处引用　·　${info.entries.length} 篇文献　·　${missing.length} 篇待补全</div>
          ${info.blocked.map(t=>`<div class="wr-alert">${esc(t)}</div>`).join('')}
          ${info.warnings.map(t=>`<div class="wr-warning">${esc(t)}</div>`).join('')}
          ${info.entries.length?`<div class="wr-scroll">${info.entries.map(e=>`<article class="wr-ref">
            <small>${code(e.id)}　·　引用 ${e.count} 次 ${e.missing.length?`<span>　缺${esc(e.missing.join('、'))}</span>`:''}</small>
            <div>${esc(e.text)}</div></article>`).join('')}</div>`:''}
          ${missing.length?'<p class="wr-caption">可在文献详情 → 引用中补全书目，再重新检查。</p>':''}`;
        update.disabled=!!info.blocked.length;
      }catch(e){if(seq===serial){results.replaceChildren();error(e.message);}}
    }
    welcome();
    doc.onchange=style.onchange=merge.onchange=review.onclick=inspect;
    update.onclick=async()=>{
      if(!report||report.blocked.length)return;
      if(!report.count&&!await ask('生成无引用副本？','副本将移除本程序生成的原参考文献列表，原文稿不变。','生成副本'))return;
      const seq=serial;
      error('');update.disabled=true;
      try{
        const blob=await invoke('update',payload(),true);
        if(seq!==serial||!hub.isConnected)return;
        download(blob,source.name.replace(/\.docx$/i,'')+'-引用重排-'+style.value+'.docx');
      }catch(e){if(seq===serial)error(e.message);}
      finally{if(seq===serial)update.disabled=false;}
    };

    let filtered=[];
    function tally(){
      const visible=filtered.filter(id=>selection.has(id)).length;
      q('#wr-all').checked=filtered.length>0&&visible===filtered.length;
      q('#wr-all').indeterminate=visible>0&&visible<filtered.length;
      q('#wr-count').textContent=`已选 ${selection.size} 篇 · 匹配 ${filtered.length} 篇`;
      codebox.value=selection.size?'{{'+[...selection].map(code).join(',')+'}}':'';
      q('#wr-copy').disabled=!selection.size;
    }
    function paintPicker(){
      const query=lookup.value.toLowerCase().trim();
      const source={draft:manuscript,all,project:projectIds,selected:[...selection]}[scope.value];
      filtered=source.filter(id=>{
        const r=record(id);
        return r&&(!query||nameMatches(r,query)||[code(id),bookInfo(r).doi||''].join(' ').toLowerCase().includes(query));
      });
      list.innerHTML=filtered.map(id=>{
        const r=record(id);
        return `<label class="wr-option"><input type="checkbox" data-wr-id="${id}" ${selection.has(id)?'checked':''}>
          <span><b>${code(id)}</b>　${esc(r.alias||r.title)}<small>${esc(r.alias?r.title:r.journal||'')}</small></span></label>`;
      }).join('')||'<p class="empty">没有匹配的文献</p>';
      tally();
    }
    scope.onchange=lookup.oninput=paintPicker;
    q('#wr-clear').onclick=()=>{selection.clear();paintPicker();};
    list.onchange=e=>{
      const id=+e.target.dataset.wrId;
      if(e.target.checked)selection.add(id);else selection.delete(id);
      if(scope.value==='selected')paintPicker();else tally();
    };
    q('#wr-all').onchange=e=>{for(const id of filtered){if(e.target.checked)selection.add(id);else selection.delete(id);}paintPicker();};
    q('#wr-copy').onclick=async()=>{
      try{await navigator.clipboard.writeText(codebox.value);q('#wr-count').textContent='已复制，可粘贴到 Word';}
      catch{codebox.select();q('#wr-count').textContent='请按 Ctrl + C 复制';}
    };

    const sources=()=>({selection:[...selection],document:report?.ids.filter(id=>record(id))||[],draft:manuscript,project:projectIds,all});
    function exportChoices(){
      const labels={selection:'手动勾选',document:'当前 Word',draft:'文稿引用',project:'当前项目',all:'全部文献'};
      const choices=Object.entries(sources()).filter(([,ids])=>ids.length);
      q('#wr-source').innerHTML=choices.map(([key,ids])=>`<option value="${key}">${labels[key]} · ${ids.length} 篇</option>`).join('');
      q('#wr-export').disabled=!choices.length;
    }
    q('#wr-export').onclick=async()=>{
      const format=q('#wr-format').value,ids=sources()[q('#wr-source').value];
      error('');
      try{
        const out=await invoke('exchange',{ids,format});
        if(hub.isConnected)download(new Blob([out.text],{type:'text/plain;charset=utf-8'}),'文献书目.'+({ris:'ris',bibtex:'bib',csl:'json'})[format]);
      }catch(e){error(e.message);}
    };
    const file=q('#wr-json'),box=q('#wr-import-box');
    file.onchange=async()=>{
      error('');box.replaceChildren();
      const chosen=file.files[0];
      if(!chosen)return;
      try{
        if(chosen.size>10*1024**2)throw new Error('请分批导出小于 10 MB 的 CSL JSON。');
        const rows=JSON.parse((await chosen.text()).replace(/^\uFEFF/,''));
        if(!Array.isArray(rows))throw new Error('请选择 Zotero 导出的 CSL JSON。');
        // Strip optional attachments, personal notes, paths, abstracts and tags before local matching.
        const keys=['title','type','author','container-title','container-title-short','issued','volume','issue','page','DOI','PMID'];
        const items=rows.map(r=>Object.fromEntries(keys.map(k=>[k,r?.[k]])));
        const {rows:plan}=await invoke('preview',{items});
        if(chosen!==file.files[0]||!hub.isConnected)return;
        const labels={title:'题名',authors:'作者',journal:'期刊',abbreviation:'缩写',year:'年份',volume:'卷',issue:'期',pages:'页码',doi:'DOI',pmid:'PMID'};
        box.innerHTML=`<div class="wr-line"><label class="wr-check"><input id="wr-select-all" type="checkbox">全选可导入条目</label><small>${plan.filter(p=>!p.why).length} 条可导入</small></div>
          <div class="wr-scroll">${plan.map(p=>`<label class="wr-option"><input type="checkbox" data-wr-row="${p.signature}" ${p.why?'disabled':''}>
            <span><b>${p.id?code(p.id):p.why?'跳过':'新增'}</b>　${esc(p.title)}
            <small>${esc(p.why||Object.entries(p.changes).filter(([k])=>k!=='title').map(([k,v])=>labels[k]+' '+v).join(' · '))}</small></span></label>`).join('')}</div>
          <div class="wr-foot"><small>不会覆盖已有书目、阅读记录和笔记。</small><button class="primary" id="wr-import" disabled>导入所选</button></div>`;
        const selected=()=>$$('[data-wr-row]:enabled:checked',box).map(n=>n.dataset.wrRow);
        box.onchange=e=>{
          if(e.target.id==='wr-select-all')for(const el of $$('[data-wr-row]:enabled',box))el.checked=e.target.checked;
          q('#wr-import').disabled=!selected().length;
        };
        q('#wr-import').onclick=async()=>{
          const chosenRows=selected();
          if(!await ask('确认导入 '+chosenRows.length+' 条书目？','新增条目会加入当前科研项目，已收录的文献只补齐空白引用字段。','确认导入'))return;
          box.inert=true;file.disabled=true;error('');
          try{
            const out=await invoke('import',{project:projectId,selected:chosenRows,items,confirm:true});
            if(hub.isConnected)modal.close();
            await load();toast('已导入 '+out.count+' 条书目');
          }catch(e){error(e.message);}
          finally{box.inert=false;file.disabled=false;}
        };
      }catch(e){error(e instanceof SyntaxError?'请检查文件是否为 CSL JSON。':e.message);}
    };
  }
  return {open};
})();
