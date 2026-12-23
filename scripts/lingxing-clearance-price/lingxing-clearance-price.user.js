// ==UserScript==
// @name         领星 FBA 售价试算
// @namespace    crossborder-userscripts/lingxing-clearance-price
// @version      0.2.12
// @description  在领星 Listing 按实际在库成本试算 FBA 清货保本价、回款价和新品售价
// @author       Samforo
// @homepageURL  https://github.com/wrangler1024/crossborder-userscripts/tree/main/scripts/lingxing-clearance-price
// @supportURL   https://github.com/wrangler1024/crossborder-userscripts/issues
// @match        https://erp.lingxing.com/erp/*
// @run-at       document-idle
// @noframes
// @grant        none
// @sandbox      raw
// @updateURL    https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-clearance-price/lingxing-clearance-price.meta.js
// @downloadURL  https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-clearance-price/lingxing-clearance-price.user.js
// ==/UserScript==

(() => {
  'use strict';

  const STOCK_REPORT = '/cost/center/api/fba/detail/v2/queryV2';
  const FREIGHT_REPORT = '/api/module/fba/ShipmentReport/shipmentReport';
  const COST_STREAM = '/cost/center/valuation/detail';
  const COST_EXPAND = '/cost/center/valuation/detail/expand';
  const CALCULATE = '/api/tool_pricing/calculatePricing';
  const PRODUCTS = '/api/tool_pricing/products';
  const UNIT_PRICE = '/api/tool_pricing/transportUnitPriceByTemplate';
  const PAGE_SIZE = 50;
  const STOCK_COST_TOLERANCE_CNY = 0.02;
  const FREIGHT_DIFFERENCE_LIMIT_CNY = 0.10;
  const clearanceProfiles = [
    { name: 'FBA 一档清货保本价', cost: 'full', refund: 5, detail: '完整成本 · 退款预留 5%' },
    { name: 'FBA 二档清货保本价', cost: 'full', refund: 0, detail: '完整成本 · 退款预留 0%' },
    { name: 'FBA 一档清货回款价', cost: 'purchase', refund: 0, detail: '收回纯采购 · 退款预留 0%' },
    { name: 'FBA 二档清货回款价', cost: 'zero', refund: 5, detail: '净回款为 0 · 退款预留 5%' },
  ];
  const newProductProfiles = [
    { name: 'FBA一档新品售价', cost: 'full', ads: 15, refund: 3, margin: 25, detail: '广告 15% · 退款预留 3% · 毛利率 25%' },
    { name: 'FBA二档新品售价', cost: 'full', ads: 10, refund: 3, margin: 20, detail: '广告 10% · 退款预留 3% · 毛利率 20%' },
  ];
  const profileGroups = [['清货售价', clearanceProfiles], ['新品售价', newProductProfiles]];

  function number(value) {
    return value === '' || value == null ? NaN : Number(value);
  }

  function sameListing(row, target, skuField) {
    return Number(row.sid) === target.sid && row[skuField] === target.msku && row.fnsku === target.fnsku;
  }

  function sellableRows(stock, target) {
    const rows = stock.flatMap(row => row.childData ?? [row])
      .filter(row => sameListing(row, target, 'msku') && row.disposition === 'sellable' && number(row.endCount) > 0);
    if (!rows.length) throw new Error('FBA 库存报表没有对应的可售库存');
    return rows;
  }

  function stockBalance(stock, target) {
    const rows = sellableRows(stock, target);
    const totals = { count: 0, merchandise: 0, head: 0 };
    for (const row of rows) {
      const count = number(row.endCount);
      const merchandise = number(row.endPurchaseAmount) + number(row.endOtherAmount) + number(row.endTaxAmount);
      const head = number(row.endLogisticAmount);
      const total = number(row.endTotalAmount);
      if (!Number.isInteger(count) || ![merchandise, head, total].every(n => Number.isFinite(n) && n >= 0) ||
          merchandise <= 0 || Math.abs(total - merchandise - head) > STOCK_COST_TOLERANCE_CNY) {
        throw new Error('可售库存的采购、头程或其他成本缺失或不平衡');
      }
      totals.count += count;
      totals.merchandise += merchandise;
      totals.head += head;
    }
    return totals;
  }

  function recoveryCosts(stock, target, profile) {
    const rows = sellableRows(stock, target);
    const count = rows.reduce((sum, row) => sum + number(row.endCount), 0);
    if (!rows.every(row => Number.isInteger(number(row.endCount)))) throw new Error('FBA 可售件数无效');
    if (profile.cost === 'zero') return { count };
    const purchase = rows.map(row => number(row.endPurchaseAmount));
    if (!purchase.every(amount => Number.isFinite(amount) && amount > 0)) throw new Error('剩余可售库存的纯采购金额缺失');
    return { count, purchaseCny: purchase.reduce((sum, amount) => sum + amount, 0) / count };
  }

  function isActual(row) {
    // The report's code=CNY converts freight totals; tax_currency_value describes customs tax only.
    return row.cost_source === '实际费用' && row.logistics_cost_source === '实际费用' &&
      number(row.total_transport_cost) >= 0 &&
      Number.isInteger(number(row.num)) && number(row.num) > 0 && Boolean(row.shipment_sn);
  }

  function originShipment(row) {
    const ids = new Set(`${row.batchNumber ?? ''} ${row.costSource ?? ''}`.match(/\bSP[0-9][0-9A-Z-]*\b/g) ?? []);
    return ids.size === 1 ? [...ids][0] : '';
  }

  function lotsFromLedger(rows, expanded) {
    const bySerial = new Map(rows.map(row => [row.serialNumber, row]));
    const balances = new Map();
    const add = (shipment, delta) => balances.set(shipment, (balances.get(shipment) ?? 0) + delta);
    for (const row of rows) {
      const quantity = number(row.changeQuantity);
      if (!Number.isInteger(quantity)) throw new Error('成本计价流水缺少库存变动件数');
      if (!quantity) continue;
      const shipment = originShipment(row);
      if (shipment) {
        add(shipment, quantity);
        continue;
      }
      const children = expanded[row.serialNumber];
      if (quantity < 0 && children?.length && children.every(child => Number.isInteger(number(child.quantity)) && number(child.quantity) > 0) &&
          children.reduce((sum, child) => sum + number(child.quantity), 0) === -quantity) {
        for (const child of children) add(originShipment(bySerial.get(child.associatedStorageId) ?? {}), -number(child.quantity));
      } else add('', quantity);
    }
    if (balances.get('') || [...balances.values()].some(n => n < 0)) throw new Error('有剩余库存无法回溯到发货批次');
    return [...balances].filter(([, quantity]) => quantity > 0).map(([shipment, quantity]) => ({ shipment, quantity }));
  }

  function stockCosts(stock, freight, target, lots) {
    const { count, merchandise, head } = stockBalance(stock, target);
    const matching = freight.filter(row => sameListing(row, target, 'seller_sku'));
    if (!matching.length) throw new Error('没有匹配的头程分摊发货批次');
    const ids = lots ? lots.map(row => row.shipment) : [...new Set(matching.map(row => row.shipment_sn))];
    const relevant = matching.filter(row => ids.includes(row.shipment_sn));
    if (!relevant.length || ids.some(id => !relevant.some(row => row.shipment_sn === id)) || !relevant.every(isActual)) {
      throw new Error('剩余库存有批次缺少已经确认的实际人民币头程费用');
    }

    const group = ids.map(id => {
      const rows = relevant.filter(row => row.shipment_sn === id);
      const shipped = rows.reduce((sum, row) => sum + number(row.num), 0);
      const rate = rows.reduce((sum, row) => sum + number(row.total_transport_cost), 0) / shipped;
      return { id, shipped, rate };
    });
    const unitHead = head / count;
    const ascending = group.slice().sort((a, b) => a.rate - b.rate);
    const bound = batches => {
      let remaining = count;
      let amount = 0;
      for (const batch of batches) {
        const units = Math.min(remaining, batch.shipped);
        remaining -= units;
        amount += units * batch.rate;
      }
      return remaining ? NaN : amount / count;
    };
    const lower = bound(ascending);
    const upper = bound(ascending.reverse());
    if (!Number.isFinite(lower) || !Number.isFinite(upper)) throw new Error('可售库存件数与已核对的实际发货件数对不上');
    let freightDifferenceCny = Math.max(0, lower - unitHead, unitHead - upper);
    if (lots) {
      const weight = lots.reduce((sum, row) => sum + row.quantity, 0);
      if (weight !== count) throw new Error('剩余批次与库存报表的件数尚未同步');
      const expected = group.reduce((sum, row) => sum + row.rate * lots.find(lot => lot.shipment === row.id).quantity, 0);
      freightDifferenceCny = Math.max(freightDifferenceCny, Math.abs(expected / count - unitHead));
    }
    if (freightDifferenceCny > FREIGHT_DIFFERENCE_LIMIT_CNY + 1e-8) {
      throw new Error('可售库存的头程分摊与实际发货批次对不上，单件差额超过 ¥0.10');
    }
    return { merchandiseCny: merchandise / count, headCny: unitHead, count, shipments: ids, freightDifferenceCny };
  }

  function localDate(now, timeZone) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(now);
    return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
  }

  const reportZones = {
    US: 'America/Los_Angeles', CA: 'America/Toronto', MX: 'America/Mexico_City', BR: 'America/Sao_Paulo',
    UK: 'Europe/London', DE: 'Europe/Berlin', FR: 'Europe/Paris', IT: 'Europe/Rome', ES: 'Europe/Madrid',
    NL: 'Europe/Amsterdam', BE: 'Europe/Brussels', SE: 'Europe/Stockholm', PL: 'Europe/Warsaw', IE: 'Europe/Dublin',
    JP: 'Asia/Tokyo', IN: 'Asia/Kolkata', SG: 'Asia/Singapore', AU: 'Australia/Sydney', AE: 'Asia/Dubai', SA: 'Asia/Riyadh',
  };

  async function readPages(load, shape, description) {
    const rows = [];
    let first;
    for (let i = 0; i < 60; i++) {
      const res = await load(rows.length);
      const page = shape(res);
      if (Number(res?.code) !== 1 || !Array.isArray(page?.rows) || !Number.isInteger(number(page.total))) {
        throw new Error(`${description}不可用或返回不完整`);
      }
      if (!first) first = page;
      if (number(first.total) !== number(page.total)) throw new Error(`${description}更新中，请重新试算`);
      rows.push(...page.rows);
      if (rows.length === number(first.total)) return { ...first, rows };
      if (!page.rows.length || rows.length > number(first.total)) break;
    }
    throw new Error(`${description}分页未读全`);
  }

  async function readRemainingLots(app, target, stock) {
    if (!stock.start || !stock.end || stock.start.slice(0, 7) !== stock.end.slice(0, 7)) {
      throw new Error('库存报表缺少可用于核对的计价期间');
    }
    const month = stock.start.slice(0, 7);
    const taskId = `CC${month.replace('-', '')}${month.slice(-2)}`;
    const cost = await readPages(offset => app.$gwPost(COST_STREAM, {
      taskId, searchField: 'mSku', searchValue: target.msku, sids: [target.sid], whType: 1,
      dispositionTypeList: [2], inOutFbaType: [], documentStartDate: stock.start, documentEndDate: stock.end,
      dateLocalOrderFlag: 1, deleteSellerStatus: 0, offset, length: PAGE_SIZE,
    }), res => ({ rows: res.data?.page?.records, total: res.data?.page?.total, details: res.data?.detail }), 'FBA 成本计价流水');
    if (Number(cost.details?.valuationMethod) !== 1 || cost.details?.currencyType !== 'CNY') {
      throw new Error('混有预估费用的库存缺少可核对的人民币先进先出明细');
    }
    const rows = cost.rows.filter(row => row.mSku === target.msku);
    const debits = rows.filter(row => number(row.changeQuantity) < 0 && !originShipment(row) && row.isShowItem);
    const expanded = {};
    for (let i = 0; i < debits.length; i += PAGE_SIZE) {
      const serialVersionList = debits.slice(i, i + PAGE_SIZE).map(row => ({ serialNumber: row.serialNumber, version: row.version }));
      const response = await app.$gwPost(COST_EXPAND, { whType: 1, valuationMethod: 1, valuationMonth: month, serialVersionList });
      if (Number(response?.code) !== 1) throw new Error('FBA 出库批次拆分无法核对');
      Object.assign(expanded, response.data);
    }
    return lotsFromLedger(rows, expanded);
  }

  function readInventory(app, target, now) {
    const uid = app.$store?.state?.myInfo?.uid;
    if (!uid) throw new Error('领星登录信息不可用');
    const reportMonth = localDate(now, reportZones[target.market] ?? 'UTC').slice(0, 7);
    return readPages(offset => app.$gwPost(STOCK_REPORT, {
      dataType: 1, orderDataType: 0, offset, length: PAGE_SIZE,
      startDate: reportMonth, endDate: reportMonth, uid, wids: [], mids: [target.mid],
      dispositionType: 'all', search_value: target.msku, search_field: 'msku',
      hideZeroStorage: 1, mergeAsin: false, categoryIds: [], bid: [], senior_search_list: [], productType: [], listingUids: [],
    }), res => ({ rows: res.data?.rowData, total: res.data?.total, start: res.data?.startDate, end: res.data?.endDate }), 'FBA 库存报表');
  }

  async function readQuoteCosts(app, target, profile, now = new Date()) {
    if (profile.cost !== 'full') {
      const stock = await readInventory(app, target, now);
      return { ...recoveryCosts(stock.rows, target, profile), reportDate: stock.end, shipments: [] };
    }
    const [stock, freight] = await Promise.all([
      readInventory(app, target, now),
      readPages(offset => app.$get(FREIGHT_REPORT, {
        dimension: 'detail', sids: String(target.sid), search_field: 'seller_sku', search_value: target.msku,
        search_date_type: 'shipment_time', seniorSearchList: '[]', sort_field: 'shipment_time',
        sort_type: 'desc', offset, length: PAGE_SIZE, code: 'CNY',
      }), res => ({ rows: res.list, total: res.total }), '头程分摊明细'),
    ]);
    stockBalance(stock.rows, target);
    let lots;
    if (freight.rows.some(row => sameListing(row, target, 'seller_sku') && !isActual(row))) {
      lots = await readRemainingLots(app, target, stock);
    }
    return { ...stockCosts(stock.rows, freight.rows, target, lots), reportDate: stock.end };
  }

  function commissionPolicy(template, target) {
    if (target.market === 'CA' && target.productType === 'APPAREL_BELT' && target.categories?.includes('Clothing, Shoes & Accessories')) {
      return {
        label: '加拿大服装腰带费率',
        startingRate: 10,
        rate: price => Math.max(0.4, price * (price < 20 ? 0.10 : 0.17)) / price * 100,
      };
    }
    const configured = number(template.platform_rate);
    if (!Number.isFinite(configured) || configured <= 0 || configured >= 95) throw new Error('所选清货模板缺少有效平台费率');
    const preview = target.referralPreviewRate;
    const rate = preview > configured ? preview : configured;
    const label = preview > configured ? `Amazon 费用预览参考 ${rate}%` : `模板平台费率 ${rate}%`;
    return { label, startingRate: rate, rate: () => rate };
  }

  function pricePrecision(currency) {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
  }

  async function quote(get, original, template, costs, target, profile = clearanceProfiles[0]) {
    const fx = number(original.exchange_rate);
    if (!(fx > 0)) throw new Error('Listing 的站点试算汇率缺失');
    const hasSpec = ['product_length', 'product_width', 'product_height', 'product_weight'].every(field => number(original[field]) > 0);
    const fallbackFba = hasSpec ? '' : target.previewFba;
    if (!hasSpec && !(fallbackFba > 0 && target.currentPrice > 0)) throw new Error('商品规格及同币种 FBA 费用预览均缺失');
    const commission = commissionPolicy(template, target);
    const digits = pricePrecision(target.currency);
    const scale = 10 ** digits;
    const full = profile.cost === 'full';
    const recoverPurchase = profile.cost === 'purchase';
    const ads = profile.ads ?? 0;
    const marginGoal = profile.margin ?? 0;
    if (recoverPurchase && !(costs.purchaseCny > 0)) throw new Error('剩余可售库存的纯采购金额缺失');
    const recoveryGoal = recoverPurchase ? Math.ceil(costs.purchaseCny / fx * scale - 1e-7) / scale : 0;
    const base = {
      ...original, ...template, tpt_id: original.tpt_id, is_online: 1, trial_field_type: 1, profit_rate: marginGoal, refund_rate: profile.refund,
      cg_price: full ? costs.merchandiseCny.toFixed(2) : recoverPurchase ? costs.purchaseCny.toFixed(4) : '0.00',
      transport_costs: full ? (costs.headCny / fx).toFixed(4) : '0.00',
      transport_unit_price: '', is_use_logistics: 1, transport_scheme_id: '',
      transport_type: template.billing_type, ads_fee_type: 1, ads_fee_rate: ads, ads_fee: 0,
      tax_rate: 0, tax_amount: '', declared_value_rate: 0, fba_fee: fallbackFba,
      other_fee: Number(template.other_fee_type) === 2 ? template.other_fee : '',
    };
    // Apply the AU trial rate even when an existing ERP template supplies a different VAT rate.
    if (target.market === 'AU') base.vat_tax_rate = starterTaxes.AU;

    async function calculate(inputs) {
      const res = await get(CALCULATE, inputs);
      if (Number(res.code) !== 1 || number(res.data?.suggested_price) <= 0 ||
          !Number.isFinite(number(res.data?.suggested_price)) || !(number(res.data?.fba_fee) > 0)) {
        throw new Error('领星未返回有效的售价和 FBA 配送费');
      }
      return res.data;
    }

    const initial = await calculate({ ...base, platform_rate: commission.startingRate });
    let units = Math.max(1, Math.ceil(number(initial.suggested_price) * scale - 1e-7));
    let seedRate = commission.startingRate;
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = units / scale;
      if (!hasSpec && candidate > target.currentPrice) throw new Error('商品缺少规格，现价 FBA 费用预览无法用于更高售价');
      const rate = commission.rate(candidate);
      if (marginGoal > 0 && Math.abs(rate - seedRate) > 1e-7) {
        seedRate = rate;
        const revised = await calculate({ ...base, platform_rate: rate });
        const revisedUnits = Math.ceil(number(revised.suggested_price) * scale - 1e-7);
        if (revisedUnits > units) {
          units = revisedUnits;
          continue;
        }
      }
      const verified = await calculate({ ...base, platform_rate: rate, trial_field_type: 2, suggested_price: candidate.toFixed(digits) });
      const gross = number(verified.gross_profit);
      if (number(verified.suggested_price) !== candidate || !Number.isFinite(gross)) throw new Error('领星未确认该候选售价的利润');
      const verifiedMargin = number(verified.profit_rate);
      if (marginGoal > 0) {
        const includesPercent = (amount, rate) => Math.abs(number(amount) - candidate * rate / 100) < 0.51 / scale + 1e-7;
        if (!Number.isFinite(verifiedMargin) || !includesPercent(verified.ads_fee, ads) || !includesPercent(verified.refund_amount, profile.refund)) {
          throw new Error('领星未按新品档位复算广告、退款预留或毛利率');
        }
      }
      let net;
      if (!full) {
        const bookedPurchase = number(verified.local_cg_price);
        if (!Number.isFinite(bookedPurchase) || number(verified.transport_costs) !== 0 || (!recoverPurchase && bookedPurchase !== 0)) {
          throw new Error('领星未按回款档位复算采购及头程');
        }
        // In the recovery scenarios, gross is the amount remaining after the recovery target passed to the native calculator.
        net = Math.round((gross + bookedPurchase) * scale) / scale;
      }
      const shortfall = marginGoal > 0 ? (marginGoal - verifiedMargin) * candidate / 100 : full ? -gross : recoveryGoal - net;
      if (shortfall < 1e-7) {
        return { form: { ...base, ...verified, platform_rate: rate, trial_field_type: 1, profit_rate: marginGoal },
          feeSource: [commission.label, hasSpec ? '' : 'FBA 按当前价预览'].filter(Boolean).join(' · '),
          verifiedMargin: marginGoal > 0 ? verifiedMargin : undefined,
          recovery: full ? undefined : { net: net.toFixed(digits), goal: recoveryGoal.toFixed(digits) } };
      }
      units += Math.max(1, Math.ceil(shortfall * scale - 1e-7));
    }
    if (marginGoal > 0) throw new Error(`领星复算未达到 ${marginGoal}% 的目标毛利率`);
    throw new Error(full ? '领星复算未确认保本' : '领星复算未达到本档净回款目标');
  }

  async function waitForProduct(vm, sid, msku, current) {
    let retried = false;
    for (let attempt = 0; attempt < 360 && current(); attempt++) {
      const form = vm.trialForm;
      if (!vm.tableLoading && vm.selectedProduct && Number(form.sid) === sid && form.seller_sku === msku) return true;
      if (!retried && attempt >= 20 && !vm.tableLoading && typeof vm.handleCurrentChange === 'function') {
        retried = true;
        vm.handleCurrentChange(1);
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (current()) throw new Error('领星未加载该 Listing 的商品规格和试算资料');
    return false;
  }

  function matchesNativeMarket(market, nativeCountry, marketplace, translate) {
    if (!nativeCountry) return false;
    if (!marketplace) return true;
    if (marketplace === market || marketplace === nativeCountry) return true;
    return typeof translate === 'function' && nativeCountry === translate(`fba.${marketplace}`);
  }

  async function findListing(vm, sid, msku, current) {
    const parent = vm.$parent;
    let row;
    for (let attempt = 0; attempt < 80 && current(); attempt++) {
      const visible = [...(parent?.$el?.querySelectorAll('.vxe-table') ?? [])].filter(el => el.getClientRects().length)
        .flatMap(el => el.__vue__?.afterFullData ?? []);
      const matches = [...(parent?.tableData ?? []), ...visible]
        .filter(item => Number(item.sid ?? item.store_id) === sid && (item.seller_sku === msku || item.msku === msku));
      const distinct = [...new Map(matches.map(item => [item.id ?? item, item])).values()];
      if (distinct.length === 1) { [row] = distinct; break; }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (!current()) return null;
    if (!row) throw new Error('未唯一识别试算商品的店铺和 MSKU');
    const mid = Number(row.mid);
    const market = vm.trialForm.country_code;
    const currency = row.landed_price_currency_code || row.listing_price_currency_code;
    const marketplace = vm.ListingTrialData?.marketplace;
    const nativeCountry = vm.countryList?.[market];
    if (!(mid > 0) || !row.fnsku || !currency) throw new Error('Listing 缺少站点、FNSKU 或币种');
    if (vm.country_currency !== currency ||
        !matchesNativeMarket(market, nativeCountry, marketplace, typeof vm.$t === 'function' ? vm.$t.bind(vm) : null)) {
      throw new Error('该商城尚无与 Listing 一致的领星原生试算站点或币种');
    }
    const currentPrice = number(row.landed_price || row.price);
    const previewRate = number(String(row.estimated_referral_fee_rate ?? '').replace(/%$/, ''));
    const previewCurrencyMatches = row.referral_fee_currency_code === currency && Boolean(row.last_referral_fee_preview_report_time);
    const previewFba = row.report_fba_fee_currency_code === currency && previewCurrencyMatches ? number(row.report_fba_fee) : NaN;
    return { sid, mid, msku, fnsku: row.fnsku, market, currency, productType: row.amz_product_type, categories: row.seller_category,
      currentPrice, previewFba, referralPreviewRate: previewCurrencyMatches && previewRate > 0 && previewRate < 95 ? previewRate : NaN };
  }

  function isClearanceTemplate(template) {
    return typeof template?.template_name === 'string' && template.template_name.includes('清货') && template.template_name.includes('保本');
  }

  function isRateSourceOption(templates, optionId, optionText) {
    const compact = value => String(value ?? '').trim().replace(/\s+/g, ' ');
    const id = compact(optionId);
    const text = compact(optionText);
    return templates.some(template => (id && id === compact(template.tpt_id)) || (text && text === compact(template.template_name)));
  }

  // VAT rates for the fallback templates. AU also uses this rate in all plugin quotes.
  const starterTaxes = { CA: 0, US: 0, UK: 20, AU: 0, AE: 5 };

  function resultFingerprint(form) {
    return [form.trial_field_type, form.suggested_price, form.cg_price, form.transport_costs, form.fba_fee,
      form.platform_rate, form.refund_rate, form.ads_fee, form.storage_fee, form.exchange_rate]
      .map(value => number(value)).join('|');
  }

  // The ERP can reuse a Vue instance while replacing the drawer and its reactive form.
  // Keep unrelated native lookups working, but discard JS responses owned by an older form.
  const nativeGates = new WeakMap();
  function nativeGate(vm) {
    if (nativeGates.has(vm)) return nativeGates.get(vm);
    const gate = { owner: null, revision: 0 };
    const get = vm.$get;
    const calc = vm.calcPrice;
    const unit = vm.getUnitPrice;
    vm.$get = async function (path, data, ...args) {
      if (![CALCULATE, UNIT_PRICE, PRODUCTS].includes(path)) return get.call(this, path, data, ...args);
      const form = this.trialForm;
      const revision = gate.revision;
      const listing = this.ListingTrialData;
      if (gate.owner && path !== PRODUCTS) return { code: 0 };
      const result = await get.call(this, path, data, ...args);
      if (!this.dialogVisible || this.trialForm !== form || this.ListingTrialData !== listing ||
          (path !== PRODUCTS && gate.revision !== revision)) return { code: 0 };
      return result;
    };
    vm.calcPrice = (...args) => gate.owner ? undefined : calc.apply(vm, args);
    vm.getUnitPrice = (...args) => gate.owner ? undefined : unit.apply(vm, args);
    nativeGates.set(vm, gate);
    return gate;
  }

  function installClearanceStyles() {
    const id = 'lx-clearance-ui-style';
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent = `
      .lx-clearance-trial-status {
        box-sizing: border-box;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px 24px;
        position: relative;
        overflow: hidden;
        margin: 12px 0 16px;
        min-height: 90px;
        padding: 15px 18px;
        border: 1px solid #c8dcec;
        border-radius: 8px;
        background: #f3f9ff;
        color: #153456;
        font: 13px/1.5 system-ui, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        white-space: normal;
        overflow-wrap: anywhere;
        animation: lx-clearance-card-enter 180ms ease-out both;
      }
      .lx-clearance-main { flex: 1 1 150px; min-width: 0; }
      .lx-clearance-caption { color: #365a80; font-size: 13px; font-weight: 650; }
      .lx-clearance-heading { color: #153456; font-size: 17px; font-weight: 700; }
      .lx-clearance-price { display: flex; align-items: baseline; flex-wrap: wrap; gap: 7px; margin-top: 3px; }
      .lx-clearance-amount {
        color: #0758b4;
        font-size: 34px;
        font-weight: 760;
        font-variant-numeric: tabular-nums;
        letter-spacing: -0.025em;
        line-height: 1.1;
        animation: lx-clearance-card-enter 220ms ease-out both;
      }
      .lx-clearance-currency { color: #315a84; font-size: 14px; font-weight: 650; }
      .lx-clearance-details {
        flex: 2 1 250px;
        min-width: 0;
        padding-inline-start: 14px;
        border-inline-start: 1px solid #d5e4f2;
      }
      .lx-clearance-metrics {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
        gap: 4px 16px;
        margin: 0;
      }
      .lx-clearance-metric dt { color: #42607e; font-size: 12px; }
      .lx-clearance-metric dd { margin: 2px 0 0; color: #173d64; font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }
      .lx-clearance-note { margin: 3px 0 0; color: #40617f; font-size: 12.5px; }
      .lx-clearance-trial-status[data-state="blocked"] { border-color: #ebd2d1; background: #fff6f5; }
      .lx-clearance-trial-status[data-state="blocked"] .lx-clearance-heading { color: #911f29; }
      .lx-clearance-trial-status[data-state="blocked"] .lx-clearance-note { color: #733641; }
      .lx-clearance-trial-status[data-state="changed"] { border-color: #e3ddca; background: #fffbef; }
      .lx-clearance-trial-status[data-state="changed"] .lx-clearance-heading { color: #694909; }
      .lx-clearance-progress { position: absolute; inset: auto 0 0; height: 3px; overflow: hidden; background: #d9e9f9; }
      .lx-clearance-progress::after {
        content: '';
        display: block;
        width: 36%;
        height: 100%;
        background: linear-gradient(90deg, #80bbfa, #1268cf);
        animation: lx-clearance-scan 1.25s ease-in-out infinite;
      }
      @keyframes lx-clearance-scan { from { transform: translateX(-100%); } to { transform: translateX(380%); } }
      @keyframes lx-clearance-card-enter { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
      @media (prefers-reduced-motion: reduce) {
        .lx-clearance-trial-status, .lx-clearance-amount, .lx-clearance-progress::after { animation: none; }
      }
      .lx-clearance-template-selected { position: relative; }
      .lx-clearance-template-selected input.el-input__inner { color: transparent; }
      .lx-clearance-template-value {
        position: absolute; inset-inline: 8px 28px; top: 50%; transform: translateY(-50%);
        overflow: hidden; color: #0b1019; font-size: 12px; font-weight: 400; white-space: nowrap; text-overflow: ellipsis; pointer-events: none;
      }
      .el-select-dropdown li.el-select-dropdown__item[data-lx-clearance-rate-source] { display: none !important; }
      .lx-clearance-profiles-only > .el-scrollbar,
      .lx-clearance-profiles-only > .el-select-dropdown__empty { display: none; }
      .lx-clearance-profile-menu { padding: 4px 0; max-height: min(360px, 53vh); overflow: auto; overscroll-behavior: contain; }
      .lx-clearance-profile-group + .lx-clearance-profile-group,
      .lx-clearance-profile-family + .lx-clearance-profile-family { margin-top: 4px; border-top: 1px solid #ebeef5; }
      .lx-clearance-profile-source { padding: 4px 12px 2px; color: #606a77; font-size: 12px; font-weight: 400; line-height: 20px; white-space: normal; }
      .lx-clearance-template-label { display: block; color: #33363c; font-size: 12px; font-weight: 400; line-height: 20px; }
      .lx-clearance-template-detail { display: block; color: #626b78; font-size: 11px; line-height: 17px; }
      .lx-clearance-profile-action {
        box-sizing: border-box; display: block; width: 100%; padding: 4px 12px;
        border: 0; background: transparent; font: inherit; text-align: start; cursor: pointer;
      }
      .lx-clearance-profile-action:hover, .lx-clearance-profile-action:focus-visible { background: #f5f7fa; }
      .lx-clearance-profile-action[aria-pressed="true"] { background: #ecf2ff; }
      .lx-clearance-profile-action[aria-pressed="true"] .lx-clearance-template-label { color: #005bf5; }
      .lx-clearance-profile-action:focus-visible { outline: 1px solid #005bf5; outline-offset: -1px; }
    `;
    document.head.append(style);
  }

  function textElement(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function renderStatus(card, state, data) {
    card.dataset.state = state;
    card.title = data.title ?? '';
    const main = textElement('div', 'lx-clearance-main', '');
    if (state === 'ready') {
      const value = textElement('div', 'lx-clearance-price', '');
      value.append(textElement('strong', 'lx-clearance-amount', data.price), textElement('span', 'lx-clearance-currency', data.currency));
      main.append(textElement('div', 'lx-clearance-caption', data.label), value);
      const details = textElement('div', 'lx-clearance-details', '');
      const metrics = textElement('dl', 'lx-clearance-metrics', '');
      for (const [caption, amount] of data.metrics) {
        const metric = textElement('div', 'lx-clearance-metric', '');
        metric.append(textElement('dt', '', caption), textElement('dd', '', amount));
        metrics.append(metric);
      }
      details.append(metrics, textElement('p', 'lx-clearance-note', data.feeSource));
      card.replaceChildren(main, details);
      return;
    }
    main.append(textElement('div', 'lx-clearance-heading', data.heading));
    if (data.note) main.append(textElement('div', 'lx-clearance-note', data.note));
    card.replaceChildren(main);
    if (state === 'loading') {
      const bar = textElement('div', 'lx-clearance-progress', '');
      bar.setAttribute('aria-hidden', 'true');
      card.append(bar);
    }
  }

  function bindTemplateView(root, vm, run) {
    const label = [...root.querySelectorAll('label')].find(el => el.textContent.trim() === '试算模板');
    const field = label?.parentElement.querySelector('.el-select');
    const select = field?.__vue__;
    if (!select) return { setActive() {}, dispose() {} };
    const value = textElement('span', 'lx-clearance-template-value', '');
    const hidden = new Map();
    let menu;
    let optionObserver;
    let panel;
    let active;
    let scheduled = false;

    function setActive(profile, template) {
      active = profile ? { profile, template } : undefined;
      field.classList.toggle('lx-clearance-template-selected', Boolean(active));
      if (!active) { value.remove(); return; }
      value.setAttribute('aria-hidden', 'true');
      value.textContent = profile.name;
      value.title = profile.detail;
      if (!field.contains(value)) field.append(value);
    }

    function restoreOption(option, priorAria) {
      option.removeAttribute('data-lx-clearance-rate-source');
      if (priorAria === null) option.removeAttribute('aria-hidden');
      else option.setAttribute('aria-hidden', priorAria);
      hidden.delete(option);
    }

    function syncRateSourceOptions(configured) {
      if (!menu) return;
      const options = [...menu.querySelectorAll('li.el-select-dropdown__item')];
      const sources = new Set(options.filter(option => isRateSourceOption(configured, option.__vue__?.value,
        option.querySelector('.el-select-dropdown__label')?.textContent ?? option.textContent)));
      for (const [option, priorAria] of hidden) {
        if (!sources.has(option)) restoreOption(option, priorAria);
      }
      for (const option of sources) {
        if (!hidden.has(option)) hidden.set(option, option.getAttribute('aria-hidden'));
        option.setAttribute('data-lx-clearance-rate-source', '');
        option.setAttribute('aria-hidden', 'true');
      }
      menu.classList.toggle('lx-clearance-profiles-only', options.length === sources.size);
    }

    function clearOptions() {
      optionObserver?.disconnect();
      optionObserver = undefined;
      for (const [option, priorAria] of hidden) restoreOption(option, priorAria);
      menu?.classList.remove('lx-clearance-profiles-only');
      menu = undefined;
      panel?.remove();
      panel = undefined;
    }

    function onFieldKey(event) {
      if (!menu?.classList.contains('lx-clearance-profiles-only') || event.key !== 'ArrowDown' || !panel) return;
      event.preventDefault();
      event.stopPropagation();
      panel.querySelector('button')?.focus();
    }

    const refreshOption = () => {
      if (scheduled) return;
      scheduled = true;
      vm.$nextTick(() => {
        scheduled = false;
        clearOptions();
        if (!root.isConnected || !select.visible) return;
        const popper = select.popperElm;
        const market = vm.trialForm.country_code;
        const tax = starterTaxes[market];
        if (!popper || vm.selectLoading || Number(vm.trialForm.fulfillment_channel_type) !== 1) return;
        const configured = (vm.templateList ?? []).filter(isClearanceTemplate);
        if (!configured.length && tax == null) return;
        menu = popper;
        syncRateSourceOptions(configured);
        panel = textElement('div', 'lx-clearance-profile-menu', '');
        panel.setAttribute('role', 'group');
        panel.setAttribute('aria-label', 'FBA 售价试算模板');
        const templates = configured.length ? configured : [{ template_name: '本站清货预设', country_code: market, billing_type: 1,
          platform_rate: 15, vat_tax_rate: tax, other_fee_type: 1, other_fee_rate: 0 }];
        for (const template of templates) {
          const group = textElement('div', 'lx-clearance-profile-group', '');
          if (templates.length > 1) group.append(textElement('div', 'lx-clearance-profile-source', template.template_name));
          for (const [title, profiles] of profileGroups) {
            const family = textElement('div', 'lx-clearance-profile-family', '');
            family.append(textElement('div', 'lx-clearance-profile-source', title));
            for (const profile of profiles) {
              const button = textElement('button', 'lx-clearance-profile-action', '');
              button.type = 'button';
              button.setAttribute('aria-pressed', String(active?.profile === profile && active?.template.template_name === template.template_name));
              button.append(textElement('span', 'lx-clearance-template-label', profile.name),
                textElement('span', 'lx-clearance-template-detail', profile.detail));
              button.title = configured.length ? template.template_name : `本站销售税预设 ${tax}%，平台费率预设 15%`;
              button.addEventListener('click', () => {
                select.visible = false;
                run(template, profile);
              });
              family.append(button);
            }
            group.append(family);
          }
          panel.append(group);
        }
        panel.addEventListener('keydown', (event) => {
          const buttons = [...panel.querySelectorAll('button')];
          const index = buttons.indexOf(event.target);
          if (event.key === 'Escape') {
            select.visible = false;
            field.querySelector('input')?.focus();
          } else if (index >= 0 && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            buttons[(index + delta + buttons.length) % buttons.length]?.focus();
          } else return;
          event.preventDefault();
          event.stopPropagation();
        });
        menu.insertBefore(panel, menu.querySelector('.pop-footer'));
        // Element may replace native option nodes after fetch, filtering or reopening the popup.
        optionObserver = new MutationObserver(records => {
          if (records.some(record => !panel?.contains(record.target))) syncRateSourceOptions(configured);
        });
        optionObserver.observe(menu, { childList: true, characterData: true, subtree: true });
        select.updatePopper?.();
      });
    };
    const unwatch = vm.$watch(() => [select.visible, vm.selectLoading, vm.trialForm.country_code, vm.trialForm.fulfillment_channel_type,
      ...((vm.templateList ?? []).map(item => `${item.tpt_id}:${item.template_name}`))].join('|'), refreshOption);
    field.addEventListener('keydown', onFieldKey, true);
    if (select.visible) refreshOption();
    return { setActive, dispose() { unwatch(); field.removeEventListener('keydown', onFieldKey, true); clearOptions(); setActive(null); } };
  }

  function attach(root, vm) {
    installClearanceStyles();
    const gate = nativeGate(vm);
    let revision = 0;
    let status;
    let resultSignature;
    let owner;
    let templateView;
    let currentProfile;

    const signature = () => resultFingerprint(vm.trialForm);

    function show(state, data) {
      if (!status?.isConnected) {
        status = document.createElement('section');
        status.className = 'lx-clearance-trial-status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-atomic', 'true');
        const heading = root.querySelector('.basic-info .info-title');
        if (heading) heading.after(status);
        else root.prepend(status);
      }
      renderStatus(status, state, data);
    }

    const changed = () => show('changed', { heading: '试算参数已改动', note: `重新选择「${currentProfile.name}」即可复算。` });

    function onInput(event) {
      if (!resultSignature || !event.isTrusted || !event.target.matches('input, select, textarea')) return;
      resultSignature = undefined;
      changed();
    }
    root.addEventListener('input', onInput, true);
    root.addEventListener('change', onInput, true);

    async function run(template, profile = clearanceProfiles[0]) {
      const request = ++revision;
      resultSignature = undefined;
      const form = vm.trialForm;
      const id = form.tpt_id;
      if (!template || (template.country_code && template.country_code !== form.country_code) || Number(form.fulfillment_channel_type) !== 1) {
        currentProfile = undefined;
        templateView.setActive(null);
        status?.remove();
        status = undefined;
        return;
      }
      currentProfile = profile;
      templateView.setActive(profile, template);

      const token = {};
      owner = token;
      gate.owner = token;
      gate.revision++;
      // Native selection also schedules a quote using the template's placeholder freight.
      clearTimeout(vm.timer);
      const sid = Number(vm.ListingTrialData?.sid);
      const msku = vm.ListingTrialData?.seller_sku;
      const current = () => request === revision && root.isConnected && vm.dialogVisible &&
        String(vm.trialForm.tpt_id) === String(id) && Number(vm.trialForm.fulfillment_channel_type) === 1 &&
        Number(vm.ListingTrialData?.sid) === sid && vm.ListingTrialData?.seller_sku === msku;
      const full = profile.cost === 'full';
      const costNote = full ? '核对可售库存和实际头程' : profile.cost === 'purchase' ? '核对可售库存的纯采购成本' : '核对可售库存';
      show('loading', { heading: profile.margin ? '正在核对新品成本' : '正在核对清货库存', note: costNote });

      try {
        const app = document.querySelector('#app')?.__vue__;
        if (typeof app?.$gwPost !== 'function' || typeof app.$get !== 'function') throw new Error('领星页面接口尚未就绪');
        // Opening the calculator also runs a product request and schedules an initial quote.
        if (!await waitForProduct(vm, sid, msku, current)) return;
        clearTimeout(vm.timer);
        if (!current()) return;
        const startingSignature = signature();
        const target = await findListing(vm, sid, msku, current);
        if (!target) return;
        const costs = await readQuoteCosts(app, target, profile);
        if (!current()) return;
        const heading = profile.margin ? '正在复算新品售价' : full ? '正在复算保本价' : '正在复算回款价';
        const reserves = profile.ads ? `广告 ${profile.ads}% · 退款预留 ${profile.refund}%` : `退款预留 ${profile.refund}%`;
        show('loading', { heading, note: `核对配送费和佣金 · ${reserves}` });
        const answer = await quote(app.$get.bind(app), { ...vm.trialForm }, template, costs, target, profile);
        if (!current()) return;
        if (signature() !== startingSignature) {
          changed();
          return;
        }
        clearTimeout(vm.timer);
        Object.assign(vm.trialForm, answer.form);
        resultSignature = signature();
        const usesReportFreight = full && costs.freightDifferenceCny > STOCK_COST_TOLERANCE_CNY + 1e-8;
        const metrics = full ? [[usesReportFreight ? '报表头程' : '实际头程', `¥${costs.headCny.toFixed(2)}/件`], ['复算毛利润', `${answer.form.gross_profit} ${target.currency}`]] :
          [['预计单件净回款', `${answer.recovery.net} ${target.currency}`],
            [profile.cost === 'purchase' ? '纯采购回收目标' : '单件净回款目标', `${answer.recovery.goal} ${target.currency}`]];
        if (profile.margin) metrics.push(['复算毛利率', `${answer.verifiedMargin.toFixed(2)}%`]);
        show('ready', {
          label: profile.name,
          price: answer.form.suggested_price,
          currency: target.currency,
          metrics,
          feeSource: `${answer.feeSource} · ${reserves}${profile.margin ? ` · 目标毛利率 ${profile.margin}%` : ''}` +
            (usesReportFreight ? ` · 按库存报表头程，单件差额 ¥${costs.freightDifferenceCny.toFixed(2)}` : ''),
          title: [`FBA 可售 ${costs.count} 件`, costs.reportDate, ...costs.shipments].filter(Boolean).join(' · '),
        });
      } catch (error) {
        if (!current()) return;
        clearTimeout(vm.timer);
        Object.assign(vm.trialForm, { suggested_price: '', gross_profit: '', roi: '' });
        show('blocked', { heading: '暂未出价', note: error?.msg || error?.message || '领星取数失败' });
      } finally {
        if (gate.owner === token) gate.owner = null;
      }
    }

    templateView = bindTemplateView(root, vm, run);
    const stopTemplate = vm.$watch(() => vm.trialForm?.tpt_id, (id) => {
      const template = vm.templateList?.find(item => String(item.tpt_id) === String(id));
      run(isClearanceTemplate(template) ? template : null);
    });
    return () => {
      revision++;
      if (gate.owner === owner) gate.owner = null;
      gate.revision++;
      root.removeEventListener('input', onInput, true);
      root.removeEventListener('change', onInput, true);
      stopTemplate(); templateView.dispose(); status?.remove();
    };
  }

  function findListingTrialComponent(root) {
    // Vue can expose the dialog's transition wrapper on the root element.
    let vm = root.__vue__;
    while (vm && vm.$options?.name !== 'TrialAddPage') {
      vm = vm.$parent;
    }
    return vm?.beFrom === 'Listing' ? vm : undefined;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { clearanceProfiles, newProductProfiles, stockCosts, recoveryCosts, lotsFromLedger, commissionPolicy, quote, waitForProduct, matchesNativeMarket, isClearanceTemplate, isRateSourceOption, resultFingerprint, findListingTrialComponent };
    return;
  }

  if (globalThis.__lingxingClearanceTrial) return;
  globalThis.__lingxingClearanceTrial = true;
  const bindings = new Map();
  function connect() {
    for (const [vm, binding] of bindings) {
      if (binding.root.isConnected) continue;
      binding.stop();
      bindings.delete(vm);
    }
    if (location.pathname !== '/erp/listing') return;
    for (const root of document.querySelectorAll('.trial-root')) {
      const vm = findListingTrialComponent(root);
      if (!vm || bindings.get(vm)?.root === root) continue;
      bindings.get(vm)?.stop();
      bindings.set(vm, { root, stop: attach(root, vm) });
    }
  }

  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; connect(); });
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', connect, true);
  connect();
})();
