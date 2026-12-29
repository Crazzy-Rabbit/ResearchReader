'use strict';
const Immersion=(()=>{
  const prefs=Comfort.stored('reader.immersion',{mode:'off',paper:100,notes:100,double:false});
  const clamp=n=>Math.max(65,Math.min(115,+n||100));
  function apply(){
    const style=document.documentElement.style;
    style.setProperty('--im-paper',clamp(prefs.paper)/100);
    style.setProperty('--im-notes',clamp(prefs.notes)/100);
    for(const g of $$('.im-guide'))g.remove();
  }
  function settings(panel){
    const group=document.createElement('div');
    group.className='im-settings';
    group.innerHTML=`<div class="ro-seg" role="group" aria-label="精读辅助">
      ${Object.entries({off:'关闭辅助',line:'阅读标尺',para:'段落聚焦'}).map(([k,t])=>`<button data-im="${k}">${t}</button>`).join('')}</div>
      <label class="ro-check"><span>双击切换专注阅读</span><input type="checkbox" role="switch" data-im-double></label>
      <small>开启后，按住 Alt 双击可放大图表。</small>
      ${[['paper','原文亮度'],['notes','笔记亮度']].map(([k,t])=>`<label class="ro-range">${t}<input aria-label="${t}" type="range" min="65" max="115" step="5" data-im-range="${k}" value="${clamp(prefs[k])}"><output>${clamp(prefs[k])}%</output></label>`).join('')}`;
    $('.ro-tones',panel).after(group);
    const options=$$('[data-im]',group);
    function paint(){for(const b of options)b.setAttribute('aria-pressed',String(b.dataset.im===prefs.mode));}
    function change(){localStorage.setItem('reader.immersion',JSON.stringify(prefs));apply();paint();}
    $('[data-im-double]',group).checked=!!prefs.double;
    group.onclick=e=>{
      e.stopPropagation();
      if(e.target.dataset.im){prefs.mode=e.target.dataset.im;change();}
    };
    group.oninput=e=>{
      e.stopPropagation();
      const t=e.target;
      if(t.dataset.imRange){prefs[t.dataset.imRange]=+t.value;t.nextElementSibling.textContent=t.value+'%';}
      else if(t.hasAttribute('data-im-double'))prefs.double=t.checked;
      change();
    };
    paint();
  }
  function watch(pane,container){
    let raf=0,point=null,guide=null,cache;
    function clear(){
      cancelAnimationFrame(raf);raf=0;point=null;guide?.remove();
    }
    // Infer neighbouring lines only within the current column. Never alter PDF text.
    function paragraph(sheet,base,x,y){
      const layer=$('.textLayer',sheet);
      if(!layer)return;
      if(cache?.layer!==layer||cache.width!==base.width||cache.n!==layer.childElementCount){
        const boxes=[];
        for(const span of $$('span[role=presentation]',layer)){
          const r=span.getBoundingClientRect();
          if(r.width<=2||r.height<=3||!span.textContent.trim())continue;
          const l=r.left-base.left,t=r.top-base.top;
          const end=boxes.at(-1);
          if(end&&Math.abs(t-end.t)<r.height*.4&&l>=end.l&&l-end.r<1.3*r.height){
            end.r=Math.max(end.r,l+r.width);end.b=Math.max(end.b,t+r.height);
          }else boxes.push({l,r:l+r.width,t,b:t+r.height});
        }
        cache={layer,width:base.width,n:layer.childElementCount,boxes};
      }
      let candidates=cache.boxes.filter(b=>x>=b.l-5&&x<=b.r+5);
      const current=candidates.find(b=>y>=b.t-2&&y<=b.b+3);
      if(!current)return;
      const h=current.b-current.t;
      const rows=cache.boxes.filter(b=>Math.abs(b.l-current.l)<1.8*h&&Math.abs(b.b-b.t-h)<.24*h).sort((a,b)=>a.t-b.t);
      let i=rows.indexOf(current),j=i;
      const join=(a,b)=>b.t-a.t<1.6*h&&b.t-a.t>.4*h&&a.r-a.l>7*h&&b.l-a.l<h;
      while(i>0&&join(rows[i-1],rows[i])&&j-i<12)i--;
      while(j+1<rows.length&&join(rows[j],rows[j+1])&&j-i<14)j++;
      const portion=rows.slice(i,j+1);
      return [Math.min(...portion.map(b=>b.l))-5,rows[i].t-3,Math.max(...portion.map(b=>b.r))+6,rows[j].b+3];
    }
    function draw(){
      raf=0;
      if(!point||prefs.mode==='off'||container.dataset.ink)return clear();
      const [x,y]=point,sheet=document.elementFromPoint(x,y)?.closest('.sheet');
      if(!sheet||!container.contains(sheet))return clear();
      const base=sheet.getBoundingClientRect(),cy=y-base.top;
      const rect=prefs.mode==='para'?paragraph(sheet,base,x-base.left,cy):[0,cy-12,base.width,cy+12];
      if(!rect){guide?.remove();return;}
      if(!guide)guide=document.createElement('div');
      if(guide.parentNode!==sheet)sheet.append(guide);
      guide.className='im-guide im-'+prefs.mode;
      guide.style.cssText=`left:${rect[0]}px;top:${rect[1]}px;width:${rect[2]-rect[0]}px;height:${rect[3]-rect[1]}px`;
    }
    const follow=()=>{if(point&&!raf)raf=requestAnimationFrame(draw);};
    container.addEventListener('pointermove',e=>{
      if(e.buttons||prefs.mode==='off'||container.dataset.ink)return clear();
      point=[e.clientX,e.clientY];follow();
    },{passive:true});
    container.addEventListener('scroll',follow,{passive:true});
    container.addEventListener('pointerleave',clear);
    container.addEventListener('pointerdown',clear);
    container.addEventListener('dblclick',e=>{
      const focus=$('[data-focus-paper]',modal);
      if(!prefs.double||e.altKey||!focus||container.dataset.ink||!e.target.closest('.sheet')||e.target.closest('button,a,[data-mark],.figure-link'))return;
      e.preventDefault();e.stopImmediatePropagation();
      window.getSelection()?.removeAllRanges();clear();focus.click();
    },true);
  }
  return {apply,settings,watch};
})();
