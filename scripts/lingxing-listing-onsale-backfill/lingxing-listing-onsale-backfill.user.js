// ==UserScript==
// @name         领星 ERP Listing 开售时间回填助手
// @namespace    https://github.com/wrangler1024/crossborder-userscripts
// @version      0.2.0
// @description  按「FBA 可售库存首次由 0 转为大于 0」口径，支持已勾选/当前页/当前筛选全部页/指定整店/指定 MSKU 批量查询库存分类账候选与收货凭证，二次确认后可一键直接回填领星开售时间，也支持导出领星 V357 导入表（只补空值、不改首单与备注）
// @author       Jeff
// @match        https://erp.lingxing.com/erp/*
// @run-at       document-idle
// @noframes
// @grant        none
// @sandbox      raw
// @icon         https://www.google.com/s2/favicons?sz=64&domain=lingxing.com
// @updateURL    https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-onsale-backfill/lingxing-listing-onsale-backfill.user.js
// @downloadURL  https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-onsale-backfill/lingxing-listing-onsale-backfill.user.js
// @supportURL   https://github.com/wrangler1024/crossborder-userscripts/issues
// ==/UserScript==

(function () {
  'use strict';

  const LOG = '[开售时间回填]';
  const SCRIPT_VERSION = '0.2.0';
  const MAX_IMPORT_ROWS = 5000;
  const WRITE_BATCH_SIZE = 50;
  const LISTING_PAGE_SIZE = 200;
  const DEFAULT_LOOKBACK_DAYS = 180;
  const MAX_LOOKBACK_DAYS = 365;
  const LEDGER_BATCH_SIZE = 40;
  const LEDGER_MAX_SPAN_DAYS = 85;
  const AUTO_DETAIL_LIMIT = 25;
  const PREVIEW_PAGE_SIZE = 50;
  const TEMPLATE_HEADERS = ['*MSKU', '*店铺名称', '*国家', '开售时间', '首单时间', '备注'];

  // ---------------------------------------------------------------------------
  // 纯逻辑工具（同时支持浏览器运行与 Node.js 单元测试）
  // ---------------------------------------------------------------------------

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatDateYMD(dateObj, sep = '-') {
    return `${dateObj.getUTCFullYear()}${sep}${pad2(dateObj.getUTCMonth() + 1)}${sep}${pad2(dateObj.getUTCDate())}`;
  }

  function parseYMD(str) {
    if (!str) return null;
    const m = String(str).trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return dt;
  }

  function normalizeYMD(str, sep = '-') {
    const dt = parseYMD(str);
    return dt ? formatDateYMD(dt, sep) : '';
  }

  function addDaysYMD(ymd, deltaDays) {
    const dt = parseYMD(ymd);
    if (!dt) return '';
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return formatDateYMD(dt, '-');
  }

  function splitDateRange(startYMD, endYMD, maxSpanDays = LEDGER_MAX_SPAN_DAYS) {
    const start = normalizeYMD(startYMD, '-');
    const end = normalizeYMD(endYMD, '-');
    if (!start || !end || start > end) return [];
    const chunks = [];
    let cur = start;
    while (cur <= end) {
      let nextEnd = addDaysYMD(cur, maxSpanDays - 1);
      if (nextEnd > end) nextEnd = end;
      chunks.push({ startDate: cur, endDate: nextEnd });
      if (nextEnd >= end) break;
      cur = addDaysYMD(nextEnd, 1);
    }
    return chunks;
  }

  function extractErrorMessage(err) {
    if (!err) return '未知错误';
    if (typeof err === 'string') return err;
    if (err.msg) return String(err.msg);
    if (err.message) return String(err.message);
    if (err.response && err.response.data && err.response.data.msg) return String(err.response.data.msg);
    try { return JSON.stringify(err); } catch { return String(err); }
  }

  function toExcelDateSerial(ymd) {
    const dt = parseYMD(ymd);
    if (!dt) return null;
    // Excel 1900 日期系统（含 1900-02-29 闰年偏移）：1899-12-30 UTC 为第 0 天
    const epoch = Date.UTC(1899, 11, 30);
    return Math.round((dt.getTime() - epoch) / 86400000);
  }

  function normalizeLocationCode(code, countryName) {
    const raw = String(code || '').trim().toUpperCase();
    if (raw === 'UK') return 'GB';
    if (raw) return raw;
    const map = {
      美国: 'US', 加拿大: 'CA', 墨西哥: 'MX', 巴西: 'BR',
      英国: 'GB', 德国: 'DE', 法国: 'FR', 意大利: 'IT', 西班牙: 'ES',
      荷兰: 'NL', 瑞典: 'SE', 波兰: 'PL', 比利时: 'BE', 土耳其: 'TR', 爱尔兰: 'IE',
      日本: 'JP', 澳洲: 'AU', 新加坡: 'SG', 阿联酋: 'AE', 沙特阿拉伯: 'SA', 印度: 'IN', 埃及: 'EG',
    };
    return map[String(countryName || '').trim()] || '';
  }

  function computeAutoStartDate(listings, todayYMD) {
    const fallback = addDaysYMD(todayYMD, -DEFAULT_LOOKBACK_DAYS);
    const oldestAllowed = addDaysYMD(todayYMD, -MAX_LOOKBACK_DAYS);
    let earliestOpen = '';
    for (const item of listings) {
      const d = normalizeYMD(item.open_date);
      if (d && (!earliestOpen || d < earliestOpen)) earliestOpen = d;
    }
    if (!earliestOpen) return fallback;
    let start = addDaysYMD(earliestOpen, -3);
    if (start < oldestAllowed) start = oldestAllowed;
    if (start > todayYMD) start = todayYMD;
    return start;
  }

  /**
   * 为整店/跨页批量查询规划分类账请求批次：
   * - 按 (seller_id, location) 分组
   * - 组内按 open_date 倒序排列（新品聚在一起、老品聚在一起），每批最多 batchSize 条 MSKU
   * - 未指定固定 startDate 时，每批按该批最早 open_date 自动定窗，再按 <= 85 天自动分片
   */
  function planLedgerBatches(listings, options = {}) {
    const todayYMD = normalizeYMD(options.endDate, '-') || formatDateYMD(new Date(), '-');
    const fixedStart = normalizeYMD(options.startDate, '-');
    const batchSize = Math.max(1, Number(options.batchSize || LEDGER_BATCH_SIZE));

    const groups = new Map();
    for (const item of listings || []) {
      if (!item.seller_id || !item.msku) continue;
      const gKey = `${item.seller_id}::${item.location || ''}`;
      if (!groups.has(gKey)) {
        groups.set(gKey, { sellerId: item.seller_id, location: item.location || '', byMsku: new Map() });
      }
      const g = groups.get(gKey);
      const prev = g.byMsku.get(item.msku);
      const curOpen = normalizeYMD(item.open_date, '-');
      if (!prev || (curOpen && (!prev.open_date || curOpen < prev.open_date))) {
        g.byMsku.set(item.msku, { msku: item.msku, open_date: curOpen });
      }
    }

    const batches = [];
    for (const g of groups.values()) {
      const items = [...g.byMsku.values()].sort((a, b) => {
        if (!a.open_date && !b.open_date) return a.msku.localeCompare(b.msku);
        if (!a.open_date) return 1;
        if (!b.open_date) return -1;
        return b.open_date.localeCompare(a.open_date);
      });
      for (let i = 0; i < items.length; i += batchSize) {
        const chunk = items.slice(i, i + batchSize);
        const startDate = fixedStart || computeAutoStartDate(chunk, todayYMD);
        const slices = splitDateRange(startDate, todayYMD, LEDGER_MAX_SPAN_DAYS);
        batches.push({
          sellerId: g.sellerId,
          location: g.location,
          mskus: chunk.map((x) => x.msku),
          startDate,
          endDate: todayYMD,
          slices,
        });
      }
    }
    return batches;
  }

  function dedupeListingsBySidMsku(listings) {
    const map = new Map();
    for (const item of listings || []) {
      const key = `${item.sid || 0}::${item.msku || ''}`;
      if (!item.msku) continue;
      if (!map.has(key)) map.set(key, item);
    }
    return [...map.values()];
  }

  /**
   * 评估单条 Listing 的 FBA 首次上架（SELLABLE 由 0 转正）候选日期与证据。
   */
  function evaluateListingCandidate(listing, ledgerRows, options = {}) {
    const currentOnSale = normalizeYMD(listing.on_sale_time, '-');
    const firstOrderDate = normalizeYMD(listing.first_order_time, '-');
    const openDate = normalizeYMD(listing.open_date, '-');
    const fulfillable = Number(listing.afn_fulfillable_quantity || 0);
    const queryStart = options.startDate || '';
    const queryEnd = options.endDate || '';

    // 过滤仅 SELLABLE 记录，并按 uniqueMd5 / 键值去重，防御跨分片或分页重叠
    const byDateAndMd5 = new Map();
    const dedupedRaw = [];
    for (const r of ledgerRows || []) {
      const disp = String(r.disposition || '').trim();
      const desc = String(r.dispositionDesc || '').trim().toUpperCase();
      if (disp !== '01' && desc !== 'SELLABLE') continue;
      const d = normalizeYMD(r.date, '-');
      if (!d) continue;
      const md5 = r.uniqueMd5
        ? `${d}::${r.uniqueMd5}`
        : `${d}::${r.fnsku || ''}::${r.startingWarehouseBalance}::${r.endingWareHouseBalance}::${r.receipts}`;
      if (byDateAndMd5.has(md5)) continue;
      byDateAndMd5.set(md5, true);
      dedupedRaw.push({
        date: d,
        start: Number(r.startingWarehouseBalance ?? r.starting_warehouse_balance ?? 0),
        end: Number(r.endingWareHouseBalance ?? r.endingWarehouseBalance ?? r.ending_warehouse_balance ?? 0),
        receipts: Number(r.receipts || 0),
        inTransit: Number(r.inTransitBetweenWarehouses || 0),
        customerShipments: Number(r.customerShipments || 0),
        location: r.location || '',
        fnsku: r.fnsku || '',
      });
    }

    // 按日期聚合（兼容同一 MSKU 同日多个 FNSKU 记录）
    const byDate = new Map();
    for (const r of dedupedRaw) {
      const prev = byDate.get(r.date);
      if (!prev) {
        byDate.set(r.date, { ...r });
      } else {
        prev.start += r.start;
        prev.end += r.end;
        prev.receipts += r.receipts;
        prev.inTransit += r.inTransit;
        prev.customerShipments += r.customerShipments;
      }
    }
    const dailySeries = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    const earliestRow = dailySeries[0] || null;
    const firstPositiveRow = dailySeries.find((r) => r.end > 0) || null;
    const firstZeroToPosRow = dailySeries.find((r) => r.start === 0 && r.end > 0) || null;

    let status = 'no_sellable';
    let candidateDate = '';
    let reason = '';
    let selected = false;

    if (currentOnSale) {
      status = 'already_filled';
      candidateDate = firstZeroToPosRow && (!earliestRow || earliestRow.start === 0) ? firstZeroToPosRow.date : '';
      reason = `ERP 已有开售时间 ${currentOnSale}，默认跳过（只补空白项）`;
      selected = false;
    } else if (!dailySeries.length) {
      if (fulfillable > 0) {
        status = 'no_ledger_sync';
        reason = `当前 FBA 可售 ${fulfillable} 件，但 ${queryStart}～${queryEnd} 分类账无 SELLABLE 记录（可能 T+1/T+2 尚未同步）`;
      } else {
        status = 'no_sellable';
        reason = `${queryStart}～${queryEnd} 分类账无 SELLABLE 记录，且当前 FBA 可售为 0`;
      }
    } else if (earliestRow.start > 0) {
      status = 'warn_window_clipped';
      reason = `窗口首条记录 ${earliestRow.date} 期初已为 ${earliestRow.start}（>0），不能把该日当成首次上架，请向前扩窗`;
    } else if (firstZeroToPosRow) {
      if (firstPositiveRow && firstPositiveRow.date < firstZeroToPosRow.date) {
        status = 'warn_window_clipped';
        reason = `早于 ${firstZeroToPosRow.date} 的 ${firstPositiveRow.date} 已有期末库存 ${firstPositiveRow.end}，需人工核对`;
      } else {
        candidateDate = firstZeroToPosRow.date;
        if (firstOrderDate && candidateDate > firstOrderDate) {
          status = 'warn_after_first_order';
          reason = `候选日期 ${candidateDate} 晚于首单时间 ${firstOrderDate}，请人工核对`;
          selected = false;
        } else {
          status = 'ready';
          reason = `分类账 ${candidateDate} 首次由期初 0 转为期末 SELLABLE=${firstZeroToPosRow.end}（入库 +${firstZeroToPosRow.receipts}）`;
          selected = true;
        }
      }
    } else {
      status = fulfillable > 0 ? 'no_ledger_sync' : 'no_sellable';
      reason = fulfillable > 0
        ? `分类账尚未出现 0→正 转折，但当前 FBA 可售 ${fulfillable} 件`
        : `窗口内共有 ${dailySeries.length} 天记录，但期末 SELLABLE 均为 0`;
    }

    return {
      sid: listing.sid,
      seller_id: listing.seller_id || '',
      seller_name: listing.seller_name || '',
      country: listing.country || '',
      location: listing.location || '',
      msku: listing.msku || listing.seller_sku || '',
      asin: listing.asin || '',
      fnsku: listing.fnsku || '',
      fulfillment_channel_type: listing.fulfillment_channel_type || '',
      fulfillable,
      current_on_sale_time: currentOnSale,
      open_date: openDate,
      first_order_time: firstOrderDate,
      query_start_date: queryStart,
      query_end_date: queryEnd,
      status,
      candidate_date: candidateDate,
      edited_date: candidateDate,
      selected,
      reason,
      ledger_days: dailySeries.length,
      earliest_row: earliestRow,
      hit_row: firstZeroToPosRow,
      series_preview: dailySeries.slice(0, 5),
      detail_events: [],
      detail_loaded: false,
      detail_loading: false,
    };
  }

  function splitExportBatches(rows, maxPerFile = MAX_IMPORT_ROWS) {
    const chunks = [];
    for (let i = 0; i < rows.length; i += maxPerFile) {
      chunks.push(rows.slice(i, i + maxPerFile));
    }
    return chunks;
  }

  /**
   * 规划「一键回填」直写批次（对应 /listing-api/api/product/editOnSaleTimeAndRemark）：
   * - 按 (sid, msku) 去重
   * - 默认拦截已有 current_on_sale_time 的行（除非显式 allowOverwrite: true）
   * - 按目标日期 YYYY-MM-DD 分组，每组按 batchSize（默认 50）分批
   * - 请求体严格只含 { on_sale_time, sid_msku: [{ store_id, msku }] }，绝不携带 first_order_time / remark
   */
  function planDirectWriteBatches(rows, options = {}) {
    const batchSize = Math.max(1, Number(options.batchSize || WRITE_BATCH_SIZE));
    const allowOverwrite = !!options.allowOverwrite;
    const byDate = new Map();
    const seen = new Set();
    const skippedDuplicates = [];
    const skippedNonBlank = [];
    const invalidRows = [];

    for (const r of rows || []) {
      const storeId = Number(r.sid || r.store_id || 0);
      const msku = String(r.msku || '').trim();
      const dateYMD = normalizeYMD(r.on_sale_date || r.edited_date || r.candidate_date, '-');
      const existing = normalizeYMD(r.current_on_sale_time || r.on_sale_time, '-');
      if (!storeId || !msku || !dateYMD) {
        invalidRows.push(r);
        continue;
      }
      if (existing && !allowOverwrite) {
        skippedNonBlank.push(r);
        continue;
      }
      const key = `${storeId}\u0000${msku}`;
      if (seen.has(key)) {
        skippedDuplicates.push(r);
        continue;
      }
      seen.add(key);
      if (!byDate.has(dateYMD)) byDate.set(dateYMD, []);
      byDate.get(dateYMD).push({ store_id: storeId, msku });
    }

    const dates = [...byDate.keys()].sort();
    const batches = [];
    let totalItems = 0;
    for (const dateYMD of dates) {
      const pairs = byDate.get(dateYMD);
      for (let i = 0; i < pairs.length; i += batchSize) {
        const chunk = pairs.slice(i, i + batchSize);
        totalItems += chunk.length;
        batches.push({
          on_sale_time: dateYMD,
          sid_msku: chunk,
        });
      }
    }

    return {
      batches,
      totalItems,
      distinctDates: dates,
      skippedDuplicates,
      skippedNonBlank,
      invalidRows,
    };
  }

  // ---------------------------------------------------------------------------
  // 零依赖纯 JS XLSX 生成器（OOXML + 无压缩 ZIP STORE + CRC32）
  // ---------------------------------------------------------------------------

  const CRC32_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      tbl[i] = c >>> 0;
    }
    return tbl;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function utf8Encode(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    return Uint8Array.from(Buffer.from(str, 'utf8'));
  }

  function xmlEscape(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colLetter(idx1) {
    let n = idx1;
    let s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function buildZipStore(files) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = utf8Encode(file.name);
      const dataBytes = typeof file.content === 'string' ? utf8Encode(file.content) : file.content;
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      const localHdr = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHdr.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5421, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHdr.set(nameBytes, 30);

      localParts.push(localHdr, dataBytes);

      const cenHdr = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cenHdr.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5421, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cenHdr.set(nameBytes, 46);

      centralParts.push(cenHdr);
      offset += localHdr.length + dataBytes.length;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const p of centralParts) centralSize += p.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralOffset, true);
    ev.setUint16(20, 0, true);

    const out = new Uint8Array(centralOffset + centralSize + eocd.length);
    let pos = 0;
    for (const p of localParts) { out.set(p, pos); pos += p.length; }
    for (const p of centralParts) { out.set(p, pos); pos += p.length; }
    out.set(eocd, pos);
    return out;
  }

  function buildLingxingLocalInfoXlsx(rows) {
    const deduped = [];
    const seen = new Set();
    const skippedDuplicates = [];
    const invalidRows = [];

    for (const r of rows || []) {
      const msku = String(r.msku || '').trim();
      const sellerName = String(r.seller_name || '').trim();
      const country = String(r.country || '').trim();
      const dateYMD = normalizeYMD(r.on_sale_date || r.edited_date || r.candidate_date, '-');
      if (!msku || !sellerName || !country || !dateYMD) {
        invalidRows.push(r);
        continue;
      }
      const key = `${sellerName}\u0000${msku}`;
      if (seen.has(key)) {
        skippedDuplicates.push(r);
        continue;
      }
      seen.add(key);
      deduped.push({ msku, seller_name: sellerName, country, date_ymd: dateYMD });
    }

    if (deduped.length > MAX_IMPORT_ROWS) {
      throw new Error(`单批导入不能超过 ${MAX_IMPORT_ROWS} 条（当前 ${deduped.length} 条）`);
    }

    const rowXmls = [];
    const hdrCells = TEMPLATE_HEADERS.map((h, i) => {
      const ref = `${colLetter(i + 1)}1`;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t>${xmlEscape(h)}</t></is></c>`;
    }).join('');
    rowXmls.push(`<row r="1">${hdrCells}</row>`);

    deduped.forEach((item, idx) => {
      const rNum = idx + 2;
      const serial = toExcelDateSerial(item.date_ymd);
      const cells = [
        `<c r="A${rNum}" t="inlineStr" s="0"><is><t>${xmlEscape(item.msku)}</t></is></c>`,
        `<c r="B${rNum}" t="inlineStr" s="0"><is><t>${xmlEscape(item.seller_name)}</t></is></c>`,
        `<c r="C${rNum}" t="inlineStr" s="0"><is><t>${xmlEscape(item.country)}</t></is></c>`,
        `<c r="D${rNum}" s="2"><v>${serial}</v></c>`,
        `<c r="E${rNum}" t="inlineStr" s="0"><is><t></t></is></c>`,
        `<c r="F${rNum}" t="inlineStr" s="0"><is><t></t></is></c>`,
      ].join('');
      rowXmls.push(`<row r="${rNum}">${cells}</row>`);
    });

    const lastRow = Math.max(1, deduped.length + 1);
    const sheet1Xml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<dimension ref="A1:F${lastRow}"/>` +
      '<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="18"/>' +
      '<cols>' +
      '<col min="1" max="1" width="24" customWidth="1"/>' +
      '<col min="2" max="2" width="20" customWidth="1"/>' +
      '<col min="3" max="3" width="12" customWidth="1"/>' +
      '<col min="4" max="4" width="16" customWidth="1"/>' +
      '<col min="5" max="5" width="16" customWidth="1"/>' +
      '<col min="6" max="6" width="20" customWidth="1"/>' +
      '</cols>' +
      `<sheetData>${rowXmls.join('')}</sheetData>` +
      '</worksheet>';

    const stylesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy/mm/dd"/></numFmts>' +
      '<fonts count="2">' +
      '<font><sz val="11"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
      '</fonts>' +
      '<fills count="2">' +
      '<fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill>' +
      '</fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="3">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>';

    const workbookXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>' +
      '</workbook>';

    const workbookRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>';

    const rootRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>';

    const contentTypesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>';

    const bytes = buildZipStore([
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
      { name: 'xl/styles.xml', content: stylesXml },
      { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
    ]);

    return { bytes, exportedCount: deduped.length, skippedDuplicates, invalidRows, rows: deduped };
  }

  function buildEvidenceCsv(results) {
    const header = [
      'MSKU', 'ASIN', 'FNSKU', '店铺名称', '国家', '配送方式', '原开售时间', '当前FBA可售',
      '创建时间', '首单时间', '查询窗口', '判定状态', '候选开售时间', '确认导出日期',
      '窗口首条日期', '首条期初', '命中日入库', '命中日期末', '收货货件凭证', '说明',
    ];
    const esc = (v) => {
      const s = String(v == null ? '' : v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [header.map(esc).join(',')];
    for (const r of results) {
      const receiptsEvidence = (r.detail_events || [])
        .map((e) => `${e.date} ${e.eventTypeDesc || ''} ${e.referenceId || ''} FC:${e.fulfillmentCenter || ''} +${e.quantity}`)
        .join(' | ');
      lines.push([
        r.msku,
        r.asin,
        r.fnsku,
        r.seller_name,
        r.country,
        r.fulfillment_channel_type || '',
        r.current_on_sale_time,
        r.fulfillable,
        r.open_date,
        r.first_order_time,
        r.query_start_date && r.query_end_date ? `${r.query_start_date}~${r.query_end_date}` : '',
        r.status,
        r.candidate_date ? normalizeYMD(r.candidate_date, '/') : '',
        r.selected && r.edited_date ? normalizeYMD(r.edited_date, '/') : '',
        r.earliest_row ? r.earliest_row.date : '',
        r.earliest_row ? r.earliest_row.start : '',
        r.hit_row ? r.hit_row.receipts : '',
        r.hit_row ? r.hit_row.end : '',
        receiptsEvidence,
        r.reason,
      ].map(esc).join(','));
    }
    return '\ufeff' + lines.join('\r\n');
  }

  const Core = {
    SCRIPT_VERSION,
    MAX_IMPORT_ROWS,
    WRITE_BATCH_SIZE,
    LISTING_PAGE_SIZE,
    LEDGER_BATCH_SIZE,
    LEDGER_MAX_SPAN_DAYS,
    TEMPLATE_HEADERS,
    pad2,
    formatDateYMD,
    parseYMD,
    normalizeYMD,
    addDaysYMD,
    splitDateRange,
    extractErrorMessage,
    toExcelDateSerial,
    normalizeLocationCode,
    computeAutoStartDate,
    planLedgerBatches,
    planDirectWriteBatches,
    dedupeListingsBySidMsku,
    evaluateListingCandidate,
    splitExportBatches,
    buildLingxingLocalInfoXlsx,
    buildEvidenceCsv,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Core;
    return;
  }

  // ---------------------------------------------------------------------------
  // 浏览器运行时（领星 ERP Listing 页面集成）
  // ---------------------------------------------------------------------------
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // 卸载旧版或原型实例，避免页面同时出现两套按钮
  for (const key of ['__lxOnSaleBackfill', '__lxOnSaleProto']) {
    if (window[key] && typeof window[key].teardown === 'function') {
      try { window[key].teardown(); } catch {}
    }
  }

  const STYLE_ID = 'lx-onsale-backfill-style';
  const BTN_ID = 'lx-onsale-backfill-btn';
  const MODAL_ID = 'lx-onsale-backfill-modal';

  const state = {
    sellerMap: null,          // Map<sid, { sid, seller_id, name, country, location, mid }>
    sellerList: [],
    sellerAuthMissing: false, // 账号缺少「设置 → 店铺授权 → 查看」时标记
    modalOpen: false,
    loading: false,
    cancelRequested: false,
    progressText: '',
    progressPct: 0,
    scope: 'selected',        // 'selected' | 'page' | 'filter_all' | 'store_all' | 'manual'
    selectedStoreSid: '',
    manualMskus: '',
    onlyBlank: true,
    onlyFba: true,
    allowOverwrite: false,
    startDate: '',
    endDate: formatDateYMD(new Date(), '-'),
    statusFilter: 'all',
    searchKeyword: '',
    previewPage: 1,
    results: [],
    lastQueryMeta: null,
    lastExportInfo: null,
    confirmWritePlan: null,   // 二次确认待执行直写计划
    writing: false,
    lastWriteInfo: null,
    errorText: '',
  };

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function getAppVm() {
    const appEl = document.querySelector('#app');
    return appEl && appEl.__vue__ ? appEl.__vue__ : null;
  }

  function isListingPage() {
    return /^\/erp\/listing(?:\/|\?|$)/i.test(location.pathname);
  }

  function findScListingVm() {
    for (const el of document.querySelectorAll('*')) {
      const vm = el.__vue__;
      if (vm && vm.$options && vm.$options.name === 'ScListing') return vm;
    }
    return null;
  }

  function findListingTableVm() {
    const tables = document.querySelectorAll('.vxe-table');
    for (const el of tables) {
      const vm = el.__vue__;
      if (!vm) continue;
      const td = vm.afterFullData || vm.tableFullData || vm.data;
      if (Array.isArray(td) && td.length > 0 && (td[0].seller_sku || td[0].msku || td[0].asin)) {
        return vm;
      }
    }
    return null;
  }

  function readTableContext() {
    const vm = findListingTableVm();
    const scVm = findScListingVm();
    const all = vm ? (vm.afterFullData || vm.tableFullData || vm.data || []) : [];
    const checked = vm && typeof vm.getCheckboxRecords === 'function' ? (vm.getCheckboxRecords() || []) : [];
    const totalFiltered = Number((scVm && scVm.total) || all.length || 0);
    let curParams = null;
    try {
      curParams = scVm && typeof scVm.getParams === 'function' ? scVm.getParams() : null;
    } catch {}
    return { checked, all, totalFiltered, curParams };
  }

  function normalizeRawListingRow(r, sellerMap) {
    const sid = Number(r.sid || r.store_id || 0);
    const sMeta = sellerMap && sellerMap.get(sid);
    const sellerInfo0 = Array.isArray(r.seller_info) && r.seller_info[0] ? r.seller_info[0] : null;
    const country = (sMeta && sMeta.country) || (sellerInfo0 && sellerInfo0.country) || r.country || '';
    const sellerName = (sMeta && sMeta.name) || r.seller_name || (sellerInfo0 && sellerInfo0.name) || '';
    const location = (sMeta && sMeta.location) || normalizeLocationCode(r.country_code, country);
    return {
      sid,
      seller_id: (sMeta && sMeta.seller_id) || r.seller_id || '',
      seller_name: sellerName,
      country,
      location,
      msku: String(r.seller_sku || r.msku || '').trim(),
      asin: String(r.asin || '').trim(),
      fnsku: String(r.fnsku || '').trim(),
      fulfillment_channel_type: String(r.fulfillment_channel_type || '').trim(),
      afn_fulfillable_quantity: Number(r.afn_fulfillable_quantity || 0),
      on_sale_time: String(r.on_sale_time || '').trim(),
      open_date: String(r.open_date || r.open_date_display || '').trim(),
      first_order_time: String(r.first_order_time || '').trim(),
    };
  }

  async function ensureSellerMap() {
    if (state.sellerMap && state.sellerMap.size > 0) return state.sellerMap;
    const appVm = getAppVm();
    if (!appVm || typeof appVm.$get !== 'function') {
      throw new Error('未检测到领星 ERP 实例，请刷新页面后重试');
    }

    const map = new Map();
    const list = [];
    let gotSellerIds = false;

    try {
      const res = await appVm.$get('/api/seller/lists', { length: 200, offset: 0 });
      const accounts = (res && (res.list || res.data)) || [];
      for (const acc of accounts) {
        const sellerId = acc.seller_id || '';
        if (sellerId) gotSellerIds = true;
        for (const it of (acc.itemList || [])) {
          const sid = Number(it.id || it.sid || 0);
          if (!sid) continue;
          const entry = {
            sid,
            seller_id: sellerId,
            name: it.name || '',
            country: it.country || '',
            location: normalizeLocationCode(it.marketplace_code, it.country),
            mid: it.mid,
            status: it.status,
          };
          map.set(sid, entry);
          list.push(entry);
        }
      }
    } catch {
      // 无「店铺授权查看」权限时优雅回退到 getCountrySeller，保留店铺列表并给出明确权限提示
    }

    if (map.size === 0) {
      state.sellerAuthMissing = true;
      try {
        const cs = await appVm.$get('/api/seller/getCountrySeller');
        const sellers = (cs && cs.sellers) || [];
        for (const s of sellers) {
          const sid = Number(s.sid || 0);
          if (!sid) continue;
          const entry = {
            sid,
            seller_id: '',
            name: s.seller_simple_name || s.name || '',
            country: s.country || '',
            location: normalizeLocationCode('', s.country),
            mid: s.country_id,
          };
          map.set(sid, entry);
          list.push(entry);
        }
      } catch {}
    } else {
      state.sellerAuthMissing = !gotSellerIds;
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
        if (attempt < retries) await sleep(350);
      }
    }
    throw lastErr;
  }

  async function fetchAllOnlineListings(appVm, baseParams, sellerMap, onProgress) {
    const collected = [];
    let offset = 0;
    let total = null;
    let pageNo = 0;
    const maxPages = 100;

    while (pageNo < maxPages) {
      if (state.cancelRequested) throw new Error('已取消查询');
      pageNo += 1;
      const payload = { ...baseParams, offset, length: LISTING_PAGE_SIZE };
      delete payload.req_time_sequence;
      if (onProgress) {
        const estPages = total != null ? Math.max(1, Math.ceil(total / LISTING_PAGE_SIZE)) : '?';
        onProgress(pageNo, estPages, collected.length, total);
      }
      const res = await gwPostWithRetry(appVm, '/listing-api/api/product/showOnline', payload, 1);
      if (!res || Number(res.code) !== 1) {
        throw new Error(`拉取 Listing 列表失败：${extractErrorMessage(res)}`);
      }
      const data = res.data || {};
      const pageList = Array.isArray(data.list) ? data.list : [];
      if (total == null) total = Number(data.total || pageList.length);
      for (const raw of pageList) {
        collected.push(normalizeRawListingRow(raw, sellerMap));
      }
      if (!pageList.length) break;
      offset += pageList.length;
      if (offset >= total) break;
      await sleep(60);
    }

    return { rows: dedupeListingsBySidMsku(collected), total: total ?? collected.length, pagesFetched: pageNo };
  }

  async function queryLedgerSingleBatch(appVm, batch, onSliceProgress) {
    const allRecords = [];
    for (let sIdx = 0; sIdx < batch.slices.length; sIdx++) {
      if (state.cancelRequested) throw new Error('已取消查询');
      const slice = batch.slices[sIdx];
      if (onSliceProgress) onSliceProgress(sIdx + 1, batch.slices.length, slice);
      let offset = 0;
      const length = 1000;
      while (true) {
        if (state.cancelRequested) throw new Error('已取消查询');
        const payload = {
          sellerIds: [batch.sellerId],
          queryType: 2,
          startDate: slice.startDate,
          endDate: slice.endDate,
          mskus: batch.mskus,
          disposition: '01',
          offset,
          length,
        };
        if (batch.location) payload.locations = [batch.location];
        const res = await gwPostWithRetry(appVm, '/cost/center/ods/summary/query', payload, 1);
        if (!res || Number(res.code) !== 1) {
          throw new Error(`库存分类账查询失败：${extractErrorMessage(res)}`);
        }
        const pageRecs = (res.data && res.data.records) || [];
        allRecords.push(...pageRecs);
        const total = Number((res.data && res.data.total) || pageRecs.length);
        offset += length;
        if (pageRecs.length < length || offset >= total || offset >= 10000) break;
      }
      await sleep(60);
    }
    return allRecords;
  }

  async function queryLedgerDetailEvidence(appVm, sellerId, location, msku, hitDate) {
    const startDate = addDaysYMD(hitDate, -1);
    const endDate = addDaysYMD(hitDate, 1);
    const payload = {
      sellerIds: [sellerId],
      startDate,
      endDate,
      mskus: [msku],
      disposition: '01',
      offset: 0,
      length: 20,
    };
    if (location) payload.locations = [location];
    try {
      const res = await gwPostWithRetry(appVm, '/cost/center/ods/detail/query', payload, 1);
      if (res && Number(res.code) === 1 && res.data && Array.isArray(res.data.records)) {
        return res.data.records
          .filter((r) => String(r.disposition || '') === '01' || String(r.dispositionDesc || '').toUpperCase() === 'SELLABLE')
          .map((r) => ({
            date: normalizeYMD(r.date, '-'),
            eventTypeDesc: r.eventTypeDesc || r.eventType || '',
            referenceId: r.referenceId || '',
            fulfillmentCenter: r.fulfillmentCenter || '',
            quantity: Number(r.quantity || 0),
          }));
      }
    } catch {
      // 明细凭证为辅助佐证，失败不阻断主流程
    }
    return [];
  }

  async function resolveScopeListings(appVm, sellerMap) {
    const ctx = readTableContext();
    let rawListings = [];
    let scopeLabel = '';
    let pagesFetched = 1;

    if (state.scope === 'selected') {
      const normChecked = ctx.checked.map((r) => normalizeRawListingRow(r, sellerMap));
      const normAll = ctx.all.map((r) => normalizeRawListingRow(r, sellerMap));
      rawListings = normChecked.length > 0 ? normChecked : normAll.slice(0, 3);
      scopeLabel = normChecked.length > 0 ? `已勾选 ${normChecked.length} 条` : '当前页前 3 条（未勾选试跑）';
    } else if (state.scope === 'page') {
      rawListings = ctx.all.map((r) => normalizeRawListingRow(r, sellerMap));
      scopeLabel = `当前页 ${rawListings.length} 条`;
    } else if (state.scope === 'filter_all') {
      const baseParams = ctx.curParams ? { ...ctx.curParams } : {
        search_field: '', pvi_ids: '', exact_search: 0, sids: '', status: '', is_pair: '', fulfillment_channel_type: '', global_tag_ids: '',
      };
      if (state.onlyFba && !baseParams.fulfillment_channel_type) {
        baseParams.fulfillment_channel_type = 'FBA';
      }
      const fetched = await fetchAllOnlineListings(appVm, baseParams, sellerMap, (pNo, estP, got, tot) => {
        state.progressText = `步骤 1/2：跨页拉取当前筛选 Listing（第 ${pNo}/${estP} 页，已取 ${got}${tot != null ? '/' + tot : ''} 条）…`;
        state.progressPct = tot ? Math.min(35, Math.round((got / tot) * 35)) : 10;
        renderModal();
      });
      rawListings = fetched.rows;
      pagesFetched = fetched.pagesFetched;
      scopeLabel = `当前筛选全部页（${pagesFetched} 页，共 ${rawListings.length} 条）`;
    } else if (state.scope === 'store_all') {
      let sidsParam = '';
      let storeDesc = '';
      if (String(state.selectedStoreSid || '').startsWith('COUNTRY:')) {
        const country = state.selectedStoreSid.slice('COUNTRY:'.length);
        const matchedStores = state.sellerList.filter((s) => s.country === country);
        sidsParam = matchedStores.map((s) => s.sid).join(',');
        storeDesc = `全${country}站 (${matchedStores.length} 店)`;
      } else if (state.selectedStoreSid) {
        sidsParam = String(state.selectedStoreSid);
        const sObj = sellerMap.get(Number(sidsParam));
        storeDesc = sObj ? `${sObj.name} (${sObj.country})` : `sid=${sidsParam}`;
      } else if (ctx.curParams && ctx.curParams.sids) {
        sidsParam = String(ctx.curParams.sids);
        storeDesc = `当前筛选店铺 (${sidsParam})`;
      }
      if (!sidsParam) {
        throw new Error('请先在「指定整店/整站」下拉框中选择一家店铺或站点');
      }
      const baseParams = {
        search_field: '',
        pvi_ids: '',
        exact_search: 0,
        sids: sidsParam,
        status: '',
        is_pair: '',
        fulfillment_channel_type: state.onlyFba ? 'FBA' : '',
        global_tag_ids: '',
      };
      const fetched = await fetchAllOnlineListings(appVm, baseParams, sellerMap, (pNo, estP, got, tot) => {
        state.progressText = `步骤 1/2：整店拉取 ${storeDesc}（第 ${pNo}/${estP} 页，已取 ${got}${tot != null ? '/' + tot : ''} 条）…`;
        state.progressPct = tot ? Math.min(35, Math.round((got / tot) * 35)) : 10;
        renderModal();
      });
      rawListings = fetched.rows;
      pagesFetched = fetched.pagesFetched;
      scopeLabel = `整店：${storeDesc}（${pagesFetched} 页，共 ${rawListings.length} 条）`;
    } else if (state.scope === 'manual') {
      const tokens = state.manualMskus
        .split(/[\s,，;；]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const tokenSet = new Set(tokens);
      const normAll = ctx.all.map((r) => normalizeRawListingRow(r, sellerMap));
      const matchedInPage = normAll.filter((r) => tokenSet.has(r.msku));
      const foundSet = new Set(matchedInPage.map((r) => r.msku));
      const missingTokens = tokens.filter((t) => !foundSet.has(t));

      let remoteMatched = [];
      if (missingTokens.length > 0 && tokens.length <= 200) {
        state.progressText = `步骤 1/2：当前页缺少 ${missingTokens.length} 条 MSKU，正在跨页检索服务端 Listing…`;
        state.progressPct = 15;
        renderModal();
        const sidsParam = (ctx.curParams && ctx.curParams.sids) || '';
        const fetched = await fetchAllOnlineListings(appVm, {
          search_field: 'msku',
          search_value: missingTokens.join(','),
          exact_search: 1,
          sids: sidsParam,
          status: '',
          is_pair: '',
          fulfillment_channel_type: '',
          global_tag_ids: '',
        }, sellerMap);
        remoteMatched = fetched.rows.filter((r) => tokenSet.has(r.msku));
      }

      const combined = dedupeListingsBySidMsku([...matchedInPage, ...remoteMatched]);
      const byMsku = new Map();
      for (const r of combined) {
        if (!byMsku.has(r.msku)) byMsku.set(r.msku, []);
        byMsku.get(r.msku).push(r);
      }
      for (const t of tokens) {
        if (byMsku.has(t)) rawListings.push(...byMsku.get(t));
      }
      scopeLabel = `指定 MSKU（输入 ${tokens.length} 个，匹配 ${rawListings.length} 条）`;
    }

    const totalBeforeFilters = rawListings.length;
    let skippedNonFba = 0;
    let skippedFilled = 0;
    let filtered = rawListings;

    if (state.onlyFba && state.scope !== 'manual') {
      const next = filtered.filter((r) => !r.fulfillment_channel_type || r.fulfillment_channel_type.toUpperCase() === 'FBA');
      skippedNonFba = filtered.length - next.length;
      filtered = next;
    }

    if (state.onlyBlank) {
      const next = filtered.filter((r) => !normalizeYMD(r.on_sale_time, '-'));
      skippedFilled = filtered.length - next.length;
      filtered = next;
    }

    return { targets: filtered, totalBeforeFilters, skippedNonFba, skippedFilled, scopeLabel, pagesFetched };
  }

  async function runCandidateLookup(overrideStartDate) {
    state.loading = true;
    state.cancelRequested = false;
    state.errorText = '';
    state.lastExportInfo = null;
    state.confirmWritePlan = null;
    state.lastWriteInfo = null;
    state.progressPct = 5;
    state.progressText = '正在读取店铺与站点映射…';
    state.previewPage = 1;
    state.statusFilter = 'all';
    renderModal();

    try {
      const appVm = getAppVm();
      const sellerMap = await ensureSellerMap();
      if (state.sellerAuthMissing) {
        throw new Error('当前账号缺少「设置 → 店铺授权 → 查看」权限，无法获取 Amazon Seller ID 以查询库存分类账。请联系管理员开通该只读权限，或由管理员账号查询并导出 V357 导入表。');
      }

      const resolved = await resolveScopeListings(appVm, sellerMap);
      const { targets, totalBeforeFilters, skippedNonFba, skippedFilled, scopeLabel, pagesFetched } = resolved;

      if (!targets.length) {
        state.results = [];
        if (state.onlyBlank && skippedFilled > 0) {
          state.errorText = `${scopeLabel} 共拉取 ${totalBeforeFilters} 条，其中 ${skippedFilled} 条已有开售时间（已按「仅查开售时间为空」跳过；取消勾选可查看）`;
        } else if (state.scope === 'manual') {
          state.errorText = '未找到输入的 MSKU（请确认筛选条件与拼写）';
        } else {
          state.errorText = `${scopeLabel} 下没有符合条件的 Listing`;
        }
        state.loading = false;
        state.progressText = '';
        state.progressPct = 0;
        renderModal();
        return;
      }

      const endDate = state.endDate || formatDateYMD(new Date(), '-');
      const fixedStart = overrideStartDate != null ? overrideStartDate : state.startDate;
      if (overrideStartDate != null) state.startDate = overrideStartDate;
      state.endDate = endDate;

      const batches = planLedgerBatches(targets, {
        startDate: fixedStart,
        endDate,
        batchSize: LEDGER_BATCH_SIZE,
      });

      const ledgerByKey = new Map();
      const batchWindowByKey = new Map();

      for (let bIdx = 0; bIdx < batches.length; bIdx++) {
        if (state.cancelRequested) throw new Error('已取消查询');
        const batch = batches[bIdx];
        const recs = await queryLedgerSingleBatch(appVm, batch, (sNo, sTot, slice) => {
          state.progressText = `步骤 2/2：查库存分类账 批次 ${bIdx + 1}/${batches.length}（${batch.location || '全站'} ${batch.mskus.length} 条，分片 ${sNo}/${sTot}：${slice.startDate}～${slice.endDate}）…`;
          state.progressPct = 35 + Math.round(((bIdx + sNo / Math.max(1, sTot)) / Math.max(1, batches.length)) * 55);
          renderModal();
        });
        for (const m of batch.mskus) {
          batchWindowByKey.set(`${batch.sellerId}::${batch.location}::${m}`, {
            startDate: batch.startDate,
            endDate: batch.endDate,
          });
        }
        for (const r of recs) {
          const k = `${batch.sellerId}::${batch.location}::${r.msku}`;
          if (!ledgerByKey.has(k)) ledgerByKey.set(k, []);
          ledgerByKey.get(k).push(r);
        }
      }

      const evaluated = targets.map((item) => {
        if (!item.seller_id) {
          return {
            ...evaluateListingCandidate(item, [], { startDate: fixedStart, endDate }),
            status: 'missing_seller_map',
            selected: false,
            reason: `未找到店铺 sid=${item.sid} 对应的 Amazon Seller ID 映射`,
          };
        }
        const k = `${item.seller_id}::${item.location}::${item.msku}`;
        const rows = ledgerByKey.get(k) || [];
        const win = batchWindowByKey.get(k) || { startDate: fixedStart || computeAutoStartDate([item], endDate), endDate };
        return evaluateListingCandidate(item, rows, win);
      });

      const hitItems = evaluated.filter((r) => r.hit_row && r.seller_id);
      if (hitItems.length > 0 && hitItems.length <= AUTO_DETAIL_LIMIT) {
        state.progressText = `正在补充拉取 ${hitItems.length} 条命中记录的 FBA 收货货件凭证…`;
        state.progressPct = 92;
        renderModal();
        for (const r of hitItems) {
          if (state.cancelRequested) break;
          r.detail_events = await queryLedgerDetailEvidence(appVm, r.seller_id, r.location, r.msku, r.hit_row.date);
          r.detail_loaded = true;
        }
      }

      const allStarts = evaluated.map((r) => r.query_start_date).filter(Boolean).sort();
      state.results = evaluated;
      state.lastQueryMeta = {
        scopeLabel,
        pagesFetched,
        totalBeforeFilters,
        skippedNonFba,
        skippedFilled,
        batchCount: batches.length,
        startDate: fixedStart || (allStarts[0] || ''),
        endDate,
        autoWindowMode: !fixedStart,
        queriedAt: new Date().toLocaleTimeString(),
        count: evaluated.length,
      };
    } catch (err) {
      state.errorText = extractErrorMessage(err);
    } finally {
      state.loading = false;
      state.cancelRequested = false;
      state.progressText = '';
      state.progressPct = 0;
      renderModal();
    }
  }

  async function fetchDetailForRow(idx) {
    const r = state.results[idx];
    if (!r || !r.hit_row || !r.seller_id || r.detail_loading) return;
    r.detail_loading = true;
    renderModal();
    try {
      const appVm = getAppVm();
      r.detail_events = await queryLedgerDetailEvidence(appVm, r.seller_id, r.location, r.msku, r.hit_row.date);
      r.detail_loaded = true;
    } finally {
      r.detail_loading = false;
      renderModal();
    }
  }

  async function fetchDetailsForVisiblePage() {
    const visible = getFilteredResults().slice((state.previewPage - 1) * PREVIEW_PAGE_SIZE, state.previewPage * PREVIEW_PAGE_SIZE);
    const todo = visible.filter((r) => r.hit_row && r.seller_id && !r.detail_loaded);
    if (!todo.length) return;
    state.loading = true;
    state.cancelRequested = false;
    const appVm = getAppVm();
    try {
      for (let i = 0; i < todo.length; i++) {
        if (state.cancelRequested) break;
        const r = todo[i];
        state.progressText = `正在补查当前页收货货件凭证 (${i + 1}/${todo.length}：${r.msku})…`;
        state.progressPct = Math.round(((i + 1) / todo.length) * 100);
        renderModal();
        r.detail_events = await queryLedgerDetailEvidence(appVm, r.seller_id, r.location, r.msku, r.hit_row.date);
        r.detail_loaded = true;
        await sleep(50);
      }
    } finally {
      state.loading = false;
      state.cancelRequested = false;
      state.progressText = '';
      state.progressPct = 0;
      renderModal();
    }
  }

  function triggerDownloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function exportSelectedXlsx() {
    const picked = state.results.filter((r) => r.selected && normalizeYMD(r.edited_date, '-'));
    if (!picked.length) {
      state.errorText = '请至少勾选 1 条已确认日期的记录再导出。';
      renderModal();
      return null;
    }
    const nonBlankViolations = picked.filter((r) => r.current_on_sale_time && !state.allowOverwrite);
    if (nonBlankViolations.length) {
      state.errorText = `存在 ${nonBlankViolations.length} 条已有开售时间的记录，默认只补空白项（如需覆盖请先勾选「允许覆盖已有值」）。`;
      renderModal();
      return null;
    }

    const mapped = picked.map((r) => ({
      msku: r.msku,
      seller_name: r.seller_name,
      country: r.country,
      on_sale_date: r.edited_date,
    }));

    const chunks = splitExportBatches(mapped, MAX_IMPORT_ROWS);
    const stamp = formatDateYMD(new Date(), '').slice(0, 8);
    const files = [];
    let totalExported = 0;
    let totalDup = 0;

    chunks.forEach((chunk, cIdx) => {
      const built = buildLingxingLocalInfoXlsx(chunk);
      const partSuffix = chunks.length > 1 ? `_Part${cIdx + 1}of${chunks.length}` : '';
      const filename = `领星Listing开售时间导入_V357_${stamp}_${built.exportedCount}条${partSuffix}.xlsx`;
      const blob = new Blob([built.bytes], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      triggerDownloadBlob(blob, filename);
      totalExported += built.exportedCount;
      totalDup += built.skippedDuplicates.length;
      files.push({ filename, exportedCount: built.exportedCount, rows: built.rows, bytes: built.bytes });
    });

    state.errorText = '';
    state.lastExportInfo = {
      filename: files.map((f) => f.filename).join('、'),
      fileCount: files.length,
      exportedCount: totalExported,
      skippedDuplicates: totalDup,
      rows: files.flatMap((f) => f.rows),
      bytes: files[0] ? files[0].bytes : null,
      files,
    };
    renderModal();
    return state.lastExportInfo;
  }

  function exportEvidenceCsvFile() {
    if (!state.results.length) return;
    const csv = buildEvidenceCsv(state.results);
    const stamp = formatDateYMD(new Date(), '').slice(0, 8);
    const filename = `领星Listing开售时间候选证据_${stamp}_${state.results.length}条.csv`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    triggerDownloadBlob(blob, filename);
  }

  function hasDirectEditPermission() {
    const appVm = getAppVm();
    const auth = appVm && appVm.$store && appVm.$store.state && appVm.$store.state.auth;
    if (!auth || typeof auth !== 'object' || Object.keys(auth).length === 0) return true;
    return Object.prototype.hasOwnProperty.call(auth, 'api/product/editOnSaleTimeAndRemark')
      ? Boolean(auth['api/product/editOnSaleTimeAndRemark'])
      : true;
  }

  function requestDirectWriteConfirm() {
    const picked = state.results.filter((r) => r.selected && normalizeYMD(r.edited_date, '-'));
    if (!picked.length) {
      state.errorText = '请至少勾选 1 条已确认日期的记录再回填。';
      state.confirmWritePlan = null;
      renderModal();
      return null;
    }
    if (!hasDirectEditPermission()) {
      state.errorText = '当前账号缺少「销售 → Listing → 编辑本地信息」权限，无法直接回填；请改点「导出 V357 表」交由主管或管理员导入。';
      state.confirmWritePlan = null;
      renderModal();
      return null;
    }
    const plan = planDirectWriteBatches(picked, { allowOverwrite: state.allowOverwrite });
    if (plan.skippedNonBlank.length > 0 && !state.allowOverwrite) {
      state.errorText = `选中项中有 ${plan.skippedNonBlank.length} 条已有开售时间，默认只补空白项，请先取消勾选已有值行。`;
      state.confirmWritePlan = null;
      renderModal();
      return null;
    }
    if (!plan.totalItems) {
      state.errorText = '没有有效的待回填记录（请检查店铺 ID、MSKU 与日期格式）。';
      state.confirmWritePlan = null;
      renderModal();
      return null;
    }
    state.errorText = '';
    state.lastWriteInfo = null;
    state.confirmWritePlan = plan;
    renderModal();
    return plan;
  }

  async function executeDirectBackfill() {
    const plan = state.confirmWritePlan;
    if (!plan || !plan.batches || !plan.batches.length || state.writing || state.loading) return null;

    state.writing = true;
    state.cancelRequested = false;
    state.confirmWritePlan = null;
    state.errorText = '';
    state.lastWriteInfo = null;
    state.progressPct = 5;
    state.progressText = `准备一键回填 ${plan.totalItems} 条开售时间（共 ${plan.batches.length} 批）…`;
    renderModal();

    const appVm = getAppVm();
    const rowByKey = new Map();
    for (const r of state.results) {
      rowByKey.set(`${Number(r.sid || 0)}\u0000${r.msku}`, r);
    }

    let succeededCount = 0;
    let failedCount = 0;
    const failedBatches = [];
    const writtenItems = [];
    let cancelled = false;

    try {
      for (let i = 0; i < plan.batches.length; i++) {
        if (state.cancelRequested) {
          cancelled = true;
          break;
        }
        const batch = plan.batches[i];
        state.progressText = `正在直接回填领星 批次 ${i + 1}/${plan.batches.length}（日期 ${batch.on_sale_time}，${batch.sid_msku.length} 条）…`;
        state.progressPct = Math.round(((i + 0.5) / plan.batches.length) * 90);
        renderModal();

        // 严格只传 on_sale_time 与 sid_msku，绝不传 first_order_time / remark
        const payload = {
          on_sale_time: batch.on_sale_time,
          sid_msku: batch.sid_msku.map((p) => ({ store_id: Number(p.store_id), msku: String(p.msku) })),
        };
        try {
          const res = await appVm.$gwPost('/listing-api/api/product/editOnSaleTimeAndRemark', payload);
          if (res && Number(res.code) === 1) {
            succeededCount += payload.sid_msku.length;
            for (const p of payload.sid_msku) {
              const row = rowByKey.get(`${p.store_id}\u0000${p.msku}`);
              if (row) {
                row.current_on_sale_time = batch.on_sale_time;
                row.status = 'written';
                row.selected = false;
                row.reason = `已于 ${new Date().toLocaleTimeString()} 直接回填开售时间 ${batch.on_sale_time}`;
              }
              writtenItems.push({ store_id: p.store_id, msku: p.msku, on_sale_time: batch.on_sale_time });
            }
          } else {
            failedCount += payload.sid_msku.length;
            failedBatches.push({
              on_sale_time: batch.on_sale_time,
              count: payload.sid_msku.length,
              error: extractErrorMessage(res),
            });
          }
        } catch (err) {
          failedCount += payload.sid_msku.length;
          failedBatches.push({
            on_sale_time: batch.on_sale_time,
            count: payload.sid_msku.length,
            error: extractErrorMessage(err),
          });
        }
        if (i + 1 < plan.batches.length) await sleep(80);
      }

      if (succeededCount > 0) {
        const scVm = findScListingVm();
        if (scVm && typeof scVm.getOnlineList === 'function') {
          try { scVm.getOnlineList(); } catch {}
        }
      }

      state.lastWriteInfo = {
        succeededCount,
        failedCount,
        batchCount: plan.batches.length,
        distinctDates: plan.distinctDates,
        failedBatches,
        writtenItems,
        cancelled,
        finishedAt: new Date().toLocaleTimeString(),
      };
      if (failedBatches.length > 0) {
        state.errorText = `有 ${failedCount} 条（${failedBatches.length} 批）回填失败：${failedBatches[0].error}`;
      }
    } finally {
      state.writing = false;
      state.cancelRequested = false;
      state.progressText = '';
      state.progressPct = 0;
      renderModal();
    }
    return state.lastWriteInfo;
  }

  function openNativeImportLocalInfo() {
    closeModal();
    const importBtn = Array.from(document.querySelectorAll('button'))
      .find((b) => b.innerText.trim() === '导入' && b.getBoundingClientRect().y < 220);
    if (!importBtn) return false;
    importBtn.click();
    setTimeout(() => {
      const item = Array.from(document.querySelectorAll('li, .el-dropdown-menu__item, .ak-dropdown-item, div, span'))
        .find((el) => el.children.length === 0 && el.innerText.trim() === '导入本地信息' && el.getBoundingClientRect().width > 0);
      if (item) item.click();
    }, 350);
    return true;
  }

  function getFilteredResults() {
    const kw = state.searchKeyword.trim().toLowerCase();
    return state.results.filter((r) => {
      if (state.statusFilter === 'ready' && r.status !== 'ready') return false;
      if (state.statusFilter === 'warn' && !['warn_window_clipped', 'warn_after_first_order', 'no_ledger_sync'].includes(r.status)) return false;
      if (state.statusFilter === 'no_sellable' && r.status !== 'no_sellable') return false;
      if (state.statusFilter === 'already_filled' && r.status !== 'already_filled' && r.status !== 'written') return false;
      if (kw) {
        const hay = `${r.msku} ${r.asin} ${r.fnsku} ${r.seller_name} ${r.country}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }

  // ---------------------------------------------------------------------------
  // UI 样式与面板渲染
  // ---------------------------------------------------------------------------

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${BTN_ID} {
        margin-left: 8px;
        border-color: #2f6bff !important;
        color: #2f6bff !important;
        background: #f2f6ff !important;
      }
      #${BTN_ID}:hover { background: #e3ecff !important; }
      #${MODAL_ID} {
        position: fixed; inset: 0; z-index: 99999;
        background: rgba(15, 23, 42, 0.48);
        display: flex; align-items: center; justify-content: center;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif;
      }
      #${MODAL_ID} .lxos-card {
        width: min(1240px, 95vw); max-height: 90vh;
        background: #fff; border-radius: 10px;
        box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
        display: flex; flex-direction: column; overflow: hidden;
        color: #1f2937; font-size: 13px;
      }
      #${MODAL_ID} .lxos-head {
        display: flex; align-items: center; justify-content: space-between;
        padding: 13px 18px; border-bottom: 1px solid #e5e7eb; background: #f8fafc;
      }
      #${MODAL_ID} .lxos-title { font-size: 15px; font-weight: 600; color: #111827; }
      #${MODAL_ID} .lxos-sub { font-size: 12px; color: #6b7280; margin-top: 2px; }
      #${MODAL_ID} .lxos-close {
        border: none; background: transparent; font-size: 20px; line-height: 1;
        cursor: pointer; color: #6b7280; padding: 4px 8px; border-radius: 6px;
      }
      #${MODAL_ID} .lxos-close:hover { background: #e5e7eb; color: #111827; }
      #${MODAL_ID} .lxos-controls {
        padding: 11px 18px; border-bottom: 1px solid #e5e7eb;
        display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; background: #fff;
      }
      #${MODAL_ID} .lxos-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      #${MODAL_ID} label { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
      #${MODAL_ID} input[type="date"], #${MODAL_ID} input[type="text"], #${MODAL_ID} select {
        border: 1px solid #d1d5db; border-radius: 6px; padding: 4px 8px; font-size: 12px; background: #fff;
      }
      #${MODAL_ID} .lxos-btn {
        border: 1px solid #d1d5db; background: #fff; color: #374151;
        border-radius: 6px; padding: 5px 11px; font-size: 12px; cursor: pointer; font-weight: 500;
      }
      #${MODAL_ID} .lxos-btn:hover { background: #f3f4f6; }
      #${MODAL_ID} .lxos-btn-xs { padding: 2px 7px; font-size: 11px; }
      #${MODAL_ID} .lxos-btn-primary { border-color: #2563eb; background: #2563eb; color: #fff; }
      #${MODAL_ID} .lxos-btn-primary:hover { background: #1d4ed8; }
      #${MODAL_ID} .lxos-btn-danger { border-color: #dc2626; background: #dc2626; color: #fff; }
      #${MODAL_ID} .lxos-btn-success { border-color: #059669; background: #059669; color: #fff; }
      #${MODAL_ID} .lxos-btn-success:hover { background: #047857; }
      #${MODAL_ID} .lxos-btn:disabled { opacity: 0.55; cursor: not-allowed; }
      #${MODAL_ID} .lxos-banner {
        padding: 8px 18px; font-size: 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px;
      }
      #${MODAL_ID} .lxos-banner.info { background: #eff6ff; color: #1e40af; border-bottom: 1px solid #dbeafe; }
      #${MODAL_ID} .lxos-banner.error { background: #fef2f2; color: #991b1b; border-bottom: 1px solid #fecaca; }
      #${MODAL_ID} .lxos-banner.success { background: #ecfdf5; color: #065f46; border-bottom: 1px solid #a7f3d0; }
      #${MODAL_ID} .lxos-banner.confirm { background: #fffbeb; color: #92400e; border-bottom: 1px solid #fde68a; }
      #${MODAL_ID} .lxos-prog-track { width: 160px; height: 6px; background: #dbeafe; border-radius: 999px; overflow: hidden; }
      #${MODAL_ID} .lxos-prog-bar { height: 100%; background: #2563eb; transition: width 0.2s; }
      #${MODAL_ID} .lxos-subbar {
        padding: 8px 18px; border-bottom: 1px solid #f1f5f9; background: #f8fafc;
        display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      }
      #${MODAL_ID} .lxos-chip {
        border: 1px solid #d1d5db; background: #fff; color: #374151;
        border-radius: 999px; padding: 3px 10px; font-size: 11px; cursor: pointer;
      }
      #${MODAL_ID} .lxos-chip.active { border-color: #2563eb; background: #eff6ff; color: #1d4ed8; font-weight: 600; }
      #${MODAL_ID} .lxos-body { flex: 1; overflow: auto; padding: 10px 18px; }
      #${MODAL_ID} table { width: 100%; border-collapse: collapse; font-size: 12px; }
      #${MODAL_ID} th {
        position: sticky; top: 0; background: #f8fafc; z-index: 1;
        text-align: left; padding: 8px 8px; border-bottom: 1px solid #e5e7eb;
        font-weight: 600; color: #374151; white-space: nowrap;
      }
      #${MODAL_ID} td { padding: 7px 8px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
      #${MODAL_ID} tr:hover td { background: #f8fafc; }
      #${MODAL_ID} .lxos-badge {
        display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap;
      }
      #${MODAL_ID} .lxos-badge.ready { background: #dcfce7; color: #166534; }
      #${MODAL_ID} .lxos-badge.warn { background: #fef3c7; color: #92400e; }
      #${MODAL_ID} .lxos-badge.muted { background: #f3f4f6; color: #4b5563; }
      #${MODAL_ID} .lxos-badge.err { background: #fee2e2; color: #991b1b; }
      #${MODAL_ID} .lxos-ev { font-size: 11px; color: #4b5563; line-height: 1.5; }
      #${MODAL_ID} .lxos-ev code {
        background: #f1f5f9; padding: 1px 4px; border-radius: 3px; font-family: ui-monospace, Menlo, monospace;
      }
      #${MODAL_ID} .lxos-foot {
        padding: 11px 18px; border-top: 1px solid #e5e7eb; background: #f8fafc;
        display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
      }
    `;
    document.head.appendChild(style);
  }

  function statusBadgeHtml(status) {
    const map = {
      ready: ['ready', '候选就绪'],
      written: ['ready', '已回填'],
      warn_window_clipped: ['warn', '首日期初>0·需扩窗'],
      warn_after_first_order: ['warn', '晚于首单·需复核'],
      no_ledger_sync: ['warn', '可售>0·账未同步'],
      no_sellable: ['muted', '无上架记录'],
      already_filled: ['muted', '已有值·默认跳过'],
      missing_seller_map: ['err', '缺店铺映射'],
    };
    const [cls, label] = map[status] || ['muted', status];
    return `<span class="lxos-badge ${cls}">${label}</span>`;
  }

  function buildStoreSelectOptions() {
    const countries = [...new Set(state.sellerList.map((s) => s.country).filter(Boolean))];
    const opts = ['<option value="">-- 请选择店铺或站点 --</option>'];
    if (countries.length) {
      opts.push('<optgroup label="按站点整站拉取">');
      for (const c of countries) {
        const cnt = state.sellerList.filter((s) => s.country === c).length;
        const val = `COUNTRY:${c}`;
        opts.push(`<option value="${xmlEscape(val)}" ${state.selectedStoreSid === val ? 'selected' : ''}>全${xmlEscape(c)}站（${cnt} 家店铺）</option>`);
      }
      opts.push('</optgroup>');
    }
    opts.push('<optgroup label="按单店整店拉取">');
    for (const s of state.sellerList) {
      const val = String(s.sid);
      opts.push(`<option value="${xmlEscape(val)}" ${String(state.selectedStoreSid) === val ? 'selected' : ''}>${xmlEscape(s.name)}（${xmlEscape(s.country)}）</option>`);
    }
    opts.push('</optgroup>');
    return opts.join('');
  }

  function renderModal() {
    const existing = document.getElementById(MODAL_ID);
    if (!state.modalOpen) {
      if (existing) existing.remove();
      return;
    }

    const ctx = readTableContext();
    const selectedCount = state.results.filter((r) => r.selected && normalizeYMD(r.edited_date, '-')).length;
    const readyCount = state.results.filter((r) => r.status === 'ready').length;
    const warnCount = state.results.filter((r) => ['warn_window_clipped', 'warn_after_first_order', 'no_ledger_sync'].includes(r.status)).length;
    const clippedCount = state.results.filter((r) => r.status === 'warn_window_clipped').length;
    const noSellableCount = state.results.filter((r) => r.status === 'no_sellable').length;
    const filledCount = state.results.filter((r) => r.status === 'already_filled' || r.status === 'written').length;
    const busy = state.loading || state.writing;

    const filtered = getFilteredResults();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PREVIEW_PAGE_SIZE));
    if (state.previewPage > totalPages) state.previewPage = totalPages;
    const pageStart = (state.previewPage - 1) * PREVIEW_PAGE_SIZE;
    const pageItems = filtered.slice(pageStart, pageStart + PREVIEW_PAGE_SIZE);
    const pendingDetailsOnPage = pageItems.filter((r) => r.hit_row && r.seller_id && !r.detail_loaded).length;

    const wrap = existing || document.createElement('div');
    wrap.id = MODAL_ID;
    wrap.innerHTML = `
      <div class="lxos-card">
        <div class="lxos-head">
          <div>
            <div class="lxos-title">Listing 开售时间回填助手 <span style="font-size:11px;color:#2563eb;font-weight:500;">v${SCRIPT_VERSION}</span></div>
            <div class="lxos-sub">口径：同店铺、同站点、同 MSKU 的 FBA 可售（SELLABLE）首次 0→正 日期 · 支持跨页/整店拉取 · 确认后一键直接回填（只补空值，不改首单与备注），亦支持导出 V357 表</div>
          </div>
          <button class="lxos-close" data-act="close" title="关闭">×</button>
        </div>

        <div class="lxos-controls">
          <div class="lxos-group">
            <strong>范围：</strong>
            <label><input type="radio" name="lxos-scope" value="selected" ${state.scope === 'selected' ? 'checked' : ''}> 已勾选 (${ctx.checked.length}${ctx.checked.length === 0 ? ', 试跑前3条' : ''})</label>
            <label><input type="radio" name="lxos-scope" value="page" ${state.scope === 'page' ? 'checked' : ''}> 当前页 (${ctx.all.length})</label>
            <label><input type="radio" name="lxos-scope" value="filter_all" ${state.scope === 'filter_all' ? 'checked' : ''}> 当前筛选全部页 (${ctx.totalFiltered} 条)</label>
            <label><input type="radio" name="lxos-scope" value="store_all" ${state.scope === 'store_all' ? 'checked' : ''}> 指定整店/整站</label>
            <label><input type="radio" name="lxos-scope" value="manual" ${state.scope === 'manual' ? 'checked' : ''}> 指定 MSKU</label>
          </div>

          <div class="lxos-group">
            <strong>窗口：</strong>
            <input type="date" data-field="startDate" value="${xmlEscape(state.startDate)}" title="留空=按每批最早刊登日前3天自动回溯（自动85天分片）">
            <span>～</span>
            <input type="date" data-field="endDate" value="${xmlEscape(state.endDate)}">
            ${state.startDate ? `<button class="lxos-btn lxos-btn-xs" data-act="clear-start" title="恢复每批按刊登日自动定窗">自动起点</button>` : `<span style="font-size:11px;color:#6b7280;">(留空=按刊登日自动)</span>`}
          </div>

          <div class="lxos-group">
            <label><input type="checkbox" data-field="onlyBlank" ${state.onlyBlank ? 'checked' : ''}> 仅查开售时间为空</label>
            <label><input type="checkbox" data-field="onlyFba" ${state.onlyFba ? 'checked' : ''}> 仅查 FBA</label>
          </div>

          <div class="lxos-group" style="margin-left:auto;">
            ${clippedCount > 0 && !busy ? `<button class="lxos-btn" data-act="expand90">向前扩窗 90 天</button>` : ''}
            ${busy
              ? `<button class="lxos-btn lxos-btn-danger" data-act="cancel">${state.writing ? '停止回填' : '停止查询'}</button>`
              : `<button class="lxos-btn lxos-btn-primary" data-act="query">开始批量查询</button>`}
          </div>

          ${state.scope === 'store_all' ? `
            <div style="width:100%;display:flex;gap:8px;align-items:center;">
              <span style="white-space:nowrap;color:#4b5563;">目标店铺/站点：</span>
              <select data-field="selectedStoreSid" style="min-width:280px;">${buildStoreSelectOptions()}</select>
              <span style="font-size:11px;color:#6b7280;">自动按每页 200 条跨页拉全量，再按 40 MSKU / 85 天分片查分类账</span>
            </div>
          ` : ''}

          ${state.scope === 'manual' ? `
            <div style="width:100%;display:flex;gap:8px;align-items:center;">
              <span style="white-space:nowrap;color:#4b5563;">MSKU 列表：</span>
              <input type="text" data-field="manualMskus" style="flex:1;" placeholder="逗号或空格分隔（当前页没有时自动跨页检索服务端）" value="${xmlEscape(state.manualMskus)}">
            </div>
          ` : ''}
        </div>

        ${state.progressText ? `
          <div class="lxos-banner info">
            <span>⏳ ${xmlEscape(state.progressText)}</span>
            <div class="lxos-prog-track"><div class="lxos-prog-bar" style="width:${state.progressPct}%;"></div></div>
          </div>
        ` : ''}
        ${state.errorText ? `<div class="lxos-banner error"><span>⚠️ ${xmlEscape(state.errorText)}</span></div>` : ''}
        ${state.confirmWritePlan ? `
          <div class="lxos-banner confirm">
            <span>⚠️ <strong>确认直接回填领星？</strong>将写入 <strong>${state.confirmWritePlan.totalItems}</strong> 条开售时间（覆盖 ${state.confirmWritePlan.distinctDates.length} 个日期：${xmlEscape(state.confirmWritePlan.distinctDates.slice(0, 4).join('、'))}${state.confirmWritePlan.distinctDates.length > 4 ? ' 等' : ''}，分 ${state.confirmWritePlan.batches.length} 批提交）。仅更新「开售时间」，不改首单时间与备注，不覆盖已有值。</span>
            <div class="lxos-group">
              <button class="lxos-btn lxos-btn-success" data-act="confirm-direct-write">确认回填领星</button>
              <button class="lxos-btn" data-act="cancel-direct-write">取消</button>
            </div>
          </div>
        ` : ''}
        ${state.lastWriteInfo ? `
          <div class="lxos-banner ${state.lastWriteInfo.failedCount > 0 ? 'confirm' : 'success'}">
            <span>${state.lastWriteInfo.failedCount > 0 ? '⚠️' : '✅'} 一键回填完成（${xmlEscape(state.lastWriteInfo.finishedAt)}）：成功 <strong>${state.lastWriteInfo.succeededCount}</strong> 条${state.lastWriteInfo.failedCount > 0 ? `，失败 <strong>${state.lastWriteInfo.failedCount}</strong> 条` : ''}${state.lastWriteInfo.cancelled ? '（已中途停止）' : ''}。Listing 列表已自动刷新。</span>
          </div>
        ` : ''}
        ${state.lastExportInfo ? `
          <div class="lxos-banner success">
            <span>✅ 已生成领星 V357 导入表：<strong>${xmlEscape(state.lastExportInfo.filename)}</strong>（共 ${state.lastExportInfo.exportedCount} 条${state.lastExportInfo.fileCount > 1 ? `，已按 5,000 条上限拆为 ${state.lastExportInfo.fileCount} 份` : ''}${state.lastExportInfo.skippedDuplicates ? `，已去重 ${state.lastExportInfo.skippedDuplicates} 条` : ''}）。请打开「导入本地信息」，<strong>只勾选「开售时间」</strong>后上传。</span>
            <button class="lxos-btn lxos-btn-success" data-act="open-native-import">打开领星「导入本地信息」</button>
          </div>
        ` : ''}

        ${state.results.length > 0 ? `
          <div class="lxos-subbar">
            <div class="lxos-group">
              <button class="lxos-chip ${state.statusFilter === 'all' ? 'active' : ''}" data-act="filter-status" data-val="all">全部 (${state.results.length})</button>
              <button class="lxos-chip ${state.statusFilter === 'ready' ? 'active' : ''}" data-act="filter-status" data-val="ready">候选就绪 (${readyCount})</button>
              <button class="lxos-chip ${state.statusFilter === 'warn' ? 'active' : ''}" data-act="filter-status" data-val="warn">需核对/扩窗 (${warnCount})</button>
              <button class="lxos-chip ${state.statusFilter === 'no_sellable' ? 'active' : ''}" data-act="filter-status" data-val="no_sellable">无上架记录 (${noSellableCount})</button>
              ${filledCount > 0 ? `<button class="lxos-chip ${state.statusFilter === 'already_filled' ? 'active' : ''}" data-act="filter-status" data-val="already_filled">已有值 (${filledCount})</button>` : ''}
            </div>
            <div class="lxos-group">
              <input type="text" data-field="searchKeyword" placeholder="筛选 MSKU / ASIN / 店铺" value="${xmlEscape(state.searchKeyword)}" style="width:180px;">
              ${pendingDetailsOnPage > 0 && !state.loading ? `<button class="lxos-btn lxos-btn-xs" data-act="fetch-page-details">补查本页 ${pendingDetailsOnPage} 条货件凭证</button>` : ''}
            </div>
          </div>
        ` : ''}

        <div class="lxos-body">
          ${state.results.length === 0 ? `
            <div style="padding:36px 16px;text-align:center;color:#6b7280;">
              选择范围（支持<strong>当前筛选全部页</strong>或<strong>指定整店/整站</strong>），点击 <strong>「开始批量查询」</strong> 提取 FBA 首次上架候选日期与凭证。
            </div>
          ` : `
            <table>
              <thead>
                <tr>
                  <th style="width:32px;"><input type="checkbox" data-act="toggle-all" ${selectedCount > 0 && selectedCount === state.results.filter(r => normalizeYMD(r.edited_date, '-') && (!r.current_on_sale_time || state.allowOverwrite)).length ? 'checked' : ''}></th>
                  <th>店铺 / 站点</th>
                  <th>MSKU / ASIN / FNSKU</th>
                  <th>当前可售 / 现开售时间</th>
                  <th>创建时间 / 首单时间</th>
                  <th>判定状态</th>
                  <th>候选日期（YYYY/MM/DD）</th>
                  <th>分类账与收货凭证</th>
                </tr>
              </thead>
              <tbody>
                ${pageItems.map((r) => {
                  const idx = state.results.indexOf(r);
                  return `
                    <tr>
                      <td><input type="checkbox" data-act="row-select" data-idx="${idx}" ${r.selected ? 'checked' : ''} ${!normalizeYMD(r.edited_date, '-') ? 'disabled' : ''}></td>
                      <td>
                        <div style="font-weight:600;">${xmlEscape(r.seller_name)}</div>
                        <div style="color:#6b7280;">${xmlEscape(r.country)} (${xmlEscape(r.location)})</div>
                      </td>
                      <td>
                        <div style="font-weight:600;">${xmlEscape(r.msku)}</div>
                        <div style="color:#6b7280;font-size:11px;">${xmlEscape(r.asin)} · ${xmlEscape(r.fnsku || '-')}</div>
                      </td>
                      <td>
                        <div>FBA可售：<strong>${r.fulfillable}</strong></div>
                        <div style="color:#6b7280;font-size:11px;">现值：${xmlEscape(r.current_on_sale_time || '（空）')}</div>
                      </td>
                      <td>
                        <div style="font-size:11px;">建：${xmlEscape(r.open_date || '-')}</div>
                        <div style="font-size:11px;color:#6b7280;">首单：${xmlEscape(r.first_order_time || '-')}</div>
                      </td>
                      <td>${statusBadgeHtml(r.status)}</td>
                      <td>
                        <input type="date" data-act="row-date" data-idx="${idx}" value="${xmlEscape(r.edited_date)}" style="width:130px;">
                        <div style="font-size:11px;color:#6b7280;margin-top:2px;">导入值：<code>${xmlEscape(r.edited_date ? normalizeYMD(r.edited_date, '/') : '-')}</code></div>
                      </td>
                      <td class="lxos-ev">
                        <div>${xmlEscape(r.reason)}</div>
                        ${r.earliest_row ? `<div>首条：<code>${r.earliest_row.date}</code> 期初 ${r.earliest_row.start} → 期末 ${r.earliest_row.end}（窗口 ${r.query_start_date}～${r.query_end_date}，${r.ledger_days} 天）</div>` : ''}
                        ${(r.detail_events || []).slice(0, 2).map((ev) => `
                          <div>凭证：<code>${xmlEscape(ev.date)}</code> ${xmlEscape(ev.eventTypeDesc)} <code>${xmlEscape(ev.referenceId || '-')}</code> FC:${xmlEscape(ev.fulfillmentCenter || '-')} 数量 ${ev.quantity > 0 ? '+' + ev.quantity : ev.quantity}</div>
                        `).join('')}
                        ${r.hit_row && !r.detail_loaded ? `<div style="margin-top:3px;"><button class="lxos-btn lxos-btn-xs" data-act="fetch-row-detail" data-idx="${idx}" ${r.detail_loading ? 'disabled' : ''}>${r.detail_loading ? '拉取中…' : '查货件凭证'}</button></div>` : ''}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          `}
        </div>

        <div class="lxos-foot">
          <div style="color:#4b5563;font-size:12px;">
            ${state.lastQueryMeta ? `${xmlEscape(state.lastQueryMeta.scopeLabel)} · 实查 <strong>${state.lastQueryMeta.count}</strong> 条${state.lastQueryMeta.skippedFilled ? `（跳过已有值 ${state.lastQueryMeta.skippedFilled} 条）` : ''} · 就绪 <strong>${readyCount}</strong> 条 · 已选导出 <strong>${selectedCount}</strong> 条` : '就绪'}
          </div>
          <div class="lxos-group">
            ${totalPages > 1 ? `
              <button class="lxos-btn lxos-btn-xs" data-act="prev-page" ${state.previewPage <= 1 ? 'disabled' : ''}>上一页</button>
              <span style="font-size:12px;color:#4b5563;">${state.previewPage} / ${totalPages}</span>
              <button class="lxos-btn lxos-btn-xs" data-act="next-page" ${state.previewPage >= totalPages ? 'disabled' : ''}>下一页</button>
            ` : ''}
            <button class="lxos-btn" data-act="export-csv" ${state.results.length === 0 || busy ? 'disabled' : ''}>导出证据 CSV</button>
            <button class="lxos-btn" data-act="export-xlsx" ${selectedCount === 0 || busy ? 'disabled' : ''}>导出 V357 表 (${selectedCount})</button>
            <button class="lxos-btn lxos-btn-success" data-act="direct-write" ${selectedCount === 0 || busy ? 'disabled' : ''}>一键回填开售时间 (${selectedCount} 条)</button>
            <button class="lxos-btn" data-act="close">关闭</button>
          </div>
        </div>
      </div>
    `;

    if (!existing) document.body.appendChild(wrap);
  }

  async function openModal() {
    injectStyle();
    state.modalOpen = true;
    const ctx = readTableContext();
    if (ctx.checked.length > 0 && state.results.length === 0) state.scope = 'selected';
    renderModal();
    if (!state.sellerList.length) {
      try {
        await ensureSellerMap();
        if (!state.selectedStoreSid && ctx.curParams && ctx.curParams.sids && !String(ctx.curParams.sids).includes(',')) {
          state.selectedStoreSid = String(ctx.curParams.sids);
        }
        renderModal();
      } catch {}
    }
  }

  function closeModal() {
    if (state.loading) state.cancelRequested = true;
    state.modalOpen = false;
    renderModal();
  }

  function onModalClick(e) {
    const modal = document.getElementById(MODAL_ID);
    if (!modal || !modal.contains(e.target)) return;
    if (e.target === modal) { closeModal(); return; }
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.getAttribute('data-act');
    if (act === 'close') closeModal();
    else if (act === 'query') runCandidateLookup();
    else if (act === 'cancel') { state.cancelRequested = true; renderModal(); }
    else if (act === 'clear-start') { state.startDate = ''; renderModal(); }
    else if (act === 'expand90') {
      const baseStart = state.startDate || (state.lastQueryMeta && state.lastQueryMeta.startDate) || formatDateYMD(new Date(), '-');
      runCandidateLookup(addDaysYMD(baseStart, -90));
    } else if (act === 'export-xlsx') exportSelectedXlsx();
    else if (act === 'export-csv') exportEvidenceCsvFile();
    else if (act === 'direct-write') requestDirectWriteConfirm();
    else if (act === 'confirm-direct-write') executeDirectBackfill();
    else if (act === 'cancel-direct-write') { state.confirmWritePlan = null; renderModal(); }
    else if (act === 'open-native-import') openNativeImportLocalInfo();
    else if (act === 'filter-status') {
      state.statusFilter = actEl.getAttribute('data-val') || 'all';
      state.previewPage = 1;
      renderModal();
    } else if (act === 'prev-page') {
      if (state.previewPage > 1) { state.previewPage -= 1; renderModal(); }
    } else if (act === 'next-page') {
      state.previewPage += 1;
      renderModal();
    } else if (act === 'fetch-row-detail') {
      fetchDetailForRow(Number(actEl.getAttribute('data-idx')));
    } else if (act === 'fetch-page-details') {
      fetchDetailsForVisiblePage();
    }
  }

  function onModalChange(e) {
    const modal = document.getElementById(MODAL_ID);
    if (!modal || !modal.contains(e.target)) return;
    const el = e.target;
    if (el.name === 'lxos-scope') {
      state.scope = el.value;
      renderModal();
    } else if (el.getAttribute('data-field') === 'startDate') {
      state.startDate = el.value;
      renderModal();
    } else if (el.getAttribute('data-field') === 'endDate') {
      state.endDate = el.value;
    } else if (el.getAttribute('data-field') === 'onlyBlank') {
      state.onlyBlank = !!el.checked;
    } else if (el.getAttribute('data-field') === 'onlyFba') {
      state.onlyFba = !!el.checked;
    } else if (el.getAttribute('data-field') === 'selectedStoreSid') {
      state.selectedStoreSid = el.value;
    } else if (el.getAttribute('data-field') === 'manualMskus') {
      state.manualMskus = el.value;
    } else if (el.getAttribute('data-act') === 'row-select') {
      const idx = Number(el.getAttribute('data-idx'));
      if (state.results[idx]) {
        state.results[idx].selected = !!el.checked;
        renderModal();
      }
    } else if (el.getAttribute('data-act') === 'row-date') {
      const idx = Number(el.getAttribute('data-idx'));
      if (state.results[idx]) {
        state.results[idx].edited_date = el.value;
        if (normalizeYMD(el.value, '-') && !state.results[idx].current_on_sale_time) {
          state.results[idx].selected = true;
        }
        renderModal();
      }
    } else if (el.getAttribute('data-act') === 'toggle-all') {
      const checked = !!el.checked;
      for (const r of state.results) {
        if (normalizeYMD(r.edited_date, '-') && (!r.current_on_sale_time || state.allowOverwrite)) {
          r.selected = checked;
        }
      }
      renderModal();
    }
  }

  function onModalInput(e) {
    const modal = document.getElementById(MODAL_ID);
    if (!modal || !modal.contains(e.target)) return;
    const field = e.target.getAttribute('data-field');
    if (field === 'manualMskus') {
      state.manualMskus = e.target.value;
    } else if (field === 'searchKeyword') {
      state.searchKeyword = e.target.value;
      state.previewPage = 1;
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
      const oldBtn = document.getElementById(BTN_ID);
      if (oldBtn) oldBtn.remove();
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
    btn.textContent = '开售时间回填';
    btn.title = '从 FBA 每日库存分类账提取首次可售日期并生成领星 V357 导入表（不自动写入）';
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openModal();
    });
    bar.appendChild(btn);
  }

  document.addEventListener('click', onModalClick, true);
  document.addEventListener('change', onModalChange, true);
  document.addEventListener('input', onModalInput, true);
  document.addEventListener('keydown', onKeydown, true);

  const observer = new MutationObserver(() => mountToolbarButton());
  observer.observe(document.body, { childList: true, subtree: true });
  mountToolbarButton();

  window.__lxOnSaleBackfill = {
    version: SCRIPT_VERSION,
    core: Core,
    state,
    openModal,
    closeModal,
    runCandidateLookup,
    fetchDetailForRow,
    fetchDetailsForVisiblePage,
    exportSelectedXlsx,
    requestDirectWriteConfirm,
    executeDirectBackfill,
    openNativeImportLocalInfo,
    teardown() {
      observer.disconnect();
      document.removeEventListener('click', onModalClick, true);
      document.removeEventListener('change', onModalChange, true);
      document.removeEventListener('input', onModalInput, true);
      document.removeEventListener('keydown', onKeydown, true);
      const b = document.getElementById(BTN_ID); if (b) b.remove();
      const m = document.getElementById(MODAL_ID); if (m) m.remove();
      const s = document.getElementById(STYLE_ID); if (s) s.remove();
    },
  };

  console.info(`${LOG} v${SCRIPT_VERSION} 已挂载`);
})();
