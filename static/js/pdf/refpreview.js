'use strict';
// Hover uses PDF text geometry, existing local link indexes and the archived page raster.
const RefPreview=(()=>{
  const clamp=v=>Math.max(0,Math.min(1,v));
  function notes(ranges,base,page,digest){
    if(!ranges.length||!base.width)return [];
    const token=/^(?:\s*)([¹²³⁰⁴-⁹]{1,3}|\d{1,3}|[∗*†‡`※])(?:[.、)]?\s+|(?=[A-Za-z\u3400-\u9fff])|$)/u;
    const loc=r=>r.node.parentElement.getBoundingClientRect();
    const lines=[];
    for(const [i,r] of ranges.entries()){
      const match=token.exec(r.node.data);
      if(!match)continue;
      const box=loc(r);
      if(box.top<base.top+base.height*.58||box.left>base.left+base.width*.66||box.top>base.bottom-9)continue;
      const line=Array.from([r,...ranges.slice(i+1,i+5)]).filter(x=>{
        const b=loc(x);return Math.abs(b.bottom-box.bottom)<box.height*.65&&b.right>box.left;
      }).map(x=>x.node.data).join(' ').trim();
      if(line.length<7||!/\p{L}/u.test(line)||box.height>base.height*.03)continue;
      const marker=match[1].normalize('NFKC');
      const x=(box.left-base.left)/base.width,y=(box.top-base.top)/base.height;
      if(x>.22&&x<.44)continue;
      lines.push({marker,box,y,x,line,page,digest,index:i});
    }
    if(!lines.length)return [];
    const result=[];
    for(const [i,r] of ranges.entries()){
      for(const m of r.node.data.matchAll(/[¹²³⁰⁴-⁹]{1,3}|[∗*†‡`※]|\d{1,3}/gu)){
        const candidates=lines.filter(x=>x.marker===m[0].normalize('NFKC'));
        if(!candidates.length)continue;
        const b=loc(r),entry=candidates.find(x=>x.box.top>b.bottom+2);
        if(!entry)continue;
        if(/^\d/.test(m[0])){
          if(i===0||r.node.data.trim()!==m[0])continue;
          const prev=loc(ranges[i-1]);
          if(b.height>prev.height*.9||b.bottom>prev.bottom-1||Math.abs(prev.right-b.left)>10||b.bottom<prev.top)continue;
        }
        const {x,y,line}=entry;
        const next=lines.find(o=>o.y>y+.008&&Math.abs(o.x-x)<.09);
        const right=lines.some(o=>o.x>.43&&o!==entry)&&x<.22 ? .5 : .97;
        const rows=[];
        let bottom=entry.box.bottom;
        for(const item of ranges.slice(entry.index,entry.index+55)){
          const a=loc(item),aY=(a.top-base.top)/base.height;
          if(aY+0.006<y||a.left<entry.box.left-8||a.left>=base.left+base.width*right)continue;
          if(aY>=Math.min(next?.y-.002||1,y+.115)||a.top-bottom>entry.box.height*1.1)break;
          rows.push(item.node.data.trim());bottom=Math.max(bottom,a.bottom);
        }
        const rect=[Math.max(0,x-.013),Math.max(0,y-.007),right,Math.min(.997,next?.y||1,(bottom-base.top)/base.height+.009)];
        result.push({start:r.start+m.index,end:r.start+m.index+m[0].length,raw:'脚注 '+m[0],
          foot:{page,digest,rect,text:rows.join(' ').trim()||line}});
      }
    }
    return result;
  }
  function bind({pane,container,r,activeFile,getDoc,jump,candidates,refs,saved,native,follow}){
    let tip,hot,hold,leave,serial=0,locked=false,disposed=false;
    const cache=new Map();
    const safe=()=>!disposed&&modal.open&&pane.isConnected;
    const close=()=>{
      clearTimeout(hold);clearTimeout(leave);serial++;locked=false;
      hot?.classList.remove('hover');hot=null;tip?.remove();tip=null;
      container.classList.remove('over-figure');
      pane.dispatchEvent(new CustomEvent('xrhover',{detail:false}));
    };
    const fileName=d=>d===r.digest?'正文':'附件';
    function position(x,y){
      if(!tip)return;
      tip.style.left=Math.max(5,Math.min(pane.clientWidth-tip.offsetWidth-5,x))+'px';
      tip.style.top=Math.max(5,Math.min(pane.clientHeight-tip.offsetHeight-5,y))+'px';
    }
    function pin(value){
      if(!tip)return;
      locked=value;tip.classList.toggle('kept',locked);
      const b=$('[data-peek-pin]',tip);
      b.setAttribute('aria-pressed',String(locked));
      b.textContent=locked?'取消固定':'固定';
      if(locked)clearTimeout(leave);
    }
    function lookup(f,ref){
      const kind=ref.eq?'equation':ref.math,num=ref.eq||ref.num;
      const id=[f.digest,kind,num].join('|');
      if(!cache.has(id))cache.set(id,api('folio',{epoch:state.epoch,op:'math',paper:r.id,digest:f.digest,kind,num})
        .then(data=>data.items).catch(()=>{cache.delete(id);return [];}));
      return cache.get(id);
    }
    async function resolve(b,f){
      const ref=b.xr,doc=getDoc(),page=+b.closest('.sheet')?.dataset.n;
      if(ref.foot)return [ref.foot];
      let result=[];
      if(ref.ids)result=(await refs(f,ref.ids)).map(x=>({...x,digest:f.digest,cite:true}));
      if(ref.key){
        const found=await candidates(f,ref,true);
        const first=saved(f,ref);
        if(first)result.push(first);
        result.push(...found);
      }
      if(ref.math||ref.eq)result.push(...await lookup(f,ref));
      const norm=x=>String(x).replace(/[()\s]/g,'').toLowerCase();
      if(ref.eq&&!result.length){
        const data=await api('equations/'+r.id,{op:'list',digest:f.digest,epoch:state.epoch});
        result.push(...data.items.filter(x=>norm(x.number)===norm(ref.eq)).map(x=>({...x,digest:f.digest})));
      }
      const items=result.filter(x=>x.rect&&x.digest&&x.page);
      if(b.dest){
        const point=await native(b.dest,doc).catch(()=>null);
        if(point?.rect&&!ref.ids)items.unshift({...point,native:true});
      }
      const box=b.closest('.sheet')?.getBoundingClientRect(),src=b.getBoundingClientRect();
      const y=box?(src.top-box.top)/box.height:0;
      const picks=items.filter(x=>x.page!==page||x.digest!==f.digest||Math.abs(x.rect[1]-y)>.018);
      const seen=new Set();
      return (picks.length?picks:items).filter(x=>{
        const key=x.digest+'_'+x.page+'_'+Math.round(150*x.rect[1]);
        return !seen.has(key)&&seen.add(key);
      }).slice(0,40);
    }
    function make(b,list,mod){
      const node=tip=document.createElement('section');
      node.className='xr-peek';node.setAttribute('role','region');node.setAttribute('aria-label','原文预览');
      node.innerHTML=`<header><strong></strong>${b.xr.foot?'<button data-peek-view>原图</button>':''}<button data-peek-pin title="Alt 固定或取消固定"></button>
        <button data-peek-close aria-label="关闭预览">${icon('close')}</button></header>
        <div class="xp-scroll"><div class="xp-frame"></div><div class="xp-source"></div></div>
        <footer><small></small><span class="xp-count"></span>
        ${list.length>1?'<button data-peek-prev aria-label="上一处">‹</button><button data-peek-next aria-label="下一处">›</button>':''}
        ${b.xr.eq||/^[FT]\d/.test(b.xr.key||'')?'<button data-peek-context>上下文</button>':''}
        <button data-peek-jump>前往原文</button></footer>`;
      const frame=$('.xp-frame',node),source=$('.xp-source',node);
      const header=$('header',node),title=$('strong',header),pos=b.getBoundingClientRect(),host=pane.getBoundingClientRect();
      pane.append(node);
      let current=0,generation=0,moved=false;
      const place=()=>{
        if(moved||tip!==node)return;
        const up=pos.top-host.top-node.offsetHeight-8;
        position(pos.left-host.left-20,up<6?pos.bottom-host.top+7:up);
      };
      const update=async()=>{
        const point=list[current],stamp=++generation;
        title.textContent=b.xr.raw+(point.proof?' · 证明':'');
        $('footer small',node).textContent=fileName(point.digest)+' · 第 '+point.page+' 页'+PageAtlas.suffix(point.digest,point.page);
        $('.xp-count',node).textContent=list.length>1?(current+1)+' / '+list.length:'';
        frame.textContent='正在读取原页…';
        source.innerHTML=point.cite?Consult.cite([point]):'';
        if(b.xr.foot){
          source.classList.add('xp-note');
          source.textContent=point.text;frame.hidden=true;
        }
        place();
        const [x,y,x2,y2]=point.rect;
        const rect=(b.xr.foot?point.rect:[x-.022,y-.022,Math.max(x2+.025,x+.51),Math.max(y2+.012,y+(b.xr.eq ? .115 : .143))]).map(clamp);
        try{
          const data=await api('equations/'+r.id,{op:'image',digest:point.digest,page:point.page,rect,epoch:state.epoch},true);
          if(tip!==node||stamp!==generation)return;
          const img=new Image(),url=URL.createObjectURL(data);
          img.alt=title.textContent+' · 原页局部';
          try{img.src=url;await img.decode();}finally{URL.revokeObjectURL(url);}
          if(tip===node&&stamp===generation){frame.replaceChildren(img);place();}
        }catch{if(tip===node&&stamp===generation)frame.textContent=point.text||point.label||'可跳转至原页核对';}
      };
      node.onpointerenter=()=>clearTimeout(leave);
      node.onpointerleave=()=>{if(!locked)indicate(null);};
      node.onclick=e=>{
        if(e.target.matches('.xp-frame img')){
          e.target.classList.toggle('xp-large');pin(true);return;
        }
        const btn=e.target.closest('button');if(!btn)return;
        const d=btn.dataset;
        if('peekClose' in d)return close();
        if('peekPin' in d)return pin(!locked);
        if('peekView' in d){
          frame.hidden=!frame.hidden;source.hidden=!frame.hidden;
          btn.textContent=frame.hidden?'原图':'文字';place();return;
        }
        if('peekJump' in d){const point=list[current];close();jump(point,true);return;}
        if('peekContext' in d){
          const point=list[current],kind=b.xr.eq?'E':b.xr.key[0];
          const number=b.xr.eq||b.xr.key.slice(1);
          close();
          Around.open(r,{...point,kind,number,group:b.xr.supplement||'main',name:b.xr.raw},hit=>jump(hit,true));
          return;
        }
        if('cited' in d){close();follow(btn);return;}
        if('peekNext' in d||'peekPrev' in d){current=(current+('peekNext' in d?1:-1)+list.length)%list.length;update();}
      };
      header.onpointerdown=e=>{
        if(e.target.closest('button')||e.button!==0)return;
        const x=e.clientX-node.offsetLeft,y=e.clientY-node.offsetTop;
        header.setPointerCapture(e.pointerId);
        header.onpointermove=v=>{moved=true;pin(true);position(v.clientX-x,v.clientY-y);};
        header.onlostpointercapture=()=>{header.onpointermove=null;};
      };
      pin(mod);update();
    }
    function indicate(b,force=false,mod=false){
      if(locked)return;
      clearTimeout(leave);
      if(!b&&tip&&!force){
        leave=setTimeout(()=>{if(!locked&&!tip?.matches(':hover')&&!tip?.contains(document.activeElement))close();},280);
        return;
      }
      if(hot===b||(!hot&&!b))return;
      close();
      if(!b)return;
      hot=b;b.classList.add('hover');container.classList.add('over-figure');
      pane.dispatchEvent(new CustomEvent('xrhover',{detail:true}));
      const ticket=serial,f=activeFile();
      hold=setTimeout(async()=>{
        try{
          if(!safe()||!b.isConnected||!f||ticket!==serial||!getSelection().isCollapsed)return;
          const list=await resolve(b,f);
          if(!safe()||ticket!==serial||!b.isConnected||activeFile()!==f||!list.length)return;
          make(b,list,mod);
        }catch{/* Malformed and unindexed destinations still keep the ordinary click action. */}
      },330);
    }
    const key=e=>{
      if(!tip||!safe()||e.repeat||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('input,textarea,[contenteditable=true]'))return;
      if(e.key==='Escape'&&$('dialog[open]:not(#modal)'))return;
      if(e.key==='Escape'||(e.key==='Alt'&&(!locked||pane.matches(':hover')))){
        e.preventDefault();e.stopImmediatePropagation();
        if(e.key==='Escape')close();else pin(!locked);
      }
    };
    const resize=()=>{if(tip)position(tip.offsetLeft,tip.offsetTop);};
    window.addEventListener('keydown',key,true);window.addEventListener('resize',resize);
    return {indicate,reset:close,dispose(){disposed=true;close();cache.clear();window.removeEventListener('keydown',key,true);window.removeEventListener('resize',resize);}};
  }
  return {notes,bind};
})();
