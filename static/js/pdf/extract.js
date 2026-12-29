'use strict';
// PDF text is positioned rather than flowed. Use measured glyph boxes to rebuild
// lines, but leave the native selection and the annotation rectangles untouched.
const ExcerptFlow=(()=>{
  const upper='⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ',lower='₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙᵢ';
  const alphabet='0123456789+-=()ni';
  function script(value,up){
    const chars=[...value.replaceAll('−','-')];
    if(chars.every(c=>alphabet.includes(c)))return chars.map(c=>(up?upper:lower)[alphabet.indexOf(c)]).join('');
    // Unicode lacks a full alphabet of sub/superscripts. Use explicit plain
    // text delimiters rather than discarding e.g. a Greek index.
    return (up?'^':'_')+'{'+value+'}';
  }
  function reconstruct(row,stats){
    row.parts.sort((a,b)=>a.x-b.x);
    let prev,plain='',result='';
    for(const g of row.parts){
      const gap=prev?g.x-prev.end:0;
      const shift=(g.cy-row.cy)/row.h;
      let text=g.text;
      const raised=prev&&gap<row.h*.35&&g.h<row.h*.86&&Math.abs(shift)>.14&&/^[\p{L}\d=()−+-]{1,7}$/u.test(text.trim());
      if(raised){
        text=script(text.trim(),shift<0);
        stats.scripts++;
      }
      const needsSpace=prev&&gap>row.h*.15&&!raised&&!/\s$/.test(plain)&&!/^[\s,.;:!?。，；：！？]/.test(g.text);
      plain+=(needsSpace?' ':'')+g.text;
      result+=(needsSpace?' ':'')+text;
      prev=g;
    }
    row.text=result.trim();
    row.raw=plain.trim();
    delete row.parts;
  }

  function lines(parts,stats){
    const rows=[];
    // PDF.js can insert a synthetic space spanning two different baselines.
    // Retain its horizontal spacing, but never use it to infer the baseline.
    for(const g of parts.sort((a,b)=>a.cy-b.cy)){
      let row=rows.at(-1);
      if(!row||Math.abs(g.cy-row.cy)>Math.max(g.h,row.h)*.56){
        row={parts:[],cy:g.cy,h:g.h};rows.push(row);
      }
      row.parts.push(g);
      if(g.text.trim()&&(!row.hasInk||g.h>row.h)){row.h=g.h;row.cy=g.cy;row.hasInk=true;}
    }
    for(const row of rows)reconstruct(row,stats);
    return rows.filter(r=>r.raw);
  }

  function pageRuns(pieces,bounds,blocks,margins=[]){
    const {width,height}=bounds;
    const stats={scripts:0,columns:0};
    const split=blocks?.some(b=>b.kind==='right'||b.kind==='region');
    const groups=new Map();
    for(const [text,[x,y,u,v]] of pieces){
      const cy=(y+v)*.5,cx=(x+u)*.5;
      let idx=split?blocks.findIndex(b=>cy>=b.top&&cy<=b.bottom&&cx>=b.left&&cx<=b.right):0;
      if(idx<0){
        // Keep material outside the detected body (headings, margins, footers)
        // adjacent to the block where it occurred.
        const next=blocks.findIndex(b=>cy<b.top);
        idx=next<0?blocks.length:next-.5;
      }
      if(!groups.has(idx))groups.set(idx,[]);
      groups.get(idx).push({text,x:x*width/height,end:u*width/height,h:v-y,cy});
    }
    const rows=[];
    for(const key of [...groups.keys()].sort((a,b)=>a-b)){
      const band=lines(groups.get(key),stats);
      if(!band.length)continue;
      if(split&&['left','right','region'].includes(blocks[key]?.kind))stats.columns++;
      for(const [j,line] of band.entries()){
        const prev=band[j-1];
        line.paragraph=!!prev&&line.cy-prev.cy>Math.max(line.h,prev.h)*1.72;
        rows.push(line);
      }
    }
    return {rows,stats,margins:lines(margins,{scripts:0})};
  }
  const edge=y=>y<.078?'top':y>.92?'bottom':'';
  const signature=row=>edge(row.cy)+':'+row.raw.toLowerCase().replace(/\d+/g,'#').replace(/\s+/g,' ').trim();
  function join(prev,next,stats){
    if(!prev)return next;
    if(prev.endsWith('\u00ad')){stats.joins++;return prev.slice(0,-1)+next;}
    if(/[a-z]{2,}[-‐]$/.test(prev)&&/^[a-z]{2}/.test(next)){
      // Keep common hard compounds and mathematical names intact.
      const compound=/\b(?:cross|multi|trans|non|high|low|long|short|well|pre|post|self|co|gene|sample|genome|population|ancestry|study|case|fixed|random|two|single|one)[-‐]$/i.test(prev)
        ||/^(?:based|wide|specific|level|related|dependent|independent|free|off|like|type|value)\b/.test(next);
      if(!compound){stats.joins++;return prev.slice(0,-1)+next;}
      return prev+next;
    }
    if(/[\p{Script=Han}，。；：！？]$/u.test(prev)&&/^[\p{Script=Han}，。；：！？]/u.test(next))return prev+next;
    if(/[-‐‑]$/.test(prev)&&/^\p{L}/u.test(next))return prev+next;
    return prev+(/^[,.:;!?，。；：！？]/.test(next)?'':' ')+next;
  }
  function prepare(pages){
    const stats={scripts:0,columns:0,removed:0,joins:0},counts=new Map();
    for(const p of pages){
      const keys=new Set([...p.rows,...(p.margins||[])].filter(r=>edge(r.cy)).map(signature));
      for(const key of keys)counts.set(key,(counts.get(key)||0)+1);
      stats.scripts+=p.stats.scripts;stats.columns+=p.stats.columns;
    }
    let normal='';
    const perPage=[];
    for(const page of pages){
      const raw=page.rows.map(r=>r.raw).join('\n')||page.fallback;
      const body=pages.length>1?page.rows.filter(row=>!edge(row.cy)||
        !(counts.get(signature(row))>=2||/^(?:(?:page|p\.?)\s*)?\d{1,5}(?:\s*(?:of|\/)\s*\d+)?$/i.test(row.raw))):page.rows;
      const rows=body.length?body:page.rows;
      stats.removed+=page.rows.length-rows.length;
      let cleaned='';
      for(const row of rows){
        const next=row.text.replaceAll('ﬁ','fi').replaceAll('ﬂ','fl').replace(/[ \t]+/g,' ');
        if(row.paragraph&&cleaned&&/[.!?。！？]$/.test(cleaned))cleaned+='\n\n'+next;
        else cleaned=join(cleaned,next,stats);
      }
      cleaned=cleaned||raw;
      perPage.push({raw,cleaned:cleaned.replaceAll('\u00ad','')});
      normal=join(normal,cleaned,stats);
    }
    const raw=perPage.map(p=>p.raw).join('\n\n');
    return {raw,cleaned:normal.replaceAll('\u00ad','')||raw,stats,perPage};
  }
  function preferred(){return localStorage.getItem('reader.clean-copy')==='off'?'raw':'cleaned';}
  function preview(source,data,copy,excerpt){
    const {stats}=data;
    const detail=[source.last?'第 '+source.page+'–'+source.last+' 页':'第 '+source.page+' 页',
      stats.columns>1?'按栏排序':'',stats.removed?'略去 '+stats.removed+' 行页眉页脚':'',
      stats.joins?'合并 '+stats.joins+' 处断词':'',stats.scripts?'保留上下标':''].filter(Boolean);
    const d=TempStack.panel('摘录预览',`
      <p>${detail.join(' · ')}</p>
      <div class="xf-options">
        <label><input type="radio" name="xf-choice" value="raw">保留原文换行<span></span></label>
        <label><input type="radio" name="xf-choice" value="cleaned">整理为段落<span></span></label>
      </div>
      <footer><small>连字符和公式请对照原文核对</small><button data-xf-copy>复制</button><button class="primary" data-xf-note>加入笔记</button></footer>`);
    d.classList.add('xf-preview');
    for(const radio of $$('input',d)){
      radio.checked=radio.value===preferred();
      $('span',radio.parentElement).textContent=data[radio.value];
    }
    const text=()=>data[$('input:checked',d).value];
    $('[data-xf-note]',d).onclick=()=>{const t=text();d.close();excerpt(t);};
    $('[data-xf-copy]',d).onclick=async()=>{
      try{await navigator.clipboard.writeText(text());d.close();copy();}
      catch{$('[role=alert]',d).textContent='剪贴板不可用，请选中预览文字后按 Ctrl+C。';}
    };
    return d;
  }
  return {pageRuns,prepare,preferred,preview};
})();
