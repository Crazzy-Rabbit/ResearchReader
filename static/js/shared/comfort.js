'use strict';
const Comfort=(()=>{
  const fonts={system:'系统字体',yahei:'微软雅黑',serif:'宋体',mono:'等宽字体'};
  const stacks={system:'"Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI",sans-serif',yahei:'"Microsoft YaHei",sans-serif',serif:'"Songti SC",SimSun,serif',mono:'Consolas,"Microsoft YaHei",monospace'};
  const noteDefault={font:'system',height:1.75,size:14};
  const viewDefault={columns:1,continuous:true,tone:'white',fitPage:false};
  function stored(key,fallback){
    try{return {...fallback,...JSON.parse(localStorage.getItem(key)||'{}')};}catch{return {...fallback};}
  }
  let prefs=stored('reader.typography',noteDefault);
  function apply(){
    const s=document.documentElement.style;
    s.setProperty('--writing-face',stacks[prefs.font]||stacks.system);
    s.setProperty('--writing-h',Number(prefs.height)||1.75);
    s.setProperty('--writing-size',(Number(prefs.size)||14)+'px');
  }
  apply();
  function menu(anchor,pane=null){
    const host=pane||document.body;
    const former=$('.reading-options',host);
    if(former?.matches(':popover-open')){former.hidePopover();return;}
    former?.remove();
    const pop=document.createElement('div');
    pop.className='reading-options';pop.setAttribute('popover','auto');
    const set=pane?.prefs;
    pop.innerHTML=`${pane?`<h3>页面布局</h3>
      <div class="ro-seg"><button data-columns="1">${icon('doc')}单页</button><button data-columns="2">${icon('pair')}双页</button></div>
      <div class="ro-seg"><button data-fit="width">适应宽度</button><button data-fit="page">适应整页</button></div>
      <label class="ro-check"><span>连续滚动</span><input type="checkbox" role="switch" data-flow></label>
      <h3>纸张</h3>
      <div class="ro-tones">${[['white','纯白'],['warm','暖白'],['cream','浅米'],['night','深灰']].map(([v,t])=>`<button data-tone="${v}"><i>Aa</i>${t}</button>`).join('')}</div>`:''}
      <div class="ro-title"><h3>笔记排版</h3><button class="plain" data-resetfont>恢复默认</button></div>
      <select data-typeface aria-label="笔记字体">${Object.entries(fonts).map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select>
      <label class="ro-range">字号<input type="range" min="12" max="25" step="1" data-noteopt="size"><output></output></label>
      <label class="ro-range">行距<input type="range" min="1.2" max="2.4" step=".05" data-noteopt="height"><output></output></label>
      <div class="ro-preview">群体遗传学 · GWAS<br>阅读笔记 Aa 123</div>`;
    if(pane){Immersion.settings(pop);Editions.menu(pop,pane);}
    host.append(pop);
    const font=$('[data-typeface]',pop);
    function paint(){
      if(pane){
        for(const b of $$('[data-columns],[data-fit],[data-tone]',pop)){
          const d=b.dataset;
          const on=d.columns?+d.columns===set.columns:d.tone?d.tone===set.tone:d.fit==='page'?set.fitPage:(!set.fitPage&&pane.scale()===1);
          b.setAttribute('aria-pressed',String(on));
        }
        $('[data-flow]',pop).checked=set.continuous;
      }
      font.value=prefs.font;
      for(const el of $$('[data-noteopt]',pop)){
        el.value=prefs[el.dataset.noteopt];
        el.nextElementSibling.textContent=el.value;
      }
    }
    pop.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      const d=b.dataset;
      if(d.resetfont!==undefined){
        prefs={...noteDefault};apply();localStorage.setItem('reader.typography',JSON.stringify(prefs));
      }else if(pane){
        if(d.columns)set.columns=+d.columns;
        if(d.tone)set.tone=d.tone;
        if(d.fit)set.fitPage=d.fit==='page';
        pane.refreshLayout(!d.tone,!!d.fit||!!d.columns);
      }
      paint();
    };
    pop.oninput=e=>{
      const t=e.target;
      if(t.hasAttribute('data-flow')){
        set.continuous=t.checked;pane.refreshLayout(true,false);paint();return;
      }
      if(t===font)prefs.font=t.value;
      if(t.dataset.noteopt)prefs[t.dataset.noteopt]=Number(t.value);
      apply();localStorage.setItem('reader.typography',JSON.stringify(prefs));paint();
    };
    pop.ontoggle=e=>{if(e.newState==='closed')pop.remove();};
    pop.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();pop.hidePopover();}};
    paint();pop.showPopover();
    const pos=(anchor.classList.contains('ts-tucked')?anchor.parentNode.querySelector('[data-ts=more]'):anchor).getBoundingClientRect();
    pop.style.left=Math.max(8,Math.min(pos.right-pop.offsetWidth,innerWidth-pop.offsetWidth-8))+'px';
    pop.style.top=Math.max(8,Math.min(pos.bottom+7,innerHeight-pop.offsetHeight-8))+'px';
  }
  function tabTools(list,tabs,draw,save,remove){
    let source=null;
    for(const [i,node] of $$('.paper-tab',list).entries()){
      const t=tabs[i],btn=$('.tab-close',node);
      node.draggable=true;
      node.classList.toggle('pinned',!!t.pin);
      const pin=document.createElement('button');pin.className='pin-tab';
      pin.title=t.pin?'取消固定标签':'固定此标签';pin.setAttribute('aria-label',pin.title);
      pin.innerHTML=icon('pin');
      btn.before(pin);btn.hidden=!!t.pin;
      pin.onclick=e=>{
        e.stopPropagation();t.pin=!t.pin;tabs.sort((a,b)=>Number(!!b.pin)-Number(!!a.pin));draw();save();
      };
      node.ondragstart=e=>{
        source=t;e.dataTransfer.setData('text/plain',code(t.id));e.dataTransfer.effectAllowed='move';node.classList.add('moving');
      };
      node.ondragend=()=>{source=null;node.classList.remove('moving');for(const el of $$('.target-tab',list))el.classList.remove('target-tab');};
      node.ondragover=e=>{
        if(!source||!!source.pin!==!!t.pin||source===t)return;
        e.preventDefault();e.dataTransfer.dropEffect='move';node.classList.add('target-tab');
      };
      node.ondragleave=e=>{if(!node.contains(e.relatedTarget))node.classList.remove('target-tab');};
      node.ondrop=e=>{
        e.preventDefault();
        if(!source||source===t||!!source.pin!==!!t.pin)return;
        tabs.splice(tabs.indexOf(source),1);tabs.splice(i,0,source);source=null;draw();save();
      };
      node.onauxclick=e=>{if(e.button===1&&!t.pin){e.preventDefault();remove(t.key);}};
    }
  }
  return {menu,tabTools,viewDefault,stored};
})();
