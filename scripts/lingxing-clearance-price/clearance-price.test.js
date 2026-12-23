const assert = require('node:assert/strict');
const test = require('node:test');
const { clearanceProfiles, newProductProfiles, stockCosts, recoveryCosts, lotsFromLedger, commissionPolicy, quote, waitForProduct, matchesNativeMarket, isClearanceTemplate, isRateSourceOption, resultFingerprint, findListingTrialComponent } = require('./lingxing-clearance-price.user.js');

test('locates the Listing calculator behind the dialog transition wrapper', () => {
  const trial = { $options: { name: 'TrialAddPage' }, beFrom: 'Listing' };
  const dialog = { $options: { name: 'ElDialog' }, $parent: trial };
  const transition = { $options: { name: 'transition' }, $parent: dialog };

  assert.equal(findListingTrialComponent({ __vue__: transition }), trial);
  assert.equal(findListingTrialComponent({ __vue__: trial }), trial);
  assert.equal(findListingTrialComponent({ __vue__: { ...trial, beFrom: 'Tool' } }), undefined);
  assert.equal(findListingTrialComponent({ __vue__: { $options: { name: 'ElDialog' } } }), undefined);
  assert.equal(findListingTrialComponent({}), undefined);
});

const target = { sid: 34, mid: 2, msku: 'BELT-01', fnsku: 'XTEST00001' };
const belt = { market: 'CA', currency: 'CAD', productType: 'APPAREL_BELT', categories: ['Clothing, Shoes & Accessories'] };
const balance = {
  sid: 34, msku: target.msku, fnsku: target.fnsku, disposition: 'sellable', endCount: 30,
  endPurchaseAmount: 37.5, endOtherAmount: 1.8, endTaxAmount: 0,
  endLogisticAmount: 119.76, endTotalAmount: 159.06,
};
const shipment = {
  sid: 34, seller_sku: target.msku, fnsku: target.fnsku, shipment_sn: 'SP1001', num: 50,
  tax_currency_value: 'CNY', cost_source: '实际费用', logistics_cost_source: '实际费用', total_transport_cost: 199.56,
};

test('uses only the matching store, FNSKU and sellable balance', () => {
  const costs = stockCosts([{
    childData: [balance, { ...balance, disposition: 'unsellable', endCount: 6 }, { ...balance, sid: 35 }],
  }], [shipment, { ...shipment, sid: 35 }], target);
  assert.equal(costs.count, 30);
  assert.equal(costs.merchandiseCny.toFixed(2), '1.31');
  assert.equal(costs.headCny.toFixed(3), '3.992');
});

test('blocks estimated freight, missing costs or a balance that disagrees with the shipment', () => {
  assert.throws(() => stockCosts([balance], [{ ...shipment, logistics_cost_source: '预估费用' }], target), /实际人民币头程费用/);
  assert.throws(() => stockCosts([{ ...balance, endTaxAmount: undefined }], [shipment], target), /不平衡/);
  assert.throws(() => stockCosts([balance], [{ ...shipment, total_transport_cost: 250 }], target), /对不上/);
});

test('weights remaining units instead of averaging shipment unit rates', () => {
  const first = { ...balance, endCount: 5, endLogisticAmount: 15, endPurchaseAmount: 5, endOtherAmount: 0, endTotalAmount: 20 };
  const second = { ...first, endCount: 15, endLogisticAmount: 75, endPurchaseAmount: 30, endTotalAmount: 105 };
  const freight = [{ ...shipment, num: 20, total_transport_cost: 60 }, { ...shipment, shipment_sn: 'SP1002', tax_currency_value: 'GBP', num: 20, total_transport_cost: 100 }];
  const costs = stockCosts([first, second], freight, target);
  assert.equal(costs.count, 20);
  assert.equal(costs.merchandiseCny, 1.75);
  assert.equal(costs.headCny, 4.5);
  assert.deepEqual(costs.shipments, ['SP1001', 'SP1002']);
});

test('uses inventory report freight for a small verified unit difference', () => {
  const report = { ...balance, endCount: 1, endPurchaseAmount: 4.6, endOtherAmount: 0.2,
    endLogisticAmount: 3.51, endTotalAmount: 8.31 };
  const actual = { ...shipment, num: 30, total_transport_cost: 103.61 };
  const inTransit = { ...shipment, shipment_sn: 'SP1002', num: 100, total_transport_cost: 477.23, logistics_cost_source: '预估费用' };
  const remaining = [{ shipment: 'SP1001', quantity: 1 }];
  const rest = stockCosts([report], [actual, inTransit], target, remaining);
  assert.equal(rest.headCny, 3.51);
  assert.equal(rest.freightDifferenceCny.toFixed(4), '0.0563');
  assert.deepEqual(rest.shipments, ['SP1001']);
  assert.throws(() => stockCosts([report], [actual, inTransit], target), /实际人民币头程费用/);
  assert.throws(() => stockCosts([report], [actual], target, [{ shipment: 'SP1001', quantity: 2 }]), /件数尚未同步/);
});

test('accepts the ten-cent freight boundary and blocks a larger unit difference', () => {
  const actual = { ...shipment, num: 1, total_transport_cost: 3.4 };
  const report = { ...balance, endCount: 1, endPurchaseAmount: 4.6, endOtherAmount: 0.2,
    endLogisticAmount: 3.5, endTotalAmount: 8.3 };
  assert.equal(stockCosts([report], [actual], target).headCny, 3.5);
  assert.throws(() => stockCosts([{ ...report, endLogisticAmount: 3.51, endTotalAmount: 8.31 }], [actual], target), /超过 ¥0.10/);
  assert.throws(() => stockCosts([{ ...report, endCount: 2 }], [actual], target), /实际发货件数/);
});

test('matches a split debit to source serials and excludes the fully consumed estimated shipment', () => {
  const ledger = [
    { serialNumber: 'A', changeQuantity: 30, batchNumber: 'SP1001' },
    { serialNumber: 'B', changeQuantity: 4, batchNumber: 'SP1002' },
    { serialNumber: 'C', changeQuantity: -4, batchNumber: 'SP1001,SP1002' },
  ];
  const batches = lotsFromLedger(ledger, { C: [{ associatedStorageId: 'B', quantity: 4 }] });
  assert.deepEqual(batches, [{ shipment: 'SP1001', quantity: 30 }]);
  const mixed = [shipment, { ...shipment, shipment_sn: 'SP1002', logistics_cost_source: '预估费用' }];
  assert.equal(stockCosts([balance], mixed, target, batches).headCny, 3.992);
  assert.throws(() => stockCosts([balance], mixed, target), /实际人民币头程费用/);
  assert.throws(() => lotsFromLedger(ledger, {}), /回溯/);
});

test('dispatches verified apparel bands and uses the current site template for other categories', () => {
  const rule = commissionPolicy({ platform_rate: 15 }, belt);
  assert.equal(rule.rate(2), 20);
  assert.equal(rule.rate(4), 10);
  assert.equal(rule.rate(19.99), 10);
  assert.equal(rule.rate(20), 17);
  assert.equal(commissionPolicy({ platform_rate: 12 }, { market: 'JP', productType: 'SPEAKER' }).rate(2600), 12);
  assert.equal(commissionPolicy({ platform_rate: 12 }, { market: 'JP', referralPreviewRate: 15 }).rate(2600), 15);
  assert.throws(() => commissionPolicy({}, { market: 'DE' }), /缺少有效平台费率/);
  assert.equal(isClearanceTemplate({ template_name: 'UK FBA 清货保本价' }), true);
  assert.equal(isClearanceTemplate({ template_name: '利润试算通用模板' }), false);
});

test('waits for product data when the template is selected immediately after opening', async () => {
  const vm = { trialForm: {}, tableLoading: true, selectedProduct: null };
  const ready = waitForProduct(vm, 34, target.msku, () => true);
  vm.trialForm = { sid: '34', seller_sku: target.msku };
  vm.selectedProduct = { seller_sku: target.msku };
  vm.tableLoading = false;
  assert.equal(await ready, true);
  assert.equal(await waitForProduct(vm, 34, target.msku, () => false), false);
});

test('normalizing native display decimals does not invalidate a verified quote', () => {
  const native = { trial_field_type: 1, suggested_price: '6.12', platform_rate: 10, transport_costs: '0.85' };
  assert.equal(resultFingerprint(native), resultFingerprint({ ...native, platform_rate: '10.00', transport_costs: 0.85 }));
  assert.notEqual(resultFingerprint(native), resultFingerprint({ ...native, platform_rate: '15.00' }));
});

const listing = { exchange_rate: '4.6815', product_length: 14, product_width: 5.8, product_height: 2, product_weight: 0.1 };

test('fills the actual costs, sets the sale-price mode and verifies that the final cent covers costs', async () => {
  const calls = [];
  const result = await quote(async (path, input) => {
    assert.equal(path, '/api/tool_pricing/calculatePricing');
    calls.push(input);
    return { code: 1, data: {
      suggested_price: input.suggested_price || '6.11', fba_fee: '4.07',
      gross_profit: input.suggested_price === '6.11' ? '-0.01' : '0.00',
    } };
  }, { ...listing, is_online: 2 }, { billing_type: 1, ads_fee_rate: 12, platform_rate: 15 }, { merchandiseCny: 1.31, headCny: 3.992 }, belt);

  assert.equal(calls.length, 3);
  assert.equal(calls[0].cg_price, '1.31');
  assert.equal(calls[0].transport_costs, '0.8527');
  assert.equal(calls[0].platform_rate, 10);
  assert.equal(calls[0].is_online, 1);
  assert.equal(calls[0].ads_fee_rate, 0);
  assert.equal(calls[0].refund_rate, 5);
  assert.deepEqual(calls.map(x => x.trial_field_type), [1, 2, 2]);
  assert.equal(result.form.trial_field_type, 1);
  assert.equal(result.form.suggested_price, '6.12');
  assert.equal(result.form.gross_profit, '0.00');
});

test('uses the same-listing FBA preview when weight is missing and blocks extrapolating it upward', async () => {
  const calls = [];
  const native = async (_, input) => {
    calls.push(input);
    return { code: 1, data: { suggested_price: '6.12', fba_fee: '4.07', gross_profit: '0.00' } };
  };
  const template = { platform_rate: 15 };
  const costs = { merchandiseCny: 1.31, headCny: 3.99 };
  const product = { market: 'CA', currency: 'CAD', currentPrice: 13.99, previewFba: 4.07 };
  const form = { ...listing, product_weight: 0 };
  const result = await quote(native, form, template, costs, product);
  assert.match(result.feeSource, /FBA 按当前价预览/);
  assert.equal(calls[0].fba_fee, 4.07);
  await assert.rejects(quote(native, form, template, costs, { ...product, currentPrice: 5 }), /无法用于更高售价/);
});

test('cash recovery uses pure purchase cost only and the zero target still works without historic costs', () => {
  const rows = [{ childData: [balance, { ...balance, disposition: 'unsellable', endPurchaseAmount: 100 }] }];
  assert.deepEqual(recoveryCosts(rows, target, clearanceProfiles[2]), { count: 30, purchaseCny: 1.25 });
  const unknown = [{ ...balance, endPurchaseAmount: undefined, endLogisticAmount: undefined }];
  assert.deepEqual(recoveryCosts(unknown, target, clearanceProfiles[3]), { count: 30 });
  assert.throws(() => recoveryCosts(unknown, target, clearanceProfiles[2]), /纯采购金额缺失/);
});

test('all four named tiers send their own refund reserve, purchase target and head freight', async () => {
  const cases = [
    ['FBA 一档清货保本价', 5, '1.31', '0.8527', '6.12', '0.28', undefined],
    ['FBA 二档清货保本价', 0, '1.31', '0.8527', '5.78', '0.28', undefined],
    ['FBA 一档清货回款价', 0, '1.2500', '0.00', '4.82', '0.27', { net: '0.27', goal: '0.27' }],
    ['FBA 二档清货回款价', 5, '0.00', '0.00', '4.79', '0.00', { net: '0.00', goal: '0.00' }],
  ];
  for (const [index, [name, refund, cg, freight, price, localCg, recovery]] of cases.entries()) {
    const profile = clearanceProfiles[index];
    assert.equal(profile.name, name);
    const result = await quote(async (_, input) => {
      assert.equal(input.refund_rate, refund);
      assert.equal(input.cg_price, cg);
      assert.equal(input.transport_costs, freight);
      assert.equal(input.tpt_id, '');
      return { code: 1, data: { suggested_price: price, fba_fee: '4.07', gross_profit: '0.00',
        transport_costs: index < 2 ? '0.85' : '0.00', local_cg_price: localCg } };
    }, { ...listing, tpt_id: '' }, { platform_rate: 15, tpt_id: 53 }, { merchandiseCny: 1.31, purchaseCny: 1.25, headCny: 3.992 }, belt, profile);
    assert.equal(result.form.suggested_price, price);
    assert.deepEqual(result.recovery, recovery);
  }
});

test('cash tier one rounds the purchase recovery threshold upward in the selling currency', async () => {
  const result = await quote(async (_, input) => {
    const price = input.trial_field_type === 1 ? '4.80' : input.suggested_price;
    return { code: 1, data: { suggested_price: price, fba_fee: '4.07', gross_profit: price === '4.80' ? '0.00' : '0.01',
      transport_costs: '0.00', local_cg_price: '0.26' } };
  }, listing, { platform_rate: 15 }, { purchaseCny: 1.23 }, belt, clearanceProfiles[2]);
  assert.equal(result.form.suggested_price, '4.81');
  assert.deepEqual(result.recovery, { net: '0.27', goal: '0.27' });
});

test('uses zero VAT for every AU profile even when the form or ERP template has VAT set', async () => {
  const costs = { merchandiseCny: 1.31, purchaseCny: 1.25, headCny: 3.992 };
  const cases = [
    { market: 'AU', currency: 'AUD', templateVat: {}, expectedVat: 0 },
    { market: 'AU', currency: 'AUD', templateVat: { vat_tax_rate: 10 }, expectedVat: 0 },
    { market: 'UK', currency: 'GBP', templateVat: { vat_tax_rate: 20 }, expectedVat: 20 },
  ];
  for (const { market, currency, templateVat, expectedVat } of cases) {
    for (const profile of [...clearanceProfiles, ...newProductProfiles]) {
      const calls = [];
      const result = await quote(async (_, input) => {
        calls.push(input.vat_tax_rate);
        return { code: 1, data: {
          suggested_price: '20.00', fba_fee: '4.00', gross_profit: '0.50',
          profit_rate: profile.margin ?? 0, local_cg_price: profile.cost === 'purchase' ? '0.27' : '0.00',
          transport_costs: input.transport_costs,
          ads_fee: (20 * input.ads_fee_rate / 100).toFixed(2),
          refund_amount: (20 * input.refund_rate / 100).toFixed(2),
        } };
      }, { ...listing, vat_tax_rate: 10 }, { platform_rate: 15, ...templateVat }, costs, { market, currency }, profile);
      assert.deepEqual(calls, [expectedVat, expectedVat], `${market} ${profile.name}`);
      assert.equal(result.form.vat_tax_rate, expectedVat);
    }
  }
});

test('new product profiles verify advertising and refund reserves and advance a cent if native rounding falls below target', async () => {
  const tiers = [
    ['FBA一档新品售价', 15, 25, '11.06', '11.07'],
    ['FBA二档新品售价', 10, 20, '9.12', '9.13'],
  ];
  for (const [index, [name, ads, goal, estimate, accepted]] of tiers.entries()) {
    const profile = newProductProfiles[index];
    assert.equal(profile.name, name);
    const seen = [];
    const result = await quote(async (_, request) => {
      assert.equal(request.ads_fee_type, 1);
      assert.equal(request.ads_fee_rate, ads);
      assert.equal(request.refund_rate, 3);
      assert.equal(request.profit_rate, goal);
      assert.equal(request.cg_price, '1.31');
      assert.equal(request.transport_costs, '0.8527');
      const price = request.trial_field_type === 1 ? estimate : request.suggested_price;
      seen.push(price);
      return { code: 1, data: { suggested_price: price, fba_fee: '4.07', gross_profit: '2.77',
        profit_rate: price === accepted ? goal + 0.02 : goal - 0.01,
        ads_fee: (Number(price) * ads / 100).toFixed(2), refund_amount: (Number(price) * 0.03).toFixed(2) } };
    }, listing, { platform_rate: 15 }, { merchandiseCny: 1.31, headCny: 3.992 }, belt, profile);
    assert.deepEqual(seen, [estimate, estimate, accepted]);
    assert.equal(result.form.suggested_price, accepted);
    assert.equal(result.form.profit_rate, goal);
    assert.equal(result.verifiedMargin, goal + 0.02);
  }
});

test('recognizes the historical rate-source option by ID or rendered name without hiding other templates', () => {
  const sources = [{ tpt_id: 53, template_name: 'CA FBA 清货保本价 头程按实填' }];
  assert.equal(isRateSourceOption(sources, '53', ''), true);
  assert.equal(isRateSourceOption(sources, undefined, '\n CA FBA 清货保本价   头程按实填 \n'), true);
  assert.equal(isRateSourceOption(sources, 2, '普通利润试算'), false);
  assert.equal(isRateSourceOption([], 53, sources[0].template_name), false);
});

test('matches native calculator markets whether ListingTrialData passes a site code or localized name', () => {
  const zhTranslate = key => ({ 'fba.阿联酋': '阿联酋', 'fba.加拿大': '加拿大', 'fba.波兰': '波兰' }[key] ?? key);
  const enTranslate = key => ({ 'fba.阿联酋': 'UAE', 'fba.加拿大': 'Canada', 'fba.波兰': 'Poland' }[key] ?? key);

  assert.equal(matchesNativeMarket('AE', '阿联酋', 'AE', zhTranslate), true);
  assert.equal(matchesNativeMarket('CA', '加拿大', 'CA', zhTranslate), true);
  assert.equal(matchesNativeMarket('AU', '澳洲', 'AU', zhTranslate), true);
  assert.equal(matchesNativeMarket('UK', '英国', 'UK', zhTranslate), true);
  assert.equal(matchesNativeMarket('AE', 'UAE', 'AE', enTranslate), true);
  assert.equal(matchesNativeMarket('AE', '阿联酋', '阿联酋', zhTranslate), true);
  assert.equal(matchesNativeMarket('AE', 'UAE', '阿联酋', enTranslate), true);
  assert.equal(matchesNativeMarket('AE', '阿联酋', '', zhTranslate), true);

  assert.equal(matchesNativeMarket('US', '美国', 'PL', zhTranslate), false);
  assert.equal(matchesNativeMarket('US', '美国', '波兰', zhTranslate), false);
  assert.equal(matchesNativeMarket('US', 'US', 'PL', null), false);
  assert.equal(matchesNativeMarket('PL', undefined, 'PL', zhTranslate), false);
});
