// Use only the signed-in user's accessible records. A label change moves stock,
// never a purchase. Its source must reconcile to one other buying store.
function transferOrigins({labels=[],outbound=[],plan=[],order=[],board=[],batches=[],assembly=[],noLabels,noOutbound}) {
  const result=new Map();
  if(noLabels||noOutbound||!labels.length||!outbound.length) return result;
  const key=(...fields)=>JSON.stringify(fields);
  const plans=new Map(plan.map(p=>[p.plan,p])),orders=new Map(order.map(o=>[o.po,o]));
  const kits=new Map(batches.map(b=>[b.batch,b])),work=new Map(assembly.filter(t=>t.complete).map(t=>[t.sn,t]));
  const debits=new Map(),credits=new Map(),receipts=new Map(),usage=new Map();
  function index(map,k,v) {
    if(!map.has(k))map.set(k,[]);
    map.get(k).push(v);
  }
  for(const x of outbound){
    index(debits,key(x.sn,x.batch),x);
    index(usage,x.batch,x);
  }
  for(const x of labels)index(credits,x.batch,x);
  for(const x of board)for(const id of x.items)index(receipts,key(x.po,id),x);
  const same=(x,y)=>x.pid===y.pid&&x.sku===y.sku;
  const sameRefs=(a,b)=>a.length>0&&a.length===b.length&&new Set(a).size===a.length&&a.every(v=>b.includes(v));
  const timeKey=x=>String(x||'').slice(0,16).replace('T',' ');
  function paired(x) {
    if(x.type!=='1601'||!x.sn||!x.date||!x.at||!x.batch||!x.pid||!x.sku||!(x.qty>0)||
       x.from?.length!==1||x.source?.length!==1||!x.from[0]||x.from[0]===x.batch||
       credits.get(x.batch)?.length!==1) return null;
    const deb=debits.get(key(x.sn,x.from[0]))||[];
    const matched=deb.filter(y=>y.type==='3401'&&same(x,y)&&y.qty===-x.qty&&
      timeKey(x.at)===timeKey(y.at)&&sameRefs(x.pos,y.pos)&&sameRefs(x.plans,y.plans));
    return matched.length===1?matched[0]:null;
  }
  function resolve(x) {
    if(!x.sid)return null;
    const from=paired(x);
    if(!from||from.sid===x.sid)return null;
    const seen=new Set([x.batch]);
    let origin=x, debit=from;
    // Resolve a second relabel to the original source, rejecting cycles and
    // same-store returns. Do not treat intermediate inventory moves as orders.
    while(origin.source[0].startsWith('AD')) {
      const prev=credits.get(origin.from[0])?.[0];
      if(!prev||seen.has(prev.batch)||prev.sn!==origin.source[0]||!same(x,prev)||
        prev.sid!==debit.sid||timeKey(prev.at)>timeKey(origin.at)||prev.qty<origin.qty||
        !sameRefs(prev.pos,x.pos)||!sameRefs(prev.plans,x.plans))return null;
      seen.add(prev.batch);
      origin=prev;debit=paired(prev);
      if(!debit)return null;
    }
    let sourceProduct;
    if(origin.source[0].startsWith('PT')) {
      const kit=kits.get(origin.from[0]);
      if(!kit || kit.sn!==origin.source[0] || !same(kit,x) || !(kit.qty>=origin.qty) ||
        !kit.date || kit.date>origin.date || !sameRefs(kit.pos,origin.pos) || !sameRefs(kit.plans,origin.plans)) return null;
      const products=work.get(kit.sn)?.products.filter(c=>same(c,x)&&c.qty===kit.qty);
      if(products?.length!==1||!products[0].parts.length)return null;
      sourceProduct=products[0];
    } else if(!origin.source[0].startsWith('IB')||!debit.sid) return null;
    const materials=sourceProduct?.parts||[x];
    const shops=new Set([debit.sid,sourceProduct?.sid,...(sourceProduct?.parts||[]).map(c=>c.sid)].filter(Boolean));
    const purchased=new Map(),planIds=new Set(),pos=new Set();
    let store='';
    for(const ref of x.pos) {
      const o=orders.get(ref);
      if(!o||![2,9].includes(o.status)||!o.date||o.date>origin.date||/取消|等待买家付|等待买家支/.test(o.sub))return null;
      for(const i of o.lines) {
        if(!materials.some(c=>same(c,i)))continue;
        const links=i.plans.filter(sn=>x.plans.includes(sn));
        if(!links.length) continue;
        if(links.length!==1||i.plans.length!==1||!i.sid||!(i.received>0)||!(i.count>0)||i.returned==null||i.returned>=i.count)return null;
        const p=plans.get(links[0]);
        if(!p||p.status!==-2||p.sid!==i.sid||!(same(p,x)||same(p,i))||
          !p.links.some(a=>a.po===ref&&a.id===i.id))return null;
        const proof=receipts.get(key(ref,i.id))||[];
        const b=proof[0];
        if(proof.length!==1||b.sku!==i.sku||b.items.length!==1||b.order!==o.date||
          !b.receipt||b.receipt<o.date||b.receipt>origin.date||!b.plans.includes(p.plan)||(b.sid&&b.sid!==p.sid))return null;
        shops.add(p.sid);purchased.set(i.pid,(purchased.get(i.pid)||0)+i.count);planIds.add(p.plan);pos.add(ref);
        store=p.store||store;
      }
    }
    if(shops.size!==1||shops.has(x.sid)||pos.size!==x.pos.length)return null;
    // Compare gross purchased units with the historical movement, before later returns.
    const required=new Map();
    for(const c of materials) {
      const need=sourceProduct?c.qty:origin.qty;
      if(!(need>0))return null;
      required.set(c.pid,(required.get(c.pid)||0)+need);
    }
    for(const [pid,n] of required)if((purchased.get(pid)||0)<n)return null;
    const sid=[...shops][0];
    // A partial move out does not change the original inbound quantity.
    const later=(usage.get(x.batch)||[]).filter(y=>y.sid===x.sid&&same(y,x)&&y.qty<0);
    if(later.some(y=>timeKey(y.at)<timeKey(x.at)))return null;
    const moved=later.reduce((n,y)=>n-y.qty,0);
    if(moved>=x.qty)return null;
    return {pid:x.pid,date:x.date,at:x.at,sn:x.sn,batch:x.batch,qty:x.qty,from:x.from[0],
      sourceSid:sid,sourceStore:store||'店铺 '+sid,origin:origin.source[0],plans:[...planIds],pos:[...pos],
      moved,outgoing:[...new Set(later.map(y=>y.sn))]};
  }
  for(const l of labels) {
    const transfer=resolve(l);
    if(!transfer)continue;
    const k=key(l.sid,l.sku),prev=result.get(k);
    if(!prev||transfer.at<prev.at||transfer.at===prev.at&&transfer.batch<prev.batch)result.set(k,transfer);
  }
  return result;
}
function afterTransfer(event,transfer) {
  if(event.date!==transfer.date)return event.date>transfer.date;
  const a=String(event.orderAt||'').slice(0,16).replace('T',' ');
  const b=String(transfer.at||'').slice(0,16).replace('T',' ');
  return [a,b].every(v=>/^\d{4}-\d{2}-\d{2} \d\d:\d\d$/.test(v))&&a>b;
}
