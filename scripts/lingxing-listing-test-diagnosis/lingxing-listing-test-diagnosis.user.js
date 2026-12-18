// ==UserScript==
// @name         领星 ERP Listing 测款诊断助手
// @namespace    https://github.com/wrangler1024/crossborder-userscripts
// @version      0.2.1
// @description  在领星「销售 → Listing」页面一键开展全量精铺测款诊断：基于开售时间、首单时间、真实日均销量、广告花费与可售/在途库存，输出同龄 7/14 天破零率、店铺横向对比、四象限与沉默款分级预警清单，并支持一键导出双 Sheet Excel 与 CSV（只读，范围以登录账号权限为准）。
// @author       Jeff / Samforo
// @match        https://erp.lingxing.com/erp/*
// @run-at       document-idle
// @grant        none
// @sandbox      raw
// @homepageURL  https://github.com/wrangler1024/crossborder-userscripts/tree/main/scripts/lingxing-listing-test-diagnosis
// @supportURL   https://github.com/wrangler1024/crossborder-userscripts/issues
// @downloadURL  https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-test-diagnosis/lingxing-listing-test-diagnosis.user.js
// @updateURL    https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-test-diagnosis/lingxing-listing-test-diagnosis.user.js
// ==/UserScript==

(function () {
  'use strict';

  const SCRIPT_VERSION = '0.2.1';
  const LISTING_PAGE_SIZE = 200;

  const DEFAULT_CONFIG = {
    warnDays: 7,
    decisionDays: 14,
    stopDays: 21,
    hotDailyVol: 0.5,
  };

  const CATEGORY_META = {
    hot_fast: { label: '高潜快破零', order: 1 },
    steady_order: { label: '正常动销', order: 2 },
    stalled_after_order: { label: '破零后熄火', order: 3 },
    silent_stop: { label: '沉默止损', order: 4 },
    silent_decision: { label: '沉默决策', order: 5 },
    silent_warn: { label: '沉默预警', order: 6 },
    cold_start: { label: '冷启动观察', order: 7 },
    no_stock_idle: { label: '无货待售', order: 8 },
    missing_onsale: { label: '待补开售时间', order: 9 },
    date_conflict: { label: '日期冲突', order: 10 },
    missing_first_order: { label: '首单日期待核', order: 11 },
  };

  // 只根据 Listing 的字段分组，不推断实际的分类账同步状态。
  const PENDING = {
    ordered: { label: '已破零待核', tone: 'silent_decision', advice: '已有首单，核对首次可售日期后再计算破零耗时' },
    stocked: { label: '有货待同步', tone: 'missing_onsale', advice: '已有可售库存，等待开售时间同步，持续缺失请复核' },
    inbound: { label: '在途待上架', tone: 'steady_order', advice: '当前无可售库存，跟进入仓及接收进度' },
    idle: { label: '无货待核', tone: 'no_stock_idle', advice: '暂无可售及在途库存，核对发货安排和历史库存' },
  };

  function pendingReason(row, hasOrder) {
    if (hasOrder) return 'ordered';
    if (row.sellable > 0) return 'stocked';
    if (row.inbound > 0) return 'inbound';
    return 'idle';
  }

  function firstOrderText(r) {
    if (r.dateAnomaly) return '已破零 · 日期待核';
    if (r.daysToFirstOrder != null) return r.daysToFirstOrder + ' 天';
    if (r.hasOrder && !r.first_order_date) return '已出单 · 首单日期待核';
    if (r.hasOrder) return '已破零 · 耗时待核';
    return r.on_sale_date ? '未破零' : '暂无首单';
  }

  // ==================== Pure Core (Node-testable) ====================

  function parseYMD(value, country = '') {
    const text = String(value || '').trim();
    const iso = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/);
    const local = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/);
    let y, m, d;
    if (iso) [, y, m, d] = iso;
    else if (local && /^(英国|澳洲|澳大利亚|GB|UK|AU|United Kingdom|Australia)$/i.test(country)) {
      [, d, m, y] = local;
    } else if (local && /^(美国|US|United States)$/i.test(country)) {
      [, m, d, y] = local;
    } else return '';
    const date = new Date(Date.UTC(+y, +m - 1, +d));
    if (date.getUTCFullYear() !== +y || date.getUTCMonth() + 1 !== +m || date.getUTCDate() !== +d) return '';
    return date.toISOString().slice(0, 10);
  }

  // 每条 MSKU 单独使用当前刊登日。历史首单不能当成这次刊登的首单或沉默款。
  function listingScope(rows, today) {
    let historical = 0;
    let unverified = 0;
    const included = rows.filter((r) => {
      if (!r.open_date || r.open_date > today) { unverified++; return false; }
      if ((r.first_order_date && r.first_order_date < r.open_date) ||
          (r.on_sale_date && r.on_sale_date < r.open_date)) {
        historical++;
        return false;
      }
      return true;
    });
    // 先按刊登日排除旧记录，再跨页去重，以免旧行遮住本次刊登。
    return { included: dedupeRowsBySidMsku(included), historical, unverified };
  }

  function todayYMD(now = new Date()) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function diffDays(startYmd, endYmd) {
    if (!startYmd || !endYmd) return null;
    const [y1, m1, d1] = startYmd.split('-').map(Number);
    const [y2, m2, d2] = endYmd.split('-').map(Number);
    const t1 = Date.UTC(y1, m1 - 1, d1);
    const t2 = Date.UTC(y2, m2 - 1, d2);
    return Math.round((t2 - t1) / 86400000);
  }

  function percentile(sortedNums, p) {
    if (!sortedNums || sortedNums.length === 0) return null;
    const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.floor((sortedNums.length - 1) * p)));
    return sortedNums[idx];
  }

  function extractOwnerFromStoreName(storeName) {
    const parts = String(storeName || '').split('-').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 3 && /^[\u4e00-\u9fff]{2,4}$/.test(parts[parts.length - 1])) {
      return parts[parts.length - 1];
    }
    return '';
  }

  function httpsUrl(value) {
    try {
      const url = new URL(String(value ?? '').trim());
      return url.protocol === 'https:' ? url.href : '';
    } catch {
      return '';
    }
  }

  function normalizeRow(raw, sellerMap) {
    const sid = Number(raw.store_id || raw.sid || 0);
    const sMeta = sellerMap && typeof sellerMap.get === 'function' ? sellerMap.get(sid) : null;
    const sellerName = String(raw.seller_name || (sMeta && sMeta.name) || raw.store_name || (sid ? `sid:${sid}` : '')).trim();
    const country = String(raw.marketplace || (sMeta && sMeta.country) || raw.country || '').trim();
    const msku = String(raw.msku || raw.seller_sku || '').trim();
    const asin = String(raw.asin || '').trim();
    const fc = String(raw.fulfillment_channel_type || '').trim();
    const isFba = fc.toUpperCase().includes('FBA') || fc === '2';
    const principal = String(raw.principal_realname || '').trim() || extractOwnerFromStoreName(sellerName);
    const inbound = Number(raw.afn_inbound_working_quantity || 0)
      + Number(raw.afn_inbound_shipped_quantity || 0)
      + Number(raw.afn_inbound_receiving_quantity || 0);
    return {
      sid,
      seller_name: sellerName,
      country,
      msku,
      asin,
      asin_url: httpsUrl(raw.asin_url),
      parent_asin: String(raw.parent_asin || '').trim(),
      local_sku: String(raw.local_sku || '').trim(),
      local_name: String(raw.local_name || raw.item_name || '').trim(),
      image: httpsUrl(raw.small_image_url),
      principal,
      status: Number(raw.status ?? 1),
      is_fba: isFba,
      fulfillment_channel_type: fc || (isFba ? 'FBA' : 'FBM'),
      on_sale_date: parseYMD(raw.on_sale_time, country),
      first_order_date: parseYMD(raw.first_order_time, country),
      open_date: parseYMD(raw.open_date, country) || parseYMD(raw.open_date_display, country),
      sellable: Number(raw.afn_fulfillable_quantity || 0),
      inbound,
      reserved: Number(raw.afn_reserved_quantity || 0),
      vol30: Number(raw.thirty_volume || 0),
      vol14: Number(raw.fourteen_volume || 0),
      vol7: Number(raw.total_volume || 0),
      volYesterday: Number(raw.yesterday_volume || 0),
      avg7: Number(raw.average_seven_volume || 0),
      avg14: Number(raw.average_fourteen_volume || 0),
      avg30: Number(raw.average_thirty_volume || 0),
      spend30: Number(raw.thirty_spend || 0),
      spend14: Number(raw.fourteen_spend || 0),
      amount30: Number(raw.thirty_amount || 0),
      price: Number(raw.listing_price || raw.price || 0),
      currency: String(raw.currency_symbol || raw.listing_price_currency_icon || '').trim(),
      reviews: Number(raw.reviews_num ?? raw.review_num ?? 0),
      stars: Number(raw.stars ?? raw.last_star ?? 0),
    };
  }

  function dedupeRowsBySidMsku(rows) {
    const map = new Map();
    for (const r of rows) {
      const k = `${r.sid}|${r.msku}`;
      if (!map.has(k)) map.set(k, r);
    }
    return [...map.values()];
  }

  function diagnoseRow(row, today, cfg = DEFAULT_CONFIG) {
    const warnDays = Math.max(1, Number(cfg.warnDays || DEFAULT_CONFIG.warnDays));
    const decisionDays = Math.max(warnDays, Number(cfg.decisionDays || DEFAULT_CONFIG.decisionDays));
    const stopDays = Math.max(decisionDays, Number(cfg.stopDays || DEFAULT_CONFIG.stopDays));
    const hotDailyVol = Math.max(0.1, Number(cfg.hotDailyVol ?? DEFAULT_CONFIG.hotDailyVol));

    const cur = row.currency || '';
    const spend30Txt = row.spend30 > 0 ? `${cur}${row.spend30.toFixed(1)}` : '0';
    const hasRecentSales = [row.volYesterday, row.vol7, row.vol14, row.vol30].some((volume) => volume > 0);
    const hasOrder = Boolean(row.first_order_date) || hasRecentSales;

    if (!row.on_sale_date) {
      const reason = pendingReason(row, hasOrder);
      const pending = PENDING[reason];
      return {
        ...row,
        ageDays: null,
        prepDays: null,
        daysToFirstOrder: null,
        hasOrder,
        dateAnomaly: false,
        dailyVelocity: Number((row.avg30 || row.avg14 || 0).toFixed(2)),
        dos: null,
        isOos: false,
        category: 'missing_onsale',
        pendingReason: reason,
        categoryLabel: pending.label,
        advice: hasOrder && !row.first_order_date ? '近期已有销量，请核对首次可售日期和首单日期' : pending.advice,
      };
    }

    const rawAge = diffDays(row.on_sale_date, today);
    const ageDays = Math.max(1, (rawAge == null ? 1 : rawAge + 1));
    const rawPrep = row.open_date ? diffDays(row.open_date, row.on_sale_date) : null;
    const prepDays = (rawPrep !== null && rawPrep >= 0 && rawPrep <= 365) ? rawPrep : null;

    const rawD2fo = row.first_order_date ? diffDays(row.on_sale_date, row.first_order_date) : null;
    const dateAnomaly = rawD2fo !== null && rawD2fo < 0;
    const daysToFirstOrder = dateAnomaly ? null : rawD2fo;

    // 真实日均销量：开售不足30天按实际开售天数归一化，满30天按30天计算
    const denomDays = Math.min(30, ageDays);
    const volBasis = Math.max(row.vol30, row.vol14, 0);
    const dailyVelocity = Number((volBasis / denomDays).toFixed(2));
    const dos = dailyVelocity > 0 ? Math.round(row.sellable / dailyVelocity) : null;
    const isOos = row.sellable <= 0 && hasOrder;

    let category = 'cold_start';
    let advice = '';

    if (dateAnomaly) {
      category = 'date_conflict';
      advice = '首单早于开售，请核对两项日期，暂不计算破零耗时';
    } else if (!hasOrder) {
      if (row.sellable <= 0) {
        category = 'no_stock_idle';
        advice = row.inbound > 0
          ? `当前无可售库存（在途 ${row.inbound} 件），待入仓可售后观察`
          : '当前无库存且无首单，核查是否断货或已放弃';
      } else if (ageDays >= stopDays) {
        category = 'silent_stop';
        advice = row.spend30 > 0
          ? `满 ${ageDays} 天 0 单且已烧广告 ${spend30Txt}：建议止损清仓或大幅改价换图`
          : `满 ${ageDays} 天 0 单且近 30 天广告花费为 0，核查曝光后决定是否补投或止损`;
      } else if (ageDays >= decisionDays) {
        category = 'silent_decision';
        advice = row.spend30 > 0
          ? `满 ${ageDays} 天 0 单（广告已花 ${spend30Txt}）：重点查主图/定价/Buy Box/否定词`
          : `满 ${ageDays} 天 0 单且近 30 天广告花费为 0，核查广告状态与自然流量`;
      } else if (ageDays >= warnDays) {
        category = 'silent_warn';
        advice = row.spend30 > 0
          ? `开售 ${ageDays} 天未破零（已投广告 ${spend30Txt}）：检查点击率与价格竞争力`
          : `开售 ${ageDays} 天未破零（0 广告）：建议开低预算自动广告破零`;
      } else {
        category = 'cold_start';
        advice = `刚开售 ${ageDays} 天（冷启动观察期），正常监测曝光与点击`;
      }
    } else if (!row.first_order_date) {
      category = 'missing_first_order';
      advice = '近期已有销量，请按店铺和 MSKU 核对最早有效订单';
    } else if (row.vol14 === 0 && ageDays >= decisionDays) {
      category = 'stalled_after_order';
      if (row.sellable <= 0) {
        advice = `曾出单但已断货（在途 ${row.inbound} 件），抓紧跟进补货上架`;
      } else {
        const revNote = row.reviews > 0 ? `${row.stars}★/${row.reviews}评` : '0评';
        advice = `曾破零但近 14 天 0 单（可售 ${row.sellable} 件，${revNote}）：排查差评/跟卖/广告停投`;
      }
    } else if (daysToFirstOrder <= warnDays && (dailyVelocity >= hotDailyVol || row.vol14 >= Math.max(3, Math.ceil(hotDailyVol * 7)))) {
      category = 'hot_fast';
      if (isOos) {
        advice = `高潜快破零（${daysToFirstOrder} 天破零）但已断货（在途 ${row.inbound}），紧急补货！`;
      } else if (dos !== null && dos < 21) {
        advice = `日均 ${dailyVelocity} 单，可售仅撑 ${dos} 天（在途 ${row.inbound}），建议立即补货放大`;
      } else {
        advice = `破零快（${daysToFirstOrder} 天）且动销稳（日均 ${dailyVelocity} 单），可加码预算放大`;
      }
    } else {
      category = 'steady_order';
      if (isOos) {
        advice = `已断货（在途 ${row.inbound} 件），跟进入仓恢复动销`;
      } else if (daysToFirstOrder > decisionDays) {
        advice = `慢破零（${daysToFirstOrder} 天出首单，日均 ${dailyVelocity} 单），关注转化与广告 ROI`;
      } else {
        advice = `已破零正常动销（${daysToFirstOrder} 天破零，日均 ${dailyVelocity} 单），持续优化`;
      }
    }

    return {
      ...row,
      ageDays,
      prepDays,
      daysToFirstOrder,
      hasOrder,
      dateAnomaly,
      dailyVelocity,
      dos,
      isOos,
      category,
      categoryLabel: CATEGORY_META[category].label,
      advice,
    };
  }

  function summarizeDiagnosis(diagnosedRows, cfg = DEFAULT_CONFIG) {
    const warnDays = Math.max(1, Number(cfg.warnDays || DEFAULT_CONFIG.warnDays));
    const decisionDays = Math.max(warnDays, Number(cfg.decisionDays || DEFAULT_CONFIG.decisionDays));
    const stopDays = Math.max(decisionDays, Number(cfg.stopDays || DEFAULT_CONFIG.stopDays));

    const withOnSale = diagnosedRows.filter((r) => Boolean(r.on_sale_date));
    const missingOnSale = diagnosedRows.length - withOnSale.length;
    const pendingCounts = Object.fromEntries(Object.keys(PENDING).map((key) => [key, 0]));
    for (const r of diagnosedRows) {
      if (r.pendingReason) pendingCounts[r.pendingReason]++;
    }
    const ordered = withOnSale.filter((r) => r.hasOrder);
    const d2foList = ordered.map((r) => r.daysToFirstOrder).filter((x) => x !== null).sort((a, b) => a - b);
    const ageList = withOnSale.map((r) => r.ageDays).filter((x) => x !== null).sort((a, b) => a - b);
    const prepList = withOnSale.map((r) => r.prepDays).filter((x) => x !== null).sort((a, b) => a - b);

    // 同龄队列破零率（Cohort-fair）
    const canMeasureCohort = (r) => !r.hasOrder || r.daysToFirstOrder !== null;
    const cohort7Base = withOnSale.filter((r) => canMeasureCohort(r) && r.ageDays >= warnDays);
    const cohort7Hit = cohort7Base.filter((r) => r.hasOrder && r.daysToFirstOrder <= warnDays);
    const cohort14Base = withOnSale.filter((r) => canMeasureCohort(r) && r.ageDays >= decisionDays);
    const cohort14Hit = cohort14Base.filter((r) => r.hasOrder && r.daysToFirstOrder <= decisionDays);

    const silentWarnPlus = withOnSale.filter((r) => !r.hasOrder && r.sellable > 0 && r.ageDays >= warnDays).length;
    const silentDecisionPlus = withOnSale.filter((r) => !r.hasOrder && r.sellable > 0 && r.ageDays >= decisionDays).length;
    const silentStopPlus = withOnSale.filter((r) => !r.hasOrder && r.sellable > 0 && r.ageDays >= stopDays).length;

    const catCounts = {};
    for (const k of Object.keys(CATEGORY_META)) catCounts[k] = 0;
    for (const r of diagnosedRows) catCounts[r.category] = (catCounts[r.category] || 0) + 1;

    const d2foBuckets = [
      { key: '0', label: '0天 (当日)', count: 0 },
      { key: '1-3', label: '1–3 天', count: 0 },
      { key: '4-7', label: '4–7 天', count: 0 },
      { key: '8-14', label: '8–14 天', count: 0 },
      { key: '15+', label: '15 天+', count: 0 },
    ];
    for (const d of d2foList) {
      if (d === 0) d2foBuckets[0].count++;
      else if (d <= 3) d2foBuckets[1].count++;
      else if (d <= 7) d2foBuckets[2].count++;
      else if (d <= 14) d2foBuckets[3].count++;
      else d2foBuckets[4].count++;
    }

    // Store breakdown
    const byStore = new Map();
    for (const r of diagnosedRows) {
      const k = `${r.sid}|${r.seller_name}`;
      if (!byStore.has(k)) {
        byStore.set(k, {
          sid: r.sid,
          storeName: r.seller_name,
          country: r.country,
          total: 0,
          withOnSale: 0,
          missingOnSale: 0,
          ordered: 0,
          c7Base: 0,
          c7Hit: 0,
          c14Base: 0,
          c14Hit: 0,
          d2fo: [],
          ages: [],
          preps: [],
          silentWarn: 0,
          silentDecision: 0,
          silentStop: 0,
          hotFast: 0,
          stalled: 0,
          oos: 0,
          vol30Sum: 0,
          velSum: 0,
          spend30Sum: 0,
        });
      }
      const st = byStore.get(k);
      st.total++;
      if (!r.on_sale_date) {
        st.missingOnSale++;
        continue;
      }
      st.withOnSale++;
      st.ages.push(r.ageDays);
      if (r.prepDays !== null) st.preps.push(r.prepDays);
      st.vol30Sum += r.vol30;
      st.velSum += r.dailyVelocity;
      st.spend30Sum += r.spend30;
      if (r.isOos) st.oos++;
      if (canMeasureCohort(r) && r.ageDays >= warnDays) {
        st.c7Base++;
        if (r.hasOrder && r.daysToFirstOrder <= warnDays) st.c7Hit++;
      }
      if (canMeasureCohort(r) && r.ageDays >= decisionDays) {
        st.c14Base++;
        if (r.hasOrder && r.daysToFirstOrder <= decisionDays) st.c14Hit++;
      }
      if (r.hasOrder) {
        st.ordered++;
        if (r.daysToFirstOrder !== null) st.d2fo.push(r.daysToFirstOrder);
      } else if (r.sellable > 0) {
        if (r.ageDays >= warnDays) st.silentWarn++;
        if (r.ageDays >= decisionDays) st.silentDecision++;
        if (r.ageDays >= stopDays) st.silentStop++;
      }
      if (r.category === 'hot_fast') st.hotFast++;
      if (r.category === 'stalled_after_order') st.stalled++;
    }

    const stores = [...byStore.values()].map((st) => {
      st.d2fo.sort((a, b) => a - b);
      st.ages.sort((a, b) => a - b);
      st.preps.sort((a, b) => a - b);
      return {
        sid: st.sid,
        storeName: st.storeName,
        country: st.country,
        total: st.total,
        withOnSale: st.withOnSale,
        missingOnSale: st.missingOnSale,
        ordered: st.ordered,
        breakZeroRate: st.withOnSale > 0 ? (st.ordered / st.withOnSale) : null,
        cohort7Base: st.c7Base,
        cohort7Rate: st.c7Base > 0 ? (st.c7Hit / st.c7Base) : null,
        cohort14Base: st.c14Base,
        cohort14Rate: st.c14Base > 0 ? (st.c14Hit / st.c14Base) : null,
        medianD2fo: percentile(st.d2fo, 0.5),
        medianAge: percentile(st.ages, 0.5),
        medianPrep: percentile(st.preps, 0.5),
        silentWarn: st.silentWarn,
        silentDecision: st.silentDecision,
        silentStop: st.silentStop,
        hotFast: st.hotFast,
        stalled: st.stalled,
        oos: st.oos,
        vol30Sum: st.vol30Sum,
        avgVelocity: st.withOnSale > 0 ? Number((st.velSum / st.withOnSale).toFixed(2)) : 0,
      };
    }).sort((a, b) => b.withOnSale - a.withOnSale || b.total - a.total);

    const avgVelocityAll = withOnSale.length > 0
      ? Number((withOnSale.reduce((acc, r) => acc + r.dailyVelocity, 0) / withOnSale.length).toFixed(2))
      : 0;

    return {
      totalRows: diagnosedRows.length,
      withOnSale: withOnSale.length,
      missingOnSale, pendingCounts, timedOrders: d2foList.length,
      ordered: ordered.length,
      breakZeroRate: withOnSale.length > 0 ? (ordered.length / withOnSale.length) : null,
      cohort7Base: cohort7Base.length,
      cohort7Hit: cohort7Hit.length,
      cohort7Rate: cohort7Base.length > 0 ? (cohort7Hit.length / cohort7Base.length) : null,
      cohort14Base: cohort14Base.length,
      cohort14Hit: cohort14Hit.length,
      cohort14Rate: cohort14Base.length > 0 ? (cohort14Hit.length / cohort14Base.length) : null,
      medianD2fo: percentile(d2foList, 0.5),
      p75D2fo: percentile(d2foList, 0.75),
      medianAge: percentile(ageList, 0.5),
      medianPrep: percentile(prepList, 0.5),
      silentWarnPlus,
      silentDecisionPlus,
      silentStopPlus,
      hotFast: catCounts.hot_fast || 0,
      stalled: catCounts.stalled_after_order || 0,
      oosCount: withOnSale.filter((r) => r.isOos).length,
      avgVelocityAll,
      catCounts,
      d2foBuckets,
      stores,
    };
  }

  function fmtPct(ratio) {
    if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return '—';
    return `${(ratio * 100).toFixed(1)}%`;
  }

  // ==================== Zero-Dependency Multi-Sheet XLSX + CSV ====================

  const CRC32_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      tbl[i] = c >>> 0;
    }
    return tbl;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function encodeUtf8(str) {
    return new TextEncoder().encode(String(str));
  }

  function xmlEscape(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colLetters(idx) {
    let n = idx + 1;
    let out = '';
    while (n > 0) {
      const r = (n - 1) % 26;
      out = String.fromCharCode(65 + r) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  function buildSheetXml(headers, matrix, colWidths) {
    const colsXml = colWidths && colWidths.length
      ? `<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
      : '';
    const rowsXml = [];
    // Header row (style s="1")
    rowsXml.push(`<row r="1">${headers.map((h, ci) => `<c r="${colLetters(ci)}1" t="inlineStr" s="1"><is><t>${xmlEscape(h)}</t></is></c>`).join('')}</row>`);
    for (let ri = 0; ri < matrix.length; ri++) {
      const rNum = ri + 2;
      const cells = matrix[ri].map((val, ci) => {
        const ref = `${colLetters(ci)}${rNum}`;
        if (val === null || val === undefined || val === '') return '';
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}"><v>${val}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`;
      }).filter(Boolean).join('');
      rowsXml.push(`<row r="${rNum}">${cells}</row>`);
    }
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
      + `${colsXml}<sheetData>${rowsXml.join('')}</sheetData></worksheet>`;
  }

  function buildZipStore(entries) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    for (const entry of entries) {
      const nameBytes = encodeUtf8(entry.name);
      const dataBytes = entry.data instanceof Uint8Array ? entry.data : encodeUtf8(entry.data);
      const crc = crc32(dataBytes);
      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);
      localParts.push(lh, dataBytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centralParts.push(ch);

      offset += lh.length + dataBytes.length;
    }
    const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);

    const totalLen = offset + cdSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const p of localParts) { out.set(p, pos); pos += p.length; }
    for (const p of centralParts) { out.set(p, pos); pos += p.length; }
    out.set(eocd, pos);
    return out;
  }

  function buildDiagnosisXlsx(summary, diagnosedRows, cfg = DEFAULT_CONFIG) {
    const warnD = cfg.warnDays || 7;
    const decD = cfg.decisionDays || 14;
    const stopD = cfg.stopDays || 21;

    const s1Headers = [
      '店铺名称', '站点', '总条数', '已开售条数', '待补开售时间', '已出首单数', '整体破零率',
      `${warnD}天同龄样本`, `${warnD}天同龄破零率`, `${decD}天同龄样本`, `${decD}天同龄破零率`,
      '开售→首单中位(天)', '在售中位(天)', '刊登→开售中位(天)',
      `沉默≥${warnD}天(有货0单)`, `沉默≥${decD}天(有货0单)`, `沉默≥${stopD}天(有货0单)`,
      '高潜快破零', '破零后熄火', '已断货出单款', '30天总销量', '在售均日销',
    ];
    const s1Matrix = summary.stores.map((st) => [
      st.storeName, st.country, st.total, st.withOnSale, st.missingOnSale, st.ordered, fmtPct(st.breakZeroRate),
      st.cohort7Base, fmtPct(st.cohort7Rate), st.cohort14Base, fmtPct(st.cohort14Rate),
      st.medianD2fo ?? '', st.medianAge ?? '', st.medianPrep ?? '',
      st.silentWarn, st.silentDecision, st.silentStop,
      st.hotFast, st.stalled, st.oos, st.vol30Sum, st.avgVelocity,
    ]);

    const s2Headers = [
      '店铺名称', '站点', '负责人', 'MSKU', 'ASIN', '本地品名', '分型结果', '诊断建议',
      '开售日期', '首单日期', '破零耗时(天)', '已开售(天)', '刊登→开售(天)',
      '真实日均销量', '30天销量', '14天销量', '30天广告花费',
      '当前可售', '在途/接收', '可售支撑(天)', '售价', '评分', '评论数', '前台链接',
    ];
    const s2Matrix = diagnosedRows.map((r) => [
      r.seller_name, r.country, r.principal, r.msku, r.asin, r.local_name, r.categoryLabel, r.advice,
      r.on_sale_date, r.first_order_date, r.daysToFirstOrder ?? '', r.ageDays ?? '', r.prepDays ?? '',
      r.dailyVelocity, r.vol30, r.vol14, r.spend30,
      r.sellable, r.inbound, r.dos ?? '', r.price ? `${r.currency}${r.price}` : '', r.stars || '', r.reviews, r.asin_url,
    ]);

    const sheet1Xml = buildSheetXml(s1Headers, s1Matrix, [22, 10, 10, 11, 12, 11, 12, 12, 14, 12, 14, 15, 12, 15, 16, 16, 16, 11, 11, 12, 12, 11]);
    const sheet2Xml = buildSheetXml(s2Headers, s2Matrix, [20, 9, 10, 22, 14, 24, 14, 38, 12, 12, 12, 10, 13, 12, 10, 10, 13, 10, 10, 12, 10, 8, 9, 32]);

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
      + `<fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts>`
      + `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/></patternFill></fill></fills>`
      + `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>`
      + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
      + `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>`
      + `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>`
      + `</styleSheet>`;

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + `<Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
      + `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      + `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
      + `</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`
      + `</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
      + `<sheets><sheet name="店铺测款汇总" sheetId="1" r:id="rId1"/><sheet name="单品测款诊断明细" sheetId="2" r:id="rId2"/></sheets>`
      + `</workbook>`;

    const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>`
      + `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>`
      + `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
      + `</Relationships>`;

    return buildZipStore([
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'xl/workbook.xml', data: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
      { name: 'xl/styles.xml', data: stylesXml },
      { name: 'xl/worksheets/sheet1.xml', data: sheet1Xml },
      { name: 'xl/worksheets/sheet2.xml', data: sheet2Xml },
    ]);
  }

  function csvEscape(v) {
    let s = String(v ?? '');
    // 保留数值类型，防止表格软件把外部文本识别为公式。
    if (typeof v === 'string' && /^\s*[=+@-]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function buildDiagnosisCsv(diagnosedRows) {
    const headers = [
      '店铺名称', '站点', '负责人', 'MSKU', 'ASIN', '本地品名', '分型结果', '诊断建议',
      '开售日期', '首单日期', '破零耗时(天)', '已开售(天)', '刊登→开售(天)',
      '真实日均销量', '30天销量', '14天销量', '30天广告花费',
      '当前可售', '在途/接收', '可售支撑(天)', '售价', '评分', '评论数',
    ];
    const lines = [headers.join(',')];
    for (const r of diagnosedRows) {
      lines.push([
        r.seller_name, r.country, r.principal, r.msku, r.asin, r.local_name, r.categoryLabel, r.advice,
        r.on_sale_date, r.first_order_date, r.daysToFirstOrder ?? '', r.ageDays ?? '', r.prepDays ?? '',
        r.dailyVelocity, r.vol30, r.vol14, r.spend30,
        r.sellable, r.inbound, r.dos ?? '', r.price ? `${r.currency}${r.price}` : '', r.stars || '', r.reviews,
      ].map(csvEscape).join(','));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  const Core = {
    SCRIPT_VERSION,
    DEFAULT_CONFIG,
    CATEGORY_META,
    PENDING, firstOrderText, listingScope,
    parseYMD,
    todayYMD,
    diffDays,
    percentile,
    extractOwnerFromStoreName,
    normalizeRow,
    dedupeRowsBySidMsku,
    diagnoseRow,
    summarizeDiagnosis,
    fmtPct,
    buildDiagnosisXlsx,
    buildDiagnosisCsv,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Core;
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  // ==================== Browser Runtime (Lingxing ERP) ====================

  const BTN_ID = 'lx-test-diag-btn';
  const MODAL_ID = 'lx-test-diag-modal';
  const STYLE_ID = 'lx-test-diag-style';

  if (window.__lxTestDiag && typeof window.__lxTestDiag.teardown === 'function') {
    try { window.__lxTestDiag.teardown(); } catch {}
  }

  const state = {
    modalOpen: false,
    loading: false,
    cancelRequested: false,
    progressText: '',
    errorMsg: '',
    scope: 'filtered_all', // filtered_all | store_all | all_onsale_stores
    selectedStoreSid: '',
    onlyFba: true,
    onlyOnSale: true,
    config: { ...DEFAULT_CONFIG },
    sellerMap: new Map(),
    sellerList: [],
    rawRows: [],
    diagnosedRows: [],
    summary: null,
    activeTab: 'overview', // overview | details
    categoryFilter: 'all',
    storeFilter: 'all',
    searchKeyword: '',
    sortBy: 'priority', // priority | age_desc | vel_desc | d2fo_asc | sellable_desc | spend_desc
    page: 1,
    pageSize: 50,
    lastFetchDesc: '',
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isListingPage() {
    return /^\/erp\/listing(?:\/|$|\?)/.test(window.location.pathname || '');
  }

  function getAppVm() {
    const el = document.querySelector('#app');
    return el && el.__vue__ ? el.__vue__ : null;
  }

  function findScListingVm() {
    const app = getAppVm();
    if (!app) return null;
    const queue = [app];
    const visited = new Set();
    while (queue.length) {
      const cur = queue.shift();
      if (!cur || visited.has(cur)) continue;
      visited.add(cur);
      const name = (cur.$options && cur.$options.name) || '';
      if (name === 'ScListing' || typeof cur.getParams === 'function') {
        if (typeof cur.getParams === 'function' && (cur.tableList !== undefined || cur.total !== undefined || name === 'ScListing')) {
          return cur;
        }
      }
      if (Array.isArray(cur.$children)) {
        for (const c of cur.$children) queue.push(c);
      }
    }
    return null;
  }

  async function ensureSellerList() {
    if (state.sellerList.length > 0) return state.sellerMap;
    const appVm = getAppVm();
    if (!appVm || typeof appVm.$get !== 'function') {
      throw new Error('未检测到领星 ERP 实例，请刷新页面后重试');
    }
    const map = new Map();
    const list = [];
    const cs = await appVm.$get('/api/seller/getCountrySeller');
    const sellers = (cs && (cs.sellers || cs.data || cs.list)) || [];
    for (const s of sellers) {
      const sid = Number(s.sid || s.id || 0);
      if (!sid) continue;
      const entry = {
        sid,
        name: String(s.seller_simple_name || s.name || '').trim(),
        country: String(s.country || '').trim(),
        mid: s.country_id || s.mid,
      };
      map.set(sid, entry);
      list.push(entry);
    }
    list.sort((a, b) => a.country.localeCompare(b.country, 'zh-CN') || a.name.localeCompare(b.name, 'zh-CN'));
    state.sellerMap = map;
    state.sellerList = list;
    return map;
  }

  async function gwPostWithRetry(appVm, path, payload, retries = 1) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await appVm.$gwPost(path, payload);
      } catch (err) {
        lastErr = err;
        if (attempt < retries) await sleep(300);
      }
    }
    throw lastErr;
  }

  function extractErrorMsg(err) {
    if (!err) return '未知错误';
    if (typeof err === 'string') return err;
    return err.msg || err.message || JSON.stringify(err).slice(0, 200);
  }

  async function fetchOnlineListings(baseParams, onProgress) {
    const appVm = getAppVm();
    if (!appVm || typeof appVm.$gwPost !== 'function') {
      throw new Error('未检测到领星网关方法 $gwPost，请刷新页面后重试');
    }
    const collected = [];
    let offset = 0;
    let total = null;
    let pageNo = 0;
    const maxPages = 100;

    while (pageNo < maxPages) {
      if (state.cancelRequested) throw new Error('已取消诊断');
      pageNo += 1;
      const payload = { ...baseParams, offset, length: LISTING_PAGE_SIZE };
      delete payload.req_time_sequence;
      if (onProgress) {
        const estPages = total != null ? Math.max(1, Math.ceil(total / LISTING_PAGE_SIZE)) : '?';
        onProgress(pageNo, estPages, collected.length, total);
      }
      const res = await gwPostWithRetry(appVm, '/listing-api/api/product/showOnline', payload, 1);
      if (!res || Number(res.code) !== 1) {
        throw new Error(`拉取 Listing 失败：${extractErrorMsg(res)}`);
      }
      const data = res.data || {};
      const pageList = Array.isArray(data.list) ? data.list : [];
      if (total == null) total = Number(data.total || pageList.length);
      for (const raw of pageList) {
        collected.push(normalizeRow(raw, state.sellerMap));
      }
      if (!pageList.length) break;
      offset += pageList.length;
      if (offset >= total) break;
      await sleep(50);
    }
    if (state.cancelRequested) throw new Error('已取消诊断');
    if (collected.length < total) throw new Error('未能读取全部 Listing，请缩小筛选范围后重试');
    return { rows: collected, total: total ?? collected.length, pagesFetched: pageNo };
  }

  function recomputeLocal() {
    const today = todayYMD();
    const filtered = state.rawRows.filter((r) => {
      if (state.onlyFba && !r.is_fba) return false;
      if (state.onlyOnSale && r.status !== 1) return false;
      return true;
    });
    const { included, historical, unverified } = listingScope(filtered, today);
    state.diagnosedRows = included.map((r) => diagnoseRow(r, today, state.config));
    const counts = [`纳入 ${included.length} 条`];
    if (historical) counts.push(`已排除刊登前记录 ${historical} 条`);
    if (unverified) counts.push(`刊登日待核 ${unverified} 条`);
    state.progressText = `诊断完成：${state.lastFetchDesc} ｜ ${counts.join('，')}`;
    state.summary = summarizeDiagnosis(state.diagnosedRows, state.config);
    state.page = 1;
  }

  function resetResults() {
    state.rawRows = [];
    state.diagnosedRows = [];
    state.summary = null;
    state.lastFetchDesc = '';
    state.searchKeyword = '';
  }

  async function runDiagnosis() {
    if (state.loading) return;
    state.loading = true;
    state.cancelRequested = false;
    state.errorMsg = '';
    resetResults();
    state.progressText = '正在读取授权店铺列表…';
    renderModal();

    try {
      await ensureSellerList();
      const scVm = findScListingVm();
      let curParams = null;
      try {
        curParams = scVm && typeof scVm.getParams === 'function' ? scVm.getParams() : null;
      } catch {}

      let baseParams = {};
      let scopeDesc = '';

      if (state.scope === 'filtered_all') {
        if (!curParams) throw new Error('暂时无法读取页面筛选，请在列表加载后重试或选择指定整店');
        baseParams = { ...curParams };
        scopeDesc = '当前筛选全部页';
        if (curParams && curParams.sids && !String(curParams.sids).includes(',')) {
          const s = state.sellerMap.get(Number(curParams.sids));
          if (s) scopeDesc = `当前筛选（${s.name}）`;
        }
      } else if (state.scope === 'store_all') {
        if (!state.selectedStoreSid) {
          if (curParams && curParams.sids && !String(curParams.sids).includes(',')) {
            state.selectedStoreSid = String(curParams.sids);
          } else if (state.sellerList.length > 0) {
            state.selectedStoreSid = String(state.sellerList[0].sid);
          }
        }
        if (!state.selectedStoreSid) throw new Error('请先选择一个目标店铺');
        const sObj = state.sellerMap.get(Number(state.selectedStoreSid));
        baseParams = {
          is_delete: 0,
          status: state.onlyOnSale ? 1 : '',
          fulfillment_channel_type: state.onlyFba ? 2 : '',
          sids: String(state.selectedStoreSid),
        };
        scopeDesc = sObj ? `指定整店：${sObj.name}（${sObj.country}）` : `指定整店 sid=${state.selectedStoreSid}`;
      } else {
        baseParams = {
          is_delete: 0,
          status: state.onlyOnSale ? 1 : '',
          fulfillment_channel_type: state.onlyFba ? 2 : '',
          sids: '',
        };
        scopeDesc = '全部授权在售店铺';
      }

      const fetched = await fetchOnlineListings(baseParams, (pNo, est, got, tot) => {
        state.progressText = `正在拉取 ${scopeDesc}：第 ${pNo}/${est} 页（已获取 ${got}${tot != null ? '/' + tot : ''} 条）…`;
        renderModal();
      });

      state.rawRows = fetched.rows;
      state.lastFetchDesc = `${scopeDesc} · 共拉取 ${fetched.rows.length} 条（${fetched.pagesFetched} 页）`;
      state.storeFilter = 'all';
      state.categoryFilter = 'all';
      recomputeLocal();
    } catch (err) {
      state.progressText = '诊断未完成';
      state.errorMsg = extractErrorMsg(err);
    } finally {
      state.loading = false;
      renderModal();
    }
  }

  function getFilteredDetailRows(category = state.categoryFilter) {
    const kw = state.searchKeyword.trim().toLowerCase();
    const { warnDays, decisionDays, stopDays } = state.config;
    const rows = state.diagnosedRows.filter((r) => {
      if (state.storeFilter !== 'all' && String(r.sid) !== String(state.storeFilter)) return false;
      if (category === 'silent_warn_plus') {
        if (!(!r.hasOrder && r.on_sale_date && r.sellable > 0 && r.ageDays >= warnDays)) return false;
      } else if (category === 'silent_decision_plus') {
        if (!(!r.hasOrder && r.on_sale_date && r.sellable > 0 && r.ageDays >= decisionDays)) return false;
      } else if (category === 'silent_stop_plus') {
        if (!(!r.hasOrder && r.on_sale_date && r.sellable > 0 && r.ageDays >= stopDays)) return false;
      } else if (category === 'oos') {
        if (!r.isOos) return false;
      } else if (category.startsWith('pending:')) {
        if (r.pendingReason !== category.slice(8)) return false;
      } else if (category !== 'all') {
        if (r.category !== category) return false;
      }
      if (kw) {
        const hay = `${r.msku} ${r.asin} ${r.local_name} ${r.local_sku} ${r.seller_name} ${r.principal}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const priorityRank = (r) => {
      const orderMap = {
        date_conflict: 0,
        missing_first_order: 0,
        silent_stop: 1,
        silent_decision: 2,
        stalled_after_order: 3,
        hot_fast: 4,
        silent_warn: 5,
        steady_order: 6,
        cold_start: 7,
        no_stock_idle: 8,
        missing_onsale: 9,
      };
      if (r.pendingReason) return 9 + Object.keys(PENDING).indexOf(r.pendingReason);
      return orderMap[r.category] ?? 99;
    };

    rows.sort((a, b) => {
      if (state.sortBy === 'age_desc') return (b.ageDays || -1) - (a.ageDays || -1);
      if (state.sortBy === 'vel_desc') return (b.dailyVelocity || 0) - (a.dailyVelocity || 0) || b.vol30 - a.vol30;
      if (state.sortBy === 'd2fo_asc') return (a.daysToFirstOrder ?? 9999) - (b.daysToFirstOrder ?? 9999);
      if (state.sortBy === 'sellable_desc') return b.sellable - a.sellable;
      if (state.sortBy === 'spend_desc') return b.spend30 - a.spend30;
      return priorityRank(a) - priorityRank(b) || (b.ageDays || 0) - (a.ageDays || 0) || b.dailyVelocity - a.dailyVelocity;
    });
    return rows;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
  }

  function exportXlsx() {
    if (!state.summary) return;
    const rows = state.activeTab === 'details' ? getFilteredDetailRows() : state.diagnosedRows;
    const bytes = buildDiagnosisXlsx(state.summary, rows, state.config);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    triggerDownload(blob, `领星Listing测款诊断_${todayYMD().replace(/-/g, '')}.xlsx`);
  }

  function exportCsv() {
    if (!state.summary) return;
    const rows = state.activeTab === 'details' ? getFilteredDetailRows() : state.diagnosedRows;
    const csv = buildDiagnosisCsv(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    triggerDownload(blob, `领星Listing测款诊断明细_${todayYMD().replace(/-/g, '')}.csv`);
  }

  // ==================== UI Rendering ====================

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      /* 与广告创建助手、FBA 包装数据维护助手共用的靛紫主题。变量只在入口和弹窗内生效。 */
      #${BTN_ID}, #${MODAL_ID} {
        --lxtd-ink: #262641;
        --lxtd-primary: #6552d9;
        --lxtd-strong: #5040b7;
        --lxtd-gradient: linear-gradient(115deg, #4d61db, #7050d8 65%, #8650cc);
        --lxtd-hover: linear-gradient(115deg, #4256cd, #6442cb 65%, #7840bf);
        --lxtd-line: #dfdef0;
        --lxtd-control: #d7d4eb;
        --lxtd-surface: #f8f7fd;
        --lxtd-soft: #f0edfc;
        --lxtd-muted: #696781;
        --lxtd-copy: #625a7f;
        --lxtd-green: #237358;
        --lxtd-amber: #895a11;
        --lxtd-orange: #a54b1b;
        --lxtd-red: #a64340;
      }
      #${BTN_ID} {
        margin-left: 8px; font-weight: 500;
        background: var(--lxtd-gradient) !important; border-color: transparent !important;
        color: #fff !important; box-shadow: 0 3px 9px #6552d91c;
      }
      #${BTN_ID}:hover { background: var(--lxtd-hover) !important; }
      #${BTN_ID}:focus-visible, #${MODAL_ID} :is(button, input, select, a):focus-visible {
        outline: 2px solid #9c8be8; outline-offset: 2px;
      }
      #${MODAL_ID} {
        position: fixed; inset: 0; z-index: 99999;
        background: #17162c80; backdrop-filter: blur(2px);
        display: flex; align-items: center; justify-content: center;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        color: var(--lxtd-ink); accent-color: #7358d5;
      }
      .lxtd-panel {
        width: min(1380px, 95vw); height: min(880px, 92vh);
        background: var(--lxtd-surface); border-radius: 14px; border: 1px solid #ccc8e6;
        box-shadow: 0 22px 74px #17163755;
        display: flex; flex-direction: column; overflow: hidden;
      }
      .lxtd-header {
        padding: 14px 20px; background: linear-gradient(115deg, #161e40, #2d2458 64%, #40265f);
        color: #fff; display: flex; align-items: center; gap: 12px; border-bottom: 1px solid #b6a0f34d;
      }
      .lxtd-brand {
        display: grid; place-items: center; box-sizing: border-box; flex: 0 0 38px; height: 38px;
        border: 1.5px solid transparent; border-radius: 50%;
        background: linear-gradient(145deg, #303a78, #332052) padding-box,
                    linear-gradient(135deg, #50c9ef, #8170f3, #b359e5) border-box;
        box-shadow: 0 3px 14px #13142c33;
      }
      .lxtd-title { font-size: 19px; font-weight: 650; line-height: 1.4; }
      .lxtd-sub { font-size: 11px; color: #cbc9e9; margin-top: 3px; }
      .lxtd-version {
        margin-left: auto; white-space: nowrap; font-size: 11px; padding: 3px 8px;
        border-radius: 4px; border: 1px solid #baa7ed50; color: #ded3f6; background: #b99ee513;
      }
      .lxtd-close {
        background: #a99cdd0c; border: 1px solid #a8a0ce70; color: #f5f2ff; width: 30px; height: 30px;
        border-radius: 7px; font-size: 18px; cursor: pointer; line-height: 1;
      }
      .lxtd-close:hover { background: #a99cdd22; }
      .lxtd-controls {
        padding: 10px 20px; background: #fff; border-bottom: 1px solid var(--lxtd-line);
        display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between;
        font-size: 12px;
      }
      .lxtd-ctrl-group { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .lxtd-panel select, .lxtd-panel input:is([type="number"], [type="text"]) {
        border: 1px solid var(--lxtd-control); border-radius: 7px; padding: 5px 8px;
        font-size: 12px; background: #fff; color: var(--lxtd-ink);
      }
      .lxtd-panel input::placeholder { color: var(--lxtd-muted); }
      .lxtd-controls input[type="number"] { width: 52px; text-align: center; }
      .lxtd-btn, .lxtd-pill {
        border: 1px solid var(--lxtd-control); background: #fff; color: var(--lxtd-ink);
        padding: 5px 12px; border-radius: 8px; font-size: 12px; cursor: pointer; font-weight: 500;
        white-space: nowrap;
      }
      .lxtd-btn:enabled:hover, .lxtd-pill:not(.active):hover { background: #f1eefb; border-color: #c1b7df; }
      .lxtd-btn-primary {
        background: var(--lxtd-gradient); border-color: transparent; color: #fff;
        box-shadow: 0 3px 9px #6552d91c;
      }
      .lxtd-btn-primary:enabled:hover { background: var(--lxtd-hover); border-color: transparent; }
      .lxtd-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .lxtd-body { flex: 1; overflow-y: auto; padding: 14px 20px; }
      .lxtd-kpis {
        display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px;
      }
      .lxtd-kpi {
        background: #fff; border: 1px solid var(--lxtd-line); border-radius: 9px; padding: 10px 12px;
      }
      .lxtd-kpi-alert { background: #fffbf2; border-color: #f0daba; }
      .lxtd-kpi-alert .lxtd-kpi-val { color: var(--lxtd-orange); }
      .lxtd-kpi-label, .lxtd-meta { font-size: 11px; color: var(--lxtd-muted); }
      .lxtd-kpi-val { font-size: 20px; font-weight: 700; margin-top: 3px; font-variant-numeric: tabular-nums; }
      .lxtd-kpi-sub { font-size: 11px; color: var(--lxtd-copy); margin-top: 2px; }
      .lxtd-tabs {
        display: flex; gap: 6px; border-bottom: 1px solid var(--lxtd-line); margin-bottom: 12px;
      }
      .lxtd-tab {
        padding: 7px 14px; font-size: 13px; font-weight: 500; cursor: pointer;
        border: none; background: transparent; color: var(--lxtd-muted); border-bottom: 2px solid transparent;
      }
      .lxtd-tab:hover { background: var(--lxtd-soft); color: var(--lxtd-strong); }
      .lxtd-tab.active { color: var(--lxtd-strong); border-bottom-color: var(--lxtd-primary); font-weight: 600; }
      .lxtd-charts {
        display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px;
      }
      .lxtd-card {
        border: 1px solid var(--lxtd-line); border-radius: 9px; padding: 12px 14px; background: #fff;
      }
      .lxtd-card-title { font-size: 13px; font-weight: 600; margin-bottom: 10px; }
      .lxtd-bar-row { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; font-size: 12px; }
      .lxtd-bar-row[data-act] { cursor: pointer; border-radius: 5px; }
      .lxtd-bar-row[data-act]:hover { background: var(--lxtd-surface); }
      .lxtd-bar-label { width: 105px; color: #343252; flex-shrink: 0; }
      .lxtd-bar-track { flex: 1; height: 12px; background: #f2effa; border-radius: 7px; overflow: hidden; }
      .lxtd-bar-fill { height: 100%; border-radius: 7px; background: var(--lxtd-mark, var(--lxtd-gradient)); }
      .lxtd-bar-num { width: 92px; text-align: right; color: var(--lxtd-copy); flex-shrink: 0; font-variant-numeric: tabular-nums; }
      .lxtd-bar-num b { color: var(--lxtd-ink); }
      .lxtd-table-wrap { border: 1px solid var(--lxtd-line); border-radius: 8px; overflow: auto; background: #fff; }
      .lxtd-table { width: 100%; border-collapse: collapse; font-size: 12px; color: var(--lxtd-ink); }
      .lxtd-table th {
        background: #f2effa; color: var(--lxtd-copy); font-weight: 600; text-align: left;
        padding: 8px 10px; border-bottom: 1px solid var(--lxtd-line); white-space: nowrap; position: sticky; top: 0; z-index: 1;
      }
      .lxtd-table td {
        padding: 7px 10px; border-bottom: 1px solid #ebe7f3; vertical-align: middle;
      }
      .lxtd-table tr:hover td { background: var(--lxtd-surface); }
      .lxtd-table tr.clickable { cursor: pointer; }
      .lxtd-table a { color: var(--lxtd-primary); text-decoration: none; font-weight: 500; }
      .lxtd-table a:hover { color: var(--lxtd-strong); text-decoration: underline; }
      .lxtd-num { text-align: right !important; font-variant-numeric: tabular-nums; }
      .lxtd-pending { background: #fff; border: 1px solid var(--lxtd-line); border-radius: 8px; padding: 8px 10px; font-size: 12px; }
      .lxtd-pending small { color: var(--lxtd-copy); font-size: 11px; }
      .lxtd-link { background: transparent; border: 0; padding: 0; font: inherit; color: var(--lxtd-strong); cursor: pointer; }
      .lxtd-link:hover { text-decoration: underline; }
      .lxtd-panel [data-tone="date_conflict"] { --lxtd-mark: #be514d; --lxtd-text: var(--lxtd-red); --lxtd-tint: #fcefeb; }
      .lxtd-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; align-items: center; }
      .lxtd-pill { padding: 4px 9px; border-radius: 7px; color: var(--lxtd-copy); }
      .lxtd-pill.active {
        background: var(--lxtd-soft); border-color: #8973de; color: var(--lxtd-strong); font-weight: 600;
      }
      /* 同一分型在图表、筛选与明细中使用同一标记色，小字用更深的色阶。 */
      .lxtd-panel [data-tone="hot_fast"] { --lxtd-mark: #278367; --lxtd-text: var(--lxtd-green); --lxtd-tint: #eaf6f0; }
      .lxtd-panel [data-tone="steady_order"] { --lxtd-mark: var(--lxtd-primary); --lxtd-text: var(--lxtd-strong); --lxtd-tint: #eee9fc; }
      .lxtd-panel [data-tone="stalled_after_order"] { --lxtd-mark: #ad751c; --lxtd-text: var(--lxtd-amber); --lxtd-tint: #fff3dd; }
      .lxtd-panel [data-tone="oos"],
      .lxtd-panel [data-tone="silent_stop"] { --lxtd-mark: #be514d; --lxtd-text: var(--lxtd-red); --lxtd-tint: #fcefeb; }
      .lxtd-panel [data-tone="silent_decision"] { --lxtd-mark: #c46c38; --lxtd-text: var(--lxtd-orange); --lxtd-tint: #fff0e6; }
      .lxtd-panel [data-tone="silent_warn"] { --lxtd-mark: #c18b30; --lxtd-text: var(--lxtd-amber); --lxtd-tint: #fff6df; }
      .lxtd-panel [data-tone="cold_start"] { --lxtd-mark: #77759a; }
      .lxtd-panel [data-tone="no_stock_idle"] { --lxtd-mark: #817b96; }
      .lxtd-panel [data-tone="missing_first_order"],
      .lxtd-panel [data-tone="missing_onsale"] { --lxtd-mark: #8863ba; --lxtd-text: #694499; --lxtd-tint: #f3edfb; }
      .lxtd-badge {
        display: inline-flex; align-items: center; padding: 2px 7px; border-radius: 5px;
        font-size: 11px; font-weight: 600; white-space: nowrap; line-height: 1.6;
        color: var(--lxtd-text, var(--lxtd-copy)); background: var(--lxtd-tint, #f0eff4);
      }
      .lxtd-badge::before, .lxtd-pill[data-tone]::before, .lxtd-bar-row[data-tone] .lxtd-bar-label::before {
        content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 50%;
        margin-right: 6px; vertical-align: 2px; background: var(--lxtd-mark);
      }
      .lxtd-prod { display: flex; align-items: center; gap: 8px; min-width: 220px; max-width: 280px; }
      .lxtd-prod img { width: 34px; height: 34px; object-fit: cover; border-radius: 4px; border: 1px solid var(--lxtd-line); flex-shrink: 0; }
      .lxtd-prod-name { color: var(--lxtd-muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
      .lxtd-banner-err, .lxtd-banner-load {
        padding: 10px 14px; border-radius: 8px; margin-bottom: 12px; font-size: 13px;
      }
      .lxtd-banner-err { background: #fcefeb; border: 1px solid #efc8c6; color: var(--lxtd-red); }
      .lxtd-banner-load {
        background: linear-gradient(100deg, #eeedff, #f7f0fc); border: 1px solid #d8d0f2;
        color: var(--lxtd-strong); display: flex; justify-content: space-between; align-items: center;
      }
      .lxtd-footer {
        padding: 10px 20px; background: #f8f6fd; border-top: 1px solid var(--lxtd-line);
        display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: var(--lxtd-copy);
      }
    `;
    document.head.appendChild(style);
  }

  function renderOverviewTab(sum) {
    const maxBucket = Math.max(1, ...sum.d2foBuckets.map((b) => b.count));
    const bucketHtml = sum.d2foBuckets.map((b) => {
      const w = Math.round((b.count / maxBucket) * 100);
      const pct = sum.timedOrders > 0 ? `${((b.count / sum.timedOrders) * 100).toFixed(1)}%` : '0%';
      return `<div class="lxtd-bar-row">
        <div class="lxtd-bar-label">${escHtml(b.label)}</div>
        <div class="lxtd-bar-track"><div class="lxtd-bar-fill" style="width:${w}%;"></div></div>
        <div class="lxtd-bar-num"><b>${b.count}</b> (${pct})</div>
      </div>`;
    }).join('');

    const catOrder = ['hot_fast', 'steady_order', 'stalled_after_order', 'silent_stop', 'silent_decision', 'silent_warn', 'cold_start', 'missing_onsale'];
    if (sum.catCounts.missing_first_order) catOrder.push('missing_first_order');
    if (sum.catCounts.date_conflict) catOrder.push('date_conflict');
    if (sum.catCounts.no_stock_idle) catOrder.push('no_stock_idle');
    const totalBase = Math.max(1, sum.totalRows);
    const catHtml = catOrder.map((k) => {
      const m = CATEGORY_META[k];
      const cnt = sum.catCounts[k] || 0;
      const w = Math.round((cnt / totalBase) * 100);
      return `<div class="lxtd-bar-row" data-tone="${k}" data-act="jump-cat" data-val="${k}">
        <div class="lxtd-bar-label">${escHtml(m.label)}</div>
        <div class="lxtd-bar-track"><div class="lxtd-bar-fill" style="width:${w}%;"></div></div>
        <div class="lxtd-bar-num"><b>${cnt}</b> (${((cnt / totalBase) * 100).toFixed(1)}%)</div>
      </div>`;
    }).join('');

    const { warnDays, decisionDays, stopDays } = state.config;
    const storeRowsHtml = sum.stores.map((st) => `
      <tr class="clickable" data-act="jump-store" data-sid="${st.sid}" title="点击查看该店铺单品明细">
        <td><b>${escHtml(st.storeName)}</b></td>
        <td>${escHtml(st.country)}</td>
        <td class="lxtd-num">${st.withOnSale}${st.missingOnSale > 0 ? `<span style="color:var(--lxtd-primary);font-size:11px;"> (+${st.missingOnSale}待补)</span>` : ''}</td>
        <td class="lxtd-num"><b>${fmtPct(st.breakZeroRate)}</b> <span class="lxtd-meta">(${st.ordered})</span></td>
        <td class="lxtd-num">${fmtPct(st.cohort7Rate)} <span class="lxtd-meta">(n=${st.cohort7Base})</span></td>
        <td class="lxtd-num">${fmtPct(st.cohort14Rate)} <span class="lxtd-meta">(n=${st.cohort14Base})</span></td>
        <td class="lxtd-num">${st.medianD2fo != null ? `${st.medianD2fo}天` : '—'}</td>
        <td class="lxtd-num">${st.medianAge != null ? `${st.medianAge}天` : '—'}</td>
        <td class="lxtd-num">${st.medianPrep != null ? `${st.medianPrep}天` : '—'}</td>
        <td class="lxtd-num" style="color:${st.silentDecision > 0 ? 'var(--lxtd-orange)' : 'var(--lxtd-muted)'};font-weight:${st.silentDecision > 0 ? '700' : '400'};">${st.silentDecision}${st.silentStop > 0 ? ` <span style="color:var(--lxtd-red);font-size:11px;">(${st.silentStop}≥${stopDays}天)</span>` : ''}</td>
        <td class="lxtd-num" style="color:var(--lxtd-green);font-weight:600;">${st.hotFast}</td>
        <td class="lxtd-num" style="color:${st.stalled > 0 ? 'var(--lxtd-amber)' : 'var(--lxtd-muted)'};">${st.stalled}</td>
        <td class="lxtd-num">${st.avgVelocity}</td>
      </tr>
    `).join('');

    return `
      <div class="lxtd-charts">
        <div class="lxtd-card">
          <div class="lxtd-card-title">破零耗时分布（开售日 → 首单日，可计算 ${sum.timedOrders} 条）</div>
          ${bucketHtml}
          <div style="font-size:11px;color:var(--lxtd-muted);margin-top:6px;">
            P50 中位：<b>${sum.medianD2fo != null ? sum.medianD2fo + ' 天' : '—'}</b> ｜ P75：<b>${sum.p75D2fo != null ? sum.p75D2fo + ' 天' : '—'}</b> ｜ 刊登→开售筹备中位：<b>${sum.medianPrep != null ? sum.medianPrep + ' 天' : '—'}</b>
          </div>
        </div>
        <div class="lxtd-card">
          <div class="lxtd-card-title">测款分型结构（点击任意条跳转明细清单）</div>
          ${catHtml}
        </div>
      </div>
      <div class="lxtd-card" style="padding:0;overflow:hidden;">
        <div style="padding:10px 14px;border-bottom:1px solid var(--lxtd-line);display:flex;justify-content:space-between;align-items:center;">
          <span class="lxtd-card-title" style="margin:0;">各店铺横向测款对比（点击店铺行下钻明细）</span>
          <span class="lxtd-meta">同龄破零率 = 开售满 N 天样本中在 N 天内破零的比例，消除新旧店偏差</span>
        </div>
        <div class="lxtd-table-wrap" style="border:none;border-radius:0;max-height:360px;">
          <table class="lxtd-table">
            <thead>
              <tr>
                <th>店铺名称</th><th>站点</th><th class="lxtd-num">已开售数</th>
                <th class="lxtd-num">整体破零率</th>
                <th class="lxtd-num">${warnDays}天同龄破零率</th>
                <th class="lxtd-num">${decisionDays}天同龄破零率</th>
                <th class="lxtd-num">首单中位</th>
                <th class="lxtd-num">在售中位</th>
                <th class="lxtd-num">筹备中位</th>
                <th class="lxtd-num">沉默≥${decisionDays}天(有货0单)</th>
                <th class="lxtd-num">高潜快破零</th>
                <th class="lxtd-num">破零后熄火</th>
                <th class="lxtd-num">均日销</th>
              </tr>
            </thead>
            <tbody>${storeRowsHtml || '<tr><td colspan="13" style="text-align:center;color:var(--lxtd-muted);padding:24px;">暂无符合条件的数据</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderDetailsTab(sum) {
    const { warnDays, decisionDays, stopDays } = state.config;
    const filtered = getFilteredDetailRows();
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    const slice = filtered.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);

    const pills = [
      { id: 'all', label: `全部 (${sum.totalRows})` },
      { id: 'silent_decision_plus', tone: 'silent_decision', label: `沉默≥${decisionDays}天有货0单 (${sum.silentDecisionPlus})` },
      { id: 'silent_stop_plus', tone: 'silent_stop', label: `沉默≥${stopDays}天 (${sum.silentStopPlus})` },
      { id: 'silent_warn_plus', tone: 'silent_warn', label: `沉默≥${warnDays}天 (${sum.silentWarnPlus})` },
      { id: 'hot_fast', label: `高潜快破零 (${sum.hotFast})` },
      { id: 'stalled_after_order', label: `破零后熄火 (${sum.stalled})` },
      { id: 'steady_order', label: `正常动销 (${sum.catCounts.steady_order || 0})` },
      { id: 'cold_start', label: `冷启动 (${sum.catCounts.cold_start || 0})` },
      { id: 'oos', label: `已断货出单款 (${sum.oosCount})` },
      { id: 'missing_onsale', label: `待补开售 (${sum.missingOnSale})` },
    ];

    // 柱状图按单个分型筛选，常驻的沉默款按钮按天数累计。为单个分型单独显示选中态。
    if (sum.catCounts.missing_first_order) {
      pills.push({ id: 'missing_first_order', label: `首单日期待核 (${sum.catCounts.missing_first_order})` });
    }
    const pendingView = state.categoryFilter === 'missing_onsale' || state.categoryFilter.startsWith('pending:');
    const selected = pendingView ? 'missing_onsale' : state.categoryFilter;
    let pendingHtml = '';
    if (pendingView) {
      const group = getFilteredDetailRows('missing_onsale');
      const filters = [['missing_onsale', '全部待补', group.length], ...Object.entries(PENDING).map(([key, meta]) =>
        ['pending:' + key, meta.label, group.filter((r) => r.pendingReason === key).length, meta.tone])];
      pendingHtml = `<div class="lxtd-pills lxtd-pending"><b>待补原因</b>${filters.map(([id, label, count, tone]) => {
        const active = state.categoryFilter === id;
        return `<button type="button" class="lxtd-pill${active ? ' active' : ''}" aria-pressed="${active}" data-act="set-cat" data-val="${id}" ${tone ? 'data-tone="' + tone + '"' : ''}>${label} (${count})</button>`;
      }).join('')}<small>按当前店铺和搜索条件统计，缺开售日期不计入破零率</small></div>`;
    }
    if (CATEGORY_META[selected] && !pills.some((p) => p.id === selected)) {
      pills.splice(1, 0, { id: selected, label: `${CATEGORY_META[selected].label} (${sum.catCounts[selected] || 0})` });
    }
    const pillHtml = pills.map((p) => {
      const active = selected === p.id;
      const tone = p.id === 'all' ? '' : `data-tone="${p.tone || p.id}"`;
      return `<button type="button" class="lxtd-pill${active ? ' active' : ''}" aria-pressed="${active}" data-act="set-cat" data-val="${p.id}" ${tone}>${escHtml(p.label)}</button>`;
    }).join('');

    const storeOptions = `<option value="all">全部店铺 (${sum.stores.length})</option>`
      + sum.stores.map((s) => `<option value="${s.sid}" ${String(state.storeFilter) === String(s.sid) ? 'selected' : ''}>${escHtml(s.storeName)} (${s.total})</option>`).join('');

    const rowsHtml = slice.map((r) => {
      const tone = PENDING[r.pendingReason]?.tone || r.category;
      const asinLink = r.asin_url
        ? `<a href="${escHtml(r.asin_url)}" target="_blank" rel="noopener">${escHtml(r.asin)}</a>`
        : escHtml(r.asin);
      const oosTag = r.isOos ? `<span class="lxtd-badge" data-tone="oos" style="margin-left:4px;">断货</span>` : '';
      return `<tr>
        <td>
          <div class="lxtd-prod">
            ${r.image ? `<img src="${escHtml(r.image)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display='none'" alt=""/>` : ''}
            <div style="min-width:0;">
              <div><b>${escHtml(r.msku)}</b> ${oosTag}</div>
              <div style="font-size:11px;color:var(--lxtd-copy);">${asinLink}${r.principal ? ` · ${escHtml(r.principal)}` : ''}</div>
              <div class="lxtd-prod-name" title="${escHtml(r.local_name)}">${escHtml(r.local_name)}</div>
            </div>
          </div>
        </td>
        <td><div>${escHtml(r.seller_name)}</div><div class="lxtd-meta">${escHtml(r.country)}</div></td>
        <td>
          <span class="lxtd-badge" data-tone="${escHtml(tone)}">${escHtml(r.categoryLabel)}</span>
          <div style="font-size:11px;color:var(--lxtd-copy);margin-top:3px;max-width:230px;line-height:1.35;">${escHtml(r.advice)}</div>
        </td>
        <td style="white-space:nowrap;">
          <div>开售：${escHtml(r.on_sale_date || '—')}</div>
          <div style="color:var(--lxtd-copy);">首单：${escHtml(r.first_order_date || (r.hasOrder ? '待核' : '无'))}</div>
        </td>
        <td class="lxtd-num" style="white-space:nowrap;">
          <div><b>${firstOrderText(r)}</b></div>
          <div class="lxtd-meta">在售 ${r.ageDays != null ? r.ageDays + ' 天' : '—'}</div>
        </td>
        <td class="lxtd-num" style="white-space:nowrap;">
          <div><b>${r.dailyVelocity}</b> 单/天</div>
          <div class="lxtd-meta">14d:${r.vol14} / 30d:${r.vol30}</div>
        </td>
        <td class="lxtd-num" style="white-space:nowrap;">
          <div>可售 <b>${r.sellable}</b>${r.dos != null ? ` <span style="color:${r.dos < 21 ? 'var(--lxtd-red)' : 'var(--lxtd-muted)'};font-size:11px;">(${r.dos}天)</span>` : ''}</div>
          <div class="lxtd-meta">在途 ${r.inbound} · 预留 ${r.reserved}</div>
        </td>
        <td class="lxtd-num" style="white-space:nowrap;">
          <div>${r.price ? `${escHtml(r.currency)}${r.price}` : '—'}</div>
          <div class="lxtd-meta">${r.reviews > 0 ? `${r.stars}★ (${r.reviews})` : '0评'} · 广告 ${r.spend30 > 0 ? `${escHtml(r.currency)}${r.spend30.toFixed(1)}` : '0'}</div>
        </td>
      </tr>`;
    }).join('');

    return `
      <div class="lxtd-pills">${pillHtml}</div>
      ${pendingHtml}
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap;font-size:12px;">
        <select data-field="storeFilter">${storeOptions}</select>
        <input type="text" data-field="searchKeyword" value="${escHtml(state.searchKeyword)}" placeholder="搜索 MSKU / ASIN / 品名 / 负责人…" style="width:240px;"/>
        <span style="color:var(--lxtd-muted);">排序：</span>
        <select data-field="sortBy">
          <option value="priority" ${state.sortBy === 'priority' ? 'selected' : ''}>默认诊断优先级（沉默/熄火/高潜靠前）</option>
          <option value="age_desc" ${state.sortBy === 'age_desc' ? 'selected' : ''}>已开售天数 从高到低</option>
          <option value="vel_desc" ${state.sortBy === 'vel_desc' ? 'selected' : ''}>真实日均销量 从高到低</option>
          <option value="d2fo_asc" ${state.sortBy === 'd2fo_asc' ? 'selected' : ''}>破零耗时 从快到慢</option>
          <option value="sellable_desc" ${state.sortBy === 'sellable_desc' ? 'selected' : ''}>当前可售库存 从高到低</option>
          <option value="spend_desc" ${state.sortBy === 'spend_desc' ? 'selected' : ''}>30天广告花费 从高到低</option>
        </select>
        <span style="margin-left:auto;color:var(--lxtd-muted);">命中 <b>${filtered.length}</b> 条 ｜ 第 ${state.page}/${totalPages} 页</span>
        <button type="button" class="lxtd-btn" data-act="prev-page" ${state.page <= 1 ? 'disabled' : ''}>上一页</button>
        <button type="button" class="lxtd-btn" data-act="next-page" ${state.page >= totalPages ? 'disabled' : ''}>下一页</button>
      </div>
      <div class="lxtd-table-wrap" style="max-height:460px;">
        <table class="lxtd-table">
          <thead>
            <tr>
              <th>商品（MSKU / ASIN / 品名）</th>
              <th>店铺 / 站点</th>
              <th>分型与诊断建议</th>
              <th>开售 / 首单日</th>
              <th class="lxtd-num">破零耗时 / 在售</th>
              <th class="lxtd-num">真实日均 / 销量</th>
              <th class="lxtd-num">可售 / 在途</th>
              <th class="lxtd-num">售价 / 评分 / 30d广告</th>
            </tr>
          </thead>
          <tbody>${rowsHtml || '<tr><td colspan="8" style="text-align:center;color:var(--lxtd-muted);padding:28px;">当前筛选下暂无记录</td></tr>'}</tbody>
        </table>
      </div>
    `;
  }

  function renderModal() {
    let overlay = document.getElementById(MODAL_ID);
    if (!state.modalOpen) {
      if (overlay) overlay.remove();
      return;
    }
    injectStyle();
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = MODAL_ID;
      document.body.appendChild(overlay);
    }

    const sum = state.summary;
    const { warnDays, decisionDays, stopDays, hotDailyVol } = state.config;
    const sellerOpts = state.sellerList.map((s) =>
      `<option value="${s.sid}" ${String(state.selectedStoreSid) === String(s.sid) ? 'selected' : ''}>${escHtml(s.name)}（${escHtml(s.country)}）</option>`
    ).join('');

    const kpiHtml = sum ? `
      <div class="lxtd-kpis">
        <div class="lxtd-kpi">
          <div class="lxtd-kpi-label">已开售样本（覆盖 ${sum.stores.length} 店）</div>
          <div class="lxtd-kpi-val">${sum.withOnSale}</div>
          <div class="lxtd-kpi-sub"><button type="button" class="lxtd-link" data-act="pending-all">待补开售 ${sum.missingOnSale} · 其中已破零 ${sum.pendingCounts.ordered} ›</button></div>
        </div>
        <div class="lxtd-kpi">
          <div class="lxtd-kpi-label">整体破零率</div>
          <div class="lxtd-kpi-val" style="color:var(--lxtd-primary);">${fmtPct(sum.breakZeroRate)}</div>
          <div class="lxtd-kpi-sub">已出首单 ${sum.ordered} / ${sum.withOnSale}</div>
        </div>
        <div class="lxtd-kpi">
          <div class="lxtd-kpi-label" title="有出单证据但首单耗时待核的商品暂不计入样本">${warnDays}天 / ${decisionDays}天同龄破零率</div>
          <div class="lxtd-kpi-val">${fmtPct(sum.cohort7Rate)} <span style="font-size:14px;color:var(--lxtd-muted);">/</span> ${fmtPct(sum.cohort14Rate)}</div>
          <div class="lxtd-kpi-sub">满${warnDays}天 n=${sum.cohort7Base} ｜ 满${decisionDays}天 n=${sum.cohort14Base}</div>
        </div>
        <div class="lxtd-kpi">
          <div class="lxtd-kpi-label">开售 → 首单中位天数</div>
          <div class="lxtd-kpi-val">${sum.medianD2fo != null ? `${sum.medianD2fo} 天` : '—'}</div>
          <div class="lxtd-kpi-sub">P75：${sum.p75D2fo != null ? sum.p75D2fo + ' 天' : '—'} ｜ 均日销 ${sum.avgVelocityAll}</div>
        </div>
        <div class="lxtd-kpi${sum.silentDecisionPlus > 0 ? ' lxtd-kpi-alert' : ''}">
          <div class="lxtd-kpi-label">沉默款预警（有货 0 单）</div>
          <div class="lxtd-kpi-val">${sum.silentDecisionPlus} <span style="font-size:12px;font-weight:500;">(≥${decisionDays}天)</span></div>
          <div class="lxtd-kpi-sub">≥${warnDays}天 ${sum.silentWarnPlus} ｜ ≥${stopDays}天 ${sum.silentStopPlus}</div>
        </div>
        <div class="lxtd-kpi">
          <div class="lxtd-kpi-label">高潜快破零 / 破零后熄火</div>
          <div class="lxtd-kpi-val"><span style="color:var(--lxtd-green);">${sum.hotFast}</span> <span style="font-size:14px;color:var(--lxtd-muted);">/</span> <span style="color:var(--lxtd-amber);">${sum.stalled}</span></div>
          <div class="lxtd-kpi-sub">已断货出单款：${sum.oosCount} 条</div>
        </div>
      </div>
    ` : '';

    overlay.innerHTML = `
      <div class="lxtd-panel">
        <div class="lxtd-header">
          <span class="lxtd-brand" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 20h18M6 16v-4m6 4V9m6 7V6M3 9l5-4 4 1 7-4"/>
            </svg>
          </span>
          <div>
            <div class="lxtd-title">Listing 测款诊断助手</div>
            <div class="lxtd-sub">基于开售时间 × 首单时间 × 真实日均销量 × 广告与库存，输出同龄破零率、店铺对比与沉默款整改清单（仅读取当前账号可见数据）</div>
          </div>
          <span class="lxtd-version">v${SCRIPT_VERSION} · 纯只读</span>
          <button type="button" class="lxtd-close" data-act="close" title="关闭 (ESC)">×</button>
        </div>

        <div class="lxtd-controls">
          <div class="lxtd-ctrl-group">
            <span><b>范围：</b></span>
            <label><input type="radio" name="lxtd-scope" value="filtered_all" ${state.scope === 'filtered_all' ? 'checked' : ''}/> 当前筛选全部页</label>
            <label><input type="radio" name="lxtd-scope" value="store_all" ${state.scope === 'store_all' ? 'checked' : ''}/> 指定整店</label>
            ${state.scope === 'store_all' ? `<select data-field="selectedStoreSid">${sellerOpts || '<option value="">加载中…</option>'}</select>` : ''}
            <label><input type="radio" name="lxtd-scope" value="all_onsale_stores" ${state.scope === 'all_onsale_stores' ? 'checked' : ''}/> 全部授权在售店铺</label>
            <button type="button" class="lxtd-btn lxtd-btn-primary" data-act="run" ${state.loading ? 'disabled' : ''}>${state.loading ? '诊断中…' : '重新诊断'}</button>
          </div>
          <div class="lxtd-ctrl-group">
            <label><input type="checkbox" data-field="onlyFba" ${state.onlyFba ? 'checked' : ''}/> 仅 FBA</label>
            <label><input type="checkbox" data-field="onlyOnSale" ${state.onlyOnSale ? 'checked' : ''}/> 仅在售</label>
            <span style="color:var(--lxtd-muted);">| 阈值(天)：</span>
            <label>预警 <input type="number" min="1" max="60" data-field="warnDays" value="${warnDays}"/></label>
            <label>决策 <input type="number" min="2" max="90" data-field="decisionDays" value="${decisionDays}"/></label>
            <label>止损 <input type="number" min="3" max="180" data-field="stopDays" value="${stopDays}"/></label>
            <label>高潜日均≥ <input type="number" step="0.1" min="0.1" max="50" data-field="hotDailyVol" value="${hotDailyVol}"/></label>
          </div>
        </div>

        <div class="lxtd-body">
          ${state.errorMsg ? `<div class="lxtd-banner-err">${escHtml(state.errorMsg)}</div>` : ''}
          ${state.loading ? `<div class="lxtd-banner-load"><span>${escHtml(state.progressText || '正在拉取 Listing 数据…')}</span><button type="button" class="lxtd-btn" data-act="cancel">取消</button></div>` : ''}
          ${kpiHtml}
          ${sum ? `
            <div class="lxtd-tabs">
              <button type="button" class="lxtd-tab ${state.activeTab === 'overview' ? 'active' : ''}" data-act="tab" data-val="overview">总览与店铺横向对比 (${sum.stores.length} 店)</button>
              <button type="button" class="lxtd-tab ${state.activeTab === 'details' ? 'active' : ''}" data-act="tab" data-val="details">四象限与沉默款明细清单 (${sum.totalRows} 条)</button>
            </div>
            ${state.activeTab === 'overview' ? renderOverviewTab(sum) : renderDetailsTab(sum)}
          ` : (!state.loading ? '<div style="text-align:center;color:var(--lxtd-muted);padding:60px 20px;">点击上方「重新诊断」拉取当前范围 Listing 开展测款诊断。</div>' : '')}
        </div>

        <div class="lxtd-footer">
          <div>${escHtml(state.progressText || (state.lastFetchDesc ? `当前数据：${state.lastFetchDesc}` : '就绪'))}</div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="lxtd-btn" data-act="export-csv" ${!sum || state.loading ? 'disabled' : ''}>导出明细 CSV</button>
            <button type="button" class="lxtd-btn lxtd-btn-primary" data-act="export-xlsx" ${!sum || state.loading ? 'disabled' : ''}>导出双表 Excel (.xlsx)</button>
            <button type="button" class="lxtd-btn" data-act="close">关闭</button>
          </div>
        </div>
      </div>
    `;
    if (state.loading) {
      overlay.querySelectorAll('.lxtd-controls input, .lxtd-controls select').forEach((el) => { el.disabled = true; });
    }
  }

  function openModal() {
    state.modalOpen = true;
    state.scope = 'filtered_all';
    state.activeTab = 'overview';
    renderModal();
    runDiagnosis();
  }

  function closeModal() {
    if (state.loading) state.cancelRequested = true;
    resetResults();
    state.modalOpen = false;
    renderModal();
  }

  function onClick(e) {
    const modal = document.getElementById(MODAL_ID);
    if (!modal || !modal.contains(e.target)) return;
    if (e.target === modal) { closeModal(); return; }
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.getAttribute('data-act');
    if (act === 'close') closeModal();
    else if (act === 'run') runDiagnosis();
    else if (act === 'cancel') { state.cancelRequested = true; renderModal(); }
    else if (act === 'tab') { state.activeTab = actEl.getAttribute('data-val') || 'overview'; renderModal(); }
    else if (act === 'set-cat') { state.categoryFilter = actEl.getAttribute('data-val') || 'all'; state.page = 1; renderModal(); }
    else if (act === 'pending-all') {
      state.activeTab = 'details';
      state.categoryFilter = 'missing_onsale';
      state.storeFilter = 'all';
      state.searchKeyword = '';
      state.page = 1;
      renderModal();
    }
    else if (act === 'jump-cat') { state.activeTab = 'details'; state.categoryFilter = actEl.getAttribute('data-val') || 'all'; state.page = 1; renderModal(); }
    else if (act === 'jump-store') { state.activeTab = 'details'; state.storeFilter = actEl.getAttribute('data-sid') || 'all'; state.categoryFilter = 'all'; state.page = 1; renderModal(); }
    else if (act === 'prev-page') { if (state.page > 1) { state.page -= 1; renderModal(); } }
    else if (act === 'next-page') { state.page += 1; renderModal(); }
    else if (act === 'export-xlsx') exportXlsx();
    else if (act === 'export-csv') exportCsv();
  }

  function onChange(e) {
    const modal = document.getElementById(MODAL_ID);
    if (!modal || !modal.contains(e.target)) return;
    const el = e.target;
    if (el.name === 'lxtd-scope') {
      state.scope = el.value;
      if (state.scope === 'store_all' && state.sellerList.length) {
        resetResults();
        state.errorMsg = '';
        state.progressText = '请选择店铺或点击「重新诊断」';
        if (!state.selectedStoreSid) state.selectedStoreSid = String(state.sellerList[0].sid);
        renderModal();
      } else {
        runDiagnosis();
      }
      return;
    }
    const f = el.getAttribute('data-field');
    if (!f) return;
    if (f === 'selectedStoreSid') {
      state.selectedStoreSid = el.value;
      runDiagnosis();
    } else if (f === 'onlyFba' || f === 'onlyOnSale') {
      state[f] = !!el.checked;
      if (state.scope !== 'filtered_all' && state.summary) runDiagnosis();
      else if (state.rawRows.length) { recomputeLocal(); renderModal(); }
    } else if (f === 'warnDays' || f === 'decisionDays' || f === 'stopDays' || f === 'hotDailyVol') {
      const val = Number(el.value);
      if (Number.isFinite(val) && val > 0) {
        state.config[f] = val;
        if (state.rawRows.length) { recomputeLocal(); renderModal(); }
      }
    } else if (f === 'storeFilter') {
      state.storeFilter = el.value;
      state.page = 1;
      renderModal();
    } else if (f === 'sortBy') {
      state.sortBy = el.value;
      state.page = 1;
      renderModal();
    }
  }

  function onInput(e) {
    const modal = document.getElementById(MODAL_ID);
    if (!modal || !modal.contains(e.target)) return;
    if (e.target.getAttribute('data-field') === 'searchKeyword') {
      state.searchKeyword = e.target.value;
      state.page = 1;
      renderModal();
      const inp = document.querySelector(`#${MODAL_ID} [data-field="searchKeyword"]`);
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    }
  }

  function onKeydown(e) {
    if (e.key === 'Escape' && state.modalOpen) closeModal();
  }

  function mountToolbarButton() {
    if (!isListingPage()) {
      const old = document.getElementById(BTN_ID);
      if (old) old.remove();
      return;
    }
    if (document.getElementById(BTN_ID)) return;
    const bar = document.querySelector('.ak-operate-section');
    if (!bar) return;
    injectStyle();
    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.className = 'el-button el-button--default el-button--compact is-round';
    btn.textContent = '测款诊断';
    btn.title = '一键开展 Listing 测款完整诊断（7/14天同龄破零率、店铺对比、四象限与沉默款预警清单）';
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openModal();
    });
    bar.appendChild(btn);
  }

  document.addEventListener('click', onClick, true);
  document.addEventListener('change', onChange, true);
  document.addEventListener('input', onInput, true);
  document.addEventListener('keydown', onKeydown, true);

  const observer = new MutationObserver(() => mountToolbarButton());
  observer.observe(document.body, { childList: true, subtree: true });
  mountToolbarButton();

  window.__lxTestDiag = {
    version: SCRIPT_VERSION,
    core: Core,
    state,
    openModal,
    closeModal,
    runDiagnosis,
    recomputeLocal,
    getFilteredDetailRows,
    exportXlsx,
    exportCsv,
    teardown() {
      observer.disconnect();
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('change', onChange, true);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('keydown', onKeydown, true);
      const b = document.getElementById(BTN_ID); if (b) b.remove();
      const m = document.getElementById(MODAL_ID); if (m) m.remove();
      const s = document.getElementById(STYLE_ID); if (s) s.remove();
    },
  };
})();
