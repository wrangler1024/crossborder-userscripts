const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {matchingTargets,restoreProofs,projectConfirmed,collectEvidence,readAll,readSource,sources}=require('../lingxing-listing-reorder.user.js');
const identity=zid=>({owner:'user',app:{$store:{state:{myInfo:{zid}}}}});
const company=createHash('sha256').update('company-A').digest('hex');
const binding={target:'7',sku:'SAMPLE-ONLY',msku:'LIST-A',fnsku:'FNSKU-TEST'};
const shipment={...binding,po:'TEST-ORDER',quantity:12,shipment:'TEST-SHIPMENT',batch:'TEST-BATCH'};
const approved={...shipment,origin:'7',plan:'TEST-PLAN',lineIds:['234','103']};
const former={...shipment,former:'FORMER-SAMPLE',po:'PREV-ORDER',shipment:'PRIOR-SHIP'};
const pack={scope:company,reviewDate:'2025-05-06',assignments:[approved],links:[former]};
const first={rows:[{key:JSON.stringify(['7',binding.sku]),sku:binding.sku,sid:'7',issue:'未知',events:[]}]};
const signal=()=>new AbortController().signal;
const noop=()=>{};
const resp=(list,total=list.length)=>({code:1,data:{list,total}});
function fixture(){
  const lines=['103','234'].map(id=>({id,pid:'9',sku:binding.sku,received:6,count:6,returned:0,sid:'',plans:[approved.plan]}));
  return {
    listing:[{...binding,active:true,sid:'7',pid:'9'}],
    order:[{po:approved.po,status:9,sub:'',date:'2025-05-01',lines},
      {po:former.po,status:9,lines:[{sku:former.former,sid:'7',received:12,plans:[]}]}],
    plan:[{plan:approved.plan,qty:12,pid:'9',sku:binding.sku,status:-2,links:lines.map(i=>({id:i.id,sku:i.sku,po:approved.po}))},
      {plan:'other',sid:'7',store:'A',links:[]}],
    board:lines.map(i=>({po:approved.po,items:[i.id],sku:i.sku,receipt:'2025-05-02'})),
    ledger:new Map([approved,former].map(a=>[a.former||a.sku,[{qty:-12,sn:a.shipment,type:37,batch:a.batch,pos:[a.po],sid:'7'}]]))
  };
}
async function index(){return (await import('../build.mjs')).makeReviewIndex(pack);}
async function verify(data){
  const hints=await matchingTargets(await index(),identity('company-A'),data,first);
  const matched=await restoreProofs(hints,data);
  return projectConfirmed(data,matched);
}
test('分发构建只生成联合校验值，错误的确认文件拒绝构建',async()=>{
  const {privateIndex,bundle}=await import('../build.mjs');
  await assert.rejects(privateIndex(__filename),/摘要不符/);
  const idx=await index(),js=await bundle(false,idx);
  for(const key of [company,binding.sku,binding.msku,binding.fnsku,approved.po,approved.plan,shipment.batch,former.former,former.shipment])
    assert.equal(js.includes(key),false);
  assert.ok(js.includes(idx.checks[0]));
  assert.doesNotMatch(js,/localStorage|sessionStorage|XMLHttpRequest|document\.cookie|\bfetch\(/);
  assert.ok(!(await bundle()).includes(idx.checks[0]));
});
test('在售身份与可见采购、出库和计划复原核对记录，原始订单不变',async()=>{
  const d=fixture(),v=await verify(d);
  assert.equal(v.approved.size,1);assert.equal(v.former.size,1);
  assert.equal(v.snapshot.order[0].lines[0].sid,'7');assert.equal(d.order[0].lines[0].sid,'');
  assert.equal([...v.former.values()][0][0].sku,former.former);
});
test('缺失账号、跨企业、无待核目标或店铺配对变化均不启用归属',async()=>{
  const idx=await index(),d=fixture();
  for(const scope of [identity('company-B'),{owner:''}])assert.equal(await matchingTargets(idx,scope,d,first),null);
  assert.equal(await matchingTargets(idx,identity('company-A'),d,{rows:[]}),null);
  for(const field of ['sid','sku','msku','fnsku','active']){
    const x=fixture();x.listing[0][field]=field==='active'?false:'different';
    const v=await verify(x);assert.equal(v.approved.size,0);assert.equal(v.former.size,0);
  }
});
test('原始发货、前料号、批次、入库、计划明细或店铺任一冲突都不得补认',async()=>{
  for(const change of [x=>x.ledger.get(binding.sku)[0].qty=-13,x=>x.ledger.get(binding.sku)[0].sn='new',
    x=>x.ledger.get(binding.sku)[0].batch='new',x=>x.ledger.get(binding.sku)[0].sid='8',
    x=>x.plan[0].links[1].id='3',x=>x.board[0].receipt='',x=>x.order[0].lines[0].received=1,
    x=>x.order[0].lines[0].sid='8',x=>x.order.shift(),x=>x.plan.pop()]){
    const d=fixture();change(d);assert.equal((await verify(d)).approved.size,0);
  }
  for(const change of [x=>x.order[1].lines[0].sid='8',x=>x.order.pop(),x=>x.ledger.delete(former.former)]){
    const d=fixture();change(d);assert.equal((await verify(d)).former.size,0);
  }
})

test('采购读取在首个有效在售页后启动，六个请求共用上限，允许乱序返回',async()=>{
  let running=0,peak=0,done=0,atFirst;
  const app={
    async $gwPost(path,{offset}){
      peak=Math.max(peak,++running);
      await new Promise(r=>setTimeout(r,3));
      running--;done++;
      return resp([{store_id:9,product_id:offset+1,status:1,local_sku:'S'+offset,msku:'M'+offset}],9);
    },
    async $post(path,{offset}){
      atFirst??=done;peak=Math.max(peak,++running);
      await new Promise(r=>setTimeout(r,2));running--;
      return resp([path===sources.plan.path?{plan_sn:'P'+offset}:path===sources.order.path?
        {order_sn:'O'+offset,item_num:0,item_list:[]}:{purchase_order_sn:'O'+offset,item_id:offset+1}],7);
    }
  };
  const x=await readAll({app},signal(),noop);
  assert.deepEqual([x.listing.length,x.order.length,x.plan.length,x.board.length],[9,7,7,7]);
  assert.equal(atFirst,1);assert.ok(peak>1&&peak<=6);
});
test('出库批次只代替发货核对，耗料、退货及批量缺失仍用逐项查询',async()=>{
  const calls=[],ctx={app:{$get:async(path,params)=>{calls.push(params.search_value);return resp([]);}}};
  const sample={type:37,sku:'SALE',sn:'SP'};
  const snapshot={plan:[],dispatches:[sample,{type:37,sku:'PART'}],batches:[],
    bundles:[{pid:'11',parts:[{sku:'PART'}]}]};
  const firstPass={rows:[{sku:'SALE',pid:'11',derived:true,events:[{derived:true,returned:1,received:1}]},
    {sku:'UNSEEN',issue:'组件不足',events:[]}]};
  const a=await collectEvidence(ctx,snapshot,firstPass,signal(),noop);
  assert.deepEqual(calls.sort(),['PART','UNSEEN']);assert.deepEqual(a.ledger.get('SALE'),[sample]);
  assert.deepEqual(a.ledger.get('PART'),[]);
  calls.length=0;
  await collectEvidence(ctx,{...snapshot,dispatches:null},firstPass,signal(),noop);
  assert.deepEqual(calls.sort(),['PART','SALE','UNSEEN']);
});
test('整页出库数据发生重复、类型混入或超限，不复用残缺的发货记录',async()=>{
  const row={batch_state_id:'A',sku:'S',type:37,order_sn:'SP',batch_no:'B',good_num:-1};
  for(const response of [resp([row,row]),resp([{...row,type:22}]),resp([row],4001)]){
    const ctx={app:{$get:async()=>response}};
    await assert.rejects(readSource(ctx,'dispatches',signal(),noop));
  }
});
test('在售后续页丢失时即使提前读取采购也不能展示结果',async()=>{
  const app={$gwPost:async(path,{offset})=>resp(offset?[]:[{store_id:9,msku:'M',local_sku:'S',status:1}],2),
    $post:async()=>resp([])};
  await assert.rejects(readAll({app},signal(),noop),/分页不完整/);
});

test('安装包首次复核后可本页切换，跨企业后不会沿用原核验或明细',async t=>{
  const {JSDOM}=require('jsdom');
  const w=new JSDOM('<div id="app"><div class="ak-operate-section"></div></div>',
    {url:'https://erp.lingxing.com/erp/listing',runScripts:'outside-only',pretendToBeVisual:true}).window;
  t.after(()=>{w[w.Symbol.for('samforo.listing.reorder.live')]?.();w.close();});
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  Object.defineProperty(w,'crypto',{value:globalThis.crypto});
  w.TextEncoder=TextEncoder;
  const doc=w.document,info={zid:'company-A',uid:'user'};
  doc.querySelector('.ak-operate-section').__vue__={$options:{name:'ScListing'},getParams:()=>({status:1})};
  const ids=approved.lineIds;
  let calls=0;
  const api={$store:{state:{myInfo:info,auth:{read:true},perm_list:[]}},
    $gwPost:async()=>{calls++;return resp([{store_id:7,product_id:9,local_sku:binding.sku,msku:binding.msku,fnsku:binding.fnsku,seller_name:'A',status:1}]);},
    $post:async path=>{
      calls++;
      if(path===sources.plan.path)return resp([{plan_sn:approved.plan,sku:binding.sku,product_id:9,quantity_plan:12,status:-2,
        items:ids.map(id=>({item_id:id,purchase_order_sn:approved.po,sku:binding.sku}))},
        {plan_sn:'OTHER',sku:'OTHER',seller_id:7,seller_name:'A',status:1}]);
      if(path===sources.board.path)return resp(ids.map(id=>({item_id:id,purchase_order_sn:approved.po,order_time:'2025-05-01',
        receive_time:'2025-05-02',sku:binding.sku,relation_plan:approved.plan})));
      if(path===sources.order.path)return resp([{order_sn:approved.po,order_time:'2025-05-01',status:9,item_num:2,
        item_list:ids.map(id=>({id,sku:binding.sku,plan_sn:approved.plan,product_id:9,quantity_real:6,quantity_entry:6,quantity_return:0}))}]);
      throw Error('unexpected source');
    },
    $get:async(path,params)=>{
      calls++;
      return resp(params.search_field==='sku'?[{sku:binding.sku,store_id:7,batch_no:approved.batch,order_sn:approved.shipment,
        purchase_order_sns:approved.po,type:37,good_num:-12}]:[]);
    }};
  doc.querySelector('#app').__vue__=api;
  const {bundle}=await import('../build.mjs');
  w.eval(await bundle(false,await index()));
  const open=async()=>{
    doc.querySelector('#lx-reorder-btn').click();
    const r=doc.querySelector('#lx-reorder-dialog').shadowRoot;
    for(let i=0;i<100&&!r.querySelector('.loading').hidden;i++)await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(r.querySelector('.loading').hidden,true);
    return r;
  };
  assert.equal(calls,0);
  const r=await open(),initial=calls;
  assert.match(r.querySelector('#proof-status').textContent,/匹配 1 款/);
  r.querySelector('#review-toggle').click();
  assert.match(r.querySelector('#proof-status').textContent,/停用/);
  r.querySelector('#review-toggle').click();
  assert.equal(calls,initial);
  info.zid='company-B';
  r.querySelector('#review-toggle').click();
  assert.equal(doc.querySelector('#lx-reorder-dialog'),null);
  const other=await open();assert.ok(calls>initial);
  assert.match(other.querySelector('#proof-status').textContent,/仅用 ERP/);
  assert.equal(other.querySelector('#review-toggle').hidden,true);
});
