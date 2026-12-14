const test = require('node:test');
const assert = require('node:assert/strict');
const {reconcile,summarize,aggregate,gapsFor,selectDrill,transferOrigins,readAll} =
  require('../lingxing-listing-reorder.user.js');
const date=n=>'2025-03-'+String(n).padStart(2,'0');
function fixture(){
  const material={sku:'A',pid:'10'};
  const listing=['1','2'].map(sid=>({...material,msku:'m'+sid,sid,store:'shop'+sid,active:true}));
  const d={listing,plan:[],order:[],board:[],labels:[],outbound:[],assembly:[],batches:[]};
  buy(d,1,'1');
  move(d,5,'1','2');
  return d;
}
function buy(d,n,sid='2',time='12:00',qty=20){
  const x={pid:'10',sku:'A',sid},j=d.order.length;
  const po='O'+j,plan='P'+j,id='L'+j;
  d.order.push({po,status:9,date:date(n),sub:'交易成功',lines:[
    {...x,id,count:qty,received:qty,returned:0,combos:[],plans:[plan]}
  ]});
  d.plan.push({...x,plan,status:-2,qty,links:[{id,po}],store:'shop'+sid});
  d.board.push({...x,po,order:date(n),orderAt:date(n)+' '+time,receipt:date(n+1),items:[id],plans:[plan]});
}
function move(d,n,from,to,qty=20,batch='B0',origin='IB0'){
  const link={sn:'AD'+n,date:date(n),at:date(n)+' 10:00',pid:'10',sku:'A',plans:['P0'],pos:['O0']};
  d.labels.push({...link,sid:to,batch:'B'+n,type:'1601',qty,from:[batch],source:[origin]});
  d.outbound.push({...link,sid:from,batch,type:'3401',qty:-qty});
}
const dest=d=>reconcile(d).rows.find(x=>x.sid==='2');
const stats=(d,on=true)=>summarize(dest(d),0,on);
test('只转入不算采购或返单，关闭后保留旧待核判定，源店不变',()=>{
  const d=fixture();
  const original=stats(d,false), row=stats(d);
  assert.equal(original.pending,true);
  assert.equal(row.pending,false);assert.equal(row.group,'zero');
  assert.deepEqual([row.pieces,row.received,row.count,row.qty],[0,0,0,0]);
  assert.equal(row.first.date,date(5));assert.equal(row.transfer.sourceSid,'1');
  const source=summarize(reconcile(d).rows[0],0);
  assert.equal(source.transfer,undefined);assert.equal(source.first.po,'O0');assert.equal(source.count,0);
  assert.ok(selectDrill(row,{key:'transfer'}));assert.ok(!selectDrill(row,{key:'transferRepeat'}));
  assert.equal(stats(d,false).pending,true);
});
test('后续本店独立采购计首次返单，首返间隔和返单间隔分开',()=>{
  const d=fixture();buy(d,9);buy(d,21);
  const row=stats(d);
  assert.deepEqual([row.count,row.pieces,row.received,row.qty],[2,40,40,40]);
  assert.deepEqual(gapsFor(row),{firstGap:4,intervals:[12]});
  assert.equal(stats(d,false).count,1);
  const a=aggregate([row]);
  assert.deepEqual([a.transferCount,a.transferRepeat,a.transferPieces],[1,1,40]);
  assert.ok(selectDrill(row,{key:'transferRepeat'}));
});
test('同日以可证实的分钟先后为准，既有更早的本店订单不被换标覆盖',()=>{
  for(const [n,t,expected] of [[3,'12:00',false],[5,'09:59',false],[5,'10:00',false],[5,'',false],[5,'10:01',true]]){
    const d=fixture();buy(d,n,'2',t);
    assert.equal(!!stats(d).transfer,expected);assert.equal(stats(d).count,+expected);
  }
});
test('缺一侧流水、异品、同店、时间冲突和原单不可用均不采用转入',()=>{
  for(const change of [
    d=>d.labels.length=0,d=>d.outbound.length=0,d=>d.noOutbound=true,
    d=>d.labels[0].type='1602',d=>d.outbound[0].type='3402',
    d=>d.outbound[0].pid='12',d=>d.outbound[0].sku='B',d=>d.outbound[0].sid='2',
    d=>d.outbound[0].qty=-2,d=>d.labels[0].from=['B7'],d=>d.labels[0].source=[],
    d=>d.labels[0].at=date(5)+' 10:01',d=>d.labels[0].plans=['P8'],
    d=>d.order[0].status=-1,d=>d.order[0].lines[0].received=0,
    d=>d.order[0].lines[0].returned=20,d=>d.order[0].lines[0].count=10,
    d=>d.board[0].receipt=date(6),d=>d.board[0].sid='9',d=>d.plan[0].sid='9',
    d=>d.order[0].lines[0].sid='',d=>d.order[0].lines[0].plans.push('P5'),
    d=>d.plan[0].links=[],d=>d.board.length=0,d=>d.outbound.push({...d.outbound[0]})
  ]) {
    const d=fixture();change(d);assert.ok(!stats(d).transfer,String(change));
  }
});
test('重复转入只取首批，部分转出留痕，全部转回不作为有效首批',()=>{
  const d=fixture();move(d,7,'2','1',4,'B5','AD5');
  assert.equal(stats(d).transfer.moved,4);assert.equal(stats(d).transfer.qty,20);
  assert.equal(stats(d).count,0);
  const full=fixture();move(full,8,'2','1',20,'B5','AD5');assert.equal(stats(full).pending,true);
  const repeat=fixture();repeat.labels[0].qty=10;repeat.outbound[0].qty=-10;
  move(repeat,8,'1','2',10);
  assert.equal(stats(repeat).transfer.date,date(5));assert.equal(stats(repeat).count,0);
});
test('连续换标回溯原采购，循环与断链不采纳',()=>{
  const d=fixture();d.labels[0].sid='3';move(d,7,'3','2',20,'B5','AD5');
  assert.equal(stats(d).transfer.sourceSid,'1');
  d.labels[0].source=['AD7'];d.labels[0].from=['B7'];assert.ok(!stats(d).transfer);
});
test('加工入库需完工单、来源批次和材料采购，缺源店不按成品去向补填',()=>{
  const d=fixture();d.labels[0].source=['PT1'];d.outbound[0].sid='';
  const material={sku:'part',pid:'11',qty:20,sid:'1'};
  for(const x of [d.plan[0],d.order[0].lines[0],d.board[0]])Object.assign(x,material);
  const product={sku:'A',pid:'10',qty:20,sid:'',parts:[material]};
  d.assembly.push({complete:true,sn:'PT1',products:[product]});
  d.batches.push({...product,sn:'PT1',batch:'B0',date:date(4),plans:['P0'],pos:['O0']});
  assert.equal(stats(d).transfer.origin,'PT1');
  d.assembly[0].complete=false;assert.ok(!stats(d).transfer);
  d.assembly[0].complete=true;material.sid='2';assert.ok(!stats(d).transfer);
  material.sid='1';d.batches[0].batch='B4';assert.ok(!stats(d).transfer);
});
test('其他待核问题不被转入覆盖；转入首批之后未付款、全退均排除',()=>{
  const d=fixture();buy(d,9);d.board[1].order=date(11);
  assert.ok(stats(d).pending);assert.ok(!stats(d).transfer);
  const r=fixture();buy(r,10);r.order[1].lines[0].received=0;r.order[1].lines[0].returned=20;
  assert.equal(stats(r).count,0);
  const unpaid=fixture();buy(unpaid,11);unpaid.order[1].sub='等待买家付款';
  assert.equal(stats(unpaid).count,0);
});
test('换标出库权限不足时保留入库证据供复核，不将缺失数据当转入成功',async()=>{
  const app={$gwPost:async()=>({code:1,data:{list:[{status:1,product_id:1,local_sku:'A',store_id:1}],total:1}}),
    $post:async()=>({code:1,data:{list:[],total:0}}),
    $get:async(path,body)=>body.statement_type_list==='34'?{code:0}:{code:1,data:{list:[{batch_no:'B1',type:1601}],total:1}}};
  const data=await readAll({app},new AbortController().signal,()=>{});
  assert.ok(data.noOutbound);assert.equal(data.labels.length,1);assert.equal(transferOrigins(data).size,0);
});
