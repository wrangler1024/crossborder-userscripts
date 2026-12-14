// Supplemental evidence is fetched only for exceptions. Missing or truncated
// results never qualify a record. Stock movements alone do not create orders.
function isClosedPlan(p,logs) {
  if(!p.logId||!p.plan||p.status!==-2||p.links.length||!Array.isArray(logs)||!logs.length)return false;
  const last=[...logs].sort((a,b)=>textOf(b.ol_time).localeCompare(textOf(a.ol_time)))[0];
  return last.business_id===p.logId && !!dateOf(last.ol_time) && last.ol_type_text==='完成' &&
    textOf(last.ol_detail).includes('【'+p.plan+'】结束采购');
}
function mergePlans(refs,plans,o,i,b) {
  if(refs.length<2||!i.sid||!b||b.sid!==i.sid||!o.date||o.sub.includes('取消')||
      i.returned!==0||i.received==null||i.received>i.count||!i.pid||i.combos.length) return null;
  const a=refs.map(k=>plans.get(k));
  if(!a.every(p=>p&&p.sid===i.sid&&p.status===-2&&p.sku===i.sku&&p.pid===i.pid&&
    p.qty>0&&p.created&&p.created<=o.date&&p.created===a[0].created&&p.links.length===1&&
    p.links[0].po===o.po&&p.links[0].id===i.id&&p.links[0].sku===i.sku))return null;
  if(a.reduce((s,p)=>s+p.qty,0)!==i.count)return null;
  return {...a[0],qty:i.count,merged:refs};
}
function netAfterProcessing(g,x,ledger) {
  // Require one unambiguous component batch, with its full purchase intake
  // debited to this completed process before the subsequent return.
  const {o,i}=x;
  if(!ledger || g.lines.length!==1 || g.lots.length!==1 || g.sns.length!==1 ||
      i.returned<=0 || i.received<=0 || i.received+i.returned!==i.count || g.completed*x.ratio!==i.count) return false;
  const moves=ledger.get(i.sku)||[];
  const intake=moves.filter(v=>v.type===22&&v.pos.includes(o.po)&&v.pid===i.pid&&v.sid===g.sid);
  const used=moves.filter(v=>v.type===35&&v.sn===g.sns[0]&&v.pid===i.pid);
  if(intake.length!==1||used.length!==1)return false;
  const a=intake[0],m=used[0];
  if(o.status!==9||moves.some(v=>v.type===22&&v.pid===i.pid&&v.sid===g.sid&&!v.pos.includes(o.po)))return false;
  if(!a.at||!m.at||!a.batch||a.at>m.at||!m.pos.includes(o.po)||a.batch!==m.batch||
     a.qty!==i.count||m.qty!==-i.count||m.sid!==g.sid)return false;
  const back=moves.filter(v=>v.type===39&&v.pid===i.pid&&v.sid===g.sid&&v.at>m.at);
  if(!back.length||back.some(v=>v.qty>=0||v.pos.some(id=>id!==o.po))||
     back.reduce((n,v)=>n-v.qty,0)!==i.returned)return false;
  return {batch:a.batch,usedAt:m.at,returned:i.returned,returns:back.map(v=>v.sn)};
}

function ledgerEntry(x) {
  const type=Number(String(x.type).slice(0,2));
  return {sku:textOf(x.sku),pid:uid(x.product_id),sid:uid(x.store_id),type,at:textOf(x.batch_time),
    batch:textOf(x.batch_no),sn:textOf(x.order_sn),pos:ids(x.purchase_order_sns),plans:ids(x.plan_sn),
    qty:Number(x.good_num||0)+Number(x.qc_num||0)};
}
async function getLedger(app,sku,signal,targets=[sku]) {
  const res=await app.$get('/api/batch_statement/list',{statement_type_list:'22,25,33,35,36,37,39',
    search_field:'sku',search_value:sku,time_filter_field:'operate_time',sort_field:'batch_time',sort_type:'desc',
    length:500,offset:0},{},null,null,'reorder-exception-'+sku);
  signal.throwIfAborted();
  if(Number(res?.code)!==1||!Array.isArray(res.data?.list)||res.data.list.length!==Number(res.data.total))throw Error('批次流水不完整');
  return res.data.list.filter(x=>targets.includes(textOf(x.sku))).map(ledgerEntry);
}

async function collectEvidence(context,snapshot,firstPass,signal,progress,pack) {
  const closed=new Set(), ledger=new Map(), tasks=[], skus=new Set();
  if(typeof context.app.$get!=='function')return {closed,ledger};
  const targets=firstPass.rows.filter(r=>!r.transferProof&&(r.issue||r.derived));
  const candidates=new Set(targets.map(r=>r.sku));
  for(const p of snapshot.plan) {
    if(!candidates.has(p.sku)||p.status!==-2||p.links.length||!p.logId)continue;
    tasks.push(async()=>{
      const res=await context.app.$get('/api/module/purchase/PurchasePlanLog/lists',
        {business_id:p.logId},{},null,null,'reorder-plan-log-'+p.logId);
      signal.throwIfAborted();
      if(Number(res?.code)!==1||!Array.isArray(res.list))throw Error('计划记录不可见');
      if(isClosedPlan(p,res.list))closed.add(p.plan);
    });
  }
  const full=new Set();
  const material=sku=>{full.add(sku);skus.add(sku);};
  const specs=new Map(snapshot.bundles.map(b=>[b.pid,b.parts]));
  for(const r of targets) {
    if (!r.issue && r.derived && r.events.some(e=>e.derived&&e.received>0&&e.returned>0)) {
      for(const p of specs.get(r.pid)||[])material(p.sku);
    }
    if((r.issue && /组件不足|组件共用|计划归属不唯一/.test(r.issue))||(r.derived&&!r.issue)) {
      skus.add(r.sku);
      for(const b of snapshot.batches.filter(b=>b.pid===r.pid && (b.pos.length>1||b.sources?.some(n=>n.startsWith('AD')))))
        for(const p of specs.get(r.pid)||[])material(p.sku);
    }
  }
  for(const rec of [...(pack?.assignments||[]),...(pack?.links||[])]) {
    if(targets.some(t=>t.sid===rec.target&&t.sku===rec.sku))skus.add(rec.former||rec.sku);
  }
  // A sale needs only dispatches. A component (even if also sold as a
  // standalone SKU) needs a complete ledger, including adjustments/returns.
  if(snapshot.dispatches) {
    const emitted=new Map();
    for(const x of snapshot.dispatches)if(skus.has(x.sku)&&!full.has(x.sku)){
      if(!emitted.has(x.sku))emitted.set(x.sku,[]);
      emitted.get(x.sku).push(x);
    }
    for(const [sku,rows] of emitted){ledger.set(sku,rows);skus.delete(sku);}
  }
  // A shared query prefix only batches requests. Match every result by full SKU and PID.
  const sets=new Map();
  for(const sku of skus) {
    const stem=sku.match(/^(.{3,}-\d{6}-)/)?.[1]||sku;
    if(!sets.has(stem))sets.set(stem,[]);
    sets.get(stem).push(sku);
  }
  for(const [stem,group] of sets) tasks.push(async()=>{
    const rows=await getLedger(context.app,group.length===1?group[0]:stem,signal,group);
    for(const sku of group)ledger.set(sku,rows.filter(x=>x.sku===sku));
  });
  let done=0,missing=0;
  await workers(tasks.length,6,async index=>{
    signal.throwIfAborted();
    try{await tasks[index]();}catch{signal.throwIfAborted();missing++;}
    progress('待核单据及批次',++done,tasks.length);
  });
  return {closed,ledger,missing};
}
