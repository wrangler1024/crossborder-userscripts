let displayed=null;
function applyReviewMode(result) {
  const automatic=!!(result.erpRows&&reviewSession?.automatic);
  const useERP=automatic&&reviewSession.off;
  items=useERP?result.erpRows:result.rows;
  const button=$('#review-toggle'),note=$('#proof-status');
  const used=items.filter(x=>x.review).length;
  button.hidden=!!indexedReview&&!automatic;
  if(automatic){
    button.textContent=useERP?'启用自动核验':'仅用 ERP';
    note.textContent=useERP?'已停用自动归属':`自动核验 · 全部店铺匹配 ${used} 款`;
    note.title='当前查询全部店铺的归属匹配数。左侧已确认归属随店铺和关键词筛选。';
  } else {
    note.textContent='仅用 ERP · 无匹配的确认资料';
  }
  const inferred=items.filter(x=>x.derived&&!x.issue).length;
  const traced=items.filter(x=>x.traced&&!x.issue&&!x.derived).length;
  coverage=` · 在售 ${result.active} 条 · 缺配对或标识 ${result.unmatched} 条 · 加工佐证 ${traced} 款 · 仅推算 ${inferred} 款`;
  setStores();
  resetList();
}
function setStores() {
  const options=new Map(items.map(x=>[x.sid||x.store,x.store]));
  $('select').innerHTML='<option value="">全部店铺</option>'+[...options].map(([sid,name])=>`<option value="${esc(sid)}">${esc(name)}</option>`).join('');
  if (!options.has(state.store)) state.store='';
  $('select').value=state.store;
}
async function refresh(force=false) {
  if (preview || controller) return;
  displayed=null;
  const token=new AbortController();
  controller=token;
  const progress=new Map();
  const status=$('.loading');
  const parts=all('.filters,.body,footer');
  parts.forEach(el=>el.hidden=true);
  $('[data-act=reload]').disabled=true;
  $('#review-toggle').disabled=true;
  status.hidden=false;
  function describe() {
    if (token.signal.aborted) return;
    status.innerHTML=`<h3>正在核对领星数据</h3><p>按当前筛选读取全部在售页及可见采购历史</p>
    ${[...progress].map(([k,n])=>`<div class="row"><span>${esc(k)}</span><b>${n}</b></div>`).join('')}
    <button data-act="close" class="outline">取消读取</button>`;
  }
  describe();
  try {
    const result=await loadLive(token.signal,(label,n,total)=>{
      progress.set(label,n+' / '+total);describe();
    },force);
    if (token.signal.aborted) return;
    asOf=today();
    displayed=result;
    const elapsed=result.ms<1000?result.ms+' ms':(result.ms/1000).toFixed(1)+' 秒';
    $('#scope').textContent='在售 · 当前筛选全部页　|　采购数据截至 '+asOf+' '+new Date(result.at).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+' 北京时间　|　'+result.mode+' '+elapsed;
    const unavailable=result.noLabels||result.noOutbound;
    $('#transfer').disabled=!!unavailable;
    state.transfer=$('#transfer').checked=!unavailable;
    $('.degraded').hidden=!result.limited&&!unavailable&&!result.evidenceMissing&&!result.autoFailed;
    $('.degraded').textContent=[result.limited?'加工记录不可用，仅保留直接关联与可选推算。':'',unavailable?'换标出入库未能完整核对，本次停用跨店转入首批。':'',result.evidenceMissing?`${result.evidenceMissing} 项补查未完成，缺少证据的商品继续待核。`:''].join(' ');
    if(result.autoFailed)$('.degraded').textContent+=' 自动核验未完成，当前仅用 ERP 数据。';
    applyReviewMode(result);
    status.hidden=true;
    parts.forEach(el=>el.hidden=false);
    $('[data-period][aria-pressed=true]').focus({preventScroll:true});
  } catch(error) {
    if (token.signal.aborted) return;
    token.abort();
    displayed=null;items=[];dropCache();
    const message=typeof error?.message==='string' && /^(Listing|在售|当前|未找到|采购|无法|读取|组合|组件|请在|核对)/.test(error.message)
      ? error.message : '未能完成对账，请检查登录、权限和数据范围。';
    status.innerHTML=`<h3>本次统计未完成</h3><p>${esc(message)}</p><button class="outline" data-act="reload">重试</button>`;
  } finally {
    if (controller===token) {
      controller=null;
      $('[data-act=reload]').disabled=false;
      $('#review-toggle').disabled=false;
    }
  }
}

function bindReview() {
  if(preview)return;
  $('#review-toggle').addEventListener('click',()=>{
    if(controller||!reviewSession?.automatic||!displayed?.erpRows)return;
    try{
      if(!sameAccount(reviewSession.scope,scopeOf(listingContext())))return invalidate();
    }catch{return invalidate();}
    reviewSession.off=!reviewSession.off;
    applyReviewMode(displayed);
  });
}
