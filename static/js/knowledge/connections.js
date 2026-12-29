'use strict';

const connectionRequest=(op,params={})=>api('connections',{epoch:state.epoch,op,...params});
const networkLabels={references:'参考文献',citations:'引用本文',notes:'笔记提及',backlinks:'笔记反向提及',mentions:'正文提及',mentioned:'其他正文提及本文'};
let networkCenter=0,versionTab='candidate',versionFilter='';
const connectionTitle=r=>r.alias||r.title;
const connectionMatch=(r,q)=>nameMatches(r,q)||[code(r.id),r.journal,publicInfo(r.id).ident,bookInfo(r).doi,bookInfo(r).pmid].join(' ').toLowerCase().includes(q);

document.addEventListener('click',e=>{
  const b=e.target.closest('[data-open-network],[data-show-versions]');
  if(!b)return;
  if(modal.open)modal.close();
  if(b.dataset.openNetwork){
    networkCenter=+b.dataset.openNetwork;go('network');
  }else{
    versionTab='groups';versionFilter='';go('duplicates');
  }
});

async function relatedEditions(id){
  const box=$('[data-editions-of="'+Number(id)+'"]');
  if(!box)return;
  const data=await connectionRequest('members',{id});
  if(!box.isConnected)return;
  const linked=data.members.map(record).filter(Boolean);
  if(!linked.length)return;
  box.innerHTML=`<div class="ed-linked"><b>同组版本</b>${linked.map(r=>`<button class="plain" data-record="${r.id}">${code(r.id)} · ${esc(connectionTitle(r))}</button>`).join('')}<button class="plain" data-show-versions>管理分组</button></div>`;
}

function pickNetworkPaper(action,exclude=0,title='选择中心文献'){
  dialog(title,'<input type="search" id="network-find" placeholder="搜索题名、别名、编号或 DOI" autocomplete="off"><div id="network-options"></div>');
  const input=$('#network-find'),list=$('#network-options');
  input.oninput=()=>{
    const q=input.value.toLowerCase().trim();
    list.innerHTML=state.records.filter(r=>r.id!==exclude&&connectionMatch(r,q)).map(r=>
      `<button data-network-id="${r.id}"><b>${code(r.id)}</b><span>${esc(connectionTitle(r))}<small>${esc(r.alias?r.title:printJournal(r))}</small></span></button>`
    ).join('')||'<p class="empty">没有匹配的文献</p>';
    list.scrollTop=0;
  };
  list.onclick=e=>{
    const b=e.target.closest('[data-network-id]');if(!b)return;
    action(+b.dataset.networkId);
  };
  input.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter')$('button',list)?.click();};
  input.oninput();input.focus();
}

async function showNetwork(id){
  if(id&&record(id))networkCenter=+id;
  if(!record(networkCenter)){
    const mentioned=state.records.find(r=>notes.some(k=>/[@＠]L\d+\b/i.test(r[k])));
    networkCenter=(mentioned||record(state.recent?.[0])||state.records[0])?.id;
  }
  const center=record(networkCenter);
  heading('引用网络','以一篇文献为中心，区分公开引文、笔记关联与正文提及',
    center?`<button id="network-pick">${icon('search')}切换中心文献</button>`:'');
  if(!center){page.innerHTML='<div class="panel empty">请先在文献库添加文献</div>';return;}
  $('#network-pick').onclick=()=>pickNetworkPaper(num=>{modal.close();showNetwork(num);});
  page.innerHTML='<div id="network-content"><p class="empty">正在读取本地记录…</p></div>';
  const root=$('#network-content'),num=center.id;
  const request=(op,params={})=>connectionRequest(op,{id:num,...params});
  let data=await request('network'),pdf=[],hint='',mode='all',query='',localOnly=false;
  if(!root.isConnected)return;
  root.innerHTML=`<section class="panel nw-frame">
    <div class="nw-controls"><div class="nw-id"></div>
      ${center.pdf?'<button id="network-offline">查本机 PDF</button>':''}
      <button id="network-refresh" class="primary" ${data.online&&!data.private&&data.identifier?'':'disabled'}>${icon('sync')}查询公开引文</button></div>
    <div id="network-chart"></div>
    <div class="nw-message" role="status"></div></section>
    <div class="nw-filters">
      <input type="search" placeholder="筛选以下关联文献" aria-label="搜索引用网络">
      <select aria-label="关系类型"><option value="all">全部关系</option>
        <option value="references">参考文献</option><option value="citations">引用本文</option>
        <option value="note">笔记关联</option><option value="pdf">正文提及</option></select>
      <label><input type="checkbox">仅已收录</label>
    </div><div id="network-summary"></div><div id="network-list"></div><div class="nw-more"></div>`;
  const chart=$('#network-chart',root),list=$('#network-list',root),message=$('.nw-message',root);
  const label=link=>link.id?connectionTitle(record(link.id)):link.item.title;
  const badge=link=>link.id?code(link.id):'库外';
  const open=link=>{
    if(link.id){detail(link.id);return;}
    dialog('公开书目',bibliographic(link.item,true)+'<div class="actions"><button class="primary" id="network-save">加入未读</button></div>');
    $('#network-save').onclick=()=>{
      savePanel(link.item,false);
      modal.addEventListener('close',()=>{if(root.isConnected)showNetwork(num);},{once:true});
    };
  };
  function draw(){
    if(!root.isConnected)return;
    const hintID=data.private?'仅本地 · 不联网':!data.online?'联网已关闭 · 仅查看本地数据':
      data.identifier?'仅按公开标识查询 · '+data.identifier:'请先在详情补充 DOI 或 PMID';
    $('.nw-id',root).textContent=hintID;
    let links=data.links.concat(pdf).filter(e=>!e.id||record(e.id));
    links=links.filter(e=>(!localOnly||e.id)&&
      (mode==='all'||mode===e.kind||mode==='note'&&e.source==='笔记'||mode==='pdf'&&e.source==='PDF')&&
      (!query||(e.id?connectionMatch(record(e.id),query):[e.item.title,e.item.journal,e.item.doi,e.item.authors].join(' ').toLowerCase().includes(query))));
    links.sort((a,b)=>Number(!!b.id)-Number(!!a.id));
    const sides=[[],[]];
    links.forEach((edge,i)=>sides[Number(['citations','backlinks','mentioned'].includes(edge.kind))].push(i));
    const wing=i=>{
      const group=sides[i];
      return `<div class="nw-wing"><small>${i?'指向本文':'本文指向'} · ${group.length}</small>
        ${group.slice(0,3).map(j=>`<button class="nw-node" data-edge="${j}" title="${esc(label(links[j]))}">
          <b>${badge(links[j])} · ${networkLabels[links[j].kind]}</b><span>${esc(label(links[j]))}</span></button>`).join('')||
          '<span class="nw-none">暂无关联</span>'}
        ${group.length>3?`<small>另有 ${group.length-3} 项见下方</small>`:''}</div>`;
    };
    const arrow=on=>`<div class="nw-arrow ${on?'':'dim'}" aria-hidden="true">${icon('arrow')}</div>`;
    chart.innerHTML=`${wing(0)}${arrow(sides[0].length)}
      <button class="nw-center" data-center="${num}" data-record="${num}" title="查看文献详情">
        <b>中心文献 · ${code(num)}</b><strong>${esc(connectionTitle(center))}</strong><small>${esc(printJournal(center))}</small></button>
      ${arrow(sides[1].length)}${wing(1)}`;
    const status=Object.entries(data.pages).map(([k,v])=>networkLabels[k]+' '+v.total+' 条（'+v.date+'）');
    message.textContent=[status.length?'Europe PMC 总量 · '+status.join('，')+'。图中仅显示已读取的条目。':
      data.private||!data.online?'当前仅显示已有缓存和本地关联。':'公开引文来自 Europe PMC，点击查询才会联网。',hint].filter(Boolean).join(' ');
    $('#network-summary',root).textContent='当前 '+links.length+' 条关联 · '+links.filter(e=>e.id).length+' 条已收录';
    list.innerHTML=links.map((e,j)=>{
      const local=e.id?record(e.id):null;
      const paper=local||e.item;
      const source=e.kind==='mentions'?center:local;
      return `<article class="nw-row">
        <div class="nw-kind"><b>${networkLabels[e.kind]}</b><small>${esc(e.source)}</small></div>
        <div><button class="title-link" data-edge="${j}">${esc(paper.title)}</button>
        <small>${badge(e)}　${esc(local?printJournal(local):[paper.journal,paper.year].filter(Boolean).join(' '))}${local?.alias?'　'+esc(local.alias):''}</small></div>
        <div class="nw-actions">${e.page?sourceLink({digest:source.digest,page:e.page,label:code(source.id)}):''}
          ${local?`<button class="plain" data-recenter="${local.id}">设为中心 ${icon('arrow')}</button>`:`<button class="plain" data-edge="${j}">查看书目</button>`}</div></article>`;
    }).join('')||'<div class="empty">还没有符合条件的关联。可切换中心文献或调整筛选条件。</div>';
    $$('[data-edge]',root).forEach(b=>b.onclick=()=>open(links[+b.dataset.edge]));
    $$('[data-recenter]',root).forEach(b=>b.onclick=()=>{showNetwork(+b.dataset.recenter);window.scrollTo(0,0);});
    $('.nw-more',root).innerHTML=data.private||!data.online?'':Object.entries(data.pages).map(([k,v])=>
      v.more&&v.page<600?`<button data-more-rels="${k}">加载更多${networkLabels[k]}</button>`:'').join('');
    $$('[data-more-rels]',root).forEach(b=>b.onclick=()=>run([b.dataset.moreRels],true));
  }
  async function run(kinds,next=false){
    if(root.inert)return;
    root.inert=true;
    try{
      for(const kind of kinds){
        message.textContent='正在读取 '+networkLabels[kind]+'…';
        data=await request('fetch',{kind,page:next?data.pages[kind].page+1:1});
        if(!root.isConnected)return;
        draw();
      }
    }catch(err){message.textContent=err.message;}
    finally{root.inert=false;}
  }
  $('#network-refresh',root).onclick=()=>run(['references','citations']);
  const offline=$('#network-offline',root);
  if(offline)offline.onclick=()=>webAction(offline,async()=>{
    const res=await request('mentions');pdf=res.links;hint=res.hint;
    if(!pdf.length)hint='未匹配到正文提及。'+hint;draw();
  });
  $('.nw-filters [type=search]',root).oninput=e=>{query=e.target.value.trim().toLowerCase();draw();};
  $('.nw-filters select',root).onchange=e=>{mode=e.target.value;draw();};
  $('.nw-filters [type=checkbox]',root).onchange=e=>{localOnly=e.target.checked;draw();};
  draw();
}

async function showDuplicates(){
  heading('重复与版本','仅归组，不移动文件。每篇文献的编号、笔记和阅读状态独立保留。',
    '<button id="version-manual">手动归组</button><button id="version-check">'+icon('sync')+'重新检查</button>');
  page.innerHTML=`<section class="panel ed-filter"><div id="version-tabs"></div>
    <input type="search" aria-label="筛选文献版本" placeholder="题名、别名、编号或 DOI" value="${esc(versionFilter)}"></section>
    <div id="duplicate-list"><p class="empty">正在本机比对题名、标识和正文索引…</p></div>`;
  const list=$('#duplicate-list');
  const data=await connectionRequest('duplicates');
  if(!list.isConnected)return;
  list.insertAdjacentHTML('beforebegin',`<small class="fx-check">${data.checked?'已比对 '+data.checked+' 篇的本机正文索引 · 重合率按较短样本估算，仅供核对':'暂无足够的本机正文索引，已按题名和标识核对'}</small>`);
  data.pairs=data.pairs.filter(pair=>record(pair.a)&&record(pair.b));
  const groups={candidate:'待核对',groups:'已归组',ignore:'已忽略'};
  const summary=r=>{
    const source=(r.source||'').split('\n').filter(Boolean).map(s=>s.split(/[\\/]/).pop()).join(' · ');
    return `<div class="ed-paper">
      <div class="ed-meta"><button class="plain" data-record="${r.id}">${code(r.id)}</button><small>${esc(r.status)+' · '+esc(printJournal(r)||'期刊待补')}</small></div>
      <button class="title-link" data-record="${r.id}">${esc(r.title)}</button>
      ${data.identifiers[r.id]?`<small>${esc(data.identifiers[r.id])}</small>`:''}
      <small>${esc(r.nickname||source||r.alias)}</small>${r.nickname&&source?`<small>${esc(source)}</small>`:''}</div>`;
  };
  async function decide(a,b,action,after){
    const pair=code(a)+' · '+code(b);
    if(action==='groups'&&!await ask('将这两条记录归为同一组？',pair+'　各自的 PDF、笔记与历史版本全部保留，可随时解除。','确认归组'))return;
    if(action==='reset'&&versionTab==='groups'&&!await ask('解除这条版本关联？',pair+'　文献和文件不会删除。','确认解除'))return;
    await connectionRequest('decide',{a,b,action});
    if(!list.isConnected)return;
    versionTab=after;versionFilter='';await Versions.render();
    toast(action==='groups'?'已归组':action==='ignore'?'已忽略，可在已忽略中恢复':'已取消原设置');
  }
  function paint(){
    const q=versionFilter.trim().toLowerCase();
    const matches=data.pairs.filter(item=>[item.a,item.b].some(id=>!q||connectionMatch(record(id),q)||(data.identifiers[id]||'').toLowerCase().includes(q)));
    $('#version-tabs').innerHTML=Object.entries(groups).map(([key,v])=>
      `<button data-duplicate-tab="${key}" aria-pressed="${key===versionTab}">${v} · ${matches.filter(x=>x.state===key).length}</button>`).join('');
    $$('[data-duplicate-tab]').forEach(b=>b.onclick=()=>{versionTab=b.dataset.duplicateTab;paint();});
    const pairs=matches.filter(x=>x.state===versionTab);
    list.innerHTML=pairs.map(({a,b,labels},i)=>`<article class="panel ed-group" data-match="${i}">
      <div class="ed-grid">${summary(record(a))}${summary(record(b))}</div>
      <div class="ed-tools"><small>${labels.map(esc).join(' · ')}</small>
      ${record(a).pdf&&record(b).pdf?'<button class="plain" data-ed-compare>双篇对读</button>':''}
      ${versionTab==='candidate'?'<button class="plain" data-ignore-pair>忽略</button><button data-group-pair>归为一组</button>':
        versionTab==='groups'?'<button data-unpair>解除归组</button>':'<button data-reset-pair>恢复检查</button>'}</div></article>`
    ).join('')||`<p class="panel empty">${q?'没有匹配结果':versionTab==='candidate'?'未发现需核对的版本。题名差异较大的文献可手动归组。':'暂无记录'}</p>`;
    list.onclick=e=>{
      const btn=e.target.closest('button'),card=e.target.closest('[data-match]');
      if(!btn||!card)return;
      const {a,b}=pairs[+card.dataset.match];
      if(btn.hasAttribute('data-ed-compare'))compareDesk(a,b);
      if(btn.hasAttribute('data-group-pair'))decide(a,b,'groups','groups');
      if(btn.hasAttribute('data-ignore-pair'))decide(a,b,'ignore','candidate');
      if(btn.matches('[data-reset-pair],[data-unpair]'))decide(a,b,'reset','candidate');
    };
  }
  $('#version-check').onclick=()=>{versionFilter='';versionTab='candidate';Versions.render();};
  $('#version-manual').onclick=()=>pickNetworkPaper(a=>pickNetworkPaper(b=>{
    modal.close();decide(a,b,'groups','groups');
  },a,'与 '+code(a)+' 归组'),0,'选择第一篇文献');
  $('.ed-filter input').oninput=e=>{versionFilter=e.target.value;paint();};
  paint();
}
