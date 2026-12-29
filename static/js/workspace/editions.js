'use strict';
// File and journal defaults are independent for reading, comparing and viewing supplements.
const Editions=(()=>{
  const match=r=>(r.journal||'').normalize('NFKC').replace(/\b(?:18|19|20)\d{2}\b.*$/,'').replace(/[\s,，·\-/|（(]+$/,'').trim().replace(/\s+/g,' ').slice(0,160);
  const style=(p,z,crop,portion)=>({
    columns:p.columns===2?2:1,continuous:p.continuous!==false,fitPage:!!p.fitPage,
    columnMode:p.columnMode||'normal',tone:p.tone||'white',zoom:Math.max(.2,Math.min(4,z||1)),
    crop,portion:Math.max(28,Math.min(73,portion))
  });
  const pending=new Map();
  const mode=()=>modal.classList.contains('same-paper')?'supp':modal.classList.contains('pair')?'pair':'single';
  const labels={single:'并排笔记',supp:'正文与附件',pair:'双篇对读'};
  function bind(pane,r,active,apply){
    const space=pane.closest('.workspace'),epoch=state.epoch;
    const group=mode(),journal=match(r);
    const jkey='journal:'+group+':'+journal.toLowerCase();
    const key=digest=>'paper:'+group+':'+digest;
    const table=()=>state.editions??={};
    const portion=()=>parseFloat(space.style.getPropertyValue('--portion'))||(group==='single'?59:50);
    function current(){
      const x=pane.snapshot?.();if(!x?.digest)return;
      return style(pane.prefs,x.zoom,Comfort.stored('reader.trim.'+x.digest,{}),portion());
    }
    async function write(name,value){
      if(!name||epoch!==state.epoch)return;
      if(value)table()[name]=value;else delete table()[name];
      const task=(pending.get(name)||Promise.resolve()).catch(()=>{}).then(()=>api('reading-log',{epoch,op:'style',name,style:value,remove:!value},false,true));
      pending.set(name,task);
      try{await task;}finally{if(pending.get(name)===task)pending.delete(name);}
    }
    function remember(){
      const f=active(),value=current();
      if(!f||!value||pane.classList.contains('split-copy')||Replay.playing())return;
      write(key(f.digest),value).catch(()=>toast('版式尚未写入文献库，请重新保存。'));
    }
    function install(digest,value){
      const k='reader.trim.'+digest;
      if(Object.keys(value.crop||{}).length)localStorage.setItem(k,JSON.stringify(value.crop));
      else localStorage.removeItem(k);
    }
    function load(digest){
      const own=table()[key(digest)],preset=table()[jkey];
      const prior=localStorage.getItem('pdfview.'+digest)||localStorage.getItem('pdfzoom.'+digest);
      const value=own||(!prior&&preset);
      if(!value)return null;
      install(digest,value);
      if(!pane.classList.contains('other-reader')&&!pane.classList.contains('split-copy')){
        space.editionRatio=value.portion;space.editionWidth?.(value.portion);
      }
      return value;
    }
    async function manage(){
      const file=active(),value=current();
      if(!file||!value)return toast('请等 PDF 加载完成');
      const own=key(file.digest),saved=table()[jkey];
      const explain=x=>[({normal:'普通',crop:'去白边',column:'逐栏',auto:'自适应'})[x.columnMode],
        ({white:'纯白',warm:'暖白',cream:'浅米',night:'深灰'})[x.tone],
        x.fitPage?'整页':Math.round(x.zoom*100)+'%', '左侧 '+Math.round(x.portion)+'%'].join(' · ');
      const d=TempStack.panel('阅读版式',`<div class="ed-sheet">
        <small>当前 PDF · ${labels[group]}</small><p>${esc(explain(value))}</p>
        <small>翻页方式、纸张、缩放、裁边和分栏宽度会按文件记住。</small>
        <div><button data-ed-save>记住当前版式</button><button data-ed-default>恢复默认</button></div>
        <section><strong>${esc(journal||'尚未填写期刊')}</strong>
          <p>${saved?esc(explain(saved)):'可以将当前版式用于这本期刊中还没设置过的 PDF。'}</p>
          <div>${journal?'<button data-ed-journal class="primary">'+(saved?'更新期刊版式':'保存为期刊版式')+'</button>':''}
          ${saved?'<button data-ed-apply>用于这篇</button><button data-ed-clear>移除期刊版式</button>':''}</div>
        </section><small>不同阅读模式分别保存，期刊版式不含页码、笔记或自定义阅读区域。</small></div>`);
      d.querySelector('.ed-sheet').onclick=async e=>{
        const b=e.target.closest('button');if(!b||active()!==file||b.disabled)return;
        b.disabled=true;
        try{
          if(b.hasAttribute('data-ed-journal'))await write(jkey,value);
          else if(b.hasAttribute('data-ed-clear'))await write(jkey,null);
          else{
            const next=b.hasAttribute('data-ed-default')?style(Comfort.viewDefault,1,{},group==='single'?59:50):
              b.hasAttribute('data-ed-apply')?saved:value;
            await write(own,next);
            if(next!==value&&active()===file&&pane.isConnected){
              install(file.digest,next);space.editionWidth?.(next.portion);apply(next);
            }
          }
          d.close();toast('版式已更新');
        }catch(err){b.disabled=false;$('[role=alert]',d).textContent=err.message;}
      };
    }
    pane.edition={remember,manage,load};
    return pane.edition;
  }
  function menu(pop,pane){
    if(!pane.edition)return;
    const b=document.createElement('button');b.dataset.edMenu='';b.textContent='本篇与期刊版式…';b.className='plain';
    b.onclick=e=>{e.stopPropagation();pop.hidePopover();pane.edition.manage();};
    $('.ro-tones',pop)?.after(b);
  }
  return {bind,menu};
})();
