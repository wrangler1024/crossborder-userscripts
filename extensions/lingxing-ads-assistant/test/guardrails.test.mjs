import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRows,
  validateProduct,
  findSiblingAds,
  calculateBid,
  bidOptionsFor,
  buildPlan,
  AUTO_TYPES,
  SITES,
} from '../src/model.mjs';
import {initializePreview, togglePreviewHighBid, previewTargetBid} from '../src/preview.mjs';
import {previewSnapshot, restorePreview} from '../src/persistence.mjs';
import {creationCandidates, executionKey, incompleteChannelGroups, completedProductGroups} from '../src/execution.mjs';

const header = ['店铺', '主推MSKU', '主推ASIN', '广泛关键词', '扩展ASIN'];
const profileCA = {alias: '测试-CA', profile_id: '1234567890123456', country: 'CA', real_status: 1};
const profileUK = {alias: '测试-UK', profile_id: '2234567890123456', country: 'UK', real_status: 1};

function sampleRecord(site = '测试-CA') {
  return parseRows([header, [site, 'SKU-NEW-01', 'B000000001', 'door sign\nwood plaque', 'B000000002\nB000000003\nB000000004']])[0];
}

test('v0.9.9 高竞价默认按站点安全上限封顶，勾选放行高价后恢复原算并持久化往返保留', () => {
  const r = sampleRecord();
  const product = {msku: r.msku, asin: r.asin, stock: 20, status: '在售', parent: 'B0PARENT01', stockSource: 'test', existingAds: false, siblingAds: []};
  const suggestions = {
    auto: [
      {status: 'available', lower: 1.40}, // 1.40 * 0.90 = 1.26 -> capped to 0.65
      {status: 'available', lower: 0.60}, // 0.60 * 0.75 = 0.45
      {status: 'available', lower: 0.50}, // 0.50 * 0.90 = 0.45
      {status: 'available', lower: 0.40}, // 0.40 * 0.75 = 0.30
    ],
    keywords: [
      {status: 'available', lower: 1.20}, // 1.20 * 0.90 = 1.08 -> capped to 0.65
      {status: 'available', lower: 0.40}, // 0.40 * 0.90 = 0.36
    ],
    targets: [
      {status: 'available', lower: 1.00}, // 1.00 * 0.90 = 0.90 -> capped to 0.65
      {status: 'none'},
      {status: 'none'},
    ],
  };
  initializePreview(r, profileCA, product, suggestions, '2026-12-02-06:00:00');
  const autoTargets = r.plan.campaigns[0].groups[0].targets;
  const kwTargets = r.plan.campaigns[1].groups[0].targets;
  const ptTargets = r.plan.campaigns[2].groups[0].targets;

  assert.equal(autoTargets[0].bid, 0.65);
  assert.equal(autoTargets[0].uncappedBid, 1.26);
  assert.equal(autoTargets[0].capped, true);
  assert.equal(kwTargets[0].bid, 0.65);
  assert.equal(kwTargets[0].capped, true);
  assert.equal(ptTargets[0].bid, 0.65);
  assert.ok(r.plan.warnings.some(w => w.includes('有3个目标原算竞价超过本站安全上限')));

  // Explicitly allow high bid on AUTO CLOSE_MATCH and KW 'door sign'
  togglePreviewHighBid(r, 'auto', 'CLOSE_MATCH', true);
  togglePreviewHighBid(r, 'keywords', 'door sign', true);
  assert.equal(previewTargetBid(r, 'auto', 'CLOSE_MATCH').bid, 1.26);
  assert.equal(previewTargetBid(r, 'auto', 'CLOSE_MATCH').highBidAllowed, true);
  assert.equal(previewTargetBid(r, 'keywords', 'door sign').bid, 1.08);
  assert.equal(previewTargetBid(r, 'targets', 'B000000002').bid, 0.65);

  // Persistence roundtrip preserves highBidConfirmed
  const snap = previewSnapshot({fileName: 'test.xlsx', sheet: 'Sheet1', batchTime: '2026-12-02-06:00:00', active: 0, book: {SheetNames: ['Sheet1'], Sheets: {Sheet1: {'!ref': 'A1:E2'}}}, records: [r]});
  const restored = restorePreview(snap);
  assert.equal(previewTargetBid(restored.records[0], 'auto', 'CLOSE_MATCH').bid, 1.26);
  assert.equal(previewTargetBid(restored.records[0], 'keywords', 'door sign').bid, 1.08);
  assert.equal(previewTargetBid(restored.records[0], 'targets', 'B000000002').bid, 0.65);

  // Uncheck returns immediately to safe cap
  togglePreviewHighBid(restored.records[0], 'auto', 'CLOSE_MATCH', false);
  assert.equal(previewTargetBid(restored.records[0], 'auto', 'CLOSE_MATCH').bid, 0.65);
});

test('v0.9.9 AUTO 四类默认梯度：紧密/同类×90%，宽泛/关联×75%，无建议价备用梯度×85%', () => {
  const r = sampleRecord('测试-UK');
  const product = {msku: r.msku, asin: r.asin, stock: 15, status: '在售', parent: '', stockSource: 'test', existingAds: false, siblingAds: []};
  // Available quotes on UK (budget=2, maxBid=0.35)
  const planQuoted = buildPlan(r, profileUK, product, {
    auto: AUTO_TYPES.map(() => ({status: 'available', lower: 0.30})),
    keywords: [{status: 'available', lower: 0.30}, {status: 'available', lower: 0.60}], // 0.60*0.9=0.54 -> capped 0.35
    targets: [{status: 'none'}, {status: 'none'}, {status: 'none'}],
  }, '2026-12-02-06:00:00');
  const autoQuoted = planQuoted.campaigns[0].groups[0].targets;
  assert.deepEqual(autoQuoted.map(t => [t.type, t.bid]), [
    ['CLOSE_MATCH', 0.27],
    ['LOOSE_MATCH', 0.22],
    ['SUBSTITUTES', 0.27],
    ['COMPLEMENTS', 0.22],
  ]);
  assert.equal(planQuoted.campaigns[1].groups[0].targets[1].bid, SITES.UK.maxBid);

  // Fallback quotes on CA (budget=4 -> base 0.40, gradient 0.34)
  const rCA = sampleRecord('测试-CA');
  const planFb = buildPlan(rCA, profileCA, product, {
    auto: AUTO_TYPES.map(() => ({status: 'none'})),
    keywords: [{status: 'none'}, {status: 'none'}],
    targets: [{status: 'none'}, {status: 'none'}, {status: 'none'}],
  }, '2026-12-02-06:00:00');
  assert.deepEqual(planFb.campaigns[0].groups[0].targets.map(t => [t.type, t.bid]), [
    ['CLOSE_MATCH', 0.40],
    ['LOOSE_MATCH', 0.34],
    ['SUBSTITUTES', 0.40],
    ['COMPLEMENTS', 0.34],
  ]);
  assert.equal(calculateBid({status: 'none'}, 2, bidOptionsFor('UK', 'auto', 'LOOSE_MATCH')).bid, 0.17);
});

test('v0.9.9 同父体已有在投子体检测、已有广告提示与成本/本地SKU配对风险预警', () => {
  const r = sampleRecord();
  const erpProducts = [
    {
      profile_id: profileCA.profile_id,
      sku: 'SKU-NEW-01',
      asin: 'B000000001',
      parent_asin: 'B0PARENT01',
      sku_status: '1',
      afn_fulfillable_quantity: 18,
      is_ad: true,
      local_sku: '',
      cg_price: 0,
      title: 'Test Product',
    },
    {
      profile_id: profileCA.profile_id,
      sku: 'SKU-SIB-ACTIVE',
      asin: 'B000000088',
      parent_asin: 'B0PARENT01',
      sku_status: '1',
      afn_fulfillable_quantity: 25,
      is_ad: 1,
    },
    {
      profile_id: profileCA.profile_id,
      sku: 'SKU-SIB-IDLE',
      asin: 'B000000089',
      parent_asin: 'B0PARENT01',
      sku_status: '1',
      afn_fulfillable_quantity: 25,
      is_ad: false,
    },
  ];
  const product = validateProduct(r, profileCA, erpProducts);
  assert.equal(product.existingAds, true);
  assert.deepEqual(product.siblingAds, ['SKU-SIB-ACTIVE']);
  assert.equal(product.costKnown, true);
  assert.equal(product.localSku, '');
  assert.equal(product.cgPrice, 0);
  assert.deepEqual(findSiblingAds(erpProducts, profileCA.profile_id, 'B0PARENT01', 'SKU-NEW-01'), ['SKU-SIB-ACTIVE']);

  const plan = buildPlan(r, profileCA, product, {
    auto: AUTO_TYPES.map(() => ({status: 'none'})),
    keywords: [{status: 'none'}, {status: 'none'}],
    targets: [{status: 'none'}, {status: 'none'}, {status: 'none'}],
  }, '2026-12-02-06:00:00');
  assert.ok(plan.warnings.some(w => w.includes('已有广告记录')));
  assert.ok(plan.warnings.some(w => w.includes('SKU-SIB-ACTIVE') && w.includes('一父一主推')));
  assert.ok(plan.warnings.some(w => w.includes('未配对本地SKU或采购价')));
});

test('v0.9.9 创建窗口三渠道齐开完整性检查与已完成活动按品汇总', () => {
  const r = sampleRecord();
  const product = {msku: r.msku, asin: r.asin, stock: 20, status: '在售', parent: 'B0PARENT01', stockSource: 'test', existingAds: false, siblingAds: []};
  initializePreview(r, profileCA, product, {
    auto: AUTO_TYPES.map(() => ({status: 'none'})),
    keywords: [{status: 'none'}, {status: 'none'}],
    targets: [{status: 'none'}, {status: 'none'}, {status: 'none'}],
  }, '2026-12-02-06:00:00');
  const items = creationCandidates([r]);
  assert.equal(items.length, 3);
  const checks = items.map(item => ({key: executionKey(item), ok: true, item, stock: 20}));

  // Selecting only AUTO triggers incomplete channel warning with 2 missing keys
  const onlyAuto = new Set([executionKey(items[0])]);
  const alerts = incompleteChannelGroups(items, onlyAuto, checks, []);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].selectedCount, 1);
  assert.equal(alerts[0].totalCount, 3);
  assert.deepEqual(alerts[0].missingLabels, ['广泛关键词', '扩展ASIN']);

  // Applying one-click complete clears the alert
  alerts[0].missingKeys.forEach(k => onlyAuto.add(k));
  assert.deepEqual(incompleteChannelGroups(items, onlyAuto, checks, []), []);

  // Completed product groups aggregate all 3 finished campaigns for copy/enable
  const entries = items.map((item, idx) => ({
    key: executionKey(item),
    status: 'complete',
    campaignId: String(9000 + idx),
    item,
    payload: {groups: [{campaigns: [{state: 'paused'}]}]},
  }));
  const done = completedProductGroups(entries);
  assert.equal(done.length, 1);
  assert.equal(done[0].msku, 'SKU-NEW-01');
  assert.equal(done[0].campaigns.length, 3);
});
