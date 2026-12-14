const test=require('node:test');
const assert=require('node:assert/strict');
const {aggregate,median,breakdown,selectDrill,pendingGroups,explainPending,gapsFor,reasonCode,summarize}=require('../lingxing-listing-reorder.user.js');
const mk=(names,store='店A-CA',issue='')=>{
  const ev=names.map(n=>({date:'2025-'+n,qty:1,count:2,received:2,returned:0,status:'valid'}));
  return summarize({events:ev,store,issue},0);
};
test('零分母与零天、奇偶样本及排序',()=>{
  assert.equal(median([]),null);
  assert.equal(median([5,0,3,2]),2.5);
  assert.equal(median([8,0,9]),8);
  assert.equal(aggregate([]).rate,null);
  const bad=aggregate([mk([])]);
  assert.equal(bad.rate,null);assert.equal(bad.allRate,0);assert.equal(bad.gap,null);
  const no=aggregate([mk(['01-01'])]);
  assert.equal(no.rate,0);assert.equal(no.multiRate,null);assert.equal(no.first,null);
  const same=aggregate([mk(['01-01','01-01','01-01'])]);
  assert.equal(same.gap,0);assert.equal(same.first,0);
});
test('可判定分母、全体占比、分店汇总和多次返单不受待核线索影响',()=>{
  const rows=[mk(['01-01','01-11','01-18','02-04']),mk(['02-01','02-20'],'店B-AU'),mk(['01-01']),mk(['01-01','01-02'],'店C-US','缺店铺')];
  const g=aggregate(rows);
  assert.deepEqual([g.total,g.eligible,g.yes,g.pending,g.multi,g.count,g.pieces],[4,3,2,1,1,4,8]);
  assert.deepEqual([g.rate,g.allRate,g.coverage,g.multiRate],[2/3,0.5,0.75,0.5]);
  assert.deepEqual(g.frequency,[1,0,1]);assert.deepEqual(g.gapBins,[1,0,1,0]);
  assert.deepEqual([g.first,g.firstN,g.gap,g.gapN,g.gapSkus],[14.5,2,12,2,1]);
  assert.deepEqual(breakdown(rows,'site','rate',-1).map(x=>x.rate),[1,0.5,null]);
  assert.equal(breakdown(rows,'store','rate',1).at(-1).rate,null);
  assert.equal(pendingGroups(rows)[0].leads,1);
  assert.equal(rows.filter(x=>selectDrill(x,{key:'site',value:'CA'})).length,2);
  assert.equal(rows.filter(x=>selectDrill(x,{key:'leads'})).length,1);
});
test('间隔按后一次返单落期，允许前次在期外，多段同款只钻取一行',()=>{
  const row=mk(['01-01','01-10','01-18','01-26','02-10','03-13']);
  row.active=row.repeats.slice(1);
  assert.deepEqual(gapsFor(row),{firstGap:null,intervals:[8,8,15,31]});
  const a=aggregate([row]);assert.equal(a.firstN,0);
  assert.equal(a.gapN,4);assert.equal(a.gapSkus,1);assert.equal(a.gap,11.5);
  assert.deepEqual(a.gapBins,[0,2,1,1]);
  assert.ok(selectDrill(row,{key:'gap',value:'1'}));
  assert.ok(!selectDrill(row,{key:'first'}));
});
test('换标必须匹配原采购行、店铺、计划和入库，不能改变待核状态',()=>{
  function run(change=()=>{}) {
    const row={sku:'S',sid:'22',store:'店B',pid:'P',pending:true,issue:'未找到可确认的首批采购'};
    const snapshot={labels:[{sku:'S',pid:'P',sid:'22',sn:'AD',pos:['O'],plans:['A'],date:'2026-12-13',qty:10,batch:'B'}],
      plan:[{plan:'A',sku:'S',pid:'P',sid:'11',store:'店A',links:[{po:'O',id:'3'}]}],
      order:[{po:'O',date:'2026-12-01',status:9,lines:[{sku:'S',pid:'P',sid:'11',received:10,id:'3',plans:['A']}]}]};
    change(snapshot);explainPending([row],snapshot);assert.equal(row.pending,true);return reasonCode(row);
  }
  assert.equal(run(),'relabel');
  assert.equal(run(s=>s.labels[0].pos=['O2']),'history');
  assert.equal(run(s=>s.order[0].lines[0].received=0),'history');
  assert.equal(run(s=>s.order[0].lines[0].pid='CHILD'),'history');
  assert.equal(run(s=>{s.order[0].lines[0].pid='CHILD';s.batches=[{sku:'S',pid:'P',pos:['O'],plans:['A']}];}),'relabel');
});
test('合并单与无来源明细分开，不产生额外返单',()=>{
  const issue='PO123 计划归属不唯一或不可见';
  const row={sku:'S',pending:true,issue};
  const plan=[10,20].map(qty=>({plan:'P'+qty,sku:'S',qty,links:[{po:'PO123',id:'i'}]}));
  explainPending([row],{plan,order:[]});assert.equal(reasonCode(row),'merge');
  const single={sku:'S',pending:true,issue};
  explainPending([single],{plan:plan.slice(0,1),order:[{po:'PO123',lines:[{sku:'S',plans:[]}]}]});
  assert.equal(reasonCode(single),'unlinked');
});
