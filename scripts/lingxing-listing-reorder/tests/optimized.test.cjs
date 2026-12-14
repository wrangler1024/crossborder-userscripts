const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const file=require.resolve('../lingxing-listing-reorder.user.js');
const {reconcile,summarize,readSource,readAll,sources}=require(file);
const day=n=>'2025-01-0'+n;
const summarizeAll=d=>summarize(reconcile(d).rows[0],0);

function dataset() {
  return {listing:[{sku:'KIT',pid:'1',store:'店A',sid:'20',active:true,combo:true,msku:'M'}],
    bundles:[{pid:'1',sku:'KIT',parts:[{sku:'Blue',pid:'2',ratio:2,parents:['KIT']},{sku:'Red',pid:'3',ratio:1,parents:['KIT']}]}],
    plan:[],order:[],board:[],assembly:[],batches:[]};
}
function buy(d,day,qty=10,split=false) {
  const suffix=d.order.length;
  const source={plans:[],pos:[]};
  for (const part of d.bundles[0].parts) {
    const po='O'+suffix+(split?part.pid:''),plan='P'+d.plan.length,id=String(d.plan.length+1);
    const date='2025-01-'+String(day).padStart(2,'0'),receipt='2025-01-'+String(day+1).padStart(2,'0');
    const material={sku:part.sku,pid:part.pid,sid:'20'},count=qty*part.ratio;
    d.plan.push({...material,plan,qty:count,status:-2,created:date,links:[{po,id}]});
    const order=d.order.find(x=>x.po===po)||{date,po,sub:'交易成功',status:9,lines:[]};
    if(!order.lines.length){d.order.push(order);source.pos.push(po);}
    order.lines.push({...material,id,plans:[plan],combos:[],count,received:count,returned:0});
    d.board.push({...material,po,items:[id],plans:[plan],order:date,receipt});
    source.plans.push(plan);
  }
  return source;
}
function assemble(d,inputs,qty=10) {
  const sn='T'+d.assembly.length;
  const output={sku:'KIT',pid:'1',sid:'20',qty};
  d.batches.push({...output,batch:'B'+sn,sn,plans:inputs.flatMap(s=>s.plans),pos:inputs.flatMap(s=>s.pos),date:'2025-02-01'});
  d.assembly.push({sn,complete:true,products:[{...output,parts:d.bundles[0].parts.map(p=>({
    pid:p.pid,sku:p.sku,sid:'20',qty:qty*p.ratio
  }))}]});
}
test('两个组件分采购单，重复加工和多次入库均只记一个首批',()=>{
  const d=dataset(),a=buy(d,1,10,true);
  assemble(d,[a],6);assemble(d,[a],4);
  const x=summarizeAll(d);
  assert.equal(x.group,'zero');assert.equal(x.events.length,1);assert.equal(x.first.process.completed,10);
  assert.equal(x.first.process.sn,'T0、T1');assert.equal(x.first.count,30);
});
test('历史耗料优先于现行配比，少收和少加工不改写采购量',()=>{
  const d=dataset(),a=buy(d,1),b=buy(d,10,15);
  assemble(d,[a]);assemble(d,[b],14);
  d.bundles[0].parts[0].ratio=8;d.order[1].lines[0].received=28;
  const x=summarizeAll(d);
  assert.equal(x.traced,true);assert.equal(x.derived,undefined);assert.equal(x.group,'yes');
  assert.deepEqual([x.qty,x.count,x.pieces,x.received,x.latest.process.completed],[15,1,45,43,14]);
});
test('同次加工分别消耗两笔完整采购，守恒才分辨首批和返单',()=>{
  const d=dataset(),a=buy(d,1),b=buy(d,14,20);assemble(d,[a,b],30);
  let x=summarizeAll(d);assert.ok(x.traced);assert.equal(x.count,1);
  assert.equal(x.latest.process.joint,true);assert.equal(x.latest.process.completed,20);
  d.order[1].lines[0].received--;
  x=summarizeAll(d);assert.ok(!x.traced);assert.ok(x.derived);
});
test('缺计划、缺批次、取消加工、时间倒置和店铺冲突均不能升级为加工佐证',()=>{
  for(const change of [
    d=>d.batches[0].plans.pop(),d=>d.batches.length=0,d=>d.assembly[0].complete=false,
    d=>d.batches[0].date='2024-09-01',d=>d.assembly[0].products[0].sid='21',
    d=>d.assembly[0].products[0].parts[0].sid='21',d=>d.batches[0].qty=99,
    d=>d.assembly[0].products[0].parts[0].qty=19,d=>d.order[0].lines[0].combos=['ANOTHER'],
    d=>d.batches[0].pos=['O2'],d=>d.assembly[0].products.push(d.assembly[0].products[0])
  ]) {
    const d=dataset();assemble(d,[buy(d,1)]);change(d);
    assert.ok(!summarizeAll(d).traced,String(change));
  }
});
test('共用组件分配到不同成品时不得重复认领',()=>{
  const d=dataset(),a=buy(d,1);assemble(d,[a]);assemble(d,[a]);
  for(const v of [d.batches[1],d.assembly[1].products[0]]) {v.pid='4';v.sku='KIT2';}
  d.bundles[0].parts.forEach(c=>c.parents.push('KIT2'));
  const x=summarizeAll(d);
  assert.equal(x.group,'check');assert.ok(!x.traced);
});
test('有加工入库归属才补缺失店铺，两个来源冲突时不得补录',()=>{
  const d=dataset(),a=buy(d,1);assemble(d,[a]);
  for(const x of d.plan.concat(d.board,d.order[0].lines)) x.sid='';
  assert.ok(summarizeAll(d).traced);
  d.plan[0].sid='21';
  assert.ok(!summarizeAll(d).traced);
});
test('分页乱序返回保持原序，限制并发，服务端截短页面时以实际步长为准',async()=>{
  let max=0,running=0;
  const lengths=[];
  const ctx={app:{$gwPost:async(_,args)=>{
    max=Math.max(++running,max);lengths.push(args.length);
    await new Promise(r=>setTimeout(r,24-args.offset));
    running--;
    return {code:1,data:{total:19,list:Array.from({length:Math.min(3,19-args.offset)},(_,i)=>({msku:String(args.offset+i),store_id:1}))}};
  }}};
  const rows=await readSource(ctx,'listing',new AbortController().signal,()=>{});
  assert.deepEqual(rows.map(x=>+x.msku),Array.from({length:19},(_,i)=>i));
  assert.deepEqual(lengths,[200,3,3,3,3,3,3]);assert.ok(max>1&&max<=5);
});
test('加工流水权限不足时明确降级，不使用残缺加工数据',async()=>{
  const app={$gwPost:async()=>({code:1,data:{total:1,list:[{store_id:1,msku:'M',local_sku:'KIT',product_type:2,product_id:1,status:1}]}}),
    $get:async()=>({code:0}),$post:async()=>({code:1,total:0,list:[],data:{total:0,list:[]}})};
  const d=await readAll({app},new AbortController().signal,()=>{});
  assert.ok(d.limited);assert.deepEqual(d.batches,[]);assert.deepEqual(d.assembly,[]);
});


test('同账号重开与子集复用，手动刷新、过期、切账号或权限变化必须重读',async t=>{
  const dom=new JSDOM('<body><div id="app"><div class="ak-operate-section"><button id="lx-test-diag-btn">测款诊断</button></div></div></body>',
    {url:'https://erp.lingxing.com/erp/listing',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window, doc=w.document;
  t.after(()=>{w[w.Symbol.for('samforo.listing.reorder.live')]?.();w.close();});
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  let now=Date.now(),listCalls=0,orderCalls=0;
  w.Date.now=()=>now;
  const params={status:1,sids:'',search_value:''};
  doc.querySelector('.ak-operate-section').__vue__={$options:{name:'ScListing'},getParams:()=>params};
  const response=list=>({code:1,data:{total:list.length,list}});
  const state={myInfo:{zid:'1',uid:'1'},auth:{purchase:true},perm_list:[]};
  const api={
    $store:{state},
    $gwPost:async()=>{listCalls++;return response([{store_id:1,seller_name:'A',local_sku:'A',msku:'A',product_id:1,product_type:1,status:1}]);},
    $post:async path=>{
      if(path===sources.plan.path) return response([{plan_sn:'P',sku:'A',seller_id:1,product_id:1,quantity_plan:1,status:-2,items:[{purchase_order_sn:'O',item_id:1}]}]);
      if(path===sources.board.path) return response([{purchase_order_sn:'O',sku:'A',order_time:day(1),receive_time:day(2),item_id:[1],relation_plan:'P',seller_id:1}]);
      orderCalls++;
      return response([{order_sn:'O',order_time:day(1),status:9,item_num:1,item_list:[{id:1,sku:'A',product_id:1,sid:1,plan_sn:'P',quantity_real:1,quantity_entry:1,quantity_return:0}]}]);
    }
  };
  doc.querySelector('#app').__vue__=api;
  w.eval(fs.readFileSync(file,'utf8'));
  const panel=()=>doc.querySelector('#lx-reorder-dialog')?.shadowRoot;
  async function open(force=false){
    if(force) panel().querySelector('button[data-act=reload]').click();
    else {
      panel()?.querySelector('[data-act=close]').click();
      doc.querySelector('#lx-reorder-btn').click();
    }
    await new Promise(resolve=>setTimeout(resolve,12));
    assert.equal(panel().querySelector('.loading').hidden,true);
    return panel().querySelector('#scope').textContent;
  }
  assert.match(await open(),/实时读取/);
  assert.match(await open(),/本页缓存/);assert.equal(listCalls,1);
  params.search_value='A';
  assert.match(await open(),/采购用缓存/);assert.equal(orderCalls,1);assert.equal(listCalls,2);
  assert.match(await open(true),/实时读取/);assert.equal(orderCalls,2);
  state.myInfo.uid='2';await open();assert.equal(orderCalls,3);
  state.myInfo.zid='2';await open();assert.equal(orderCalls,4);
  state.auth.purchase=false;await open();assert.equal(orderCalls,5);
  now+=120001;await open();assert.equal(orderCalls,6);
  delete state.myInfo.uid;await open();await open();assert.equal(orderCalls,8);
});
