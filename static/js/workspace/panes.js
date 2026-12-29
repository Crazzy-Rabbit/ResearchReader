'use strict';
const Panes=(()=>{
  function rail(strip,list,tabs){
    const auto=localStorage.getItem('panes.auto')!=='off';
    const button=document.createElement('button');
    button.className='plain pn-auto';button.innerHTML=icon('pin');
    $('.su-toggle',strip).after(button);
    const set=on=>{
      modal.classList.toggle('pn-auto-hide',on);
      button.setAttribute('aria-pressed',String(!on));
      button.title=button.ariaLabel=on?'固定展开垂直标签栏':'自动收起，悬停展开';
    };
    set(auto);
    button.onclick=()=>{
      const on=!modal.classList.contains('pn-auto-hide');
      set(on);localStorage.setItem('panes.auto',on?'on':'off');
    };
    $$('.paper-tab',list).forEach((node,i)=>{
      const t=tabs[i];
      node.dataset.mini=t.mode==='pair'?'⇄':t.mode==='supp'?'附':String(t.id).padStart(3,'0');
      node.title=code(t.id)+' · '+node.title;
    });
    for(const b of $$('.ln-group',list))b.dataset.mini=Array.from($('span',b).textContent).slice(0,2).join('');
    const quick=document.createElement('button');
    quick.className='plain pn-quick';quick.innerHTML=icon('search');
    quick.title=quick.ariaLabel='快速切换 · Ctrl+P';
    quick.onclick=()=>Switcher.open();$('.su-space',strip).after(quick);
  }

  const layouts={one:['单页',1],rows:['上下',2],columns:['左右',2],three:['主次三区',3],four:['四宫格',4]};
  function mount(r,initial){
    const stack=$('.reading-stack',modal),primary=$('.reader',stack),space=stack.closest('.workspace');
    const btn=document.createElement('button');
    btn.type='button';btn.className='plain';btn.dataset.splitPdf='';
    btn.title='多区域对照 · 同一篇论文的独立位置';
    $('[data-focus-paper]',modal).before(btn);
    const size=n=>stack.style.setProperty('--top-space',Math.min(73,Math.max(27,n))+'%');
    function install(mode,positions=[],ratio=50,manual=[]){
      const [,count]=layouts[mode];
      const current=$$('.reader',stack);
      const active=$('.selected-pane',stack);
      const start=primary.snapshot()||{digest:r.digest,page:1};
      for(const el of current.slice(count)){
        el.dispatchEvent(new Event('readerclose'));el.remove();
      }
      $('.split-grab',stack)?.remove();
      stack.dataset.regions=mode;
      stack.classList.toggle('divided',count>1);
      size(ratio);
      for(let i=0;i<count;i++){
        if(current[i]){
          const pos=positions[i],view=current[i];
          if(pos&&(manual[i]||view.snapshot()?.page!==pos.page||view.snapshot()?.digest!==pos.digest))$('[data-part=paper-view]',view).jumpSource(pos);
          continue;
        }
        const copy=document.createElement('div');
        copy.className='reader other-reader split-copy';if(i>1)copy.dataset.region=i;
        stack.append(copy);attachReader(copy,r,positions[i]||start);
      }
      if(count===2){
        const grip=document.createElement('div'),vert=mode==='columns';
        grip.className='split-grab';grip.tabIndex=0;grip.setAttribute('role','separator');
        grip.setAttribute('aria-orientation',vert?'vertical':'horizontal');
        grip.setAttribute('aria-label','调整阅读区域大小');
        primary.after(grip);
        grip.onpointerdown=e=>grip.setPointerCapture(e.pointerId);
        grip.onpointermove=e=>{
          if(!grip.hasPointerCapture(e.pointerId))return;
          const rect=stack.getBoundingClientRect();
          size(100*(vert?(e.clientX-rect.left)/rect.width:(e.clientY-rect.top)/rect.height));
        };
        grip.onkeydown=e=>{
          if(!e.key.startsWith('Arrow'))return;
          e.stopPropagation();e.preventDefault();
          size(parseFloat(stack.style.getPropertyValue('--top-space'))+(['ArrowDown','ArrowRight'].includes(e.key)?4:-4));
          StudioTabs.persist();
        };
      }
      $$('.reader .controls',stack).forEach((bar,i)=>bar.dataset.number=i+1+'区');
      if(!active?.isConnected)space.activatePane(primary);
      btn.innerHTML=icon('split')+(count===1?'分屏':count+' 区');
      btn.setAttribute('aria-pressed',String(count>1));
      ToolStrip.refresh();
    }
    btn.onclick=()=>{
      const panes=$$('.reader',stack),positions=panes.map(p=>p.snapshot());
      if(!positions[0])return toast('请等待 PDF 打开');
      const d=TempStack.panel('原文多区域对照',`<div class="pn-layouts">${Object.entries(layouts).map(([key,[title]])=>`<button data-mode="${key}"><i>${'<span></span>'.repeat(layouts[key][1])}</i>${title}</button>`).join('')}</div>
        <p>设置各区起始页，打开后可单独翻页、缩放或切换附件。</p>
        <form class="pn-locations"><div>${[0,1,2,3].map(i=>{
          const p=positions[i]||positions[0],f=r.files.find(x=>x.digest===p.digest);
          const total=(panes[i]||panes[0]).pageCount();
          return `<label>${i+1} 区 · ${esc(f?.kind||'正文')}<input type="number" required min="1" max="${total||1000000}" value="${p.page}"></label>`;
        }).join('')}</div><footer><button type="button" class="plain" data-layouts>布局收藏</button><button class="primary">应用布局</button></footer></form>`);
      d.classList.add('pn-panel');
      $('[data-layouts]',d).onclick=()=>{d.close();FocusUI.shelf(panes[0],'layout');};
      let mode;
      const fields=$$('input',d),chosen=[];
      Promise.all([api('favorite-pages',{op:'list',epoch:state.epoch}),FocusUI.choices(r.id).catch(()=>[])]).then(([{items},spots])=>{
        if(!d.open)return;
        const saved=[...spots,...items.filter(x=>x.paper===r.id)];
        if(!saved.length)return;
        fields.forEach((field,i)=>{
          const menu=document.createElement('select');menu.ariaLabel='第 '+(i+1)+' 区重要页';
          menu.add(new Option('快照 / 重要页',''));
          for(const x of saved)menu.add(new Option((x.digest===r.digest?'正文':'附件')+' p.'+x.page+' · '+(x.title||x.kind),String(x.id)));
          menu.onchange=()=>{
            const x=saved.find(x=>x.id===+menu.value);chosen[i]=x;
            if(x)field.value=x.page;
            field.disabled=!!x;
          };
          field.parentNode.append(menu);
        });
      }).catch(()=>{});

      function select(k){
        mode=k;
        for(const b of $$('[data-mode]',d))b.setAttribute('aria-pressed',String(b.dataset.mode===k));
        fields.forEach((el,i)=>{el.parentNode.hidden=i>=layouts[k][1];el.disabled=el.parentNode.hidden||!!chosen[i];});
      }
      for(const b of $$('[data-mode]',d))b.onclick=()=>select(b.dataset.mode);
      select(stack.dataset.regions==='one'?'rows':stack.dataset.regions);
      $('form',d).onsubmit=e=>{
        e.preventDefault();
        const next=fields.map((el,i)=>{
          const x=chosen[i];
          if(x)return {...x.position,digest:x.digest,page:x.page};
          const p=positions[i]||positions[0];
          return p.page===+el.value?p:{...p,page:+el.value,dy:0,dx:0};
        });
        d.close();
        install(mode,next,parseFloat(stack.style.getPropertyValue('--top-space'))||50,chosen);
        if(layouts[mode][1]>2&&!modal.classList.contains('focus-paper'))$('[data-focus-paper]',modal)?.click();
        StudioTabs.persist();
      };
    };
    install(initial?(initial.regions||'rows'):'one',initial?.positions||[],parseFloat(initial?.ratio)||50);
  }

  function link(space,panes,enabled){
    const views=panes.map(p=>$('[data-part=paper-view]',p));
    const toggle=document.createElement('button');
    toggle.className='plain pn-link';toggle.setAttribute('aria-label','同步滚动正文与附件');
    toggle.title='按当前页差同步滚动，缩放保持独立';
    $('.pair-title',panes[1]).append(toggle);
    let delta=null,leader=-1,queued=0,previous='';
    const position=p=>p.page+Math.max(0,Math.min(.9999,p.dy||0));
    function anchor(){
      const [a,b]=panes.map(p=>p.snapshot());
      if(!a||!b||panes.some(p=>!p.pageCount()))return;
      delta=position(b)-position(a);previous=[a.digest,b.digest,a.zoom,b.zoom].join('|');
    }
    function set(value){
      space.linked=value;leader=-1;delta=null;
      if(value)anchor();
      toggle.setAttribute('aria-pressed',String(value));
      toggle.textContent=value?'已同步':'同步滚动';
    }
    function follow(){
      queued=0;
      if(!space.linked||!space.isConnected)return;
      const [a,b]=panes.map(p=>p.snapshot());
      if(!a||!b||panes.some(p=>!p.pageCount()))return;
      if(delta===null||[a.digest,b.digest,a.zoom,b.zoom].join('|')!==previous){anchor();return;}
      if(leader<0)return;
      const other=panes[1-leader];
      const target=Math.max(1,Math.min(other.pageCount()+.999,position(leader?b:a)+(leader?-delta:delta)));
      const page=Math.floor(target);
      other.follow(page,target-page);
    }
    function schedule(){if(space.linked&&!queued)queued=requestAnimationFrame(follow);}
    panes.forEach((p,i)=>{
      const lead=e=>{if(!e.target.closest('.pn-link')&&!e.ctrlKey)leader=i;};
      for(const k of ['pointerdown','wheel','keydown','focusin'])p.addEventListener(k,lead,{capture:true,passive:true});
      views[i].addEventListener('scroll',()=>{if(leader===i)schedule();},{passive:true});
      $('[data-part=edition]',p).addEventListener('change',()=>{leader=-1;delta=null;});
      p.addEventListener('documentreset',()=>{leader=-1;delta=null;});
      p.addEventListener('pagejump',e=>{if(e.detail.manual)leader=i;if(i===leader)schedule();});
    });
    space.addEventListener('locationchange',()=>{if(space.linked&&delta===null)anchor();});
    space.addEventListener('readerclose',()=>cancelAnimationFrame(queued),{once:true});
    toggle.onclick=()=>{set(!space.linked);StudioTabs.persist();};
    set(!!enabled);
  }
  return {mount,rail,link};
})();
