// ==UserScript==
// @name         领星 ERP 列模板一键应用
// @namespace    https://github.com/wrangler1024/crossborder-userscripts
// @version      0.5.0
// @description  领星 ERP 各列表页的列配置面板里加「团队模版」「导出配置」「导入配置文件」。选一套模版只改面板草稿，点原生「保存并应用」才生效，点「取消」可还原
// @author       Jeff
// @match        https://erp.lingxing.com/erp/*
// @run-at       document-idle
// @noframes
// @grant        none
// @sandbox      raw
// @icon         https://www.google.com/s2/favicons?sz=64&domain=lingxing.com
// @updateURL    https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-product-column-preset/lingxing-product-column-preset.user.js
// @downloadURL  https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-product-column-preset/lingxing-product-column-preset.user.js
// @supportURL   https://github.com/wrangler1024/crossborder-userscripts/issues
// ==/UserScript==

(function () {
  'use strict';

  const LOG = '[列模板]';
  const SCRIPT_VERSION = '0.5.0';

  // 卸掉另一个实例（重复注入、升级、调试）。
  // 0.5.0 以前的实例对外给的是 dispose()，本版给 teardown()：旧脚本在本版之后启动时找不到 dispose，卸不掉本版；
  // 本版看到旧实例就把它卸掉。两个版本同时装着，最后只有本版在运行
  function retire(other) {
    if (!other || other === SELF) return;
    try {
      if (typeof other.dispose === 'function') other.dispose();
      else if (typeof other.teardown === 'function') other.teardown();
    } catch (e) {
      // 对方卸不掉不影响本版
    }
    // 旧实例卸载时会删掉同名的样式节点，补回来
    if (SELF) injectStyle();
  }
  // 入口被别的实例占了：卸掉它，入口指回本版
  function ownEntry() {
    if (window.__lxpcp === SELF) return;
    retire(window.__lxpcp);
    window.__lxpcp = SELF;
  }
  let SELF = null;
  retire(window.__lxpcp);

  // 远端模版清单：改这个 JSON 就能给全团队加模版，不用发版
  const REMOTE_PRESETS_URL =
    'https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-product-column-preset/presets.json';
  const LS_REMOTE = 'lxpcp.remote.v1';
  const LS_REMOTE_AT = 'lxpcp.remote.at.v1';
  const LS_IMPORTED = 'lxpcp.imported.v2';
  const LS_IMPORTED_LEGACY = 'lxpcp.imported.v1';
  const LS_MINE_LEGACY = 'lxpcp.mine.v1'; // 0.3.0 的「我的模板」，读出来并入「已导入」
  const REMOTE_TTL = 6 * 60 * 60 * 1000; // 6 小时
  const MATCH_MIN = 0.8; // 模版里的列在当前页面（维度）至少要匹配这么多，否则视为不适用
  const FIXED_MAX = 7; // 领星的默认上限；面板自己的 customConfig.limitFix 优先（有的页面是 5 或 4）
  // 0.5.0 以前脚本只在产品表现页运行，那时存下的模版和远端清单都归这个页面
  const LEGACY_PAGE = '/erp/productExpressionNew';
  const UNSAVED = '未保存，点「保存并应用」生效';

  // ------------------------------------------------------------------
  // 模板数据结构
  //   { id, name, fixedCount, columns: ['property', ...], source, page, path }
  //   columns 用 ERP 的 property（英文 id），顺序即显示顺序，前 fixedCount 列固定。
  //   不用中文标题做键：ERP 改文案不影响，改标题也不会失效。
  //   page 是页面的列配置键（customColumnKey），path 是页面地址：写了就只在这个页面出现，都不写表示不限。
  //   同一个页面的不同维度（如产品表现的 ASIN、SKU）列配置键不同，按 page 区分就够；
  //   个别不同页面共用一个列配置键，再用 path 区分。
  // ------------------------------------------------------------------

  // 断网或 GitHub 访问不了时的兜底。远端清单里有相同 id 的，以远端为准
  const BUILTIN = [
    {
      id: 'tongyong-1208',
      name: '通用模板1208',
      // 产品表现的各个维度都能看到它，列对不上的维度显示「不可用」（和 0.4.x 一样；父ASIN 维度 44 列全能对上）
      path: '/erp/productExpressionNew',
      fixedCount: 5,
      columns: [
        'operate1', 'asin', 'volume', 'operation', 'order_items',
        'ad_order_quantity', 'seller_name', 'amount',
        'afn_fulfillable_quantity', 'afn_total_inbound', 'available_days',
        'promotion_order_items', 'cate_rank', 'small_cate_rank',
        'avg_star', 'reviews_count', 'impressions', 'clicks',
        'sessions_total', 'ctr', 'spend', 'cpc', 'volume_avg_7d',
        'acos', 'acoas', 'asoas', 'adv_rate', 'ad_sales_amount',
        'ad_cvr', 'volume_cvr', 'return_goods_count', 'return_goods_rate',
        'return_count', 'return_rate', 'month_stock_sales_ratio',
        'seller_sku', 'local_sku', 'principal_names', 'afn_reserved_quantity',
        'sessions', 'browser_session_percentage', 'sessions_mobile',
        'mobile_app_session_percentage', 'ads_sales_volume_quantity',
      ],
    },
    // 0.5.0 起按页面发布。下面四套是统计模块的首批团队模版（2026-12-09 定稿）
    {
      id: 'tongyong-1209-sale-board',
      name: '通用模板1209',
      page: 'board-performance-custom-table',
      fixedCount: 2,
      columns: [
        'sellerName', 'drill',
        'volume', 'netAmount', 'amount', 'orderItems',
        'available_inventory', 'availableDays',
        'grossProfit', 'grossRate', 'totalRefundsRate', 'returnGoodsRate',
        'sessionsTotal', 'cvr',
        'spend', 'adSpendRate', 'advRate', 'acos',
      ],
    },
    {
      id: 'tongyong-1209-asin360',
      name: '通用模板1209',
      page: 't-product-expression-detail-new',
      fixedCount: 2,
      columns: [
        'r_date', 'volume',
        'amount', 'order_items',
        'price', 'cate_rank', 'small_cate_rank', 'avg_star', 'reviews_count', 'return_rate', 'return_goods_rate',
        'afn_fulfillable_quantity', 'fbm_quantity',
        'sessions_total', 'cvr', 'volume_cvr',
        'impressions', 'clicks', 'spend', 'ad_sales_amount', 'adv_rate', 'ctr', 'cpc', 'acos', 'acoas', 'asoas',
      ],
    },
    {
      id: 'tongyong-1209-sale-analysis',
      name: '通用模板1209',
      page: 'new-sale-analysis-column-v3',
      fixedCount: 2,
      columns: [
        'product_info', 'operate', 'seller_name', 'tags',
        'volume1', 'order_items1', 'amount1', 'ads_cost1', 'acos1',
        'volume2', 'amount2', 'volume3', 'amount3',
        'last_7day_average_volume', 'last_30day_average_volume', 'cate_rank', 'small_cate_rank', 'fbaSale', 'fbaStockOnway',
      ],
    },
    {
      id: 'tongyong-1209-settle-profit',
      name: '通用模板1209',
      page: 'new-msku-key-2',
      fixedCount: 5,
      columns: [
        'smallImageUrl', 'operate', 'msku', 'asin', 'storeName',
        'country',
        'totalSalesQuantity', 'totalSalesAmount', 'totalAdsSales', 'refundsRate',
        'platformFee', 'totalFbaDeliveryFee', 'totalAdsCost', 'promotionFee', 'totalStorageFee',
        'cgPrice', 'cgTransportCosts', 'totalCost', 'proportionOfTotalCost',
        'grossProfit', 'grossRate',
      ],
    },
  ];

  // ------------------------------------------------------------------
  // 模板仓库：远端（presets.json）→ localStorage → 内置
  // ------------------------------------------------------------------
  function readLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeLS(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      // 存储满或无权限：写入失败要让界面知道，不能提示「已导入」却没存上
      console.warn(LOG, '本机存储写入失败', key, e);
      return false;
    }
  }

  const arr = (v) => (Array.isArray(v) ? v : []);

  const fixedCountOf = (raw) => {
    const n = Math.floor(Number(raw.fixedCount != null ? raw.fixedCount : raw.fixed) || 0);
    return Math.max(0, Math.min(n, FIXED_MAX));
  };

  // 统一清洗外部模版，脏数据进不来。重复的列只算一次，否则匹配率会被拉低
  function normalizePreset(raw, source) {
    if (!raw || typeof raw !== 'object') return null;
    const columns = Array.isArray(raw.columns) ? [...new Set(raw.columns.filter((c) => typeof c === 'string' && c))] : [];
    if (!columns.length) return null;
    const name = String(raw.name || '未命名模版').slice(0, 40);
    const preset = {
      id: String(raw.id || 'p-' + name),
      name,
      fixedCount: fixedCountOf(raw),
      columns,
      source: source || raw.source || 'remote',
    };
    const scope = (v) => (typeof v === 'string' ? v.trim().slice(0, 120) : '');
    const page = scope(raw.page);
    const path = scope(raw.path);
    if (page) preset.page = page;
    if (path) preset.path = path;
    return preset;
  }

  // 旧版存下的模版没有 page / path，只可能在产品表现页用过，就归到产品表现页
  function withLegacyScope(raw) {
    return raw && typeof raw === 'object' && !raw.page && !raw.path ? Object.assign({}, raw, { path: LEGACY_PAGE }) : raw;
  }

  // 页面地址：完全相同，或是它的下级地址（/erp/a 也算 /erp/a/xxx 的页面，但不算 /erp/ab）
  const pathMatches = (path, scope) => path === scope || path.indexOf(scope.replace(/\/$/, '') + '/') === 0;

  // 模版适不适合当前面板：写了 page / path 的要一致
  function appliesTo(preset, host, path) {
    if (preset.page && preset.page !== host.customColumnKey) return false;
    if (preset.path && !pathMatches(path, preset.path)) return false;
    return true;
  }

  // 当前面板能用的模版：内置、远端、已导入三组。远端清单里有同 id 的，内置的那套让位
  // （改 presets.json 就能更新内置模版，不用发版）
  function presetsFor(host, path) {
    const remote = getRemotePresets().filter((p) => appliesTo(p, host, path));
    const ids = new Set(remote.map((p) => p.id));
    return {
      remote,
      builtin: BUILTIN.filter((p) => !ids.has(p.id) && appliesTo(p, host, path)),
      imported: getImportedPresets().filter((p) => appliesTo(p, host, path)),
    };
  }

  function getRemotePresets() {
    return arr(readLS(LS_REMOTE, [])).map((p) => normalizePreset(withLegacyScope(p), 'remote')).filter(Boolean);
  }

  // 导入的模版存在本机。0.3.0 的「我的模板」也读出来放进「已导入」，同名以新数据为准
  function getImportedPresets() {
    const normalize = (list) => list.map((p) => normalizePreset(withLegacyScope(p), 'imported')).filter(Boolean);
    const saved = readLS(LS_IMPORTED, null);
    if (Array.isArray(saved)) return normalize(saved);

    const list = normalize(arr(readLS(LS_IMPORTED_LEGACY, [])));
    const names = new Set(list.map((p) => p.name));
    normalize(arr(readLS(LS_MINE_LEGACY, []))).forEach((p) => {
      if (names.has(p.name)) return;
      names.add(p.name);
      list.push(p);
    });
    return list;
  }

  function saveImportedPresets(list) {
    // 首次改动时一次写入合并后的列表。旧键保留，写入失败仍可读取原来的模版。
    return writeLS(LS_IMPORTED, list);
  }

  // 远端清单同步过就显示时间；没同步过（清单没发布、或访问不了 GitHub）就不显示，
  // 此时下拉里是内置模版和本机导入的模版，照常可用
  function syncLabel() {
    let ts = 0;
    try {
      ts = Number(localStorage.getItem(LS_REMOTE_AT) || 0);
    } catch (e) {
      ts = 0;
    }
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const hm = p(d.getHours()) + ':' + p(d.getMinutes());
    return '已同步 ' + (d.toDateString() === now.toDateString() ? '' : d.getMonth() + 1 + '-' + d.getDate() + ' ') + hm;
  }

  // 远端拉取失败就继续用缓存/内置，不阻塞任何操作
  async function refreshRemotePresets(force) {
    let last = 0;
    try {
      last = Number(localStorage.getItem(LS_REMOTE_AT) || 0);
    } catch (e) {
      last = 0;
    }
    if (!force && Date.now() - last < REMOTE_TTL) return;
    try {
      const res = await fetch(REMOTE_PRESETS_URL, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      // 清单有两种写法：presets 是产品表现那一组（旧版脚本也认这一组）；pages 按页面的列配置键分组，给别的页面用
      const legacy = Array.isArray(data) ? data : data && data.presets;
      const pages = !Array.isArray(data) && data && data.pages && typeof data.pages === 'object' ? data.pages : null;
      if (!Array.isArray(legacy) && !pages) return;
      const list = arr(legacy)
        .map((p) => normalizePreset(withLegacyScope(p), 'remote'))
        .concat(
          Object.keys(pages || {}).flatMap((key) =>
            arr(pages[key]).map((p) => normalizePreset(Object.assign({}, p, { page: key }), 'remote'))
          )
        )
        .filter(Boolean);
      if (!writeLS(LS_REMOTE, list)) return;
      localStorage.setItem(LS_REMOTE_AT, String(Date.now()));
      renderTeam();
    } catch (e) {
      console.warn(LOG, '远端模版拉取失败，继续用本地缓存', e);
    }
  }

  // ------------------------------------------------------------------
  // 界面样式（只作用于 lxpcp- 前缀的节点，不动领星原有样式）
  // ------------------------------------------------------------------
  const CSS = [
    // 面板顶部：分隔线 +「团队模版」入口
    '.lxpcp-div{flex:none;width:1px;height:14px;margin:0 14px;background:#D5D9DE}',
    '.lxpcp-team{display:inline-flex;align-items:center;height:18px;font-size:14px;line-height:18px;color:#33363C;cursor:pointer;user-select:none;white-space:nowrap}',
    '.lxpcp-team .lxpcp-arrow{display:inline-flex;color:#A6ABB4;transition:transform .15s}',
    '.lxpcp-team:hover,.lxpcp-team.lxpcp-open{color:#005BF5}',
    '.lxpcp-team:hover .lxpcp-arrow,.lxpcp-team.lxpcp-open .lxpcp-arrow{color:#005BF5}',
    '.lxpcp-team.lxpcp-open .lxpcp-arrow{transform:rotate(180deg)}',
    // 载入提示条
    '.lxpcp-strip{flex:none;display:flex;align-items:center;gap:8px;min-height:34px;padding:7px 22px;background:#F0F5FF;border-bottom:1px solid #D9E6FF;color:#33363C;font-size:12px;line-height:18px}',
    '.lxpcp-strip .lxpcp-ic{flex:none;display:inline-flex;color:#005BF5}',
    '.lxpcp-strip .lxpcp-act{margin-left:auto;padding-left:12px;color:#005BF5;white-space:nowrap}',
    '.lxpcp-strip .lxpcp-x{margin-left:4px;padding:0 2px;color:#888C94;cursor:pointer;font-size:14px;line-height:1}',
    '.lxpcp-strip.lxpcp-err{background:#FFF3F2;border-bottom-color:#FFD6D2;color:#B3261E}',
    '.lxpcp-strip.lxpcp-err .lxpcp-ic{color:#D4380D}',
    // 「团队模版」下拉
    '.lxpcp-popper{position:absolute;z-index:30;display:none;width:380px;max-height:calc(100vh - 220px);overflow:auto;padding:4px 0 6px;background:#fff;border:1px solid #E6E8EB;border-radius:4px;box-shadow:0 8px 16px 0 rgba(0,0,0,.16);color:#0B1019;font-size:12px;text-align:left}',
    '.lxpcp-tp-head{display:flex;align-items:center;justify-content:space-between;padding:6px 14px 4px;color:#707987}',
    '.lxpcp-tp-sync{color:#A6ABB4}',
    '.lxpcp-tp-row{display:flex;align-items:center;min-height:46px;padding:6px 12px 6px 14px;cursor:pointer}',
    '.lxpcp-tp-row:hover{background:#F5F7FA}',
    '.lxpcp-tp-main{flex:1;min-width:0}',
    '.lxpcp-tp-name{display:flex;align-items:center;gap:6px;line-height:18px;color:#33363C}',
    '.lxpcp-tp-meta{line-height:18px;color:#A6ABB4}',
    '.lxpcp-tp-act{flex:none;display:inline-flex;align-items:center;gap:2px;padding:4px 6px;color:#005BF5}',
    // 删除图标平时占着位置、不显示，鼠标移上去才出现：「载入」不会因为悬停而移位
    '.lxpcp-tp-del{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;visibility:hidden;color:#A6ABB4;cursor:pointer}',
    '.lxpcp-tp-row:hover .lxpcp-tp-del{visibility:visible}',
    '.lxpcp-tp-row:hover .lxpcp-tp-del:hover{color:#B3261E}',
    '.lxpcp-tp-row.lxpcp-na{cursor:not-allowed}',
    '.lxpcp-tp-row.lxpcp-na .lxpcp-tp-name,.lxpcp-tp-row.lxpcp-na .lxpcp-tp-act{color:#A6ABB4}',
    '.lxpcp-tp-tag{padding:0 4px;border:1px solid #E6E8EB;border-radius:2px;font-size:12px;line-height:16px;color:#888C94}',
    '.lxpcp-tp-group{padding:8px 14px 4px;color:#A6ABB4}',
    '.lxpcp-tp-div{height:1px;margin:6px 0;background:#E6E8EB}',
    '.lxpcp-tp-foot{display:flex;align-items:center;justify-content:space-between;padding:6px 14px}',
    '.lxpcp-link{display:inline-flex;align-items:center;gap:4px;padding:4px 6px;color:#005BF5;cursor:pointer;border-radius:4px}',
    '.lxpcp-link:hover{background:rgba(0,91,245,.06)}',
    '.lxpcp-link.lxpcp-muted{color:#707987}',
    '.lxpcp-note{padding:2px 20px 4px;color:#A6ABB4}',
    '.lxpcp-empty{padding:10px 14px 12px;color:#A6ABB4;line-height:18px}',
    // 老式面板上自己补的顶栏：尺寸照原生顶栏（28 高、下留 12、底部一条线）
    '.lxpcp-synth{flex:none;display:flex;align-items:center;justify-content:space-between;height:28px;margin-top:14px;padding:0 22px 12px;border-bottom:1px solid #DFE7F5;box-sizing:content-box;font-family:inherit}',
    // 对话框
    '.lxpcp-dlgwrap{position:absolute;top:0;right:0;bottom:0;left:0;z-index:40;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.45)}',
    '.lxpcp-dlgwrap.lxpcp-open{display:flex}',
    '.lxpcp-dlg{width:460px;max-height:calc(100% - 40px);overflow:auto;background:#fff;border-radius:8px;box-shadow:0 12px 32px rgba(0,0,0,.16);color:#0B1019}',
    '.lxpcp-dlg-h{display:flex;align-items:center;justify-content:space-between;padding:18px 20px 0;font-size:16px;font-weight:600;line-height:24px;color:rgba(0,0,0,.85)}',
    '.lxpcp-dlg-h .lxpcp-x{padding:0 4px;color:#888C94;cursor:pointer;font-size:16px;line-height:1}',
    '.lxpcp-dlg-b{padding:10px 20px 18px;font-size:14px;line-height:20px;color:#33363C}',
    '.lxpcp-dlg-f{display:flex;justify-content:flex-end;gap:12px;padding:0 20px 20px}',
    '.lxpcp-btn{display:inline-flex;align-items:center;justify-content:center;height:32px;padding:7px 14px;border:1px solid #BFC2C7;border-radius:4px;background:#fff;color:#0B1019;font-size:14px;line-height:16px;white-space:nowrap;cursor:pointer}',
    '.lxpcp-btn:hover{color:#005BF5;border-color:#005BF5}',
    '.lxpcp-btn.lxpcp-primary{background:#005BF5;border-color:#005BF5;color:#fff}',
    '.lxpcp-btn.lxpcp-primary:hover{background:#2E7BFF;border-color:#2E7BFF;color:#fff}',
    '.lxpcp-btn:disabled{opacity:.45;cursor:not-allowed}',
    '.lxpcp-btn:disabled:hover{color:#0B1019;border-color:#BFC2C7;background:#fff}',
    '.lxpcp-btn.lxpcp-primary:disabled:hover{color:#fff;border-color:#005BF5;background:#005BF5}',
    '.lxpcp-inp{width:100%;height:32px;margin-top:8px;padding:0 10px;border:1px solid #D5D9DE;border-radius:4px;background:#fff;outline:none;color:#0B1019;font-size:14px}',
    '.lxpcp-inp:focus{border-color:#005BF5}',
    '.lxpcp-hint{margin-top:6px;font-size:12px;line-height:18px;color:#A6ABB4}',
    '.lxpcp-dropzone{display:flex;align-items:center;justify-content:center;gap:10px;height:84px;margin-top:12px;border:1px dashed #BFC2C7;border-radius:6px;background:#FAFBFC;color:#33363C;cursor:pointer;transition:border-color .15s,background-color .15s}',
    '.lxpcp-dropzone b{font-weight:600;color:#005BF5}',
    '.lxpcp-dropzone:hover,.lxpcp-dropzone.lxpcp-over{border-color:#005BF5;background:#F0F5FF}',
    '.lxpcp-dropzone .lxpcp-ic{display:inline-flex;color:#005BF5}',
    '.lxpcp-dropzone .lxpcp-ic svg{width:22px;height:22px}',
    '.lxpcp-dlg input[type=file]{display:none}',
    '.lxpcp-prev{display:flex;align-items:flex-start;gap:6px;margin-top:8px;font-size:13px;line-height:18px;color:#33363C}',
    '.lxpcp-prev .lxpcp-ic{display:inline-flex;flex:none;margin-top:1px}',
    '.lxpcp-prev.lxpcp-ok .lxpcp-ic{color:#005BF5}',
    '.lxpcp-prev.lxpcp-err{color:#B3261E}',
    '.lxpcp-prev.lxpcp-err .lxpcp-ic{color:#D4380D}',
    '.lxpcp-prev.lxpcp-warn{color:#F59A23}',
    // 轻提示
    '.lxpcp-toast{position:absolute;top:22px;left:50%;transform:translateX(-50%);z-index:60;display:none;align-items:center;gap:8px;padding:10px 16px;background:#fff;border-radius:4px;box-shadow:0 6px 16px rgba(0,0,0,.12);color:#0B1019;font-size:14px;white-space:nowrap}',
    '.lxpcp-toast .lxpcp-ic{display:inline-flex;color:#005BF5}',
    '.lxpcp-toast.lxpcp-err .lxpcp-ic{color:#D4380D}',
    '.lxpcp-team,.lxpcp-popper,.lxpcp-strip,.lxpcp-dlg,.lxpcp-toast{box-sizing:border-box;font-family:inherit}',
    '.lxpcp-popper *,.lxpcp-strip *,.lxpcp-dlg *,.lxpcp-toast *{box-sizing:border-box}',
    '.lxpcp svg{display:block}',
  ].join('\n');

  const SVG = (inner) => '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">' + inner + '</svg>';
  const ST = 'stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';
  const I = {
    check: SVG('<path d="M3.2 8.5l3.1 3 6.5-6.5" fill="none" ' + ST + ' stroke-width="1.6"/>'),
    warn: SVG('<circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M8 4.6v4.2M8 11.1v.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>'),
    plus: SVG('<path d="M8 3.2v9.6M3.2 8h9.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>'),
    trash: SVG('<path d="M3 4.5h10M6.4 4.5V3h3.2v1.5M4.6 4.5l.6 8.2h5.6l.6-8.2" fill="none" ' + ST + ' stroke-width="1.1"/>'),
    up: SVG('<path d="M8 9.6V2.8M5.2 5.4L8 2.6l2.8 2.8M3 13.2h10" fill="none" ' + ST + ' stroke-width="1.3"/>'),
  };

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ------------------------------------------------------------------
  // 运行状态
  // ------------------------------------------------------------------
  const S = {
    host: null, // 页面上的列配置组件（VxeCustomColumn）
    ctx: null, // { host, drawerEl, panel, pvm }
    els: {}, // 注入到面板里的节点
    drawerOpen: false,
    teamOpen: false,
    dialog: null, // { type: 'import' | 'export', ... }
    strip: null, // { type, html, act }
    loaded: null, // { id, name } 最近一次载入的模版
    loadedStrip: null, // 载入时（或打开抽屉发现未保存草稿时）的提示条，手动调整被改回去后还原
    loadedBefore: null, // 载入前的草稿，领星把载入结果再调过之后，拿它按实际结果重写提示条
    loadedLead: '', // 提示条的开头（「已载入「」「已导入并载入「」「面板里现在是「」）
    missing: 0, // 载入时模版里有几列当前页面没有
    settleDirty: false, // 载入后的那段时间里，领星动过草稿
    sawFlag: false, // 这次载入之后，领星亮过「变更」标志
    remindPending: false, // 抽屉打开时面板还在读配置，「有没有没保存的调整」还没看
    manual: false, // 载入之后面板有没有被手动改过
    sig: '', // 载入后的草稿指纹，用来发现之后的手动调整
    settle: 0, // 载入后到这个时间点之前，领星可能还在重新编号列顺序，这段时间草稿变了不算手动调整
    clean: null, // 面板没改动时的草稿指纹，用来判断面板里有没有没保存的调整
    cleanDeep: null, // 记下 clean 时已保存的配置的样子；之后配置变过（保存过），clean 就作废
    fresh: false, // 当前面板在本页还没记过「没改动时的样子」
    seen: new Set(), // 记过「没改动时的样子」的面板（按页面键和组件实例认）
    hostKey: '',
    rows: [], // 下拉里每一行对应的模版
    observer: null,
    timer: null,
    disposed: false,
    logged: false,
  };

  // ------------------------------------------------------------------
  // 页面组件
  // ------------------------------------------------------------------
  const onScreen = (el) => !!(el && el.getClientRects().length);

  // 一张页面可能有几个列配置组件（多个表格、多个标签页），领星还会把访问过的页面留在文档里。
  // 抽屉开着的那个优先；都没开时认图标还显示在页面上的第一个
  function findHost() {
    const nodes = document.querySelectorAll('.vxe-table--header-setting');
    let first = null;
    for (const node of nodes) {
      const vm = node.__vue__;
      if (!(vm && Array.isArray(vm.tableColumn) && vm.customColumnKey)) continue;
      if (vm.isDrawerVisible && onScreen(vm.$el)) return vm;
      if (!first && onScreen(vm.$el)) first = vm;
    }
    return first;
  }

  // 抽屉里的面板（VxeCustomColumnPanel）。草稿就存在它的 tableFullColumn 上，
  // 和表格组件的 tableColumn 是同一批对象：改这里，勾选框、「已选」列表会同步刷新。
  function getContext() {
    let ctx = S.ctx;
    if (!ctx || !document.contains(ctx.panel) || ctx.panel.__vue__ !== ctx.pvm) {
      ctx = null;
      const host = S.host;
      if (host && host.drawerInstance && typeof host.drawerInstance.getContainer === 'function') {
        const drawerEl = host.drawerInstance.getContainer();
        const panel = drawerEl && drawerEl.querySelector('.vxe-table--custom-panel');
        const pvm = panel && panel.__vue__;
        if (pvm && typeof pvm.getColumnInfo === 'function' && Array.isArray(pvm.tableFullColumn)) {
          ctx = { host, drawerEl, panel, pvm };
        }
      }
      S.ctx = ctx;
    }
    if (!ctx) return null;
    const checkVm =
      (ctx.pvm.$children || []).find(
        (c) => c.$el && c.$el.nodeType === 1 && c.$el.classList.contains('check-section')
      ) || null;
    return { host: ctx.host, drawerEl: ctx.drawerEl, panel: ctx.panel, pvm: ctx.pvm, checkVm };
  }

  const isFixed = (c) => c.fixed === 'left' || c.fixed === true;
  // 必选列：alwaysShow 取消不了勾选（如「商品信息」）；forceFixed 还始终固定在最前
  const isForced = (c) => !!(c.alwaysShow || c.forceFixed);
  const pageColumns = (pvm) => pvm.tableFullColumn.filter((c) => c.property);

  // 表格里的显示顺序：固定列在前，其余按 columnOrder
  function displayOrder(cols) {
    return cols
      .filter((c) => c.property && c.visible)
      .slice()
      .sort(
        (a, b) =>
          (isFixed(b) ? 1 : 0) - (isFixed(a) ? 1 : 0) || (a.columnOrder || 0) - (b.columnOrder || 0)
      );
  }

  // 一套列配置：可见列（按显示顺序）+ 固定列
  function snapshotCols(cols) {
    const vis = displayOrder(cols);
    return { columns: vis.map((c) => c.property), fixed: new Set(vis.filter(isFixed).map((c) => c.property)) };
  }

  const sigOf = (snap) => snap.columns.map((p) => (snap.fixed.has(p) ? p + '*' : p)).join('|');

  // 模版里的列 → 当前页面有的列（认列 id，也认列名），顺带算出匹配情况。
  // 同一列写了两遍（重复、或 id 和列名各写一次）只算一列
  function resolvePreset(preset, pvm) {
    const all = pageColumns(pvm);
    const byProp = new Map();
    const byTitle = new Map();
    all.forEach((c) => {
      byProp.set(c.property, c);
      if (c.title) byTitle.set(String(c.title).trim(), c);
    });
    const requested = [];
    const matched = [];
    const fixed = new Set();
    const seen = new Set();
    for (const p of preset.columns) {
      const c = byProp.get(p) || byTitle.get(String(p).trim());
      const id = c ? c.property : p;
      if (seen.has(id)) continue;
      seen.add(id);
      // 固定范围按文件原顺序划分，缺失列仍占其原来的位置。
      if (c) {
        matched.push(id);
        if (requested.length < preset.fixedCount || c.forceFixed) fixed.add(id);
      }
      requested.push(id);
    }
    const visible = matched.slice();
    all.forEach((c) => {
      if (!isForced(c) || seen.has(c.property)) return;
      visible.push(c.property);
      if (c.forceFixed) fixed.add(c.property);
    });
    return {
      requested,
      matched: matched.length,
      rate: requested.length ? matched.length / requested.length : 0,
      columns: visible.filter((id) => fixed.has(id)).concat(visible.filter((id) => !fixed.has(id))),
      fixed,
    };
  }

  // 当前草稿是不是就是这套模版（可见列、固定列、顺序都一致）
  function isDraftPreset(r, pvm, ctx) {
    return !presetIssue(r, ctx) && sigOf(snapshotCols(pvm.tableFullColumn)) === sigOf(r);
  }

  // 固定列上限：面板自己的 customConfig.limitFix 优先，没有就用领星的默认值
  function fixedLimit(ctx) {
    const cfg = ctx && ctx.host && ctx.host.customConfig;
    const n = cfg && typeof cfg === 'object' ? Number(cfg.limitFix) : NaN;
    return Number.isInteger(n) && n > 0 ? n : FIXED_MAX;
  }

  function presetIssue(r, ctx) {
    if (r.rate < MATCH_MIN) {
      return '不适用于当前页面或维度 · ' + r.matched + '/' + r.requested.length + ' 列匹配';
    }
    const limit = fixedLimit(ctx);
    if (r.fixed.size > limit) {
      return '需要固定 ' + r.fixed.size + ' 列，超过 ' + limit + ' 列上限';
    }
    return '';
  }

  // ------------------------------------------------------------------
  // 载入：只改面板草稿
  // ------------------------------------------------------------------
  // 走的是原生「全选」用的那个勾选入口，勾选框、「已选」列表、变更提示都会跟着刷新。
  // 只动内存里的草稿，不发任何请求；要点原生的「保存并应用」才会保存，点「取消」全部还原。
  function applyToDraft(r, ctx) {
    const { pvm, checkVm } = ctx;
    const all = pageColumns(pvm);
    const before = snapshotCols(pvm.tableFullColumn);

    // 原生勾选入口会把没有列 id 的系统列（最左侧操作图标）一并标成隐藏，这里记下来待会还原
    const sysVisible = pvm.tableFullColumn.filter((c) => !c.property).map((c) => c.visible);
    if (checkVm) checkVm.visibleColumns = r.columns.slice();
    let si = 0;
    pvm.tableFullColumn.forEach((c) => {
      if (!c.property) c.visible = sysVisible[si++];
    });
    const rank = new Map(r.columns.map((id, i) => [id, i]));
    let k = r.columns.length;
    all.forEach((c) => {
      c.visible = rank.has(c.property);
      c.fixed = r.fixed.has(c.property) ? 'left' : undefined;
      c.columnOrder = c.visible ? rank.get(c.property) : k++;
    });
    if (typeof pvm.emitCustomInfoChanged === 'function') pvm.emitCustomInfoChanged();
    return { before, after: snapshotCols(pvm.tableFullColumn), missing: r.requested.length - r.matched };
  }

  function diffText(before, after, missing) {
    const a = new Set(before.columns);
    const b = new Set(after.columns);
    const toShow = after.columns.filter((p) => !a.has(p)).length;
    const toHide = before.columns.filter((p) => !b.has(p)).length;
    const seqA = before.columns.filter((p) => b.has(p)).join('|');
    const seqB = after.columns.filter((p) => a.has(p)).join('|');
    const fixedChanged =
      before.fixed.size !== after.fixed.size || Array.from(before.fixed).some((p) => !after.fixed.has(p));
    const parts = [];
    if (toShow) parts.push('新增 ' + toShow + ' 列');
    if (toHide) parts.push('隐藏 ' + toHide + ' 列');
    if (seqA !== seqB) parts.push('顺序已调整');
    else if (fixedChanged) parts.push('固定列已调整');
    if (!parts.length) parts.push('与当前一致');
    if (missing > 0) parts.push('缺 ' + missing + ' 列已跳过');
    return parts.join(' · ');
  }

  // 载入提示条的正文：开头 + 模版名 + 改动说明
  const stripHtml = (lead, name, change) => lead + name + '」' + (change ? '：' + change : '');

  // justImported：刚从文件导入的那一套，提示条写「已导入并载入」
  function loadPreset(preset, justImported) {
    const ctx = getContext();
    if (!ctx) {
      toast('列配置面板还没准备好，请稍后再试', 'err');
      return false;
    }
    if (ctx.pvm.loading) {
      toast('面板还在读取模版，请稍等一下再载入', 'err');
      return false;
    }
    const r = resolvePreset(preset, ctx.pvm);
    const issue = presetIssue(r, ctx);
    if (issue) {
      clearLoaded();
      S.strip = {
        type: 'err',
        html: '「' + preset.name + '」' + issue + '，没有载入',
        act: '',
      };
      S.teamOpen = false;
      S.dialog = null;
      renderAll();
      return false;
    }
    const res = applyToDraft(r, ctx);
    S.loaded = { id: preset.id, name: preset.name };
    S.loadedBefore = res.before;
    S.loadedLead = justImported ? '已导入并载入「' : '已载入「';
    S.missing = res.missing;
    S.settleDirty = false;
    S.manual = false;
    // 载入过模版的面板不再是「本页第一次打开」：之后切走再切回来，不能把没保存的草稿记成没改动时的样子
    if (S.fresh) {
      S.fresh = false;
      S.seen.add(S.hostKey);
    }
    S.sig = sigOf(res.after);
    S.settle = Date.now() + 800;
    S.strip = { type: 'ok', html: stripHtml(S.loadedLead, preset.name, diffText(res.before, res.after, res.missing)), act: UNSAVED };
    S.loadedStrip = S.strip;
    S.teamOpen = false;
    S.dialog = null;
    renderAll();
    return true;
  }

  function clearLoaded() {
    S.loaded = null;
    S.loadedStrip = null;
    S.loadedBefore = null;
    S.loadedLead = '';
    S.missing = 0;
    S.settleDirty = false;
    S.sawFlag = false;
    S.manual = false;
    S.sig = '';
    S.settle = 0;
  }

  // 草稿和载入时不一致了：要么被手动改过，要么被原生操作重置（切换模版、面板重新读取）
  function detectDraftChange() {
    if (!S.loaded || !S.sig) return;
    const ctx = getContext();
    if (!ctx) return;
    const native = nativeChanged(ctx);
    // 领星在这次载入之后亮过「变更」标志，之后它熄掉才是保存了。有的页面载入后不亮标志，不能拿「没亮」当成已保存
    if (native === true) S.sawFlag = true;
    const cur = sigOf(snapshotCols(ctx.pvm.tableFullColumn));
    if (Date.now() < S.settle) {
      // 刚载入：领星会按自己的规则把草稿再调一遍——带分组表头的页面重新编号列顺序，分组表头跟着它下面的子列显示或隐藏。
      // 等它改完再拿当前草稿做基准
      if (cur !== S.sig) {
        S.sig = cur;
        S.settleDirty = true;
      }
      return;
    }
    if (S.settleDirty) {
      // 领星调过了：提示条按实际结果重写。比如模版没写某个分组表头、却留着它下面的子列，领星会把分组表头显示回来，
      // 载入那一刻算出来的「隐藏 1 列」并不成立
      S.settleDirty = false;
      if (S.loadedBefore) {
        const change = diffText(S.loadedBefore, snapshotCols(ctx.pvm.tableFullColumn), S.missing);
        S.loadedStrip = Object.assign({}, S.loadedStrip, { html: stripHtml(S.loadedLead, S.loaded.name, change) });
        // 用户点 × 关掉的提示条不重新弹出来
        if (!S.manual && S.strip) {
          S.strip = S.loadedStrip;
          renderStrip();
        }
      }
    }
    // 和已保存的一致：原生操作把面板重置了，或者草稿已经保存。
    // 领星不再标「变更」就是已保存（保存后草稿可能一个字没变，只比草稿发现不了已经保存了）
    if (native === false && S.sawFlag) {
      clearLoaded();
      S.strip = null;
      renderAll();
      return;
    }
    if (cur === S.sig) {
      // 手动改回了载入时的样子，提示条换回载入时的内容
      if (S.manual) {
        S.manual = false;
        S.strip = S.loadedStrip;
        renderStrip();
        if (S.teamOpen) renderTeam();
      }
      return;
    }
    if (isSavedDraft(ctx, cur)) {
      clearLoaded();
      S.strip = null;
      renderAll();
      return;
    }
    if (S.manual) return;
    S.manual = true;
    S.strip = {
      type: 'ok',
      html: S.loaded.name ? '已载入「' + S.loaded.name + '」，之后有手动调整' : '面板里有还没保存的调整',
      act: UNSAVED,
    };
    renderStrip();
    if (S.teamOpen) renderTeam();
  }

  // 领星自己的「＊当前模板存在变更」标志（原生顶栏右侧）。没亮，说明面板这次打开以来什么都没改过，草稿就是已保存的那套；
  // 亮过就不会自己熄（点原生「取消」后草稿已经复原，它还亮着），所以亮着本身说明不了什么。
  // 没有原生顶栏的老式面板没有这个标志，返回 null
  function nativeChanged(ctx) {
    const panel = ctx && ctx.panel;
    if (!panel || typeof panel.querySelector !== 'function') return null;
    const header = panel.querySelector('.custom-header');
    if (!header || header.classList.contains('lxpcp-synth')) return null;
    const mark = header.querySelector('.ak-warning-text');
    return !!(mark && /变更/.test(mark.textContent || ''));
  }

  // 一组列里每列的显示、固定：列 id 后面 2 显示、3 显示且固定、0 隐藏、1 隐藏但还标着固定（领星里取消勾选不会清掉固定标记）。
  // 显示和不显示不能记成同一个数，否则「把一个隐藏的固定列显示出来并取消固定」会被当成没变
  function flagsSig(cols) {
    const m = new Map();
    for (const c of cols || []) {
      if (c.property) m.set(c.property, (c.visible !== false ? 2 : 0) + (isFixed(c) ? 1 : 0));
    }
    return Array.from(m)
      .sort((x, y) => (x[0] < y[0] ? -1 : 1))
      .map(([k, v]) => k + v)
      .join('|');
  }

  // 已保存的配置（面板的 deepColumns）和面板里的草稿，每列的显示、固定是不是一样。不比顺序：
  // 带分组表头的报表页（如销量分析），已保存配置里的列顺序是小数编号，面板一打开领星就按自己的规则重新编号，拿顺序比会误报
  const sameFlags = (cols, saved) => flagsSig(cols) === flagsSig(saved);

  // 记下面板没改动时的样子，连同当时已保存的配置的样子
  function setClean(ctx, cur) {
    S.clean = cur;
    S.cleanDeep = Array.isArray(ctx.pvm.deepColumns) ? flagsSig(ctx.pvm.deepColumns) : null;
  }

  // 面板里的草稿是不是就是已保存的那套
  function isSavedDraft(ctx, cur) {
    const native = nativeChanged(ctx);
    if (native === false) {
      setClean(ctx, cur);
      return true;
    }
    const deep = ctx.pvm.deepColumns;
    const hasDeep = Array.isArray(deep);
    if (S.clean !== null) {
      // 记下「没改动时的样子」之后，已保存的配置变过（保存过）：那份样子作废
      const deepNow = hasDeep ? flagsSig(deep) : null;
      if (deepNow !== S.cleanDeep) S.clean = null;
      // 和它一样：顺序也能比出来
      else if (cur === S.clean) return true;
    }
    // 和记下的不一样（或者没记过）：可能是刚保存过——保存后领星不一定会把「变更」标志熄掉，老式面板根本没有这个标志。
    // 和已保存的配置比每列的显示、固定。不比顺序：带分组表头的页面、老式面板里，已保存配置的列顺序编号常常和面板里的对不上，
    // 比顺序会把刚保存的说成「还没保存」。代价是只改了顺序的残留草稿发现不了
    if (hasDeep && sameFlags(ctx.pvm.tableFullColumn, deep)) {
      setClean(ctx, cur);
      return true;
    }
    return false;
  }

  // 现在面板里的草稿就是已保存的那套：记下它的样子。
  // 什么时候能这么认定：领星没标「变更」；或者这个面板在本页是第一次打开、之前也没载入过模版（页面刚打开，不会有留下来的草稿）。
  // 老式面板没有原生标志，只能靠后者，否则只能拿草稿和已保存的配置比，而它们的列顺序编号常常对不上
  function rememberClean(ctx) {
    if (!ctx || ctx.pvm.loading || S.loaded) return;
    if (!S.fresh && nativeChanged(ctx) !== false) return;
    setClean(ctx, sigOf(snapshotCols(ctx.pvm.tableFullColumn)));
    if (S.fresh) {
      S.fresh = false;
      S.seen.add(S.hostKey);
    }
  }

  // 原生面板被「点外面」关掉时，没保存的草稿会留在面板里。所以每次打开抽屉都看一眼：
  // 面板里的和已保存的不一致，就重新提醒还没保存
  // 返回 false 表示这次没看成（面板还没准备好或还在读配置），要稍后再看
  function remindUnsaved() {
    const ctx = getContext();
    // 面板还在读配置时草稿没定型，先不下结论
    if (!ctx || ctx.pvm.loading) return false;
    const native = nativeChanged(ctx);
    // 老式面板没有原生标志：只能和已保存的配置、或者记下的「没改动时的样子」比；两样都没有就不提醒
    if (native === null && S.clean === null && !Array.isArray(ctx.pvm.deepColumns)) return true;
    const cur = sigOf(snapshotCols(ctx.pvm.tableFullColumn));
    if (isSavedDraft(ctx, cur)) return true;
    const all = presetsFor(ctx.host, location.pathname);
    const hit = all.builtin.concat(all.remote, all.imported).find((p) => {
      const r = resolvePreset(p, ctx.pvm);
      return isDraftPreset(r, ctx.pvm, ctx);
    });
    // 记下当前的草稿指纹，之后的手动调整才能被发现
    S.loaded = hit ? { id: hit.id, name: hit.name } : { id: '', name: '' };
    S.sig = cur;
    S.loadedStrip = hit
      ? { type: 'ok', html: stripHtml('面板里现在是「', hit.name, ''), act: UNSAVED }
      : { type: 'ok', html: '面板里有还没保存的调整', act: UNSAVED };
    S.strip = S.loadedStrip;
    return true;
  }

  // 抽屉刚打开：插件的状态从头开始；面板里若有没保存的草稿，重新提醒
  function onDrawerOpen() {
    S.drawerOpen = true;
    resetState();
    rememberClean(getContext());
    // 面板可能还在读配置，这一刻看不了：记着，读完再看
    S.remindPending = true;
    remindWhenReady();
  }

  function remindWhenReady() {
    if (!S.remindPending) return;
    // 还没来得及看就载入了模版：载入的提示条本来就写着「未保存」，不用再看
    if (S.loaded) {
      S.remindPending = false;
      return;
    }
    if (!remindUnsaved()) return;
    S.remindPending = false;
    renderAll();
  }

  // ------------------------------------------------------------------
  // 配置文件：导出 / 导入
  // ------------------------------------------------------------------
  function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  function buildBundle(ctx, presets) {
    return {
      type: 'lingxing-column-preset',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      erpColumnKey: ctx ? ctx.host.customColumnKey : '',
      pagePath: location.pathname,
      scriptVersion: SCRIPT_VERSION,
      note: '领星 ERP 列配置。同事在同一个页面打开列配置 → 团队模版 → 导入配置文件，选这个文件即可。',
      presets: presets.map((p) => ({
        name: p.name,
        desc: p.columns.length + ' 列 · 前 ' + p.fixedCount + ' 列固定',
        fixedCount: p.fixedCount,
        columns: p.columns,
      })),
    };
  }

  function downloadText(filename, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 1000);
  }

  // 认三种文件：导出的配置文件、仓库的 presets.json、纯数组。列可以写 id，也可以直接写列名
  function parseBundle(text, ctx) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return { error: '不是合法的 JSON 文件' };
    }
    const isFile = !Array.isArray(data) && data && typeof data === 'object';
    let list = Array.isArray(data) ? data : isFile && Array.isArray(data.presets) ? data.presets : null;
    if (!list && !(isFile && data.pages && typeof data.pages === 'object')) {
      return { error: '文件里没找到模版（缺 presets 字段）' };
    }
    // 仓库的清单（v2）：别的页面的模版按页面键分组放在 pages 里
    list = (list || []).slice();
    if (isFile && data.pages && typeof data.pages === 'object') {
      Object.keys(data.pages).forEach((key) => {
        arr(data.pages[key]).forEach((raw) => {
          if (raw && typeof raw === 'object' && !raw.page) list.push(Object.assign({}, raw, { page: key }));
        });
      });
    }
    if (!list.length) return { error: '文件里没有模版' };
    const presets = [];
    list.forEach((raw) => {
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.columns)) return;
      const p = normalizePreset(raw, 'imported');
      if (!p) return;
      const mapped = resolvePreset(p, ctx.pvm);
      presets.push({
        name: p.name,
        fixedCount: p.fixedCount,
        columns: mapped.requested,
        matched: mapped.matched,
        issue: presetIssue(mapped, ctx),
      });
    });
    if (!presets.length) return { error: '文件里的模版都缺少 columns 字段' };
    return {
      presets,
      fromKey: !Array.isArray(data) && data.erpColumnKey ? data.erpColumnKey : '',
      fromPath: !Array.isArray(data) && data.pagePath ? String(data.pagePath) : '',
    };
  }

  function failPick(msg) {
    if (!S.dialog || S.dialog.type !== 'import') return;
    S.dialog.file = null;
    S.dialog.error = msg;
    S.dialog.notes = [];
    renderDialog();
  }

  // 选到文件后先在对话框里预览：认出几套模版、和当前维度对不对得上；对不上就不让导入
  function pickFile(name, text) {
    if (!S.dialog || S.dialog.type !== 'import') return;
    const ctx = getContext();
    if (!ctx) {
      failPick('列配置面板还没准备好，请稍后重试');
      return;
    }
    const r = parseBundle(text, ctx);
    if (r.error) {
      failPick(r.error);
      return;
    }
    const ok = [];
    const bad = [];
    r.presets.forEach((p) => ((p.issue ? bad : ok).push(p)));
    if (!ok.length) {
      failPick(
        '「' + bad[0].name + '」' + bad[0].issue + '，不能导入'
      );
      return;
    }
    const d = S.dialog;
    d.file = { name, presets: ok };
    d.error = '';
    d.notes = [];
    // 个别不同页面共用一个列配置键，所以地址不同也算别的页面
    if (
      (r.fromKey && ctx.host.customColumnKey && r.fromKey !== ctx.host.customColumnKey) ||
      (r.fromPath && r.fromPath !== location.pathname)
    ) {
      d.notes.push('这份配置来自别的页面或维度，导入后只出现在当前页面');
    }
    if (bad.length) d.notes.push('已跳过 ' + bad.length + ' 套不可用模版：' +
      bad.map((p) => '「' + p.name + '」' + p.issue).join('；'));
    renderDialog();
  }

  function readFile(file) {
    const d = S.dialog;
    if (!file || !d || d.type !== 'import') return;
    d.reader = null;
    if (file.size > 2 * 1024 * 1024) {
      failPick('文件超过 2 MB，不是一份列配置');
      return;
    }
    const fr = new FileReader();
    d.reader = fr;
    d.file = null;
    d.error = '';
    d.notes = [];
    renderDialog();
    const finish = (fn) => {
      if (S.dialog !== d || d.reader !== fr) return;
      d.reader = null;
      fn();
    };
    fr.onload = () => finish(() => pickFile(file.name, String(fr.result)));
    fr.onerror = () => finish(() => failPick('文件读取失败，请重新选择'));
    fr.readAsText(file);
  }

  // 导入的模版存进本机，同名覆盖，避免越导越多
  function confirmImport() {
    const d = S.dialog;
    if (!d || d.type !== 'import' || !d.file) return;
    const ctx = getContext();
    if (!ctx || ctx.pvm.loading) {
      d.error = '列配置面板还没准备好，请稍后再试';
      renderDialog();
      return;
    }
    // 预览和确认之间面板可能刷新列定义。按当前列复核后，才允许写入本机。
    const ready = [];
    const rejected = [];
    for (const p of d.file.presets) {
      const issue = presetIssue(resolvePreset(p, ctx.pvm), ctx);
      if (issue) rejected.push('「' + p.name + '」' + issue);
      else ready.push(p);
    }
    if (!ready.length) {
      failPick('当前列配置已变化，不能导入：' + rejected[0]);
      return;
    }
    const skipped = rejected.length
      ? '已跳过 ' + rejected.length + ' 套不可用模版：' + rejected[0]
      : '';
    const now = Date.now();
    // 导入的模版记下导入时所在的页面，只在这个页面出现；同名覆盖也只在当前页面的范围里。
    // 产品表现的几个维度各有一个列配置键，按整个页面算（和 0.4.x 一样）：在这个维度导入的，别的维度也看得到，列对不上的显示「不可用」
    const path = location.pathname;
    const page = pathMatches(path, LEGACY_PAGE) ? '' : ctx.host.customColumnKey;
    const added = ready.map((p, i) => ({
      id: 'imp-' + now + '-' + i,
      name: p.name,
      fixedCount: p.fixedCount,
      columns: p.columns,
      source: 'imported',
      page,
      path,
    }));
    const names = new Set(added.map((p) => p.name));
    if (
      !saveImportedPresets(
        getImportedPresets().filter((p) => !(names.has(p.name) && appliesTo(p, ctx.host, path))).concat(added)
      )
    ) {
      d.error = '浏览器存储不可用，导入失败。请检查可用空间后重试';
      renderDialog();
      return;
    }
    S.dialog = null;
    if (d.file.presets.length === 1) {
      loadPreset(added[0], true);
      return;
    }
    // 提示条还承担「未保存」提醒：面板里有没保存的草稿时保留原提示，导入结果用轻提示
    const msg = '已导入 ' + added.length + ' 套模版，在「团队模版」里选一套载入' + (skipped ? ' · ' + skipped : '');
    const keep = !!S.strip && S.strip.act === UNSAVED;
    if (!keep) S.strip = { type: 'ok', html: msg, act: '' };
    S.teamOpen = true;
    renderAll();
    if (keep) toast(msg);
  }

  // 导出的是面板里现在这套（含还没保存的调整）
  function confirmExport() {
    const ctx = getContext();
    if (!ctx) {
      toast('列配置面板还没准备好，请稍后再试', 'err');
      return;
    }
    const inp = S.els.dlgwrap.querySelector('.lxpcp-inp');
    const name = ((inp && inp.value) || '').trim() || '列配置';
    const snap = snapshotCols(ctx.pvm.tableFullColumn);
    S.dialog = null;
    renderAll();
    const safe = name.slice(0, 20).replace(/[\\/:*?"<>|]/g, '').trim() || '列配置';
    // 默认名称本身就带时间（列配置 20261209-1014），不再重复追加
    const file = /\d{8}-\d{4}$/.test(safe)
      ? '领星列配置-' + safe + '.json'
      : '领星列配置-' + safe + '-' + stamp() + '.json';
    const preset = { name: name.slice(0, 40), fixedCount: snap.fixed.size, columns: snap.columns };
    downloadText(file, JSON.stringify(buildBundle(ctx, [preset]), null, 2));
    toast('已导出 ' + file + '，发给同事即可');
  }

  // 复制成模版数组的格式，把里面的对象贴进 presets.json 的 presets 数组，维护者就能把它变成团队模版
  function copyCurrentJson() {
    const ctx = getContext();
    if (!ctx) {
      toast('列配置面板还没准备好，请稍后再试', 'err');
      return;
    }
    const snap = snapshotCols(ctx.pvm.tableFullColumn);
    const title = (p) => {
      const c = ctx.pvm.tableFullColumn.find((x) => x.property === p);
      return c ? c.title : '?';
    };
    // 产品表现的模版按整个页面算，不带 page，贴进 presets 后各个维度都能看到
    const page = pathMatches(location.pathname, LEGACY_PAGE) ? {} : { page: ctx.host.customColumnKey };
    const text = JSON.stringify(
      [
        Object.assign(
          {
            id: 'p-' + Date.now(),
            name: '新模版',
            desc: snap.columns.length + ' 列 · 前 ' + snap.fixed.size + ' 列固定',
            fixedCount: snap.fixed.size,
            columns: snap.columns,
            _comment: '列名对照：' + snap.columns.map((p) => p + '=' + title(p)).join('，'),
          },
          page
        ),
      ],
      null,
      2
    );
    const done = () => toast('已复制。产品表现贴进 presets.json 的 presets，其他页面贴进 pages');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => window.prompt('复制下面内容：', text));
    } else {
      window.prompt('复制下面内容：', text);
    }
  }

  function deleteImported(preset) {
    if (saveImportedPresets(getImportedPresets().filter((p) => p.id !== preset.id))) {
      toast('已删除「' + preset.name + '」');
    } else {
      toast('删除失败，浏览器存储不可用', 'err');
    }
    renderTeam();
  }

  // ------------------------------------------------------------------
  // 界面
  // ------------------------------------------------------------------
  let toastTimer = null;
  function toast(msg, type) {
    const el = S.els.toast;
    if (!el) return;
    el.className = 'lxpcp-toast' + (type === 'err' ? ' lxpcp-err' : '');
    el.style.display = 'flex';
    el.innerHTML = '<span class="lxpcp-ic">' + (type === 'err' ? I.warn : I.check) + '</span><span>' + esc(msg) + '</span>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.style.display = 'none';
    }, 3200);
  }

  function renderStrip() {
    const el = S.els.strip;
    if (!el) return;
    const st = S.strip;
    if (!st || !S.drawerOpen) {
      el.style.display = 'none';
      el.innerHTML = '';
      return;
    }
    el.style.display = 'flex';
    el.className = 'lxpcp-strip' + (st.type === 'err' ? ' lxpcp-err' : '');
    el.innerHTML =
      '<span class="lxpcp-ic">' + (st.type === 'err' ? I.warn : I.check) + '</span><span>' + esc(st.html) + '</span>' +
      (st.act ? '<span class="lxpcp-act">' + esc(st.act) + '</span>' : '') +
      '<span class="lxpcp-x" data-x title="关闭">×</span>';
  }

  function tpRow(p, i, ctx) {
    let issue = '面板还没准备好';
    let cur = false;
    let matched = 0;
    let total = p.columns.length;
    let visible = 0;
    let fixedCount = p.fixedCount;
    if (ctx) {
      const r = resolvePreset(p, ctx.pvm);
      matched = r.matched;
      total = r.requested.length;
      visible = r.columns.length;
      fixedCount = r.fixed.size;
      issue = presetIssue(r, ctx);
      // 刚载入的这套（之后没手动改过）就是「已载入」。不按模版重算一遍，是因为有的页面载入后领星会把列顺序重新编号
      cur =
        !issue &&
        ((!!S.loaded && S.loaded.id === p.id && !S.manual && sigOf(snapshotCols(ctx.pvm.tableFullColumn)) === S.sig) ||
          isDraftPreset(r, ctx.pvm, ctx));
    }
    const meta = issue
      ? issue
      : visible + ' 列 · 前 ' + fixedCount + ' 列固定' + (matched < total ? ' · 缺 ' + (total - matched) + ' 列' : '');
    const act = cur ? I.check + '已载入' : issue ? '不可用' : '载入';
    return (
      '<div class="lxpcp-tp-row' + (issue ? ' lxpcp-na' : '') + '" data-i="' + i + '">' +
      '<div class="lxpcp-tp-main"><div class="lxpcp-tp-name">' + esc(p.name) +
      (p.source === 'imported' ? '<span class="lxpcp-tp-tag">导入</span>' : '') +
      '</div><div class="lxpcp-tp-meta">' + meta + '</div></div>' +
      '<span class="lxpcp-tp-act">' + act + '</span>' +
      // 右侧删除位每行都留着，各行的「载入」上下对齐；只有导入的模版有删除图标
      '<span class="lxpcp-tp-del"' +
      (p.source === 'imported' ? ' data-del title="删除这套模版">' + I.trash : '>') +
      '</span>' +
      '</div>'
    );
  }

  function placePopper() {
    const E = S.els;
    if (!E.popper || !E.team || !E.header) return;
    const hr = E.header.getBoundingClientRect();
    const tr = E.team.getBoundingClientRect();
    const left = Math.max(0, Math.min(Math.round(tr.left - hr.left), Math.round(hr.width) - 382));
    E.popper.style.left = left + 'px';
    E.popper.style.top = Math.round(hr.height + 5) + 'px';
  }

  function renderTeam() {
    const E = S.els;
    if (!E.popper || !E.team) return;
    const open = S.teamOpen && S.drawerOpen;
    E.popper.style.display = open ? 'block' : 'none';
    E.team.classList.toggle('lxpcp-open', open);
    if (!open) return;
    const ctx = getContext();
    // 只列当前页面能用的模版：别的页面的模版放在这里没有意义
    const all = ctx ? presetsFor(ctx.host, location.pathname) : { builtin: [], remote: [], imported: [] };
    const team = all.builtin.concat(all.remote);
    const imported = all.imported;
    S.rows = team.concat(imported);
    E.popper.innerHTML =
      '<div class="lxpcp-tp-head"><span>团队模版</span><span class="lxpcp-tp-sync">' + esc(syncLabel()) + '</span></div>' +
      (team.length
        ? team.map((p, i) => tpRow(p, i, ctx)).join('')
        : '<div class="lxpcp-empty">这个页面还没有团队模版。<br>把列调好后点「导出配置」发给同事；收到文件的在这里「导入配置文件」</div>') +
      (imported.length
        ? '<div class="lxpcp-tp-group">已导入</div>' +
          imported.map((p, i) => tpRow(p, team.length + i, ctx)).join('')
        : '') +
      '<div class="lxpcp-tp-div"></div>' +
      '<div class="lxpcp-tp-foot"><span class="lxpcp-link" data-act="import">' + I.plus + '导入配置文件</span>' +
      '<span class="lxpcp-link lxpcp-muted" data-act="copy">复制当前模版 JSON</span></div>' +
      '<div class="lxpcp-note">由油猴脚本提供 · 未安装脚本的同事看不到这一项</div>';
    placePopper();
  }

  function setTeamOpen(open) {
    S.teamOpen = !!open;
    renderTeam();
    if (open) refreshRemotePresets(false);
  }

  function renderDialog() {
    const wrap = S.els.dlgwrap;
    if (!wrap) return;
    const d = S.dialog;
    wrap.classList.toggle('lxpcp-open', !!d);
    if (!d) {
      wrap.innerHTML = '';
      return;
    }
    const ctx = getContext();
    let title = '';
    let body = '';
    let ok = '';
    if (d.type === 'export') {
      title = '导出配置';
      ok = '导出';
      const snap = ctx ? snapshotCols(ctx.pvm.tableFullColumn) : { columns: [], fixed: new Set() };
      body =
        '<div>把面板里现在这套列配置导出成文件（浏览器会下载一个 json），发给同事；对方在同一个页面的「团队模版 → 导入配置文件」里选这个文件即可。</div>' +
        '<input class="lxpcp-inp" value="' + esc(d.name) + '" maxlength="40">' +
        '<div class="lxpcp-hint">将导出：' + snap.columns.length + ' 列 · 前 ' + snap.fixed.size + ' 列固定（含还没保存的调整）</div>';
    } else {
      title = '导入配置文件';
      ok = '导入';
      const f = d.file;
      body =
        '<div>选择同事发来的配置文件（.json），和「导出配置」生成的是同一种格式。</div>' +
        '<div class="lxpcp-dropzone"><span class="lxpcp-ic">' + I.up + '</span><div><b>点击选择文件</b>，或把 .json 拖到这里</div></div>' +
        '<input type="file" accept=".json,application/json">';
      if (d.reader) body += '<div class="lxpcp-hint">正在读取配置文件…</div>';
      if (f) {
        body +=
          '<div class="lxpcp-prev lxpcp-ok"><span class="lxpcp-ic">' + I.check + '</span><span><b>' + esc(f.name) + '</b> · ' +
          f.presets.length + ' 套模版：' + f.presets.map((p) => esc(p.name) + '（' +
            (p.matched === p.columns.length ? p.matched + ' 列' : '匹配 ' + p.matched + '/' + p.columns.length + ' 列') + '）').join('、') +
          '</span></div>' +
          '<div class="lxpcp-hint">' +
          (f.presets.length === 1 ? '点「导入」后直接载入到面板，之后记得点「保存并应用」' : '点「导入」后放进「团队模版」的「已导入」分组，再选一套载入') +
          '</div>';
      }
      if (d.error) {
        body += '<div class="lxpcp-prev lxpcp-err"><span class="lxpcp-ic">' + I.warn + '</span><span>' + esc(d.error) + '</span></div>';
      }
      d.notes.forEach((x) => {
        body += '<div class="lxpcp-prev lxpcp-warn"><span class="lxpcp-ic">' + I.warn + '</span><span>' + esc(x) + '</span></div>';
      });
    }
    wrap.innerHTML =
      '<div class="lxpcp-dlg"><div class="lxpcp-dlg-h"><span>' + title + '</span><span class="lxpcp-x" data-dlg-x>×</span></div>' +
      '<div class="lxpcp-dlg-b">' + body + '</div>' +
      '<div class="lxpcp-dlg-f"><button type="button" class="lxpcp-btn" data-dlg-cancel>取消</button>' +
      '<button type="button" class="lxpcp-btn lxpcp-primary" data-dlg-ok' + (d.type === 'import' && !d.file ? ' disabled' : '') + '>' + ok + '</button></div></div>';
    if (d.type === 'export') {
      const inp = wrap.querySelector('.lxpcp-inp');
      if (inp) {
        inp.focus();
        inp.select();
      }
    }
  }

  function renderAll() {
    renderStrip();
    renderTeam();
    renderDialog();
  }

  function openImport() {
    S.teamOpen = false;
    S.dialog = { type: 'import', reader: null, file: null, error: '', notes: [] };
    renderAll();
  }

  function openExport() {
    S.teamOpen = false;
    S.dialog = { type: 'export', name: '列配置 ' + stamp() };
    renderAll();
  }

  function closeDialog() {
    S.dialog = null;
    renderAll();
  }

  // ------------------------------------------------------------------
  // 挂载：把按钮插进原生面板
  // ------------------------------------------------------------------
  function injectStyle() {
    if (document.getElementById('lxpcp-style')) return;
    const st = document.createElement('style');
    st.id = 'lxpcp-style';
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  const findSaveAs = (right) =>
    right
      ? Array.from(right.querySelectorAll('button')).find((b) => /保存为新模版/.test(b.textContent || '')) || null
      : null;

  // 面板的顶栏，三种结果：原生顶栏；没有原生顶栏时是脚本以前补的那一条（老式面板）；
  // 一条都没有时——面板还在读配置就返回 false（原生顶栏可能还没渲染出来，先不当它是老式面板，等下一轮），否则返回 null（确实没有，由调用方补一条）
  const findHeader = (panel, loading) =>
    panel.querySelector('.custom-header:not(.lxpcp-synth)') ||
    panel.querySelector('.custom-header') ||
    (loading ? false : null);

  // 不挪动原生节点，只在它们之间插入：布局是 左「选择模版」|「团队模版」 …… 右「＊变更」「导出配置」「保存为新模版」
  function ensureMounted(host) {
    const inst = host.drawerInstance;
    const drawerEl = inst && typeof inst.getContainer === 'function' ? inst.getContainer() : null;
    if (!drawerEl || !document.contains(drawerEl)) return false;
    const panel = drawerEl.querySelector('.vxe-table--custom-panel');
    const pvm = panel && panel.__vue__;
    if (!pvm || typeof pvm.getColumnInfo !== 'function' || !Array.isArray(pvm.tableFullColumn)) return false;
    const content = panel.querySelector('.custom-content');
    if (!content) return false;
    S.ctx = { host, drawerEl, panel, pvm };
    const E = S.els;
    let header = findHeader(panel, pvm.loading);
    // 面板还在读配置时顶栏还没出来：先不当它是老式面板（不补顶栏），等下一轮
    if (header === false) return false;
    if (
      header &&
      E.team &&
      E.panel === panel &&
      E.header === header &&
      document.contains(E.team) &&
      document.contains(E.strip) &&
      document.contains(E.dlgwrap) &&
      (!E.right || E.right.parentNode === header)
    ) {
      return true;
    }

    unmount();
    injectStyle();
    const mk = (tag, cls, html) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (html) n.innerHTML = html;
      return n;
    };

    // 老式面板没有顶栏（没有「选择模版」那一行）：补一条自己的顶栏来放按钮
    let synth = null;
    if (!header) {
      synth = header = mk('div', 'custom-header lxpcp-synth');
      panel.insertBefore(header, content);
    }
    const elSelect = header.querySelector('.el-select');
    header.style.position = 'relative';
    const div = mk('span', 'lxpcp-div');
    const team = mk(
      'div',
      'lxpcp-team',
      '<span>团队模版</span><i class="iconfont lx_arrow_down_rev ak-mg-left-4 lxpcp-arrow"></i>'
    );
    team.title = '由油猴脚本提供';
    if (elSelect) {
      header.insertBefore(div, elSelect.nextSibling);
      header.insertBefore(team, div.nextSibling);
    } else {
      header.insertBefore(team, header.firstChild);
    }

    const right = header.querySelector('.ak-flex.ak-align-center');
    const exportBtn = mk(
      'button',
      'el-button ak-link-text ak-pointer ak-mg-left-8 el-button--text el-button--mini is-round lxpcp-export',
      '<span class="el-tooltip text-wrap">导出配置</span>'
    );
    exportBtn.type = 'button';
    let ownRight = null;
    if (right) {
      right.style.marginLeft = 'auto';
      right.insertBefore(exportBtn, findSaveAs(right));
    } else {
      ownRight = mk('div', 'ak-flex ak-align-center lxpcp-right');
      ownRight.style.marginLeft = 'auto';
      ownRight.appendChild(exportBtn);
      header.appendChild(ownRight);
    }

    // 下拉放在面板顶栏里，跟着顶栏定位；在抽屉内部，点它不会被当成「点了外面」而关掉抽屉
    const popper = mk('div', 'lxpcp-popper');
    header.appendChild(popper);

    const strip = mk('div', 'lxpcp-strip');
    strip.style.display = 'none';
    panel.insertBefore(strip, content);

    // 对话框盖住整个抽屉区域（含左侧遮罩），弹窗居中
    const dlgwrap = mk('div', 'lxpcp-dlgwrap');
    dlgwrap.addEventListener('change', onDlgChange);
    dlgwrap.addEventListener('dragover', onDlgDragOver);
    dlgwrap.addEventListener('dragleave', onDlgDragLeave);
    dlgwrap.addEventListener('drop', onDlgDrop);
    drawerEl.appendChild(dlgwrap);

    const toastEl = mk('div', 'lxpcp-toast');
    toastEl.style.display = 'none';
    drawerEl.appendChild(toastEl);

    S.els = { panel, header, right, ownRight, synth, div, team, exportBtn, popper, strip, dlgwrap, toast: toastEl };

    // 原生面板重绘时，确认按钮还在原来的位置
    const obs = new MutationObserver(() => {
      if (S.observer !== obs || S.disposed || !S.els.team) return;
      // 别的实例（旧版脚本）在同一个面板上挂了按钮：两边的布局检查会把各自的按钮轮流挪回原位，谁也不停，页面就卡死了。
      // 先把它卸掉，再管自己的布局
      ownEntry();
      if (!document.contains(S.els.team) || !document.contains(S.els.strip)) {
        const h = S.host;
        unmount();
        if (h) ensureMounted(h);
        renderAll();
        return;
      }
      ensureLayout();
    });
    obs.observe(header, { childList: true });
    obs.observe(panel, { childList: true });
    S.observer = obs;

    if (!S.logged) {
      S.logged = true;
      console.log(LOG, 'v' + SCRIPT_VERSION + ' 已就绪');
    }
    return true;
  }

  function ensureLayout() {
    const E = S.els;
    if (!E.team || !E.header) return;
    const elSelect = E.header.querySelector('.el-select');
    if (elSelect) {
      if (E.div.previousElementSibling !== elSelect) E.header.insertBefore(E.div, elSelect.nextSibling);
      if (E.team.previousElementSibling !== E.div) E.header.insertBefore(E.team, E.div.nextSibling);
    }
    if (E.header.style.position !== 'relative') E.header.style.position = 'relative';
    if (E.right && E.right.parentNode === E.header) {
      if (E.right.style.marginLeft !== 'auto') E.right.style.marginLeft = 'auto';
      if (!E.right.contains(E.exportBtn)) E.right.appendChild(E.exportBtn);
      const saveAs = findSaveAs(E.right);
      if (saveAs && E.exportBtn.nextSibling !== saveAs) E.right.insertBefore(E.exportBtn, saveAs);
    }
  }

  function unmount() {
    if (S.observer) {
      S.observer.disconnect();
      S.observer = null;
    }
    const E = S.els || {};
    // 自己补的顶栏和右侧容器整个拿掉；原生节点只还原样式
    if (E.header && !E.synth) E.header.style.position = '';
    if (E.right && !E.ownRight) E.right.style.marginLeft = '';
    ['div', 'team', 'exportBtn', 'ownRight', 'popper', 'strip', 'dlgwrap', 'toast', 'synth'].forEach((k) => {
      if (E[k]) E[k].remove();
    });
    S.els = {};
    S.ctx = null;
  }

  function resetState() {
    clearLoaded();
    S.strip = null;
    S.teamOpen = false;
    S.dialog = null;
    S.remindPending = false;
  }

  // 轮询：等表格组件出现、抽屉打开时挂载、抽屉关上时清状态、发现手动调整
  function tick() {
    if (S.disposed || !SELF) return;
    // 旧版脚本（只在产品表现页运行）如果在本版之后才启动，会再挂一套按钮：卸掉它，入口指回本版
    ownEntry();
    // 领星是单页应用，站内跳页后脚本还在运行：认当前打开的列配置面板。
    // 产品表现的 ASIN、父ASIN、MSKU 等维度共用同一个表格组件，切维度只是换列配置键：键换了也算换了面板，
    // 上一个维度「没改动时的样子」不能带过来
    const host = findHost();
    const hostKey = host ? host.customColumnKey + '#' + (host._uid || '') : '';
    if (host !== S.host || hostKey !== S.hostKey) {
      unmount();
      resetState();
      S.clean = null;
      S.cleanDeep = null;
      S.host = host;
      // 这个面板在本页记没记过「没改动时的样子」
      S.hostKey = hostKey;
      S.fresh = !!host && !S.seen.has(hostKey);
      S.drawerOpen = false;
    }
    if (!host) return;

    let open = false;
    try {
      open = !!host.isDrawerVisible;
    } catch (e) {
      open = false;
    }
    if (!open) {
      if (S.drawerOpen) {
        S.drawerOpen = false;
        resetState();
        renderAll();
      }
      return;
    }
    const prevTeam = S.els.team;
    if (!ensureMounted(host)) return;
    // 面板被整体重绘时按钮是重新挂的，提示条、下拉的显示状态要补回来
    if (S.els.team !== prevTeam) renderAll();
    if (!S.drawerOpen) {
      // 每次打开抽屉，插件的状态都从头开始；面板里若有没保存的草稿，重新提醒
      onDrawerOpen();
      renderAll();
    }
    ensureLayout();
    // 草稿和已保存的一致时（领星没标「变更」），记下它的样子，之后重新打开面板时拿它判断有没有没保存的调整
    if (!S.loaded && Date.now() >= S.settle) rememberClean(getContext());
    // 抽屉打开时面板还在读配置的话，读完补上那一次查看
    remindWhenReady();
    if (S.teamOpen) {
      const nativePop = S.els.header.querySelector('.vxe-custom-column-show');
      if (nativePop && nativePop.style.display !== 'none') setTeamOpen(false);
      else placePopper();
    }
    detectDraftChange();
  }

  function teardown() {
    S.disposed = true;
    clearInterval(S.timer);
    document.removeEventListener('click', onDocClickCapture, true);
    window.removeEventListener('click', onDocClick, true);
    window.removeEventListener('keydown', onKeydown, true);
    unmount();
    const st = document.getElementById('lxpcp-style');
    if (st) st.remove();
    if (window.__lxpcp === SELF) delete window.__lxpcp;
  }

  // ------------------------------------------------------------------
  // 事件
  // ------------------------------------------------------------------
  function onDocClick(e) {
    const t = e.target;
    if (!(t instanceof Element) || !S.els.team) return;
    const E = S.els;

    // 对话框在最上层
    if (E.dlgwrap.classList.contains('lxpcp-open')) {
      if (t.closest('.lxpcp-dlg')) onDialogClick(e);
      else if (t === E.dlgwrap) closeDialog();
      return;
    }

    if (E.team.contains(t)) {
      setTeamOpen(!S.teamOpen);
      return;
    }
    if (E.popper.contains(t)) {
      onPopperClick(e);
      return;
    }
    if (E.exportBtn.contains(t)) {
      openExport();
      return;
    }
    if (t.closest('.lxpcp-strip')) {
      if (t.closest('[data-x]')) {
        S.strip = null;
        renderStrip();
      }
      return;
    }
    // 点别处收起下拉
    if (S.teamOpen) setTeamOpen(false);
  }

  function onPopperClick(e) {
    const t = e.target;
    const act = t.closest('[data-act]');
    if (act) {
      if (act.getAttribute('data-act') === 'import') openImport();
      else copyCurrentJson();
      return;
    }
    const row = t.closest('.lxpcp-tp-row');
    if (!row) return;
    const p = S.rows[Number(row.getAttribute('data-i'))];
    if (!p) return;
    if (t.closest('[data-del]')) {
      deleteImported(p);
      return;
    }
    if (!row.classList.contains('lxpcp-na')) loadPreset(p, false);
  }

  function onDialogClick(e) {
    const t = e.target;
    const d = S.dialog;
    if (!d) return;
    if (t.closest('[data-dlg-x]') || t.closest('[data-dlg-cancel]')) {
      closeDialog();
      return;
    }
    if (d.type === 'import' && t.closest('.lxpcp-dropzone')) {
      const inp = S.els.dlgwrap.querySelector('input[type=file]');
      if (inp) inp.click();
      return;
    }
    const ok = t.closest('[data-dlg-ok]');
    if (!ok || ok.disabled) return;
    if (d.type === 'export') confirmExport();
    else confirmImport();
  }

  // 点选与拖入都走 readFile。拖到虚线框以外也不让浏览器打开文件
  const zoneOf = (e) => (e.target instanceof Element ? e.target.closest('.lxpcp-dropzone') : null);
  function onDlgDragOver(e) {
    e.preventDefault();
    const z = zoneOf(e);
    if (z) z.classList.add('lxpcp-over');
  }
  function onDlgDragLeave(e) {
    const z = zoneOf(e);
    const to = e.relatedTarget;
    if (z && !(to instanceof Element && z.contains(to))) z.classList.remove('lxpcp-over');
  }
  function onDlgDrop(e) {
    e.preventDefault();
    const z = zoneOf(e);
    if (z) z.classList.remove('lxpcp-over');
    if (!z) return;
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) readFile(f);
  }
  function onDlgChange(e) {
    if (!(e.target instanceof HTMLInputElement) || e.target.type !== 'file') return;
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) readFile(f);
  }

  function onKeydown(e) {
    const E = S.els;
    if (!E.dlgwrap) return;
    const dialogOpen = E.dlgwrap.classList.contains('lxpcp-open');
    // 插件的弹层开着时，Esc 只关插件这一层，不连带关掉抽屉
    if (e.key === 'Escape' && (dialogOpen || S.teamOpen)) {
      e.stopPropagation();
      e.preventDefault();
      if (dialogOpen) closeDialog();
      else setTeamOpen(false);
      return;
    }
    // 输入法还没上屏时的回车（中文输入打字、按回车确认拼音）不算确认导出
    if (
      e.key === 'Enter' &&
      !e.isComposing &&
      e.keyCode !== 229 &&
      dialogOpen &&
      e.target instanceof HTMLInputElement &&
      e.target.classList.contains('lxpcp-inp')
    ) {
      e.preventDefault();
      confirmExport();
    }
  }

  // 点了列设置图标：抽屉一出来就把按钮挂上，不用等下一轮轮询
  function onDocClickCapture(e) {
    const t = e.target;
    if (t instanceof Element && t.closest('.vxe-table--header-setting')) {
      [0, 80, 240, 480].forEach((ms) => setTimeout(tick, ms));
    }
  }

  // ------------------------------------------------------------------
  // 启动
  // ------------------------------------------------------------------
  // 领星在抽屉内部会截断点击事件（不冒泡到 document），所以挂在 window 的捕获阶段
  document.addEventListener('click', onDocClickCapture, true);
  window.addEventListener('click', onDocClick, true);
  window.addEventListener('keydown', onKeydown, true);
  S.timer = setInterval(tick, 400);
  SELF = { version: SCRIPT_VERSION, teardown };
  window.__lxpcp = SELF;
  tick();
})();
