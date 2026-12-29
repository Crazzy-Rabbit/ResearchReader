'use strict';
const Polish=(()=>{
  const desktop=matchMedia('(min-width:721px)');
  const folded=()=>document.body.classList.contains('collapsed');
  function setFold(value){
    document.body.classList.toggle('collapsed',value);
    if(desktop.matches)localStorage.setItem('reader.narrow',value?'1':'0');
    toggleButton();
  }
  function toggleButton(){
    const b=$('#hide-rail');
    if(!b)return;
    b.setAttribute('aria-expanded',String(!folded()));
    b.title=folded()?'展开侧栏':'收起侧栏';
    b.onclick=()=>setFold(!folded());
  }
  function init(){
    const names=['edit','folder','library','journal','lexicon','adjust'];
    $$('#reading-rail .rail-scroll>details>summary').forEach((b,i)=>{
      b.title=b.textContent.trim();
      b.insertAdjacentHTML('afterbegin',icon(names[i]));
      b.addEventListener('click',e=>{
        if(!folded()||!desktop.matches)return;
        e.preventDefault();setFold(false);b.parentNode.open=true;
        b.scrollIntoView({block:'nearest'});
      });
    });
    for(const el of $$('#nav button,#overview button,#tools button'))el.title=el.textContent.trim();
    const sync=()=>setFold(desktop.matches&&localStorage.getItem('reader.narrow')==='1');
    sync();desktop.addEventListener('change',sync);
  }
  function header(root){
    for(const b of $$(':scope>button.plain',root)){
      if(!b.title)b.title=b.textContent.trim();
      if(!b.hasAttribute('aria-label')&&b.title)b.setAttribute('aria-label',b.title);
    }
  }
  return {init,toggleButton,header};
})();
