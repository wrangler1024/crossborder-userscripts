// A historical kit needs both the finished process order and its inbound batch.
// Only index associations supported by all the links. Do not link by SKU prefix or dates alone.
function historicalKits({order,plan,board,assembly=[],batches=[],ledger}) {
  const byOrder=new Map(order.map(o=>[o.po,o])), byPlan=new Map(plan.map(p=>[p.plan,p]));
  const byProcess=new Map(assembly.filter(x=>x.complete).map(x=>[x.sn,x]));
  const lineKey=(po,id)=>JSON.stringify([po,id]);
  const receipts=new Map();
  for (const b of board) for(const id of b.items) receipts.set(lineKey(b.po,id),b);
  const unique=xs=>[...new Set(xs.filter(Boolean))];
  const result=new Map(), conflict=new Set(), groups=new Map(), claims=new Map();
  function register(b,lines,sid,qty,direct,joint=false) {
    const keys=lines.map(x=>x.k).sort();
    const group=JSON.stringify([sid,b.pid,keys]);
    const g=groups.get(group)||{group,sid,pid:b.pid,sku:b.sku,direct,qty,keys,lines,completed:0,sns:[],lots:[],joint};
    if(g.qty!==qty || g.joint!==joint || g.lines.some(x=>!lines.some(y=>x.k===y.k&&x.ratio===y.ratio))) g.invalid=true;
    if(g.lots.includes(b.batch)) return;
    g.completed+=joint?qty:b.qty;
    g.sns.push(b.sn);
    g.lots.push(b.batch);
    groups.set(group,g);
  }
  for(const b of batches) {
    if(!b.batch || !b.date || !b.qty || !b.pid || !b.sku || !b.plans.length || !b.pos.length) continue;
    const products=byProcess.get(b.sn)?.products.filter(p=>p.pid===b.pid && p.sku===b.sku && p.qty===b.qty);
    if(products?.length!==1) continue;
    const product=products[0], parts=product.parts;
    if(!parts.length || unique(parts.map(c=>c.pid)).length!==parts.length) continue;
    const shops=[b.sid,product.sid,...parts.map(c=>c.sid)];
    const lines=[],ratios=[];
    let valid=true;
    for(const c of parts) {
      const ratio=c.qty/b.qty;
      if (!Number.isInteger(ratio)||ratio<=0) {valid=false;break;}
      const match=[];
      for(const po of b.pos) {
        const o=byOrder.get(po);
        if(!o || ![2,9].includes(o.status) || !o.date || o.date>b.date || /取消|等待买家付|等待买家支/.test(o.sub)) continue;
        for (const i of o.lines) {
          if(i.sku!==c.sku || i.pid!==c.pid) continue;
          const k=lineKey(po,i.id), receipt=receipts.get(k);
          const refs=unique([...i.plans,...(receipt?.plans||[])]).filter(s=>s!=='-');
          if(refs.length!==1||!b.plans.includes(refs[0])) continue;
          // An order line contributing to more than one finished SKU is ambiguous.
          if(!claims.has(k)) claims.set(k,new Set());
          claims.get(k).add(product.pid);
          const p=byPlan.get(refs[0]);
          if(!p || p.status!==-2 || !receipt?.receipt || receipt.receipt>b.date ||
              receipt.order!==o.date || receipt.sku!==i.sku || receipt.items.length!==1 ||
              !i.count || !(i.received>0) || i.returned==null || i.returned>=i.count ||
              !p.links.some(link=>link.po===po && link.id===i.id)) continue;
          const direct=p.pid===b.pid&&p.sku===b.sku;
          if(!direct&&(p.sku!==c.sku || p.pid!==c.pid)) continue;
          if(i.combos.some(s=>s!==b.sku)) continue;
          match.push({k,i,o,p,receipt,direct,ratio});
        }
      }
      if(!match.length) {valid=false;break;}
      for(const line of match) {
        shops.push(line.i.sid,line.p.sid,line.receipt.sid);
        lines.push(line);
        ratios.push(line.i.count/ratio);
      }
    }
    if(!valid || unique(shops).length!==1) continue;
    const sid=unique(shops)[0];
    if(lines.length>parts.length) {
      // One process may consume multiple independent kits. Each PO must be
      // complete on its own, and the receipts must explain every unit used.
      const slices=unique(lines.map(x=>x.o.po)).map(po=>lines.filter(x=>x.o.po===po));
      if(slices.length!==b.pos.length || lines.some(x=>x.direct || x.i.returned ||
         x.i.count!==x.i.received || x.p.links.length!==1) || unique(lines.map(x=>x.p.plan)).length!==lines.length) continue;
      if(!parts.every(c=>lines.filter(x=>x.i.pid===c.pid).reduce((n,l)=>n+l.i.received,0)===c.qty)) continue;
      if(!slices.every(slice=>{
        const qty=slice[0].i.count/slice[0].ratio;
        return slice.length===parts.length && unique(slice.map(x=>x.i.pid)).length===parts.length &&
          Number.isInteger(qty) && qty>0 && slice.every(x=>x.i.count===x.ratio*qty);
      })) continue;
      for(const slice of slices) register(b,slice,sid,slice[0].i.count/slice[0].ratio,false,true);
      continue;
    }
    const direct=lines.every(x=>x.direct);
    const mixed=!direct&&lines.some(x=>x.direct);
    const sn=unique(lines.map(x=>x.p.plan));
    if(direct && sn.length!==1) continue;
    if(!direct) {
      if(!ratios.every(n=>Number.isInteger(n)&&n>0&&n===ratios[0])) continue;
      if(unique(lines.map(x=>x.o.date)).length!==1) continue;
      // Extra POs, or plans split over other purchases, require manual verification.
      if(b.pos.some(po=>!lines.some(x=>x.o.po===po))) continue;
      if(lines.some(({p,i,o})=>p.links.some(l=>l.id!==i.id||l.po!==o.po))) continue;
    }
    if(mixed){
      // A finished-product plan and a complementary material plan can cover
      // one process only when all purchased units went into that same output.
      if(lines.filter(x=>x.direct).length!==1 || lines.find(x=>x.direct).p.qty!==b.qty ||
         lines.some(x=>x.i.returned!==0||x.i.received!==x.i.count||x.i.count!==x.ratio*b.qty) ||
         unique(lines.map(x=>x.p.plan)).length!==lines.length)continue;
    }
    register(b,lines,sid,direct?lines[0].p.qty:ratios[0],direct);
  }
  for (const g of groups.values()) {
    if(g.invalid || g.lines.some(x=>claims.get(x.k)?.size!==1)) continue;
    g.mixed=!g.direct&&g.lines.some(x=>x.direct);
    if(g.lines.some(x=>g.completed*x.ratio>x.i.received)) {
      g.gross=netAfterProcessing(g,g.lines[0],ledger);
      if(!g.gross)continue;
    }
    for (const k of g.keys) {
      if (result.has(k)) conflict.add(k);
      result.set(k,g);
    }
  }
  for(const g of groups.values()) {
    if(g.keys.some(k=>conflict.has(k))) for(const k of g.keys) result.delete(k);
  }
  return {result,lineKey};
}
