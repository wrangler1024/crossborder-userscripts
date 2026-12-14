// Supplementary evidence only. A relabelled stock receipt is never a purchase event.
function explainPending(rows,{labels=[],plan,order,batches=[],bundles=[],assembly=[]}) {
  const plans=new Map(plan.map(p=>[p.plan,p]));
  const orders=new Map(order.map(p=>[p.po,p]));
  const kits=new Map(bundles.map(b=>[b.pid,b.parts]));
  const processes=new Map(assembly.filter(o=>o.complete).map(o=>[o.sn,o.products]));
  const sellerNames=new Map(plan.filter(p=>p.sid&&p.store).map(p=>[p.sid,p.store]));
  for(const x of rows) {
    if(!x.issue&&!x.derived)continue;
    const first=(x.issue||'').split('；')[0];
    const po=first.match(/^PO\d+/)?.[0];
    const same=l=>l.sku===x.sku&&l.pid===x.pid&&l.sid===x.sid;
    const receipts=labels.filter(same);
    if(first.includes('首批')) {
      for(const l of receipts) {
        const links=[];
        for(const id of l.pos) {
          const o=orders.get(id);
          if(!o||![2,9].includes(o.status)||!o.date||!l.date||o.date>l.date)continue;
          for (const i of o.lines) {
            const p=i.plans.map(k=>plans.get(k)).find(p=>p&&l.plans.includes(p.plan));
            if(!p||!i.sid||i.sid===x.sid||!i.received||p.sid!==i.sid)continue;
            const parentPlan=p.sku===x.sku&&p.pid===x.pid;
            const materialPlan=p.sku===i.sku&&p.pid===i.pid;
            if(!parentPlan&&!materialPlan)continue;
            if(!(parentPlan&&materialPlan)){
              const joined=p.links.some(a=>a.po===id&&a.id===i.id);
              const packed=batches.some(b=>b.sku===x.sku&&b.pid===x.pid&&b.pos.includes(id)&&b.plans.includes(p.plan));
              if(!joined||!packed) continue;
            }
            links.push({po:id,plan:p.plan,sid:i.sid});
          }
        }
        if(!links.length||new Set(links.map(k=>k.sid)).size!==1)continue;
        const a=links[0],pos=[...new Set(links.map(c=>c.po))].join('、');
        x.audit={code:'relabel',detail:`原采购店铺 ${sellerNames.get(a.sid)||a.sid} · ${a.plan} / ${pos}。${l.date} 换标单 ${l.sn}，${l.qty} 件入 ${x.store}，批次 ${l.batch}。`};
        break;
      }
      if(!x.audit) {
        const l=receipts[0]||batches.find(same);
        if(l)x.audit={code:'history',detail:`本店有 ${l.sn} 入库，关联 ${l.pos.join('、')}，仍需核对采购 SKU 与店铺。`};
      }
    } else if(po && first.includes('计划归属')) {
      const linked=plan.filter(p=>p.sku===x.sku && p.links.some(z=>z.po===po));
      const merged=linked.filter(p=>p.links.some(a=>a.po===po&&linked.some(q=>q!==p&&q.links.some(z=>z.po===po&&z.id===a.id))));
      if(merged.length>1) x.audit={code:'merge',detail:`${merged.map(p=>p.plan+' × '+p.qty).join('、')} 对应 ${po} 的同一明细。`};
      else if(orders.get(po)?.lines.some(i=>i.sku===x.sku&&!i.plans.length))x.audit={code:'unlinked',detail:po+' 的同款采购行存在未关联计划的明细。'};
    } else if(po && first.includes('缺店铺')) {
      const l=receipts.find(l=>l.pos.includes(po));
      if(l)x.audit={code:'shop',detail:`换标单 ${l.sn} 对应 ${po}，只能确认入库去向。`};
    } else if(first.includes('计划缺有效')) {
      const id=first.split(' ')[0],cancel=order.find(o=>[-1,124].includes(o.status)&&o.lines.some(i=>i.plans.includes(id)));
      if(cancel)x.audit={code:'orphan',detail:`${id} 关联过 ${cancel.po}，该采购单已作废。`};
    }
    if(!x.audit) {
      const parts=kits.get(x.pid)||[];
      const focus=po||x.events.find(e=>e.derived)?.po;
      const lines=(orders.get(focus)?.lines||[]).filter(i=>i.pid===x.pid||parts.some(c=>c.pid===i.pid));
      const notes=[];
      if(focus && lines.length) {
        const sum=k=>lines.reduce((s,i)=>s+i[k],0);
        notes.push(`${focus} 关联 ${lines.length} 行，下单 ${sum('count')} 件，入库 ${sum('received')} 件，退货 ${sum('returned')} 件。`);
        const linked=batches.filter(b=>b.pid===x.pid&&b.pos.includes(focus));
        for(const b of linked.slice(0,2)){
          const product=processes.get(b.sn)?.find(p=>p.pid===x.pid);
          notes.push(`${b.sn} 成品入库 ${b.qty} 套${product?'，加工单列示用料 '+product.parts.reduce((s,c)=>s+c.qty,0)+' 件':''}。`);
        }
        if(first.includes('共用')) {
          const multi=parts.find(c=>c.parents?.length>1);
          if(multi)notes.push(`${multi.sku} 被 ${multi.parents.length} 个组合共用。`);
        }
        if(!linked.length && x.derived) notes.push('该笔未匹配成品加工入库。');
      }
      if(notes.length) x.audit={detail:notes.join(' ')};
    }
  }
}
