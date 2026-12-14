// Scope is the signed-in user's current Listing filter, across pages.
function reconcile(snapshot) {
  const {listing,plan,order,board,bundles=[]}=snapshot;
  const traces=historicalKits(snapshot);
  const transferIndex=transferOrigins(snapshot);
  const key=(sid,sku)=>JSON.stringify([sid,sku]);
  const bySku=new Map(), rows=new Map(), products=new Map(bundles.map(x=>[x.pid,x]));
  const plans=new Map(plan.map(p=>[p.plan,p]));
  const attached=new Map(), evidence=new Map(), components=new Map();
  const push=(map,k,v)=>{if(!map.has(k)) map.set(k,[]);map.get(k).push(v);};
  const distinct=a=>[...new Set(a.filter(Boolean))];
  let unmatched=0,active=0;
  for (const x of listing) {
    if(!x.active) continue;
    active++;
    if(!x.sid || !x.sku || !x.pid) { unmatched++;continue; }
    const k=key(x.sid,x.sku), existing=rows.get(k);
    if(existing) {
      existing.msku=distinct([existing.msku,x.msku]).join(' / ');
      if(existing.pid!==x.pid) existing.issue='同店同 SKU 关联了多个商品档案';
      continue;
    }
    const product=products.get(x.pid);
    const parts=product?.sku===x.sku?product.parts:[];
    const item={...x,key:k,store:x.store||'店铺 '+x.sid,unit:x.combo?'套':'件',events:[],
      parts:parts.map(c=>c.ratio),requirements:parts,groups:new Map(),warnings:new Set(),issue:''};
    rows.set(k,item);push(bySku,x.sku,item);
    for(const c of parts) push(components,c.pid,item);
  }
  for(const b of board) for(const id of b.items) push(evidence,key(b.po,id),b);
  for(const p of plan) for(const a of p.links) push(attached,key(a.po,a.id),p.plan);
  const warn=(row,msg)=>row.warnings.add(msg);
  const candidateMap=new Map();
  const assigned=new Set();
  const fullyReturned=i=>i.count>0&&i.returned===i.count&&i.received===0;
  function group(row,p,o,i,b,derived,proof=null) {
    const k=proof&&!proof.direct?'assembly:'+proof.group:derived?'components:'+o.po:'plan:'+p.plan;
    let g=row.groups.get(k);
    if(!g) {
      g={derived,proof,items:[],planIds:new Set(),qty:proof?proof.qty:derived?null:p.qty};
      row.groups.set(k,g);
    }
    for(const ref of p.merged||[p.plan]) {
      g.planIds.add(ref);
      assigned.add(ref);
    }
    if(p.merged)g.merged=true;
    g.items.push({o,i,b});

  }
  for (const o of order) {
    if (![2,9].includes(o.status) || /等待买家付款|等待买家支付/.test(o.sub)) continue;
    for (const i of o.lines) {
      const k=key(o.po,i.id), ev=evidence.get(k)||[], b=ev[0];
      const refs=distinct([...i.plans,...(attached.get(k)||[]),...ev.flatMap(z=>z.plans)]).filter(v=>v!=='-');
      const p=refs.length===1?plans.get(refs[0]):mergePlans(refs,plans,o,i,b);
      const skus=distinct([...refs.map(sn=>plans.get(sn)?.sku),...i.combos]);
      if(!skus.length) skus.push(i.sku);
      const proof=traces.result.get(traces.lineKey(o.po,i.id));
      const sids=distinct([i.sid,b?.sid,...refs.map(sn=>plans.get(sn)?.sid),proof?.sid]);
      const sid=sids.length===1?sids[0]:'';
      const target=skus.length===1 && sid ? rows.get(key(sid,skus[0])) : null;
      const affected=skus.flatMap(sku=>bySku.get(sku)||[]).filter(r=>!sids.length||sids.includes(r.sid));
      const candidates=(components.get(i.pid)||[]).filter(x=>!sids.length||sids.includes(x.sid));
      const issues=[];
      if(!sid) issues.push(sids.length?'店铺归属冲突':'采购单和计划均缺店铺');
      if(!p||skus.length!==1) issues.push('计划归属不唯一或不可见');
      if(!o.date || !b || ev.length!==1 || b.items.length!==1 || i.sku!==b.sku || b.order!==o.date)
        issues.push('看板与采购单明细未完整匹配');
      if([i.count,i.returned,i.received].includes(null)||!(p?.qty>0)||!i.count) issues.push('数量字段不完整');
      if(p && p.status!==-2) issues.push('采购计划未完成');
      if(o.sub.includes('取消')&&!fullyReturned(i)) issues.push(i.received>0?'交易取消但已有入库':'交易取消但采购单仍有效');
      if(i.received>0 && !b?.receipt) issues.push('缺首次收货日');
      if(p && target && p.pid && p.pid!==target.pid) issues.push('计划与商品档案不一致');
      if(issues.length) {
        for (const r of affected) warn(r, o.po+' '+issues[0]);
        if (!affected.length && skus.includes(i.sku)) for(const r of candidates) warn(r,o.po+' 组件'+issues[0]);
        continue;
      }
      if(proof && !proof.direct) {
        const parent=rows.get(key(sid,proof.sku));
        if (parent?.combo && parent.pid===proof.pid && (!target||target===parent&&proof.mixed)) {
          group(parent,p,o,i,b,false,proof);
          continue;
        }
      }
      if (target) {
        group(target,p,o,i,b,false,proof?.direct&&!p.sid&&!i.sid ?proof:null);
        if(p.sku===i.sku) for (const c of candidates) if(c!==target) warn(c,o.po+' 组件同时独立销售');
        continue;
      }
      // Plan purchased a component directly. Never re-attribute a different parent plan.
      if(p.sku!==i.sku||!candidates.length) continue;
      if(candidates.length!==1 || candidates[0].requirements.some(c=>c.parents?.length!==1 ||
          c.parents[0]!==candidates[0].sku || !c.ratio)) {
        for(const r of candidates) warn(r,o.po+' 组件共用或配比未核实');
        continue;
      }
      const parent=candidates[0];
      push(candidateMap,key(parent.key,o.po),{parent,p,o,i,b});
    }
  }
  for (const set of candidateMap.values()) {
    const {parent,o}=set[0];
    const ratios=parent.requirements.map(c=>set.filter(l=>l.i.pid===c.pid).reduce((s,l)=>s+l.i.count,0)/c.ratio);
    const planSplit=set.some(({p})=>p.links.some(link=>link.po!==o.po));
    if(!ratios.length || !ratios.every(v=>Number.isInteger(v)&&v>0&&v===ratios[0]) || planSplit) {
      warn(parent,o.po+' 组件不足、拆单或配比不一致');continue;
    }
    for(const x of set) group(parent,x.p,o,x.i,x.b,true);
    parent.groups.get('components:'+o.po).qty=ratios[0];
    parent.derived=true;
  }
  for (const p of plan) {
    const row=rows.get(key(p.sid,p.sku));
    if(!row||assigned.has(p.plan)||![2,121,-2].includes(p.status)) continue;
    if(p.status===-2 && !p.links.length && snapshot.closed?.has(p.plan) &&
       !order.some(o=>[2,9].includes(o.status)&&o.lines.some(i=>i.plans.includes(p.plan))) &&
       !board.some(b=>b.plans.includes(p.plan))) {
      row.events.push({plan:p.plan,date:p.created,qty:p.qty,po:'—',status:'skip',reason:'操作记录已结束采购，无有效采购单',draft:true,ended:true});
    } else if(p.status===-2 && !p.links.length) warn(row,p.plan+' 已完成计划缺有效采购单');
    else if (p.status===-2) warn(row,p.plan+' 对应单据不可确认');
    else row.events.push({plan:p.plan,date:p.created,qty:p.qty,po:'—',status:'skip',reason:p.status===2?'待采购，尚未下单':'待审批，未计入',draft:true});
  }
  for (const row of rows.values()) {
    for (const g of row.groups.values()) {
      const lines=g.items, valid=lines.filter(x=>x.i.returned<x.i.count);
      const sum=k=>lines.reduce((s,x)=>s+x.i[k],0);
      const earliest=arr=>arr.filter(Boolean).sort()[0] || '';
      const receipt=earliest(valid.filter(x=>x.i.received>0).map(x=>x.b.receipt));
      const e={date:earliest((valid.length?valid:lines).map(x=>x.o.date)),qty:g.qty,
        orderAt:earliest((valid.length?valid:lines).map(x=>x.b.orderAt||x.o.date)),
        count:sum('count'),received:sum('received'),returned:sum('returned'),receipt,
        po:distinct(lines.map(x=>x.o.po)).join('、'),plan:[...g.planIds].join('、'),
        lines:lines.map(x=>({sku:x.i.sku,count:x.i.count,po:x.o.po})),
        derived:g.derived,merged:!!g.merged,reason:'',status:'valid'};
      if(g.proof) {
        const proof=g.proof;
        if(proof.keys.length!==lines.length || proof.keys.some(k=>!lines.some(x=>traces.lineKey(x.o.po,x.i.id)===k))) {
          e.status='check';e.reason='加工关联的组件明细不齐';warn(row,e.reason);
        } else {
          e.process={sn:distinct(proof.sns).join('、'),lots:proof.lots.join('、'),completed:proof.completed,
            joint:proof.joint,mixed:!!proof.mixed,gross:proof.gross,converted:!proof.direct};
          row.traced=true;
        }
      }
      if(!valid.length && lines.every(({i})=>fullyReturned(i))) {
        e.status='skip';e.fullReturn=true;e.reason='整批全退，不计入有效批次';
      }
      else if(valid.length!==lines.length) {e.status='check';e.reason='部分明细全退，需核对是否重买';}
      else if (!e.process && row.combo && lines.some(x=>x.i.sku!==row.sku)) {
        if (!row.requirements.length || lines.some(x=>!row.requirements.some(c=>c.pid===x.i.pid))) {
          e.status='check';e.reason='组合商品的历史配比待核';
        }
      }
      row.events.push(e);
    }
    if(row.derived && !row.events.some(e=>e.derived&&!e.fullReturn))delete row.derived;
    row.events.sort((a,b)=>a.date.localeCompare(b.date)||a.plan.localeCompare(b.plan));
    const first=row.events.find(e=>e.status==='valid');
    for(const e of row.events) {
      if(e.status==='check') warn(row,e.po+' '+e.reason);
      if(e.status!=='valid'||e===first) continue;
      if(!first.receipt || e.date<first.receipt) {
        e.status='skip';e.beforeReceipt=true;e.reason='早于首批首次实际收货，未计入返单';
      }
    }
    if(!row.warnings.size && !row.issue && !row.derived) {
      const t=transferIndex.get(row.key);
      if(t && row.pid===t.pid && (!first || afterTransfer(first,t))) row.transferProof=t;
    }
    if(!first&&!row.warnings.size) warn(row,missingFirst);
    row.issue=[...row.warnings].join('；')||row.issue;
    delete row.groups;delete row.warnings;delete row.requirements;
  }
  return {rows:[...rows.values()],active,unmatched};
}
