// ==UserScript==
// @name         领星采购计划店铺带入
// @namespace    crossborder-userscripts/lingxing-purchase-plan-store
// @version      0.1.1
// @description  从领星采购计划生成采购单时，按原计划为组合产品拆出的单品带入店铺。
// @homepageURL  https://github.com/wrangler1024/crossborder-userscripts/tree/main/extensions/lingxing-purchase-plan-store
// @supportURL   https://github.com/wrangler1024/crossborder-userscripts/issues
// @match        https://erp.lingxing.com/erp/*
// @run-at       document-idle
// @noframes
// @grant        none
// @sandbox      raw
// @updateURL    https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-purchase-plan-store/lingxing-purchase-plan-store.meta.js
// @downloadURL  https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-purchase-plan-store/lingxing-purchase-plan-store.user.js
// ==/UserScript==

(() => {
  "use strict";

  const STORE_FIELDS = [
    "sid", "seller_name", "store_info", "platforms", "hasGetPlatforms",
    "fnsku", "platform_labels", "msku", "is_disabled_label",
  ];
  const nativeMethods = [
    "$watch", "$set", "isHasSid", "setPlatformByRow", "sidChange",
    "updateOriginProductListByTableData",
  ];

  const key = (value) => String(value ?? "").trim();
  const storeId = (value) => /^[1-9]\d*$/.test(key(value)) ? key(value) : "";
  const emptyStore = (value) => ["", "0"].includes(key(value));

  function indexPlans(sourceRows, snapshots) {
    const plans = new Map();
    for (const row of sourceRows) {
      if (!row?.isOrigin || Number(row.is_combo) !== 1 || !row.product_id) continue;
      // The form can mutate its combo rows. Keep the store from when the plan first loaded.
      if (!snapshots.has(row)) {
        snapshots.set(row, {
          planId: key(row.plan_id),
          planNumber: key(row.plan_sn),
          lineKey: key(row.uni_key),
          store: storeId(row.sid),
        });
      }
      const product = key(row.product_id);
      const rows = plans.get(product) ?? [];
      rows.push(snapshots.get(row));
      plans.set(product, rows);
    }
    return plans;
  }

  function findPlanStore(row, plans) {
    const parent = key(row.root_product_id || row.parent_product_id);
    const planId = key(row.plan_id);
    const planNumber = key(row.plan_sn);
    const lineKey = key(row.uni_key);
    const candidates = (plans.get(parent) ?? []).filter((plan) => {
      const samePlan = planId && plan.planId
        ? planId === plan.planId
        : Boolean(planNumber && planNumber === plan.planNumber);
      return samePlan && (!lineKey || !plan.lineKey || lineKey === plan.lineKey);
    });
    const stores = new Set(candidates.map((plan) => plan.store));
    return stores.size === 1 ? candidates[0].store : "";
  }

  function isDerivedSingle(row) {
    return Boolean(
      row?.treeRowId && row.isOrigin !== false && !row.disableOperation &&
      Number(row.is_combo) === 0 && (row.root_product_id || row.parent_product_id),
    );
  }

  function canFill(view) {
    return view.isPurchaseBuild && view.purchaseMode === 1 &&
      !view.pageLoading && !view.tableLoading && !view.modeLoading &&
      Array.isArray(view.tableData) && view.platforms?.length > 0;
  }

  async function fillRow(view, row, store, unavailable, untouched) {
    const id = row.treeRowId;
    const unchanged = () => untouched(id) && canFill(view) &&
      view.tableData.includes(row) && row.treeRowId === id && emptyStore(row.sid) && !row.fnsku;
    if (!unchanged()) return;

    try {
      if (!view.isHasSid(row, store, true)) {
        unavailable.add(row);
        return;
      }
      // Run the same handler as the native dropdown on a copy. A changed draft or a
      // manually selected store must win while Lingxing loads the listing choices.
      const draft = view.$utils.clone(row, true);
      view.setPlatformByRow(draft);
      draft.sid = store;
      await view.sidChange(draft);
      if (!unchanged()) return;
      if (storeId(draft.store_info?.store_id) !== storeId(store)) {
        unavailable.add(row);
        return;
      }
      for (const field of STORE_FIELDS) view.$set(row, field, draft[field]);
      view.updateOriginProductListByTableData([row]);
    } catch {
      if (unchanged()) unavailable.add(row);
      console.warn("[领星采购计划店铺带入] 原生店铺控件回填失败");
    }
  }

  function trackManualChanges(view, edited) {
    // The dropdown has already set sid when it calls this handler, including on clear.
    // The extension calls the same handler on a detached copy, so it is never tracked.
    const change = view.sidChange;
    view.sidChange = function (row, ...args) {
      if (this.isPurchaseBuild && this.tableData.includes(row) && isDerivedSingle(row)) {
        edited.add(row.treeRowId);
      }
      return change.call(this, row, ...args);
    };

    const batchChange = view.sidBathchPopConfirm;
    if (!batchChange || !view.getBatchTargetSubset) return;
    view.sidBathchPopConfirm = function (...args) {
      if (this.isPurchaseBuild) {
        const { subset } = this.getBatchTargetSubset();
        for (const row of subset ?? []) {
          if (isDerivedSingle(row)) edited.add(row.treeRowId);
        }
      }
      return batchChange.apply(this, args);
    };
  }

  function createAutofill(view, isCurrent) {
    const snapshots = new WeakMap();
    const unavailable = new WeakSet();
    const edited = new Set();
    const untouched = (id) => isCurrent() && !edited.has(id);
    trackManualChanges(view, edited);

    return async () => {
      if (!isCurrent() || !Array.isArray(view.originProductInfoListByCombo)) return;
      const plans = indexPlans(view.originProductInfoListByCombo, snapshots);
      if (!canFill(view)) return;

      const stores = new Map(view.platforms.flatMap((platform) =>
        (platform.stores ?? []).map((store) => [storeId(store.store_id), store.store_id]),
      ));
      const pending = [];
      for (const row of view.tableData) {
        if (!isDerivedSingle(row) || edited.has(row.treeRowId) || unavailable.has(row) ||
            !emptyStore(row.sid) || row.fnsku) continue;
        const sid = findPlanStore(row, plans);
        if (sid && stores.has(sid)) pending.push([row, stores.get(sid)]);
      }

      const concurrent = 5;
      for (let i = 0; i < pending.length && isCurrent() && canFill(view); i += concurrent) {
        const batch = pending.slice(i, i + concurrent);
        await Promise.all(batch.map(([row, store]) => fillRow(view, row, store, unavailable, untouched)));
      }
    };
  }

  function watchView(view, isCurrent, run) {
    let pending = false;
    let running = false;
    const schedule = async () => {
      pending = true;
      if (running) return;
      running = true;
      try {
        while (pending && isCurrent()) {
          pending = false;
          await run();
        }
      } catch {
        console.warn("[领星采购计划店铺带入] 读取转单表单失败");
      } finally {
        running = false;
      }
    };
    return view.$watch(() => [
      view.purchaseMode, view.pageLoading, view.tableLoading, view.modeLoading,
      view.originProductInfoListByCombo, view.tableData, view.platforms,
      view.purchaseMode === 1 ? view.tableData?.map((row) => row?.sid) : null,
    ], schedule, { immediate: true });
  }

  function onPlanTransfer() {
    return location.pathname === "/erp/msupply/buildPurchaseOrder" &&
      new URLSearchParams(location.search).get("path") === "/purchasePlan";
  }

  function findView() {
    for (const table of document.querySelectorAll(".vxe-table")) {
      if (!table.getClientRects().length) continue;
      for (let view = table.__vue__; view; view = view.$parent) {
        if (view.$options?.name === "BuildPurchaseOrder" && view.$utils?.clone &&
            nativeMethods.every((method) => typeof view[method] === "function")) return view;
      }
    }
    return null;
  }

  function start() {
    const views = new WeakMap();
    let active;
    let unwatch;
    const isActive = (view) => active === view && onPlanTransfer() &&
      view.$el?.isConnected && view.$el.getClientRects().length > 0 && !view._isDestroyed;

    function connect() {
      if (active && isActive(active)) return;
      unwatch?.();
      unwatch = undefined;
      active = onPlanTransfer() ? findView() : null;
      if (!active) return;
      const view = active;
      const isCurrent = () => isActive(view);
      if (!views.has(view)) views.set(view, createAutofill(view, isCurrent));
      unwatch = watchView(view, isCurrent, views.get(view));
    }

    connect();
    window.setInterval(connect, 350);
  }

  if (typeof module === "object" && module.exports) {
    module.exports = { createAutofill };
  } else {
    const started = Symbol.for("crossborder-userscripts.lingxing-purchase-plan-store");
    if (!globalThis[started]) {
      globalThis[started] = true;
      start();
    }
  }
})();
