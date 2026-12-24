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
  // v0.6.1：每次重新诊断会强制重拉授权店铺（多一次 getCountrySeller），随后才因取不到页面筛选报错
  assert.deepEqual(requests.slice(count), ['/api/seller/getCountrySeller']);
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

test('库龄分段标准化、271-365 合并、子行展开及脱敏货值优雅降级', () => {
  const masked = Core.normalizeFbaAgeRow({
    sid: 10, seller_name: '测试店-US-张三', seller_sku: 'SKU-MASK', asin: 'B0MASK', fnsku: 'X001',
    afn_fulfillable_quantity: 12,
    inv_age_0_to_30_days: 5, inv_age_31_to_60_days: 4, inv_age_271_to_330_days: 2, inv_age_331_to_365_days: 1,
    inv_age_0_to_30_price: '***', inv_age_31_to_60_price: '', total_cost: '***',
    sell_through: '-1.00', recommended_action: 'Go to Stranded',
  }, new Map([[10, { sid: 10, name: '测试店-US-张三', country: '美国' }]]));
  assert.equal(masked.country, '美国');
  assert.equal(masked.b271_365, 3);
  assert.equal(masked.ageTotalQty, 12);
  assert.equal(masked.ageTotalCost, null);
  assert.equal(masked.totalStockCost, null);
  assert.equal(masked.sellThrough, null);
  assert.equal(masked.isStranded, true);
  assert.equal(masked.principal, '张三');

  const indexed = Core.indexFbaAgeRows([
    {
      sid: 10, seller_sku: 'PARENT', inv_age_0_to_30_days: 3,
      children: [{ sid: 11, seller_sku: 'CHILD-EU', inv_age_61_to_90_days: 7, inv_age_61_to_90_price: '700.50' }],
    },
    { sid: 10, seller_sku: 'PARENT', inv_age_0_to_30_days: 8, inv_age_0_to_30_price: '80.00' },
  ]);
  assert.equal(indexed.get('10|PARENT').b0_30, 8);
  assert.equal(indexed.get('11|CHILD-EU').b61_90, 7);
  assert.equal(indexed.get('11|CHILD-EU').ageTotalCost, 700.5);
});

test('库龄风险 7 级分类与预计售罄库龄遵循 60/90 天业务红线', () => {
  const mkListing = (msku, onSale, vel, sellable = 20, firstOrder = '2026-11-20') => Core.diagnoseRow(Core.normalizeRow({
    store_id: 1, seller_name: '测试店-CA-运营', marketplace: '加拿大', msku, asin: 'B0' + msku,
    status: 1, fulfillment_channel_type: 'FBA', open_date: '2026-08-01',
    on_sale_time: onSale, first_order_time: firstOrder, afn_fulfillable_quantity: sellable,
    thirty_volume: Math.round(vel * 30), fourteen_volume: Math.round(vel * 14),
  }), TODAY);

  const mkFba = (msku, extra) => Core.normalizeFbaAgeRow({
    sid: 1, seller_name: '测试店-CA-运营', seller_sku: msku, asin: 'B0' + msku, afn_fulfillable_quantity: 20, ...extra,
  });

  // 1. 91+ over_90
  const r91 = Core.diagnoseInventoryAgeRow(mkListing('A91', '2026-09-01', 0.5), mkFba('A91', { inv_age_91_to_180_days: 4, inv_age_91_to_180_price: '400' }));
  assert.equal(r91.ageRisk, 'over_90');
  assert.equal(r91.willExceed90, true);
  assert.match(r91.ageAdvice, /财务扣毛利/);

  // 2. 61-90 danger_61_90
  const r61 = Core.diagnoseInventoryAgeRow(mkListing('A61', '2026-10-05', 0.5), mkFba('A61', { inv_age_61_to_90_days: 8, inv_age_61_to_90_price: '800' }));
  assert.equal(r61.ageRisk, 'danger_61_90');
  assert.match(r61.ageAdvice, /60 天清货启动线/);

  // 3. 31-60 zero-sales stalled (2026-11-05 -> 2026-12-12 = 38 days, 22 days left to 60d line)
  const r31Stall = Core.diagnoseInventoryAgeRow(mkListing('A31S', '2026-11-05', 0, 15, ''), mkFba('A31S', { inv_age_31_to_60_days: 15, inv_age_31_to_60_price: '300' }));
  assert.equal(r31Stall.ageRisk, 'warn_31_60_stalled');
  assert.equal(r31Stall.estCurrentAgeDays, 38);
  assert.equal(r31Stall.ageBasisSource, 'on_sale_date');
  assert.equal(r31Stall.daysTo60, 22);
  assert.equal(r31Stall.daysTo90, 52);
  assert.equal(r31Stall.selloutStalled, true);
  assert.equal(r31Stall.willExceed90, true);

  // 4. 31-60 slow (ageDays=38, 60 units / 0.5/day -> 38+120=158 > 90)
  const r31Slow = Core.diagnoseInventoryAgeRow(mkListing('A31L', '2026-11-05', 0.5, 60), mkFba('A31L', { inv_age_31_to_60_days: 60, inv_age_31_to_60_price: '1200' }));
  assert.equal(r31Slow.ageRisk, 'warn_31_60_slow');
  assert.equal(r31Slow.willExceed90, true);
  assert.ok(r31Slow.projectedSelloutAge > 90);

  // 5. 31-60 healthy velocity (ageDays=38, 20 units / 1.0/day -> 58 <= 90)
  const r31Ok = Core.diagnoseInventoryAgeRow(mkListing('A31OK', '2026-11-05', 1.0, 20), mkFba('A31OK', { inv_age_31_to_60_days: 20 }));
  assert.equal(r31Ok.ageRisk, 'watch_31_60_ok');
  assert.equal(r31Ok.willExceed90, false);

  // 6. 0-30 fresh cold-start (< 7 days, 0 orders -> NOT willExceed90)
  const rFresh = Core.diagnoseInventoryAgeRow(mkListing('A0', '2026-12-10', 0, 20, ''), mkFba('A0', { inv_age_0_to_30_days: 20 }));
  assert.equal(rFresh.ageRisk, 'fresh_0_30');
  assert.equal(rFresh.willExceed90, false);
  assert.equal(rFresh.selloutStalled, false);

  // 7. no_age_data with sellable > 0
  const rNoAge = Core.diagnoseInventoryAgeRow(mkListing('ANO', '2026-12-10', 0, 10, ''), mkFba('ANO', { inv_age_0_to_30_days: 0 }));
  assert.equal(rNoAge.ageRisk, 'no_age_data');
  assert.match(rNoAge.ageAdvice, /待亚马逊同步快照/);
});

test('同店停售/无在售 FBA 滞销库存默认排除、勾选纳入，且跨店记录不混入', () => {
  const diagnosed = [
    Core.diagnoseRow(Core.normalizeRow({
      store_id: 1, seller_name: 'Store1', marketplace: 'US', msku: 'ACTIVE-1', open_date: '2026-10-01',
      on_sale_time: '2026-11-01', first_order_time: '2026-11-03', status: 1, fulfillment_channel_type: 'FBA',
      afn_fulfillable_quantity: 10, thirty_volume: 15, fourteen_volume: 7,
    }), TODAY),
  ];
  const fbaMap = Core.indexFbaAgeRows([
    { sid: 1, seller_name: 'Store1', seller_sku: 'ACTIVE-1', inv_age_0_to_30_days: 10, inv_age_0_to_30_price: '100' },
    { sid: 1, seller_name: 'Store1', seller_sku: 'STRANDED-1', inv_age_91_to_180_days: 5, inv_age_91_to_180_price: '500', recommended_action: 'Go to Stranded', afn_fulfillable_quantity: 5 },
    { sid: 2, seller_name: 'OtherStore', seller_sku: 'OTHER-1', inv_age_91_to_180_days: 9, inv_age_91_to_180_price: '900' },
  ]);

  const off = Core.buildInventoryAgeAnalysis(diagnosed, fbaMap, { includeExtraFba: false, coveredSids: [1] });
  assert.equal(off.rows.length, 1);
  assert.equal(off.summary.extraFbaCount, 1);
  assert.equal(off.summary.extraFbaAged61PlusCount, 1);
  assert.equal(off.summary.qty91Plus, 0);

  const on = Core.buildInventoryAgeAnalysis(diagnosed, fbaMap, { includeExtraFba: true, coveredSids: [1] });
  assert.equal(on.rows.length, 2);
  assert.equal(on.summary.qty91Plus, 5);
  assert.equal(on.summary.cost91Plus, 500);
  const extra = on.rows.find((r) => r.msku === 'STRANDED-1');
  assert.equal(extra.isExtraFba, true);
  assert.equal(extra.ageRisk, 'over_90');
  assert.equal(extra.categoryLabel, '无在售(Stranded)');
});

test('四表 XLSX 与库龄 CSV 导出支持货值列动态显隐及公式注入防护', () => {
  const diagnosed = [
    Core.diagnoseRow(Core.normalizeRow({
      store_id: 1, seller_name: 'StoreA', marketplace: 'CA', msku: '=EVIL', asin: 'B0EVIL', local_name: '含,逗号',
      open_date: '2026-10-01', on_sale_time: '2026-10-10', status: 1, fulfillment_channel_type: 'FBA',
      afn_fulfillable_quantity: 12,
    }), TODAY),
  ];
  const sum = Core.summarizeDiagnosis(diagnosed);
  const fbaWithCost = Core.indexFbaAgeRows([
    { sid: 1, seller_name: 'StoreA', seller_sku: '=EVIL', asin: 'B0EVIL', inv_age_61_to_90_days: 12, inv_age_61_to_90_price: '1234.56' },
  ]);
  const analysisWithCost = Core.buildInventoryAgeAnalysis(diagnosed, fbaWithCost);
  const xlsx4 = new TextDecoder().decode(Core.buildDiagnosisXlsx(sum, diagnosed, Core.DEFAULT_CONFIG, {
    ageSummary: analysisWithCost.summary,
    ageRows: analysisWithCost.rows,
  }));
  assert.ok(xlsx4.includes('店铺测款汇总'));
  assert.ok(xlsx4.includes('单品测款诊断明细'));
  assert.ok(xlsx4.includes('店铺库龄汇总'));
  assert.ok(xlsx4.includes('单品库龄诊断明细'));
  assert.ok(xlsx4.includes('库龄总货值(¥)'));
  assert.ok(xlsx4.includes('1234.56'));

  const csvWithCost = Core.buildInventoryAgeCsv(analysisWithCost.rows, analysisWithCost.summary.hasCostData);
  assert.ok(csvWithCost.startsWith('\uFEFF'));
  assert.ok(csvWithCost.includes("'=EVIL"));
  assert.ok(csvWithCost.includes('库龄总货值(¥)'));

  const fbaMasked = Core.indexFbaAgeRows([
    { sid: 1, seller_name: 'StoreA', seller_sku: '=EVIL', asin: 'B0EVIL', inv_age_61_to_90_days: 12, inv_age_61_to_90_price: '***', total_cost: '***' },
  ]);
  const analysisMasked = Core.buildInventoryAgeAnalysis(diagnosed, fbaMasked);
  assert.equal(analysisMasked.summary.hasCostData, false);
  const csvNoCost = Core.buildInventoryAgeCsv(analysisMasked.rows, analysisMasked.summary.hasCostData);
  assert.doesNotMatch(csvNoCost, /库龄总货值/);
});

test('库龄页签按需懒加载、支持勾选停售库存与分段筛选，权限报错不破坏前两页', async (t) => {
  const dom = new JSDOM('<div id="app"><div class="ak-operate-section"></div></div>', {
    url: 'https://erp.lingxing.com/erp/listing', runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  const fbaCalls = [];
  let failFba = false;

  document.querySelector('#app').__vue__ = {
    $options: { name: 'ScListing' },
    getParams: () => ({ sids: '1' }),
    $get: async () => ({ sellers: [{ sid: 1, name: 'Store1-CA-测试', country: '加拿大' }] }),
    $gwPost: async () => ({
      code: 1,
      data: {
        total: 2,
        list: [
          { store_id: 1, seller_name: 'Store1-CA-测试', marketplace: '加拿大', msku: 'M-31', asin: 'B031', open_date: '2026-10-01', on_sale_time: '2026-11-01', status: 1, fulfillment_channel_type: 'FBA', afn_fulfillable_quantity: 20 },
          { store_id: 1, seller_name: 'Store1-CA-测试', marketplace: '加拿大', msku: 'M-0', asin: 'B000', open_date: '2026-12-01', on_sale_time: '2026-12-10', status: 1, fulfillment_channel_type: 'FBA', afn_fulfillable_quantity: 15 },
        ],
      },
    }),
    $post: async (path, payload) => {
      fbaCalls.push([path, payload]);
      if (failFba) return { code: 0, msg: '无访问权限' };
      return {
        code: 1,
        data: {
          total: 3,
          list: [
            { sid: 1, seller_name: 'Store1-CA-测试', seller_sku: 'M-31', asin: 'B031', fnsku: 'X031', afn_fulfillable_quantity: 20, inv_age_31_to_60_days: 20, inv_age_31_to_60_price: '600.00' },
            { sid: 1, seller_name: 'Store1-CA-测试', seller_sku: 'M-0', asin: 'B000', fnsku: 'X000', afn_fulfillable_quantity: 15, inv_age_0_to_30_days: 15, inv_age_0_to_30_price: '300.00' },
            { sid: 1, seller_name: 'Store1-CA-测试', seller_sku: 'M-STRAND', asin: 'B099', fnsku: 'X099', afn_fulfillable_quantity: 4, inv_age_91_to_180_days: 4, inv_age_91_to_180_price: '400.00', recommended_action: 'Go to Stranded' },
          ],
        },
      };
    },
  };

  window.eval(fs.readFileSync(require.resolve('../lingxing-listing-test-diagnosis.user.js'), 'utf8'));
  const api = window.__lxTestDiag;
  t.after(() => { api.teardown(); window.close(); });
  api.state.modalOpen = true;
  await api.runDiagnosis();

  // 1. Lazy load: opening & diagnosing does NOT call /api/storage/fbaLists yet
  assert.equal(fbaCalls.length, 0);
  assert.match(document.querySelector('[data-act="export-xlsx"]').textContent, /双表/);

  // 2. Click Tab 3 triggers lazy fetch with sid filter
  document.querySelector('[data-act="tab"][data-val="inventory_age"]').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(fbaCalls.length, 1);
  assert.equal(fbaCalls[0][0], '/api/storage/fbaLists');
  assert.equal(fbaCalls[0][1].sid, '1');
  assert.equal(fbaCalls[0][1].is_hide_zero_stock, 1);
  assert.equal(api.state.ageSummary.activeCount, 2);
  assert.equal(api.state.ageSummary.extraFbaCount, 1);
  assert.match(document.querySelector('[data-act="export-xlsx"]').textContent, /四表/);
  assert.match(document.querySelector('[data-act="export-csv"]').textContent, /库龄明细 CSV/);

  // 3. Toggle includeExtraFba adds Stranded SKU without extra API call
  const chk = document.querySelector('[data-field="includeExtraFba"]');
  chk.checked = true;
  chk.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(fbaCalls.length, 1);
  assert.equal(api.state.ageSummary.activeCount, 3);
  assert.equal(api.state.ageSummary.qty91Plus, 4);

  // 4. Drill into 91+ bucket bar & verify side-by-side DOS labels, age basis date, 60d countdown, sort and tooltips
  const ageTableText = document.querySelector('#lxtd-age-detail-anchor ~ .lxtd-table-wrap').textContent;
  assert.match(ageTableText, /可售天数/);
  assert.match(ageTableText, /历史DOS/);
  assert.match(ageTableText, /开售 11-01/);
  const dosTips = [...document.querySelectorAll('#lxtd-age-detail-anchor ~ .lxtd-table-wrap .lxtd-tip')].map((el) => el.getAttribute('title') || '');
  assert.ok(dosTips.some((t) => t.includes('当前FBA可售 ÷ 真实日均销量')));
  assert.ok(dosTips.some((t) => t.includes('亚马逊历史供货天数')));
  assert.ok(dosTips.some((t) => t.includes('亚马逊FBA售罄率')));
  const ageCsv = api.core.buildInventoryAgeCsv(api.getFilteredAgeRows(), api.state.ageSummary.hasCostData);
  assert.match(ageCsv, /开售日期/);
  assert.match(ageCsv, /距60天清货线\(天\)/);
  assert.match(ageCsv, /可售天数/);
  assert.match(ageCsv, /历史供货天数\(DOS\)/);

  const sortSel = document.querySelector('[data-field="ageSortBy"]');
  sortSel.value = 'age_days_desc';
  sortSel.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(api.getFilteredAgeRows()[0].msku, 'M-STRAND');

  document.querySelector('[data-act="set-age-risk"][data-val="bucket:b91_180"]').click();
  assert.equal(api.getFilteredAgeRows().length, 1);
  assert.equal(api.getFilteredAgeRows()[0].msku, 'M-STRAND');

  // 5. Permission failure on reload keeps overview/details intact and shows permission hint
  failFba = true;
  document.querySelector('[data-act="reload-age"]').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.match(api.state.fbaAgeError, /FBA库存明细/);
  assert.equal(api.state.summary.totalRows, 2);

  // 6. Window maximize / restore toggles class, aria-pressed and persists preference
  const panelBefore = document.querySelector('.lxtd-panel');
  assert.equal(panelBefore.classList.contains('is-maximized'), false);
  document.querySelector('[data-act="toggle-max"]').click();
  assert.equal(api.state.maximized, true);
  assert.equal(document.querySelector('.lxtd-panel').classList.contains('is-maximized'), true);
  assert.equal(document.querySelector('[data-act="toggle-max"]').getAttribute('aria-pressed'), 'true');
  assert.equal(window.localStorage.getItem('lx_test_diag_maximized'), '1');
  document.querySelector('[data-act="toggle-max"]').click();
  assert.equal(api.state.maximized, false);
  assert.equal(document.querySelector('.lxtd-panel').classList.contains('is-maximized'), false);
  assert.equal(window.localStorage.getItem('lx_test_diag_maximized'), '0');
});

test('方案1：老品首批已售罄且当前仅剩新分段时标「补货新批」，不截断误报60天', () => {
  // Opened 2026-09-18 (86 days ago on 2026-12-12), but Amazon oldest bucket is 31-60 days -> Batch 1 sold out!
  const listing = Core.diagnoseRow(Core.normalizeRow({
    store_id: 1, seller_name: 'Store-CA', marketplace: '加拿大', msku: 'REPLEN-1', asin: 'B0REP1',
    open_date: '2026-09-01', on_sale_time: '2026-09-18', first_order_time: '2026-09-20',
    status: 1, fulfillment_channel_type: 'FBA', afn_fulfillable_quantity: 20, thirty_volume: 30, fourteen_volume: 14,
  }), TODAY);
  const fba = Core.normalizeFbaAgeRow({
    sid: 1, seller_id: 'ASELLER1', seller_name: 'Store-CA', seller_sku: 'REPLEN-1',
    afn_fulfillable_quantity: 20, inv_age_31_to_60_days: 20, inv_age_31_to_60_price: '400',
  });
  const row = Core.diagnoseInventoryAgeRow(listing, fba);
  assert.equal(row.ageBasisSource, 'replenished_batch');
  assert.equal(row.estCurrentAgeDays, null);
  assert.equal(row.daysTo60, null);
  assert.equal(row.seller_id, 'ASELLER1');
  const csv = Core.buildInventoryAgeCsv([row], true);
  assert.match(csv, /31–60 天\(补货新批\)/);
});

test('方案2：FIFO 先进先出批次反推正确扣减首批、处理分类账滞后与期初余额', () => {
  // Batch 1: 2026-10-01 +20, Batch 2: 2026-11-10 +30, Batch 3: 2026-12-05 +40
  // Outflows: 25 total -> exhausts Batch 1 (20) and takes 5 from Batch 2 (leaving 25 in Batch 2, 40 in Batch 3)
  const records = [
    { date: '2026-10-01', startingWarehouseBalance: 0, receipts: 20, customerShipments: 0, endingWareHouseBalance: 20 },
    { date: '2026-10-20', startingWarehouseBalance: 20, receipts: 0, customerShipments: -18, endingWareHouseBalance: 2 },
    { date: '2026-11-10', startingWarehouseBalance: 2, receipts: 30, customerShipments: -7, endingWareHouseBalance: 25 },
    { date: '2026-12-05', startingWarehouseBalance: 25, receipts: 40, customerShipments: 0, endingWareHouseBalance: 65 },
  ];
  // Live age qty = 60 (5 units sold in last 2 days not yet posted to ledger -> FIFO takes 5 more from Batch 2)
  const fifo = Core.computeFifoBatches(records, TODAY, 60);
  assert.equal(fifo.batchCount, 2);
  assert.equal(fifo.oldestDate, '2026-11-10');
  assert.equal(fifo.oldestAgeDays, 33); // 2026-11-10 -> 2026-12-12 + 1 = 33
  assert.equal(fifo.daysTo60, 27);
  assert.equal(fifo.reconciledLagQty, 5);
  assert.equal(fifo.lots[0].remQty, 20);
  assert.equal(fifo.lots[1].date, '2026-12-05');
  assert.equal(fifo.lots[1].remQty, 40);
  assert.equal(Core.formatFifoBatchSummary(fifo), '2026-11-10:20件(33天) | 2026-12-05:40件(8天)');

  // Pre-window opening stock preserved as isOpening
  const openingFifo = Core.computeFifoBatches([
    { date: '2026-10-01', startingWarehouseBalance: 10, receipts: 0, customerShipments: -4, endingWareHouseBalance: 6 },
  ], TODAY, 6);
  assert.equal(openingFifo.oldestIsOpening, true);
  assert.equal(openingFifo.lots[0].remQty, 6);
});

test('方案2：单品行点击「查FIFO」按需拉取分类账更新页面并写入导出，失败不破坏表格', async (t) => {
  const dom = new JSDOM('<div id="app"><div class="ak-operate-section"></div></div>', {
    url: 'https://erp.lingxing.com/erp/listing', runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  const ledgerCalls = [];
  let failLedger = false;

  document.querySelector('#app').__vue__ = {
    $options: { name: 'ScListing' },
    getParams: () => ({ sids: '1' }),
    $get: async () => ({ sellers: [{ sid: 1, name: 'Store1-CA-测试', country: '加拿大' }] }),
    $gwPost: async (path, payload) => {
      if (path === '/cost/center/ods/summary/query') {
        ledgerCalls.push(payload);
        if (failLedger) return { code: 0, msg: '无权限' };
        const recs = payload.startDate <= '2026-11-10' && payload.endDate >= '2026-11-10'
          ? [{ date: '2026-11-10', startingWarehouseBalance: 0, receipts: 30, customerShipments: -5, endingWareHouseBalance: 25 }]
          : [];
        return { code: 1, data: { total: recs.length, records: recs } };
      }
      return {
        code: 1,
        data: {
          total: 1,
          list: [{
            store_id: 1, seller_name: 'Store1-CA-测试', marketplace: '加拿大', msku: 'M-FIFO', asin: 'B0FIFO',
            open_date: '2026-08-01', on_sale_time: '2026-08-15', status: 1, fulfillment_channel_type: 'FBA',
            afn_fulfillable_quantity: 25, thirty_volume: 15, fourteen_volume: 7,
          }],
        },
      };
    },
    $post: async () => ({
      code: 1,
      data: {
        total: 1,
        list: [{
          sid: 1, seller_id: 'ASELLERCA', seller_name: 'Store1-CA-测试', seller_sku: 'M-FIFO', asin: 'B0FIFO',
          afn_fulfillable_quantity: 25, inv_age_31_to_60_days: 25, inv_age_31_to_60_price: '500',
        }],
      },
    }),
  };

  window.eval(fs.readFileSync(require.resolve('../lingxing-listing-test-diagnosis.user.js'), 'utf8'));
  const api = window.__lxTestDiag;
  t.after(() => { api.teardown(); window.close(); });
  api.state.modalOpen = true;
  await api.runDiagnosis();
  document.querySelector('[data-act="tab"][data-val="inventory_age"]').click();
  await new Promise((r) => setTimeout(r, 30));

  // Before clicking 查FIFO: 0 ledger calls, shows 补货新批 badge
  assert.equal(ledgerCalls.length, 0);
  assert.match(document.querySelector('#lxtd-age-detail-anchor ~ .lxtd-table-wrap').textContent, /补货新批/);

  // Click 查FIFO button -> immediately opens right-side slide-over drawer and fetches ledger
  document.querySelector('[data-act="query-fifo"]').click();
  assert.equal(api.state.fifoDrawerKey, '1|M-FIFO');
  assert.ok(document.querySelector('.lxtd-drawer'));
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(ledgerCalls.length >= 1);
  assert.deepEqual([...ledgerCalls[0].sellerIds], ['ASELLERCA']);
  assert.deepEqual([...ledgerCalls[0].locations], ['CA']);
  assert.deepEqual([...ledgerCalls[0].mskus], ['M-FIFO']);
  const fifo = api.state.fifoCache.get('1|M-FIFO');
  assert.equal(fifo.oldestDate, '2026-11-10');
  assert.equal(fifo.lots[0].remQty, 25);
  assert.equal(fifo.recentEvents.length, 1);
  assert.match(document.querySelector('.lxtd-drawer').textContent, /当前剩余 FIFO 批次明细/);
  assert.match(document.querySelector('.lxtd-drawer').textContent, /2026-11-10/);
  assert.match(document.querySelector('.lxtd-drawer').textContent, /FBA 库存分类账每日进出流水/);
  assert.match(document.querySelector('#lxtd-age-detail-anchor ~ .lxtd-table-wrap').textContent, /FIFO/);
  assert.match(document.querySelector('#lxtd-age-detail-anchor ~ .lxtd-table-wrap').textContent, /入库 11-10\(25\)/);

  // ESC closes drawer first without closing main modal
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(api.state.fifoDrawerKey, '');
  assert.equal(api.state.modalOpen, true);
  assert.equal(document.querySelector('.lxtd-drawer'), null);

  // Re-open cached drawer via 明细 button without extra API calls
  const callsBeforeReopen = ledgerCalls.length;
  document.querySelector('[data-act="open-fifo-drawer"]').click();
  assert.equal(api.state.fifoDrawerKey, '1|M-FIFO');
  assert.ok(document.querySelector('.lxtd-drawer'));
  assert.equal(ledgerCalls.length, callsBeforeReopen);
  document.querySelector('[data-act="close-fifo-drawer"]').click();
  assert.equal(api.state.fifoDrawerKey, '');

  // Export includes FIFO batch detail
  const csv = api.core.buildInventoryAgeCsv(api.getFilteredAgeRows(), true, api.state.fifoCache);
  assert.match(csv, /FIFO剩余批次明细/);
  assert.match(csv, /2026-11-10:25件/);

  // Refresh failure shows inline error without breaking table
  failLedger = true;
  api.state.fifoCache.clear();
  await api.querySingleSkuFifo('1|M-FIFO', true);
  assert.match(api.state.fifoErrorMap.get('1|M-FIFO'), /分类账/);
  assert.equal(api.state.ageRows.length, 1);
});

test('v0.5.0：全量入库 Reverse-FIFO 直接驱动首页库龄分段/天数/货值，且多站点严格隔离', async (t) => {
  // Pure Reverse-FIFO test: 3 receipts (10-01 +20, 11-05 +30 with -2 reversal on same ref, 12-05 +15)
  // Live qty = 35 -> takes 15 from 12-05 (8 days -> 0-30 bucket) and 20 from 11-05 (38 days -> 31-60 bucket)!
  const idx = Core.indexReceiptEvents([
    { sellerId: 'S1', location: 'CA', msku: 'MULTI', date: '2026-10-01', quantity: 20, referenceId: 'FBA1', fulfillmentCenter: 'YYZ1' },
    { sellerId: 'S1', location: 'CA', msku: 'MULTI', date: '2026-11-05', quantity: 30, referenceId: 'FBA2', fulfillmentCenter: 'YOW3' },
    { sellerId: 'S1', location: 'CA', msku: 'MULTI', date: '2026-11-06', quantity: -2, referenceId: 'FBA2', fulfillmentCenter: 'YOW3' },
    { sellerId: 'S1', location: 'CA', msku: 'MULTI', date: '2026-12-05', quantity: 15, referenceId: 'FBA3', fulfillmentCenter: 'YVR2' },
    // Same sellerId + msku in US must NOT bleed into CA!
    { sellerId: 'S1', location: 'US', msku: 'MULTI', date: '2026-08-01', quantity: 99, referenceId: 'FBAUS', fulfillmentCenter: 'ONT8' },
  ]);
  const caEvents = Core.lookupReceiptEvents(idx, 'S1', '加拿大', 'MULTI');
  assert.equal(caEvents.length, 4);
  const rf = Core.computeFifoFromReceipts(caEvents, 35, TODAY, '2026-01-01');
  assert.equal(rf.batchCount, 2);
  assert.equal(rf.oldestDate, '2026-11-05');
  assert.equal(rf.oldestAgeDays, 38);
  assert.equal(rf.daysTo60, 22);
  assert.equal(rf.buckets.b0_30, 15);
  assert.equal(rf.buckets.b31_60, 20);
  assert.equal(rf.buckets.b61_90, 0);
  assert.equal(rf.lots[0].ref, 'FBA2');
  assert.equal(rf.lots[1].ref, 'FBA3');

  // Verify buildInventoryAgeAnalysis uses FIFO buckets directly & preserves amzBuckets for comparison
  const listing = Core.diagnoseRow(Core.normalizeRow({
    store_id: 1, seller_name: 'Store-CA', marketplace: '加拿大', msku: 'MULTI', asin: 'B0MULTI',
    open_date: '2026-09-15', on_sale_time: '2026-10-01', first_order_time: '2026-10-03',
    status: 1, fulfillment_channel_type: 'FBA', afn_fulfillable_quantity: 35, thirty_volume: 15, fourteen_volume: 7,
  }), TODAY);
  const fbaMap = Core.indexFbaAgeRows([{
    sid: 1, seller_id: 'S1', seller_name: 'Store-CA', seller_sku: 'MULTI', asin: 'B0MULTI',
    afn_fulfillable_quantity: 35, inv_age_0_to_30_days: 10, inv_age_31_to_60_days: 25,
    inv_age_0_to_30_price: '100', inv_age_31_to_60_price: '250', // unit cost = 10 CNY
  }], new Map([[1, { sid: 1, name: 'Store-CA', country: '加拿大' }]]));

  const analysis = Core.buildInventoryAgeAnalysis([listing], fbaMap, { receiptIndex: idx, today: TODAY, windowStartDate: '2026-01-01' });
  const r = analysis.rows[0];
  assert.equal(r.ageBasisSource, 'fifo_receipts');
  assert.equal(r.b0_30, 15);
  assert.equal(r.b31_60, 20);
  assert.equal(r.cost0_30, 150);
  assert.equal(r.cost31_60, 200);
  assert.equal(r.amzBuckets.b0_30, 10);
  assert.equal(r.amzBuckets.b31_60, 25);
  assert.equal(analysis.summary.fifoMatchedSkus, 1);
  assert.equal(analysis.summary.qty0_30, 15);
  assert.equal(analysis.summary.qty31_60, 20);

  // JSDOM end-to-end: Tab 3 fetches detail/query receipts automatically -> homepage shows FIFO directly -> clicking 明细 opens drawer instantly
  const dom = new JSDOM('<div id="app"><div class="ak-operate-section"></div></div>', {
    url: 'https://erp.lingxing.com/erp/listing', runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  const detailCalls = [];
  document.querySelector('#app').__vue__ = {
    $options: { name: 'ScListing' },
    getParams: () => ({ sids: '1' }),
    $get: async () => ({ sellers: [{ sid: 1, name: 'Store-CA', country: '加拿大' }] }),
    $gwPost: async (path, payload) => {
      if (path === '/cost/center/ods/detail/query') {
        detailCalls.push(payload);
        const recs = detailCalls.length === 1
          ? [{ sellerId: 'S1', location: 'CA', msku: 'MULTI', date: '2026-11-10', quantity: 30, referenceId: 'FBA999', fulfillmentCenter: 'YOW3' }]
          : [];
        return { code: 1, data: { total: recs.length, records: recs } };
      }
      if (path === '/cost/center/ods/summary/query') {
        return { code: 1, data: { total: 0, records: [] } };
      }
      return {
        code: 1,
        data: {
          total: 1,
          list: [{
            store_id: 1, seller_name: 'Store-CA', marketplace: '加拿大', msku: 'MULTI', asin: 'B0MULTI',
            open_date: '2026-09-01', on_sale_time: '2026-09-15', status: 1, fulfillment_channel_type: 'FBA',
            afn_fulfillable_quantity: 20, thirty_volume: 10, fourteen_volume: 5,
          }],
        },
      };
    },
    $post: async () => ({
      code: 1,
      data: {
        total: 1,
        list: [{
          sid: 1, seller_id: 'S1', seller_name: 'Store-CA', seller_sku: 'MULTI', asin: 'B0MULTI',
          afn_fulfillable_quantity: 20, inv_age_31_to_60_days: 20, inv_age_31_to_60_price: '400',
        }],
      },
    }),
  };
  window.eval(fs.readFileSync(require.resolve('../lingxing-listing-test-diagnosis.user.js'), 'utf8'));
  const api = window.__lxTestDiag;
  t.after(() => { api.teardown(); window.close(); });
  api.state.modalOpen = true;
  await api.runDiagnosis();
  document.querySelector('[data-act="tab"][data-val="inventory_age"]').click();
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(detailCalls.length >= 1);
  assert.deepEqual([...detailCalls[0].eventTypes], ['04']);
  assert.equal(api.state.ageSummary.fifoMatchedSkus, 1);
  assert.match(document.querySelector('#lxtd-age-detail-anchor ~ .lxtd-table-wrap').textContent, /FIFO/);
  assert.match(document.querySelector('#lxtd-age-detail-anchor ~ .lxtd-table-wrap').textContent, /入库 11-10\(20\)/);
  document.querySelector('[data-act="open-fifo-drawer"]').click();
  assert.ok(document.querySelector('.lxtd-drawer'));
  assert.match(document.querySelector('.lxtd-drawer').textContent, /FBA999/);
  assert.match(document.querySelector('.lxtd-drawer').textContent, /FIFO 精确分段 vs 亚马逊原始分段核对/);
  await new Promise((r) => setTimeout(r, 30));
});

test('v0.5.1：无分类账权限时自动无缝切换至 FBA 货件接收批次核算 FIFO（无需额外开权限）', async (t) => {
  const indexed = Core.indexShipmentReceipts([
    {
      sid: 1, shipment_id: 'FBA-OLD', shipment_status: 'CLOSED', destination_fulfillment_center_id: 'YHM1',
      date_info: [{ status_name: 'RECEIVING', status_time: '2026-10-15 10:00' }],
      item_list: [{ msku: 'M1', quantity_received: 20 }],
    },
    {
      sid: 1, shipment_id: 'FBA-NEW', shipment_status: 'RECEIVING', destination_fulfillment_center_id: 'YYC4',
      date_info: [{ status_name: 'RECEIVING', status_time: '2026-12-05 08:00' }],
      item_list: [{ msku: 'M1', quantity_received: 30 }],
    },
    {
      sid: 1, shipment_id: 'FBA-CANCEL', shipment_status: 'CANCELLED',
      date_info: [{ status_name: 'RECEIVING', status_time: '2026-12-10 08:00' }],
      item_list: [{ msku: 'M1', quantity_received: 99 }],
    },
  ]);
  assert.equal(indexed.count, 2);
  const evs = Core.lookupReceiptEvents(indexed.index, '', '加拿大', 'M1', 1);
  const rf = Core.computeFifoFromReceipts(evs, 35, TODAY);
  assert.equal(rf.batchCount, 2);
  assert.equal(rf.oldestDate, '2026-10-15');
  assert.equal(rf.lots[0].ref, 'FBA-OLD');
  assert.equal(rf.lots[0].remQty, 5);
  assert.equal(rf.lots[1].ref, 'FBA-NEW');
  assert.equal(rf.lots[1].remQty, 30);

  // JSDOM end-to-end: detail/query returns 无权限 -> seamlessly falls back to showShipment_v2 -> 0 warning banner, full FIFO!
  const dom = new JSDOM('<div id="app"><div class="ak-operate-section"></div></div>', {
    url: 'https://erp.lingxing.com/erp/listing', runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  const shipCalls = [];
  document.querySelector('#app').__vue__ = {
    $options: { name: 'ScListing' },
    getParams: () => ({ sids: '1' }),
    $get: async () => ({ sellers: [{ sid: 1, name: 'Store-CA', country: '加拿大' }] }),
    $gwPost: async (path) => {
      if (path === '/cost/center/ods/detail/query') return { code: 0, msg: '暂无操作权限，请先开启权限' };
      return {
        code: 1,
        data: {
          total: 1,
          list: [{
            store_id: 1, seller_name: 'Store-CA', marketplace: '加拿大', msku: 'M1', asin: 'B0M1',
            open_date: '2026-10-01', on_sale_time: '2026-10-15', status: 1, fulfillment_channel_type: 'FBA',
            afn_fulfillable_quantity: 25, thirty_volume: 10, fourteen_volume: 5,
          }],
        },
      };
    },
    $post: async (path, payload) => {
      if (path === '/api/fba_shipment/showShipment_v2') {
        shipCalls.push(payload);
        return {
          code: 1,
          data: {
            total: 1,
            list: [{
              sid: 1, shipment_id: 'FBA-SHIP-1', shipment_status: 'CLOSED', destination_fulfillment_center_id: 'YHM1',
              date_info: [{ status_name: 'RECEIVING', status_time: '2026-11-03 22:00' }],
              item_list: [{ msku: 'M1', quantity_received: 30 }],
            }],
          },
        };
      }
      return {
        code: 1,
        data: {
          total: 1,
          list: [{
            sid: 1, seller_id: 'S1', seller_name: 'Store-CA', seller_sku: 'M1', asin: 'B0M1',
            afn_fulfillable_quantity: 25, inv_age_31_to_60_days: 25, inv_age_31_to_60_price: '500',
          }],
        },
      };
    },
  };
  window.eval(fs.readFileSync(require.resolve('../lingxing-listing-test-diagnosis.user.js'), 'utf8'));
  const api = window.__lxTestDiag;
  t.after(() => { api.teardown(); window.close(); });
  api.state.modalOpen = true;
  await api.runDiagnosis();
  document.querySelector('[data-act="tab"][data-val="inventory_age"]').click();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(shipCalls.length, 1);
  assert.equal(api.state.fifoReceiptSource, 'shipment');
  assert.equal(api.state.fifoBatchNotice, '');
  assert.equal(api.state.ageSummary.fifoMatchedSkus, 1);
  assert.equal(api.state.ageRows[0].fifoFromReceipts.oldestDate, '2026-11-03');
  document.querySelector('[data-act="open-fifo-drawer"]').click();
  assert.match(document.querySelector('.lxtd-drawer').textContent, /FBA-SHIP-1/);
  assert.match(document.querySelector('.lxtd-drawer').textContent, /已基于「FBA 货件接收记录」核算完成/);
});

test('v0.6.0：云端分类账上下文取自 cookie 并安全编码（base64url JSON）', () => {
  const ctx = Core.cloudContextFromCookieString('foo=1; authToken=abc123; zid=42; uid=157508; company_id=9; envKey=env-1');
  assert.equal(ctx.authToken, 'abc123');
  assert.equal(ctx.zid, '42');
  assert.equal(ctx.uid, '157508');
  assert.equal(ctx.companyId, '9');
  assert.equal(ctx.envKey, 'env-1');
  assert.equal(Core.cloudContextFromCookieString('foo=1'), null);
  assert.equal(Core.cloudContextFromCookieString(''), null);

  const encoded = Core.encodeCloudContext({ ...ctx, userName: '超级管理员' });
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  assert.equal(decoded.authToken, 'abc123');
  assert.equal(decoded.userName, '超级管理员');
});

test('v0.6.0：浏览器分类账无权限时改走广州云端只读桥（带登录态，仍按可见店铺清单）', async (t) => {
  const dom = new JSDOM('<div id="app"><div class="ak-operate-section"></div></div>', {
    url: 'https://erp.lingxing.com/erp/listing', runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  document.cookie = 'authToken=tok-v6; path=/';
  document.cookie = 'zid=42; path=/';
  document.cookie = 'uid=157508; path=/';
  document.cookie = 'company_id=157508; path=/';
  document.cookie = 'envKey=env-1; path=/';
  window.TextEncoder = TextEncoder;

  const cloudCalls = [];
  let detailCalls = 0;
  let summaryCalls = 0;
  window.fetch = async (url, opts) => {
    cloudCalls.push({ url: String(url), opts });
    const payload = JSON.parse(opts.body || '{}');
    if (String(url).endsWith('/v1/ledger/detail')) {
      detailCalls += 1;
      const records = detailCalls === 1 ? [{
        sellerId: 'S1', location: 'CA', msku: 'M1', date: '2026-11-10', quantity: 30,
        referenceId: 'FBA-CLOUD', fulfillmentCenter: 'YOW3',
      }] : [];
      return { ok: true, status: 200, json: async () => ({ ok: true, code: 1,
        data: { total: records.length, records } }) };
    }
    if (String(url).endsWith('/v1/ledger/summary')) {
      summaryCalls += 1;
      const records = summaryCalls === 1 ? [
        { date: '2026-11-10', startingWarehouseBalance: 0, endingWareHouseBalance: 30, receipts: 30 },
        { date: '2026-12-01', startingWarehouseBalance: 30, endingWareHouseBalance: 20, customerShipments: -10 },
      ] : [];
      return { ok: true, status: 200, json: async () => ({ ok: true, code: 1,
        data: { total: records.length, records } }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  document.querySelector('#app').__vue__ = {
    $options: { name: 'ScListing' },
    getParams: () => ({ sids: '1' }),
    $get: async () => ({ sellers: [{ sid: 1, name: 'Store-CA', country: '加拿大' }] }),
    $gwPost: async (path) => {
      if (path === '/cost/center/ods/detail/query' || path === '/cost/center/ods/summary/query') {
        return { code: 0, msg: '暂无操作权限，请先开启权限' };
      }
      return {
        code: 1,
        data: {
          total: 1,
          list: [{
            store_id: 1, seller_name: 'Store-CA', marketplace: '加拿大', msku: 'M1', asin: 'B0M1',
            open_date: '2026-09-01', on_sale_time: '2026-09-15', status: 1, fulfillment_channel_type: 'FBA',
            afn_fulfillable_quantity: 20, thirty_volume: 10, fourteen_volume: 5,
          }],
        },
      };
    },
    $post: async () => ({
      code: 1,
      data: {
        total: 1,
        list: [{
          sid: 1, seller_id: 'S1', seller_name: 'Store-CA', seller_sku: 'M1', asin: 'B0M1',
          afn_fulfillable_quantity: 20, inv_age_31_to_60_days: 20,
        }],
      },
    }),
  };
  window.eval(fs.readFileSync(require.resolve('../lingxing-listing-test-diagnosis.user.js'), 'utf8'));
  const api = window.__lxTestDiag;
  t.after(() => { api.teardown(); window.close(); });
  api.state.modalOpen = true;
  await api.runDiagnosis();
  document.querySelector('[data-act="tab"][data-val="inventory_age"]').click();
  await new Promise((r) => setTimeout(r, 120));

  assert.equal(api.state.fifoReceiptSource, 'ledger');
  assert.equal(api.state.fifoLedgerVia, 'cloud');
  assert.equal(api.state.ageSummary.fifoMatchedSkus, 1);
  assert.ok(cloudCalls.length >= 1);
  const firstDetail = cloudCalls.find((c) => c.url.endsWith('/v1/ledger/detail'));
  assert.equal(firstDetail.url, 'https://ledger.samforo.icu/v1/ledger/detail');
  const sentCtx = JSON.parse(Buffer.from(firstDetail.opts.headers['X-LX-Context'], 'base64url').toString('utf8'));
  assert.equal(sentCtx.authToken, 'tok-v6');
  assert.equal(sentCtx.uid, '157508');
  assert.equal(sentCtx.companyId, '157508');
  assert.equal(sentCtx.envKey, 'env-1');
  assert.deepEqual(JSON.parse(firstDetail.opts.body).locations, ['CA']);
  assert.equal(firstDetail.opts.credentials, 'omit');
  assert.match(api.state.fbaAgeFetchMeta, /云端分类账/);

  // 页面上直接展示两个指标的口径，区别于悬停提示
  const metricDefs = document.querySelector('[data-role="age-metric-defs"]');
  assert.ok(metricDefs);
  assert.match(metricDefs.textContent, /可售天数 = 当前 FBA 可售 ÷ 真实日均销量/);
  assert.match(metricDefs.textContent, /当前最老批次库龄 \+ 库龄总件数 ÷ 真实日均销量/);
  const selloutTip = document.querySelector('.lxtd-tip[title^="预计售罄库龄 ="]');
  assert.ok(selloutTip);
  assert.match(selloutTip.textContent, /售罄：/);

  // open drawer -> summary must use cloud too (no extra browser permission attempt), and show daily flow
  document.querySelector('[data-act="open-fifo-drawer"]').click();
  await new Promise((r) => setTimeout(r, 120));
  const fifo = api.state.fifoCache.get('1|M1');
  assert.ok(fifo);
  assert.equal(fifo.oldestDate, '2026-11-10');
  assert.ok(fifo.recentEvents.length >= 2);
  assert.ok(cloudCalls.some((c) => c.url.endsWith('/v1/ledger/summary')));
  const drawerText = document.querySelector('.lxtd-drawer').textContent;
  assert.match(drawerText, /FBA-CLOUD/);
  assert.match(drawerText, /云端/);
});

test('v0.6.1：重新诊断强制重拉授权店铺（店铺权限调整无需刷新整页）', async (t) => {
  const dom = new JSDOM('<div id="app"><div class="ak-operate-section"></div></div>', {
    url: 'https://erp.lingxing.com/erp/listing', runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  let sellers = [{ sid: 1, name: 'Store-CA', country: '加拿大' }];
  let sellerCalls = 0;
  document.querySelector('#app').__vue__ = {
    $options: { name: 'ScListing' },
    getParams: () => ({ sids: '1' }),
    $get: async (path) => {
      if (path === '/api/seller/getCountrySeller') {
        sellerCalls += 1;
        return { sellers };
      }
      return {};
    },
    $gwPost: async (path, payload) => {
      if (path === '/listing-api/api/product/showOnline') {
        return { code: 1, data: { total: 1, list: [{
          store_id: 1, seller_name: 'Store-CA', marketplace: '加拿大', msku: 'M1', asin: 'B0M1',
          open_date: '2026-10-01', on_sale_time: '2026-10-05', status: 1,
          fulfillment_channel_type: 'FBA', afn_fulfillable_quantity: 5,
        }] } };
      }
      return { code: 1, data: { total: 0, list: [] } };
    },
    $post: async () => ({ code: 1, data: { total: 0, list: [] } }),
  };
  window.eval(fs.readFileSync(require.resolve('../lingxing-listing-test-diagnosis.user.js'), 'utf8'));
  const api = window.__lxTestDiag;
  t.after(() => { api.teardown(); window.close(); });
  api.state.modalOpen = true;

  await api.runDiagnosis();
  assert.equal(sellerCalls, 1);
  assert.equal(api.state.sellerList.length, 1);

  // 领星里刚给这个子账号加了一家店（另一家店 sid=2）
  sellers = [{ sid: 1, name: 'Store-CA', country: '加拿大' },
             { sid: 2, name: 'Store-US', country: '美国' }];
  await api.runDiagnosis();
  assert.equal(sellerCalls, 2);
  assert.equal(api.state.sellerList.length, 2);
  assert.ok(api.state.sellerMap.has(2));

  // 再次点击重新诊断，同样能拿到最新列表（并不仅是首测）
  sellers = [{ sid: 2, name: 'Store-US', country: '美国' }];
  await api.runDiagnosis();
  assert.equal(sellerCalls, 3);
  assert.equal(api.state.sellerList.length, 1);
  assert.equal(api.state.sellerList[0].sid, 2);
});
