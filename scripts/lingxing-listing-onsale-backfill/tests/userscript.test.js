'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SCRIPT_PATH = path.join(__dirname, '..', 'lingxing-listing-onsale-backfill.user.js');
const core = require(SCRIPT_PATH);

test('Userscript 元数据头、自动更新链接合规且仅调用 editOnSaleTimeAndRemark 直写接口', () => {
  const src = fs.readFileSync(SCRIPT_PATH, 'utf8');
  assert.match(src, /@name\s+领星 ERP Listing 开售时间回填助手/);
  assert.match(src, /@version\s+0\.2\.0\b/);
  assert.match(src, /@match\s+https:\/\/erp\.lingxing\.com\/erp\/\*/);
  assert.match(
    src,
    /@updateURL\s+https:\/\/raw\.githubusercontent\.com\/wrangler1024\/crossborder-userscripts\/main\/scripts\/lingxing-listing-onsale-backfill\/lingxing-listing-onsale-backfill\.user\.js/
  );
  assert.match(
    src,
    /@downloadURL\s+https:\/\/raw\.githubusercontent\.com\/wrangler1024\/crossborder-userscripts\/main\/scripts\/lingxing-listing-onsale-backfill\/lingxing-listing-onsale-backfill\.user\.js/
  );
  // 仅使用原生 editOnSaleTimeAndRemark 直写接口，且不直接调用上传导入接口
  assert.match(src, /\/listing-api\/api\/product\/editOnSaleTimeAndRemark/);
  assert.doesNotMatch(src, /importLocalInfo/);
});

test('正常 0→正 SELLABLE 转折判定 ready 并忽略 UNSELLABLE', () => {
  const listing = {
    sid: 12439, seller_id: 'AV72613B898RZ', seller_name: '絮然-CA-代圆', country: '加拿大', location: 'CA',
    msku: 'YD-DY-261005', asin: 'B0HLZ4P737', fnsku: 'X005CS968X',
    afn_fulfillable_quantity: 16, on_sale_time: '', open_date: '2026-10-04 21:07:43 PDT', first_order_time: '2026-11-13',
  };
  const ledger = [
    { date: '2026-11-04', disposition: '01', startingWarehouseBalance: 50, endingWareHouseBalance: 50, receipts: 0 },
    { date: '2026-11-03', disposition: '01', startingWarehouseBalance: 0, endingWareHouseBalance: 50, receipts: 50 },
    { date: '2026-11-02', disposition: '02', startingWarehouseBalance: 0, endingWareHouseBalance: 5, receipts: 5 },
  ];
  const res = core.evaluateListingCandidate(listing, ledger, { startDate: '2026-10-01', endDate: '2026-12-11' });
  assert.equal(res.status, 'ready');
  assert.equal(res.candidate_date, '2026-11-03');
  assert.equal(res.selected, true);
});

test('窗口首日期初已有库存 (>0) 必须拦截为 warn_window_clipped，绝不误用首日', () => {
  const listing = {
    sid: 12439, seller_name: '絮然-CA-代圆', country: '加拿大', msku: 'YD-DY-261005',
    afn_fulfillable_quantity: 16, on_sale_time: '', open_date: '2026-10-04', first_order_time: '2026-11-13',
  };
  const ledger = [
    { date: '2026-11-17', disposition: '01', startingWarehouseBalance: 49, endingWareHouseBalance: 48, receipts: 0 },
    { date: '2026-11-25', disposition: '01', startingWarehouseBalance: 0, endingWareHouseBalance: 20, receipts: 20 },
  ];
  const res = core.evaluateListingCandidate(listing, ledger, { startDate: '2026-11-17', endDate: '2026-12-11' });
  assert.equal(res.status, 'warn_window_clipped');
  assert.equal(res.candidate_date, '');
  assert.equal(res.selected, false);
});

test('断货后二次补货沿用首次 0→正 日期', () => {
  const listing = {
    sid: 12439, seller_name: '絮然-CA-代圆', country: '加拿大', msku: 'TEST-RESTOCK',
    afn_fulfillable_quantity: 20, on_sale_time: '', open_date: '2026-10-01', first_order_time: '2026-11-10',
  };
  const ledger = [
    { date: '2026-11-03', disposition: '01', startingWarehouseBalance: 0, endingWareHouseBalance: 10, receipts: 10 },
    { date: '2026-11-12', disposition: '01', startingWarehouseBalance: 1, endingWareHouseBalance: 0, receipts: 0 },
    { date: '2026-11-20', disposition: '01', startingWarehouseBalance: 0, endingWareHouseBalance: 25, receipts: 25 },
  ];
  const res = core.evaluateListingCandidate(listing, ledger, { startDate: '2026-10-01', endDate: '2026-12-11' });
  assert.equal(res.status, 'ready');
  assert.equal(res.candidate_date, '2026-11-03');
  assert.equal(res.selected, true);
});

test('已有开售时间默认跳过 (already_filled)', () => {
  const listing = {
    sid: 12439, seller_name: '絮然-CA-代圆', country: '加拿大', msku: 'YD-DY-261005',
    afn_fulfillable_quantity: 16, on_sale_time: '2026-11-03', open_date: '2026-10-04', first_order_time: '2026-11-13',
  };
  const ledger = [
    { date: '2026-11-03', disposition: '01', startingWarehouseBalance: 0, endingWareHouseBalance: 50, receipts: 50 },
  ];
  const res = core.evaluateListingCandidate(listing, ledger, { startDate: '2026-10-01', endDate: '2026-12-11' });
  assert.equal(res.status, 'already_filled');
  assert.equal(res.selected, false);
});

test('候选日期晚于首单时间标记 warn_after_first_order 且默认不勾选', () => {
  const listing = {
    sid: 12439, seller_name: '絮然-CA-代圆', country: '加拿大', msku: 'WARN-ORDER',
    afn_fulfillable_quantity: 5, on_sale_time: '', open_date: '2026-10-01', first_order_time: '2026-11-10',
  };
  const ledger = [
    { date: '2026-11-16', disposition: '01', startingWarehouseBalance: 0, endingWareHouseBalance: 20, receipts: 20 },
  ];
  const res = core.evaluateListingCandidate(listing, ledger, { startDate: '2026-10-01', endDate: '2026-12-11' });
  assert.equal(res.status, 'warn_after_first_order');
  assert.equal(res.candidate_date, '2026-11-16');
  assert.equal(res.selected, false);
});

test('当前可售 > 0 但分类账暂无记录标记 no_ledger_sync', () => {
  const listing = {
    sid: 12439, seller_name: '絮然-CA-代圆', country: '加拿大', msku: 'NEW-TODAY',
    afn_fulfillable_quantity: 8, on_sale_time: '', open_date: '2026-12-01', first_order_time: '',
  };
  const res = core.evaluateListingCandidate(listing, [], { startDate: '2026-11-28', endDate: '2026-12-11' });
  assert.equal(res.status, 'no_ledger_sync');
  assert.equal(res.selected, false);
});

test('站点代码标准化、自动窗口、85 天分片与领星错误对象解析', () => {
  assert.equal(core.normalizeLocationCode('UK', '英国'), 'GB');
  assert.equal(core.normalizeLocationCode('', '加拿大'), 'CA');
  assert.equal(
    core.computeAutoStartDate([
      { open_date: '2026-10-28 02:08:21 PDT' },
      { open_date: '2026-10-04 21:07:43 PDT' },
    ], '2026-12-11'),
    '2026-10-01'
  );
  const chunks = core.splitDateRange('2026-08-19', '2026-12-11', 85);
  assert.equal(chunks.length, 2);
  assert.deepEqual(chunks[0], { startDate: '2026-08-19', endDate: '2026-11-11' });
  assert.deepEqual(chunks[1], { startDate: '2026-11-12', endDate: '2026-12-11' });
  assert.equal(core.extractErrorMessage({ code: 0, msg: '时间区间超过阈值' }), '时间区间超过阈值');
});

test('planLedgerBatches 按店铺/站点分组并按刊登年代分批自动定窗', () => {
  const items = [
    { sid: 12439, seller_id: 'S1', location: 'CA', msku: 'NEW-1', open_date: '2026-11-10' },
    { sid: 12439, seller_id: 'S1', location: 'CA', msku: 'NEW-2', open_date: '2026-11-05' },
    { sid: 12439, seller_id: 'S1', location: 'CA', msku: 'OLD-1', open_date: '2026-05-01' },
    { sid: 11121, seller_id: 'S2', location: 'CA', msku: 'OTHER-1', open_date: '2026-10-15' },
  ];
  const batches = core.planLedgerBatches(items, { endDate: '2026-12-11', batchSize: 2 });
  assert.equal(batches.length, 3);
  assert.deepEqual(batches[0].mskus, ['NEW-1', 'NEW-2']);
  assert.equal(batches[0].startDate, '2026-11-02');
  assert.equal(batches[0].slices.length, 1);
  assert.deepEqual(batches[1].mskus, ['OLD-1']);
  assert.equal(batches[1].startDate, '2026-04-28');
  assert.equal(batches[1].slices.length, 3);
  assert.equal(batches[2].sellerId, 'S2');
});

test('跨页去重、uniqueMd5 去重与超 5000 条自动拆卷', () => {
  const deduped = core.dedupeListingsBySidMsku([
    { sid: 12439, msku: 'A' },
    { sid: 12439, msku: 'A' },
    { sid: 11121, msku: 'A' },
  ]);
  assert.equal(deduped.length, 2);

  const listing = { sid: 12439, msku: 'DUP-MD5', on_sale_time: '', open_date: '2026-10-01', afn_fulfillable_quantity: 10 };
  const ev = core.evaluateListingCandidate(listing, [
    { date: '2026-11-03', disposition: '01', startingWarehouseBalance: 0, endingWareHouseBalance: 20, receipts: 20, uniqueMd5: 'abc' },
    { date: '2026-11-03', disposition: '01', startingWarehouseBalance: 0, endingWareHouseBalance: 20, receipts: 20, uniqueMd5: 'abc' },
  ], { startDate: '2026-10-01', endDate: '2026-12-11' });
  assert.equal(ev.hit_row.end, 20);
  assert.equal(ev.hit_row.receipts, 20);

  const parts = core.splitExportBatches(Array.from({ length: 5003 }, (_, i) => ({ msku: `M${i}` })), 5000);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].length, 5000);
  assert.equal(parts[1].length, 3);
});

test('V357 XLSX 生成（去重、Excel 日期序列号、OOXML 结构完整）与 CSV 导出', () => {
  assert.equal(core.toExcelDateSerial('2026-11-03'), 46329);
  assert.equal(core.toExcelDateSerial('2026-11-16'), 46342);
  const built = core.buildLingxingLocalInfoXlsx([
    { msku: 'YD-DY-261005', seller_name: '絮然-CA-代圆', country: '加拿大', on_sale_date: '2026-11-03' },
    { msku: 'YD-DY-261005', seller_name: '絮然-CA-代圆', country: '加拿大', on_sale_date: '2026-11-04' },
    { msku: 'PFQ-DY-261028-00', seller_name: '絮然-CA-代圆', country: '加拿大', on_sale_date: '2026-11-16' },
  ]);
  assert.equal(built.exportedCount, 2);
  assert.equal(built.skippedDuplicates.length, 1);
  assert.equal(built.bytes[0], 0x50);
  assert.equal(built.bytes[1], 0x4b);
  const zipStr = Buffer.from(built.bytes).toString('utf8');
  assert.match(zipStr, /\*MSKU/);
  assert.match(zipStr, /\*店铺名称/);
  assert.match(zipStr, /\*国家/);
  assert.match(zipStr, /yyyy\/mm\/dd/);
  assert.match(zipStr, /<v>46329<\/v>/);

  const csv = core.buildEvidenceCsv([
    {
      msku: 'YD-DY-261005', asin: 'B0HLZ4P737', fnsku: 'X005CS968X',
      seller_name: '絮然-CA-代圆', country: '加拿大', fulfillment_channel_type: 'FBA',
      current_on_sale_time: '', fulfillable: 16, open_date: '2026-10-04', first_order_time: '2026-11-13',
      query_start_date: '2026-10-01', query_end_date: '2026-12-11',
      status: 'ready', candidate_date: '2026-11-03', edited_date: '2026-11-03', selected: true,
      earliest_row: { date: '2026-11-03', start: 0 }, hit_row: { receipts: 50, end: 50 },
      detail_events: [{ date: '2026-11-03', eventTypeDesc: 'Receipts', referenceId: 'FBA19V4QTDQN', fulfillmentCenter: 'YHM1', quantity: 50 }],
      reason: 'ok',
    },
  ]);
  assert.ok(csv.startsWith('\ufeff'));
  assert.match(csv, /YD-DY-261005/);
  assert.match(csv, /2026\/11\/03/);
  assert.match(csv, /FBA19V4QTDQN/);
});

test('planDirectWriteBatches 按日期分组分批、严格只含 on_sale_time/sid_msku 且默认拦截已有值', () => {
  const plan = core.planDirectWriteBatches([
    { sid: 12439, msku: 'A1', edited_date: '2026-11-23', current_on_sale_time: '' },
    { sid: 12439, msku: 'A2', edited_date: '2026-11-23', current_on_sale_time: '' },
    { sid: 12439, msku: 'A3', edited_date: '2026-11-23', current_on_sale_time: '' },
    { sid: 12439, msku: 'A1', edited_date: '2026-11-23', current_on_sale_time: '' }, // duplicate
    { sid: 12439, msku: 'B1', edited_date: '2026-11-16', current_on_sale_time: '' },
    { sid: 12439, msku: 'FILLED', edited_date: '2026-11-03', current_on_sale_time: '2026-11-01' }, // non-blank
  ], { batchSize: 2 });

  assert.equal(plan.totalItems, 4);
  assert.deepEqual(plan.distinctDates, ['2026-11-16', '2026-11-23']);
  assert.equal(plan.skippedDuplicates.length, 1);
  assert.equal(plan.skippedNonBlank.length, 1);
  assert.equal(plan.batches.length, 3);
  assert.deepEqual(plan.batches[0], {
    on_sale_time: '2026-11-16',
    sid_msku: [{ store_id: 12439, msku: 'B1' }],
  });
  assert.equal(plan.batches[1].on_sale_time, '2026-11-23');
  assert.equal(plan.batches[1].sid_msku.length, 2);
  assert.equal(plan.batches[2].sid_msku.length, 1);
  // 严格校验不包含 first_order_time 与 remark
  for (const b of plan.batches) {
    assert.deepEqual(Object.keys(b).sort(), ['on_sale_time', 'sid_msku']);
  }
});
