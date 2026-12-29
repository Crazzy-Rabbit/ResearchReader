'use strict';
// All bounds refer to the visible PDF page, before any reader zoom or crop.
const AutoColumn=(()=>{
  function rowsOf(boxes){
    const rows=[];
    for(const b of boxes.filter(b=>b.bottom>b.top&&b.right>b.left)
                   .sort((a,b)=>(a.top+a.bottom)-(b.top+b.bottom))){
      const line=rows.at(-1);
      if(!line||Math.min(line.bottom,b.bottom)-Math.max(line.top,b.top)<.32*Math.min(line.bottom-line.top,b.bottom-b.top)){
        rows.push({top:b.top,bottom:b.bottom,cells:[b]});
      }else{
        line.cells.push(b);
        line.top=Math.min(line.top,b.top);line.bottom=Math.max(line.bottom,b.bottom);
      }
    }
    for(const line of rows)line.cells.sort((a,b)=>a.left-b.left);
    return rows;
  }
  // A gutter must separate lines of text repeatedly. A lone gap between
  // the two halves of an equation or a title is insufficient.
  function gutter(rows){
    const votes=new Float32Array(101);
    for(const {cells} of rows){
      let end=0;
      for(const b of cells){
        const gap=b.left-end;
        if(gap>=.019&&end>.18&&b.left<.82&&cells[0].left<.34&&cells.at(-1).right>.66){
          for(let i=0;i<=100;i++){
            const x=.40+i*.002,space=Math.min(x-end,b.left-x);
            if(space>=.006)votes[i]+=Math.min(1,space/.019)*Math.min(1,.11/gap);
          }
        }
        end=Math.max(end,b.right);
      }
    }
    let mid=.5,best=0;
    for(let i=0;i<=100;i++){
      const score=votes[i]*(1-Math.abs(i-50)*.0035);
      if(score>best){best=score;mid=.4+i*.002;}
    }
    return mid;
  }
  // Sparse headings, rules and equations crossing the gutter interrupt
  // the left/right flow. Each pair is emitted before the next wide block.
  function classify(rows,mid){
    const runs=[];
    for(const line of rows){
      const a=line.cells[0],b=line.cells.at(-1);
      const cross=line.cells.some(c=>c.left<mid+.003&&c.right>mid-.003);
      let gap=1;
      if(!cross&&a.left<mid&&b.right>mid){
        const left=Math.max(...line.cells.filter(c=>c.right<mid).map(c=>c.right));
        gap=line.cells.find(c=>c.left>mid).left-left;
      }
      const wide=cross||gap<.018;
      let group=runs.at(-1);
      if(!group||group.wide!==wide){
        group={wide,top:line.top,bottom:line.bottom,left:0,right:0};
        runs.push(group);
      }
      group.bottom=Math.max(group.bottom,line.bottom);
      if(a.left<mid-.10)group.left++;
      if(b.right>mid+.10)group.right++;
    }
    const flow=[];
    for(const run of runs){
      run.wide=run.wide||run.left<2||run.right<2;
      if(run.wide&&flow.at(-1)?.wide)flow.at(-1).bottom=run.bottom;
      else flow.push(run);
    }
    return flow;
  }
  // A low-resolution ink scan catches graphics (including vector drawings)
  // that have no PDF text items and provides a fallback for scanned pages.
  function scan({data,width:w,height:h},mid){
    const bands=[];
    let band;
    const middle=Math.round(w*mid);
    for(let y=0;y<h;y++){
      let left=w,right=-1,last=-1,first=w;
      for(let x=0;x<w;x++){
        const i=(y*w+x)*4;
        if(data[i]+data[i+1]+data[i+2]>713)continue;
        left=Math.min(left,x);right=x;
        if(x<middle)last=x;
        else first=Math.min(first,x);
      }
      if(right-left<2){band=null;continue;}
      if(!band){
        band={top:y/h,left:w,right:0,last:-1,first:w};bands.push(band);
      }
      band.bottom=(y+1)/h;
      band.left=Math.min(left,band.left);band.right=Math.max(right,band.right);
      band.last=Math.max(last,band.last);band.first=Math.min(first,band.first);
    }
    const runs=[];
    for(const b of bands){
      const span=(l,r)=>runs.push({left:l/w,right:(r+1)/w,top:b.top,bottom:b.bottom});
      if(b.first-b.last>w*.018&&b.last>=0&&b.first<w){
        span(b.left,b.last);span(b.first,b.right);
      }else span(b.left,b.right);
    }
    return runs;
  }
  function analyse(boxes,pixels){
    let rows=rowsOf(boxes);
    let mid=gutter(rows);
    if(pixels){
      const shapes=scan(pixels,mid);
      if(rows.length<3){
        rows=rowsOf(shapes);mid=gutter(rows);
      }else{
        // Wide drawings can contain many short axis labels. Keep the
        // entire graphic together instead of splitting these into columns.
        for(const s of shapes){
          if(s.left>mid-.09||s.right<mid+.09)continue;
          if(s.bottom-s.top<.026&&rows.some(r=>r.top<s.bottom&&r.bottom>s.top))continue;
          rows.push({top:s.top,bottom:s.bottom,cells:[s]});
        }
        rows.sort((a,b)=>a.top-b.top);
        let wideEnd=0;
        rows=rows.filter(r=>{
          if(r.bottom<=wideEnd)return false;
          if(r.cells.some(c=>c.left<mid&&c.right>mid))wideEnd=r.bottom;
          return true;
        });
      }
    }
    const flow=classify(rows,mid);
    const blocks=[];
    let top=0;
    for(let i=0;i<flow.length;i++){
      const curr=flow[i],next=flow[i+1];
      const bottom=next?(curr.bottom+next.top)/2:1;
      if(curr.wide)blocks.push({kind:'full',left:0,right:1,top,bottom});
      else{
        blocks.push({kind:'left',left:0,right:mid,top,bottom});
        blocks.push({kind:'right',left:mid,right:1,top,bottom});
      }
      top=bottom;
    }
    return blocks.length&&blocks.length<=95?blocks:[{kind:'full',left:0,right:1,top:0,bottom:1}];
  }
  function fromLayer(sheet){
    if(!sheet)return [];
    const rect=sheet.getBoundingClientRect(),boxes=[];
    if(!rect.width||!rect.height)return [];
    for(const node of sheet.querySelectorAll('.textLayer span')){
      if(!node.textContent.trim()||node.children.length)continue;
      const r=node.getBoundingClientRect();
      boxes.push({left:(r.left-rect.left)/rect.width,right:(r.right-rect.left)/rect.width,
          top:(r.top-rect.top)/rect.height,bottom:(r.bottom-rect.top)/rect.height});
    }
    return analyse(boxes);
  }
  async function measure(pg,pixels){
    const viewport=pg.getViewport({scale:1}),boxes=[];
    try{
      const {items}=await pg.getTextContent();
      for(const item of items){
        if(!item.str?.trim()||!item.width||!item.height)continue;
        const [a,b,,,x,y]=item.transform,k=Math.hypot(a,b);
        if(!k)continue;
        const [x0,y0]=viewport.convertToViewportPoint(x,y);
        const [x1,y1]=viewport.convertToViewportPoint(x+a*item.width/k,y+b*item.width/k);
        if(Math.abs(y1-y0)>Math.abs(x1-x0)*.2)continue;
        const h=item.height*viewport.scale;
        boxes.push({left:Math.min(x0,x1)/viewport.width,right:Math.max(x0,x1)/viewport.width,
          top:(y0-.82*h)/viewport.height,bottom:(y0+.18*h)/viewport.height});
      }
    }catch{/* Scans still work with the rendered page. */}
    return analyse(boxes,pixels);
  }
  return {fromLayer,fromRuns:boxes=>analyse(boxes),measure};
})();
