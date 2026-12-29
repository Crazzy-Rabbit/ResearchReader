'use strict';
// Custom regions are overlays on the uncropped PDF.js viewport. Store fractions, never screen pixels.
const ReadRegions=(()=>{
  const call=(op,digest,fields={})=>api('reading-regions',{epoch:state.epoch,digest,op,...fields});
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
  const blocks=boxes=>boxes?.length?boxes.map(([left,top,right,bottom])=>({kind:'region',left,top,right,bottom})):null;
  function bind(pane,getDoc,apply){
    let data=null,editor=null;
    function load(){
      const digest=pane.snapshot()?.digest;
      if(!digest)return Promise.resolve({});
      if(data?.digest!==digest){
        const request=call('list',digest).then(result=>result.pages);
        data={digest,request};
        request.catch(()=>{if(data?.request===request)data=null;});
      }
      return data.request;
    }
    async function custom(n){
      try{return blocks((await load())[n]?.boxes);}
      catch{return null;}
    }
    const onChange=async e=>{
      const {digest,page,row,owner}=e.detail;
      if(owner===pane||data?.digest!==digest)return;
      const request=data.request;
      try{
        const pages=await request;
        if(data?.request!==request||(pages[page]?.revision||0)>=row.revision)return;
        pages[page]=row;
        apply(page,blocks(row.boxes),false);
      }catch{/* The next page load can retry. */}
    };
    document.addEventListener('regionchange',onChange);
    async function edit(){
      const doc=getDoc(),pos=pane.snapshot();
      if(!doc||!pos?.digest||editor?.open)return;
      const {page,digest}=pos;
      const d=editor=TempStack.panel('自定义阅读区域',`
        <div class="rg-grid">
          <div class="rg-preview">
            <div class="rg-page"><canvas aria-label="本页原文"></canvas><div class="rg-boxes"></div></div>
          </div>
          <div class="rg-controls">
            <div class="rg-head"><b>第 ${page} 页</b><button class="plain" data-rg-detect>自动划分</button></div>
            <p>在原文上拖出区域，按编号依次阅读。拖动选框移动，拖动四角调整大小。按住 Shift 可在框内另画。</p>
            <div class="rg-seq"><b>阅读顺序</b><span></span></div>
            <div class="rg-list" aria-label="阅读区域顺序"></div>
            <div class="rg-tools"><button class="plain" data-rg-undo>撤销</button><button class="plain" data-rg-empty>清空选框</button></div>
            <div class="rg-error" role="alert">正在读取原页…</div>
            <footer><button class="plain" data-rg-clear>恢复自动</button><button class="primary" data-rg-save>应用并阅读</button></footer>
          </div>
        </div>`);
      d.classList.add('rg-editor');
      const q=sel=>$(sel,d),view=q('.rg-page'),canvas=q('canvas'),overlay=q('.rg-boxes'),
        preview=q('.rg-preview'),list=q('.rg-list'),err=q('.rg-error'),undo=q('[data-rg-undo]'),
        empty=q('[data-rg-empty]'),detect=q('[data-rg-detect]'),clear=q('[data-rg-clear]'),save=q('[data-rg-save]');
      let render,pg,ready=false,busy=false,boxes=[],index=-1,original,pages,gesture,analysis,task=0;
      const valid=()=>d.open&&getDoc()===doc&&pane.snapshot()?.digest===digest;
      const history=[];
      const copy=()=>({boxes:boxes.map(a=>a.slice()),index});
      const remember=state=>{history.push(state);if(history.length>50)history.shift();};
      function state(){
        undo.disabled=busy||!history.length;
        empty.disabled=busy||!boxes.length;
        detect.disabled=busy||!ready;
        clear.disabled=busy||!original?.boxes?.length;
        save.disabled=busy||!boxes.length;
      }
      function fit(){
        if(!pg)return;
        const base=pg.getViewport({scale:1});
        const k=Math.min((preview.clientWidth-20)/base.width,(preview.clientHeight-20)/base.height);
        view.style.width=base.width*k+'px';view.style.height=base.height*k+'px';
      }
      const observer=new ResizeObserver(fit);observer.observe(preview);
      d.addEventListener('close',()=>{render?.cancel();observer.disconnect();canvas.width=canvas.height=0;editor=null;});
      d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
      const css=([x,y,u,v])=>`left:${x*100}%;top:${y*100}%;width:${(u-x)*100}%;height:${(v-y)*100}%`;
      function paint(){
        overlay.innerHTML=boxes.map((rect,i)=>`<div class="rg-frame" data-rg-i="${i}" data-active="${i===index}" style="${css(rect)}"><b>${i+1}</b>
          ${i===index?['nw','ne','sw','se'].map(k=>`<i data-rg-grip="${k}"></i>`).join(''):''}</div>`).join('');
        q('.rg-seq span').textContent=boxes.length+' 个区域';
        list.innerHTML=boxes.map(([x,y,u,v],i)=>{
          const label=u-x>.65?'通栏':(x+u)/2<.39?'左侧':(x+u)/2>.61?'右侧':'中间';
          return `<div class="rg-row" data-rg-row="${i}" data-active="${i===index}">
            <button data-rg-select aria-label="选择区域 ${i+1}"><b>${i+1}</b>${label}</button>
            <button data-rg-up title="上移" aria-label="上移区域 ${i+1}" ${i?'':'disabled'}>↑</button>
            <button data-rg-down title="下移" aria-label="下移区域 ${i+1}" ${i===boxes.length-1?'disabled':''}>↓</button>
            <button data-rg-remove title="删除" aria-label="删除区域 ${i+1}">×</button></div>`;
        }).join('')||'<p>请在左侧拖出第一个区域，或点击「自动划分」。</p>';
        list.children[index]?.scrollIntoView({block:'nearest'});
        state();
      }
      function action(i,op){
        if(!ready||busy||i<0||i>=boxes.length||gesture)return;
        ++task;
        if(op!=='select')remember(copy());
        index=i;
        if(op==='remove'){boxes.splice(i,1);index=Math.min(i,boxes.length-1);}
        if(op==='up'||op==='down'){
          index=i+(op==='up'?-1:1);
          [boxes[i],boxes[index]]=[boxes[index],boxes[i]];
        }
        err.textContent='';paint();
      }
      list.onclick=e=>{
        const row=e.target.closest('[data-rg-row]'),b=e.target.closest('button');
        if(!row||!b)return;
        const op=['up','down','remove','select'].find(k=>b.hasAttribute('data-rg-'+k));
        action(+row.dataset.rgRow,op);
        if(op==='select')overlay.focus({preventScroll:true});
      };
      function replace(arr){
        ++task;remember(copy());boxes=arr;index=boxes.length?0:-1;err.textContent='';paint();
      }
      empty.onclick=()=>replace([]);
      undo.onclick=()=>{
        if(!history.length||busy||gesture)return;
        ++task;({boxes,index}=history.pop());err.textContent='';paint();
      };
      detect.onclick=async()=>{
        const run=++task;
        try{
          err.textContent='正在分析本页…';
          if(!analysis){
            const low=document.createElement('canvas');
            low.width=360;low.height=Math.round(360*canvas.height/canvas.width);
            const ctx=low.getContext('2d');
            ctx.drawImage(canvas,0,0,low.width,low.height);
            analysis=await AutoColumn.measure(pg,ctx.getImageData(0,0,low.width,low.height));
          }
          if(valid()&&task===run)replace(analysis.map(p=>[p.left,p.top,p.right,p.bottom]).filter(a=>a[2]-a[0]>=.1&&a[3]-a[1]>=.025).slice(0,32));
        }catch{err.textContent='本页不易划分，请手动框选。';}
      };
      const xy=e=>{
        const b=overlay.getBoundingClientRect();
        return [clamp((e.clientX-b.left)/b.width),clamp((e.clientY-b.top)/b.height)];
      };
      overlay.tabIndex=0;
      overlay.onpointerdown=e=>{
        if(!ready||busy||gesture||e.button!==0)return;
        e.preventDefault();++task;err.textContent='';
        overlay.focus({preventScroll:true});
        const hit=e.shiftKey?null:e.target.closest('[data-rg-i]');
        if(!hit&&boxes.length>=32){err.textContent='一页最多 32 个区域。';return;}
        const [x,y]=xy(e);
        gesture={pointer:e.pointerId,x,y,mode:hit?(e.target.dataset.rgGrip||'move'):'draw',before:copy()};
        overlay.setPointerCapture(e.pointerId);
        if(hit)index=+hit.dataset.rgI;
        else{index=boxes.length;boxes.push([x,y,x,y]);}
        paint();
      };
      function move(e){
        const g=gesture;
        if(!g||g.pointer!==e.pointerId)return;
        const [x,y]=xy(e),m=g.mode;
        if(m==='draw')boxes[index]=[Math.min(g.x,x),Math.min(g.y,y),Math.max(g.x,x),Math.max(g.y,y)];
        else{
          const [a,b,u,v]=g.before.boxes[index];
          if(m==='move'){
            const dx=clamp(x-g.x,-a,1-u),dy=clamp(y-g.y,-b,1-v);
            boxes[index]=[a+dx,b+dy,u+dx,v+dy].map(x=>clamp(x));
          }else boxes[index]=[m.endsWith('w')?Math.min(x,u-.1):a,m[0]==='n'?Math.min(y,v-.025):b,
                               m.endsWith('e')?Math.max(x,a+.1):u,m[0]==='s'?Math.max(y,b+.025):v].map(x=>clamp(x));
        }
        overlay.children[index].style.cssText=css(boxes[index]);
      }
      overlay.onpointermove=move;
      overlay.onpointerup=e=>{
        if(e.pointerId!==gesture?.pointer)return;
        move(e);
        const [x,y,u,v]=boxes[index],g=gesture;
        gesture=null;
        if(u-x<.099999||v-y<.024999){
          ({boxes,index}=g.before);err.textContent='请拖出更大的区域。';
        }else if(boxes[index].some((x,i)=>x!==g.before.boxes[index]?.[i]))remember(g.before);
        paint();
      };
      overlay.onlostpointercapture=()=>{if(gesture){({boxes,index}=gesture.before);gesture=null;paint();}};
      d.addEventListener('keydown',e=>{
        if(e.key==='Escape')return;
        if(e.key==='Delete'&&index>=0){e.preventDefault();action(index,'remove');}
        if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo.click();}
        e.stopPropagation();
      });
      async function submit(remove){
        if(!valid()||!ready||busy||gesture)return;
        busy=true;++task;state();err.textContent='正在保存…';
        try{
          const row=await call(remove?'clear':'save',digest,{page,revision:original?.revision||0,boxes});
          pages[page]=row;
          document.dispatchEvent(new CustomEvent('regionchange',{detail:{digest,page,row,owner:pane}}));
          if(!valid())return;
          d.close();apply(page,blocks(row.boxes),true);
        }catch(e){err.textContent=e.message;busy=false;state();}
      }
      save.onclick=()=>submit(false);
      clear.onclick=async()=>{
        if(await ask('恢复本页自动划分？','会移除本页的自定义区域，保留其他页面和原文批注。','恢复自动'))submit(true);
      };
      state();
      try{
        [pg,pages]=await Promise.all([doc.getPage(page),load()]);
        if(!valid())return;
        fit();
        const base=pg.getViewport({scale:1}),vp=pg.getViewport({scale:Math.min(1650/base.width,2050/base.height)});
        canvas.width=Math.ceil(vp.width);canvas.height=Math.ceil(vp.height);
        render=pg.render({canvas,viewport:vp});
        await render.promise;
        render=null;
        if(!valid())return;
        original=pages[page];boxes=original?.boxes?.map(a=>a.slice())||[];
        index=boxes.length?0:-1;ready=true;err.textContent='';paint();view.dataset.ready='';
      }catch(e){if(valid())err.textContent=e.message||'暂时无法打开原页。';}
    }
    function reset(){data=null;editor?.close();}
    return {custom,edit,reset,close(){reset();document.removeEventListener('regionchange',onChange);}};
  }
  return {bind};
})();
