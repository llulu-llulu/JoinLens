
'use strict';
const $ = id => document.getElementById(id);
const html = (id,s) => { $(id).innerHTML=s; };
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name => `<svg class="i" aria-hidden="true"><use href="#${name}"/></svg>`;
const fmt = n => n.toLocaleString('en-US');
const sign = n => (n>0?'+':'')+fmt(n);
const on = (id,fn,evt='click') => {$(id)['on'+evt]=fn};
const checked = v => v?' checked':'';
const disabled = v => v?' disabled':'';
const choose = (values,selected) => values.map((v,i)=>`<option value="${i}" ${v===selected?'selected':''}>${esc(v||'（空字符串）')}</option>`).join('');
const readKey = x => !x.trim()?'∅':x.trim()!==x ? JSON.stringify(x):x;
let cur,base,result,opts,settings,mode='left',tab='issues',page=0,timer,filtered=[],categories=[];
const pageSize=10;
function toast(msg) {
  $('toast').textContent=msg;
  $('toast').hidden=false;
  clearTimeout(timer);
  timer=setTimeout(()=>$('toast').hidden=true,3600);
}
function modal(title,content,wide=false){
  $('modalTitle').textContent=title;
  $('modal').classList.toggle('wide',wide);
  html('body',content);
  $('modal').showModal();
  $('modal').scrollTop=0;
}
function closeDialog(){$('modal').close()}
on('dismiss',closeDialog);
function save(name,text,type='text/plain;charset=utf-8'){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([text],{type}));
  a.download=name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function sourceName(t){return t.name+(t.sheet?' · '+t.sheet:'')}
function demo(){
  const data=JLDemo.build();
  data.left.name='财务报表.csv';
  data.right.name='专利申请.csv';
  loadData({...data,demo:true});
}
function loadData(next){
  const original=JLEngine.audit(next.left,next.right,next.options);
  cur=next; base=original; result=original;
  const reportCol=cur.left.headers.findIndex(s=>s==='报表类型');
  const codeKey = /代码|证券|symbol|ticker|stock|stkcd/i.test(cur.options.leftKeys[0]);
  const yearKey = /年|year|date/i.test(cur.options.leftKeys[1]||'');
  settings={
    filter:reportCol>=0 && cur.left.rows.some(row=>row[reportCol]==='合并报表')?{column:'报表类型',value:'合并报表'}:null,
    fmt:{trim:true,padCode:codeKey,year:yearKey}
  };
  opts={}; mode='left'; tab='issues'; $('query').value='';
  $('tag').textContent=cur.demo?'合成示例':'本地数据';
  $('demo').hidden=!!cur.demo;
  const src=(t,label)=>`<div class="source">${icon('table')}<b title="${label} · ${esc(sourceName(t))}">${esc(sourceName(t))}</b><span>${fmt(t.rows.length)} 行</span></div>`;
  const desc=cur.options.leftKeys.join(' + ')+' → '+cur.options.rightKeys.join(' + ');
  html('sources',src(cur.left,'主表')+icon('arrow')+src(cur.right,'副表')+
    `<div class="keys"><span title="${esc(desc)}">${esc(cur.options.leftKeys.join(' + '))}</span> · 预期 ${esc(cur.options.expect)} <button class="link small" id="config">${icon('adjust')}匹配设置</button></div>`);
  on('config',()=>importer(true));
  sync();
}
function recalc(changes){
  const next={...opts,...changes};
  try{
    const fresh=Object.values(next).some(Boolean)?JLEngine.audit(cur.left,cur.right,{...cur.options,...next}):base;
    opts=next;result=fresh;tab='issues';$('query').value='';sync();
    return true;
  }catch(e){toast(e.message);renderControls();return false}
}
function reset(){
  opts={}; result=base; tab='issues'; $('query').value=''; sync();
}
function sync(){
  headline();renderControls();list();
}
function headline(){
  const s=result.summary, before=base.summary;
  const left=mode==='left';
  for (const b of $('join').children) b.setAttribute('aria-pressed',b.dataset.mode===mode);
  const val=left?s.leftJoinRows:s.innerRows,delta=val-s.leftRows;
  const original=left?before.leftJoinRows:before.innerRows;
  const percent=(delta>0?'+':'')+(delta/s.leftRows*100).toFixed(1)+'%';
  const hint=result!==base ? `原始预计 ${fmt(original)} 行 <b>${sign(val-original)}</b>` :
    !left && !delta && s.extraRows ? '增行与漏配抵消 <b>样本已变化</b>' :
    `较主表 ${sign(delta)} 行 <b>${percent}</b>`;
  html('headline',`<strong class="${val>9999999?'long':''}">${fmt(val)}<small>行</small></strong><span>${hint}</span>`);
  let mm=0;
  for (const g of result.groups) if(g.type==='mm') mm+=g.extra;
  const segments=[
    [left?'主表原有':'匹配主表',left?s.leftRows:s.matchedLeft,'#a1d9c1'],
    ['一对多新增',s.extraRows-mm,'#ffd18b'],
    ['多对多新增',mm,'#fa896b']
  ];
  html('chart',`<div class="bar" role="img" aria-label="${segments.map(([t,n])=>t+n+'行').join('，')}">${segments.filter(([,n])=>n).map(([t,n,color])=>`<i title="${t} ${fmt(n)} 行" style="width:${100*n/val}%;background:${color}"></i>`).join('')}</div>
    <div class="legend">${segments.map(([t,n,color],i)=>`<div><i style="background:${color}"></i>${t}<b>${i?sign(n):fmt(n)}</b></div>`).join('')}</div>`);
  const metric=(t,k,fn=fmt)=>`<div><span>${t}</span><b>${fn(s[k])}</b>${result===base?'':`<small>原始 ${fn(before[k])}</small>`}</div>`;
  html('metrics',metric('主表匹配率','matchRate',JLReport.pct)+metric('主表未匹配行','missingLeft')+metric('多对多组数','manyManyKeys'));
}
on('join',e=>{if(e.target.dataset.mode){mode=e.target.dataset.mode;headline();list(false)}});
on('clear',reset);
function renderControls(){
  const s=result.summary;
  const isFormat=!!(opts.padCode||opts.trim||opts.year);
  const toggle=(id,label,text,v,edit)=>`<div class="control"><div><span>${label}</span><div class="explain">${esc(text)}${edit?`<button class="edit link" id="edit${id}">设置</button>`:''}</div></div><input type="checkbox" role="switch" class="switch" id="${id}" aria-label="${label}"${checked(v)}></div>`;
  const names=[settings.fmt.trim&&'去首尾空白',settings.fmt.padCode&&'代码补零',settings.fmt.year&&'统一年份'].filter(Boolean);
  html('controls',
    toggle('filter','筛选主表记录',settings.filter?`仅保留「${settings.filter.column} = ${settings.filter.value}」`:'按某列的值限定样本范围',opts.leftFilter,true)+
    toggle('agg','按匹配键汇总副表',opts.aggregateRight?`汇总后 ${fmt(s.rightRows)} 行，原始明细可查`:'模拟每个非空键只保留一行',opts.aggregateRight)+
    toggle('format','统一匹配键格式',names.join('、'),isFormat,true));
  $('clear').disabled=result===base;
  on('filter',()=>{if(!settings.filter){$('filter').checked=false;filterDialog()}else recalc({leftFilter:$('filter').checked?settings.filter:null})},'change');
  on('agg',()=>recalc({aggregateRight:$('agg').checked}),'change');
  on('format',()=>recalc($('format').checked?settings.fmt:{trim:false,padCode:false,year:false}),'change');
  on('editfilter',filterDialog);on('editformat',formatDialog);
  if(cur.demo && result===base && cur.options.leftKeys.join('|')==='股票代码|年份' && cur.options.rightKeys.join('|')==='证券代码|申请年度'){
    html('planEnd',`<button id="applyDemo">试算全部示例规则 ${icon('arrow')}</button>`);
    on('applyDemo',()=>{
      settings={filter:{column:'报表类型',value:'合并报表'},fmt:{trim:true,padCode:true,year:true}};
      recalc({leftFilter:settings.filter,aggregateRight:true,...settings.fmt});
    });
  }else{
    html('planEnd',`<button id="compare">${result===base?'查看检查建议':'对比试算前后'}${s.collisions?' · '+fmt(s.collisions)+' 组格式碰撞':''} ${icon('arrow')}</button>`);
    on('compare',comparison);
  }
}
function filterDialog(){
  const t=cur.left;
  const idx=settings.filter?t.headers.indexOf(settings.filter.column):Math.max(0,t.headers.findIndex(k=>!cur.options.leftKeys.includes(k)));
  modal('筛选主表记录',`<p>仅在试算中保留与指定值完全相同的主表记录。请先确认研究口径。</p>
    <label class="line">筛选列<select id="filterCol">${choose(t.headers,t.headers[idx])}</select></label>
    <label class="line">保留值<input id="filterVal" list="suggest" class="full" placeholder="请选择或输入保留值"><datalist id="suggest"></datalist></label>
    <p id="matchCount" class="muted"></p><div class="foot"><button id="saveFilter" class="primary">应用筛选</button></div>`);
  function count(){
    const c=+$('filterCol').value;
    const n=t.rows.reduce((m,r)=>m+(r[c]===$('filterVal').value),0);
    $('matchCount').textContent=`将保留 ${fmt(n)} / ${fmt(t.rows.length)} 行。首尾空格参与比较，下拉建议最多展示 100 项。`;
    $('saveFilter').disabled=!n;
  }
  function suggest(){
    const c=+$('filterCol').value, values=new Set();
    for(const r of t.rows){values.add(r[c]);if(values.size>=100)break}
    html('suggest',[...values].map(v=>`<option value="${esc(v)}"></option>`).join(''));
    $('filterVal').value=settings.filter?.column===t.headers[c]?settings.filter.value:'';
    count();
  }
  on('filterCol',suggest,'change');on('filterVal',count,'input');suggest();
  on('saveFilter',()=>{
    settings.filter={column:t.headers[+$('filterCol').value],value:$('filterVal').value};
    closeDialog();recalc({leftFilter:settings.filter});
  });
}
function formatDialog(){
  const o=cur.options;
  const line=(id,title,desc)=>`<label class="option"><input type="checkbox" id="${id}"${checked(settings.fmt[id])}><div><b>${esc(title)}</b><p class="muted">${esc(desc)}</p></div></label>`;
  modal('统一匹配键格式',line('trim','去除所有匹配列的首尾空白','保留内部空白，不修改大小写。')+
    line('padCode',`第一列补足六位 · ${o.leftKeys[0]} ↔ ${o.rightKeys[0]}`,'仅对 1 至 5 位纯数字生效。例如 1 → 000001。请先确认编码规则。')+
    (o.leftKeys.length>1?line('year',`第二列提取年份 · ${o.leftKeys[1]} ↔ ${o.rightKeys[1]}`,'支持 2021年、2021.0、2021-12-31 或 2021/12/31 等格式，限 1900 至 2099 年。'):'')+
    `<div class="warn">规则同时作用于两表。不同原始键归到同一键时，需要逐组核查。会计年度不一定等于自然年。</div><div class="foot"><button id="saveFormat" class="primary">应用规则</button></div>`);
  on('saveFormat',()=>{
    const fmt={trim:$('trim').checked,padCode:$('padCode').checked,year:!!$('year')?.checked};
    if(Object.values(fmt).some(Boolean))settings.fmt=fmt;
    closeDialog();recalc(fmt);
  });
}
function comparison(){
  const s=result.summary;
  modal('试算对比与建议',`<p class="note">${esc(JLReport.rules(result.options).join('，')||'当前按原值匹配，没有应用试算规则。')}</p>
  <div>${JLReport.advice(s,result.options).map(a=>`<p>· ${esc(a)}</p>`).join('')}</div>
  <h3>原始数据与当前口径</h3><div class="scroller"><table><thead><tr><th>指标</th><th>原始</th><th>当前</th></tr></thead><tbody>${JLReport.comparison(s,base.summary).map(([t,a,b])=>`<tr><td>${t}</td><td>${fmt(a)}</td><td><b>${fmt(b)}</b></td></tr>`).join('')}</tbody></table></div>
  <div class="foot"><button id="downloadMd" class="primary">导出诊断报告</button></div>`);
  on('downloadMd',exportMd);
}


function list(resetPage=true){
  if(resetPage)page=0;
  const groups=result.groups;
  categories=[
    ['issues','全部待查',g=>g.violation||g.collision||g.extra||!g.a||!g.b],
    ['mm','多对多',g=>g.type==='mm'],['oneMany','一对多',g=>g.type==='oneMany'],
    ['manyOne','多对一',g=>g.type==='manyOne'],
    ['onlyLeft','仅主表',g=>g.type==='onlyLeft'],['onlyRight','仅副表',g=>g.type==='onlyRight'],
    ['recovered','格式找回',g=>g.recovered],['blanks','空键',g=>g.invalid],['collision','格式碰撞',g=>g.collision],
    ['all','所有组',()=>true]
  ].map(([key,title,check])=>({key,title,check,n:groups.reduce((n,g)=>n+Number(!!check(g)),0)}))
    .filter(c=>c.n||['issues','all'].includes(c.key));
  if(!categories.some(c=>c.key===tab))tab='issues';
  html('tabs',categories.map(c=>`<button data-tab="${c.key}" aria-pressed="${c.key===tab}">${c.title}<small>${fmt(c.n)}</small></button>`).join(''));
  const query=$('query').value.toLowerCase().trim();
  const {check}=categories.find(c=>c.key===tab);
  filtered=groups.filter(g=>check(g)&&(!query||g.key.join(' ').toLowerCase().includes(query)));
  renderPage();
}
on('tabs',e=>{
  const b=e.target.closest('button');
  if(b){tab=b.dataset.tab;list()}
});
on('query',()=>list(),'input');
function renderPage(){
  const n=filtered.length;
  const pages=Math.max(1,Math.ceil(n/pageSize));
  page=Math.min(Math.max(0,page),pages-1);
  const start=page*pageSize, rows=filtered.slice(start,start+pageSize);
  const th=cur.options.leftKeys.map(k=>`<th title="${esc(k)}">${esc(k)}</th>`).join('');
  const content=rows.map((g,i)=>{
    const cells=g.key.map((v,k)=>`<td class="code" data-label="${esc(cur.options.leftKeys[k])}" title="${esc(readKey(v))}">${esc(readKey(v))}</td>`).join('');
    const count=mode==='left'?g.a+g.extra:g.joined;
    return `<tr data-index="${start+i}">${cells}<td><span class="chip ${g.type}">${JLEngine.labels[g.type]}</span>${g.collision?' <span class="chip mm">碰撞</span>':''}</td><td class="num" data-label="主表">${fmt(g.a)}</td><td class="num" data-label="副表">${fmt(g.b)}</td><td class="num" data-label="${mode==='left'?'左':'内'}连接">${fmt(count)}</td><td data-label="新增" class="num ${g.extra?'pos':''}">${g.extra?sign(g.extra):'—'}</td><td class="end"><button class="link">看原行 ${icon('chev')}</button></td></tr>`;
  }).join('');
  html('data',n?`<table><thead><tr>${th}<th>匹配关系</th><th class="num">主表行</th><th class="num">副表行</th><th class="num">${mode==='left'?'左':'内'}连接行</th><th class="num">重复新增</th><th></th></tr></thead><tbody>${content}</tbody></table>`:
    `<p class="empty">${$('query').value?'本分类内没有符合搜索条件的键。': '当前口径没有待查组。仍需核对数据覆盖范围与研究口径。'}</p>`);
  html('pager',`<span>${n?fmt(start+1)+'–'+fmt(start+rows.length)+' / ':''}共 ${fmt(n)} 组</span><div class="row"><button id="prev"${disabled(!page)}>上一页</button> ${fmt(page+1)} / ${fmt(pages)} <button id="next"${disabled(page+1>=pages)}>下一页</button></div>`);
  on('prev',()=>{page--;renderPage()});on('next',()=>{page++;renderPage()});
}
on('data',e=>{
  const row=e.target.closest('tr[data-index]');
  if(row)details(filtered[+row.dataset.index]);
});
function details(g){
  const read=(table,idx,side)=>{
    if(!idx.length)return `<h3>${side} · 无对应记录</h3>`;
    const width=Math.min(table.headers.length,256);
    const limit=Math.min(80,Math.floor(3000/width));
    return `<h3>${side} · ${esc(sourceName(table))} <span class="muted">${fmt(idx.length)} 行${idx.length>limit?'，仅展示前 '+limit+' 行':''}</span></h3><div class="scroller"><table><thead><tr><th>原行号</th>${table.headers.map(t=>`<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>${idx.slice(0,limit).map(i=>`<tr><td class="num">${table.lines[i]}</td>${table.rows[i].map(c=>`<td>${esc(c.length>1500?c.slice(0,1500)+'…':readKey(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  };
  const equation=g.a&&g.b?`${fmt(g.a)} × ${fmt(g.b)} = ${fmt(g.joined)} 行，重复匹配新增 ${fmt(g.extra)} 行。`:`该组没有匹配项，左连接保留 ${fmt(g.a)} 行，内连接保留 0 行。`;
  let diagnosis=g.invalid?'空键无法确定企业或年份，需从来源补查。':!g.a||!g.b?'请核对代码位数、年份格式和来源覆盖范围。仅某一侧出现的记录需要独立判断。':g.a>1||g.b>1?'先确认每一行代表的对象。若主表混有不同口径，先按研究定义筛选。若副表是事件明细，先核对事件编号再汇总。':'确认两份记录属于同一观测单位。';
  if(g.recovered) diagnosis='本组有 '+fmt(g.recovered)+' 行主表记录原先未匹配。请逐条核对补零、年份或空白处理是否合理。';
  if(g.collision) diagnosis='同一张表内不同的原始键在格式试算后变成同一个键。请核实是否确为同一观测单位。';
  modal('核查原始记录',`<div><span class="chip ${g.type}">${JLEngine.labels[g.type]}</span>　<b>${esc(g.key.map(readKey).join(' / '))}</b></div>
    <div class="note"><b>${equation}</b>${opts.aggregateRight&&g.right.length>1?' 副表按键汇总试算，下方仍展示汇总前的明细。':''}</div>
    <p>${diagnosis}</p>${read(cur.left,g.left,'主表')}${read(cur.right,g.right,'副表')}
    <div class="foot"><span class="muted">行号含表头。∅ 代表空白，首尾有空白的字段用引号标示。</span><button id="back">返回</button></div>`,true);
  on('back',closeDialog);
}
function importer(edit){
  let current=true;
  const draft=edit?[cur.left,cur.right]:[null,null],files=[null,null],seq=[0,0];
  let pairs=edit?cur.options.leftKeys.map((k,i)=>[cur.left.headers.indexOf(k),cur.right.headers.indexOf(cur.options.rightKeys[i])]):[];
  const names=['主表','副表'];
  const expectations=['1:1','m:1','1:m','m:m'];
  modal(edit?'匹配设置':'导入两张表',`<div class="files">${names.map((label,i)=>`<div class="box" id="box${i}"><b>${label} · ${i?'提供附加数据':'确定样本范围'}</b><input type="file" accept=".csv,.tsv,.xlsx" id="file${i}" hidden><button class="link full" id="pick${i}"></button><div id="sheet${i}"></div><div class="muted" id="meta${i}"></div></div>`).join('')}</div>
    <div id="map" hidden><h3>匹配列 <span class="muted">从左到右一一对应，请核对自动建议</span></h3><div id="pairs"></div>
    <div id="timeOnly" class="warn" hidden>当前只按时间匹配，同年不同企业也会相互配对。构建企业面板时，请增加主体键并将其置于首位。</div>
    <button class="link small" id="addKey">＋ 增加匹配列</button>
    <label class="line">预期关系<select id="expect"><option>1:1　两表的键都唯一</option><option>m:1　允许主表重复，副表唯一</option><option>1:m　主表唯一，允许副表重复</option><option>m:m　允许两表重复</option></select></label></div>
    <div id="error" class="alert" role="alert"></div>
    <p class="muted" style="margin-top:14px">支持 CSV、TSV、XLSX。单个文件最多 20 MiB、10 万行。Excel 按保存的显示值读取。只导入可信文件，不会上传。</p>
    <div class="foot"><span class="muted">重新诊断将清除当前试算。</span><button id="cancel">取消</button><button class="primary" id="analyze" disabled>开始诊断</button></div>`);
  $('modal').onclose=()=>{current=false;$('modal').onclose=null};
  if(edit)$('expect').selectedIndex=expectations.indexOf(cur.options.expect);
  const err=(msg='')=>{$('error').textContent=msg};
  const boxUpdate=i=>{
    const f=files[i],t=draft[i];
    $('pick'+i).textContent=f?.name||t?.name||'选择文件或拖到这里';
    const sheets=f?.sheets||t?.sheets||[];
    html('sheet'+i,sheets.length?`<select id="page${i}" aria-label="${names[i]}工作表">${choose(sheets,f?.sheet||t?.sheet)}</select>`:'');
    if(sheets.length)on('page'+i,()=>parseFile(i,sheets[+$('page'+i).value]),'change');
    $('meta'+i).textContent=t?`${fmt(t.rows.length)} 行 · ${t.headers.length} 列 · ${t.encoding}`:'';
  };
  function updateMap(auto=false){
    const ready=!!(draft[0]&&draft[1]);
    $('map').hidden=!ready;
    $('analyze').disabled=!ready;
    if(!ready)return;
    if(edit && cur.demo && (draft[0]===cur.left)!==(draft[1]===cur.right)){
      $('map').hidden=true;
      $('analyze').disabled=true;
      err('另一张表仍为合成示例。请同时替换两张表，避免混合示例和真实数据。');
      return;
    }
    const headers=draft.map(t=>t.headers),max=Math.min(6,headers[0].length,headers[1].length);
    if(auto){
      pairs=[];
      for (const re of [/^((?:股票|公司|证券|企业|主体|机构)(?:代码|编号|编码|_?id)|stkcd|id|code|(?:firm|stock|company)_?(?:code|id)|ticker|symbol)$/i,/^(年度|年份|会计年度|申请年度|财年|year|fyear|time)$/i]) {
        const pair=headers.map(arr=>arr.findIndex(k=>re.test(k)));
        if(!pair.includes(-1))pairs.push(pair);
      }
      if(!pairs.length)pairs=[[0,Math.max(0,headers[1].indexOf(headers[0][0]))]];
    }
    html('pairs',pairs.map(([a,b],j)=>`<div class="pair"><select aria-label="主表键 ${j+1}" id="k${j}a">${choose(headers[0],headers[0][a])}</select>${icon('arrow')}<select aria-label="副表键 ${j+1}" id="k${j}b">${choose(headers[1],headers[1][b])}</select><button class="link" id="rm${j}" aria-label="移除第${j+1}个键"${disabled(pairs.length===1)}>${icon('close')}</button></div>`).join(''));
    function warnTimeOnly(){
      $('timeOnly').hidden=!pairs.every(pair=>pair.some((i,c)=>/年|日期|year|date|^time$/i.test(headers[c][i])));
    }
    warnTimeOnly();
    pairs.forEach((pair,j)=>{
      for(const [n,id] of ['a','b'].entries())on('k'+j+id,e=>{pair[n]=+e.target.value;warnTimeOnly();err()},'change');
      on('rm'+j,()=>{pairs.splice(j,1);updateMap();err()});
    });
    $('addKey').disabled=pairs.length>=max;
    on('addKey',()=>{
      pairs.push(headers.map((arr,n)=>arr.findIndex((_,k)=>!pairs.some(p=>p[n]===k))));
      updateMap();
    });
  }
  function parseFile(i,sheet){
    err();draft[i]=null;
    const f=files[i]||draftFile(i);
    if(!f)return;
    f.sheet=sheet;
    try{draft[i]={...JLIO.parse(f.bytes,f.name,sheet),name:f.name,bytes:f.bytes}}
    catch(e){err(names[i]+' · '+e.message)}
    boxUpdate(i);updateMap(true);
  }
  function draftFile(i){
    if(edit&&cur[['left','right'][i]].bytes){
      const t=cur[['left','right'][i]];
      return files[i]={bytes:t.bytes,name:t.name,sheets:t.sheets};
    }
  }
  async function loadFile(i,file){
    if(!file)return;
    const key=++seq[i];err();draft[i]=null;files[i]=null;
    boxUpdate(i);updateMap();$('meta'+i).textContent='正在读取…';
    try{
      if(file.size>20*1024*1024)throw Error('单个文件不能超过 20 MiB。');
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(!current||seq[i]!==key)return;
      const sheets=/\.xlsx$/i.test(file.name)?JLIO.sheetNames(bytes):[];
      files[i]={name:file.name,bytes,sheets};
      parseFile(i,sheets[0]);
    }catch(e){if(current&&seq[i]===key){boxUpdate(i);err(names[i]+' · '+e.message)}}
  }
  names.forEach((_,i)=>{
    boxUpdate(i);
    on('pick'+i,()=>$('file'+i).click());
    on('file'+i,e=>{loadFile(i,e.target.files[0]);e.target.value=''},'change');
    const b=$('box'+i);
    b.ondragover=e=>{e.preventDefault();b.classList.add('drag')};
    b.ondragleave=()=>b.classList.remove('drag');
    b.ondrop=e=>{e.preventDefault();b.classList.remove('drag');loadFile(i,e.dataTransfer.files[0])};
  });
  updateMap();
  on('cancel',closeDialog);
  on('analyze',()=>{
    try{
      const options={leftKeys:pairs.map(p=>draft[0].headers[p[0]]),rightKeys:pairs.map(p=>draft[1].headers[p[1]]),expect:expectations[$('expect').selectedIndex]};
      const keepDemo=edit&&cur.demo&&draft[0]===cur.left&&draft[1]===cur.right;
      loadData({left:draft[0],right:draft[1],options,demo:keepDemo});
      closeDialog();
    }catch(e){err(e.message)}
  });
}
on('import',()=>importer(false));on('demo',demo);
function exportMd(){
  save('JoinLens-诊断记录.md',JLReport.text(result,base,{demo:cur.demo,sources:[cur.left,cur.right].map(sourceName)}),'text/markdown;charset=utf-8');
}
function exportCSV(){
  save('JoinLens-异常清单.csv',JLIO.csv(JLReport.detail(result,cur.left,cur.right)),'text/csv;charset=utf-8');
}
on('detailsCSV',exportCSV);
on('export',()=>{
  modal('导出结果',`<p>按当前试算口径导出，搜索与分类筛选不会影响导出范围。</p>
    <h3>诊断报告 · Markdown</h3><p class="muted">汇总指标、表名与列名、试算规则、复核建议。可用于研究日志，含筛选值。</p><button id="md">下载报告</button>
    <h3>异常清单 · CSV</h3><p class="muted">全部 ${fmt(result.summary.issueGroups)} 个待查组，包含原始键值及对应行号。分享前注意脱敏。</p><button id="csv">下载清单</button>
    ${result.summary.recoveredLeft?`<h3>格式找回清单 · CSV</h3><p class="muted">包含 ${fmt(result.summary.recoveredLeft)} 条新匹配主表记录所在的完整键组，供核对两表原始键值。</p><button id="recover">下载找回清单</button>`:''}
    ${cur.demo?`<h3>合成示例 · CSV</h3><p class="muted">用文本方式导入 Excel，保留证券代码前导零。</p><div class="actions"><button id="dlL">财务报表</button><button id="dlR">专利申请</button></div>`:''}`);
  on('md',exportMd);on('csv',exportCSV);
  if($('recover'))on('recover',()=>save('JoinLens-格式找回.csv',JLIO.csv(JLReport.detail(result,cur.left,cur.right,true)),'text/csv;charset=utf-8'));
  if(cur.demo)[cur.left,cur.right].forEach((t,i)=>on(i?'dlR':'dlL',()=>save(t.name,JLIO.csv([t.headers,...t.rows]),'text/csv;charset=utf-8')));
});
on('help',()=>{
  modal('如何使用合表镜',`<h3>先确定一行代表什么</h3>
    <p>假设要构建企业年度面板，每个企业年度只应有一行。合成示例中，财务表有 30,000 个企业年度，其中 500 个还含母公司报表。专利表一行是一件申请。</p>
    <h3>用三步检查示例</h3>
    <p>1. 在多对多分类点「看原行」，核对两条财务记录如何与三条专利明细组合出六行。</p>
    <p>2. 先单独打开「统一匹配键格式」，在左连接下观察找回记录为何增加行数。再筛选合并报表并按键汇总专利，查看剩余的 100 条未匹配记录。</p>
    <p>3. 用「导入数据」换成自己的文件，按顺序指定同一组键。自动建议需要核对。每次检查一对表，多表请按实际合并顺序逐步检查。</p>
    <h3>计算方法</h3>
    <p>对同一键，主表有 L 条，副表有 R 条。左连接保留 L × max(1, R) 行。内连接保留 L × R 行。重复新增为 L × max(0, R − 1)。内连接的增行可能与漏配相抵。匹配率的分母是当前主表总行数。</p>
    <p>默认按字符串精确匹配。任一键分量为空或全为空白就视作空键，逐行单列且不匹配。预期关系里的 1 表示对应一侧的非空键应唯一，m 表示允许重复。重复新增、违反预期、未匹配及同表格式碰撞均纳入待查。</p>
    <h3>数据与限制</h3>
    <p>格式找回只统计保留下来的主表记录中，原值没有匹配、统一格式后才匹配的行。可在「导出结果」下载单独的找回清单。试算仅预测记录条数，不会去重或改写数据。汇总计数前要确认申请号是否唯一，未匹配不能直接补零。CSV/TSV 支持 UTF-8、GB18030。Excel 请先重算并保存，日期建议显示为 yyyy-mm-dd。全空行跳过，首个非空行为表头。</p>
    <p class="note">本页无联网请求。导出报告可能包含文件名与筛选值，清单含原始键。仅打开可信来源的文件，分享前请检查隐私。</p>
    <div class="foot"><button id="compareHelp">查看本次检查建议</button><button class="primary" id="understood">知道了</button></div>`);
  on('understood',closeDialog);on('compareHelp',comparison);
});
on('licenseLink',e=>{e.preventDefault();modal('开源许可','<pre>'+esc($('license').content.textContent)+'</pre>')});
demo();
