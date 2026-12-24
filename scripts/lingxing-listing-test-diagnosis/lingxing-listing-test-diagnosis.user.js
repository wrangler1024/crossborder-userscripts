// ==UserScript==
// @name         领星 ERP Listing 测款诊断助手
// @namespace    https://github.com/wrangler1024/crossborder-userscripts
// @version      0.6.2
// @description  在领星「销售 → Listing」页面一键开展全量精铺测款与 FIFO 库龄诊断：基于开售时间、首单时间、真实日均销量、广告花费、FBA 可售/在途库存与 FBA 入库/云端 OpenAPI 分类账/货件接收先进先出（FIFO）批次，直接按 FIFO 口径输出全店库龄分段、精确库龄天数与红线倒计时，并支持点击单品在右侧抽屉查看剩余批次、货件号及分类账进出流水，一键导出多 Sheet Excel 与 CSV（只读）。
// @author       Jeff / Samforo
// @match        https://erp.lingxing.com/erp/*
// @run-at       document-idle
// @grant        none
// @sandbox      raw
// @connect      ledger.samforo.icu
// @homepageURL  https://github.com/wrangler1024/crossborder-userscripts/tree/main/scripts/lingxing-listing-test-diagnosis
// @supportURL   https://github.com/wrangler1024/crossborder-userscripts/issues
// @downloadURL  https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-test-diagnosis/lingxing-listing-test-diagnosis.user.js
// @updateURL    https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-test-diagnosis/lingxing-listing-test-diagnosis.user.js
// ==/UserScript==

(function () {
  'use strict';

  const SCRIPT_VERSION = '0.6.2';
  const CLOUD_LEDGER_BASE = 'https://ledger.samforo.icu';
  const CLOUD_LEDGER_TIMEOUT_MS = 60000;
  const LISTING_PAGE_SIZE = 200;
  const FBA_AGE_PAGE_SIZE = 2000;
  const AGE_CLEARANCE_LINE = 60;
  const AGE_FINANCIAL_LINE = 90;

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

  const AGE_BUCKETS_META = [
    { key: 'b0_30', costKey: 'cost0_30', label: '0–30 天', floor: 1, tone: 'age_fresh' },
    { key: 'b31_60', costKey: 'cost31_60', label: '31–60 天', floor: 31, tone: 'age_watch' },
    { key: 'b61_90', costKey: 'cost61_90', label: '61–90 天', floor: 61, tone: 'age_danger' },
    { key: 'b91_180', costKey: 'cost91_180', label: '91–180 天', floor: 91, tone: 'age_over90' },
    { key: 'b181_270', costKey: 'cost181_270', label: '181–270 天', floor: 181, tone: 'age_over90' },
    { key: 'b271_365', costKey: 'cost271_365', label: '271–365 天', floor: 271, tone: 'age_over90' },
    { key: 'b365_plus', costKey: 'cost365_plus', label: '365 天+', floor: 366, tone: 'age_over90' },
  ];

  const AGE_RISK_META = {
    over_90: { label: '已超90天(扣毛利)', tone: 'age_over90', order: 1 },
    danger_61_90: { label: '61–90天清货攻坚', tone: 'age_danger', order: 2 },
    warn_31_60_stalled: { label: '31–60天零单/滞销', tone: 'age_warn_stalled', order: 3 },
    warn_31_60_slow: { label: '31–60天预计超90天', tone: 'age_watch', order: 4 },
    watch_31_60_ok: { label: '31–60天正常动销', tone: 'steady_order', order: 5 },
    fresh_0_30: { label: '0–30天安全期', tone: 'age_fresh', order: 6 },
    no_age_data: { label: '暂无库龄库存', tone: 'no_stock_idle', order: 7 },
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

  function addDaysYMD(ymd, deltaDays) {
    if (!ymd) return '';
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0)));
    return dt.toISOString().slice(0, 10);
  }

  function countryToLocationCode(country) {
    const text = String(country || '').trim();
    const map = {
      '美国': 'US', US: 'US', 'United States': 'US',
      '加拿大': 'CA', CA: 'CA', Canada: 'CA',
      '英国': 'GB', UK: 'GB', GB: 'GB', 'United Kingdom': 'GB',
      '澳洲': 'AU', '澳大利亚': 'AU', AU: 'AU', Australia: 'AU',
      '墨西哥': 'MX', MX: 'MX', Mexico: 'MX',
      '阿联酋': 'AE', AE: 'AE', UAE: 'AE',
      '日本': 'JP', JP: 'JP', Japan: 'JP',
      '德国': 'DE', DE: 'DE', '法国': 'FR', FR: 'FR',
      '西班牙': 'ES', ES: 'ES', '意大利': 'IT', IT: 'IT',
      '荷兰': 'NL', NL: 'NL', '波兰': 'PL', PL: 'PL',
      '瑞典': 'SE', SE: 'SE', '比利时': 'BE', BE: 'BE',
      '新加坡': 'SG', SG: 'SG', '沙特': 'SA', SA: 'SA',
    };
    return map[text] || map[text.toUpperCase()] || '';
  }

  function buildLedgerSlices(row, today) {
    let lookbackDays = 90;
    if (row.b365_plus > 0 || row.b271_365 > 0) lookbackDays = 365;
    else if (row.b181_270 > 0) lookbackDays = 280;
    else if (row.b91_180 > 0) lookbackDays = 190;
    else if (row.b61_90 > 0) lookbackDays = 100;
    else if (row.on_sale_date) {
      const fromOnSale = diffDays(row.on_sale_date, today);
      if (fromOnSale != null && fromOnSale >= 0) {
        lookbackDays = Math.min(365, Math.max(45, fromOnSale + 14));
      }
    }
    const startYmd = addDaysYMD(today, -lookbackDays);
    const slices = [];
    let cur = startYmd;
    while (cur <= today) {
      const nextEnd = addDaysYMD(cur, 29);
      const endDate = nextEnd > today ? today : nextEnd;
      slices.push({ startDate: cur, endDate });
      if (endDate >= today) break;
      cur = addDaysYMD(endDate, 1);
    }
    return { startYmd, endYmd: today, lookbackDays, slices };
  }

  function computeFifoBatches(records, today, currentAgeQty = null) {
    const byDate = new Map();
    for (const r of (records || [])) {
      const d = parseYMD(r.date);
      if (!d) continue;
      if (!byDate.has(d)) {
        byDate.set(d, {
          date: d,
          startBal: 0,
          endBal: 0,
          receipts: 0,
          posAdj: 0,
          outflow: 0,
        });
      }
      const g = byDate.get(d);
      g.startBal += Number(r.startingWarehouseBalance || 0);
      g.endBal += Number(r.endingWareHouseBalance ?? r.endingWarehouseBalance ?? 0);
      const receipts = Math.max(0, Number(r.receipts || 0));
      const returns = Math.max(0, Number(r.customerReturns || 0));
      const found = Math.max(0, Number(r.found || 0));
      const other = Number(r.otherEvents || 0);
      const unknown = Number(r.unKnownEvents || 0);
      const custShip = Math.max(0, -Number(r.customerShipments || 0));
      const vendorRet = Math.max(0, -Number(r.vendorReturns || 0));
      const lost = Math.max(0, -Number(r.lost || 0));
      const damaged = Math.max(0, -Number(r.damaged || 0));
      const disposed = Math.max(0, -Number(r.disposed || 0));
      g.receipts += receipts;
      g.posAdj += returns + found + Math.max(0, other) + Math.max(0, unknown);
      g.custShip = (g.custShip || 0) + custShip;
      g.otherOut = (g.otherOut || 0) + vendorRet + lost + damaged + disposed + Math.max(0, -other) + Math.max(0, -unknown);
      g.outflow += custShip + vendorRet + lost + damaged + disposed + Math.max(0, -other) + Math.max(0, -unknown);
    }

    const days = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    if (!days.length) {
      return {
        lots: [],
        batchCount: 0,
        oldestLot: null,
        oldestAgeDays: null,
        oldestDate: '',
        oldestIsOpening: false,
        daysTo60: null,
        daysTo90: null,
        totalReceipts: 0,
        totalOutflows: 0,
        windowStartDate: '',
        latestLedgerDate: '',
        latestEndBal: 0,
        ledgerRemaining: 0,
        reconciledLagQty: 0,
        recentEvents: [],
      };
    }

    const lots = [];
    const consumeFifo = (qty) => {
      let left = qty;
      while (left > 0 && lots.length > 0) {
        const head = lots[0];
        const take = Math.min(head.remQty, left);
        head.remQty -= take;
        left -= take;
        if (head.remQty <= 0) lots.shift();
      }
    };

    if (days[0].startBal > 0) {
      lots.push({ date: days[0].date, origQty: days[0].startBal, remQty: days[0].startBal, isOpening: true });
    }

    let totalReceipts = 0;
    let totalOutflows = 0;
    for (const day of days) {
      if (day.receipts > 0) {
        totalReceipts += day.receipts;
        lots.push({ date: day.date, origQty: day.receipts, remQty: day.receipts, isOpening: false });
      }
      if (day.posAdj > 0) {
        if (lots.length > 0) lots[lots.length - 1].remQty += day.posAdj;
        else lots.push({ date: day.date, origQty: day.posAdj, remQty: day.posAdj, isOpening: false });
      }
      if (day.outflow > 0) {
        totalOutflows += day.outflow;
        consumeFifo(day.outflow);
      }
    }

    const ledgerRemaining = lots.reduce((s, l) => s + l.remQty, 0);
    let reconciledLagQty = 0;
    if (currentAgeQty != null && currentAgeQty > 0 && ledgerRemaining > currentAgeQty) {
      reconciledLagQty = ledgerRemaining - currentAgeQty;
      consumeFifo(reconciledLagQty);
    }

    const enrichedLots = lots
      .filter((l) => l.remQty > 0)
      .map((l) => {
        const raw = diffDays(l.date, today);
        const ageDays = Math.max(1, raw == null ? 1 : raw + 1);
        return {
          date: l.date,
          origQty: l.origQty,
          remQty: l.remQty,
          isOpening: l.isOpening,
          ageDays,
          daysTo60: AGE_CLEARANCE_LINE - ageDays,
          daysTo90: AGE_FINANCIAL_LINE - ageDays,
        };
      });

    const oldestLot = enrichedLots[0] || null;
    const latestDay = days[days.length - 1];
    const recentEvents = days
      .filter((d) => d.receipts > 0 || d.posAdj > 0 || d.outflow > 0)
      .reverse()
      .slice(0, 30)
      .map((d) => ({
        date: d.date,
        startBal: d.startBal,
        receipts: d.receipts,
        custShip: d.custShip || 0,
        posAdj: d.posAdj,
        otherOut: d.otherOut || 0,
        endBal: d.endBal,
      }));
    return {
      lots: enrichedLots,
      batchCount: enrichedLots.length,
      oldestLot,
      oldestAgeDays: oldestLot ? oldestLot.ageDays : null,
      oldestDate: oldestLot ? oldestLot.date : '',
      oldestIsOpening: Boolean(oldestLot && oldestLot.isOpening),
      daysTo60: oldestLot ? oldestLot.daysTo60 : null,
      daysTo90: oldestLot ? oldestLot.daysTo90 : null,
      totalReceipts,
      totalOutflows,
      windowStartDate: days[0].date,
      latestLedgerDate: latestDay.date,
      latestEndBal: latestDay.endBal,
      ledgerRemaining,
      reconciledLagQty,
      recentEvents,
    };
  }

  function formatFifoBatchSummary(fifo) {
    if (!fifo || !fifo.lots || !fifo.lots.length) return '';
    return fifo.lots.map((l) => `${l.isOpening ? '≤' : ''}${l.date}:${l.remQty}件(${l.ageDays}天${l.ref ? '/' + l.ref : ''})`).join(' | ');
  }

  function buildReceiptSlices(today, totalDays = 340, sliceDays = 85) {
    const startYmd = addDaysYMD(today, -(totalDays - 1));
    const slices = [];
    let cur = startYmd;
    while (cur <= today) {
      const nextEnd = addDaysYMD(cur, sliceDays - 1);
      const endDate = nextEnd > today ? today : nextEnd;
      slices.push({ startDate: cur, endDate });
      if (endDate >= today) break;
      cur = addDaysYMD(endDate, 1);
    }
    return { startYmd, endYmd: today, slices };
  }

  function indexReceiptEvents(rawRecords) {
    const bySidMsku = new Map();
    const bySellerLocMsku = new Map();
    const bySellerMsku = new Map();
    for (const r of (rawRecords || [])) {
      const sid = Number(r.sid || r.store_id || 0);
      const sellerId = String(r.sellerId || r.seller_id || '').trim();
      const msku = String(r.msku || r.seller_sku || '').trim();
      const date = parseYMD(r.date);
      const qty = Number(r.quantity ?? r.qty ?? 0);
      if ((!sid && !sellerId) || !msku || !date || !Number.isFinite(qty) || qty === 0) continue;
      const loc = String(r.location || '').trim().toUpperCase();
      const ev = {
        sid,
        sellerId,
        location: loc,
        msku,
        date,
        qty,
        ref: String(r.referenceId || r.reference_id || '').trim(),
        fc: String(r.fulfillmentCenter || r.fulfillment_center || '').trim(),
      };
      if (sid) {
        const k0 = `${sid}|${msku}`;
        if (!bySidMsku.has(k0)) bySidMsku.set(k0, []);
        bySidMsku.get(k0).push(ev);
      }
      if (sellerId && loc) {
        const k1 = `${sellerId}|${loc}|${msku}`;
        if (!bySellerLocMsku.has(k1)) bySellerLocMsku.set(k1, []);
        bySellerLocMsku.get(k1).push(ev);
      }
      if (sellerId) {
        const k2 = `${sellerId}|${msku}`;
        if (!bySellerMsku.has(k2)) bySellerMsku.set(k2, []);
        bySellerMsku.get(k2).push(ev);
      }
    }
    return { bySidMsku, bySellerLocMsku, bySellerMsku };
  }

  function extractShipmentReceiveDate(ship) {
    const info = Array.isArray(ship && ship.date_info) ? ship.date_info : [];
    for (const statusName of ['RECEIVING', 'CHECKED_IN', 'DELIVERED', 'CLOSED', 'SHIPPED']) {
      const hit = info.find((d) => String(d && d.status_name || '').toUpperCase() === statusName && d.status_time);
      if (hit) {
        const ymd = parseYMD(hit.status_time);
        if (ymd) return ymd;
      }
    }
    for (const raw of [ship && ship.received_time, ship && ship.first_receive_time, ship && ship.last_receive_time, ship && ship.gmt_create]) {
      const ymd = parseYMD(raw);
      if (ymd) return ymd;
    }
    return '';
  }

  function indexShipmentReceipts(shipmentList) {
    const events = [];
    for (const ship of (shipmentList || [])) {
      if (!ship || typeof ship !== 'object') continue;
      if (String(ship.shipment_status || '').toUpperCase() === 'CANCELLED') continue;
      const sid = Number(ship.sid || ship.store_id || 0);
      const recvDate = extractShipmentReceiveDate(ship);
      if (!sid || !recvDate) continue;
      const ref = String(ship.shipment_id || ship.shipment_sn || '').trim();
      const fc = String(ship.destination_fulfillment_center_id || '').trim();
      const items = Array.isArray(ship.item_list) ? ship.item_list : [];
      for (const it of items) {
        const msku = String((it && (it.msku || it.seller_sku)) || '').trim();
        const qty = Number((it && it.quantity_received) || 0);
        if (!msku || !Number.isFinite(qty) || qty <= 0) continue;
        events.push({ sid, msku, date: recvDate, quantity: qty, referenceId: ref, fulfillmentCenter: fc });
      }
    }
    return { index: indexReceiptEvents(events), count: events.length };
  }

  function lookupReceiptEvents(receiptIndex, sellerId, country, msku, sid = 0) {
    if (!receiptIndex || !msku) return null;
    if (sid && receiptIndex.bySidMsku) {
      const bySid = receiptIndex.bySidMsku.get(`${Number(sid)}|${msku}`);
      if (bySid && bySid.length) return bySid;
    }
    if (!sellerId) return null;
    const loc = countryToLocationCode(country);
    if (loc) {
      const exact = receiptIndex.bySellerLocMsku.get(`${sellerId}|${loc}|${msku}`);
      if (exact && exact.length) return exact;
      return null;
    }
    const fallback = receiptIndex.bySellerMsku.get(`${sellerId}|${msku}`);
    return fallback && fallback.length ? fallback : null;
  }

  function bucketFifoLots(lots) {
    const buckets = {
      b0_30: 0, b31_60: 0, b61_90: 0, b91_180: 0, b181_270: 0, b271_365: 0, b365_plus: 0,
    };
    for (const l of (lots || [])) {
      const q = l.remQty || 0;
      if (q <= 0) continue;
      if (l.ageDays <= 30) buckets.b0_30 += q;
      else if (l.ageDays <= 60) buckets.b31_60 += q;
      else if (l.ageDays <= 90) buckets.b61_90 += q;
      else if (l.ageDays <= 180) buckets.b91_180 += q;
      else if (l.ageDays <= 270) buckets.b181_270 += q;
      else if (l.ageDays <= 365) buckets.b271_365 += q;
      else buckets.b365_plus += q;
    }
    return buckets;
  }

  // 严格先进先出（FIFO）定理：当前在库剩余的 Q 件必然是最近入库的 Q 件。
  // 先对同货件号/日期的冲正（负入库）净额抵消，再按入库日期倒序填充 Q 件，反推出每批剩余库存与 7 档 FIFO 库龄分段。
  function computeFifoFromReceipts(receiptEvents, targetQty, today, windowStartDate = '') {
    const qty = Math.max(0, Math.round(Number(targetQty || 0)));
    if (qty <= 0 || !Array.isArray(receiptEvents) || !receiptEvents.length) return null;

    const grouped = new Map();
    const negatives = [];
    for (const ev of receiptEvents) {
      if (ev.qty < 0) {
        negatives.push({ ...ev, absQty: Math.abs(ev.qty) });
        continue;
      }
      const gk = `${ev.date}|${ev.ref || ''}`;
      if (!grouped.has(gk)) {
        grouped.set(gk, { date: ev.date, ref: ev.ref || '', fcSet: new Set(), origQty: 0 });
      }
      const g = grouped.get(gk);
      g.origQty += ev.qty;
      if (ev.fc) g.fcSet.add(ev.fc);
    }

    const posBatches = [...grouped.values()]
      .map((g) => ({ date: g.date, ref: g.ref, fc: [...g.fcSet].slice(0, 3).join('/'), origQty: g.origQty }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // 先按相同货件号抵消负入库冲正，剩余冲正按日期就近抵消。
    for (const neg of negatives) {
      let left = neg.absQty;
      if (neg.ref) {
        for (let i = posBatches.length - 1; i >= 0 && left > 0; i--) {
          if (posBatches[i].ref === neg.ref && posBatches[i].origQty > 0) {
            const take = Math.min(posBatches[i].origQty, left);
            posBatches[i].origQty -= take;
            left -= take;
          }
        }
      }
      for (let i = posBatches.length - 1; i >= 0 && left > 0; i--) {
        if (posBatches[i].date <= neg.date && posBatches[i].origQty > 0) {
          const take = Math.min(posBatches[i].origQty, left);
          posBatches[i].origQty -= take;
          left -= take;
        }
      }
      for (let i = 0; i < posBatches.length && left > 0; i++) {
        if (posBatches[i].origQty > 0) {
          const take = Math.min(posBatches[i].origQty, left);
          posBatches[i].origQty -= take;
          left -= take;
        }
      }
    }

    const netBatches = posBatches.filter((b) => b.origQty > 0);
    if (!netBatches.length) return null;

    const totalReceipts = netBatches.reduce((s, b) => s + b.origQty, 0);
    let remaining = qty;
    const picked = [];
    for (let i = netBatches.length - 1; i >= 0 && remaining > 0; i--) {
      const b = netBatches[i];
      const take = Math.min(remaining, b.origQty);
      picked.push({
        date: b.date,
        ref: b.ref,
        fc: b.fc,
        origQty: b.origQty,
        remQty: take,
        isOpening: false,
      });
      remaining -= take;
    }
    if (remaining > 0) {
      const floorDate = windowStartDate || addDaysYMD(today, -339);
      picked.push({
        date: floorDate,
        ref: '窗口前结存',
        fc: '',
        origQty: remaining,
        remQty: remaining,
        isOpening: true,
      });
    }

    picked.reverse(); // 最老批次在前
    const lots = picked.map((l) => {
      const raw = diffDays(l.date, today);
      const ageDays = Math.max(1, raw == null ? 1 : raw + 1);
      return {
        ...l,
        ageDays,
        daysTo60: AGE_CLEARANCE_LINE - ageDays,
        daysTo90: AGE_FINANCIAL_LINE - ageDays,
      };
    });
    const buckets = bucketFifoLots(lots);
    const oldestLot = lots[0] || null;
    return {
      source: 'fifo_receipts',
      lots,
      batchCount: lots.length,
      oldestLot,
      oldestAgeDays: oldestLot ? oldestLot.ageDays : null,
      oldestDate: oldestLot ? oldestLot.date : '',
      oldestIsOpening: Boolean(oldestLot && oldestLot.isOpening),
      daysTo60: oldestLot ? oldestLot.daysTo60 : null,
      daysTo90: oldestLot ? oldestLot.daysTo90 : null,
      buckets,
      totalReceipts,
      windowStartDate: windowStartDate || netBatches[0].date,
    };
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
      seller_id: String(raw.seller_id || '').trim(),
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

  function parseOptionalNumber(val) {
    if (val === null || val === undefined || val === '') return null;
    const text = String(val).trim();
    if (!text || text.includes('*') || text === '--' || text === '—') return null;
    const n = Number(text.replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  function parseNonNegInt(val) {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  }

  function sumNullableCosts(vals) {
    let seen = false;
    let sum = 0;
    for (const v of vals) {
      if (v !== null && v !== undefined && Number.isFinite(v)) {
        seen = true;
        sum += v;
      }
    }
    return seen ? Number(sum.toFixed(2)) : null;
  }

  function fmtRmb(val) {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    if (Math.abs(val) >= 10000) return `¥${(val / 10000).toFixed(2)}万`;
    return `¥${val.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  }

  function fmtRmbExact(val) {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    return `¥${val.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function extractPrincipalFromFba(raw, sellerName) {
    if (Array.isArray(raw.asin_principal_list) && raw.asin_principal_list.length) {
      const names = raw.asin_principal_list
        .map((item) => (typeof item === 'string' ? item : (item && (item.realname || item.name || item.user_name)) || ''))
        .map((s) => s.trim())
        .filter(Boolean);
      if (names.length) return names.join('、');
    }
    if (Array.isArray(raw.asin_principal_arr) && raw.asin_principal_arr.length) {
      const names = raw.asin_principal_arr.map((s) => String(s || '').trim()).filter(Boolean);
      if (names.length) return names.join('、');
    }
    return extractOwnerFromStoreName(sellerName);
  }

  function normalizeFbaAgeRow(raw, sellerMap) {
    const sid = Number(raw.sid || raw.store_id || 0);
    const sMeta = sellerMap && typeof sellerMap.get === 'function' ? sellerMap.get(sid) : null;
    const sellerName = String(raw.seller_name || (sMeta && sMeta.name) || (sid ? `sid:${sid}` : '')).trim();
    const country = String((sMeta && sMeta.country) || raw.country || '').trim();
    const msku = String(raw.seller_sku || raw.msku || '').trim();
    const asin = String(raw.asin || '').trim();
    const fnsku = String(raw.fnsku || '').trim();
    const b0_30 = parseNonNegInt(raw.inv_age_0_to_30_days);
    const b31_60 = parseNonNegInt(raw.inv_age_31_to_60_days);
    const b61_90 = parseNonNegInt(raw.inv_age_61_to_90_days);
    const b91_180 = parseNonNegInt(raw.inv_age_91_to_180_days);
    const b181_270 = parseNonNegInt(raw.inv_age_181_to_270_days);
    const b271_330 = parseNonNegInt(raw.inv_age_271_to_330_days);
    const b331_365 = parseNonNegInt(raw.inv_age_331_to_365_days);
    const b271_365 = (b271_330 + b331_365) > 0 ? (b271_330 + b331_365) : parseNonNegInt(raw.inv_age_271_to_365_days);
    const b365_plus = parseNonNegInt(raw.inv_age_365_plus_days);

    const cost0_30 = parseOptionalNumber(raw.inv_age_0_to_30_price);
    const cost31_60 = parseOptionalNumber(raw.inv_age_31_to_60_price);
    const cost61_90 = parseOptionalNumber(raw.inv_age_61_to_90_price);
    const cost91_180 = parseOptionalNumber(raw.inv_age_91_to_180_price);
    const cost181_270 = parseOptionalNumber(raw.inv_age_181_to_270_price);
    const cost271_330 = parseOptionalNumber(raw.inv_age_271_to_330_price);
    const cost331_365 = parseOptionalNumber(raw.inv_age_331_to_365_price);
    const cost271_365 = (cost271_330 !== null || cost331_365 !== null)
      ? sumNullableCosts([cost271_330, cost331_365])
      : parseOptionalNumber(raw.inv_age_271_to_365_price);
    const cost365_plus = parseOptionalNumber(raw.inv_age_365_plus_price);

    const ageTotalQty = b0_30 + b31_60 + b61_90 + b91_180 + b181_270 + b271_365 + b365_plus;
    const ageTotalCost = sumNullableCosts([cost0_30, cost31_60, cost61_90, cost91_180, cost181_270, cost271_365, cost365_plus]);
    const totalStockCost = parseOptionalNumber(raw.total_cost);
    const sellThroughRaw = parseOptionalNumber(raw.sell_through);
    const sellThrough = (sellThroughRaw !== null && sellThroughRaw >= 0) ? sellThroughRaw : null;
    const inbound = parseNonNegInt(raw.afn_inbound_working_quantity)
      + parseNonNegInt(raw.afn_inbound_shipped_quantity)
      + parseNonNegInt(raw.afn_inbound_receiving_quantity);
    const recommendedAction = String(raw.recommended_action || '').trim();

    return {
      sid,
      seller_id: String(raw.seller_id || '').trim(),
      seller_name: sellerName,
      country,
      msku,
      asin,
      fnsku,
      local_sku: String(raw.sku || raw.local_sku || '').trim(),
      local_name: String(raw.product_name || raw.local_name || '').trim(),
      image: httpsUrl(raw.small_image_url || raw.pic_url),
      principal: extractPrincipalFromFba(raw, sellerName),
      sellable: parseNonNegInt(raw.afn_fulfillable_quantity),
      availableTotal: parseNonNegInt(raw.available_total),
      reserved: parseNonNegInt(raw.afn_reserved_quantity),
      inbound,
      unsellable: parseNonNegInt(raw.afn_unsellable_quantity),
      b0_30,
      b31_60,
      b61_90,
      b91_180,
      b181_270,
      b271_365,
      b365_plus,
      ageTotalQty,
      cost0_30,
      cost31_60,
      cost61_90,
      cost91_180,
      cost181_270,
      cost271_365,
      cost365_plus,
      ageTotalCost,
      totalStockCost,
      historicalDos: parseOptionalNumber(raw.historical_days_of_supply),
      shortTermDos: parseOptionalNumber(raw.short_term_historical_days_of_supply),
      longTermDos: parseOptionalNumber(raw.long_term_historical_days_of_supply),
      sellThrough,
      excessQty: parseNonNegInt(raw.estimated_excess_quantity),
      nextMonthStorageFee: parseOptionalNumber(raw.estimated_storage_cost_next_month),
      healthStatus: String(raw.fba_inventory_level_health_status || '').trim(),
      lowInvFee: String(raw.low_inventory_level_fee_applied || '').trim(),
      recommendedAction,
      isStranded: /stranded/i.test(recommendedAction),
    };
  }

  function indexFbaAgeRows(rawList, sellerMap) {
    const map = new Map();
    const visit = (item) => {
      if (!item || typeof item !== 'object') return;
      const norm = normalizeFbaAgeRow(item, sellerMap);
      if (norm.sid && norm.msku) {
        const key = `${norm.sid}|${norm.msku}`;
        const prev = map.get(key);
        if (!prev || norm.ageTotalQty > prev.ageTotalQty || (norm.ageTotalQty === prev.ageTotalQty && norm.availableTotal > prev.availableTotal)) {
          map.set(key, norm);
        }
      }
      if (Array.isArray(item.children)) {
        for (const ch of item.children) visit(ch);
      }
    };
    for (const row of (rawList || [])) visit(row);
    return map;
  }

  function diagnoseInventoryAgeRow(listingRow, fbaRow, isExtraFba = false, receiptFifo = null) {
    const f = fbaRow || null;
    const amzB0 = f ? f.b0_30 : 0;
    const amzB31 = f ? f.b31_60 : 0;
    const amzB61 = f ? f.b61_90 : 0;
    const amzB91 = f ? f.b91_180 : 0;
    const amzB181 = f ? f.b181_270 : 0;
    const amzB271 = f ? f.b271_365 : 0;
    const amzB365 = f ? f.b365_plus : 0;
    const amzTotalQty = amzB0 + amzB31 + amzB61 + amzB91 + amzB181 + amzB271 + amzB365;
    const amzBuckets = {
      b0_30: amzB0, b31_60: amzB31, b61_90: amzB61,
      b91_180: amzB91, b181_270: amzB181, b271_365: amzB271, b365_plus: amzB365,
      ageTotalQty: amzTotalQty,
    };

    const useFifo = Boolean(receiptFifo && receiptFifo.oldestAgeDays != null && receiptFifo.buckets);
    const b0_30 = useFifo ? receiptFifo.buckets.b0_30 : amzB0;
    const b31_60 = useFifo ? receiptFifo.buckets.b31_60 : amzB31;
    const b61_90 = useFifo ? receiptFifo.buckets.b61_90 : amzB61;
    const b91_180 = useFifo ? receiptFifo.buckets.b91_180 : amzB91;
    const b181_270 = useFifo ? receiptFifo.buckets.b181_270 : amzB181;
    const b271_365 = useFifo ? receiptFifo.buckets.b271_365 : amzB271;
    const b365_plus = useFifo ? receiptFifo.buckets.b365_plus : amzB365;
    const ageTotalQty = b0_30 + b31_60 + b61_90 + b91_180 + b181_270 + b271_365 + b365_plus;
    const age91PlusQty = b91_180 + b181_270 + b271_365 + b365_plus;
    const age61PlusQty = b61_90 + age91PlusQty;
    const age31PlusQty = b31_60 + age61PlusQty;

    let unitCost = null;
    if (f) {
      if (f.ageTotalCost !== null && amzTotalQty > 0) unitCost = f.ageTotalCost / amzTotalQty;
      else if (f.totalStockCost !== null && f.availableTotal > 0) unitCost = f.totalStockCost / f.availableTotal;
    }
    const costFromQty = (q) => (unitCost !== null ? Number((q * unitCost).toFixed(2)) : null);

    const cost0_30 = useFifo ? costFromQty(b0_30) : (f ? f.cost0_30 : null);
    const cost31_60 = useFifo ? costFromQty(b31_60) : (f ? f.cost31_60 : null);
    const cost61_90 = useFifo ? costFromQty(b61_90) : (f ? f.cost61_90 : null);
    const cost91_180 = useFifo ? costFromQty(b91_180) : (f ? f.cost91_180 : null);
    const cost181_270 = useFifo ? costFromQty(b181_270) : (f ? f.cost181_270 : null);
    const cost271_365 = useFifo ? costFromQty(b271_365) : (f ? f.cost271_365 : null);
    const cost365_plus = useFifo ? costFromQty(b365_plus) : (f ? f.cost365_plus : null);
    const ageTotalCost = useFifo
      ? sumNullableCosts([cost0_30, cost31_60, cost61_90, cost91_180, cost181_270, cost271_365, cost365_plus])
      : (f ? f.ageTotalCost : null);
    const age91PlusCost = sumNullableCosts([cost91_180, cost181_270, cost271_365, cost365_plus]);
    const age61PlusCost = sumNullableCosts([cost61_90, age91PlusCost]);
    const totalStockCost = f ? f.totalStockCost : null;

    let oldestBucketKey = '';
    let oldestBucketLabel = '无库龄库存';
    let oldestBucketFloor = null;
    for (let i = AGE_BUCKETS_META.length - 1; i >= 0; i--) {
      const m = AGE_BUCKETS_META[i];
      const q = { b0_30, b31_60, b61_90, b91_180, b181_270, b271_365, b365_plus }[m.key];
      if (q > 0) {
        oldestBucketKey = m.key;
        oldestBucketLabel = m.label;
        oldestBucketFloor = m.floor;
        break;
      }
    }

    const base = listingRow || {
      sid: f.sid,
      seller_name: f.seller_name,
      country: f.country,
      msku: f.msku,
      asin: f.asin,
      asin_url: '',
      local_sku: f.local_sku,
      local_name: f.local_name,
      image: f.image,
      principal: f.principal,
      on_sale_date: '',
      first_order_date: '',
      ageDays: null,
      hasOrder: false,
      dailyVelocity: 0,
      vol14: 0,
      vol30: 0,
      spend30: 0,
      sellable: f.sellable,
      inbound: f.inbound,
      reserved: f.reserved,
      dos: null,
      currency: '',
      price: 0,
      category: 'extra_fba',
      categoryLabel: f.isStranded ? '无在售(Stranded)' : '停售/未纳入测款',
    };

    const sellable = listingRow ? listingRow.sellable : f.sellable;
    const inbound = listingRow ? listingRow.inbound : f.inbound;
    const reserved = listingRow ? listingRow.reserved : f.reserved;
    const dailyVelocity = Number(base.dailyVelocity || 0);

    // 优先采用 FBA 入库分类账 FIFO 精确库龄；无分类账记录时降级为开售日期 + 亚马逊分段校核。
    let estCurrentAgeDays = null;
    let estAgeIsFloor = false;
    let ageBasisSource = 'none';
    if (useFifo) {
      estCurrentAgeDays = receiptFifo.oldestAgeDays;
      estAgeIsFloor = receiptFifo.oldestIsOpening;
      ageBasisSource = 'fifo_receipts';
    } else if (oldestBucketFloor !== null) {
      if (base.ageDays != null) {
        if (oldestBucketFloor === 1) {
          if (base.ageDays <= 30) { estCurrentAgeDays = base.ageDays; ageBasisSource = 'on_sale_date'; }
          else { ageBasisSource = 'replenished_batch'; }
        } else if (oldestBucketFloor === 31) {
          if (base.ageDays < 31) { estCurrentAgeDays = 31; estAgeIsFloor = true; ageBasisSource = 'bucket_floor_override'; }
          else if (base.ageDays <= 60) { estCurrentAgeDays = base.ageDays; ageBasisSource = 'on_sale_date'; }
          else { ageBasisSource = 'replenished_batch'; }
        } else if (oldestBucketFloor === 61) {
          if (base.ageDays < 61) { estCurrentAgeDays = 61; estAgeIsFloor = true; ageBasisSource = 'bucket_floor_override'; }
          else if (base.ageDays <= 90) { estCurrentAgeDays = base.ageDays; ageBasisSource = 'on_sale_date'; }
          else { ageBasisSource = 'replenished_batch'; }
        } else {
          if (base.ageDays < oldestBucketFloor) { estCurrentAgeDays = oldestBucketFloor; estAgeIsFloor = true; ageBasisSource = 'bucket_floor_override'; }
          else { estCurrentAgeDays = base.ageDays; ageBasisSource = 'on_sale_date'; }
        }
      } else {
        estCurrentAgeDays = oldestBucketFloor;
        estAgeIsFloor = true;
        ageBasisSource = 'bucket_floor';
      }
    }
    const daysTo60 = estCurrentAgeDays != null ? (AGE_CLEARANCE_LINE - estCurrentAgeDays) : null;
    const daysTo90 = estCurrentAgeDays != null ? (AGE_FINANCIAL_LINE - estCurrentAgeDays) : null;

    const selloutAgeBase = estCurrentAgeDays != null ? estCurrentAgeDays : oldestBucketFloor;
    let projectedSelloutAge = null;
    let selloutStalled = false;
    if (ageTotalQty > 0 && selloutAgeBase !== null) {
      if (dailyVelocity > 0) {
        projectedSelloutAge = Math.round(selloutAgeBase + ageTotalQty / dailyVelocity);
      } else if (isExtraFba || oldestBucketFloor >= 31 || (base.ageDays != null && base.ageDays >= 7)) {
        selloutStalled = true;
      }
    }

    const willExceed90 = age91PlusQty > 0
      || selloutStalled
      || (projectedSelloutAge !== null && projectedSelloutAge > AGE_FINANCIAL_LINE);

    let ageRisk = 'no_age_data';
    let ageAdvice = '';
    const strandedNote = f && f.isStranded ? '（亚马逊提示无在售/Stranded，先修复可售状态或移除）' : '';

    if (age91PlusQty > 0) {
      ageRisk = 'over_90';
      ageAdvice = `已有 ${age91PlusQty} 件超 90 天（计入财务扣毛利），立即建移除/弃置单或极限清仓${strandedNote}`;
    } else if (b61_90 > 0) {
      ageRisk = 'danger_61_90';
      ageAdvice = `已有 ${b61_90} 件进入 61–90 天（已过 60 天清货启动线），立即启动阶梯清货并在 90 天前处置尾货${strandedNote}`;
    } else if (b31_60 > 0) {
      if (isExtraFba || !base.hasOrder || dailyVelocity <= 0) {
        ageRisk = 'warn_31_60_stalled';
        ageAdvice = `31–60 天库存 ${b31_60} 件当前无动销${isExtraFba ? '（停售/未纳入测款）' : ''}，临近 60 天清货线，尽快核查或提前清货${strandedNote}`;
      } else if (projectedSelloutAge !== null && projectedSelloutAge > AGE_FINANCIAL_LINE) {
        ageRisk = 'warn_31_60_slow';
        ageAdvice = `31–60 天库存 ${b31_60} 件，按日均 ${dailyVelocity} 单预计售罄库龄约 ${projectedSelloutAge} 天（超 90 天线），建议促销提速或 60 天前启动清货`;
      } else {
        ageRisk = 'watch_31_60_ok';
        ageAdvice = `31–60 天库存 ${b31_60} 件，按日均 ${dailyVelocity} 单预计约 ${projectedSelloutAge ?? '—'} 天售罄，持续关注 60 天节点`;
      }
    } else if (b0_30 > 0) {
      ageRisk = 'fresh_0_30';
      if (isExtraFba) {
        ageAdvice = `0–30 天库存 ${b0_30} 件但未在售，核查上架/链接状态${strandedNote}`;
      } else if (selloutStalled && base.ageDays != null && base.ageDays >= 14) {
        ageAdvice = `0–30 天库存 ${b0_30} 件且在售已满 ${base.ageDays} 天仍无动销，防滑入 31–60 天滞销`;
      } else if (projectedSelloutAge !== null && projectedSelloutAge > AGE_FINANCIAL_LINE && base.ageDays != null && base.ageDays >= 14) {
        ageAdvice = `0–30 天库存 ${b0_30} 件，按当前日均 ${dailyVelocity} 单预计售罄库龄约 ${projectedSelloutAge} 天，提前关注动销`;
      } else {
        ageAdvice = `0–30 天新入库 ${b0_30} 件，处于库龄安全期`;
      }
    } else {
      ageRisk = 'no_age_data';
      ageAdvice = sellable > 0
        ? `当前可售 ${sellable} 件但 FBA 库龄分段为 0（可能刚入仓待亚马逊同步快照）`
        : '当前无在库库龄件数';
    }

    return {
      ...base,
      image: base.image || (f ? f.image : ''),
      local_name: base.local_name || (f ? f.local_name : ''),
      local_sku: base.local_sku || (f ? f.local_sku : ''),
      principal: base.principal || (f ? f.principal : ''),
      fnsku: f ? f.fnsku : '',
      seller_id: (f && f.seller_id) || base.seller_id || '',
      sellable,
      inbound,
      reserved,
      unsellable: f ? f.unsellable : 0,
      hasFbaRecord: Boolean(f),
      isExtraFba: Boolean(isExtraFba),
      sourceLabel: isExtraFba ? (f && f.isStranded ? '同店无在售(Stranded)' : '同店停售/未纳入') : '当前测款范围',
      b0_30,
      b31_60,
      b61_90,
      b91_180,
      b181_270,
      b271_365,
      b365_plus,
      ageTotalQty,
      age31PlusQty,
      age61PlusQty,
      age91PlusQty,
      ratio61Plus: ageTotalQty > 0 ? age61PlusQty / ageTotalQty : null,
      cost0_30,
      cost31_60,
      cost61_90,
      cost91_180,
      cost181_270,
      cost271_365,
      cost365_plus,
      ageTotalCost,
      age61PlusCost,
      age91PlusCost,
      totalStockCost,
      oldestBucketKey,
      oldestBucketLabel,
      oldestBucketFloor,
      estCurrentAgeDays,
      estAgeIsFloor,
      ageBasisSource,
      daysTo60,
      daysTo90,
      amzBuckets,
      fifoFromReceipts: useFifo ? receiptFifo : null,
      projectedSelloutAge,
      selloutStalled,
      willExceed90,
      ageRisk,
      ageRiskLabel: AGE_RISK_META[ageRisk].label,
      ageAdvice,
      historicalDos: f ? f.historicalDos : null,
      sellThrough: f ? f.sellThrough : null,
      excessQty: f ? f.excessQty : 0,
      nextMonthStorageFee: f ? f.nextMonthStorageFee : null,
      healthStatus: f ? f.healthStatus : '',
      lowInvFee: f ? f.lowInvFee : '',
      recommendedAction: f ? f.recommendedAction : '',
      isStranded: Boolean(f && f.isStranded),
    };
  }

  function buildInventoryAgeAnalysis(diagnosedRows, fbaAgeMap, options = {}) {
    const includeExtraFba = Boolean(options.includeExtraFba);
    const map = fbaAgeMap instanceof Map ? fbaAgeMap : new Map();
    const receiptIndex = options.receiptIndex || null;
    const today = options.today || todayYMD();
    const windowStartDate = options.windowStartDate || '';
    const seenKeys = new Set();
    const inScopeRows = [];
    const inferredSids = new Set();

    const calcReceiptFifo = (listing, fba) => {
      if (!receiptIndex || !fba) return null;
      const sid = Number((listing && listing.sid) || fba.sid || 0);
      const sellerId = fba.seller_id || (listing && listing.seller_id) || '';
      const country = (listing && listing.country) || fba.country || '';
      const msku = (listing && listing.msku) || fba.msku || '';
      const targetQty = fba.ageTotalQty > 0 ? fba.ageTotalQty : (listing ? listing.sellable : fba.sellable);
      if (targetQty <= 0) return null;
      const events = lookupReceiptEvents(receiptIndex, sellerId, country, msku, sid);
      if (!events || !events.length) return null;
      return computeFifoFromReceipts(events, targetQty, today, windowStartDate);
    };

    for (const r of (diagnosedRows || [])) {
      const key = `${r.sid}|${r.msku}`;
      seenKeys.add(key);
      if (r.sid) inferredSids.add(Number(r.sid));
      const fba = map.get(key) || null;
      inScopeRows.push(diagnoseInventoryAgeRow(r, fba, false, calcReceiptFifo(r, fba)));
    }

    const coveredSidSet = Array.isArray(options.coveredSids) && options.coveredSids.length
      ? new Set(options.coveredSids.map(Number).filter(Boolean))
      : inferredSids;

    const extraFbaRows = [];
    for (const [key, f] of map.entries()) {
      if (seenKeys.has(key)) continue;
      if (coveredSidSet.size > 0 && !coveredSidSet.has(Number(f.sid))) continue;
      if (f.ageTotalQty <= 0 && f.sellable <= 0 && f.reserved <= 0) continue;
      extraFbaRows.push(diagnoseInventoryAgeRow(null, f, true, calcReceiptFifo(null, f)));
    }

    const activeRows = includeExtraFba ? [...inScopeRows, ...extraFbaRows] : inScopeRows;
    const summary = summarizeInventoryAge(activeRows, extraFbaRows, inScopeRows.length);
    return { rows: activeRows, inScopeRows, extraFbaRows, summary };
  }

  function summarizeInventoryAge(ageRows, extraFbaRows = [], inScopeCount = ageRows.length) {
    const bucketStats = AGE_BUCKETS_META.map((m) => ({
      ...m,
      qty: 0,
      skuCount: 0,
      costVals: [],
    }));
    const riskCounts = Object.fromEntries(Object.keys(AGE_RISK_META).map((k) => [k, 0]));
    const byStore = new Map();

    let withAgeSkus = 0;
    let totalAgeQty = 0;
    let totalSellable = 0;
    let qty0_30 = 0;
    let qty31_60 = 0;
    let qty61_90 = 0;
    let qty91Plus = 0;
    let sku31_60 = 0;
    let sku61_90 = 0;
    let sku91Plus = 0;
    let willExceed90Skus = 0;
    let willExceed90Qty = 0;
    const allAgeCosts = [];
    const allStockCosts = [];
    const cost0_30Vals = [];
    const cost31_60Vals = [];
    const cost61_90Vals = [];
    const cost91PlusVals = [];
    const willExceed90CostVals = [];

    for (const r of ageRows) {
      riskCounts[r.ageRisk] = (riskCounts[r.ageRisk] || 0) + 1;
      totalSellable += r.sellable;
      if (r.ageTotalQty > 0) withAgeSkus++;
      totalAgeQty += r.ageTotalQty;
      qty0_30 += r.b0_30;
      qty31_60 += r.b31_60;
      qty61_90 += r.b61_90;
      qty91Plus += r.age91PlusQty;
      if (r.b31_60 > 0) sku31_60++;
      if (r.b61_90 > 0) sku61_90++;
      if (r.age91PlusQty > 0) sku91Plus++;
      if (r.ageTotalCost !== null) allAgeCosts.push(r.ageTotalCost);
      if (r.totalStockCost !== null) allStockCosts.push(r.totalStockCost);
      if (r.cost0_30 !== null) cost0_30Vals.push(r.cost0_30);
      if (r.cost31_60 !== null) cost31_60Vals.push(r.cost31_60);
      if (r.cost61_90 !== null) cost61_90Vals.push(r.cost61_90);
      if (r.age91PlusCost !== null) cost91PlusVals.push(r.age91PlusCost);
      if (r.willExceed90 && r.ageTotalQty > 0) {
        willExceed90Skus++;
        willExceed90Qty += r.ageTotalQty;
        if (r.ageTotalCost !== null) willExceed90CostVals.push(r.ageTotalCost);
      }

      for (const b of bucketStats) {
        const q = r[b.key] || 0;
        if (q > 0) {
          b.qty += q;
          b.skuCount++;
        }
        const c = r[b.costKey];
        if (c !== null && c !== undefined) b.costVals.push(c);
      }

      const sk = `${r.sid}|${r.seller_name}`;
      if (!byStore.has(sk)) {
        byStore.set(sk, {
          sid: r.sid,
          storeName: r.seller_name,
          country: r.country,
          currency: r.currency || '',
          totalSkus: 0,
          withAgeSkus: 0,
          extraFbaSkus: 0,
          totalAgeQty: 0,
          qty0_30: 0,
          qty31_60: 0,
          qty61_90: 0,
          qty91Plus: 0,
          willExceed90Skus: 0,
          ageCostVals: [],
          cost61PlusVals: [],
          cost91PlusVals: [],
          storageFeeVals: [],
        });
      }
      const st = byStore.get(sk);
      if (!st.currency && r.currency) st.currency = r.currency;
      st.totalSkus++;
      if (r.ageTotalQty > 0) st.withAgeSkus++;
      if (r.isExtraFba) st.extraFbaSkus++;
      st.totalAgeQty += r.ageTotalQty;
      st.qty0_30 += r.b0_30;
      st.qty31_60 += r.b31_60;
      st.qty61_90 += r.b61_90;
      st.qty91Plus += r.age91PlusQty;
      if (r.willExceed90 && r.ageTotalQty > 0) st.willExceed90Skus++;
      if (r.ageTotalCost !== null) st.ageCostVals.push(r.ageTotalCost);
      if (r.age61PlusCost !== null) st.cost61PlusVals.push(r.age61PlusCost);
      if (r.age91PlusCost !== null) st.cost91PlusVals.push(r.age91PlusCost);
      if (r.nextMonthStorageFee !== null) st.storageFeeVals.push(r.nextMonthStorageFee);
    }

    const buckets = bucketStats.map((b) => ({
      key: b.key,
      label: b.label,
      tone: b.tone,
      qty: b.qty,
      skuCount: b.skuCount,
      ratio: totalAgeQty > 0 ? b.qty / totalAgeQty : null,
      cost: sumNullableCosts(b.costVals),
    }));

    const stores = [...byStore.values()].map((st) => {
      const qty61Plus = st.qty61_90 + st.qty91Plus;
      return {
        sid: st.sid,
        storeName: st.storeName,
        country: st.country,
        currency: st.currency,
        totalSkus: st.totalSkus,
        withAgeSkus: st.withAgeSkus,
        extraFbaSkus: st.extraFbaSkus,
        totalAgeQty: st.totalAgeQty,
        totalAgeCost: sumNullableCosts(st.ageCostVals),
        cost61Plus: sumNullableCosts(st.cost61PlusVals),
        cost91Plus: sumNullableCosts(st.cost91PlusVals),
        qty0_30: st.qty0_30,
        qty31_60: st.qty31_60,
        qty61_90: st.qty61_90,
        qty91Plus: st.qty91Plus,
        qty61Plus,
        ratio61Plus: st.totalAgeQty > 0 ? qty61Plus / st.totalAgeQty : null,
        willExceed90Skus: st.willExceed90Skus,
        nextMonthStorageFee: sumNullableCosts(st.storageFeeVals),
      };
    }).sort((a, b) => b.qty91Plus - a.qty91Plus || b.qty61_90 - a.qty61_90 || b.qty31_60 - a.qty31_60 || b.totalAgeQty - a.totalAgeQty);

    const qty61Plus = qty61_90 + qty91Plus;
    const totalAgeCost = sumNullableCosts(allAgeCosts);
    const totalStockCost = sumNullableCosts(allStockCosts);
    const cost61_90 = sumNullableCosts(cost61_90Vals);
    const cost91Plus = sumNullableCosts(cost91PlusVals);

    return {
      activeCount: ageRows.length,
      inScopeCount,
      withAgeSkus,
      fifoMatchedSkus: ageRows.filter((r) => r.ageBasisSource === 'fifo_receipts').length,
      missingAgeSkus: ageRows.length - withAgeSkus,
      totalAgeQty,
      totalSellable,
      hasCostData: totalAgeCost !== null,
      totalAgeCost,
      totalStockCost,
      qty0_30,
      cost0_30: sumNullableCosts(cost0_30Vals),
      qty31_60,
      cost31_60: sumNullableCosts(cost31_60Vals),
      sku31_60,
      qty61_90,
      cost61_90,
      sku61_90,
      qty91Plus,
      cost91Plus,
      sku91Plus,
      qty61Plus,
      cost61Plus: sumNullableCosts([cost61_90, cost91Plus]),
      sku61Plus: ageRows.filter((r) => r.age61PlusQty > 0).length,
      sku31Plus: ageRows.filter((r) => r.age31PlusQty > 0).length,
      ratio61Plus: totalAgeQty > 0 ? qty61Plus / totalAgeQty : null,
      willExceed90Skus,
      willExceed90Qty,
      willExceed90Cost: sumNullableCosts(willExceed90CostVals),
      extraFbaCount: extraFbaRows.length,
      extraFbaAged61PlusCount: extraFbaRows.filter((r) => r.age61PlusQty > 0).length,
      riskCounts,
      buckets,
      stores,
    };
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

  function formatProjectedSelloutText(r) {
    if (r.selloutStalled) return '无法售罄(0动销)';
    if (r.projectedSelloutAge != null) return `${r.projectedSelloutAge} 天`;
    return '—';
  }

  function buildInventoryAgeSheets(ageSummary, ageRows, fifoMap = null) {
    const showCost = Boolean(ageSummary && ageSummary.hasCostData);
    const s3Headers = [
      '店铺名称', '站点', '纳入SKU数', '有库龄SKU数', '停售/未纳入SKU',
      '库龄总件数', ...(showCost ? ['库龄总货值(¥)', '61天+货值(¥)', '91天+货值(¥)'] : []),
      '0–30天', '31–60天', '61–90天', '91天+', '61天+占比', '预计超90天风险SKU', '下月预估仓储费',
    ];
    const s3Matrix = (ageSummary ? ageSummary.stores : []).map((st) => [
      st.storeName, st.country, st.totalSkus, st.withAgeSkus, st.extraFbaSkus,
      st.totalAgeQty, ...(showCost ? [st.totalAgeCost ?? '', st.cost61Plus ?? '', st.cost91Plus ?? ''] : []),
      st.qty0_30, st.qty31_60, st.qty61_90, st.qty91Plus, fmtPct(st.ratio61Plus), st.willExceed90Skus,
      st.nextMonthStorageFee != null ? `${st.currency}${st.nextMonthStorageFee.toFixed(2)}` : '',
    ]);
    const s3Widths = showCost
      ? [22, 10, 11, 12, 14, 12, 14, 14, 14, 10, 10, 10, 10, 11, 16, 15]
      : [22, 10, 11, 12, 14, 12, 10, 10, 10, 10, 11, 16, 15];

    const s4Headers = [
      '店铺名称', '站点', '负责人', 'MSKU', 'ASIN', 'FNSKU', '本地品名', '数据来源', '测款分型',
      '库龄风险等级', '处置建议', '最老库龄段', '开售日期', '当前库龄(天)', '距60天清货线(天)', 'FIFO剩余批次明细', '预计售罄库龄(天)',
      '库龄总件数', '0–30天', '31–60天', '61–90天', '91–180天', '181–270天', '271–365天', '365天+', '61天+占比',
      ...(showCost ? ['库龄总货值(¥)', '31–60天货值(¥)', '61–90天货值(¥)', '91天+货值(¥)', '总FBA货值(¥)'] : []),
      '真实日均销量', '可售天数', '当前可售', '在途/接收', '预留', '历史供货天数(DOS)', '售罄率', '预估冗余量', '下月预估仓储费', '库存健康状态', '亚马逊建议操作',
    ];
    const s4Matrix = (ageRows || []).map((r) => {
      const fifo = (fifoMap && typeof fifoMap.get === 'function' ? fifoMap.get(`${r.sid}|${r.msku}`) : null) || r.fifoFromReceipts || null;
      const hasFifo = Boolean(fifo && fifo.oldestAgeDays != null);
      const ageCell = hasFifo
        ? (fifo.oldestIsOpening ? `≥${fifo.oldestAgeDays}` : fifo.oldestAgeDays)
        : (r.ageBasisSource === 'replenished_batch'
          ? `${r.oldestBucketLabel}(补货新批)`
          : (r.estCurrentAgeDays != null ? (r.estAgeIsFloor ? `≥${r.estCurrentAgeDays}` : r.estCurrentAgeDays) : ''));
      const d60Cell = hasFifo ? fifo.daysTo60 : (r.daysTo60 != null ? r.daysTo60 : '');
      const fifoDetailCell = hasFifo ? formatFifoBatchSummary(fifo) : '';
      return [
        r.seller_name, r.country, r.principal, r.msku, r.asin, r.fnsku, r.local_name, r.sourceLabel, r.categoryLabel,
        r.ageRiskLabel, r.ageAdvice, r.oldestBucketLabel,
        r.on_sale_date || '',
        ageCell,
        d60Cell,
        fifoDetailCell,
        r.selloutStalled ? '无法售罄(0动销)' : (r.projectedSelloutAge ?? ''),
        r.ageTotalQty, r.b0_30, r.b31_60, r.b61_90, r.b91_180, r.b181_270, r.b271_365, r.b365_plus, fmtPct(r.ratio61Plus),
        ...(showCost ? [r.ageTotalCost ?? '', r.cost31_60 ?? '', r.cost61_90 ?? '', r.age91PlusCost ?? '', r.totalStockCost ?? ''] : []),
        r.dailyVelocity, r.dos ?? '', r.sellable, r.inbound, r.reserved,
        r.historicalDos ?? '', r.sellThrough ?? '', r.excessQty,
        r.nextMonthStorageFee != null ? `${r.currency}${r.nextMonthStorageFee.toFixed(2)}` : '',
        r.healthStatus, r.recommendedAction,
      ];
    });
    const s4Widths = showCost
      ? [20, 9, 10, 22, 14, 14, 24, 16, 14, 18, 40, 12, 12, 15, 15, 28, 16, 11, 9, 9, 9, 10, 10, 10, 9, 10, 13, 13, 13, 13, 13, 12, 12, 10, 10, 9, 15, 9, 11, 14, 12, 18]
      : [20, 9, 10, 22, 14, 14, 24, 16, 14, 18, 40, 12, 12, 15, 15, 28, 16, 11, 9, 9, 9, 10, 10, 10, 9, 10, 12, 12, 10, 10, 9, 15, 9, 11, 14, 12, 18];

    return {
      s3Headers,
      s3Matrix,
      s3Xml: buildSheetXml(s3Headers, s3Matrix, s3Widths),
      s4Headers,
      s4Matrix,
      s4Xml: buildSheetXml(s4Headers, s4Matrix, s4Widths),
    };
  }

  function buildDiagnosisXlsx(summary, diagnosedRows, cfg = DEFAULT_CONFIG, ageContext = null) {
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

    const sheets = [
      { name: '店铺测款汇总', xml: sheet1Xml },
      { name: '单品测款诊断明细', xml: sheet2Xml },
    ];
    if (ageContext && ageContext.ageSummary) {
      const ageSheets = buildInventoryAgeSheets(ageContext.ageSummary, ageContext.ageRows || [], ageContext.fifoMap || null);
      sheets.push(
        { name: '店铺库龄汇总', xml: ageSheets.s3Xml },
        { name: '单品库龄诊断明细', xml: ageSheets.s4Xml },
      );
    }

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
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
      + `</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`
      + `</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
      + `<sheets>${sheets.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>`
      + `</workbook>`;

    const stylesRelId = `rId${sheets.length + 1}`;
    const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
      + `</Relationships>`;

    return buildZipStore([
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'xl/workbook.xml', data: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
      { name: 'xl/styles.xml', data: stylesXml },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: s.xml })),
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

  function buildInventoryAgeCsv(ageRows, hasCostData = false, fifoMap = null) {
    const { s4Headers, s4Matrix } = buildInventoryAgeSheets({ hasCostData, stores: [] }, ageRows, fifoMap);
    const lines = [s4Headers.join(',')];
    for (const row of s4Matrix) {
      lines.push(row.map(csvEscape).join(','));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  // ==================== 云端分类账只读桥（v0.6.0） ====================
  // 领星浏览器内的 FBA 库存分类账（/cost/center/ods/*）只对超管开放，子账号会报「暂无操作权限」。
  // 此时把同一个请求改用广州云端只读桥 https://ledger.samforo.icu：
  //   - 请求头 X-LX-Context 带当前领星登录态摘要（cookie 里的 authToken 等，只用于云端校验）；
  //   - 云端拿这份登录态向领星核对「当前可见店铺」，只返回该账号店铺权限内的分类账记录；
  //   - 仅只读，不落盘。页面登录态失效或没有网络时仍回退到原有的 FBA 货件接收批次。
  function cloudContextFromCookieString(cookieText) {
    const jar = {};
    String(cookieText || '').split(/;\s*/).forEach((part) => {
      const i = part.indexOf('=');
      if (i > 0) jar[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    });
    const authToken = jar.authToken || jar['auth-token'] || '';
    if (!authToken) return null;
    return {
      authToken,
      zid: jar.zid || '',
      uid: jar.uid || '',
      companyId: jar.company_id || jar.companyId || '',
      envKey: jar.envKey || jar.env_key || '',
    };
  }

  function encodeCloudContext(ctx) {
    const bytes = new TextEncoder().encode(JSON.stringify(ctx));
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function readCloudContext() {
    try {
      const ctx = cloudContextFromCookieString(document.cookie);
      if (!ctx) return null;
      try {
        const app = getAppVm();
        const st = app && app.$store && app.$store.state;
        if (st) {
          const mi = st.myInfo || {};
          ctx.userName = String(st.userName || '').slice(0, 60);
          ctx.loginEnv = String(mi.login_env || '');
        }
      } catch (e) {}
      return ctx;
    } catch (e) {
      return null;
    }
  }

  async function cloudLedgerPost(path, payload) {
    const ctx = readCloudContext();
    if (!ctx) throw new Error('未读取到领星登录态，无法调用云端分类账');
    if (typeof fetch !== 'function') throw new Error('当前页面不支持云端分类账请求');
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), CLOUD_LEDGER_TIMEOUT_MS) : null;
    try {
      const resp = await fetch(CLOUD_LEDGER_BASE + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LX-Context': encodeCloudContext(ctx) },
        body: JSON.stringify(payload),
        credentials: 'omit',
        signal: controller ? controller.signal : undefined,
      });
      let data = null;
      try { data = await resp.json(); } catch (e) {}
      if (!resp.ok || !data || Number(data.code) !== 1) {
        const detail = (data && (data.error || data.msg)) || `HTTP ${resp.status}`;
        throw new Error(`云端分类账：${detail}`);
      }
      return data;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const Core = {
    SCRIPT_VERSION,
    DEFAULT_CONFIG,
    CATEGORY_META,
    AGE_BUCKETS_META,
    AGE_RISK_META,
    AGE_CLEARANCE_LINE,
    AGE_FINANCIAL_LINE,
    PENDING, firstOrderText, listingScope,
    parseYMD,
    todayYMD,
    diffDays,
    addDaysYMD,
    countryToLocationCode,
    buildLedgerSlices,
    buildReceiptSlices,
    indexReceiptEvents,
    extractShipmentReceiveDate,
    indexShipmentReceipts,
    lookupReceiptEvents,
    bucketFifoLots,
    computeFifoFromReceipts,
    computeFifoBatches,
    formatFifoBatchSummary,
    percentile,
    extractOwnerFromStoreName,
    normalizeRow,
    dedupeRowsBySidMsku,
    diagnoseRow,
    summarizeDiagnosis,
    fmtPct,
    parseOptionalNumber,
    fmtRmb,
    fmtRmbExact,
    normalizeFbaAgeRow,
    indexFbaAgeRows,
    diagnoseInventoryAgeRow,
    buildInventoryAgeAnalysis,
    summarizeInventoryAge,
    formatProjectedSelloutText,
    buildDiagnosisXlsx,
    buildDiagnosisCsv,
    buildInventoryAgeCsv,
    cloudContextFromCookieString,
    encodeCloudContext,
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
  const MAXIMIZED_STORAGE_KEY = 'lx_test_diag_maximized';

  function readMaximizedPref() {
    try { return window.localStorage && window.localStorage.getItem(MAXIMIZED_STORAGE_KEY) === '1'; } catch { return false; }
  }

  function saveMaximizedPref(val) {
    try { if (window.localStorage) window.localStorage.setItem(MAXIMIZED_STORAGE_KEY, val ? '1' : '0'); } catch {}
  }

  if (window.__lxTestDiag && typeof window.__lxTestDiag.teardown === 'function') {
    try { window.__lxTestDiag.teardown(); } catch {}
  }

  const state = {
    modalOpen: false,
    maximized: readMaximizedPref(),
    loading: false,
    cancelRequested: false,
    diagnosisSeq: 0,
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
    activeTab: 'overview', // overview | details | inventory_age
    categoryFilter: 'all',
    storeFilter: 'all',
    searchKeyword: '',
    sortBy: 'priority', // priority | age_desc | vel_desc | d2fo_asc | sellable_desc | spend_desc
    page: 1,
    pageSize: 50,
    lastFetchDesc: '',
    fbaAgeLoaded: false,
    fbaAgeLoading: false,
    fbaAgeError: '',
    fbaAgeProgressText: '',
    fbaAgeFetchMeta: '',
    fbaAgeMap: new Map(),
    includeExtraFba: false,
    ageRows: [],
    ageSummary: null,
    ageRiskFilter: 'all',
    ageStoreFilter: 'all',
    ageSearchKeyword: '',
    ageSortBy: 'risk_priority',
    agePage: 1,
    fifoCache: new Map(), // key `${sid}|${msku}` -> full daily ledger fifoResult
    fifoLoadingKeys: new Set(),
    fifoErrorMap: new Map(),
    fifoDrawerKey: '',
    fifoReceiptIndex: null,
    fifoReceiptSource: '', // 'ledger' | 'shipment' | ''
    fifoLedgerVia: '', // '' | 'browser'（页面直连分类账）| 'cloud'（广州云端只读桥）
    fifoWindowStart: '',
    fifoBatchNotice: '',
    lastRenderedTab: 'overview',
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

  async function ensureSellerList(force = false) {
    if (!force && state.sellerList.length > 0) return state.sellerMap;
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

  async function postWithRetry(appVm, path, payload, retries = 1) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await appVm.$post(path, payload);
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

  function computeCoveredSids() {
    if (state.scope === 'store_all' && state.selectedStoreSid) {
      return [Number(state.selectedStoreSid)].filter(Boolean);
    }
    if (state.scope === 'all_onsale_stores') {
      return state.sellerList.map((s) => Number(s.sid)).filter(Boolean);
    }
    const set = new Set();
    for (const r of state.diagnosedRows) { if (r.sid) set.add(Number(r.sid)); }
    if (!set.size) {
      for (const r of state.rawRows) { if (r.sid) set.add(Number(r.sid)); }
    }
    return [...set];
  }

  async function fetchFbaAgeMap(coveredSids, seq, onProgress) {
    const appVm = getAppVm();
    if (!appVm || typeof appVm.$post !== 'function') {
      throw new Error('未检测到领星接口方法 $post，请刷新页面后重试');
    }
    const collected = [];
    let offset = 0;
    let total = null;
    let pageNo = 0;
    const maxPages = 50;
    const useSidFilter = state.scope !== 'all_onsale_stores' && coveredSids.length > 0 && coveredSids.length <= 20;

    while (pageNo < maxPages) {
      if (state.cancelRequested || seq !== state.diagnosisSeq) throw new Error('已取消库龄加载');
      pageNo += 1;
      const payload = {
        offset,
        length: FBA_AGE_PAGE_SIZE,
        is_hide_zero_stock: 1,
      };
      if (useSidFilter) payload.sid = coveredSids.join(',');
      if (onProgress) {
        const estPages = total != null ? Math.max(1, Math.ceil(total / FBA_AGE_PAGE_SIZE)) : '?';
        onProgress(pageNo, estPages, collected.length, total);
      }
      const res = await postWithRetry(appVm, '/api/storage/fbaLists', payload, 1);
      if (!res || Number(res.code) !== 1) {
        throw new Error(`拉取 FBA 库龄明细失败：${extractErrorMsg(res)}`);
      }
      const data = res.data || res;
      const pageList = Array.isArray(data.list) ? data.list : [];
      if (total == null) total = Number(data.total ?? pageList.length);
      for (const raw of pageList) collected.push(raw);
      if (!pageList.length) break;
      offset += pageList.length;
      if (offset >= total) break;
      await sleep(50);
    }
    if (state.cancelRequested || seq !== state.diagnosisSeq) throw new Error('已取消库龄加载');
    if (total != null && collected.length < total) {
      throw new Error('未能读取全部 FBA 库龄数据，请缩小范围后重试');
    }
    return {
      map: indexFbaAgeRows(collected, state.sellerMap),
      total: total ?? collected.length,
      fetched: collected.length,
      pagesFetched: pageNo,
    };
  }

  async function fetchFbaReceiptsBatch(fbaAgeMap, coveredSids, seq, onProgress, transport = 'browser') {
    const useCloud = transport === 'cloud';
    const appVm = getAppVm();
    if (!useCloud && (!appVm || typeof appVm.$gwPost !== 'function')) {
      throw new Error('未检测到领星网关方法 $gwPost');
    }
    const coveredSet = new Set((coveredSids || []).map(Number).filter(Boolean));
    const sellerIdSet = new Set();
    const locSet = new Set();
    let allHaveLoc = true;
    for (const f of fbaAgeMap.values()) {
      if (coveredSet.size > 0 && !coveredSet.has(Number(f.sid))) continue;
      if (f.seller_id) sellerIdSet.add(f.seller_id);
      const loc = countryToLocationCode(f.country);
      if (loc) locSet.add(loc);
      else allHaveLoc = false;
    }
    const sellerIds = [...sellerIdSet];
    if (!sellerIds.length) return { index: null, count: 0, startYmd: '' };

    const today = todayYMD();
    const { startYmd, slices } = buildReceiptSlices(today, 340, 85);
    const useLocFilter = state.scope !== 'all_onsale_stores' && allHaveLoc && locSet.size > 0 && locSet.size <= 5;
    const locations = [...locSet];
    const allRecords = [];

    for (let i = 0; i < slices.length; i++) {
      if (state.cancelRequested || seq !== state.diagnosisSeq) throw new Error('已取消库龄加载');
      const slice = slices[i];
      if (onProgress) onProgress(i + 1, slices.length, allRecords.length);
      let offset = 0;
      const length = 1000;
      let pages = 0;
      while (pages < 10) {
        pages += 1;
        const payload = {
          sellerIds,
          startDate: slice.startDate,
          endDate: slice.endDate,
          disposition: '01',
          eventTypes: ['04'],
          offset,
          length,
        };
        if (useLocFilter) payload.locations = locations;
        const res = useCloud
          ? await cloudLedgerPost('/v1/ledger/detail', payload)
          : await gwPostWithRetry(appVm, '/cost/center/ods/detail/query', payload, 1);
        if (!res || Number(res.code) !== 1) {
          throw new Error(extractErrorMsg(res));
        }
        const pageRecs = (res.data && Array.isArray(res.data.records)) ? res.data.records : [];
        allRecords.push(...pageRecs);
        const total = Number((res.data && res.data.total) || pageRecs.length);
        offset += length;
        if (pageRecs.length < length || offset >= total) break;
      }
    }
    if (state.cancelRequested || seq !== state.diagnosisSeq) throw new Error('已取消库龄加载');
    return {
      index: indexReceiptEvents(allRecords),
      count: allRecords.length,
      startYmd,
      via: transport,
    };
  }

  async function fetchFbaShipmentReceipts(coveredSids, seq, onProgress) {
    const appVm = getAppVm();
    if (!appVm || typeof appVm.$post !== 'function') {
      throw new Error('未检测到领星接口方法 $post');
    }
    const collected = [];
    let offset = 0;
    const length = 200;
    let total = null;
    let pageNo = 0;
    const useSidFilter = state.scope !== 'all_onsale_stores' && Array.isArray(coveredSids) && coveredSids.length > 0 && coveredSids.length <= 20;

    while (pageNo < 30) {
      if (state.cancelRequested || seq !== state.diagnosisSeq) throw new Error('已取消库龄加载');
      pageNo += 1;
      const payload = { offset, length };
      if (useSidFilter) payload.sids = coveredSids.join(',');
      if (onProgress) {
        const est = total != null ? Math.max(1, Math.ceil(total / length)) : '?';
        onProgress(pageNo, est, collected.length, total);
      }
      const res = await postWithRetry(appVm, '/api/fba_shipment/showShipment_v2', payload, 1);
      if (!res || Number(res.code) !== 1) {
        throw new Error(extractErrorMsg(res));
      }
      const data = res.data || res;
      const pageList = Array.isArray(data.list) ? data.list : [];
      if (total == null) total = Number(data.total ?? pageList.length);
      for (const s of pageList) collected.push(s);
      if (!pageList.length) break;
      offset += pageList.length;
      if (offset >= total) break;
      await sleep(40);
    }
    if (state.cancelRequested || seq !== state.diagnosisSeq) throw new Error('已取消库龄加载');
    const indexed = indexShipmentReceipts(collected);
    return { index: indexed.index, count: indexed.count, shipmentCount: collected.length };
  }

  function recomputeInventoryAge() {
    if (!state.fbaAgeLoaded) return;
    const coveredSids = computeCoveredSids();
    const res = buildInventoryAgeAnalysis(state.diagnosedRows, state.fbaAgeMap, {
      includeExtraFba: state.includeExtraFba,
      coveredSids,
      receiptIndex: state.fifoReceiptIndex,
      windowStartDate: state.fifoWindowStart,
      today: todayYMD(),
    });
    state.ageRows = res.rows;
    state.ageSummary = res.summary;
    state.agePage = 1;
  }

  async function loadInventoryAge(force = false) {
    if (state.loading || state.fbaAgeLoading || !state.summary) return;
    if (!force && state.fbaAgeLoaded) return;
    const seq = state.diagnosisSeq;
    state.fbaAgeLoading = true;
    state.fbaAgeError = '';
    state.fifoBatchNotice = '';
    state.fbaAgeProgressText = '正在拉取领星 FBA 库存明细…';
    renderModal();

    try {
      await ensureSellerList();
      const coveredSids = computeCoveredSids();
      const result = await fetchFbaAgeMap(coveredSids, seq, (pNo, est, got, tot) => {
        if (seq !== state.diagnosisSeq) return;
        state.fbaAgeProgressText = `正在拉取 FBA 库存明细：第 ${pNo}/${est} 页（已获取 ${got}${tot != null ? '/' + tot : ''} 条）…`;
        renderModal();
      });
      if (seq !== state.diagnosisSeq) return;
      state.fbaAgeMap = result.map;

      // 优先拉取近 340 天 FBA 入库分类账（精确到站点日）；若账号无分类账权限，先试广州云端只读桥
      // （领星 OpenAPI 分类账，按本人可见店铺鉴权），仍不可用再无缝切换 FBA 货件接收批次。
      let receiptCount = 0;
      let shipmentCount = 0;
      state.fifoReceiptSource = '';
      state.fifoLedgerVia = '';
      try {
        const recRes = await fetchFbaReceiptsBatch(result.map, coveredSids, seq, (sNo, sTotal, got) => {
          if (seq !== state.diagnosisSeq) return;
          state.fbaAgeProgressText = `正在拉取 FBA 入库批次（FIFO 核算）：第 ${sNo}/${sTotal} 时段（已获取 ${got} 条入库）…`;
          renderModal();
        });
        if (seq !== state.diagnosisSeq) return;
        state.fifoReceiptIndex = recRes.index;
        state.fifoReceiptSource = recRes.index ? 'ledger' : '';
        state.fifoLedgerVia = recRes.index ? 'browser' : '';
        state.fifoWindowStart = recRes.startYmd;
        receiptCount = recRes.count;
      } catch (recErr) {
        if (seq !== state.diagnosisSeq) return;
        const rMsg = extractErrorMsg(recErr);
        if (rMsg === '已取消库龄加载') throw recErr;
        // 浏览器无分类账权限 → 先试广州云端只读桥（领星 OpenAPI 分类账，按本人可见店铺鉴权）
        let cloudOk = false;
        try {
          const cloudRes = await fetchFbaReceiptsBatch(result.map, coveredSids, seq, (sNo, sTotal, got) => {
            if (seq !== state.diagnosisSeq) return;
            state.fbaAgeProgressText = `正在通过广州云端只读桥拉取 FBA 入库批次（FIFO 核算）：第 ${sNo}/${sTotal} 时段（已获取 ${got} 条入库）…`;
            renderModal();
          }, 'cloud');
          if (seq !== state.diagnosisSeq) return;
          state.fifoReceiptIndex = cloudRes.index;
          state.fifoReceiptSource = cloudRes.index ? 'ledger' : '';
          state.fifoLedgerVia = cloudRes.index ? 'cloud' : '';
          state.fifoWindowStart = cloudRes.startYmd;
          receiptCount = cloudRes.count;
          cloudOk = true;
        } catch (cloudErr) {
          if (seq !== state.diagnosisSeq) return;
          const cMsg = extractErrorMsg(cloudErr);
          if (cMsg === '已取消库龄加载') throw cloudErr;
        }
        if (!cloudOk) {
          // 自动切换至全员有权限的 FBA 货件接收批次（/api/fba_shipment/showShipment_v2）完成 FIFO 核算
          try {
            const shipRes = await fetchFbaShipmentReceipts(coveredSids, seq, (pNo, est, got, tot) => {
              if (seq !== state.diagnosisSeq) return;
              state.fbaAgeProgressText = `正在按 FBA 货件接收记录核算 FIFO 批次：第 ${pNo}/${est} 页（已读 ${got}${tot != null ? '/' + tot : ''} 票货件）…`;
              renderModal();
            });
            if (seq !== state.diagnosisSeq) return;
            state.fifoReceiptIndex = shipRes.index;
            state.fifoReceiptSource = shipRes.count > 0 ? 'shipment' : '';
            state.fifoWindowStart = '';
            receiptCount = shipRes.count;
            shipmentCount = shipRes.shipmentCount;
          } catch (shipErr) {
            if (seq !== state.diagnosisSeq) return;
            const sMsg = extractErrorMsg(shipErr);
            if (sMsg === '已取消库龄加载') throw shipErr;
            state.fifoReceiptIndex = null;
            state.fifoReceiptSource = '';
            state.fifoWindowStart = '';
            state.fifoBatchNotice = `当前账号暂无法读取 FBA 入库分类账与货件接收记录（${sMsg}），首页已自动降级为亚马逊库龄分段口径`;
          }
        }
      }

      state.fbaAgeLoaded = true;
      state.fbaAgeFetchMeta = state.fifoReceiptSource === 'ledger'
        ? (state.fifoLedgerVia === 'cloud'
          ? `FIFO 口径（云端分类账）· FBA库存 ${result.fetched} 条 + 近340天入库 ${receiptCount} 条`
          : `FIFO 口径（分类账）· FBA库存 ${result.fetched} 条 + 近340天入库 ${receiptCount} 条`)
        : (state.fifoReceiptSource === 'shipment'
          ? `FIFO 口径（FBA货件）· FBA库存 ${result.fetched} 条 + ${shipmentCount} 票货件 / ${receiptCount} 条接收批次`
          : `亚马逊分段口径 · 已同步 FBA 非零库存 ${result.fetched} 条`);
      state.fbaAgeProgressText = '';
      state.ageRiskFilter = 'all';
      state.ageStoreFilter = 'all';
      state.ageSearchKeyword = '';
      state.fifoCache = new Map();
      state.fifoErrorMap = new Map();
      state.fifoDrawerKey = '';
      recomputeInventoryAge();
    } catch (err) {
      if (seq !== state.diagnosisSeq) return;
      const msg = extractErrorMsg(err);
      if (msg !== '已取消库龄加载') {
        state.fbaAgeError = /权限|auth|403/i.test(msg)
          ? `${msg}（需开通领星「仓库 → FBA库存明细 → 查看」权限）`
          : msg;
      }
      state.fbaAgeProgressText = '';
    } finally {
      if (seq === state.diagnosisSeq) {
        state.fbaAgeLoading = false;
        renderModal();
      }
    }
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
    if (state.fbaAgeLoaded) recomputeInventoryAge();
  }

  function resetResults() {
    state.diagnosisSeq += 1;
    state.rawRows = [];
    state.diagnosedRows = [];
    state.summary = null;
    state.lastFetchDesc = '';
    state.searchKeyword = '';
    state.fbaAgeLoaded = false;
    state.fbaAgeLoading = false;
    state.fbaAgeError = '';
    state.fbaAgeProgressText = '';
    state.fbaAgeFetchMeta = '';
    state.fbaAgeMap = new Map();
    state.ageRows = [];
    state.ageSummary = null;
    state.ageRiskFilter = 'all';
    state.ageStoreFilter = 'all';
    state.ageSearchKeyword = '';
    state.agePage = 1;
    state.fifoCache = new Map();
    state.fifoLoadingKeys = new Set();
    state.fifoErrorMap = new Map();
    state.fifoDrawerKey = '';
    state.fifoReceiptIndex = null;
    state.fifoReceiptSource = '';
    state.fifoLedgerVia = '';
    state.fifoWindowStart = '';
    state.fifoBatchNotice = '';
  }

  async function querySingleSkuFifo(key, force = false) {
    if (!key || state.fifoLoadingKeys.has(key)) return;
    if (!force && state.fifoCache.has(key)) return;
    const row = state.ageRows.find((r) => `${r.sid}|${r.msku}` === key);
    if (!row) return;
    const appVm = getAppVm();
    if (!appVm || typeof appVm.$gwPost !== 'function') return;
    if (!row.seller_id) {
      state.fifoErrorMap.set(key, '缺少店铺 seller_id，无法查询 FBA 分类账');
      renderModal();
      return;
    }

    const seq = state.diagnosisSeq;
    state.fifoLoadingKeys.add(key);
    state.fifoErrorMap.delete(key);
    renderModal();

    try {
      const today = todayYMD();
      const { slices } = buildLedgerSlices(row, today);
      const loc = countryToLocationCode(row.country);
      const allRecords = [];
      for (const slice of slices) {
        if (seq !== state.diagnosisSeq || state.cancelRequested) return;
        let offset = 0;
        const length = 1000;
        while (offset < 5000) {
          const payload = {
            sellerIds: [row.seller_id],
            queryType: 2,
            startDate: slice.startDate,
            endDate: slice.endDate,
            mskus: [row.msku],
            disposition: '01',
            offset,
            length,
          };
          if (loc) payload.locations = [loc];
          let res = null;
          if (state.fifoLedgerVia === 'cloud') {
            // 已确认浏览器直连分类账无权限：直接走广州云端只读桥，避免每次再撞权限墙
            res = await cloudLedgerPost('/v1/ledger/summary', payload);
          } else {
            try {
              res = await gwPostWithRetry(appVm, '/cost/center/ods/summary/query', payload, 1);
              if (!res || Number(res.code) !== 1) {
                throw new Error(extractErrorMsg(res));
              }
            } catch (browserErr) {
              if (seq !== state.diagnosisSeq || state.cancelRequested) return;
              if (extractErrorMsg(browserErr) === '已取消库龄加载') throw browserErr;
              res = await cloudLedgerPost('/v1/ledger/summary', payload);
            }
          }
          const pageRecs = (res.data && Array.isArray(res.data.records)) ? res.data.records : [];
          allRecords.push(...pageRecs);
          const total = Number((res.data && res.data.total) || pageRecs.length);
          offset += length;
          if (pageRecs.length < length || offset >= total) break;
        }
      }
      if (seq !== state.diagnosisSeq) return;
      const fifo = computeFifoBatches(allRecords, today, row.ageTotalQty);
      state.fifoCache.set(key, fifo);
    } catch (err) {
      if (seq !== state.diagnosisSeq) return;
      const msg = extractErrorMsg(err);
      state.fifoErrorMap.set(key, /权限|auth|403/i.test(msg) ? `${msg}（需开通领星 FBA 库存分类账查看权限）` : msg);
    } finally {
      if (seq === state.diagnosisSeq) {
        state.fifoLoadingKeys.delete(key);
        renderModal();
      }
    }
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
      // 每次「重新诊断」/重新打开弹窗都重拉授权店铺：领星子账号的店铺权限调整后
      // 不需要刷新整个领星页面就能看到新店铺（避免沿用页面打开时的旧 sellerList）。
      await ensureSellerList(true);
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
      if (state.activeTab === 'inventory_age' && state.summary && !state.errorMsg && !state.cancelRequested) {
        loadInventoryAge();
      }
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

  function getFilteredAgeRows(riskFilter = state.ageRiskFilter) {
    const kw = state.ageSearchKeyword.trim().toLowerCase();
    const rows = state.ageRows.filter((r) => {
      if (state.ageStoreFilter !== 'all' && String(r.sid) !== String(state.ageStoreFilter)) return false;
      if (riskFilter === 'age_61_plus') {
        if (r.age61PlusQty <= 0) return false;
      } else if (riskFilter === 'age_31_plus') {
        if (r.age31PlusQty <= 0) return false;
      } else if (riskFilter === 'will_exceed_90') {
        if (!(r.willExceed90 && r.ageTotalQty > 0)) return false;
      } else if (riskFilter === 'extra_fba') {
        if (!r.isExtraFba) return false;
      } else if (riskFilter.startsWith('bucket:')) {
        const bKey = riskFilter.slice(7);
        if ((r[bKey] || 0) <= 0) return false;
      } else if (riskFilter !== 'all') {
        if (r.ageRisk !== riskFilter) return false;
      }
      if (kw) {
        const hay = `${r.msku} ${r.asin} ${r.fnsku} ${r.local_name} ${r.local_sku} ${r.seller_name} ${r.principal}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    rows.sort((a, b) => {
      if (state.ageSortBy === 'age_days_desc') {
        const fa = state.fifoCache.get(`${a.sid}|${a.msku}`);
        const fb = state.fifoCache.get(`${b.sid}|${b.msku}`);
        const da = (fa && fa.oldestAgeDays != null) ? fa.oldestAgeDays : (a.estCurrentAgeDays ?? a.oldestBucketFloor ?? -1);
        const db = (fb && fb.oldestAgeDays != null) ? fb.oldestAgeDays : (b.estCurrentAgeDays ?? b.oldestBucketFloor ?? -1);
        return db - da || b.ageTotalQty - a.ageTotalQty;
      }
      if (state.ageSortBy === 'age91_desc') return b.age91PlusQty - a.age91PlusQty || b.age61PlusQty - a.age61PlusQty || b.ageTotalQty - a.ageTotalQty;
      if (state.ageSortBy === 'age61_desc') return b.age61PlusQty - a.age61PlusQty || b.age91PlusQty - a.age91PlusQty || b.b31_60 - a.b31_60;
      if (state.ageSortBy === 'age31_desc') return b.b31_60 - a.b31_60 || b.age61PlusQty - a.age61PlusQty || b.ageTotalQty - a.ageTotalQty;
      if (state.ageSortBy === 'proj_age_desc') {
        const pa = a.selloutStalled ? 999999 : (a.projectedSelloutAge ?? -1);
        const pb = b.selloutStalled ? 999999 : (b.projectedSelloutAge ?? -1);
        return pb - pa || b.ageTotalQty - a.ageTotalQty;
      }
      if (state.ageSortBy === 'cost_desc') return (b.ageTotalCost ?? -1) - (a.ageTotalCost ?? -1) || b.ageTotalQty - a.ageTotalQty;
      if (state.ageSortBy === 'qty_desc') return b.ageTotalQty - a.ageTotalQty || b.sellable - a.sellable;
      if (state.ageSortBy === 'vel_asc') {
        const ha = a.ageTotalQty > 0 ? 0 : 1;
        const hb = b.ageTotalQty > 0 ? 0 : 1;
        return ha - hb || a.dailyVelocity - b.dailyVelocity || b.ageTotalQty - a.ageTotalQty;
      }
      const oa = AGE_RISK_META[a.ageRisk]?.order ?? 99;
      const ob = AGE_RISK_META[b.ageRisk]?.order ?? 99;
      return oa - ob || b.age91PlusQty - a.age91PlusQty || b.age61PlusQty - a.age61PlusQty || b.b31_60 - a.b31_60 || (b.ageTotalCost ?? -1) - (a.ageTotalCost ?? -1) || b.ageTotalQty - a.ageTotalQty;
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
    const ageContext = state.fbaAgeLoaded && state.ageSummary
      ? {
        ageSummary: state.ageSummary,
        ageRows: state.activeTab === 'inventory_age' ? getFilteredAgeRows() : state.ageRows,
        fifoMap: state.fifoCache,
      }
      : null;
    const bytes = buildDiagnosisXlsx(state.summary, rows, state.config, ageContext);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    triggerDownload(blob, `领星Listing测款诊断_${todayYMD().replace(/-/g, '')}.xlsx`);
  }

  function exportCsv() {
    if (!state.summary) return;
    if (state.activeTab === 'inventory_age' && state.fbaAgeLoaded && state.ageSummary) {
      const rows = getFilteredAgeRows();
      const csv = buildInventoryAgeCsv(rows, state.ageSummary.hasCostData, state.fifoCache);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      triggerDownload(blob, `领星Listing库龄预警明细_${todayYMD().replace(/-/g, '')}.csv`);
      return;
    }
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
        position: relative;
        width: min(1380px, 95vw); height: min(880px, 92vh);
        background: var(--lxtd-surface); border-radius: 14px; border: 1px solid #ccc8e6;
        box-shadow: 0 22px 74px #17163755;
        display: flex; flex-direction: column; overflow: hidden;
        transition: width 140ms ease, height 140ms ease, border-radius 140ms ease;
      }
      .lxtd-drawer-backdrop {
        position: absolute; inset: 0; z-index: 30;
        background: rgba(23, 22, 44, 0.34);
        display: flex; justify-content: flex-end;
      }
      .lxtd-drawer {
        width: min(640px, 92%); height: 100%;
        background: var(--lxtd-surface); border-left: 1px solid #c9c3e5;
        box-shadow: -12px 0 36px rgba(23, 22, 55, 0.24);
        display: flex; flex-direction: column; overflow: hidden;
      }
      .lxtd-drawer-header {
        padding: 13px 16px; background: linear-gradient(115deg, #1b2248, #30265c 66%, #452968);
        color: #fff; display: flex; align-items: flex-start; gap: 10px;
        border-bottom: 1px solid #b6a0f34d;
      }
      .lxtd-drawer-header img {
        width: 42px; height: 42px; object-fit: cover; border-radius: 6px;
        border: 1px solid rgba(255,255,255,0.22); flex-shrink: 0; background: #fff;
      }
      .lxtd-drawer-body {
        flex: 1; overflow-y: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px;
      }
      .lxtd-drawer-kpis {
        display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;
      }
      .lxtd-drawer-kpis .lxtd-kpi { padding: 9px 11px; }
      .lxtd-drawer-kpis .lxtd-kpi-val { font-size: 17px; }
      .lxtd-drawer-footer {
        padding: 9px 16px; background: #fff; border-top: 1px solid var(--lxtd-line);
        display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--lxtd-muted);
      }
      .lxtd-panel.is-maximized {
        width: 100vw; height: 100vh; max-width: 100vw; max-height: 100vh;
        border-radius: 0; border: none; box-shadow: none;
      }
      .lxtd-table-overview { max-height: 360px; }
      .lxtd-table-details { max-height: 460px; }
      .lxtd-table-age-stores { max-height: 256px; }
      .lxtd-table-age-details { max-height: 420px; }
      .lxtd-panel.is-maximized .lxtd-table-overview { max-height: none; }
      .lxtd-panel.is-maximized .lxtd-table-details { max-height: calc(100vh - 330px); min-height: 460px; }
      .lxtd-panel.is-maximized .lxtd-table-age-stores { max-height: 360px; }
      .lxtd-panel.is-maximized .lxtd-table-age-details { max-height: calc(100vh - 330px); min-height: 440px; }
      .lxtd-panel.is-maximized .lxtd-prod { max-width: 380px; }
      .lxtd-panel.is-maximized .lxtd-prod-name { max-width: 320px; }
      .lxtd-advice { font-size: 11px; color: var(--lxtd-copy); margin-top: 3px; max-width: 230px; line-height: 1.35; }
      .lxtd-advice-age { max-width: 210px; }
      .lxtd-panel.is-maximized .lxtd-advice { max-width: 360px; }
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
      .lxtd-winbtn, .lxtd-close {
        background: #a99cdd0c; border: 1px solid #a8a0ce70; color: #f5f2ff; width: 30px; height: 30px;
        border-radius: 7px; font-size: 18px; cursor: pointer; line-height: 1;
        display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
      }
      .lxtd-winbtn:hover, .lxtd-close:hover { background: #a99cdd22; }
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
      .lxtd-kpi-danger { background: #fff5f4; border-color: #efc8c6; }
      .lxtd-kpi-danger .lxtd-kpi-val { color: var(--lxtd-red); }
      .lxtd-age-toolbar {
        background: #fff; border: 1px solid var(--lxtd-line); border-radius: 9px;
        padding: 8px 12px; margin-bottom: 12px; display: flex; flex-wrap: wrap;
        gap: 10px; align-items: center; justify-content: space-between; font-size: 12px;
      }
      .lxtd-age-segs { display: flex; gap: 4px; flex-wrap: nowrap; font-variant-numeric: tabular-nums; font-size: 11px; }
      .lxtd-age-seg {
        padding: 2px 5px; border-radius: 4px; background: #f4f2fa; color: var(--lxtd-muted);
        white-space: nowrap; text-align: center; min-width: 34px;
      }
      .lxtd-age-seg.has-val { color: var(--lxtd-ink); font-weight: 600; }
      .lxtd-age-seg.seg-watch.has-val { background: #fff6df; color: var(--lxtd-amber); }
      .lxtd-age-seg.seg-danger.has-val { background: #fff0e6; color: var(--lxtd-orange); }
      .lxtd-age-seg.seg-over90.has-val { background: #fcefeb; color: var(--lxtd-red); }
      .lxtd-tip {
        cursor: help;
        text-decoration: underline dotted #a39dc4;
        text-underline-offset: 2px;
      }
      .lxtd-fifo-btn {
        margin-left: 5px; padding: 1px 6px; border-radius: 4px; font-size: 10px; font-weight: 500;
        border: 1px solid #c9c0ea; background: #f5f2fd; color: var(--lxtd-strong); cursor: pointer;
        vertical-align: 1px; line-height: 1.5;
      }
      .lxtd-fifo-btn:hover:enabled { background: #e8e1fb; border-color: #9e8de0; }
      .lxtd-fifo-btn:disabled { opacity: 0.55; cursor: wait; }
      .lxtd-fifo-tag {
        display: inline-block; padding: 0 4px; border-radius: 3px; font-size: 10px; font-weight: 600;
        background: #eaf6f0; color: var(--lxtd-green); border: 1px solid #bfe3d2; margin-right: 3px;
        vertical-align: 1px;
      }
      .lxtd-replen-tag {
        display: inline-block; padding: 0 5px; border-radius: 3px; font-size: 10px; font-weight: 600;
        background: #f0edfc; color: var(--lxtd-strong); border: 1px solid #d5ccee; margin-left: 4px;
        vertical-align: 1px;
      }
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
      .lxtd-panel [data-tone="age_over90"] { --lxtd-mark: #be514d; --lxtd-text: var(--lxtd-red); --lxtd-tint: #fcefeb; }
      .lxtd-panel [data-tone="age_danger"] { --lxtd-mark: #c46c38; --lxtd-text: var(--lxtd-orange); --lxtd-tint: #fff0e6; }
      .lxtd-panel [data-tone="age_warn_stalled"] { --lxtd-mark: #ad751c; --lxtd-text: var(--lxtd-amber); --lxtd-tint: #fff3dd; }
      .lxtd-panel [data-tone="age_watch"] { --lxtd-mark: #c18b30; --lxtd-text: var(--lxtd-amber); --lxtd-tint: #fff6df; }
      .lxtd-panel [data-tone="age_fresh"] { --lxtd-mark: #278367; --lxtd-text: var(--lxtd-green); --lxtd-tint: #eaf6f0; }
      .lxtd-panel [data-tone="extra_fba"] { --lxtd-mark: #6b5fa8; --lxtd-text: #5040b7; --lxtd-tint: #f0edfc; }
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
        <div class="lxtd-table-wrap lxtd-table-overview" style="border:none;border-radius:0;">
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
          <div class="lxtd-advice">${escHtml(r.advice)}</div>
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
          <div><span class="lxtd-tip" title="真实日均销量 = max(近30天销量, 近14天销量) ÷ min(30, 已开售天数)"><b>${r.dailyVelocity}</b> 单/天</span></div>
          <div class="lxtd-meta">14d:${r.vol14} / 30d:${r.vol30}</div>
        </td>
        <td class="lxtd-num" style="white-space:nowrap;">
          <div>可售 <b>${r.sellable}</b>${r.dos != null ? ` <span class="lxtd-tip" style="color:${r.dos < 21 ? 'var(--lxtd-red)' : 'var(--lxtd-muted)'};font-size:11px;" title="可售天数 = 当前FBA可售 ÷ 真实日均销量（从今天起还能卖几天，不含在途和预留）">(${r.dos}天)</span>` : ''}</div>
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
      <div class="lxtd-table-wrap lxtd-table-details">
        <table class="lxtd-table">
          <thead>
            <tr>
              <th>商品（MSKU / ASIN / 品名）</th>
              <th>店铺 / 站点</th>
              <th>分型与诊断建议</th>
              <th>开售 / 首单日</th>
              <th class="lxtd-num">破零耗时 / 在售</th>
              <th class="lxtd-num"><span class="lxtd-tip" title="真实日均销量 = max(近30天销量, 近14天销量) ÷ min(30, 已开售天数)">真实日均</span> / 销量</th>
              <th class="lxtd-num">可售(<span class="lxtd-tip" title="可售天数 = 当前FBA可售 ÷ 真实日均销量（从今天起还能卖几天，不含在途与预留）">可售天数</span>) / 在途</th>
              <th class="lxtd-num">售价 / 评分 / 30d广告</th>
            </tr>
          </thead>
          <tbody>${rowsHtml || '<tr><td colspan="8" style="text-align:center;color:var(--lxtd-muted);padding:28px;">当前筛选下暂无记录</td></tr>'}</tbody>
        </table>
      </div>
    `;
  }

  function renderInventoryAgeTab() {
    if (state.fbaAgeLoading) {
      return `
        <div class="lxtd-banner-load">
          <span>${escHtml(state.fbaAgeProgressText || '正在拉取领星 FBA 库存库龄明细…')}</span>
          <button type="button" class="lxtd-btn" data-act="cancel">取消</button>
        </div>
      `;
    }
    if (state.fbaAgeError) {
      return `
        <div class="lxtd-banner-err" style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
          <span>${escHtml(state.fbaAgeError)}</span>
          <button type="button" class="lxtd-btn" data-act="reload-age">重试加载库龄</button>
        </div>
      `;
    }
    if (!state.fbaAgeLoaded || !state.ageSummary) {
      return `
        <div style="text-align:center;color:var(--lxtd-muted);padding:54px 20px;">
          <div style="margin-bottom:10px;">将按当前范围读取领星「FBA库存明细」中的库龄分段、货值与供货指标（纯只读）。</div>
          <button type="button" class="lxtd-btn lxtd-btn-primary" data-act="reload-age">加载库存库龄分析</button>
        </div>
      `;
    }

    const aSum = state.ageSummary;
    const showCost = aSum.hasCostData;
    const extraHint = aSum.extraFbaCount > 0
      ? `（+${aSum.extraFbaCount} 条${aSum.extraFbaAged61PlusCount > 0 ? `，其中 <b style="color:var(--lxtd-red);">${aSum.extraFbaAged61PlusCount} 条 ≥61天</b>` : ''}）`
      : '（当前同店无额外滞销库存）';

    const ageKpiHtml = `
      <div class="lxtd-kpis">
        <div class="lxtd-kpi">
          <div class="lxtd-kpi-label">有库龄库存（${aSum.withAgeSkus} / ${aSum.activeCount} SKU）</div>
          <div class="lxtd-kpi-val">${aSum.totalAgeQty.toLocaleString('zh-CN')} <span style="font-size:12px;font-weight:500;">件</span></div>
          <div class="lxtd-kpi-sub">库龄货值：<b>${showCost ? fmtRmb(aSum.totalAgeCost) : '—'}</b></div>
        </div>
        <div class="lxtd-kpi">
          <div class="lxtd-kpi-label">0–30 天（安全期）</div>
          <div class="lxtd-kpi-val" style="color:var(--lxtd-green);">${aSum.qty0_30.toLocaleString('zh-CN')}</div>
          <div class="lxtd-kpi-sub">占比 ${aSum.totalAgeQty > 0 ? fmtPct(aSum.qty0_30 / aSum.totalAgeQty) : '—'} ｜ ${showCost ? fmtRmb(aSum.cost0_30) : '—'}</div>
        </div>
        <div class="lxtd-kpi${aSum.qty31_60 > 0 ? ' lxtd-kpi-alert' : ''}">
          <div class="lxtd-kpi-label">31–60 天（关注/预清货）</div>
          <div class="lxtd-kpi-val">${aSum.qty31_60.toLocaleString('zh-CN')}</div>
          <div class="lxtd-kpi-sub">${aSum.sku31_60} SKU ｜ ${showCost ? fmtRmb(aSum.cost31_60) : '—'}</div>
        </div>
        <div class="lxtd-kpi${aSum.qty61_90 > 0 ? ' lxtd-kpi-alert' : ''}">
          <div class="lxtd-kpi-label">61–90 天（清货警戒线）</div>
          <div class="lxtd-kpi-val">${aSum.qty61_90.toLocaleString('zh-CN')}</div>
          <div class="lxtd-kpi-sub">${aSum.sku61_90} SKU ｜ ${showCost ? fmtRmb(aSum.cost61_90) : '—'}</div>
        </div>
        <div class="lxtd-kpi${aSum.qty91Plus > 0 ? ' lxtd-kpi-danger' : ''}">
          <div class="lxtd-kpi-label">91 天+（财务扣毛利红线）</div>
          <div class="lxtd-kpi-val">${aSum.qty91Plus.toLocaleString('zh-CN')}</div>
          <div class="lxtd-kpi-sub">${aSum.sku91Plus} SKU ｜ ${showCost ? fmtRmb(aSum.cost91Plus) : '—'}</div>
        </div>
        <div class="lxtd-kpi${aSum.willExceed90Skus > 0 ? ' lxtd-kpi-alert' : ''}">
          <div class="lxtd-kpi-label" title="已超90天，或按估算当前库龄+在库件数÷真实日均销量预计超过90天才能售罄">预计超90天售罄风险</div>
          <div class="lxtd-kpi-val">${aSum.willExceed90Skus.toLocaleString('zh-CN')} <span style="font-size:12px;font-weight:500;">SKU</span></div>
          <div class="lxtd-kpi-sub">涉及 ${aSum.willExceed90Qty.toLocaleString('zh-CN')} 件 ｜ ${showCost ? fmtRmb(aSum.willExceed90Cost) : '—'}</div>
        </div>
      </div>
    `;

    const maxBucketQty = Math.max(1, ...aSum.buckets.map((b) => b.qty));
    const bucketBarsHtml = aSum.buckets.map((b) => {
      const w = b.qty > 0 ? Math.max(2, Math.round((b.qty / maxBucketQty) * 100)) : 0;
      const costPart = showCost && b.cost !== null ? ` · ${fmtRmb(b.cost)}` : '';
      return `<div class="lxtd-bar-row" data-tone="${b.tone}" data-act="set-age-risk" data-val="bucket:${b.key}" title="点击筛选含 ${escHtml(b.label)} 库存的 ${b.skuCount} 个 SKU">
        <div class="lxtd-bar-label">${escHtml(b.label)}</div>
        <div class="lxtd-bar-track"><div class="lxtd-bar-fill" style="width:${w}%;"></div></div>
        <div class="lxtd-bar-num" style="width:160px;"><b>${b.qty.toLocaleString('zh-CN')}</b> (${fmtPct(b.ratio)}${costPart})</div>
      </div>`;
    }).join('');

    const riskOrder = ['over_90', 'danger_61_90', 'warn_31_60_stalled', 'warn_31_60_slow', 'watch_31_60_ok', 'fresh_0_30', 'no_age_data'];
    const totalSkuBase = Math.max(1, aSum.activeCount);
    const riskBarsHtml = riskOrder.map((k) => {
      const m = AGE_RISK_META[k];
      const cnt = aSum.riskCounts[k] || 0;
      const w = cnt > 0 ? Math.max(2, Math.round((cnt / totalSkuBase) * 100)) : 0;
      return `<div class="lxtd-bar-row" data-tone="${m.tone}" data-act="set-age-risk" data-val="${k}">
        <div class="lxtd-bar-label" style="width:130px;">${escHtml(m.label)}</div>
        <div class="lxtd-bar-track"><div class="lxtd-bar-fill" style="width:${w}%;"></div></div>
        <div class="lxtd-bar-num"><b>${cnt}</b> (${((cnt / totalSkuBase) * 100).toFixed(1)}%)</div>
      </div>`;
    }).join('');

    const storeRowsHtml = aSum.stores.map((st) => `
      <tr class="clickable" data-act="jump-age-store" data-sid="${st.sid}" title="点击筛选该店铺单品库龄明细">
        <td><b>${escHtml(st.storeName)}</b>${st.extraFbaSkus > 0 ? `<span class="lxtd-meta"> (+${st.extraFbaSkus}停售)</span>` : ''}</td>
        <td>${escHtml(st.country)}</td>
        <td class="lxtd-num">${st.withAgeSkus} <span class="lxtd-meta">/ ${st.totalSkus}</span></td>
        <td class="lxtd-num"><b>${st.totalAgeQty.toLocaleString('zh-CN')}</b></td>
        ${showCost ? `<td class="lxtd-num">${fmtRmb(st.totalAgeCost)}</td>` : ''}
        <td class="lxtd-num">${st.qty0_30.toLocaleString('zh-CN')}</td>
        <td class="lxtd-num" style="color:${st.qty31_60 > 0 ? 'var(--lxtd-amber)' : 'var(--lxtd-muted)'};font-weight:${st.qty31_60 > 0 ? '600' : '400'};">${st.qty31_60.toLocaleString('zh-CN')}</td>
        <td class="lxtd-num" style="color:${st.qty61_90 > 0 ? 'var(--lxtd-orange)' : 'var(--lxtd-muted)'};font-weight:${st.qty61_90 > 0 ? '700' : '400'};">${st.qty61_90.toLocaleString('zh-CN')}</td>
        <td class="lxtd-num" style="color:${st.qty91Plus > 0 ? 'var(--lxtd-red)' : 'var(--lxtd-muted)'};font-weight:${st.qty91Plus > 0 ? '700' : '400'};">${st.qty91Plus.toLocaleString('zh-CN')}</td>
        <td class="lxtd-num" style="color:${(st.ratio61Plus || 0) > 0 ? 'var(--lxtd-orange)' : 'var(--lxtd-muted)'};">${fmtPct(st.ratio61Plus)}</td>
        <td class="lxtd-num" style="color:${st.willExceed90Skus > 0 ? 'var(--lxtd-orange)' : 'var(--lxtd-muted)'};font-weight:${st.willExceed90Skus > 0 ? '600' : '400'};">${st.willExceed90Skus}</td>
        <td class="lxtd-num">${st.nextMonthStorageFee != null ? `${escHtml(st.currency)}${st.nextMonthStorageFee.toFixed(2)}` : '—'}</td>
      </tr>
    `).join('');

    const filtered = getFilteredAgeRows();
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    if (state.agePage > totalPages) state.agePage = totalPages;
    const slice = filtered.slice((state.agePage - 1) * state.pageSize, state.agePage * state.pageSize);

    const agePills = [
      { id: 'all', label: `全部 (${aSum.activeCount})` },
      { id: 'over_90', tone: 'age_over90', label: `已超90天 (${aSum.riskCounts.over_90 || 0})` },
      { id: 'danger_61_90', tone: 'age_danger', label: `61–90天 (${aSum.riskCounts.danger_61_90 || 0})` },
      { id: 'age_61_plus', tone: 'age_danger', label: `≥61天合计 (${aSum.sku61Plus})` },
      { id: 'warn_31_60_stalled', tone: 'age_warn_stalled', label: `31–60天零单/滞销 (${aSum.riskCounts.warn_31_60_stalled || 0})` },
      { id: 'warn_31_60_slow', tone: 'age_watch', label: `31–60天预计超90天 (${aSum.riskCounts.warn_31_60_slow || 0})` },
      { id: 'will_exceed_90', tone: 'age_danger', label: `预计超90天风险 (${aSum.willExceed90Skus})` },
      { id: 'watch_31_60_ok', tone: 'steady_order', label: `31–60天正常动销 (${aSum.riskCounts.watch_31_60_ok || 0})` },
      { id: 'fresh_0_30', tone: 'age_fresh', label: `0–30天安全期 (${aSum.riskCounts.fresh_0_30 || 0})` },
      { id: 'no_age_data', tone: 'no_stock_idle', label: `暂无库龄 (${aSum.riskCounts.no_age_data || 0})` },
    ];
    if (state.includeExtraFba) {
      agePills.push({ id: 'extra_fba', tone: 'extra_fba', label: `停售/未纳入测款 (${aSum.extraFbaCount})` });
    }
    if (state.ageRiskFilter.startsWith('bucket:')) {
      const bKey = state.ageRiskFilter.slice(7);
      const bm = aSum.buckets.find((b) => b.key === bKey);
      if (bm) {
        agePills.splice(1, 0, { id: state.ageRiskFilter, tone: bm.tone, label: `含 ${bm.label} (${bm.skuCount})` });
      }
    }

    const agePillHtml = agePills.map((p) => {
      const active = state.ageRiskFilter === p.id;
      const tone = p.tone ? `data-tone="${p.tone}"` : '';
      return `<button type="button" class="lxtd-pill${active ? ' active' : ''}" aria-pressed="${active}" data-act="set-age-risk" data-val="${p.id}" ${tone}>${escHtml(p.label)}</button>`;
    }).join('');

    const ageStoreOptions = `<option value="all">全部店铺 (${aSum.stores.length})</option>`
      + aSum.stores.map((s) => `<option value="${s.sid}" ${String(state.ageStoreFilter) === String(s.sid) ? 'selected' : ''}>${escHtml(s.storeName)} (${s.totalSkus})</option>`).join('');

    const detailRowsHtml = slice.map((r) => {
      const riskMeta = AGE_RISK_META[r.ageRisk] || AGE_RISK_META.no_age_data;
      const asinLink = r.asin_url
        ? `<a href="${escHtml(r.asin_url)}" target="_blank" rel="noopener">${escHtml(r.asin)}</a>`
        : escHtml(r.asin);
      const sourceBadge = r.isExtraFba
        ? `<span class="lxtd-badge" data-tone="extra_fba" style="margin-left:4px;">${escHtml(r.categoryLabel)}</span>`
        : `<span class="lxtd-badge" data-tone="${escHtml(PENDING[r.pendingReason]?.tone || r.category)}" style="margin-left:4px;">${escHtml(r.categoryLabel)}</span>`;
      const bucketTip = `${r.ageBasisSource === 'fifo_receipts' ? 'FIFO库龄分段' : '亚马逊库龄分段'}：0-30天:${r.b0_30} | 31-60天:${r.b31_60} | 61-90天:${r.b61_90} | 91-180天:${r.b91_180} | 181-270天:${r.b181_270} | 271-365天:${r.b271_365} | 365+:${r.b365_plus}`;
      const rowKey = `${r.sid}|${r.msku}`;
      const ledgerFifo = state.fifoCache.get(rowKey);
      const fifo = ledgerFifo || r.fifoFromReceipts || null;
      const fifoLoading = state.fifoLoadingKeys.has(rowKey);
      const fifoErr = state.fifoErrorMap.get(rowKey);
      const canQueryFifo = r.ageTotalQty > 0 && Boolean(r.seller_id);

      let agePrimaryHtml = '';
      let ageSubPrefix = '';
      if (fifo && fifo.oldestAgeDays != null) {
        const fDaysTxt = `${fifo.oldestIsOpening ? '≥' : ''}${fifo.oldestAgeDays} 天`;
        const lotLines = fifo.lots.map((l) => `${l.isOpening ? '≤' : ''}${l.date} 剩${l.remQty}件（${l.ageDays}天${l.ref ? ' · ' + l.ref : ''}）`).join('\n');
        const fifoTip = `FIFO 先进先出剩余批次（点击「明细」在右侧抽屉查看完整批次与分类账流水）：\n${lotLines}`;
        let fDeadline = '';
        if (fifo.oldestAgeDays > AGE_FINANCIAL_LINE) {
          fDeadline = ' <span style="color:var(--lxtd-red);font-size:11px;font-weight:600;">已超90天</span>';
        } else if (fifo.daysTo60 <= 0) {
          fDeadline = ` <span style="color:var(--lxtd-red);font-size:11px;font-weight:600;">距90天剩${fifo.daysTo90}天</span>`;
        } else if (fifo.daysTo60 <= 10) {
          fDeadline = ` <span style="color:var(--lxtd-orange);font-size:11px;font-weight:600;">距60天剩${fifo.daysTo60}天</span>`;
        } else if (fifo.oldestAgeDays >= 31) {
          fDeadline = ` <span class="lxtd-meta">距60天剩${fifo.daysTo60}天</span>`;
        }
        const shortLots = fifo.lots.slice(0, 2).map((l) => `${l.isOpening ? '≤' : ''}${l.date.slice(5)}(${l.remQty})`).join(' + ')
          + (fifo.lots.length > 2 ? ` +${fifo.lots.length - 2}批` : '');
        agePrimaryHtml = `<span class="lxtd-fifo-tag">FIFO</span><span class="lxtd-tip" title="${escHtml(fifoTip)}"><b>${escHtml(fDaysTxt)}</b></span>${fDeadline}`
          + `<button type="button" class="lxtd-fifo-btn" data-act="open-fifo-drawer" data-key="${escHtml(rowKey)}" title="打开右侧抽屉查看该单品完整 FIFO 剩余批次、货件号与分类账流水">明细</button>`;
        ageSubPrefix = `入库 ${shortLots}`;
      } else if (ledgerFifo && ledgerFifo.oldestAgeDays == null) {
        const emptyTip = `已查 FBA 分类账（截至 ${ledgerFifo.latestLedgerDate || '无记录'}），未查到在库剩余批次`;
        agePrimaryHtml = `<span class="lxtd-tip" title="${escHtml(emptyTip)}"><b>${escHtml(r.oldestBucketLabel)}</b></span>`
          + `<button type="button" class="lxtd-fifo-btn" data-act="open-fifo-drawer" data-key="${escHtml(rowKey)}">FIFO明细</button>`;
        ageSubPrefix = '分类账无剩余批';
      } else {
        const isReplenished = r.ageBasisSource === 'replenished_batch';
        const estAgeTxt = isReplenished
          ? r.oldestBucketLabel
          : (r.estCurrentAgeDays != null ? `${r.estAgeIsFloor ? '≥' : ''}${r.estCurrentAgeDays} 天` : '—');
        let ageTip = '当前无在库库龄数据';
        if (r.ageBasisSource === 'on_sale_date') {
          ageTip = `按开售日期（${r.on_sale_date}，团队按FBA首次可售日维护）起算，与亚马逊「${r.oldestBucketLabel}」分段一致（单批测款与FIFO一致，与签收日差0–3天；若曾卖完首批补货，点「查FIFO」核对精确批次）`;
        } else if (r.ageBasisSource === 'bucket_floor_override') {
          ageTip = `开售日期为 ${r.on_sale_date}（在售${r.ageDays}天），但亚马逊库龄已进入「${r.oldestBucketLabel}」（签收早于开售日），按分段下限兜底；点「查FIFO」看精确入库批次`;
        } else if (isReplenished) {
          ageTip = `开售日期为 ${r.on_sale_date}（已开售${r.ageDays}天），但当前最老库存仅在「${r.oldestBucketLabel}」，说明首批已按 FIFO 售罄、在库为后续补货批次；不截断误报上限，点「查FIFO」可看精确补货入库日`;
        } else if (r.ageBasisSource === 'bucket_floor') {
          ageTip = `缺少开售日期（未维护开售时间或停售商品），按亚马逊「${r.oldestBucketLabel}」分段下限显示；点「查FIFO」看精确入库批次`;
        }
        let deadlineHtml = '';
        if (r.estCurrentAgeDays != null) {
          if (r.estCurrentAgeDays > AGE_FINANCIAL_LINE) {
            deadlineHtml = ' <span style="color:var(--lxtd-red);font-size:11px;font-weight:600;">已超90天</span>';
          } else if (r.daysTo60 <= 0) {
            deadlineHtml = ` <span style="color:var(--lxtd-red);font-size:11px;font-weight:600;">距90天剩${r.daysTo90}天</span>`;
          } else if (r.daysTo60 <= 10) {
            deadlineHtml = ` <span style="color:var(--lxtd-orange);font-size:11px;font-weight:600;">距60天剩${r.daysTo60}天</span>`;
          } else if (r.estCurrentAgeDays >= 31) {
            deadlineHtml = ` <span class="lxtd-meta">距60天剩${r.daysTo60}天</span>`;
          }
        } else if (isReplenished) {
          deadlineHtml = '<span class="lxtd-replen-tag">补货新批</span>';
        }
        const fifoBtn = canQueryFifo
          ? `<button type="button" class="lxtd-fifo-btn" data-act="query-fifo" data-key="${escHtml(rowKey)}" ${fifoLoading ? 'disabled' : ''} title="按需读取该单品 FBA 库存分类账，按先进先出（FIFO）反推每批剩余库存的精确入库日期与库龄">${fifoLoading ? '查询中…' : '查FIFO'}</button>`
          : '';
        agePrimaryHtml = `<span class="lxtd-tip" title="${escHtml(ageTip)}"><b>${escHtml(estAgeTxt)}</b></span>${deadlineHtml}${fifoBtn}`;
        ageSubPrefix = fifoErr
          ? `<span style="color:var(--lxtd-red);" title="${escHtml(fifoErr)}">FIFO查失败</span>`
          : (isReplenished ? '首批已售罄' : (r.on_sale_date ? `开售 ${r.on_sale_date.slice(5)}` : (r.estCurrentAgeDays != null ? '缺开售日' : '')));
      }
      const projTxt = formatProjectedSelloutText(r);
      const projColor = r.willExceed90 ? 'var(--lxtd-red)' : 'var(--lxtd-ink)';
      const dosTxt = r.historicalDos != null ? `${Math.round(r.historicalDos)}天` : '—';
      const stTxt = r.sellThrough != null ? r.sellThrough.toFixed(2) : '—';

      return `<tr>
        <td>
          <div class="lxtd-prod">
            ${r.image ? `<img src="${escHtml(r.image)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display='none'" alt=""/>` : ''}
            <div style="min-width:0;">
              <div><b>${escHtml(r.msku)}</b>${sourceBadge}</div>
              <div style="font-size:11px;color:var(--lxtd-copy);">${asinLink}${r.principal ? ` · ${escHtml(r.principal)}` : ''}</div>
              <div class="lxtd-prod-name" title="${escHtml(r.local_name)}">${escHtml(r.local_name)}</div>
            </div>
          </div>
        </td>
        <td style="white-space:nowrap;"><div>${escHtml(r.seller_name)}</div><div class="lxtd-meta">${escHtml(r.country)}</div></td>
        <td>
          <span class="lxtd-badge" data-tone="${escHtml(riskMeta.tone)}">${escHtml(r.ageRiskLabel)}</span>
          <div class="lxtd-advice lxtd-advice-age">${escHtml(r.ageAdvice)}</div>
        </td>
        <td title="${escHtml(bucketTip)}">
          <div class="lxtd-age-segs">
            <span class="lxtd-age-seg${r.b0_30 > 0 ? ' has-val' : ''}" title="0–30天">${r.b0_30}</span>
            <span class="lxtd-age-seg seg-watch${r.b31_60 > 0 ? ' has-val' : ''}" title="31–60天">${r.b31_60}</span>
            <span class="lxtd-age-seg seg-danger${r.b61_90 > 0 ? ' has-val' : ''}" title="61–90天">${r.b61_90}</span>
            <span class="lxtd-age-seg seg-over90${r.age91PlusQty > 0 ? ' has-val' : ''}" title="91天+">${r.age91PlusQty}</span>
          </div>
          <div class="lxtd-meta" style="margin-top:3px;">合计 <b>${r.ageTotalQty}</b> 件 · 最老 ${escHtml(r.oldestBucketLabel)}</div>
        </td>
        <td class="lxtd-num" style="white-space:nowrap;">
          <div>${agePrimaryHtml}</div>
          <div style="font-size:11px;color:${projColor};font-weight:${r.willExceed90 ? '600' : '400'};">${ageSubPrefix ? `<span class="lxtd-meta" style="font-weight:400;">${ageSubPrefix} · </span>` : ''}<span class="lxtd-tip" title="预计售罄库龄 = 当前最老批次库龄 + 库龄总件数 ÷ 真实日均销量（卖完时最老批次达到的库龄，已含累计库龄；不是从今天起算的可售天数）">售罄：${escHtml(projTxt)}</span></div>
        </td>
        <td class="lxtd-num" style="white-space:nowrap;">
          <div><b>${showCost ? fmtRmbExact(r.ageTotalCost) : '—'}</b></div>
          <div class="lxtd-meta">${r.nextMonthStorageFee != null ? `下月仓费 ${escHtml(r.currency)}${r.nextMonthStorageFee.toFixed(2)}` : (r.healthStatus || '—')}</div>
        </td>
        <td class="lxtd-num" style="white-space:nowrap;">
          <div>
            <span class="lxtd-tip" title="真实日均销量 = max(近30天销量, 近14天销量) ÷ min(30, 已开售天数)"><b>${r.dailyVelocity}</b> 单/天</span>
            <span class="lxtd-meta"> · </span>
            <span class="lxtd-tip" style="color:${r.dos != null && r.dos < 21 ? 'var(--lxtd-red)' : 'var(--lxtd-ink)'};" title="可售天数 = 当前FBA可售 ÷ 真实日均销量（从今天起还能卖几天，不含在途与预留）">可售天数 <b>${r.dos != null ? r.dos + '天' : '—'}</b></span>
          </div>
          <div class="lxtd-meta">
            <span class="lxtd-tip" title="亚马逊历史供货天数（取近30天短期与近90天长期中的较大值：日均库存÷日均发货；低于28天可能触发低量库存费）">历史DOS ${escHtml(dosTxt)}</span>
            <span> · </span>
            <span class="lxtd-tip" title="亚马逊FBA售罄率 = 过去90天已售出库件数 ÷ 过去90天日均在库可售件数（比值/倍数，非百分比；≥2.0较健康）">售罄率 ${escHtml(stTxt)}</span>
          </div>
        </td>
        <td class="lxtd-num" style="white-space:nowrap;">
          <div>可售 <b>${r.sellable}</b></div>
          <div class="lxtd-meta">在途 ${r.inbound} · 预留 ${r.reserved}</div>
        </td>
      </tr>`;
    }).join('');

    return `
      <div class="lxtd-age-toolbar">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-weight:500;">
            <input type="checkbox" data-field="includeExtraFba" ${state.includeExtraFba ? 'checked' : ''}/>
            含同店停售/无在售 FBA 滞销库存
          </label>
          <span class="lxtd-meta">${extraHint}</span>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span class="lxtd-meta">60天最晚启动清货 · 90天财务扣毛利红线${state.fbaAgeFetchMeta ? ` ｜ ${escHtml(state.fbaAgeFetchMeta)}` : ''}</span>
          <button type="button" class="lxtd-btn" data-act="reload-age">刷新库龄</button>
        </div>
      </div>

      ${state.fifoBatchNotice ? `<div class="lxtd-banner-err" style="background:#fffbf2;border-color:#f0daba;color:var(--lxtd-amber);">${escHtml(state.fifoBatchNotice)}</div>` : ''}

      ${ageKpiHtml}

      <div class="lxtd-charts">
        <div class="lxtd-card">
          <div class="lxtd-card-title">FBA 库龄分段结构（${aSum.fifoMatchedSkus > 0 ? `FIFO 精确口径 ${aSum.fifoMatchedSkus}/${aSum.withAgeSkus} SKU` : '亚马逊分段口径'} · 点击分段筛选明细）</div>
          ${bucketBarsHtml}
          <div style="font-size:11px;color:var(--lxtd-muted);margin-top:6px;">
            ≥61天合计：<b>${aSum.qty61Plus.toLocaleString('zh-CN')} 件</b>（${fmtPct(aSum.ratio61Plus)}，${aSum.sku61Plus} SKU${showCost ? `，货值 ${fmtRmb(aSum.cost61Plus)}` : ''}）
          </div>
        </div>
        <div class="lxtd-card">
          <div class="lxtd-card-title">库龄风险 × 测款动销分型（点击任意条筛选明细）</div>
          ${riskBarsHtml}
        </div>
      </div>

      <div class="lxtd-card" style="padding:0;overflow:hidden;margin-bottom:14px;">
        <div style="padding:10px 14px;border-bottom:1px solid var(--lxtd-line);display:flex;justify-content:space-between;align-items:center;">
          <span class="lxtd-card-title" style="margin:0;">各店铺库龄横向对比（点击店铺行筛选下方明细）</span>
          <span class="lxtd-meta">按 91天+ / 61–90天 / 31–60天 件数优先排序；下月预估仓储费按各店原币汇总</span>
        </div>
        <div class="lxtd-table-wrap lxtd-table-age-stores" style="border:none;border-radius:0;">
          <table class="lxtd-table">
            <thead>
              <tr>
                <th>店铺名称</th><th>站点</th><th class="lxtd-num">有库龄 SKU</th><th class="lxtd-num">库龄总件数</th>
                ${showCost ? '<th class="lxtd-num">库龄货值(¥)</th>' : ''}
                <th class="lxtd-num">0–30天</th><th class="lxtd-num">31–60天</th><th class="lxtd-num">61–90天</th><th class="lxtd-num">91天+</th>
                <th class="lxtd-num">≥61天占比</th><th class="lxtd-num">预计超90天</th><th class="lxtd-num">下月预估仓费</th>
              </tr>
            </thead>
            <tbody>${storeRowsHtml || `<tr><td colspan="${showCost ? 12 : 11}" style="text-align:center;color:var(--lxtd-muted);padding:20px;">暂无符合条件的数据</td></tr>`}</tbody>
          </table>
        </div>
      </div>

      <div class="lxtd-meta" data-role="age-metric-defs" style="line-height:1.7;margin:-2px 0 10px;">
        <b>指标口径：</b>可售天数 = 当前 FBA 可售 ÷ 真实日均销量（从今天起还能卖几天，不含在途与预留）；预计售罄库龄（行内「售罄：X 天」）= 当前最老批次库龄 + 库龄总件数 ÷ 真实日均销量（卖完时最老批次达到的库龄，已含累计库龄，通常会大于可售天数）。没有 FIFO 明细时用开售日期与库龄段估算（可能偏低）。
      </div>

      <div id="lxtd-age-detail-anchor" class="lxtd-pills">${agePillHtml}</div>
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap;font-size:12px;">
        <select data-field="ageStoreFilter">${ageStoreOptions}</select>
        <input type="text" data-field="ageSearchKeyword" value="${escHtml(state.ageSearchKeyword)}" placeholder="搜索 MSKU / ASIN / FNSKU / 品名 / 负责人…" style="width:260px;"/>
        <span style="color:var(--lxtd-muted);">排序：</span>
        <select data-field="ageSortBy">
          <option value="risk_priority" ${state.ageSortBy === 'risk_priority' ? 'selected' : ''}>默认库龄风险优先级（91天+/61-90/31-60滞销靠前）</option>
          <option value="age_days_desc" ${state.ageSortBy === 'age_days_desc' ? 'selected' : ''}>库龄天数 从高到低</option>
          <option value="age91_desc" ${state.ageSortBy === 'age91_desc' ? 'selected' : ''}>91天+件数 从高到低</option>
          <option value="age61_desc" ${state.ageSortBy === 'age61_desc' ? 'selected' : ''}>61天+件数 从高到低</option>
          <option value="age31_desc" ${state.ageSortBy === 'age31_desc' ? 'selected' : ''}>31–60天件数 从高到低</option>
          <option value="proj_age_desc" ${state.ageSortBy === 'proj_age_desc' ? 'selected' : ''}>预计售罄库龄 从高到低</option>
          ${showCost ? `<option value="cost_desc" ${state.ageSortBy === 'cost_desc' ? 'selected' : ''}>库龄货值 从高到低</option>` : ''}
          <option value="qty_desc" ${state.ageSortBy === 'qty_desc' ? 'selected' : ''}>库龄总件数 从高到低</option>
          <option value="vel_asc" ${state.ageSortBy === 'vel_asc' ? 'selected' : ''}>真实日均销量 从低到高</option>
        </select>
        <span style="margin-left:auto;color:var(--lxtd-muted);">命中 <b>${filtered.length}</b> 条 ｜ 第 ${state.agePage}/${totalPages} 页</span>
        <button type="button" class="lxtd-btn" data-act="age-prev-page" ${state.agePage <= 1 ? 'disabled' : ''}>上一页</button>
        <button type="button" class="lxtd-btn" data-act="age-next-page" ${state.agePage >= totalPages ? 'disabled' : ''}>下一页</button>
      </div>
      <div class="lxtd-table-wrap lxtd-table-age-details">
        <table class="lxtd-table">
          <thead>
            <tr>
              <th>商品（MSKU / ASIN / 测款分型）</th>
              <th>店铺 / 站点</th>
              <th>库龄风险与处置建议</th>
              <th>库龄分段（${aSum.fifoMatchedSkus > 0 ? 'FIFO：' : ''}0-30 / 31-60 / 61-90 / 91+）</th>
              <th class="lxtd-num" title="首页库龄分段与天数已直接按领星 FBA 入库分类账先进先出（FIFO）反推；无分类账记录时自动回退开售日期与亚马逊分段；点击行内「明细」在右侧抽屉查看完整剩余批次、货件号与进出流水。预计售罄库龄 = 当前最老批次库龄 + 库龄总件数 ÷ 真实日均销量（卖完时最老批次达到的库龄）">
                <span class="lxtd-tip">FIFO 库龄天数 / 预计售罄</span>
              </th>
              <th class="lxtd-num">库龄货值 / 下月仓费</th>
              <th class="lxtd-num" title="真实日均=近30/14天较大销量÷实际开售天数(上限30)；可售天数=当前FBA可售÷真实日均(从今天起算，不含在途/预留)；历史DOS=亚马逊30/90天历史供货天数较大值(低量库存费口径)；售罄率=90天出库÷日均库存比值">
                <span class="lxtd-tip">真实日均 / 可售天数 / 历史DOS</span>
              </th>
              <th class="lxtd-num">可售 / 在途 / 预留</th>
            </tr>
          </thead>
          <tbody>${detailRowsHtml || '<tr><td colspan="8" style="text-align:center;color:var(--lxtd-muted);padding:28px;">当前筛选下暂无记录</td></tr>'}</tbody>
        </table>
      </div>
    `;
  }

  function renderFifoDrawer() {
    if (!state.fifoDrawerKey) return '';
    const key = state.fifoDrawerKey;
    const row = state.ageRows.find((r) => `${r.sid}|${r.msku}` === key);
    if (!row) return '';
    const ledgerFifo = state.fifoCache.get(key) || null;
    const receiptFifo = row.fifoFromReceipts || null;
    const fifo = receiptFifo || ledgerFifo || null;
    const isLoading = state.fifoLoadingKeys.has(key);
    const err = state.fifoErrorMap.get(key);
    const showCost = Boolean(state.ageSummary && state.ageSummary.hasCostData);
    const asinLink = row.asin_url
      ? `<a href="${escHtml(row.asin_url)}" target="_blank" rel="noopener" style="color:#d8d1ff;">${escHtml(row.asin)}</a>`
      : escHtml(row.asin);

    let bodyHtml = '';
    if (!fifo && isLoading) {
      bodyHtml = `
        <div class="lxtd-banner-load" style="margin:0;">
          <span>正在读取 <b>${escHtml(row.msku)}</b> 的领星 FBA 库存分类账并按 FIFO 反推剩余批次…</span>
        </div>
      `;
    } else if (!fifo && err) {
      bodyHtml = `
        <div class="lxtd-banner-err" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:10px;">
          <span>${escHtml(err)}</span>
          <button type="button" class="lxtd-btn" data-act="query-fifo-refresh" data-key="${escHtml(key)}">重试</button>
        </div>
      `;
    } else if (fifo) {
      const oldestTxt = fifo.oldestAgeDays != null ? `${fifo.oldestIsOpening ? '≥' : ''}${fifo.oldestAgeDays} 天` : '无剩余批';
      let deadlineVal = '—';
      let deadlineSub = '暂无在库批次';
      let deadlineCls = '';
      if (fifo.oldestAgeDays != null) {
        if (fifo.oldestAgeDays > AGE_FINANCIAL_LINE) {
          deadlineVal = '已超 90 天红线';
          deadlineSub = `超出财务扣毛利线 ${fifo.oldestAgeDays - AGE_FINANCIAL_LINE} 天`;
          deadlineCls = ' lxtd-kpi-danger';
        } else if (fifo.daysTo60 <= 0) {
          deadlineVal = `距 90 天剩 ${fifo.daysTo90} 天`;
          deadlineSub = `已过 60 天清货线 ${Math.abs(fifo.daysTo60)} 天`;
          deadlineCls = ' lxtd-kpi-danger';
        } else if (fifo.daysTo60 <= 10) {
          deadlineVal = `距 60 天剩 ${fifo.daysTo60} 天`;
          deadlineSub = `距 90 天财务红线剩 ${fifo.daysTo90} 天`;
          deadlineCls = ' lxtd-kpi-alert';
        } else {
          deadlineVal = `距 60 天剩 ${fifo.daysTo60} 天`;
          deadlineSub = `距 90 天财务红线剩 ${fifo.daysTo90} 天`;
        }
      }
      const totalFifoQty = fifo.lots.reduce((s, l) => s + l.remQty, 0);
      const amz = row.amzBuckets || { b0_30: 0, b31_60: 0, b61_90: 0, b91_180: 0, b181_270: 0, b271_365: 0, b365_plus: 0, ageTotalQty: 0 };
      const amz91Plus = amz.b91_180 + amz.b181_270 + amz.b271_365 + amz.b365_plus;

      const lotRowsHtml = fifo.lots.map((l, idx) => {
        let tone = 'age_fresh';
        let label = '0–30天安全';
        if (l.ageDays > AGE_FINANCIAL_LINE) { tone = 'age_over90'; label = '已超90天'; }
        else if (l.ageDays > AGE_CLEARANCE_LINE) { tone = 'age_danger'; label = '61–90天清货'; }
        else if (l.daysTo60 <= 10) { tone = 'age_warn_stalled'; label = '临近60天线'; }
        else if (l.ageDays >= 31) { tone = 'age_watch'; label = '31–60天关注'; }
        const refMeta = l.ref || l.fc
          ? `<div class="lxtd-meta">${escHtml(l.ref || '')}${l.fc ? ` · ${escHtml(l.fc)}` : ''}</div>`
          : '';
        return `<tr>
          <td>
            <div><b>${l.isOpening ? '≤' : ''}${escHtml(l.date)}</b>${idx === 0 ? ' <span class="lxtd-fifo-tag">最老</span>' : ''}${l.isOpening ? ' <span class="lxtd-meta">(窗口前)</span>' : ''}</div>
            ${refMeta}
          </td>
          <td class="lxtd-num">${l.origQty}</td>
          <td class="lxtd-num"><b>${l.remQty}</b></td>
          <td class="lxtd-num"><b>${l.isOpening ? '≥' : ''}${l.ageDays} 天</b></td>
          <td class="lxtd-num" style="color:${l.daysTo60 <= 0 ? 'var(--lxtd-red)' : (l.daysTo60 <= 10 ? 'var(--lxtd-orange)' : 'var(--lxtd-ink)')};">${l.daysTo60 <= 0 ? `已过${Math.abs(l.daysTo60)}天` : `剩${l.daysTo60}天`}</td>
          <td class="lxtd-num" style="color:${l.daysTo90 <= 0 ? 'var(--lxtd-red)' : 'var(--lxtd-ink)'};">${l.daysTo90 <= 0 ? `已超${Math.abs(l.daysTo90)}天` : `剩${l.daysTo90}天`}</td>
          <td><span class="lxtd-badge" data-tone="${tone}">${label}</span></td>
        </tr>`;
      }).join('');

      let ledgerCardBody = '';
      if (isLoading) {
        ledgerCardBody = '<tr><td colspan="7" style="text-align:center;color:var(--lxtd-strong);padding:16px;">正在加载领星 FBA 每日进出流水…</td></tr>';
      } else if (err) {
        const isPermErr = /权限|auth|403/i.test(err);
        ledgerCardBody = isPermErr && receiptFifo
          ? '<tr><td colspan="7" style="text-align:center;color:var(--lxtd-muted);padding:14px;">当前账号未开通 FBA 分类账每日流水权限；上方剩余 FIFO 批次已基于「FBA 货件接收记录」核算完成</td></tr>'
          : `<tr><td colspan="7" style="text-align:center;color:var(--lxtd-red);padding:14px;">${escHtml(err)} <button type="button" class="lxtd-fifo-btn" data-act="query-fifo-refresh" data-key="${escHtml(key)}">重试</button></td></tr>`;
      } else if (ledgerFifo && ledgerFifo.recentEvents && ledgerFifo.recentEvents.length) {
        ledgerCardBody = ledgerFifo.recentEvents.map((ev) => `<tr>
          <td style="white-space:nowrap;">${escHtml(ev.date)}</td>
          <td class="lxtd-num">${ev.startBal}</td>
          <td class="lxtd-num" style="color:${ev.receipts > 0 ? 'var(--lxtd-green)' : 'var(--lxtd-muted)'};font-weight:${ev.receipts > 0 ? '600' : '400'};">${ev.receipts > 0 ? `+${ev.receipts}` : '0'}</td>
          <td class="lxtd-num" style="color:${ev.custShip > 0 ? 'var(--lxtd-ink)' : 'var(--lxtd-muted)'};">${ev.custShip > 0 ? `-${ev.custShip}` : '0'}</td>
          <td class="lxtd-num" style="color:${ev.posAdj > 0 ? 'var(--lxtd-primary)' : 'var(--lxtd-muted)'};">${ev.posAdj > 0 ? `+${ev.posAdj}` : '0'}</td>
          <td class="lxtd-num" style="color:${ev.otherOut > 0 ? 'var(--lxtd-orange)' : 'var(--lxtd-muted)'};">${ev.otherOut > 0 ? `-${ev.otherOut}` : '0'}</td>
          <td class="lxtd-num"><b>${ev.endBal}</b></td>
        </tr>`).join('');
      } else {
        ledgerCardBody = '<tr><td colspan="7" style="text-align:center;color:var(--lxtd-muted);padding:16px;">暂无库存变动流水</td></tr>';
      }

      const flowKpiVal = ledgerFifo
        ? `+${ledgerFifo.totalReceipts} <span style="font-size:13px;color:var(--lxtd-muted);">/</span> -${ledgerFifo.totalOutflows}`
        : `近340天入库 +${fifo.totalReceipts}`;
      const flowKpiSub = ledgerFifo
        ? `分类账 ${ledgerFifo.windowStartDate || '—'} ~ ${ledgerFifo.latestLedgerDate || '—'}${ledgerFifo.reconciledLagQty > 0 ? `（含滞后扣减${ledgerFifo.reconciledLagQty}件）` : ''}`
        : `入库明细统计自 ${fifo.windowStartDate || '—'} 起`;

      bodyHtml = `
        <div class="lxtd-drawer-kpis">
          <div class="lxtd-kpi">
            <div class="lxtd-kpi-label">最老批次 FIFO 库龄</div>
            <div class="lxtd-kpi-val" style="color:var(--lxtd-primary);">${escHtml(oldestTxt)}</div>
            <div class="lxtd-kpi-sub">${fifo.oldestDate ? `最老入库日：${fifo.oldestIsOpening ? '≤' : ''}${escHtml(fifo.oldestDate)}` : '暂无在库批次'}</div>
          </div>
          <div class="lxtd-kpi${deadlineCls}">
            <div class="lxtd-kpi-label">60 / 90 天红线倒计时</div>
            <div class="lxtd-kpi-val">${escHtml(deadlineVal)}</div>
            <div class="lxtd-kpi-sub">${escHtml(deadlineSub)}</div>
          </div>
          <div class="lxtd-kpi">
            <div class="lxtd-kpi-label">当前 FIFO 剩余批次</div>
            <div class="lxtd-kpi-val">${fifo.batchCount} 批 <span style="font-size:12px;font-weight:500;">/ ${totalFifoQty} 件</span></div>
            <div class="lxtd-kpi-sub">FBA 可售 ${row.sellable} 件 · 预留 ${row.reserved} 件 · 在途 ${row.inbound} 件</div>
          </div>
          <div class="lxtd-kpi">
            <div class="lxtd-kpi-label">区间入库 / 出库概况</div>
            <div class="lxtd-kpi-val">${flowKpiVal}</div>
            <div class="lxtd-kpi-sub">${escHtml(flowKpiSub)}</div>
          </div>
        </div>

        <div class="lxtd-card" style="padding:0;overflow:hidden;">
          <div style="padding:9px 12px;border-bottom:1px solid var(--lxtd-line);display:flex;justify-content:space-between;align-items:center;">
            <span class="lxtd-card-title" style="margin:0;">当前剩余 FIFO 批次明细（最老在前）</span>
            <span class="lxtd-meta">附 FBA 货件号与入库仓代码</span>
          </div>
          <div class="lxtd-table-wrap" style="border:none;border-radius:0;max-height:230px;">
            <table class="lxtd-table">
              <thead>
                <tr>
                  <th>入库日期 / 货件号</th><th class="lxtd-num">原批入库</th><th class="lxtd-num">FIFO剩余</th>
                  <th class="lxtd-num">已存放</th><th class="lxtd-num">距60天线</th><th class="lxtd-num">距90天线</th><th>状态</th>
                </tr>
              </thead>
              <tbody>${lotRowsHtml || '<tr><td colspan="7" style="text-align:center;color:var(--lxtd-muted);padding:16px;">未查到剩余在库批次</td></tr>'}</tbody>
            </table>
          </div>
        </div>

        <div class="lxtd-card" style="padding:10px 12px;">
          <div class="lxtd-card-title" style="margin-bottom:8px;">FIFO 精确分段 vs 亚马逊原始分段核对</div>
          <div style="display:flex;flex-direction:column;gap:6px;font-size:12px;margin-bottom:6px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="lxtd-fifo-tag" style="margin:0;">FIFO口径</span>
              <div class="lxtd-age-segs">
                <span class="lxtd-age-seg${row.b0_30 > 0 ? ' has-val' : ''}">0-30天: ${row.b0_30}</span>
                <span class="lxtd-age-seg seg-watch${row.b31_60 > 0 ? ' has-val' : ''}">31-60天: ${row.b31_60}</span>
                <span class="lxtd-age-seg seg-danger${row.b61_90 > 0 ? ' has-val' : ''}">61-90天: ${row.b61_90}</span>
                <span class="lxtd-age-seg seg-over90${row.age91PlusQty > 0 ? ' has-val' : ''}">91天+: ${row.age91PlusQty}</span>
              </div>
              <span class="lxtd-meta">货值 <b>${showCost ? fmtRmbExact(row.ageTotalCost) : '—'}</b></span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="lxtd-meta" style="min-width:52px;">亚马逊原表</span>
              <div class="lxtd-age-segs">
                <span class="lxtd-age-seg${amz.b0_30 > 0 ? ' has-val' : ''}">0-30天: ${amz.b0_30}</span>
                <span class="lxtd-age-seg seg-watch${amz.b31_60 > 0 ? ' has-val' : ''}">31-60天: ${amz.b31_60}</span>
                <span class="lxtd-age-seg seg-danger${amz.b61_90 > 0 ? ' has-val' : ''}">61-90天: ${amz.b61_90}</span>
                <span class="lxtd-age-seg seg-over90${amz91Plus > 0 ? ' has-val' : ''}">91天+: ${amz91Plus}</span>
              </div>
              <span class="lxtd-meta">合计 ${amz.ageTotalQty} 件</span>
            </div>
          </div>
          <div class="lxtd-meta" style="line-height:1.7;">
            开售日期：<b>${escHtml(row.on_sale_date || '—')}</b> ｜ 真实日均：<b>${row.dailyVelocity} 单/天</b> ｜ 可售天数：<b>${row.dos != null ? row.dos + '天' : '—'}</b> ｜ 历史DOS：<b>${row.historicalDos != null ? Math.round(row.historicalDos) + '天' : '—'}</b> ｜ 售罄率：<b>${row.sellThrough != null ? row.sellThrough.toFixed(2) : '—'}</b>
          </div>
        </div>

        <div class="lxtd-card" style="padding:0;overflow:hidden;">
          <div style="padding:9px 12px;border-bottom:1px solid var(--lxtd-line);display:flex;justify-content:space-between;align-items:center;">
            <span class="lxtd-card-title" style="margin:0;">${state.fifoLedgerVia === 'cloud' ? '云端 ' : ''}FBA 库存分类账每日进出流水${ledgerFifo && ledgerFifo.recentEvents ? `（最近 ${ledgerFifo.recentEvents.length} 条变动）` : ''}</span>
            <span class="lxtd-meta">可售品 disposition=01 · 倒序</span>
          </div>
          <div class="lxtd-table-wrap" style="border:none;border-radius:0;max-height:220px;">
            <table class="lxtd-table">
              <thead>
                <tr>
                  <th>日期</th><th class="lxtd-num">期初</th><th class="lxtd-num">入库</th>
                  <th class="lxtd-num">买家出库</th><th class="lxtd-num">退货/盘盈</th><th class="lxtd-num">其他扣减</th><th class="lxtd-num">期末</th>
                </tr>
              </thead>
              <tbody>${ledgerCardBody}</tbody>
            </table>
          </div>
        </div>
      `;
    }

    return `
      <div class="lxtd-drawer-backdrop" data-act="drawer-backdrop">
        <div class="lxtd-drawer" role="dialog" aria-label="单品 FIFO 批次库龄明细">
          <div class="lxtd-drawer-header">
            ${row.image ? `<img src="${escHtml(row.image)}" referrerpolicy="no-referrer" onerror="this.style.display='none'" alt=""/>` : ''}
            <div style="min-width:0;flex:1;">
              <div style="font-size:15px;font-weight:650;word-break:break-all;">${escHtml(row.msku)}</div>
              <div style="font-size:11px;color:#d6d2f2;margin-top:2px;">${asinLink}${row.fnsku ? ` · FNSKU ${escHtml(row.fnsku)}` : ''} · ${escHtml(row.seller_name)}（${escHtml(row.country)}）</div>
              ${row.local_name ? `<div style="font-size:11px;color:#bdb7e6;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escHtml(row.local_name)}">${escHtml(row.local_name)}</div>` : ''}
            </div>
            <button type="button" class="lxtd-btn" style="background:#a99cdd1c;border-color:#a8a0ce70;color:#fff;padding:4px 9px;" data-act="query-fifo-refresh" data-key="${escHtml(key)}" ${isLoading ? 'disabled' : ''}>${isLoading ? '刷新中…' : '刷新流水'}</button>
            <button type="button" class="lxtd-close" data-act="close-fifo-drawer" title="关闭抽屉 (ESC)">×</button>
          </div>
          <div class="lxtd-drawer-body">${bodyHtml}</div>
          <div class="lxtd-drawer-footer">
            <span>来源：${state.fifoLedgerVia === 'cloud' ? '领星 FBA 库存分类账 · 广州云端只读桥（OpenAPI）' : '领星 FBA 入库明细与库存分类账'}（先进先出 FIFO 核算，纯只读）</span>
            <button type="button" class="lxtd-btn" data-act="close-fifo-drawer">关闭抽屉</button>
          </div>
        </div>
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

    const maxIcon = state.maximized
      ? '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="8.5" height="8.5" rx="1.2"/><path d="M5.5 5V3.7c0-.7.5-1.2 1.2-1.2h6.1c.7 0 1.2.5 1.2 1.2v6.1c0 .7-.5 1.2-1.2 1.2H11"/></svg>'
      : '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="2.5" width="11" height="11" rx="1.4"/></svg>';

    const prevSameTab = overlay.querySelector('.lxtd-body') && state.lastRenderedTab === state.activeTab;
    const prevBodyScroll = prevSameTab ? overlay.querySelector('.lxtd-body').scrollTop : 0;
    const prevTableScrolls = prevSameTab ? [...overlay.querySelectorAll('.lxtd-table-wrap')].map((el) => el.scrollTop) : [];
    const prevDrawerScroll = overlay.querySelector('.lxtd-drawer-body') ? overlay.querySelector('.lxtd-drawer-body').scrollTop : 0;

    overlay.innerHTML = `
      <div class="lxtd-panel${state.maximized ? ' is-maximized' : ''}">
        <div class="lxtd-header">
          <span class="lxtd-brand" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 20h18M6 16v-4m6 4V9m6 7V6M3 9l5-4 4 1 7-4"/>
            </svg>
          </span>
          <div>
            <div class="lxtd-title">Listing 测款诊断助手</div>
            <div class="lxtd-sub">基于开售时间 × 首单时间 × 真实日均销量 × 广告库存 × FBA 库龄，输出同龄破零率、店铺对比、沉默款清单与库龄超龄预警（仅读取当前账号可见数据）</div>
          </div>
          <span class="lxtd-version">v${SCRIPT_VERSION} · 纯只读</span>
          <button type="button" class="lxtd-winbtn" data-act="toggle-max" aria-pressed="${state.maximized}" title="${state.maximized ? '还原窗口' : '最大化窗口'}">${maxIcon}</button>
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
              <button type="button" class="lxtd-tab ${state.activeTab === 'inventory_age' ? 'active' : ''}" data-act="tab" data-val="inventory_age">库龄结构与超龄预警${state.fbaAgeLoading ? ' (加载中…)' : (state.fbaAgeLoaded && state.ageSummary ? ` (${state.ageSummary.activeCount} 条)` : '')}</button>
            </div>
            ${state.activeTab === 'overview' ? renderOverviewTab(sum) : (state.activeTab === 'details' ? renderDetailsTab(sum) : renderInventoryAgeTab())}
          ` : (!state.loading ? '<div style="text-align:center;color:var(--lxtd-muted);padding:60px 20px;">点击上方「重新诊断」拉取当前范围 Listing 开展测款诊断。</div>' : '')}
        </div>

        <div class="lxtd-footer">
          <div>${escHtml(state.progressText || (state.lastFetchDesc ? `当前数据：${state.lastFetchDesc}` : '就绪'))}</div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="lxtd-btn" data-act="export-csv" ${!sum || state.loading || (state.activeTab === 'inventory_age' && (!state.fbaAgeLoaded || state.fbaAgeLoading)) ? 'disabled' : ''}>${state.activeTab === 'inventory_age' ? '导出库龄明细 CSV' : '导出明细 CSV'}</button>
            <button type="button" class="lxtd-btn lxtd-btn-primary" data-act="export-xlsx" ${!sum || state.loading || (state.activeTab === 'inventory_age' && state.fbaAgeLoading) ? 'disabled' : ''}>${state.fbaAgeLoaded && state.ageSummary ? '导出四表 Excel (.xlsx)' : '导出双表 Excel (.xlsx)'}</button>
            <button type="button" class="lxtd-btn" data-act="close">关闭</button>
          </div>
        </div>
        ${renderFifoDrawer()}
      </div>
    `;
    state.lastRenderedTab = state.activeTab;
    if (prevSameTab) {
      const bodyEl = overlay.querySelector('.lxtd-body');
      if (bodyEl) bodyEl.scrollTop = prevBodyScroll;
      const curTables = overlay.querySelectorAll('.lxtd-table-wrap');
      for (let i = 0; i < Math.min(curTables.length, prevTableScrolls.length); i++) {
        curTables[i].scrollTop = prevTableScrolls[i];
      }
    }
    const drawerBodyEl = overlay.querySelector('.lxtd-drawer-body');
    if (drawerBodyEl && prevDrawerScroll > 0) drawerBodyEl.scrollTop = prevDrawerScroll;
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
    else if (act === 'toggle-max') {
      state.maximized = !state.maximized;
      saveMaximizedPref(state.maximized);
      renderModal();
    }
    else if (act === 'run') runDiagnosis();
    else if (act === 'cancel') { state.cancelRequested = true; renderModal(); }
    else if (act === 'tab') {
      const nextTab = actEl.getAttribute('data-val') || 'overview';
      state.activeTab = nextTab;
      renderModal();
      if (nextTab === 'inventory_age' && !state.fbaAgeLoaded && !state.fbaAgeLoading && !state.loading && state.summary) {
        loadInventoryAge();
      }
    }
    else if (act === 'reload-age') { loadInventoryAge(true); }
    else if (act === 'query-fifo') {
      const k = actEl.getAttribute('data-key') || '';
      if (k) {
        state.fifoDrawerKey = k;
        renderModal();
        querySingleSkuFifo(k, false);
      }
    }
    else if (act === 'open-fifo-drawer') {
      const k = actEl.getAttribute('data-key') || '';
      if (k) {
        state.fifoDrawerKey = k;
        renderModal();
        if (!state.fifoCache.has(k) && state.fifoReceiptSource !== 'shipment') {
          querySingleSkuFifo(k, false);
        } else if (state.fifoReceiptSource === 'shipment' && !state.fifoErrorMap.has(k)) {
          state.fifoErrorMap.set(k, '当前账号无 FBA 分类账权限');
          renderModal();
        }
      }
    }
    else if (act === 'query-fifo-refresh') {
      const k = actEl.getAttribute('data-key') || '';
      if (k) {
        state.fifoDrawerKey = k;
        querySingleSkuFifo(k, true);
      }
    }
    else if (act === 'close-fifo-drawer') {
      state.fifoDrawerKey = '';
      renderModal();
    }
    else if (act === 'drawer-backdrop') {
      if (e.target === actEl) {
        state.fifoDrawerKey = '';
        renderModal();
      }
    }
    else if (act === 'set-age-risk') { state.ageRiskFilter = actEl.getAttribute('data-val') || 'all'; state.agePage = 1; renderModal(); }
    else if (act === 'jump-age-store') {
      state.ageStoreFilter = actEl.getAttribute('data-sid') || 'all';
      state.agePage = 1;
      renderModal();
      const anchor = document.getElementById('lxtd-age-detail-anchor');
      if (anchor && typeof anchor.scrollIntoView === 'function') anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    else if (act === 'age-prev-page') { if (state.agePage > 1) { state.agePage -= 1; renderModal(); } }
    else if (act === 'age-next-page') { state.agePage += 1; renderModal(); }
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
    } else if (f === 'includeExtraFba') {
      state.includeExtraFba = !!el.checked;
      if (!state.includeExtraFba && state.ageRiskFilter === 'extra_fba') state.ageRiskFilter = 'all';
      recomputeInventoryAge();
      renderModal();
    } else if (f === 'ageStoreFilter') {
      state.ageStoreFilter = el.value;
      state.agePage = 1;
      renderModal();
    } else if (f === 'ageSortBy') {
      state.ageSortBy = el.value;
      state.agePage = 1;
      renderModal();
    }
  }

  function onInput(e) {
    const modal = document.getElementById(MODAL_ID);
    if (!modal || !modal.contains(e.target)) return;
    const field = e.target.getAttribute('data-field');
    if (field === 'searchKeyword') {
      state.searchKeyword = e.target.value;
      state.page = 1;
      renderModal();
      const inp = document.querySelector(`#${MODAL_ID} [data-field="searchKeyword"]`);
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    } else if (field === 'ageSearchKeyword') {
      state.ageSearchKeyword = e.target.value;
      state.agePage = 1;
      renderModal();
      const inp = document.querySelector(`#${MODAL_ID} [data-field="ageSearchKeyword"]`);
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    }
  }

  function onKeydown(e) {
    if (e.key === 'Escape' && state.modalOpen) {
      if (state.fifoDrawerKey) {
        state.fifoDrawerKey = '';
        renderModal();
      } else {
        closeModal();
      }
    }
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
    btn.title = '一键开展 Listing 测款与库存库龄诊断（7/14天同龄破零率、店铺对比、四象限沉默款预警与库龄结构分析）';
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
    loadInventoryAge,
    querySingleSkuFifo,
    recomputeLocal,
    recomputeInventoryAge,
    getFilteredDetailRows,
    getFilteredAgeRows,
    exportXlsx,
    exportCsv,
    teardown() {
      state.diagnosisSeq += 1;
      state.cancelRequested = true;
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
