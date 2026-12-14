const analyticsStyle=`
  .body{gap:12px;padding-top:13px}
  .view-nav{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #dddfee;min-height:35px}
  .view-nav .tabs{gap:26px;align-self:stretch}
  .view-nav .tabs button{font-size:14px;padding-bottom:8px}
  .review-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;color:#626983}
  .review-bar .mini{display:flex;align-items:center;flex-wrap:wrap;gap:9px}
  .mini button{padding:3px 9px;border:1px solid #dcdff0;border-radius:6px;background:white;color:#544bb0}
  .mini button:hover{background:#eeecff}.mini button.flag{color:#94601f;border-color:#ebd7ab;background:#fffbf1}
  .review-bar .infer{font-size:12px}.review-bar .review-tools{margin-left:auto}
  .review-tools button{padding:3px 10px;border-radius:6px;background:#ebe8ff;color:#5642b9}
  .review-bar .mini:empty{display:none}
  @media(max-width:890px){.review-bar{flex:none}.review-bar .review-tools{margin-left:0}}
  .view-nav small{padding-bottom:7px}
  .transfer-links{display:flex;align-items:center;gap:6px;margin-bottom:6px}
  .transfer-links button{font-size:12px;color:#126e65;background:#e5f5ef;border:1px solid #cbeadf;border-radius:6px;padding:3px 8px}
  .transfer-links button:hover{background:#d7efe6}
  @media(max-width:1100px){.view-nav .transfer-links+small{display:none}}
  @media(max-width:740px){.view-nav{gap:5px}.transfer-links{margin-bottom:1px}}
  @media(max-width:510px){.filters .modes{grid-column:1/-1}.filters .range{display:none}}
  .metrics{grid-template-columns:repeat(6,minmax(0,1fr));gap:11px}
  .metrics .kpi{display:block;position:relative;text-align:left;padding:12px 15px;overflow:hidden}
  .metrics .kpi b{display:block;font-size:25px;margin:2px 0;letter-spacing:-.35px}
  .metrics .kpi:hover{border-color:#a29ae7}
  .metrics .kpi .symbol{position:absolute;top:10px;right:12px;width:27px;height:27px;border-radius:8px}
  .metrics .kpi small{display:block;font-size:12px;overflow:hidden;text-overflow:ellipsis}
  .metrics .kpi.prime{background:linear-gradient(111deg,#524dc7,#7553d9);color:#fff;border:0}
  .kpi.prime span,.kpi.prime small{color:#edebff}.kpi.prime b{color:#fff}.metrics .prime .symbol{color:white;background:#ffffff2a}
  .overview{display:flex;flex:1;min-height:0;flex-direction:column;gap:12px}
  .plots{display:grid;grid-template-columns:1fr 1fr;gap:14px}
  .plot{padding:13px 18px 12px}
  .plot h3,.group-title,.cause-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
  .plot h3{margin-bottom:6px;font-size:14px}.plot small,.group-title small,.cause-top small{font-weight:400}
  .barline{display:grid;grid-template-columns:84px 1fr 64px 58px;gap:8px;font-size:12px;color:#636983;height:24px;text-align:left}
  .barline:hover:not(:disabled){color:var(--violet)}.barline b,.barline small{text-align:right}.barline b{color:var(--ink)}
  .barline i{height:8px;background:#eff0f8;border-radius:4px;overflow:hidden}
  .barline u{height:100%;display:block;border-radius:inherit;background:linear-gradient(90deg,#7865de,#5b60db)}
  .teal u{background:linear-gradient(90deg,#39b3a2,#249781)}
  .plot .bars{flex:1;display:flex;flex-direction:column;justify-content:space-evenly}
  .group-title,.cause-top{padding:10px 16px;flex-wrap:wrap}.group-title .row{gap:12px}
  .group-title .period button{font-size:12px;padding:3px 12px}
  .rollup{flex:1;min-height:0}
  .rollup .scroll{overflow:auto;overscroll-behavior:contain;flex:1}
  .rollup table{min-width:1030px;table-layout:auto;font-size:13px}
  .rollup tr>:is(th,td){height:38px;padding:0 10px;text-align:right;width:auto;display:table-cell}
  .rollup tr>:first-child{text-align:left;padding-left:16px}.rollup tr>:last-child{padding-right:16px;color:inherit}
  .rollup tr td button{font-size:13px;color:#464078;font-weight:550}
  .rollup tbody tr:hover button{color:var(--violet)}
  .rollup tbody tr:last-child td{border-bottom:0}
  .rollup td strong{color:#5144c3}.rollup td small{display:inline;font-size:11px;color:#8088a1}
  .rollup .no-data{font-size:13px;text-align:center;height:68px}
  .cause-top button,.drilled{font-size:12px;color:var(--violet)}
  .drilled{background:#edeaff;padding:3px 9px;border-radius:5px;gap:5px}
  .cause-top button{border-radius:6px;padding:6px 12px;background:#f1edff}
  .rollup .explain{text-align:left;white-space:normal;min-width:250px}
  .rollup .cause-table{min-width:760px}
  .cause-table td:first-child{min-width:185px}
  .cause-table td i{display:inline-block;vertical-align:middle;height:7px;width:88px;border-radius:4px;background:#efeff7;overflow:hidden;margin-right:10px}
  .cause-table td u{display:block;height:100%;border-radius:4px;background:#e6a455}
  .rollup .cause-table tbody td{height:35px}.cause-top{padding-block:7px}
  .group-title h3,.cause-top h3{font-size:14px}
  .history .notice b{display:block;margin-bottom:3px}
  @media(max-height:830px),(max-width:1250px){
    .body,.overview{gap:8px}.metrics{gap:7px}.metrics .kpi{padding:8px 10px}
    .metrics .kpi b{font-size:21px}.metrics .kpi small{font-size:11.5px}.kpi span{font-size:12px}
    .metrics .kpi .symbol{height:23px;width:23px;top:8px;right:9px}
    .view-nav{min-height:29px}.view-nav .tabs button{font-size:13px;padding-bottom:5px}
    .plot{padding:10px 13px}.plot h3{margin-bottom:4px}.barline{height:21px}
    .rollup tr>:is(th,td){height:35px}.group-title{padding:7px 12px}
  }
  @media(max-width:1020px){.metrics .kpi .symbol,.view-nav small{display:none}.plot h3 small{font-size:11px}.plots{gap:8px}}
  @media(max-width:850px),(max-height:640px){
    .body{overflow:auto}.metrics{grid-template-columns:repeat(3,minmax(0,1fr));display:grid;flex:none}
    .metrics .kpi:nth-child(4){display:block}.metrics .kpi b{font-size:18px}
    .overview{overflow:visible;flex:none}.rollup{flex:auto;min-height:240px;max-height:480px}
    .body .main{flex:none;height:max(420px,55vh)}.plots{grid-template-columns:1fr}
    .view-nav .tabs{gap:16px}.view-nav{flex-wrap:wrap;flex:none}.view-nav .tabs button{font-size:12px}
    .group-title small{display:none}.metrics .kpi{padding:7px}.group-title .row{gap:4px}
    .metrics .kpi small{font-size:10.5px}.view-nav .tabs b{display:inline-block}
    .barline{grid-template-columns:68px 1fr 50px 48px}
  }
  @media(max-width:520px){
    .metrics{grid-template-columns:repeat(2,1fr)}.metrics .kpi span{font-size:11px}
    .metrics .kpi b{display:inline;font-size:15px;float:right;margin:0}
    .metrics .kpi small{clear:both}.plot h3{flex-wrap:wrap;gap:0}
    .view-nav .tabs{width:100%;gap:3px}.view-nav .tabs b{font-size:10px}
    .rollup table tr>:first-child{position:sticky;left:0;background:white;box-shadow:1px 0 0 var(--line)}
    .rollup table tr>th:first-child{top:0;z-index:3;background:#f8f9fd}
  }
`;

const reportColumns=[['total','在售'],['eligible','可判定'],['transferCount','转入首批'],['yes','有返单'],['rate','返单率'],['count','返单次数'],
  ['multi','≥2 次款数'],['first','首返中位'],['gap','间隔中位'],['pieces','采购件数'],['quantityPending','数量待核'],['pending','状态待核']];
const scopeTitles={summary:'汇总分析',detail:'SKU 明细',issues:'待核分析'};
function kpis(a) {
  return [
    ['chart','返单率',percent(a.rate),`${a.yes} 款返单 / ${a.eligible} 款可判定`,'yes'],
    ['clock','返单间隔中位数',fmt(a.gap),`相邻返单 ${a.gapN} 段 · ${a.gapSkus} 款`,'gapAll'],
    ['repeat','首返用时中位数',fmt(a.first),`首批至首返 · ${a.firstN} 款`,'first'],
    ['list','返单次数',a.count+' 次',`其中 ${a.multi} 款返单 ≥ 2 次`,'multi'],
    ['box','返单采购量',a.pieces.toLocaleString('zh-CN')+' 件',`已入库 ${a.received.toLocaleString('zh-CN')} 件 · 退 ${a.returned} 件`,'yes'],
    ['alert','状态待核',a.pending+' 款',`状态确认率 ${percent(a.coverage)}`,'check']
  ].map(([symbol,title,number,sub,filter],i)=>`<button data-metric="${filter}" class="kpi ${i?'':'prime'}" title="${title} · ${sub}，点击查看对应明细">
    <div class="symbol" style="--bg:${i===5?'#fff3d9':'#efedff'};--fg:${i===5?'#ae6b12':'#6554d9'}">${icon(symbol,16)}</div>
    <span>${title}</span><b>${number}</b><small>${sub}</small></button>`).join('');
}
function plot(title,caption,bins,names,unit,key) {
  const total=bins.reduce((n,v)=>n+v,0);
  return `<section class="card plot ${key==='gap'?'teal':''}"><h3>${title}<small>${caption}</small></h3><div class="bars">${bins.map((v,i)=>
    `<button class="barline" data-slice="${key}" data-value="${key==='gap'?i:i+1}" data-caption="${names[i]}" ${v?'':'disabled'}>
    <span>${names[i]}</span><i><u style="width:${(v/(total||1))*100}%"></u></i><b>${v} ${unit}</b><small>${percent(ratio(v,total))}</small></button>`).join('')}</div></section>`;
}
function overviewHTML(base,a) {
  const list=breakdown(base,state.dim,state.orderBy,state.orderDir);
  const body=list.map(g=>`<tr data-slice="${state.dim}" data-caption="${esc(g.name)}" data-value="${esc(g.id)}">
      <td><button>${esc(g.name)} ${icon('arrow',13)}</button></td>${reportColumns.map(([key])=>{
        const cell=key==='rate'?`<strong>${percent(g.rate)}</strong>`:
          key==='gap'||key==='first'?`${fmt(g[key])}${g[key]===null?'':` <small>(${g[key+'N']})</small>`}`:g[key];
        return `<td>${cell}</td>`;
      }).join('')}</tr>`).join('');
  return `<div class="plots">
    ${plot('返单频次分布',`有返单 ${a.yes} 款 · 多次返单占 ${percent(a.multiRate)}`,a.frequency,['返单 1 次','返单 2 次','返单 ≥ 3 次'],'款','frequency')}
    ${plot('相邻返单间隔',`${a.gapN} 段 · 不含首批到首返`,a.gapBins,gapNames,'段','gap')}
    </div><section class="card rollup"><div class="group-title"><div class="row"><h3>横向对比</h3>
    <div class="period"><button data-dim="site" aria-pressed="${state.dim==='site'}">按站点</button><button data-dim="store" aria-pressed="${state.dim==='store'}">按店铺</button></div></div>
    <small>括号内为样本数 · 点击表头排序，点击行查看 SKU</small></div>
    <div class="scroll"><table aria-label="返单对比"><thead><tr><th>${state.dim==='site'?'站点':'店铺'}</th>
    ${reportColumns.map(([k,l])=>`<th aria-sort="${k===state.orderBy?state.orderDir>0?'ascending':'descending':'none'}"><button data-rank="${k}">${l}${k!==state.orderBy?icon('sort',12):state.orderDir===1?'↑':'↓'}</button></th>`).join('')}</tr></thead>
    <tbody>${body||'<tr><td colspan="13" class="no-data">没有匹配的在售 SKU</td></tr>'}</tbody></table></div></section>`;
}
function issuesHTML(base,a) {
  const reasons=pendingGroups(base);
  const clues=reasons.reduce((s,x)=>s+x.leads,0);
  return `<section class="card rollup"><div class="cause-top"><div class="row" style="gap:12px"><h3>状态待核 · ${a.pending} 款</h3><small>每款按首个原因分组，点击行核对单据</small></div>
    <button data-slice="leads" data-caption="待核且有返单线索" ${clues?'':'disabled'}>优先核对 · 本期有返单线索 ${clues} 款 ${icon('arrow',14)}</button></div>
    <div class="scroll"><table class="cause-table" aria-label="待核原因"><thead><tr>
    <th>主要原因</th><th>款数</th><th>占待核</th><th>店铺数</th><th>有返单线索</th><th class="explain">核对建议</th></tr></thead>
    <tbody>${reasons.map(g=>`<tr data-slice="reason" data-value="${g.code}" data-caption="${categories[g.code][0]}">
    <td><button>${categories[g.code][0]} ${icon('arrow',13)}</button></td><td>${g.count}</td>
    <td><i><u style="width:${g.count/a.pending*100}%"></u></i>${percent(g.count/a.pending)}</td><td>${g.stores.size}</td><td>${g.leads}</td>
    <td class="explain">${categories[g.code][1]}</td></tr>`).join('')||'<tr><td colspan="6" class="no-data">当前范围没有待核商品</td></tr>'}</tbody></table></div>
    </section>`;
}

function renderAnalytics(base,visibleCount) {
  const a=aggregate(base),overview=state.screen!=='detail',inReview=state.screen==='issues';
  $('.metrics').innerHTML=kpis(a);
  $('.review-slices').innerHTML=[
    ['quantity','状态已判 · 数量待核',a.quantityPending],
    ['confirmed','已确认归属',a.confirmed],
    ['former','历史配对待核',a.historyPending]
  ].filter(([, ,n])=>n).map(([key,title,n])=>`<button data-slice="${key}" data-caption="${title}" class="${key==='quantity'?'flag':''}">${title} ${n} 款 ${icon('arrow',12)}</button>`).join('');
  $('.view-nav').innerHTML=`<div class="tabs" role="group" aria-label="分析视图">
    ${Object.entries(scopeTitles).map(([id,name])=>`<button data-screen="${id}" aria-pressed="${id===state.screen}">${name}${id==='summary'?'':`<b>${id==='detail'?visibleCount:a.pending}</b>`}</button>`).join('')}</div>
    ${a.transferCount&&!state.drill?`<div class="transfer-links">
      <button data-slice="transfer" data-caption="跨店转入首批">跨店转入首批 ${a.transferCount} 款 ${icon('arrow',12)}</button>
      <button data-slice="transferRepeat" data-caption="转入后本期返单" ${a.transferRepeat?'':'disabled'}>转入后本期返单 ${a.transferRepeat} 款 ${icon('arrow',12)}</button>
    </div>`:''}
    ${state.drill?`<button class="drilled" data-act="clearDrill">${esc(state.drill.caption)} ${icon('close',14)}</button>`:
    `<small>在售 ${a.total} 款 · 可判定 ${a.eligible} 款 · 已确认返单占全部在售 ${percent(a.allRate)}</small>`}`;
  $('.overview').hidden=!overview;
  $('.main').hidden=overview;
  if(overview) $('.overview').innerHTML=inReview?issuesHTML(base,a):overviewHTML(base,a);
  $('.export span').textContent=overview?inReview?'导出待核':'导出汇总':'导出 CSV';
  $('.export').setAttribute('aria-label',$('.export span').textContent);
  $('.export').title=overview?inReview?'导出当前全部待核明细':'导出总计、站点、店铺及间隔分布':'导出当前明细全部分页';
  $('.export').disabled=inReview?!a.pending:overview?!a.total:!visibleCount;
  if(overview){
    $('.paging').hidden=true;
    $('.result').textContent=`本期 ${a.yes} 款返单 · ${a.count} 次`;
    $('.footnote').textContent=coverage||' · 点击分布条或表格行进入明细';
  }
  return overview;
}
function handleAnalytics(e) {
  const b=e.target.closest('[data-screen],[data-slice],[data-metric],[data-dim],[data-rank],[data-act="clearDrill"]');
  if(!b)return false;
  const {screen,slice,value,caption,metric,dim,rank,act}=b.dataset;
  if(dim || rank) {
    if(dim) state.dim=dim;
    else {state.orderDir=state.orderBy===rank?-state.orderDir:-1;state.orderBy=rank;}
    render();return true;
  }
  state.screen=screen||'detail';
  state.drill=null;
  if(slice) state.drill={key:slice,value,caption:slice==='gap'?'间隔 '+caption:caption};
  if(metric==='gapAll'||metric==='first'||metric==='multi')
    state.drill={key:metric,caption:{gapAll:'有相邻返单间隔',first:'本期首次返单',multi:'本期返单 ≥ 2 次'}[metric]};
  state.tab=metric==='check'?'check':metric==='yes'?'yes':'all';
  if (act==='clearDrill')state.tab='all';
  state.selected='';page=1;render();
  $('.body').scrollTop=0;
  return true;
}
function summaryCsv(base) {
  const columns=['数据类型','统计起日','截至日期','含配比推算','检索词','店铺筛选','维度','分组','在售SKU','可判定SKU','待核SKU','确认率','有返单SKU','返单率','已确认返单占全部在售','返单次数','返单1次款数','返单2次款数','返单≥3次款数','多次返单占比','首批至首返中位天数','首返样本款数','相邻返单中位天数','相邻间隔段数','有相邻间隔的款数',...gapNames.map(t=>t+'（段）'),'采购件数','入库件数','退货件数','跨店转入首批口径','转入首批款数','转入后本期有返单款数','转入后本期采购件数','分开判定','状态已判数量待核','确认资料支持款数','历史配对待核款数'];
  const row=(dim,title,g)=>[dataLabel,start(state.period)||'累计',asOf,state.infer?'是':'否',state.q,state.store?base[0]?.store:'全部店铺',dim,title,g.total,g.eligible,g.pending,percent(g.coverage),g.yes,percent(g.rate),percent(g.allRate),g.count,...g.frequency,percent(g.multiRate),g.first,g.firstN,g.gap,g.gapN,g.gapSkus,...g.gapBins,g.pieces,g.received,g.returned,state.transfer?'开启':'关闭',g.transferCount,g.transferRepeat,g.transferPieces,state.split?'开启':'关闭',g.quantityPending,g.confirmed,g.historyPending];
  return csvText([columns,row('合计','当前范围',aggregate(base)),...['site','store'].flatMap(d=>breakdown(base,d,state.orderBy,state.orderDir).map(g=>row(d==='site'?'站点':'店铺',g.name,g)))]);
}
