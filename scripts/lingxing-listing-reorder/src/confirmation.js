async function sha256(data) {
  const bytes=await crypto.subtle.digest('SHA-256',data);
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
function projectConfirmed(snapshot,pack) {
  const approved=new Map(),former=new Map();
  if(!pack||!snapshot.ledger)return {snapshot,approved,former};
  const {listing,order,board,plan,ledger}=snapshot;
  const lookup=(a,sku)=>listing.find(r=>r.active&&r.sid===a.target&&r.sku===a.sku&&r.msku===a.msku&&r.fnsku&&r.fnsku===a.fnsku&&
    ledger.get(sku)?.some(l=>l.type===37&&l.sn===a.shipment&&l.batch===a.batch&&l.pos.includes(a.po)&&l.qty===-a.quantity&&
       (!l.sid||l.sid===a.target)));
  const poMap=new Map(order.map(o=>[o.po,o]));
  const ppMap=new Map(plan.map(p=>[p.plan,p]));
  const seller=new Map(plan.filter(p=>p.sid&&p.store&&p.store!=='-').map(p=>[p.sid,p.store]));
  const orders=new Map(),plans=new Map();
  for(const a of pack.assignments) {
    const x=lookup(a,a.sku);
    if(!x||!seller.has(a.origin)||!a.lineIds.length)continue;
    const p=ppMap.get(a.plan),o=orders.get(a.po)||poMap.get(a.po);
    if(!p||!o||p.status!==-2||![2,9].includes(o.status)||!o.date||/取消|等待买家付|等待买家支/.test(o.sub))continue;
    const lines=o.lines.filter(i=>a.lineIds.includes(i.id));
    if(p.sid&&p.sid!==a.origin||p.links.length!==a.lineIds.length||lines.length!==a.lineIds.length)continue;
    if(lines.some(i=>{
      const refs=board.filter(b=>b.po===o.po&&b.items.includes(i.id));
      return !i.received||i.returned||i.count!==i.received||i.plans.length!==1||i.plans[0]!==p.plan||
        i.sid&&i.sid!==a.origin||!p.links.some(l=>l.id===i.id&&l.po===o.po&&l.sku===i.sku)||
        refs.length!==1||!refs[0].receipt||refs[0].sku!==i.sku||refs[0].sid&&refs[0].sid!==a.origin;
    }))continue;
    if(p.sid && lines.every(i=>i.sid))continue;
    if(a.target===a.origin) {
      if(p.pid!==x.pid||p.sku!==x.sku||p.qty!==a.quantity)continue;
      if(lines.some(i=>i.pid!==x.pid)&&!snapshot.batches.some(b=>b.pid===x.pid&&b.plans.includes(p.plan)&&
         b.pos.includes(o.po)&&b.batch===a.batch&&b.qty===a.quantity))continue;
    } else if(!snapshot.labels.some(b=>b.sid===x.sid&&b.pid===x.pid&&b.batch===a.batch&&b.plans.includes(p.plan)&&b.pos.includes(o.po)))continue;
    // Never attribute sibling lines of a multi-plan PO to this confirmation.
    plans.set(p.plan,{...p,sid:a.origin,store:seller.get(a.origin)});
    orders.set(o.po,{...o,lines:o.lines.map(i=>lines.includes(i)?{...i,sid:a.origin}:i)});
    approved.set(JSON.stringify([x.sid,x.sku]),{source:seller.get(a.origin),plan:p.plan,po:o.po,
      shipment:a.shipment,batch:a.batch,reviewDate:pack.reviewDate,cross:a.target!==a.origin});
  }
  for(const a of pack.links) {
    const x=lookup(a,a.former),o=poMap.get(a.po);
    if(!x||!o||![2,9].includes(o.status)||!o.lines.some(i=>i.sku===a.former&&i.sid===a.target&&i.received))continue;
    const key=JSON.stringify([x.sid,x.sku]);
    if(!former.has(key))former.set(key,[]);
    former.get(key).push({sku:a.former,po:a.po,shipment:a.shipment,qty:a.quantity});
  }
  return {snapshot:{...snapshot,plan:plan.map(p=>plans.get(p.plan)||p),order:order.map(o=>orders.get(o.po)||o)},approved,former};
}

// Find only eligible Listing identities. Even the prior SKU must already
// appear on a received line visible to this account, in the same shop.
async function matchingTargets(index,scope,snapshot,firstPass) {
  if(!index||!scope.owner||!globalThis.crypto?.subtle)return null;
  const company=await sha256(new TextEncoder().encode(String(scope.app.$store.state.myInfo.zid)));
  const checks=new Set(index.checks);
  const needs=new Set(firstPass.rows.filter(x=>!x.transferProof&&(x.derived||x.issue)).map(x=>x.key));
  const candidates=new Map();
  for(const r of snapshot.listing){
    if(!r.active||!r.fnsku||!needs.has(JSON.stringify([r.sid,r.sku])))continue;
    const x={target:r.sid,sku:r.sku,msku:r.msku,fnsku:r.fnsku};
    candidates.set(await targetKey(company,x),x);
  }
  const out={scope:company,checks,reviewDate:index.reviewDate,assignments:[],links:[]};
  for(const [key,x] of candidates){
    if(checks.has(await proofKey(company,'purchase',key)))out.assignments.push({...x,key});
    if(!checks.has(await proofKey(company,'history',key)))continue;
    const visible=new Set();
    for(const o of snapshot.order)if([2,9].includes(o.status))
      for(const i of o.lines)if(i.sid===x.target&&i.received&&i.sku)visible.add(i.sku);
    for(const former of await Promise.all([...visible].map(async sku=>
      checks.has(await proofKey(company,'material',key,sku))?sku:null))){
      if(former)out.links.push({...x,key,former});
    }
  }
  return out.assignments.length||out.links.length?out:null;
}

// Reconstruct the reviewed tuple from visible dispatches and linked PO
// lines. The normal conflict and transfer checks still run afterwards.
async function restoreProofs(targets,snapshot) {
  const {ledger,plan,order}=snapshot;
  const out={reviewDate:targets?.reviewDate,assignments:[],links:[]};
  if(!targets)return out;
  const pos=new Map(order.map(o=>[o.po,o]));
  const plans=new Map(plan.map(p=>[p.plan,p]));
  const stores=[...new Set(plan.filter(p=>p.sid&&p.store&&p.store!=='-').map(p=>p.sid))];
  const seen=new Set();
  for(const {key,...x} of [...targets.assignments,...targets.links]){
    const matched=async a=>{
      const proof=await documentKey(targets.scope,key,a);
      if(seen.has(proof)||!targets.checks.has(proof))return false;
      seen.add(proof);
      return true;
    };
    for(const line of ledger.get(x.former||x.sku)||[]){
      if(line.type!==37||!(line.qty<0)||!line.sn||!line.batch||line.sid&&line.sid!==x.target)continue;
      for(const po of line.pos){
        const o=pos.get(po);
        if(!o||![2,9].includes(o.status))continue;
        const a={...x,po,shipment:line.sn,batch:line.batch,quantity:-line.qty};
        if(x.former){
          if(await matched(a)){out.links.push(a);}
          continue;
        }
        for(const ref of new Set(o.lines.flatMap(i=>i.plans))){
          const p=plans.get(ref);
          if(!p?.links.length||p.links.some(l=>l.po!==po))continue;
          const lineIds=p.links.map(l=>l.id);
          for(const origin of stores){
            const candidate={...a,origin,plan:ref,lineIds};
            if(await matched(candidate)){out.assignments.push(candidate);}
          }
        }
      }
    }
  }
  return out;
}
