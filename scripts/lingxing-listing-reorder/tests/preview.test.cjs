const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const {execFileSync} = require('node:child_process');
const code=execFileSync(process.execPath,['--input-type=module','-e',
  "import {bundle} from './build.mjs';process.stdout.write(await bundle(true))"],{cwd:require('node:path').join(__dirname,'..'),encoding:'utf8'});
const mod={exports:{}};
Function('module',code)(mod);
const { samples, summarize, start, isListing } = mod.exports;
const sku = (s,n=30) => summarize(samples.find(x=>x.sku===s),n);

test('只识别销售 Listing 路由', () => {
  for (const p of ['/erp/listing','/erp/listing/']) assert.ok(isListing(p));
  for (const p of ['/erp/listingEdit','/erp/listing/new','/erp/home']) assert.ok(!isListing(p));
});
test('先排除首批，所选时段包含首尾两天', () => {
  assert.equal(start(30),'2026-11-15');
  assert.equal(start(90),'2026-09-16');
  assert.equal(sku('CL-1007-04').count,0);
  assert.equal(sku('CL-1007-04',60).count,1);
  assert.equal(sku('CL-1007-04',60).interval,null);
  const x=sku('ZP-1028-01');
  assert.deepEqual([x.count,x.qty,x.pieces,x.received,x.returned,x.ago,x.interval],[3,60,120,118,2,5,16]);
  assert.deepEqual(summarize({...x,events:[...x.events].reverse()},30).active,x.active);
  assert.equal(sku('BG-1007-02',0).count,4);
});
test('组合拆件只计一次，计划和采购单位分开展示', () => {
  const x=sku('PF-1023-04');
  assert.deepEqual([x.count,x.qty,x.unit,x.pieces,x.interval],[2,80,'套',320,20]);
});
test('排除项、待核和无返单互不混淆', () => {
  assert.equal(sku('ST-1015-20').group,'check');
  assert.equal(sku('BT-1112-06').group,'zero');
  assert.equal(sku('BT-1112-06').pieces,0);
  assert.equal(sku('CP-1115-02').received,0);
  assert.equal(sku('CP-1115-02').pieces,48);
});
function fixture(t, path = '/erp/listing') {
  const dom=new JSDOM('<body><div class="ak-operate-section"><button id="lx-test-diag-btn">测款诊断</button></div></body>',{
    url:'https://erp.lingxing.com'+path,runScripts:'outside-only',pretendToBeVisual:true
  });
  const w=dom.window,d=w.document;
  w.HTMLElement.prototype.getClientRects=function(){return this.hidden?[]:[{}];};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  w.fetch=()=>assert.fail('not allowed');
  w.XMLHttpRequest.prototype.open=()=>assert.fail('not allowed');
  w.eval(code);
  t.after(()=>{w[w.Symbol.for('samforo.listing.reorder.preview')]?.();w.close();});
  const trigger=()=>d.querySelector('#lx-reorder-btn');
  const open=()=>{trigger().click();return d.querySelector('#lx-reorder-dialog').shadowRoot;};
  const frame=()=>new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)));
  return {w,d,trigger,open,frame};
}
test('工具栏重建、测款诊断后加载、重复注入与 SPA 离开',async t=>{
  const {w,d,trigger,open,frame}=fixture(t);
  assert.equal(trigger().previousElementSibling.id,'lx-test-diag-btn');
  const bar=d.querySelector('.ak-operate-section');
  bar.replaceChildren();
  await frame();
  assert.equal(bar.firstChild,trigger());
  bar.insertAdjacentHTML('beforeend','<button id="lx-test-diag-btn">测款诊断</button>');
  w.eval(code);
  await frame();
  assert.equal(trigger().previousElementSibling.id,'lx-test-diag-btn');
  assert.equal(d.querySelectorAll('#lx-reorder-btn').length,1);
  open();
  w.history.pushState({},'', '/erp/home');
  d.body.append('page');
  await frame();
  assert.equal(trigger(),null);
  assert.equal(d.querySelector('#lx-reorder-dialog'),null);
  w.history.back();await frame();
  assert.equal(trigger().textContent,'返单分析');
});
test('非 Listing 页面无按钮，弹窗响应关闭后可重新打开',t=>{
  const other=fixture(t,'/erp/listing/new');
  assert.equal(other.trigger(),null);
  const {d,open}=fixture(t);
  const root=open();
  root.querySelector('[data-act="close"]').click();
  assert.equal(d.querySelector('#lx-reorder-dialog'),null);
  const reopened=open();
  assert.ok(reopened.querySelector('.main').hidden);
  reopened.querySelector('[data-screen="detail"]').click();
  assert.equal(reopened.querySelectorAll('tr[data-sku]').length,9);
});
test('区间、分组、排序、门店、关键词和详情联动',t=>{
  const {w,open}=fixture(t);
  const root=open(), q=s=>root.querySelector(s);
  q('[data-screen="detail"]').click();
  const list=()=>root.querySelectorAll('tr[data-sku]');
  assert.equal(list().length,9);
  assert.equal(q('tr.current').dataset.sku,'ZP-1028-01');
  q('[data-period="90"]').click();
  assert.equal(q('tr.current').dataset.sku,'BG-1007-02');
  q('[data-tab="check"]').click();
  assert.equal(list().length,2);
  assert.match(q('.history').textContent,/暂不计入/);
  q('[data-tab="yes"]').click();
  q('[data-sort="date"]').click();
  assert.equal(q('tr.current').dataset.sku,'CP-1115-02');
  const store=q('select');
  store.value='北辰店-CA';store.dispatchEvent(new w.Event('change'));
  assert.equal(list().length,2);
  const input=q('input');
  input.value='pf-1023-4pk';input.dispatchEvent(new w.Event('input'));
  assert.equal(list().length,1);
  assert.match(q('.history').textContent,/320 件/);
  input.value='no match';input.dispatchEvent(new w.Event('input'));
  assert.equal(list().length,0);
  assert.ok(q('.export').disabled);
  q('[data-act="reset"]').click();assert.equal(list().length,9);
  q('[data-sku="ZP-1028-01"] button').click();
  assert.match(q('.history').textContent,/118 件/);
  q('[data-act="help"]').click();
  assert.equal(q('#rules').hidden,false);
});
test('原型无远端加载、持久化或 ERP 请求',()=>{
  assert.doesNotMatch(code,/\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|sendBeacon|GM_xmlhttpRequest)\b/);
  assert.doesNotMatch(code,/\.\$(gwPost|post)\(/);
  assert.match(fs.readFileSync(require.resolve('../lingxing-listing-reorder.user.js'),'utf8'),/@grant\s+none/);
});

test('汇总、明细、待核往返及筛选，不会覆盖顶部导航',t=>{
  const {open}=fixture(t);
  const r=open(),click=s=>r.querySelector(s).click();
  assert.match(r.querySelector('.metrics').textContent,/71.43%/);
  click('[data-dim=store]');click('[data-rank=rate]');click('[data-slice=store] button');
  assert.equal(r.querySelector('.main').hidden,false);
  assert.ok(r.querySelector('.tabbar [data-tab=all]'));
  click('[data-screen=issues]');assert.equal(r.querySelectorAll('.cause-table tbody tr').length,1);
  click('.cause-table tr[data-slice] button');
  assert.equal(r.querySelectorAll('tr[data-sku]').length,2);
  click('[data-screen=summary]');click('[data-metric=gapAll]');
  assert.ok(r.querySelector('.drilled'));
  click('[data-act=clearDrill]');assert.equal(r.querySelectorAll('tr[data-sku]').length,9);
});
