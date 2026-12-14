const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const file=require.resolve('../lingxing-listing-reorder.user.js');
const {reconcile,summarize,readSource,readAll,readBundles,sources}=require(file);
const day=n=>'2024-05-'+String(n).padStart(2,'0');
function dataset() {
  return {listing:[{sku:'A',pid:'100',sid:'10',active:true,combo:true,store:'店A',msku:'M'}],
    board:[],plan:[],order:[],bundles:[{sku:'A',pid:'100',parts:[{pid:'9',sku:'C',ratio:2,parents:['A']}]}]};
}
function add(d,n,opts={}) {
  const {id=String(d.order.length+1),sn='P'+id,po='O'+id,sid='10',qty=10,received=20,returned=0,
    orderStatus=9,sub='',receipt=n+1,sku='A',pid='100',bypass=false}=opts;
  let p=d.plan.find(x=>x.plan===sn);
  if(!p) {
    p={plan:sn,links:[],sid,status:-2,sku,pid,qty,created:day(n)};
    d.plan.push(p);
  }
  p.links.push({po,id});
  d.order.push({po,status:orderStatus,sub,date:day(n),lines:[{id,sku:'C',pid:'9',sid:bypass?'':sid,
    combos:sku==='A'?['A']:[],plans:[sn],received,returned,count:20}]});
  d.board.push({po,items:[id],order:day(n),receipt:received?day(receipt):'',sku:'C',sid:bypass?'':sid,plans:[sn]});
}
const stats=d=>summarize(reconcile(d).rows[0],0);
test('组合产品按计划去重，首购缺店铺时取计划，部分退货不重复扣减',()=>{
  const d=dataset();
  add(d,1,{bypass:true});add(d,10,{received:18,returned:2});add(d,11,{sn:'P2'});add(d,20);
  const x=stats(d);
  assert.deepEqual([x.count,x.qty,x.pieces,x.received,x.returned,x.interval],[2,20,60,58,2,10]);
  assert.equal(x.group,'yes');
  assert.equal(x.events[1].lines.length,2);
});
test('首批收货前追加、全退重买、未付款、作废和待采购不计',()=>{
  const d=dataset();
  add(d,1,{received:0,returned:20});add(d,4,{receipt:9});add(d,7);
  add(d,11,{orderStatus:-1});add(d,13,{sub:'等待买家付款'});
  d.plan.pop();d.plan.pop();
  d.plan.push({plan:'PX',status:2,sku:'A',sid:'10',qty:80,created:day(18),links:[]});
  const x=stats(d);
  assert.equal(x.group,'zero');assert.equal(x.count,0);assert.equal(x.first.date,day(4));
  assert.equal(x.events.filter(e=>e.status==='skip').length,3);
});
test('同日首收允许另一个计划返单，只有一次不显示间隔',()=>{
  const d=dataset();add(d,1,{receipt:8});add(d,8);
  assert.equal(stats(d).count,1);assert.equal(stats(d).interval,null);
});
test('同店同本地 SKU 只算一次，不同店独立统计，缺配对单列',()=>{
  const d=dataset(), a=d.listing[0];
  d.listing.push({...a,msku:'M2'},{...a,sid:'20'},{...a,sku:''},{...a,active:false});
  add(d,1);add(d,12);
  const x=reconcile(d);
  assert.equal(x.active,4);assert.equal(x.unmatched,1);assert.equal(x.rows.length,2);
  assert.equal(stats(d).count,1);assert.equal(summarize(x.rows[1],0).group,'check');
});
test('计划和采购单店铺冲突、缺看板明细、历史不足一律待核',()=>{
  for(const mutate of [d=>d.plan[0].sid='20',d=>d.board.pop(),d=>d.plan[1].links.push({po:'O1',id:'1'}),d=>d.order[0].lines[0].received=null]) {
    const d=dataset();add(d,1);add(d,3);mutate(d);assert.equal(stats(d).group,'check');
  }
});
test('组件单反查唯一组合，配比不可整除或组件共用不推算',()=>{
  const d=dataset();add(d,1,{sku:'C',pid:'9'});add(d,4,{sku:'C',pid:'9'});
  const x=stats(d);
  assert.equal(x.derived,true);assert.equal(x.count,1);assert.equal(x.qty,10);
  d.bundles[0].parts[0].ratio=3;
  assert.equal(stats(d).group,'check');
  d.bundles[0].parts[0].ratio=2;d.bundles[0].parts[0].parents.push('B');
  assert.equal(stats(d).group,'check');
});
test('缺页、总数变化、重复页、权限异常与采购行截断阻止出数',async()=>{
  const a={store_id:1,msku:'m',status:1};
  for (const second of [{list:[],total:2},{list:[a],total:3},{list:[a],total:2},null]) {
    const ctx={app:{$gwPost:async(path,{offset})=>({code:1,data:offset?second:{list:[a],total:2}})}};
    await assert.rejects(readSource(ctx,'listing',new AbortController().signal,()=>{}));
  }
  assert.throws(()=>sources.order.pick({item_num:3,item_list:[]}),/未完整返回/);
});
test('取消不会发起后续分页，无在售时不读取采购历史',async()=>{
  const cancel=new AbortController();let calls=0;
  const ctx={app:{$gwPost:async()=>{calls++;return {code:1,data:{total:0,list:[]}};}}};
  cancel.abort();
  await assert.rejects(readAll(ctx,cancel.signal,()=>{}));
  assert.equal(calls,0);assert.equal((await readAll(ctx,new AbortController().signal,()=>{})).listing.length,0);
  assert.equal(calls,1);
});
test('发布地址与更新一致、安装包无模拟回退、无写入、无持久化',async()=>{
  const src=fs.readFileSync(file,'utf8');
  const url='https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-reorder/lingxing-listing-reorder.user.js';
  for(const match of ['updateURL','downloadURL'])assert.equal(src.split('@'+match)[1].trim().split(/\s/)[0],url);
  assert.match(src,/@version\s+0\.7\.0\b/);
  assert.doesNotMatch(src,/DEMO-|ZP-1028-01|localStorage|sessionStorage|document\.cookie|XMLHttpRequest|\bfetch\(/);
  const {bundle}=await import('../build.mjs');assert.equal(src,await bundle());
});

test('真实模式使用 Listing 参数，其他数据源只允许核实过的只读路径', async t=>{
  const {JSDOM}=require('jsdom');
  const dom=new JSDOM('<body><div id="app"><div class="ak-operate-section"><button id="lx-test-diag-btn">测款诊断</button></div></div></body>',
    {url:'https://erp.lingxing.com/erp/listing',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window, doc=w.document;
  t.after(()=>{w[w.Symbol.for('samforo.listing.reorder.live')]?.();w.close();});
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const params={sids:'11',status:'1',search_field:'sku',search_value:'SKU-W',length:20,offset:40};
  doc.querySelector('.ak-operate-section').__vue__={$options:{name:'ScListing'},getParams:()=>params};
  const calls=[];
  const response=list=>({code:1,data:{total:list.length,list}});
  const api={
    $gwPost:async(path,body)=>{
      calls.push([path,body]);
      return response([{store_id:11,seller_name:'测试',local_sku:'SKU-W',msku:'M-W',product_id:1,product_type:1,
        local_name:'<input id="unexpected">',status:1}]);
    },
    $post:async(path,body)=>{
      calls.push([path,body]);
      const dates=['2025-05-01','2025-06-03'];
      if(path===sources.plan.path) return response(dates.map((d,i)=>({
        plan_sn:'P'+i,sku:'SKU-W',seller_id:11,product_id:1,quantity_plan:30,status:-2,creator_time:d,
        items:[{purchase_order_sn:'O'+i,item_id:i+1,sku:'SKU-W'}]})));
      if(path===sources.board.path) return response(dates.map((d,i)=>({
        purchase_order_sn:'O'+i,sku:'SKU-W',order_time:d,receive_time:d,item_id:[i+1],relation_plan:'P'+i,seller_id:11})));
      if(path===sources.order.path) return response(dates.map((d,i)=>({
        order_sn:'O'+i,order_time:d,status:9,item_num:1,item_list:[{id:i+1,sku:'SKU-W',product_id:1,
        sid:11,plan_sn:'P'+i,quantity_real:30,quantity_entry:30,quantity_return:0}]})));
      throw Error('unexpected path');
    }
  };
  doc.querySelector('#app').__vue__=api;
  w.eval(fs.readFileSync(file,'utf8'));
  const button=doc.getElementById('lx-reorder-btn');
  const panel=()=>doc.getElementById('lx-reorder-dialog').shadowRoot;
  const wait=()=>new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(calls.length,0);button.click();await wait();
  assert.equal(calls.length,4);assert.equal(calls[0][0],'/listing-api/api/product/showOnline');
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0][1])),{...params,offset:0,length:200,status:1});
  assert.equal(params.offset,40);
  const r=panel();assert.equal(r.querySelector('#unexpected'),null);
  assert.equal(r.querySelector('.loading').hidden,true);
  r.querySelector('[data-screen="detail"]').click();
  r.querySelector('[data-period="0"]').click();
  assert.equal(r.querySelector('.freq').textContent,'1 次');
  assert.match(r.querySelector('.history').textContent,/30 件/);
  api.$gwPost=async()=>({code:0});
  r.querySelector('[data-act=reload]').click();await wait();
  assert.equal(r.querySelector('.body').hidden,true);
  assert.match(r.querySelector('.loading').textContent,/未完成/);
  assert.equal(calls.length,4);
  r.querySelector('[data-act=close]').click();
  let release;
  api.$gwPost=()=>new Promise(resolve=>{release=resolve;});
  button.click();await Promise.resolve();assert.equal(typeof release,'function');panel().querySelector('[data-act=close]').click();release(response([]));await wait();
  assert.equal(doc.querySelector('#lx-reorder-dialog'),null);
});
test('交易取消而采购仍有效，无论是否已经入库都不确认返单，待到货仍正常统计',()=>{
  const {reasonCode}=require(file);
  for(const [sub,received,reason] of [['交易取消',0,'cancelledOrder'],['交易取消',20,'cancelled'],['待到货',0,'']]){
    const d=dataset();add(d,1);add(d,10,{orderStatus:2,sub,received});
    const x=stats(d);
    assert.equal(x.pending,!!reason);
    assert.equal(reasonCode(x),reason);
    assert.equal(x.count,reason?0:1);
    assert.equal(x.pieces,reason?0:20);
  }
});
test('取消交易已整批退清时保留其他有效批次，部分退货仍待核',()=>{
  for(const returned of [20,10]){
    const d=dataset();add(d,1);add(d,10,{orderStatus:9,sub:'交易取消',received:0,returned});add(d,20);
    const x=stats(d);
    assert.equal(x.pending,returned!==20);
    assert.equal(x.count,1);
    if(returned===20)assert.ok(x.events.some(e=>e.fullReturn&&e.status==='skip'));
  }
});
