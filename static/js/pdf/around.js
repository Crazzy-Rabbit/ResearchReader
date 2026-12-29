'use strict';
// Keep the item in view while switching between local passages and mentions.
const Around=(()=>{
  function open(r,point,follow){
    const {digest,page,rect}=point,epoch=state.epoch;
    const kind=point.kind||'E',group=point.group||'main';
    const number=String(point.number||'').replace(/[()\s]/g,'');
    const title=point.name||(number?'公式 ('+number+')':'原文公式');
    const files=[r,...r.files].filter(f=>f.pdf&&f.digest);
    const src=files.find(f=>f.digest===digest);
    if(!src||!rect)return toast('请重新打开原文。');
    const locations=[src,...files.filter(f=>f!==src&&(f===r||f.kind==='补充材料'))];
    const describe=f=>f===r?'正文':f.edition_name||f.alias||f.kind||'附件';
    const pageName=x=>describe(x.f)+' · 第 '+x.page+' 页'+PageAtlas.suffix(x.f.digest,x.page);
    const box=TempStack.panel(esc(title)+' · 上下文',`
      <div class="ar-split">
        <div class="ar-paper">
          <div class="ar-origin"><span></span><button class="plain" data-ar-origin>定位原文</button></div>
          <div class="ar-art"><small>正在载入原图…</small></div>
          <div class="ar-caption"></div>
        </div>
        <div class="ar-read">
          <div class="ar-bar">
            <div class="ar-tabs">
              <button data-ar-tab="near" aria-pressed="true">前后文</button>
              <button data-ar-tab="refs" aria-pressed="false">文中提及</button>
            </div>
            <select aria-label="检索范围" hidden>
              <option value="all">正文和附件</option><option value="here">当前文件</option>
            </select>
          </div>
          <div class="ar-list" tabindex="0"></div>
          <div class="ar-footer">
            <span aria-live="polite"></span>
            <button class="plain" data-ar-prev aria-label="上一段" title="上一段 · ←">${icon('left')}</button>
            <small></small>
            <button class="plain" data-ar-next aria-label="下一段" title="下一段 · →">${icon('right')}</button>
          </div>
        </div>
      </div>`);
    box.classList.add('ar-dialog');
    const q=s=>$(s,box),list=q('.ar-list'),scope=q('select'),status=q('.ar-footer span');
    const anchor={digest,page,rect,f:src};
    q('.ar-origin span').textContent=pageName(anchor);
    q('.ar-caption').textContent=point.caption||'';
    q('.ar-caption').hidden=!point.caption;
    let selected=0,tab='near',near=[],hits=[],shown=[],failed=0,partial=false,scanning=false,done=false;
    const alive=()=>box.open&&state.epoch===epoch;
    function jump(x){
      box.close();
      if(state.epoch!==epoch||!record(r.id)){toast('文献库已变化，请重新打开。');return;}
      follow({...x,digest:x.f.digest});
    }
    q('[data-ar-origin]').onclick=()=>jump(anchor);
    async function image(){
      const art=q('.ar-art'),img=new Image();
      img.alt=title+' · PDF 原图';
      let path;
      try{
        if(kind==='E'){
          const data=await api('equations/'+r.id,{epoch,digest,page,rect,op:'image'},true);
          path=URL.createObjectURL(data);
          img.src=path;
        }else if(point.image)img.src=point.image;
        else{
          const {items}=await api('atlas/'+r.id,{epoch,digest});
          const key=(group==='main'?'main':group)+':'+kind+number;
          const i=items.findIndex(x=>x.page===page&&(x.label===key||x.label==='main:'+kind+number));
          if(i<0)throw Error();
          img.src='/api/atlas/'+r.id+'/'+digest+'/'+i+'/image';
          q('.ar-caption').textContent=items[i].title;
          q('.ar-caption').hidden=false;
        }
        await img.decode();
        if(!alive())return;
        img.title='点一下放大，再点还原';
        img.onclick=()=>img.classList.toggle('ar-zoomed');
        art.replaceChildren(img);
      }catch{if(alive())art.textContent='可点「定位原文」核对本页。';}
      finally{if(path)URL.revokeObjectURL(path);}
    }
    function message(){
      status.textContent=tab==='near'?(!done?'正在提取本页文字…':failed&&!near.length?'未能读取附近文字':'按原文顺序显示，点击段落定位'):
        scanning?'正在查找编号…':(failed?failed+' 份未能读取 · ':'')+(partial?'仅列出前 400 段 · ':'')+'按编号匹配，请核对同名图表或公式';
    }
    function focus(i,scroll=true){
      selected=Math.min(shown.length-1,Math.max(0,i));
      q('[data-ar-prev]').disabled=selected<=0;
      q('[data-ar-next]').disabled=selected>=shown.length-1;
      q('.ar-footer small').textContent=shown.length?(selected+1)+' / '+shown.length:'';
      for(const b of $$('[data-ar-index]',list)){
        const on=+b.dataset.arIndex===selected;
        b.setAttribute('aria-current',String(on));
        if(on&&scroll)b.scrollIntoView({block:'nearest'});
      }
    }
    function show(index=0){
      shown=tab==='near'?near:hits.filter(x=>scope.value==='all'||x.f===src);
      scope.hidden=tab==='near'||locations.length===1;
      list.replaceChildren();
      for(const b of $$('[data-ar-tab]',box))b.setAttribute('aria-pressed',String(b.dataset.arTab===tab));
      let last='';
      for(const [i,row] of shown.entries()){
        if(row.tag&&row.tag!==last){
          const label=document.createElement('h4');label.textContent=last=row.tag;list.append(label);
        }
        const b=document.createElement('button');
        b.dataset.arIndex=i;b.title='定位这一段';
        const text=row.text,k=row.match?text.indexOf(row.match):-1;
        b.innerHTML=`<small>${esc(pageName(row))}</small><p>${k<0?esc(text):
          esc(text.slice(0,k))+'<mark>'+esc(row.match)+'</mark>'+esc(text.slice(k+row.match.length))}</p>`;
        b.onclick=()=>{
          const sel=getSelection();
          if(sel?.isCollapsed!==false||!b.contains(sel.anchorNode))jump(row);
        };
        list.append(b);
      }
      if(!shown.length){
        list.textContent=!done||tab==='refs'&&scanning?'正在查找…':tab==='near'?'此处没有可提取的邻近段落。可点「定位原文」查看完整页面。':
          !number?'这是未编号的原文选区，请使用前后文。':'没有找到明确提及该编号的段落。';
      }
      focus(index);message();
    }
    q('[data-ar-prev]').onclick=()=>focus(selected-1);
    q('[data-ar-next]').onclick=()=>focus(selected+1);
    box.addEventListener('keydown',e=>{
      if(e.target===scope||e.altKey||e.ctrlKey||e.metaKey)return;
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault();e.stopPropagation();focus(selected+(e.key==='ArrowLeft'?-1:1));
      }
    });
    async function read(f){
      try{
        const data=await api('around/'+r.id,{epoch,source:digest,digest:f.digest,page,rect,kind,number,group});
        if(!alive())return;
        if(f===src)near=['before','after'].flatMap(k=>data[k].map(x=>({...x,f,tag:k==='before'?'前文':'后文'})));
        hits.push(...data.hits.map(x=>({...x,f})));
        partial||=data.truncated;
      }catch{failed++;}
    }
    let searched=false;
    async function scan(){
      if(!number||searched||locations.length===1||!done||tab!=='refs'||scope.value!=='all')return;
      searched=scanning=true;message();
      for(const file of locations.slice(1)){
        if(!alive())return;
        await read(file);
        if(alive()&&tab==='refs')show(selected);
      }
      scanning=false;
      if(alive()&&tab==='refs')show(selected);
    }
    scope.onchange=()=>{show();scan();};
    for(const b of $$('[data-ar-tab]',box))b.onclick=()=>{tab=b.dataset.arTab;show();scan();};
    image();show();
    read(src).then(()=>{
      if(!alive())return;
      done=true;
      show(tab==='near'?Math.max(0,near.filter(x=>x.tag==='前文').length-1):0);
      scan();
    });
  }
  return {open};
})();
