const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const Core = require('../lingxing-listing-test-diagnosis.user.js');

const TODAY = '2026-12-12';

test('1. 日期解析与天数差计算正确', () => {
  assert.equal(Core.parseYMD('2026-11-12 03:44:40 PDT'), '2026-11-12');
  assert.equal(Core.parseYMD('2026/12/6'), '2026-12-06');
  assert.equal(Core.parseYMD(''), '');
  assert.equal(Core.diffDays('2026-11-12', '2026-11-16'), 4);
  assert.equal(Core.diffDays('2026-12-06', '2026-12-12'), 6);
});

test('2. 高潜快破零与真实日均销量按实际在售天数归一化', () => {
  const row = Core.normalizeRow({
    store_id: 1,
    seller_name: '示例店1-CA-测试员',
    marketplace: '加拿大',
    msku: 'HOT-01',
    asin: 'B0TEST0001',
    status: 1,
    fulfillment_channel_type: 'FBA',
    on_sale_time: '2026-12-03', // age = 10 days
    first_order_time: '2026-12-06', // d2fo = 3 days
    open_date: '2026-11-15',
    afn_fulfillable_quantity: 15,
    afn_inbound_shipped_quantity: 50,
    thirty_volume: 10,
    fourteen_volume: 10,
    thirty_spend: 25.5,
    listing_price: 19.99,
    currency_symbol: '$',
    reviews_num: 3,
    stars: 4.8,
  });
  const d = Core.diagnoseRow(row, TODAY);
  assert.equal(d.ageDays, 10);
  assert.equal(d.daysToFirstOrder, 3);
  assert.equal(d.prepDays, 18);
  assert.equal(d.dailyVelocity, 1.0); // 10 / min(30, 10)
  assert.equal(d.dos, 15);
  assert.equal(d.category, 'hot_fast');
  assert.match(d.advice, /补货/);
});

test('3. 沉默款按 7 / 14 / 21 天阈值分级且区分是否投放广告', () => {
  const base = {
    store_id: 2,
    seller_name: '示例店2-CA-测试员',
    marketplace: '加拿大',
    asin: 'B0SILENT',
    status: 1,
    fulfillment_channel_type: 'FBA',
    afn_fulfillable_quantity: 20,
    currency_symbol: '$',
  };
  const dWarn = Core.diagnoseRow(Core.normalizeRow({ ...base, msku: 'S-8', on_sale_time: '2026-12-05', thirty_spend: 0 }), TODAY);
  assert.equal(dWarn.category, 'silent_warn');
  assert.match(dWarn.advice, /0 广告/);

  const dDec = Core.diagnoseRow(Core.normalizeRow({ ...base, msku: 'S-15', on_sale_time: '2026-11-28', thirty_spend: 42.3 }), TODAY);
  assert.equal(dDec.category, 'silent_decision');
  assert.match(dDec.advice, /广告已花 \$42\.3/);

  const dStop = Core.diagnoseRow(Core.normalizeRow({ ...base, msku: 'S-25', on_sale_time: '2026-11-18', thirty_spend: 88 }), TODAY);
  assert.equal(dStop.category, 'silent_stop');
  assert.match(dStop.advice, /止损清仓/);
});

test('4. 破零后熄火与断货识别', () => {
  const stalled = Core.diagnoseRow(Core.normalizeRow({
    store_id: 3,
    seller_name: '示例店3-UK-测试员',
    marketplace: '英国',
    msku: 'STALL-01',
    status: 1,
    fulfillment_channel_type: 'FBA',
    on_sale_time: '2026-11-20',
    first_order_time: '2026-11-24',
    afn_fulfillable_quantity: 12,
    thirty_volume: 2,
    fourteen_volume: 0,
    reviews_num: 1,
    stars: 3.0,
  }), TODAY);
  assert.equal(stalled.category, 'stalled_after_order');
  assert.match(stalled.advice, /近 14 天 0 单/);

  const oos = Core.diagnoseRow(Core.normalizeRow({
    store_id: 3,
    seller_name: '示例店3-UK-测试员',
    marketplace: '英国',
    msku: 'OOS-01',
    status: 1,
    fulfillment_channel_type: 'FBA',
    on_sale_time: '2026-11-20',
    first_order_time: '2026-11-22',
    afn_fulfillable_quantity: 0,
    afn_inbound_shipped_quantity: 100,
    thirty_volume: 40,
    fourteen_volume: 15,
  }), TODAY);
  assert.equal(oos.isOos, true);
  assert.equal(oos.category, 'hot_fast');
  assert.match(oos.advice, /已断货/);
});

test('5. 同龄队列 7/14 天破零率不把未满 7/14 天新品计入分母', () => {
  const items = [
    // age=20, d2fo=5 -> counts in 7d (hit) and 14d (hit)
    Core.diagnoseRow(Core.normalizeRow({ store_id: 1, seller_name: 'StoreA', marketplace: 'CA', msku: 'M1', status: 1, fulfillment_channel_type: 'FBA', on_sale_time: '2026-11-23', first_order_time: '2026-11-28', afn_fulfillable_quantity: 10, thirty_volume: 5, fourteen_volume: 3 }), TODAY),
    // age=20, d2fo=10 -> counts in 7d (miss) and 14d (hit)
    Core.diagnoseRow(Core.normalizeRow({ store_id: 1, seller_name: 'StoreA', marketplace: 'CA', msku: 'M2', status: 1, fulfillment_channel_type: 'FBA', on_sale_time: '2026-11-23', first_order_time: '2026-12-03', afn_fulfillable_quantity: 10, thirty_volume: 2, fourteen_volume: 2 }), TODAY),
    // age=3, no order -> excluded from BOTH 7d and 14d cohort denominator!
    Core.diagnoseRow(Core.normalizeRow({ store_id: 1, seller_name: 'StoreA', marketplace: 'CA', msku: 'M3', status: 1, fulfillment_channel_type: 'FBA', on_sale_time: '2026-12-10', afn_fulfillable_quantity: 10 }), TODAY),
    // missing on_sale_time -> counted as missingOnSale
    Core.diagnoseRow(Core.normalizeRow({ store_id: 1, seller_name: 'StoreA', marketplace: 'CA', msku: 'M4', status: 1, fulfillment_channel_type: 'FBA', on_sale_time: '', afn_fulfillable_quantity: 5 }), TODAY),
  ];
  const sum = Core.summarizeDiagnosis(items);
  assert.equal(sum.withOnSale, 3);
  assert.equal(sum.missingOnSale, 1);
  assert.equal(sum.cohort7Base, 2);
  assert.equal(sum.cohort7Rate, 0.5);
  assert.equal(sum.cohort14Base, 2);
  assert.equal(sum.cohort14Rate, 1.0);
  assert.equal(sum.stores[0].cohort7Base, 2);
  assert.equal(sum.stores[0].cohort14Rate, 1.0);
});

test('6. 双表 XLSX 与 CSV 导出格式完整无损', () => {
  const rows = [
    Core.diagnoseRow(Core.normalizeRow({
      store_id: 4, seller_name: '示例店4-AU-测试员', marketplace: '澳洲', msku: 'SKU-1', asin: 'B0ABC',
      local_name: '测试品,含逗号"引号"', status: 1, fulfillment_channel_type: 'FBA',
      on_sale_time: '2026-11-10', first_order_time: '2026-11-14', afn_fulfillable_quantity: 20, thirty_volume: 12, fourteen_volume: 6,
    }), TODAY),
  ];
  const sum = Core.summarizeDiagnosis(rows);
  const xlsx = Core.buildDiagnosisXlsx(sum, rows);
  assert.equal(xlsx[0], 0x50); // 'P'
  assert.equal(xlsx[1], 0x4b); // 'K'
  const text = new TextDecoder().decode(xlsx);
  assert.ok(text.includes('<cellStyle name="Normal" xfId="0" builtinId="0"/>'));
  assert.ok(text.includes('店铺测款汇总'));
  assert.ok(text.includes('单品测款诊断明细'));
  assert.ok(text.includes('示例店4-AU-测试员'));

  const csv = Core.buildDiagnosisCsv(rows);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"测试品,含逗号""引号"""'));
});

test('外部文本在 CSV 中按文本导出，图片和 ASIN 仅接受 HTTPS', () => {
  const row = Core.normalizeRow({
    msku: '=1+1', local_name: ' +2', asin_url: 'file:///example', small_image_url: 'https://example.org/thumb.png',
  });
  assert.equal(row.asin_url, '');
  assert.equal(row.image, 'https://example.org/thumb.png');
  const csv = Core.buildDiagnosisCsv([Core.diagnoseRow(row, TODAY)]);
  assert.ok(csv.includes("'=1+1"));
  assert.ok(csv.includes("'+2"));
});

test('只读查询沿用页面筛选，切换范围和分页不完整时禁止导出旧结果', async (t) => {
  const dom = new JSDOM('<div id="app"><div class="ak-operate-section"></div></div>', {
    url: 'https://erp.lingxing.com/erp/listing', runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  const requests = [];
  let partial = false;
  const vm = document.querySelector('#app').__vue__ = {
    $options: { name: 'ScListing' },
    getParams: () => ({ sids: '1', search_field: 'msku' }),
    $get: async (path) => {
      requests.push(path);
      return { sellers: [{ sid: 1, name: 'Test' }] };
    },
    $gwPost: async (path, payload) => {
      requests.push([path, payload.sids, payload.offset]);
      const list = payload.offset ? [] : [{ store_id: 1, msku: 'DEMO', open_date: '2024-03-01', fulfillment_channel_type: 'FBA', status: 1 }];
      return { code: 1, data: { total: partial ? 2 : 1, list } };
    },
  };
  window.eval(fs.readFileSync(require.resolve('../lingxing-listing-test-diagnosis.user.js'), 'utf8'));
  const api = window.__lxTestDiag;
  t.after(() => { api.teardown(); window.close(); });
  api.state.modalOpen = true;
  await api.runDiagnosis();
  assert.deepEqual(requests, ['/api/seller/getCountrySeller', ['/listing-api/api/product/showOnline', '1', 0]]);
  assert.equal(api.state.summary.totalRows, 1);
  const blocked = () => document.querySelector('[data-act="export-xlsx"]').disabled;
  assert.equal(blocked(), false);
  document.querySelector('[value="store_all"]').click();
  assert.equal(blocked(), true);
  partial = true;
  await api.runDiagnosis();
  assert.match(api.state.errorMsg, /全部 Listing/);
  assert.equal(blocked(), true);
  assert.equal(api.state.summary, null);
  api.state.scope = 'filtered_all';
  vm.getParams = () => null;
  const count = requests.length;
  await api.runDiagnosis();
  assert.equal(requests.length, count);
  assert.match(api.state.errorMsg, /页面筛选/);
});

test('刊登日含当日，旧首单和旧开售排除，美国站正常商品保留', () => {
  const row = { marketplace: '美国', open_date: '2026-07-27 08:00 PDT', store_id: 7 };
  const raw = [
    { ...row, first_order_time: '2026-05-10' },
    { ...row, on_sale_time: '2026-07-26' },
    { ...row, on_sale_time: '2026-07-27', first_order_time: '2026-07-27' },
    { ...row, open_date: '' }, { ...row, open_date: '2027-01-01' },
  ].map((r, i) => Core.normalizeRow({ ...r, msku: 'EX' + i }));
  const scope = Core.listingScope(raw, TODAY);
  assert.equal(scope.historical, 2);
  assert.equal(scope.unverified, 2);
  assert.deepEqual(scope.included.map(r => r.msku), ['EX2']);
  assert.equal(Core.firstOrderText(Core.diagnoseRow(scope.included[0], TODAY)), '0 天');
  assert.equal(Core.parseYMD('05/11/2026 01:02 BST', '英国'), '2026-11-05');
  assert.equal(Core.parseYMD('22/10/2026 AEDT', 'AU'), '2026-10-22');
  assert.equal(Core.parseYMD('11/05/2026 PDT', 'US'), '2026-11-05');
  assert.equal(Core.parseYMD('31/02/2026', '澳洲'), '');
});

test('缺开售四类互斥，首单优先，空耗时不作零天或未破零，导出保留分型', () => {
  const items = [
    { first_order_time: '2026-12-09', afn_fulfillable_quantity: 8 },
    { afn_fulfillable_quantity: 4, afn_inbound_shipped_quantity: 2 },
    { afn_inbound_receiving_quantity: 3 }, {},
  ].map((r, i) => Core.diagnoseRow(Core.normalizeRow({ ...r, open_date: '2026-01-01', msku: 'DEMO'+i }), TODAY));
  const summary = Core.summarizeDiagnosis(items);
  assert.deepEqual(summary.pendingCounts, { ordered: 1, stocked: 1, inbound: 1, idle: 1 });
  assert.equal(summary.missingOnSale, 4);
  assert.equal(summary.withOnSale, 0);
  assert.equal(summary.silentWarnPlus, 0);
  assert.equal(summary.breakZeroRate, null);
  assert.equal(Core.firstOrderText(items[0]), '已破零 · 耗时待核');
  const csv = Core.buildDiagnosisCsv(items);
  const xlsx = new TextDecoder().decode(Core.buildDiagnosisXlsx(summary, items));
  for (const r of items) {
    assert.equal(r.daysToFirstOrder, null);
    assert.ok(csv.includes(r.categoryLabel) && xlsx.includes(r.categoryLabel));
  }
});

test('首单在刊登后但早于开售，只统计出单事实，排除在耗时和高潜之外', () => {
  const r = Core.diagnoseRow(Core.normalizeRow({ open_date: '2026-09-01', first_order_time: '2026-10-20', on_sale_time: '2026-10-21', fourteen_volume: 20 }), TODAY);
  const summary = Core.summarizeDiagnosis([r]);
  assert.equal(summary.ordered, 1);
  assert.equal(summary.hotFast, 0);
  assert.equal(summary.timedOrders, 0);
  assert.equal(summary.stores[0].cohort14Base, 0);
  assert.equal(r.category, 'date_conflict');
  assert.equal(r.daysToFirstOrder, null);
});

test('有销量但缺首单日期时，明细、沉默筛选、统计和导出口径一致', async (t) => {
  const dom = new JSDOM('<div id="app"><div class="ak-operate-section"></div></div>', {
    url: 'https://erp.lingxing.com/erp/listing', runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  const list = [
    { msku: 'WITH-SALES', thirty_volume: '11', fourteen_volume: 6 },
    { msku: 'NO-SALES' },
    { msku: 'KNOWN-DATE', first_order_time: '2024-02-02', fourteen_volume: 5 },
    { msku: 'NO-ON-SALE', on_sale_time: '', total_volume: '1' },
  ].map(r => ({
    store_id: 1, open_date: '2024-01-01', on_sale_time: '2024-02-01',
    status: 1, fulfillment_channel_type: 'FBA', afn_fulfillable_quantity: 10, ...r,
  }));
  document.querySelector('#app').__vue__ = {
    $options: { name: 'ScListing' }, getParams: () => ({}),
    $get: async () => ({ sellers: [{ sid: 1, name: 'Example' }] }),
    $gwPost: async () => ({ code: 1, data: { total: list.length, list } }),
  };
  window.eval(fs.readFileSync(require.resolve('../lingxing-listing-test-diagnosis.user.js'), 'utf8'));
  const api = window.__lxTestDiag;
  t.after(() => { api.teardown(); window.close(); });
  api.state.modalOpen = true;
  await api.runDiagnosis();
  const { summary, diagnosedRows } = api.state;
  assert.equal(summary.ordered, 2);
  assert.equal(summary.breakZeroRate, 2 / 3);
  assert.equal(summary.timedOrders, 1);
  assert.equal(summary.medianD2fo, 1);
  assert.equal(summary.hotFast, 1);
  assert.equal(summary.pendingCounts.ordered, 1);
  for (const stats of [summary, summary.stores[0]]) {
    assert.equal(stats.cohort7Base, 2);
    assert.equal(stats.cohort7Rate, 0.5);
    assert.equal(stats.cohort14Base, 2);
    assert.equal(stats.cohort14Rate, 0.5);
  }
  assert.equal(summary.silentStopPlus, 1);
  assert.equal(summary.stores[0].silentStop, 1);

  document.querySelector('[data-act="jump-cat"][data-val="missing_first_order"]').click();
  const [pending] = api.getFilteredDetailRows();
  assert.equal(api.getFilteredDetailRows().length, 1);
  assert.equal(pending.msku, 'WITH-SALES');
  assert.equal(pending.first_order_date, '');
  assert.equal(pending.daysToFirstOrder, null);
  assert.match(document.querySelector('.lxtd-table').textContent, /已出单 · 首单日期待核/);
  assert.match(Core.buildDiagnosisCsv([pending]), /首单日期待核/);
  assert.match(new TextDecoder().decode(Core.buildDiagnosisXlsx(summary, [pending])), /首单日期待核/);

  for (const category of ['silent_warn_plus', 'silent_decision_plus', 'silent_stop_plus']) {
    document.querySelector(`[data-act="set-cat"][data-val="${category}"]`).click();
    assert.equal(api.getFilteredDetailRows().length, 1);
    assert.equal(api.getFilteredDetailRows()[0].msku, 'NO-SALES');
  }
  const missingBoth = diagnosedRows.find((r) => r.msku === 'NO-ON-SALE');
  assert.equal(missingBoth.pendingReason, 'ordered');
  assert.equal(Core.firstOrderText(missingBoth), '已出单 · 首单日期待核');
});

test('待补明细按店铺和关键词过滤，刊登前美国历史不展示或导出', async (t) => {
  const dom = new JSDOM('<div id="app"><div class="ak-operate-section"></div></div>', {
    url: 'https://erp.lingxing.com/erp/listing', runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  const list = [
    { first_order_time: '2024-01-01', msku: 'HISTORY' },
    { first_order_time: '2024-03-01', msku: 'NEW' },
    { afn_fulfillable_quantity: 2, msku: 'NOW', store_id: 2 },
  ].map(r => ({ store_id: 1, marketplace: 'US', status: 1, open_date: '2024-02-01', fulfillment_channel_type: 'FBA', ...r }));
  document.querySelector('#app').__vue__ = {
    $options: { name: 'ScListing' }, getParams: () => ({}),
    $get: async () => ({ sellers: [{ sid: 1, name: 'Example' }, { sid: 2, name: 'Demo' }] }),
    $gwPost: async () => ({ code: 1, data: { total: list.length, list } }),
  };
  window.eval(fs.readFileSync(require.resolve('../lingxing-listing-test-diagnosis.user.js'), 'utf8'));
  const api = window.__lxTestDiag;
  t.after(() => { api.teardown(); window.close(); });
  api.state.modalOpen = true;
  await api.runDiagnosis();
  assert.equal(api.state.summary.totalRows, 2);
  assert.match(api.state.progressText, /已排除刊登前记录 1/);
  document.querySelector('[data-act="pending-all"]').click();
  document.querySelector('[data-val="pending:ordered"]').click();
  assert.equal(api.getFilteredDetailRows().length, 1);
  assert.match(document.querySelector('.lxtd-table').textContent, /已破零 · 耗时待核/);
  assert.doesNotMatch(Core.buildDiagnosisCsv(api.state.diagnosedRows), /HISTORY/);
  const select = document.querySelector('[data-field="storeFilter"]');
  select.value = '2';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(api.getFilteredDetailRows().length, 0);
  document.querySelector('[data-val="pending:stocked"]').click();
  assert.equal(api.getFilteredDetailRows()[0].msku, 'NOW');
  const input = document.querySelector('[data-field="searchKeyword"]');
  input.value = 'OTHER';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(api.getFilteredDetailRows().length, 0);
});

test('同店同 MSKU 旧行排在前时，保留本次刊登且只统计一次', () => {
  const raw = { store_id: 1, msku: 'SAME', marketplace: 'US', open_date: '2026-07-27' };
  const old = Core.normalizeRow({ ...raw, first_order_time: '2026-05-10' });
  const current = Core.normalizeRow({ ...raw, first_order_time: '2026-08-01' });
  const scope = Core.listingScope([old, current, current], TODAY);
  assert.equal(scope.historical, 1);
  assert.deepEqual(scope.included, [current]);
});
