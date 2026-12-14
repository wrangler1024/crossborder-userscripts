// Resolve only the yes/no question. This path never manufactures a purchase
// quantity or a first order date from an inventory adjustment.
function addStatusProofs(rows,snapshot) {
  const {ledger,order,board,batches,plan,bundles,assembly}=snapshot;
  if(!ledger)return;
  const materials=new Map(bundles.map(b=>[b.pid,b.parts]));
  const plans=new Map(plan.map(p=>[p.plan,p]));
  const claims=new Map(),receipt=new Map();
  for(const b of board)for(const id of b.items)receipt.set(b.po+'|'+id,b);
  for(const o of order) {
    if(![2,9].includes(o.status))continue;
    for(const i of o.lines) {
      if(!claims.has(i.pid))claims.set(i.pid,[]);
      claims.get(i.pid).push({i,o,b:receipt.get(o.po+'|'+i.id)});
    }
  }
  for(const row of rows) {
    if(!row.combo || row.transferProof || (!row.issue&&!row.derived) ||
       row.events.some(e=>e.status==='check') ||
       /缺店铺|冲突|取消|字段不完整|缺首次收货|整批全退|未完整匹配|未完成/.test(row.issue))continue;
    const parts=materials.get(row.pid)||[];
    const keys=new Set([row.pid,...parts.map(x=>x.pid)]);
    const related=[...keys].flatMap(pid=>claims.get(pid)||[]);
    if(!related.length)continue;
    const problem=related.some(({i,o,b})=>{
      const stores=new Set([i.sid,b?.sid,...i.plans.map(n=>plans.get(n)?.sid)].filter(Boolean));
      return stores.size!==1 || !stores.has(row.sid) || !i.count || i.received<=0 ||
        i.returned==null || i.returned>=i.count || !b?.receipt || !o.date ||
        b.order!==o.date || b.sku!==i.sku || /取消|等待买家付|等待买家支/.test(o.sub);
    });
    if(problem)continue;
    const batchesHere=batches.filter(b=>b.pid===row.pid&&b.sku===row.sku);
    const shipped=(ledger.get(row.sku)||[]).filter(v=>v.type===37&&v.pid===row.pid&&v.qty<0);
    const pos=[...new Set(related.map(l=>l.o.po))];
    if(!shipped.length || shipped.some(v=>v.sid!==row.sid||!v.pos.length||v.pos.some(p=>!pos.includes(p))))continue;
    const lastOrder=related.map(x=>x.o.date).sort().at(-1);
    const dates=new Set(related.map(l=>l.o.date));
    const evidence={lastOrder,pos,shipments:[...new Set(shipped.map(v=>v.sn))],processes:[...new Set(batchesHere.map(b=>b.sn))]};
    const valid=row.events.filter(e=>e.status==='valid'&&!e.derived);
    // No suspect order can be a repeat if all were placed before first receipt.
    if (valid.length===1 && valid[0].receipt && lastOrder<valid[0].receipt &&
        /组件共用|组件不足|计划归属不唯一/.test(row.issue)&&
        shipped.some(v=>v.pos.some(p=>valid[0].po.split('、').includes(p)))) {
      row.statusProof={...evidence,preReceipt:true,why:'相关订单均在首批首次收货前下单，历史行分摊仍待核'};
      continue;
    }
    if(!parts.length||!batchesHere.length||related.some(l=>l.i.pid===row.pid||l.i.returned!==0))continue;
    if(batchesHere.some(b=>!b.qty || b.sid!==row.sid || !b.pos.length || b.pos.some(po=>!pos.includes(po)) ||
       !assembly.some(a=>a.complete&&a.sn===b.sn&&a.products.some(p=>p.pid===row.pid&&p.qty===b.qty)) ||
       shipped.filter(v=>v.batch===b.batch).reduce((n,v)=>n-v.qty,0)!==b.qty))continue;
    if(pos.some(po=>!batchesHere.some(b=>b.pos.includes(po)))||shipped.some(v=>!batchesHere.some(b=>b.batch===v.batch)))continue;
    const produced=batchesHere.reduce((n,b)=>n+b.qty,0);
    const balanced=parts.every(c=>{
      const flows=(ledger.get(c.sku)||[]).filter(v=>v.pid===c.pid);
      if(!flows.length||!c.ratio||flows.some(v=>v.sid!==row.sid||![22,25,33,35].includes(v.type)))return false;
      const used=flows.filter(v=>v.type===35);
      if(!used.length || used.some(v=>!batchesHere.some(b=>b.sn===v.sn&&b.from?.includes(v.batch)) ||
         !flows.some(z=>[22,25].includes(z.type)&&z.batch===v.batch&&z.at<=v.at&&z.qty>0)))return false;
      const owned=related.filter(l=>l.i.pid===c.pid);
      return owned.every(l=>flows.some(v=>v.type===22&&v.pos.includes(l.o.po))) &&
        flows.filter(v=>v.type===22).reduce((s,v)=>s+v.qty,0)===owned.reduce((s,l)=>s+l.i.received,0)&&
        flows.reduce((s,v)=>s+v.qty,0)===0 && used.reduce((s,v)=>s-v.qty,0)===produced*c.ratio;
    });
    if(!balanced)continue;
    const firstReceipt=related.map(l=>l.b.receipt).sort()[0];
    if(dates.size===1&&batchesHere.some(b=>b.sources?.some(n=>n.startsWith('AD')))) {
      row.statusProof={...evidence,why:'同日采购与盘盈料共同加工，成品批次和发货相符，盘盈不计新采购'};
    } else if(dates.size>1 && lastOrder<=firstReceipt && batchesHere.length===1&&parts.length===1 &&
        related.every(l=>l.i.count%parts[0].ratio!==0)) {
      row.statusProof={...evidence,why:'分单补齐同一加工批次，单笔不能独立成套，仅判断该批之后的期间'};
    }
  }
}
function applyStatus(row,period,enabled) {
  if(!enabled || !row.pending || !row.statusProof || row.count || row.transfer || row.historyLinks?.length ||
    (!row.statusProof.preReceipt && (!period || row.statusProof.lastOrder>=start(period)))) return row;
  return {...row,pending:false,quantityPending:true,group:'zero',qty:null,pieces:null,received:null,returned:null};
}
function evidenceLabels(row) {
  const out=[];
  if(row.review)out.push('店铺资料核验');
  if(row.quantityPending)out.push('仅判返单状态');
  if(row.historyLinks?.length)out.push('历史配对待核');
  if(row.events.some(e=>e.merged))out.push('同一实购行合并');
  if(row.events.some(e=>e.ended))out.push('排除已结束计划');
  if(row.events.some(e=>e.derived&&e.fullReturn))out.push('排除全退推算批次');
  if(row.events.some(e=>e.process?.gross))out.push('先加工后退货');
  if(row.events.some(e=>e.process?.mixed))out.push('同批配套加工');
  return out;
}
