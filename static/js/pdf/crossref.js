'use strict';
// Local PDF cross-references. The PDF.js text layer stays intact for selection/annotations.
const Crossref=(()=>{
  const key=o=>(o.supplement||'main')+':'+o.key+(o.part||'');
  const compact=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim();
  function captions(text){
    const rx=/(?<![a-z0-9])(?:(supplementary|supplemental|supp\.?|extended\s*data|补充|附)\s*)?(figures?|figs?\.?|tables?|tabs?\.?|notes?|methods?|图|表|说明|注|方法)\s*([sS]?)\s*(\d{1,4}(?:[-‐‑]\d{1,3})?)([a-z]?)(?![a-z0-9])/gi;
    const found=Array.from(text.matchAll(rx),m=>({
      raw:compact(m[0]),start:m.index,end:m.index+m[0].length,
      supplement:/^extended/i.test(m[1]||'')?'extended':m[1]||m[3]?'sup':'',
      key:(/^(t|表)/i.test(m[2])?'T':/^(f|图)/i.test(m[2])?'F':/^(m|方)/i.test(m[2])?'M':'N')+m[4].replace(/[‐‑]/g,'-'),
      part:m[5].toLowerCase()
    }));
    for(const m of text.matchAll(/\b(?:supplementary|supplemental|supp\.?)\s+(?:(?:materials and|statistical)\s+)?methods?\b|补充方法/gi)){
      if(!found.some(f=>f.start<=m.index&&f.end>m.index))found.push({start:m.index,end:m.index+m[0].length,raw:compact(m[0]),key:'M0',part:'',supplement:'sup'});
    }
    // "Appendix B", "Supplementary Section 2.1" and "Section S1" across PDF spans.
    const sections=/(?<![a-z0-9])(?:(supplementary|supplemental|supp\.?|补充)\s*)?(appendix|app\.|附录|section|sec\.|章节|节)\s*[（(]?\s*([a-z]?\d{1,4}(?:[.-]\d{1,3}){0,3}[a-z]?|[a-z](?:\.\d{1,3}){0,3})(?![a-z0-9])/gi;
    for(const m of text.matchAll(sections)){
      const appendix=/^(app|附)/i.test(m[2]),suffix=text.slice(m.index+m[0].length,m.index+m[0].length+72);
      const tag=m[3].toUpperCase(),supplement=!!m[1]||/^S\d/.test(tag)||/^\s+(?:of|in)\s+(?:the\s+)?supp(?:lement|\.|lementary)/i.test(suffix);
      if(!appendix&&!supplement&&!/^\d/.test(tag))continue;
      found.push({raw:compact(m[0]),start:m.index,end:m.index+m[0].length,part:'',
        key:appendix?'A'+tag:'S'+tag.replace(/^S(?=\d)/,''),supplement:supplement||appendix?'sup':''});
    }
    for(const m of text.matchAll(/(?<![a-z0-9])(?:supplementary|supplemental|supp\.?|补充)\s*(?:notes?|说明|注)(?![a-z]|\s+[sS]?\d)/gi)){
      if(!found.some(f=>f.start<=m.index&&f.end>m.index))found.push({start:m.index,end:m.index+m[0].length,raw:compact(m[0]),key:'N0',part:'',supplement:'sup'});
    }
    return found;
  }
  const fileName=(f,r)=>f===r?'正文':f.edition_name||(f.source||f.pdf||f.kind).split('\n')[0].split(/[\\/]/).at(-1);
  function numbers(s){
    const output=new Set();
    for(const chunk of s.split(/[,，;；]/)){
      const [first,last]=chunk.split(/[–—−-]/).map(v=>parseInt(v.replace(/\D/g,''),10));
      if(first>0&&first<2000)output.add(first);
      for(let n=first+1;n<=last&&n<first+40&&n<2000;n++)output.add(n);
    }
    return [...output];
  }
  function citations(text,ranges){
    const out=[];
    for(const m of text.matchAll(/\[\s*\d{1,4}(?:\s*[,，;；–—−-]\s*\d{1,4})*\s*\]|\(\s*\d{1,3}(?:\s*[,，;；–—−-]\s*\d{1,3})*\s*\)/g)){
      const ids=numbers(m[0]);
      if(ids.length)out.push({raw:m[0],start:m.index,end:m.index+m[0].length,ids});
    }
    for(const m of text.matchAll(/\b([A-ZÀ-Þ][\p{L}'’-]{1,35})(?:\s+et\s+al\.?|\s+(?:and|&)\s+[A-Z][\p{L}'’-]+)?(?:,\s*|\s+\(\s*|\s+)((?:19|20)\d{2})[a-z]?\)?/gu)){
      out.push({raw:m[0],start:m.index,end:m.index+m[0].length,ids:[m[1].toLowerCase()+'|'+m[2]]});
    }
    // Raised numeric runs are common in Nature journals. Ignore inline years and powers.
    for(let i=1;i<ranges.length;i++){
      const run=ranges[i],before=ranges[i-1],raw=run.node.data;
      if(!/^\s*\d{1,3}(?:[,–—-]\d{1,3})*\s*$/.test(raw)||!/[a-zA-Z.,)\u3400-\u9fff]$/.test(before.node.data.trim()))continue;
      const a=before.node.parentElement.getBoundingClientRect(),b=run.node.parentElement.getBoundingClientRect();
      if(b.height<a.height*.88&&b.bottom<a.bottom-1&&b.bottom>=a.top&&Math.abs(b.left-a.right)<8)
        out.push({...run,raw,ids:numbers(raw)});
    }
    return out;
  }
  function bind(container,r,files,activeFile,getDoc,notify){
    const workspace=container.closest('.workspace'),pane=container.closest('.reader');
    const same=modal.classList.contains('same-paper'),epoch=state.epoch;
    const views=()=>same?$$('[data-part=paper-view]',workspace):[container];
    const known=new Map(),pins=new Map(),sheetLabels=new WeakMap(),trail=[];
    const fileOf=d=>files.find(x=>x.digest===d);
    const post=body=>api('crossref/'+r.id,{...body,epoch});
    const index=(file,origin=file)=>{
      const token=origin.digest+'|'+file.digest;
      if(!known.has(token)){
        known.set(token,post({origin:origin.digest,digest:file.digest}).then(data=>{
          if(!pins.has(origin.digest))pins.set(origin.digest,data.saved);
          return data;
        }).catch(err=>{known.delete(token);throw err;}));
      }
      return known.get(token);
    };
    const controls=$('.controls',pane),edition=$('select',controls);
    const toolbar=document.createElement('button');
    toolbar.type='button';toolbar.dataset.xref='';toolbar.title='文内链接 · 附件目录与参考文献';
    toolbar.setAttribute('aria-label','文内链接');
    toolbar.innerHTML=icon('quote');
    const back=document.createElement('button');
    back.type='button';back.hidden=true;back.dataset.xrefBack='';back.title='返回链接前的位置';
    back.innerHTML=icon('return')+'原处';
    edition.before(toolbar);pane.append(back);
    let disposed=false,hover=null,hoverTimer,preview,dialog;
    let navigation=0;
    const eq=Equations.bind(pane,r,activeFile,jump);
    const clearHover=PDFCompanion.bindHover(pane,container,r,activeFile,jump);
    const clearFollow=same&&pane.classList.contains('other-reader')?PDFCompanion.bindFollow(workspace,r,post,jump):null;
    function jump(src,save=false){
      const token=++navigation;
      const dest=same?views()[src.digest===r.digest?0:1]:container;
      if(!dest||disposed)return;
      const target=dest.closest('.reader');
      if(save){
        const pos=target.snapshot?.();
        if(pos){
          trail.push({dest,pos});if(trail.length>40)trail.shift();
          back.hidden=false;
        }
      }
      dest.jumpSource(src);
      target.indicateEdition?.();
      if(src.rect){
        const focus=(tries=0)=>{
          if(token!==navigation||disposed||!target.isConnected||!dest.isConnected)return;
          const current=target.snapshot?.();
          if(current?.digest&&current.digest!==src.digest)return;
          const sheet=dest.children[src.page-1];
          if(!sheet?.offsetWidth||!$('canvas[data-rendered]',sheet)){if(tries<60)setTimeout(()=>focus(tries+1),75);return;}
          const [x,y,x2,y2]=src.rect;
          if(!target.prefs?.fitPage)dest.scrollTop=sheet.offsetTop+y*sheet.offsetHeight-dest.clientHeight*.25;
          const px=sheet.offsetLeft+sheet.offsetWidth*x;
          if(px<dest.scrollLeft||px>dest.scrollLeft+dest.clientWidth*.9)dest.scrollLeft=px-dest.clientWidth*.12;
          const light=document.createElement('span');light.className='xr-focus';
          light.style.cssText=`left:${100*x}%;top:${100*y}%;width:${100*(x2-x)}%;height:${100*(y2-y)}%`;
          sheet.append(light);setTimeout(()=>light.remove(),3200);
        };
        requestAnimationFrame(()=>focus());
      }
      return dest;
    }
    back.onclick=()=>{
      navigation++;
      const point=trail.pop();back.hidden=!trail.length;
      if(point?.dest.isConnected){point.dest.jumpSource(point.pos);point.dest.closest('.reader').indicateEdition?.();}
    };
    function availableRefs(data,ids){
      return data.refs.filter(o=>ids.some(id=>{
        if(typeof id==='number')return id===o.number;
        const [author,year]=id.split('|');
        return o.text.split(/[,\s.]+/)[0].toLowerCase()===author&&o.text.includes(year);
      }));
    }
    let leaveTimer;
    function indicate(b,force=false){
      clearTimeout(leaveTimer);
      if(!b&&preview&&!force){
        leaveTimer=setTimeout(()=>{if(!preview?.matches(':hover')&&!preview?.contains(document.activeElement))indicate(null,true);},260);
        return;
      }
      if(b===hover)return;
      hover?.classList.remove('hover');clearTimeout(hoverTimer);preview?.remove();
      hover=b;hover?.classList.add('hover');
      container.classList.toggle('over-figure',!!b);
      eq.preview(b);
      if(!b?.xr?.ids)return;
      hoverTimer=setTimeout(async()=>{
        const f=activeFile();
        if(!f)return;
        try{
          const refs=availableRefs(await index(f),b.xr.ids);
          if(!refs.length||disposed||hover!==b||!b.isConnected||activeFile()!==f)return;
          preview=document.createElement('div');preview.className='xr-tip';preview.setAttribute('role','tooltip');
          preview.setAttribute('role','region');preview.innerHTML=Consult.cite(refs);
          preview.onpointerenter=()=>clearTimeout(leaveTimer);
          preview.onpointerleave=()=>indicate(null,true);
          preview.onclick=e=>{
            const btn=e.target.closest('[data-cited]');if(!btn)return;
            const paper=record(btn.dataset.cited);indicate(null,true);
            if(paper?.pdf&&btn.hasAttribute('data-rp-pair'))StudioTabs.cited(r.id,paper.id,pane.snapshot());
            else if(paper?.pdf)openDesk(paper.id);else if(paper)detail(paper.id);
          };
          pane.append(preview);
          const host=pane.getBoundingClientRect(),pos=b.getBoundingClientRect();
          const top=pos.top-host.top-preview.offsetHeight-8;
          preview.style.left=Math.max(6,Math.min(host.width-preview.offsetWidth-6,pos.left-host.left-12))+'px';
          preview.style.top=Math.max(5,Math.min(host.height-preview.offsetHeight-5,top<8?pos.bottom-host.top+8:top))+'px';
        }catch{/* Clicking still offers the embedded destination or a manual search. */}
      },270);
    }
    async function candidates(origin,ref,quick=false){
      const attachments=files.filter(f=>f.kind==='补充材料');
      const choices=ref.supplement?[...new Set([...attachments,origin,r,...files])]:[origin];
      const result=[];
      for(const f of choices){
        if(disposed||(!quick&&!dialog?.open))return [];
        let data;
        try{data=await index(f,origin);}catch{continue;}
        for(const x of (ref.key==='M0'?data.methods||[]:data.captions)){
          if(x.key!==ref.key||x.part&&ref.part&&x.part!==ref.part)continue;
          const inferred=ref.supplement==='sup'&&!x.supplement&&(attachments.includes(f)||ref.key.startsWith('A'));
          if(x.supplement!==ref.supplement&&!inferred)continue;
          const score=x.confidence*4+(ref.part===x.part?2:0)+Number(!inferred)+
            Number(ref.supplement?attachments.includes(f):origin===f);
          result.push({...x,score,digest:f.digest});
        }
      }
      return result.sort((a,b)=>b.score-a.score||a.page-b.page);
    }
    function panel(tab,ref=null){
      indicate(null);
      if(!activeFile()||disposed)return;
      dialog?.close();
      const origin=activeFile(),box=document.createElement('dialog');dialog=box;
      const name=f=>fileName(f,r);
      const q=s=>$(s,box);
      const tabs=[['files','附件目录'],['refs','参考文献'],['back','反向引用'],['links','图表与章节']];
      box.className='xr-panel';
      box.innerHTML=`<header><b>${code(r.id)} · 文内链接</b><button class="plain" data-xr-close title="关闭">${icon('close')}</button></header>
      <div class="xr-tabs">${tabs.map(([id,label])=>`<button data-xr-tab="${id}">${label}</button>`).join('')}</div>
      <section class="xr-content"></section><p class="xr-state" role="status"></p>`;
      document.body.append(box);box.showModal();
      const content=q('.xr-content'),state=q('.xr-state');
      const message=t=>state.textContent=t;
      const close=()=>box.close();
      q('[data-xr-close]').onclick=close;box.onclose=()=>box.remove();
      let seq=0;
      const follow=src=>{
        close();
        if(!same&&!modal.classList.contains('pair')&&origin===r&&src.digest&&src.digest!==r.digest){
          const target=src.rect?{...src,proof:[src.rect]}:src;
          openSupplement(r.id,src.digest,pane.snapshot?.(),target);
        }else jump(src,true);
      };
      function filesView(){
        content.innerHTML=`<p class="xr-caption">点文件名展开图表与章节，或从上次的位置继续阅读。</p>`+
          files.map((f,i)=>{
            const progress=Reading.progress(f)||{};
            return `<div class="xr-file"><div><button class="plain" data-xr-show="${i}">${esc(name(f))}</button>
            <button class="plain" data-xr-resume="${i}">${f===origin?'当前文件':'继续阅读'}</button></div>
            <small>${code(f.id)} · ${esc(f===r?'正文':f.kind)}　${progress.total?'第 '+(progress.page||1)+' / '+progress.total+' 页 · '+Math.round(progress.percent||0)+'%':progress.page?'第 '+progress.page+' 页':'未打开'}</small>
            <div class="xr-list" hidden></div></div>`;
          }).join('');
        for(const b of $$('[data-xr-resume]',box))b.onclick=()=>{
          const f=files[+b.dataset.xrResume];if(f===origin){close();return;}
          follow(Reading.anchor(f)||{digest:f.digest});
        };
        for(const b of $$('[data-xr-show]',box))b.onclick=async()=>{
          const f=files[+b.dataset.xrShow],list=$('.xr-list',b.closest('.xr-file'));
          list.hidden=!list.hidden;
          if(list.hidden||list.childElementCount)return;
          list.textContent='本机正在提取目录…';
          try{
            const data=await index(f,origin);
            const entries=[...data.captions.filter(o=>o.confidence>=2),...(data.outline||[])].sort((x,y)=>x.page-y.page);
            list.innerHTML=`<small>共 ${data.total} 页　${entries.length?'':'未识别到图表标题或章节，可直接输入页码。'}</small>
              <form><input aria-label="目标页码" type="number" min="1" max="${data.total}" value="1"><button>前往</button></form>`+
              entries.map((o,i)=>`<button class="plain" data-xr-target="${i}"><b>${o.page}</b> ${esc(o.title)}</button>`).join('');
            $('form',list).onsubmit=e=>{e.preventDefault();follow({digest:f.digest,page:+$('input',list).value});};
            for(const entry of $$('[data-xr-target]',list))entry.onclick=()=>follow({...entries[+entry.dataset.xrTarget],digest:f.digest});
          }catch(e){list.textContent=e.message;}
        };
      }
      async function refsView(token,ids){
        const data=await index(origin);if(token!==seq)return;
        const subset=ids?availableRefs(data,ids):null;
        content.innerHTML=`<div class="xr-filter"><input type="search" aria-label="检索参考文献" placeholder="编号、作者、标题或 DOI"><label><input type="checkbox" value="local">仅本机匹配</label></div><small class="xr-help"></small><div class="xr-list"></div>`;
        const search=q('input[type=search]'),local=q('input[type=checkbox]'),list=q('.xr-list');
        function render(){
          const word=search.value.trim().toLowerCase();
          const rows=data.refs.filter(o=>(!local.checked||o.matches.length)&&(!word||o.number+''===word||o.text.toLowerCase().includes(word)));
          q('.xr-help').textContent=data.refs.length?`${rows.length} 条 · 以正文参考文献编号为准。题名匹配请核对。`:'未识别到参考文献。可使用 Ctrl + F 在 PDF 中查找。';
          list.innerHTML=rows.map(o=>`<article>
            <button class="plain xr-ref" data-xr-citation="${o.number}"><b>${o.number>0?'['+o.number+']':'文末'}</b>${esc(o.text)}</button>
            <div><small>第 ${o.page} 页</small>${o.matches.map(num=>{
              const a=record(num);
              return !a?'':`${a.pdf?`<button data-xr-pair="${num}">并排阅读</button>`:''}<button class="plain" data-xr-open="${num}" title="${esc(a.title)}">${o.method}匹配 · ${code(num)}${a.pdf?' 新标签打开':' 查看详情'}</button>`;
            }).join('')}</div></article>`).join('');
        }
        search.oninput=local.onchange=render;render();
        list.onclick=e=>{
          const b=e.target.closest('button');if(!b)return;
          if(b.dataset.xrPair){close();StudioTabs.cited(r.id,+b.dataset.xrPair,pane.snapshot());}
          else if(b.dataset.xrOpen){
            const n=+b.dataset.xrOpen;close();record(n)?.pdf?openDesk(n):detail(n);
          }else{
            const src=data.refs.find(o=>o.number===+b.dataset.xrCitation);
            if(src)follow({...src,digest:origin.digest});
          }
        };
        if(subset?.length){
          const hit=q('[data-xr-citation="'+subset[0].number+'"]');
          hit?.scrollIntoView({block:'center'});hit?.closest('article').classList.add('xr-highlight');
        }
      }
      async function linksView(token,initial){
        content.innerHTML=`<form class="xr-find"><input type="search" placeholder="如 Appendix B、Section S1、Note 2、图 3" aria-label="图表或补充说明编号" maxlength="100" required><button>定位</button></form>
          <div class="xr-result"></div>`;
        const form=q('.xr-find'),input=q('.xr-find input'),area=q('.xr-result');
        form.onsubmit=e=>{
          e.preventDefault();const parsed=captions(compact(input.value))[0];
          if(parsed)switchTab('links',parsed);else message('请输入文件中出现的完整编号，如 Supplementary Note 2。');
        };
        if(!initial){
          const data=await index(origin);if(token!==seq)return;
          const labels=data.captions.filter(o=>o.confidence>=2);
          area.innerHTML=`<p class="xr-caption">可点击正文中的虚线编号预览，也可以在上方填写编号并手动指定附件和页码。</p><div class="xr-list">${labels.map((o,i)=>`<button class="plain" data-xr-entry="${i}"><b>${o.page}</b>${esc(o.title)}</button>`).join('')}</div>`;
          for(const b of $$('[data-xr-entry]',box))b.onclick=()=>switchTab('links',labels[+b.dataset.xrEntry]);
          return;
        }
        if(!initial.supplement&&/^[NM]/.test(initial.key)&&origin===r&&files.length>1)initial={...initial,supplement:'sup'};
        const originKey=key(initial);input.value=initial.raw;
        area.textContent='正在本机查找候选页面…';
        const picks=await candidates(origin,initial);if(token!==seq||!box.open)return;
        let saved=pins.get(origin.digest)?.[originKey];
        const best=(saved&&fileOf(saved.digest)?saved:null)||picks[0]||
          {digest:(initial.supplement?files.find(f=>f.kind==='补充材料')||origin:origin).digest,page:1};
        area.innerHTML=`<div class="xr-set">
          <select aria-label="目标 PDF" data-xr-file>${files.map(f=>`<option value="${f.digest}">${code(f.id)} · ${esc(name(f))}</option>`).join('')}</select>
          <input type="number" min="1" aria-label="目标页码" data-xr-page>
          <button class="plain" data-xr-prev aria-label="上一页">‹</button><button class="plain" data-xr-next aria-label="下一页">›</button>
          <button data-xr-save>记住位置</button><button data-xr-remove class="plain" hidden>取消指定</button>
        </div><div class="xr-hint"></div>
        <div class="xr-tray"><div class="xr-picture"><img alt="目标页预览" draggable="false"></div></div>
        <div class="xr-foot"><small></small><button data-xr-jump class="primary">转到该页</button></div>`;
        const file=q('[data-xr-file]'),page=q('[data-xr-page]'),img=q('.xr-picture img'),tray=q('.xr-tray'),save=q('[data-xr-save]'),remove=q('[data-xr-remove]'),go=q('[data-xr-jump]');
        if(picks.length>1){
          const matches=document.createElement('select');matches.className='ln-candidates';matches.setAttribute('aria-label','跨附件候选位置');
          matches.innerHTML='<option value="">匹配到 '+picks.length+' 处 · 选择候选位置</option>'+picks.map((p,i)=>`<option value="${i}">${esc(name(fileOf(p.digest)))} · 第 ${p.page} 页 · ${esc(p.title)}</option>`).join('');
          q('.xr-set').after(matches);
          matches.onchange=()=>{if(matches.value!==''){const p=picks[+matches.value];render(p.digest,p.page);}};
        }
        let stamp=0,display;
        const refresh=()=>{
          const custom=saved?.digest===display?.digest&&saved?.page===display?.page;
          const guess=picks.find(o=>o.digest===display?.digest&&o.page===display?.page);
          remove.hidden=!saved;
          save.disabled=!display||custom;
          q('.xr-hint').textContent=custom?'已手动指定 · 下次将优先定位此页':guess?'候选位置，请核对 · '+guess.title:picks.length?'可核对预览后记住此位置':'没有找到可靠的标题，请手动选择文件和页码。';
          q('.xr-foot small').textContent=display?`${code(fileOf(display.digest).id)} · 第 ${display.page} / ${display.total} 页`:'';
        };
        async function render(digest,n){
          const run=++stamp;
          message('');file.value=digest;page.value=n;display=null;save.disabled=go.disabled=true;img.hidden=true;
          q('.xr-hint').textContent='正在载入预览…';
          try{
            const data=await api('evidence-page',{epoch,paper:r.id,digest,page:n});
            if(run!==stamp||token!==seq||!box.open)return;
            img.src='data:image/jpeg;base64,'+data.jpg;await img.decode();
            if(run!==stamp||token!==seq||!box.open)return;
            page.max=data.total;display={digest,page:n,total:data.total,rect:picks.find(p=>p.digest===digest&&p.page===n)?.rect};
            img.hidden=false;go.disabled=false;
            tray.scrollTop=display.rect?Math.max(0,display.rect[1]*img.clientHeight-tray.clientHeight*.3):0;
            q('[data-xr-prev]').disabled=n<=1;q('[data-xr-next]').disabled=n>=data.total;
            refresh();
          }catch(e){if(run===stamp&&token===seq){message(e.message);q('.xr-hint').textContent='请重新选择文件或输入有效页码。';}}
        }
        file.onchange=()=>render(file.value,1);
        page.onchange=()=>render(file.value,+page.value);
        page.onkeydown=e=>{if(e.key==='Enter')page.blur();};
        q('[data-xr-prev]').onclick=()=>render(file.value,Math.max(1,+page.value-1));
        q('[data-xr-next]').onclick=()=>render(file.value,+page.value+1);
        go.onclick=()=>{if(display)follow(display);};
        async function bindTarget(op){
          if(op==='pin'&&!display)return;
          area.inert=true;
          try{
            const res=await post({op,origin:origin.digest,label:originKey,digest:display?.digest||origin.digest,page:display?.page,revision:saved?.revision||''});
            pins.set(origin.digest,res.saved);saved=res.saved[originKey];
            if(token===seq&&box.open){refresh();message(saved?'手动位置已保存在本地':'已取消手动指定');}
          }catch(e){message(e.message);}
          finally{area.inert=false;}
        }
        save.onclick=()=>bindTarget('pin');remove.onclick=()=>bindTarget('remove');
        await render(best.digest,best.page);
      }
      async function switchTab(id,o=null){
        const token=++seq;
        for(const b of $$('[data-xr-tab]',box))b.setAttribute('aria-pressed',String(b.dataset.xrTab===id));
        box.classList.toggle('with-figure',id==='links'&&!!o);
        content.textContent='正在读取本地文献…';message('');
        try{
          if(id==='files')filesView();
          else if(id==='refs')await refsView(token,o?.ids);
          else if(id==='back')await ReadingPlus.reverse(r,content,box,pane);
          else await linksView(token,o);
        }catch(e){if(token===seq){content.textContent='';message(e.message);}}
      }
      for(const b of $$('[data-xr-tab]',box))b.onclick=()=>switchTab(b.dataset.xrTab);
      switchTab(tab,ref);
    }
    toolbar.onclick=()=>panel(files.length>1?'files':'refs');
    function hit(e,sheet){
      const labels=sheetLabels.get(sheet);
      if(!labels?.length)return;
      const base=sheet.getBoundingClientRect(),px=e.clientX-base.left,py=e.clientY-base.top;
      return labels.find(({x,y,w,h})=>px>=x-1&&px<=x+w+1&&py>=y-1&&py<=y+h+1)?.b;
    }
    async function nativeJump(location,doc){
      try{
        const dst=typeof location==='string'?await doc.getDestination(location):location;
        const n=Number.isInteger(dst[0])?dst[0]+1:await doc.getPageIndex(dst[0])+1;
        if(getDoc()!==doc||disposed||n<1||n>doc.numPages)return;
        const pg=await doc.getPage(n),view=pg.getViewport({scale:1});
        const top=dst[1]?.name==='XYZ'?dst[3]:dst[1]?.name==='FitH'?dst[2]:null;
        const y=Number.isFinite(top)?view.convertToViewportPoint(0,top)[1]/view.height:null;
        if(getDoc()===doc&&!disposed)jump({page:n,digest:activeFile().digest,rect:y===null?undefined:[.07,y,.8,y+.016]},true);
      }catch{notify('此 PDF 中的链接没有可用目标');}
    }
    async function followLink(reference,button,doc){
      const f=activeFile();if(!f||disposed||!doc||getDoc()!==doc)return;
      indicate(null);
      if(reference.math||(reference.eq&&r.files.length)){
        Folio.math(r,pane,reference,()=>eq.open({eq:reference.eq,native:button.dest?()=>nativeJump(button.dest,doc):null}));return;
      }
      if(reference.eq){
        eq.open({eq:reference.eq,native:button.dest?()=>nativeJump(button.dest,doc):null});return;
      }
      if(reference.key){
        if(f===r&&files.some(o=>o.kind==='补充材料')&&(reference.supplement||/^[NM]/.test(reference.key))){
          const token=++navigation,ref=reference.supplement?reference:{...reference,supplement:'sup'};
          const picks=await candidates(f,ref,true);
          if(disposed||getDoc()!==doc||token!==navigation)return;
          const chosen=pins.get(f.digest)?.[key(ref)];
          const strong=picks.filter(x=>fileOf(x.digest)?.kind==='补充材料'&&x.confidence>=3);
          const dest=chosen&&fileOf(chosen.digest)?chosen:strong.length===1?strong[0]:null;
          if(dest){
            if(dest.digest!==f.digest&&!same&&!modal.classList.contains('pair')){
              const target=dest.rect?{...dest,proof:[dest.rect]}:dest;
              openSupplement(r.id,dest.digest,pane.snapshot?.(),target);
            }else jump(dest,true);
            return;
          }
          panel('links',ref);return;
        }
        if(/^[AS]/.test(reference.key)){
          const token=++navigation;
          const hits=await candidates(f,reference,true);
          if(disposed||getDoc()!==doc||token!==navigation)return;
          const chosen=pins.get(f.digest)?.[key(reference)];
          const strong=hits.filter(x=>x.confidence>=3);
          if(chosen&&fileOf(chosen.digest)){jump(chosen,true);return;}
          if(strong.length===1){jump(strong[0],true);return;}
          if(!strong.length&&button.dest)return nativeJump(button.dest,doc);
        }
        if(!reference.supplement&&/^[FT]/.test(reference.key)){
          const token=++navigation;
          try{
            const data=await api('atlas/'+r.id,{epoch,digest:f.digest});
            if(token!==navigation||disposed||getDoc()!==doc)return;
            const ix=data.items.findIndex(x=>x.label==='main:'+reference.key);
            if(ix>=0&&!data.saved?.includes(key(reference))){
              const item={...data.items[ix],index:ix,f};
              if(item.parts?.[reference.part])return Atlas.open(r.id,f.digest,item.label,reference.part);
              Floating.pin(r,item,()=>jump({digest:f.digest,page:item.page,rect:item.rect},true),
                           ()=>panel('links',reference),pane);
              return;
            }
          }catch{if(disposed||getDoc()!==doc)return;}
        }
        panel('links',reference);return;
      }
      if(reference.ids){
        try{
          const entries=availableRefs(await index(f),reference.ids);
          if(getDoc()!==doc||disposed)return;
          if(entries.length===1){
            jump({...entries[0],digest:f.digest},true);
            notify('参考文献 '+reference.raw+(entries[0].matches.length?' · 匹配 '+entries[0].matches.map(code).join(' / '):''));
            return;
          }
          if(entries.length>1){panel('refs',reference);return;}
        }catch{if(disposed||getDoc()!==doc)return;}
      }
      if(button.dest)return nativeJump(button.dest,doc);
      panel('refs',reference);
    }
    async function nativeAnnotations(doc,sheet,layer,base,buttons,add){
      try{
        const pg=await doc.getPage(+sheet.dataset.n);
        const annotations=await pg.getAnnotations({intent:'display'});
        if(disposed||!layer.isConnected||doc!==getDoc())return;
        const view=pg.getViewport({scale:base.width/pg.getViewport({scale:1}).width});
        for(const link of annotations){
          if(link.subtype!=='Link'||!link.dest||!link.rect)continue;
          const [a,b,c,d]=view.convertToViewportRectangle(link.rect);
          const x=Math.min(a,c),y=Math.min(b,d),w=Math.abs(a-c),h=Math.abs(b-d);
          if(w<1||h<1||w>base.width*.92||h>base.height*.15)continue;
          const other=buttons.find(o=>x<o.x+o.w&&x+w>o.x&&y<o.y+o.h&&y+h>o.y);
          if(other){other.b.dest=link.dest;continue;}
          const t=add({raw:'PDF 内嵌链接'},x,y,w,h);
          t.dest=link.dest;t.dataset.nativeLink='';
        }
      }catch{/* Some PDFs have an incomplete annotations dictionary. */}
    }
    function link(sheet){
      const layer=$('.textLayer',sheet);
      if(!layer)return;
      const doc=getDoc(),spans=$$('span:not(.markedContent)',layer);
      const ranges=[],buttons=[];
      let text='';
      for(const span of spans){
        const node=span.firstChild;
        if(node?.nodeType!==Node.TEXT_NODE||!node.length)continue;
        ranges.push({node,start:text.length,end:text.length+node.length});
        text+=node.nodeValue+(span.nextSibling?.nodeName==='BR'?'\n':'');
      }
      const formulas=Equations.refs(text);
      const titles=captions(text);
      const refs=[...Folio.refs(text).filter(x=>x.math!=='appendix'||!titles.some(o=>o.key.startsWith('A')&&o.start<x.end&&o.end>x.start)),...formulas,...titles,...citations(text,ranges).filter(
        c=>!formulas.some(a=>a.start<c.end&&a.end>c.start))];
      const base=sheet.getBoundingClientRect();
      // Measure all text ranges before inserting buttons to avoid a layout pass per citation.
      let targets=document.createDocumentFragment();
      const add=(ref,x,y,w,h)=>{
        const b=document.createElement('button');
        b.className='figure-link';b.type='button';b.xr=ref;
        if(ref.key){b.dataset.key=ref.key;b.dataset.supplement=ref.supplement;}
        if(ref.math)b.dataset.math=ref.math;
        if(ref.eq)b.dataset.eqRef=ref.eq;
        if(ref.ids)b.dataset.cite=ref.ids.join(',');
        b.setAttribute('aria-label','定位 '+ref.raw);
        b.style.cssText=`left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
        b.onclick=e=>{if(ref.key&&e.shiftKey)panel('links',ref);else followLink(ref,b,doc);};
        b.onfocus=()=>indicate(b);b.onblur=()=>indicate(null);
        buttons.push({b,x,y,w,h});targets.append(b);
        return b;
      };
      for(const ref of refs){
        const first=ranges.find(x=>x.end>ref.start),last=ranges.find(x=>x.end>=ref.end);
        if(!first||!last||ref.start<first.start||ref.end<last.start)continue;
        const range=document.createRange();
        range.setStart(first.node,ref.start-first.start);range.setEnd(last.node,ref.end-last.start);
        const boxes=[];
        for(const rect of range.getClientRects()){
          if(!rect.width||!rect.height)continue;
          const prev=boxes.at(-1);
          if(prev&&Math.abs(prev.top-rect.top)<4&&rect.left<=prev.right+6)prev.right=Math.max(prev.right,rect.right);
          else boxes.push({left:rect.left,top:rect.top,right:rect.right,height:rect.height});
        }
        for(const rect of boxes)add(ref,rect.left-base.left,rect.top-base.top,rect.right-rect.left,rect.height);
      }
      sheet.append(targets);
      targets=sheet;
      sheetLabels.set(sheet,buttons);
      nativeAnnotations(doc,sheet,layer,base,buttons,add);
    }
    container.addEventListener('pointermove',e=>indicate(e.buttons||container.dataset.ink?null:hit(e,e.target.closest('.sheet'))));
    container.addEventListener('pointerleave',()=>indicate(null));
    container.addEventListener('scroll',()=>indicate(null,true),{passive:true});
    // A local rasterized page is placed at the clicked point at native resolution.
    // This covers both vector plots and raster figures without changing reading zoom.
    container.addEventListener('dblclick',async e=>{
      const sheet=e.target.closest('.sheet');
      if(!sheet||container.dataset.ink||(!e.altKey&&e.target.closest('.textLayer span'))||!activeFile()||!$('canvas[data-rendered]',sheet))return;
      e.preventDefault();e.stopPropagation();indicate(null);
      const f=activeFile(),n=+sheet.dataset.n,base=sheet.getBoundingClientRect();
      const x=(e.clientX-base.left)/base.width,y=(e.clientY-base.top)/base.height;
      const box=document.createElement('dialog');
      box.className='xr-magnify';dialog=box;
      box.innerHTML=`<header><b>局部放大 · 第 ${n} 页</b><small>拖动图片平移</small>
        <button class="plain" data-xr-zoom="-1">−</button><button class="plain" data-xr-zoom="1">＋</button>
        <button class="plain" data-xr-close aria-label="关闭">${icon('close')}</button></header>
        <div class="xr-tray"><img alt="PDF 局部放大" draggable="false" hidden></div>`;
      document.body.append(box);box.showModal();box.onclose=()=>box.remove();
      $('[data-xr-close]',box).onclick=()=>box.close();
      const tray=$('.xr-tray',box),img=$('img',box);
      let zoom=2.4,drag;
      function draw(cx,cy){
        img.style.width=Math.round(tray.clientWidth*zoom)+'px';
        tray.scrollLeft=cx*img.offsetWidth-tray.clientWidth*.5;tray.scrollTop=cy*img.offsetHeight-tray.clientHeight*.5;
      }
      try{
        const data=await api('crossref/'+r.id,{op:'magnify',epoch,origin:f.digest,digest:f.digest,page:n},true);
        if(!box.open)return;
        const url=URL.createObjectURL(data);
        try{img.src=url;await img.decode();img.hidden=false;draw(x,y);}
        finally{URL.revokeObjectURL(url);}
      }catch(err){tray.textContent=err.message;return;}
      for(const b of $$('[data-xr-zoom]',box))b.onclick=()=>{
        zoom=Math.max(1,Math.min(6,zoom+Number(b.dataset.xrZoom)*.5));
        draw((tray.scrollLeft+tray.clientWidth/2)/img.offsetWidth,(tray.scrollTop+tray.clientHeight/2)/img.offsetHeight);
      };
      img.onpointerdown=e=>{img.setPointerCapture(e.pointerId);drag=[e.clientX+tray.scrollLeft,e.clientY+tray.scrollTop];};
      img.onpointermove=e=>{if(drag){tray.scrollLeft=drag[0]-e.clientX;tray.scrollTop=drag[1]-e.clientY;}};
      img.onpointerup=img.onpointercancel=()=>drag=null;
      img.ondblclick=()=>box.close();
    },true);
    return {link,jump,activate:(e,sheet)=>{const b=hit(e,sheet);if(e.shiftKey&&b?.xr?.key)panel('links',b.xr);else b?.click();},close:()=>{disposed=true;clearHover();clearFollow?.();indicate(null,true);eq.close();dialog?.close();known.clear();}};
  }
  return {bind,captions};
})();
