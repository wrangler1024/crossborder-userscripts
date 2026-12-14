const test=require('node:test');
const assert=require('node:assert/strict');
const {summarize,reconcile,isClosedPlan,netAfterProcessing,projectConfirmed,applyStatus,addStatusProofs,
  evidenceLabels,aggregate,selectDrill,collectEvidence}=require('../lingxing-listing-reorder.user.js');

function purchaseData() {
  const sku={sid:'1',sku:'SALE',pid:'12'},d={listing:[{...sku,msku:'M',fnsku:'F',active:true,store:'One'}],
    order:[],board:[],plan:[],assembly:[],batches:[],bundles:[],ledger:new Map()};
  const buy=(n,count)=>{
    const id=String(n),po='O'+id,plan='P'+id,date='2025-02-0'+n;
    const link={po,id,sku:sku.sku};
    d.plan.push({...sku,plan,created:date,qty:count,status:-2,links:[link]});
    d.order.push({po,status:9,date,sub:'交易成功',lines:[{...sku,id,plans:[plan],count,received:count,returned:0,combos:[]}]});
    d.board.push({...sku,po,order:date,items:[id],plans:[plan],receipt:'2025-02-0'+(n+1)});
  };
  buy(1,20);buy(4,60);return d;
}
const run=d=>summarize(reconcile(d).rows[0],0);
function combined(){
  const d=purchaseData(),p=d.plan[1];p.qty=10;
  d.plan.push({...p,plan:'P5',qty:50});
  return d;
}
test('同日两份计划在同一实购明细中合为一次，保留两张计划',()=>{
  const d=combined(),x=run(d);
  assert.equal(x.pending,false);assert.deepEqual([x.count,x.pieces,x.qty],[1,60,60]);
  assert.equal(x.latest.plan,'P4、P5');assert.ok(x.latest.merged);
  d.order[1].status=2;d.order[1].lines[0].received=0;d.board[1].receipt='';
  assert.equal(run(d).count,1);assert.equal(run(d).received,0);
});
test('计划跨天、数量不齐、店铺冲突、商品不一致或多行时不合并',()=>{
  for(const mutate of [p=>p.qty++,p=>p.sid='2',p=>p.pid='22',p=>p.sku='Y',p=>p.created='2025-02-03',
    p=>p.links=[...p.links,{po:'other',id:'99'}],p=>p.status=2]){
    const d=combined();mutate(d.plan[2]);assert.ok(run(d).pending,String(mutate));
  }
});
test('结束采购依赖同一计划的最终操作和无有效关联两个条件',()=>{
  const d=purchaseData();
  const p={...d.plan[0],plan:'P0',logId:'test_P0',links:[]};
  const log={business_id:p.logId,ol_type_text:'完成',ol_detail:'采购计划【P0】结束采购',ol_time:'2025-02-02 10:00'};
  assert.ok(isClosedPlan(p,[log]));assert.ok(!isClosedPlan(p,[{...log,business_id:'other'}]));
  assert.ok(!isClosedPlan(p,[log,{...log,ol_time:'2025-02-02 10:01',ol_type_text:'重开'}]));
  d.plan.push(p);assert.ok(run(d).pending);
  d.closed=new Set(['P0']);assert.equal(run(d).count,1);assert.ok(!run(d).pending);
  d.board.push({po:'Ox',items:['7'],plans:['P0']});assert.ok(run(d).pending);
});
test('后续全退的推算行不污染有效首批，部分退货和不守恒仍须核对',()=>{
  const d=purchaseData(),c={sku:'COMP',pid:'19'};
  d.listing[0].combo=true;d.bundles.push({sku:'SALE',pid:'12',parts:[{...c,parents:['SALE'],ratio:3}]});
  Object.assign(d.plan[1],c);Object.assign(d.order[1].lines[0],c,{returned:60,received:0});Object.assign(d.board[1],c);
  const x=run(d);assert.equal(x.group,'zero');assert.ok(!x.derived);
  assert.ok(evidenceLabels(x).includes('排除全退推算批次'));
  d.order[1].lines[0].returned=59;assert.ok(run(d).derived);
  d.order[1].lines[0].returned=60;d.order[1].lines[0].received=10;assert.ok(run(d).pending);
});
test('确认先加工后退货须逐批核对原料、加工时间、出库和退货数量',()=>{
  const i={count:100,received:80,returned:20,sku:'A',pid:'9'},line={i,o:{po:'O1',status:9},ratio:5};
  const g={lines:[line],lots:['B'],sns:['PT1'],completed:20,sid:'10'};
  const base={pid:'9',sid:'10',batch:'IN',pos:['O1']};
  const intake={...base,at:'2025-03-01',qty:100,type:22};
  const use={...base,at:'2025-03-02',qty:-100,type:35,sn:'PT1'};
  const ret={...base,at:'2025-03-03',qty:-20,type:39,sn:'RETURN'};
  const check=(a,b,c)=>netAfterProcessing(g,line,new Map([['A',[a,b,c]]]));
  assert.equal(check(intake,use,ret).returned,20);
  for(const bad of [{qty:-19},{at:'2025-02-28'},{pos:['O2']},{sid:'99'}])assert.ok(!check(intake,use,{...ret,...bad}));
  assert.ok(!check(intake,{...use,batch:'OTHER'},ret));assert.ok(!check({...intake,qty:80},use,ret));
});
test('混合计划供料须配比、同日、店铺、单据与加工成品同时匹配',()=>{
  const d=purchaseData();d.listing[0].combo=true;
  const parts=[{sku:'A',pid:'100',qty:20},{sku:'B',pid:'101',qty:60}];
  d.order[1].date=d.order[0].date; d.board[1].order=d.board[0].order;
  parts.forEach((c,n)=>{
    Object.assign(d.order[n].lines[0],c);Object.assign(d.board[n],c);d.plan[n].links[0].sku=c.sku;
  });
  Object.assign(d.plan[1],parts[1]);d.order[0].lines[0].combos=['SALE'];
  d.bundles=[{pid:'12',sku:'SALE',parts:parts.map(c=>({...c,ratio:c.qty/20,parents:['SALE']}))}];
  const end={sku:'SALE',pid:'12',sid:'1',qty:20};
  d.batches=[{...end,sn:'T',date:'2025-02-08',batch:'BL',plans:['P1','P4'],pos:['O1','O4']}];
  d.assembly=[{sn:'T',complete:true,products:[{...end,parts}]}];
  assert.equal(run(d).events.length,1);assert.equal(run(d).first.count,80);assert.ok(run(d).first.process.mixed);
  d.order[1].lines[0].received=59;assert.ok(run(d).pending);
});

test('归属核验限定订单明细、计划、发货批次和链接，保持原数据不变',()=>{
  const d=purchaseData();d.order[0].lines[0].sid='';d.plan[0].sid='';d.board[0].sid='';d.plan[1].store='One';
  d.order[0].lines.push({...d.order[0].lines[0],sku:'OTHER',pid:'A2',id:'other',plans:['OTHER']});
  const proof={po:'O1',plan:'P1',sku:'SALE',origin:'1',target:'1',msku:'M',fnsku:'F',shipment:'SP1',quantity:20,batch:'B',lineIds:['1']};
  d.ledger.set('SALE',[{sku:'SALE',qty:-20,type:37,sn:'SP1',batch:'B',pos:['O1']}]);
  const attempt=(fields={})=>projectConfirmed(d,{assignments:[{...proof,...fields}],links:[]});
  const x=attempt();assert.equal(x.approved.size,1);
  assert.equal(x.snapshot.order[0].lines[0].sid,'1');
  assert.equal(x.snapshot.order[0].lines[1].sid,'');
  assert.equal(d.order[0].lines[0].sid,'');assert.equal(d.plan[0].sid,'');
  for (const changes of [{target:'2'},{lineIds:['2']},{shipment:'SP2'},{quantity:19},{fnsku:'F2'},{plan:'P2'},{origin:'2'}]) {
    assert.equal(attempt(changes).approved.size,0);
  }
  d.board[0].sid='2';assert.equal(attempt().approved.size,0);
});
test('仅判状态时数量为空，仍有返单或处于争议时段的商品不自动判零',()=>{
  const x={pending:true,group:'check',count:0,pieces:8,issue:'旧记录',statusProof:{lastOrder:'2000-01-01'}};
  const z=applyStatus(x,30,true);
  assert.equal(z.pending,false);assert.equal(z.quantityPending,true);assert.equal(z.pieces,null);
  assert.equal(x.pending,true);assert.equal(applyStatus(x,0,true).pending,true);
  assert.equal(applyStatus(x,30,false).pending,true);
  for(const bad of [{count:1},{transfer:{}},{historyLinks:[{}]},{statusProof:{lastOrder:'2999-01-01'}}])
    assert.equal(applyStatus({...x,...bad},30,true).pending,true);
  assert.ok(selectDrill(z,{key:'quantity'}));assert.equal(aggregate([z]).quantityPending,1);
  assert.equal(aggregate([z]).pieces,0);assert.equal(aggregate([z]).rate,0);
});
test('不能用后续新订单或其他店发货作为首收前补齐的依据',()=>{
  const d=purchaseData();d.listing[0].combo=true;
  const row={sku:'SALE',pid:'12',sid:'1',combo:true,issue:'组件不足',events:[{status:'valid',po:'O1',receipt:'2025-02-02'}]};
  d.ledger.set('SALE',[{type:37,pid:'12',sid:'1',pos:['O1'],qty:-20,sn:'SP'}]);
  addStatusProofs([row],d);assert.ok(!row.statusProof);
  d.order.pop();d.ledger.get('SALE')[0].sid='2';addStatusProofs([row],d);assert.ok(!row.statusProof);
  d.ledger.get('SALE')[0].sid='1';addStatusProofs([row],d);assert.ok(row.statusProof.preReceipt);
});
test('补证接口异常不得跳过完成计划或推断数量',async()=>{
  const d=purchaseData();
  d.plan[0].links=[];d.plan[0].logId='L1';
  const r=await collectEvidence({app:{$get:async()=>{throw Error('no access');}}},d,
    {rows:[{sku:'SALE',issue:'组件不足',events:[]}]},new AbortController().signal,()=>{});
  assert.equal(r.missing,2);assert.equal(r.closed.size,0);assert.equal(r.ledger.size,0);
});
