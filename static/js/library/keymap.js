'use strict';
// A single map per local window profile. Existing single-key choices remain valid.
const ReaderKeys=(()=>{
  const mac=/Mac|iPad|iPhone/.test(navigator.platform);
  const labels={
    prev:'上一页',next:'下一页',pan:'按住平移',clip:'按住框选',line:'按住画线',
    marks:'查看批注',fit:'适应宽度',focus:'专注阅读',find:'文内查找',
    symbols:'符号与定义',stop:'阅读断点',pin:'暂存位置',compare:'段落对照',
    tabs:'切换标签',topics:'专题工作空间',switcher:'快速切换',ask:'科研提问'
  };
  const defaults={
    prev:'KeyJ',next:'KeyK',pan:'Space',clip:'KeyC',line:'KeyL',marks:'',fit:'',focus:'',
    find:'Mod+KeyF',symbols:'Alt+KeyQ',stop:'Alt+KeyN',pin:'Alt+KeyB',compare:'Alt+KeyV',
    tabs:'Alt+KeyT',topics:'',switcher:'Mod+KeyP',ask:'Alt+KeyJ',side:true
  };
  const storage='reading.shortcuts';
  const held=new Set(['pan','clip','line']);
  const known=Object.keys(labels);
  let prefs={...defaults},capture=null;
  try{Object.assign(prefs,JSON.parse(localStorage.getItem(storage)||'{}'));}catch{}
  const chord=e=>[(e.ctrlKey||e.metaKey)&&'Mod',e.altKey&&'Alt',e.shiftKey&&'Shift',e.code].filter(Boolean).join('+');
  const title=k=>k?k.replace('Mod+',mac?'⌘ + ':'Ctrl + ').replace('Alt+',mac?'⌥ + ':'Alt + ').replace('Shift+','Shift + ').replace('Key','').replace('Digit','').replace('Space','空格'):'未设置';
  function reserved(k){
    if(['KeyM','Alt+Shift+KeyT','Alt+KeyM','Mod+Space','Alt+Space','Shift+Space'].includes(k))return true;
    if(!/^(Mod\+)?(Alt\+)?(Shift\+)?(Key[A-Z]|Digit\d|Space)$/.test(k))return true;
    if(/^(Mod|Alt)\+Digit/.test(k)||/^Mod\+Alt\+/.test(k))return true;
    if(/^Mod\+Key/.test(k)&&!['Mod+KeyF','Mod+KeyP'].includes(k))return true;
    if(/^Mod\+Shift\+Key[ABCDGHIJKNOPQRSTUVWXYZ]$/.test(k))return true;
    return false;
  }
  function settings(){
    const d=TempStack.panel('阅读手势与快捷键',`
      <small>点按键后输入新组合，按退格键清空，Esc 取消。支持字母、数字及 ${mac?'⌘、⌥':'Ctrl、Alt'}、Shift。</small>
      <div class="hk-map"></div><label><input type="checkbox"> 鼠标侧键后退与前进</label>
      <small>仅在阅读器内生效。编辑笔记或使用输入法时暂停。双击图表放大，${mac?'⌥':'Alt'} 双击可放大文字或公式。</small>
      <footer><button class="plain" data-reset>恢复默认</button><button class="primary" data-apply>保存</button></footer>`);
    d.classList.add('rp-dialog','hk-modal');
    const next={...prefs},msg=$('[role=alert]',d),side=$('input',d);
    function draw(){
      capture=null;msg.textContent='';
      $('.hk-map',d).innerHTML=known.map(k=>`<div><span>${labels[k]}</span>
        <button data-code="${k}" class="plain" aria-label="${labels[k]}快捷键"></button></div>`).join('');
      for(const b of $$('[data-code]',d)){
        const k=b.dataset.code;
        const stop=()=>{capture=null;b.textContent=title(next[k]);b.removeAttribute('aria-pressed');};
        stop();b.onblur=stop;
        b.onclick=()=>{
          if(capture?.key===k)return stop();
          b.focus();msg.textContent='';b.textContent='按下按键';b.setAttribute('aria-pressed','true');
          capture={key:k,set(e){
            if(e.key==='Escape')return stop();
            if(/^(?:Control|Meta|Alt|Shift)(?:Left|Right)$/.test(e.code))return;
            const v=['Backspace','Delete'].includes(e.code)?'':chord(e);
            const other=known.find(key=>key!==k&&next[key]===v);
            if(v&&reserved(v)){msg.textContent='此组合已保留或不可用，请换一个按键。';return;}
            if(v&&other){msg.textContent='这个组合已用于「'+labels[other]+'」，请先清空或更换。';return;}
            msg.textContent='';next[k]=v;stop();
          }};
        };
      }
      side.checked=next.side;
    }
    draw();d.addEventListener('close',()=>{capture=null;});
    $('[data-reset]',d).onclick=()=>{Object.assign(next,defaults);draw();};
    $('[data-apply]',d).onclick=()=>{
      const used=known.map(k=>next[k]).filter(Boolean);
      if(new Set(used).size!==used.length){msg.textContent='每个按键只能分配一次。';return;}
      next.side=side.checked;
      localStorage.setItem(storage,JSON.stringify(next));prefs=next;
      d.close();toast('快捷键已保存');
    };
  }
  const actions={
    next:p=>p.turn(1),prev:p=>p.turn(-1),find:p=>p.findText(),
    marks:p=>$('[data-part=mark-list]',p)?.click(),fit:p=>$('[data-part=fit]',p)?.click(),
    focus:()=>{const b=$('[data-focus-paper]',modal);if(b)b.click();else toast('单篇阅读可切换专注模式');},
    switcher:()=>Switcher.open(),stop:p=>ReadingStop.edit(p),symbols:p=>Lens.lookup(p),
    compare:()=>Lens.compare(),pin:p=>Lens.pin(p),ask:()=>FocusUI.question(),
    topics:()=>Folio.groups(),tabs:()=>StudioTabs.pickTab()
  };
  window.addEventListener('keydown',e=>{
    if(capture){
      if(e.code==='Tab')return;
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.isComposing&&!e.repeat)capture.set(e);
      return;
    }
    const shell=document.querySelector('#modal[open].desk .workspace');
    if(!shell||document.querySelector('dialog[open]:not(#modal),:popover-open'))return;
    const code=chord(e),kind=known.find(k=>prefs[k]===code);
    const old=known.find(k=>defaults[k]===code&&code.includes('+'));
    if(e.isComposing||e.target.closest?.('input,textarea,select,[contenteditable=true],[role=textbox],[role=separator]')){
      if(old)e.stopImmediatePropagation();
      return;
    }
    if(code==='Space'&&e.target.closest?.('button:focus-visible'))return;
    if(!kind&&!old)return;
    e.stopImmediatePropagation();e.preventDefault();
    if(!kind||e.repeat)return;
    if(held.has(kind)){
      shell.dispatchEvent(new CustomEvent('readerhold',{detail:{kind,code:e.code}}));
      return;
    }
    const p=$('.reader.selected-pane',shell)||$('.reader',shell);
    if(p)actions[kind](p);
  },true);
  return {settings,side:()=>prefs.side};
})();
