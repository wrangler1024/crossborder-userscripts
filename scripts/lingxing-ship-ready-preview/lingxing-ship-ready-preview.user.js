// ==UserScript==
// @name         深孚 ERP 可发货预览
// @namespace    crossborder-userscripts/lingxing-ship-ready-preview
// @version      0.1.19
// @description  在领星仓库库存页预览有现货或可现场加工的成品，勾选后创建发货计划。
// @match        https://erp.lingxing.com/erp/*
// @run-at       document-idle
// @noframes
// @sandbox      raw
// @grant        none
// @updateURL    https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-ship-ready-preview/lingxing-ship-ready-preview.meta.js
// @downloadURL  https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-ship-ready-preview/lingxing-ship-ready-preview.user.js
// ==/UserScript==

(() => {
  const style = document.createElement("style");
  style.textContent = "#sf-ship-ready-entry {\n  appearance: none;\n  min-height: 30px;\n  margin-inline-start: 8px;\n  padding: 4px 12px;\n  border: 1px solid #b7dcd3;\n  border-radius: 5px;\n  background: #edf9f5;\n  color: #145c49;\n  font: inherit;\n  font-size: 13px;\n  line-height: 20px;\n  font-weight: 600;\n  cursor: pointer;\n}\n\n#sf-ship-ready-entry:hover { background: #d9f2e9; }\n\n#sf-ship-ready {\n  box-sizing: border-box;\n  inset: 0 0 0 auto;\n  width: min(1200px, 100vw);\n  max-width: 100vw;\n  height: 100dvh;\n  max-height: 100dvh;\n  margin: 0;\n  padding: 0;\n  border: 0;\n  border-inline-start: 1px solid #c5d5cd;\n  background: #fff;\n  color: #172c28;\n  box-shadow: -12px 0 40px #102b2333;\n  font: 14px/1.5 -apple-system, BlinkMacSystemFont, \"PingFang SC\", \"Microsoft YaHei\", sans-serif;\n}\n\n#sf-ship-ready[open] { display: flex; flex-direction: column; }\n#sf-ship-ready::backdrop { background: #14252365; }\n#sf-ship-ready *, #sf-ship-ready *::before { box-sizing: border-box; }\n#sf-ship-ready [hidden] { display: none; }\n\n#sf-ship-ready header {\n  display: flex;\n  justify-content: space-between;\n  align-items: start;\n  gap: 16px;\n  padding: 23px 24px 18px;\n  border-bottom: 1px solid #d7e7df;\n  background: #f0f8f4;\n}\n\n#sf-ship-ready h2 {\n  margin: 0;\n  color: #15352b;\n  font-size: 24px;\n  line-height: 1.25;\n  font-weight: 650;\n}\n\n#sf-ship-ready .scope {\n  margin: 6px 0 0;\n  color: #4d665b;\n  overflow-wrap: anywhere;\n}\n\n#sf-ship-ready .controls {\n  display: flex;\n  gap: 8px;\n  padding: 16px 24px 8px;\n  flex-wrap: wrap;\n}\n\n#sf-ship-ready input, #sf-ship-ready select, #sf-ship-ready button {\n  margin: 0;\n  min-height: 34px;\n  border: 1px solid #b6c9c0;\n  border-radius: 5px;\n  background: white;\n  color: #233c33;\n  font: inherit;\n  padding: 5px 9px;\n}\n\n#sf-ship-ready input { flex: 1 1 220px; min-width: 0; }\n#sf-ship-ready .controls select { flex: none; max-width: 100%; }\n#sf-ship-ready .type-control { position: relative; flex: none; width: 124px; max-width: 100%; }\n#sf-ship-ready .type-select { width: 100%; }\n#sf-ship-ready .type-clear {\n  position: absolute;\n  inset: 50% 20px auto auto;\n  transform: translateY(-50%);\n  min-height: 24px;\n  width: 24px;\n  border: 0;\n  padding: 0;\n  background: transparent;\n}\n#sf-ship-ready .shop-select { width: 216px; }\n#sf-ship-ready .owner-control { position: relative; flex: none; width: 154px; max-width: 100%; }\n#sf-ship-ready .owner-toggle { width: 100%; text-align: start; }\n#sf-ship-ready .owner-toggle::after { content: \"▾\"; float: right; }\n#sf-ship-ready .owner-menu {\n  position: absolute;\n  z-index: 3;\n  top: calc(100% + 4px);\n  right: 0;\n  width: 190px;\n  max-width: 90vw;\n  padding: 6px;\n  border: 1px solid #b6c9c0;\n  border-radius: 5px;\n  background: white;\n  box-shadow: 0 5px 16px #102b2326;\n}\n#sf-ship-ready .owner-options { max-height: 240px; overflow-y: auto; }\n#sf-ship-ready .owner-options label { display: flex; align-items: center; gap: 8px; padding: 4px 6px; cursor: pointer; }\n#sf-ship-ready .owner-options input { flex: none; width: 16px; height: 16px; min-height: 0; padding: 0; accent-color: #147252; }\n#sf-ship-ready .owner-menu button { width: 100%; margin-top: 4px; }\n#sf-ship-ready button { cursor: pointer; white-space: nowrap; }\n#sf-ship-ready button:hover:enabled { background: #e5f5ed; }\n#sf-ship-ready :disabled { color: #697c74; background: #f3f5f4; cursor: default; }\n#sf-ship-ready :focus-visible, #sf-ship-ready-entry:focus-visible { outline: 2px solid #148162; outline-offset: 2px; }\n\n#sf-ship-ready .toolbar-status {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 8px 16px;\n  padding: 4px 24px 6px;\n}\n\n#sf-ship-ready .status {\n  min-height: 24px;\n  margin: 0;\n  color: #4d665b;\n  overflow-wrap: anywhere;\n}\n\n#sf-ship-ready .deduct-plans {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  flex: none;\n  color: #233c33;\n  font-size: 13px;\n  white-space: nowrap;\n  cursor: pointer;\n}\n\n#sf-ship-ready .deduct-plans input {\n  flex: none;\n  width: 15px;\n  height: 15px;\n  min-height: 0;\n  padding: 0;\n  accent-color: #147252;\n}\n\n#sf-ship-ready .deduct-plans:has(:disabled) { color: #697c74; cursor: default; }\n\n#sf-ship-ready .status.error { color: #a22f2f; }\n#sf-ship-ready .results { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; }\n#sf-ship-ready .empty { margin: 24px; color: #4d665b; }\n\n#sf-ship-ready table {\n  width: calc(100% - 48px);\n  min-width: 635px;\n  margin: 0 24px;\n  table-layout: fixed;\n  border: 0;\n  border-collapse: separate;\n  border-spacing: 0;\n}\n\n#sf-ship-ready th {\n  position: sticky;\n  top: 0;\n  padding: 10px 8px;\n  background: #edf4f0;\n  color: #365247;\n  font-size: 12px;\n  text-align: start;\n  white-space: nowrap;\n}\n\n#sf-ship-ready .results > table { min-width: 1000px; border: 1px solid #d7e4dc; }\n#sf-ship-ready .results th:nth-child(1) { width: 28%; }\n#sf-ship-ready .results th:nth-child(2) { width: 10%; }\n#sf-ship-ready .results th:nth-child(3) { width: 11%; }\n#sf-ship-ready .results th:nth-child(4) { width: 18%; }\n#sf-ship-ready .results th:nth-child(5) { width: 12%; }\n#sf-ship-ready .results th:nth-child(6) { width: 10%; text-align: end; }\n#sf-ship-ready .results th:last-child { width: 11%; text-align: end; }\n#sf-ship-ready-receipts th:last-child { text-align: end; }\n\n#sf-ship-ready td {\n  padding: 10px 8px;\n  border-bottom: 1px solid #e7eeea;\n  vertical-align: top;\n  overflow-wrap: anywhere;\n}\n\n#sf-ship-ready .identity { display: flex; gap: 9px; align-items: start; }\n#sf-ship-ready .identity > div { min-width: 0; }\n#sf-ship-ready .selectable-product { display: flex; gap: 8px; align-items: start; }\n#sf-ship-ready .product-checkbox {\n  flex: 0 0 auto;\n  width: 15px;\n  height: 15px;\n  min-height: 0;\n  margin-top: 5px;\n  padding: 0;\n  accent-color: #147252;\n}\n#sf-ship-ready strong { font-weight: 600; }\n#sf-ship-ready .sku, #sf-ship-ready small { display: block; color: #52675c; font-size: 12px; }\n\n#sf-ship-ready .thumbnail {\n  flex: 0 0 36px;\n  height: 36px;\n  border: 1px solid #e7eeea;\n  border-radius: 4px;\n  background: #f6f8f7;\n  overflow: hidden;\n}\n\n#sf-ship-ready .thumbnail img { display: block; width: 100%; height: 100%; object-fit: contain; }\n\n#sf-ship-ready .kind {\n  display: inline-block;\n  padding: 1px 5px;\n  border-radius: 4px;\n  font-size: 12px;\n  background: #edf1f3;\n  color: #3f5861;\n  white-space: nowrap;\n}\n\n#sf-ship-ready .kind.combo { background: #e2f5ea; color: #1b6044; }\n#sf-ship-ready .needs-assembly { margin-top: 3px; color: #865119; }\n#sf-ship-ready .pending-plan-note { margin-top: 3px; color: #9a5411; font-weight: 500; }\n#sf-ship-ready .deducted-raw { margin-top: 2px; color: #6c8077; font-weight: 400; }\n\n#sf-ship-ready .component-toggle {\n  display: block;\n  min-height: 25px;\n  margin-top: 3px;\n  padding: 2px 5px;\n  border-color: transparent;\n  color: #116841;\n  font-size: 12px;\n}\n\n#sf-ship-ready .component-details td {\n  padding: 10px 16px 10px 28px;\n  background: #f3f8f5;\n}\n\n#sf-ship-ready .stock-origins td { background: #f5f8f6; padding-inline: 20px; }\n#sf-ship-ready .stock-origins ul { margin: 0; padding: 0; list-style: none; }\n#sf-ship-ready .stock-origins li {\n  display: grid;\n  grid-template-columns: 1fr 1.2fr 1fr 1.2fr auto;\n  gap: 12px;\n  padding: 5px 0;\n}\n#sf-ship-ready .stock-origins li + li { border-top: 1px solid #dce7e1; }\n\n#sf-ship-ready .component-status {\n  margin: 0;\n  color: #105f46;\n  font-weight: 600;\n  text-align: end;\n}\n\n#sf-ship-ready .assembly-header, #sf-ship-ready .assembly-target {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n#sf-ship-ready .assembly-header { justify-content: space-between; flex-wrap: wrap; margin-bottom: 6px; }\n#sf-ship-ready .assembly-target { flex: none; white-space: nowrap; color: #365247; font-size: 12px; }\n#sf-ship-ready .assembly-target input { flex: 0 0 66px; width: 66px; min-height: 26px; padding: 2px 5px; }\n\n#sf-ship-ready .component-list {\n  margin: 0;\n  padding: 0;\n  list-style: none;\n}\n\n#sf-ship-ready .component-heading, #sf-ship-ready .component-list li {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) 68px 60px 72px 62px;\n  align-items: start;\n  gap: 16px;\n  padding: 4px 0;\n  text-align: start;\n}\n\n#sf-ship-ready .component-heading {\n  color: #4d665b;\n  font-size: 12px;\n  white-space: nowrap;\n}\n\n#sf-ship-ready .component-list li + li {\n  border-top: 1px solid #dce7e1;\n}\n\n#sf-ship-ready .component-list li > span {\n  color: #365247;\n  font-variant-numeric: tabular-nums;\n}\n\n#sf-ship-ready .component-heading > :nth-child(n+3), #sf-ship-ready .component-list li > :nth-child(n+3) {\n  text-align: end;\n}\n\n#sf-ship-ready .component-list .component-shortage {\n  background: #fff0ee;\n  color: #a12626;\n}\n\n#sf-ship-ready .component-shortage > span:nth-child(n+4),\n#sf-ship-ready .component-shortage .shortage-label { color: #a12626; font-weight: 650; }\n\n#sf-ship-ready .shortage-label[hidden] { display: none; }\n\n#sf-ship-ready .quantity {\n  color: #105f46;\n  font-weight: 650;\n  text-align: end;\n  font-variant-numeric: tabular-nums;\n}\n\n#sf-ship-ready footer {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 8px;\n  padding: 10px 24px;\n  border-top: 1px solid #dce7e1;\n  color: #4d665b;\n  background: white;\n  font-size: 12px;\n}\n\n#sf-ship-ready .pagination {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  margin-inline-start: auto;\n}\n\n#sf-ship-ready .pagination[hidden] { display: none; }\n\n#sf-ship-ready .selection { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }\n#sf-ship-ready .select-all { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }\n#sf-ship-ready .select-all input {\n  flex: none;\n  width: 15px;\n  height: 15px;\n  min-height: 0;\n  padding: 0;\n  accent-color: #147252;\n}\n#sf-ship-ready .select-all:has(:disabled) { color: #697c74; }\n#sf-ship-ready .create-plan:enabled { background: #14684d; border-color: #14684d; color: white; }\n#sf-ship-ready .create-plan:hover:enabled { background: #0b573e; }\n\n#sf-ship-ready-plan-selection {\n  flex: 0 0 auto;\n  margin: 0 0 10px;\n  border: 1px solid #d7e7df;\n  border-radius: 5px;\n  background: #f0f8f4;\n  color: #233c33;\n}\n\n#sf-ship-ready-plan-error {\n  position: fixed;\n  z-index: 10000;\n  top: 12px;\n  left: 50%;\n  transform: translateX(-50%);\n  padding: 10px 16px;\n  background: #fff3ef;\n  color: #862c1f;\n}\n\n#sf-ship-ready-plan-selection summary { cursor: pointer; padding: 7px 10px; }\n\n#sf-ship-ready-plan-selection ul {\n  max-height: 132px;\n  overflow: auto;\n  margin: 0;\n  padding: 0 10px 7px;\n  list-style: none;\n}\n\n#sf-ship-ready-plan-selection li {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 4px 12px;\n  padding: 5px 0;\n  border-top: 1px solid #dce7e1;\n  overflow-wrap: anywhere;\n}\n\n#sf-ship-ready .receipt-trigger {\n  min-height: 0;\n  padding: 0 2px;\n  border: 0;\n  background: transparent;\n  color: inherit;\n  font-weight: 650;\n  text-decoration: underline;\n  text-decoration-color: #85ab9b;\n  text-underline-offset: 3px;\n}\n\n#sf-ship-ready-receipts {\n  inset: 0;\n  width: min(1060px, calc(100vw - 24px));\n  max-width: none;\n  max-height: 82dvh;\n  margin: auto;\n  padding: 0;\n  border: 1px solid #d7e7df;\n  border-radius: 8px;\n  background: #fff;\n  color: #172c28;\n  box-shadow: 0 14px 48px #102b2333;\n}\n\n#sf-ship-ready-receipts[open] { display: flex; flex-direction: column; }\n#sf-ship-ready-receipts::backdrop { background: #14252365; }\n#sf-ship-ready-receipts h2 { font-size: 21px; }\n\n#sf-ship-ready-receipts .receipt-controls,\n#sf-ship-ready-receipts .receipt-controls label {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n#sf-ship-ready-receipts .receipt-controls {\n  justify-content: space-between;\n  flex-wrap: wrap;\n  padding: 12px 24px;\n}\n\n#sf-ship-ready-receipts input[type=\"checkbox\"] {\n  flex: none;\n  width: 15px;\n  height: 15px;\n  min-height: 0;\n  padding: 0;\n  accent-color: #147252;\n}\n\n#sf-ship-ready-receipts .receipt-results {\n  min-height: 0;\n  padding-bottom: 14px;\n  overflow: auto;\n}\n\n#sf-ship-ready-receipts .receipt-part { margin: 12px 24px 6px; font-size: 14px; }\n#sf-ship-ready-receipts table { min-width: 740px; table-layout: auto; }\n#sf-ship-ready-receipts th:nth-child(n) { width: auto; white-space: nowrap; }\n";
  document.head.append(style);
})();
(() => {
  "use strict";

  const route = /^\/erp\/msupply\/warehouseDetail\/?$/;
  const component = ".stock-tab-page:has(.vxe-table.warehouse)";
  const toolbarSelector = ".ak-operate-section";
  const warehouseSelector = '.el-cascader:has(input[placeholder="仓库"])';
  const buttonId = "sf-ship-ready-entry";
  const dialogId = "sf-ship-ready";
  const requestSize = 500;
  const productBatchSize = 300;
  const pendingPlanBatchSize = 50;
  const pendingPlanExpandConcurrency = 4;
  const displaySize = 25;
  const planSelectionKey = "sf-ship-ready-new-fba-plan";
  const planPath = "/erp/msupply/createShipmentPlan";
  const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 6 });
  let entry;
  let dialog;
  let view;
  let frame;
  let receiptQuery = 0;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(text, onClick, className) {
    const node = element("button", text, className);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  function activeWarehouse() {
    if (!route.test(location.pathname)) return;
    const tab = document.querySelector('#tab-warehouse_stock[aria-selected="true"]');
    if (!tab?.getClientRects().length) return;
    return Array.from(document.querySelectorAll(component)).find(node => node.getClientRects().length);
  }

  function appliedFilters(vm) {
    return Object.fromEntries(Object.entries(vm.filterParams).filter(([key]) =>
      !["offset", "length", "sort_field", "sort_type"].includes(key)
    ));
  }

  function updateShopOptions(select, vm, selected, nativeSelection) {
    const all = element("option", nativeSelection ? "沿用领星店铺筛选" : "全部店铺");
    all.value = "";
    select.replaceChildren(all);
    const sites = new Map();
    for (const platform of vm.sellerComputed ?? []) {
      if (!Array.isArray(platform.stores)) continue;
      for (const shop of platform.stores) {
        const id = String(shop.store_id ?? "");
        if (!/^[1-9]\d*$/.test(id) || !shop.store_name || shop.disabled) continue;
        const code = String(shop.country_code ?? "").trim().toUpperCase();
        const name = String(shop.country_name ?? "").trim() || code || "未标注站点";
        const key = code || name;
        if (!sites.has(key)) sites.set(key, { name, code, shops: new Map() });
        sites.get(key).shops.set(id, shop.store_name);
      }
    }
    for (const [key, { name, code, shops }] of sites) {
      const group = element("optgroup");
      group.label = code && code !== name ? name + "（" + code + "）" : name;
      const allInSite = element("option", name + " · 全部店铺");
      allInSite.value = "site:" + key;
      allInSite.dataset.sids = Array.from(shops.keys()).join(",");
      group.append(allInSite);
      for (const [id, name] of shops) {
        const option = element("option", name);
        option.value = id;
        option.dataset.sids = id;
        group.append(option);
      }
      select.append(group);
    }
    select.value = selected;
    if (select.selectedIndex < 0) select.selectedIndex = 0;
  }

  function close() {
    dialog?.close();
    dialog?.remove();
    dialog = undefined;
    view = undefined;
  }

  function open() {
    if (dialog?.open) return;
    const warehouse = activeWarehouse();
    if (!warehouse) return;

    dialog = element("dialog");
    dialog.id = dialogId;
    dialog.setAttribute("aria-labelledby", "sf-ship-ready-title");
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      close();
    });
    const header = element("header");
    const heading = element("h2", "可发货预览");
    heading.id = "sf-ship-ready-title";
    const scope = element("p", "", "scope");
    const title = element("div");
    title.append(heading, scope);
    const closeButton = button("关闭", close, "secondary");
    header.append(title, closeButton);

    const controls = element("div", undefined, "controls");
    const query = element("input");
    query.type = "search";
    query.placeholder = "搜索品名、SKU、店铺或 FNSKU";
    query.setAttribute("aria-label", query.placeholder);
    const type = element("select", undefined, "type-select");
    type.setAttribute("aria-label", "成品类型");
    const placeholder = element("option", "全部成品");
    placeholder.value = "";
    placeholder.hidden = true;
    placeholder.disabled = true;
    type.append(placeholder);
    for (const [value, label] of [["basic", "单品成品"], ["combo", "组合成品"]]) {
      const option = element("option", label);
      option.value = value;
      type.append(option);
    }
    type.value = "";
    const typeControl = element("div", undefined, "type-control");
    const clearType = button("×", () => {
      type.value = "";
      resetPage();
      type.focus();
    }, "type-clear");
    clearType.setAttribute("aria-label", "清除成品类型筛选");
    clearType.title = "清除成品类型筛选";
    clearType.hidden = true;
    typeControl.append(type, clearType);
    const shop = element("select", undefined, "shop-select");
    const allShops = element("option", "全部店铺");
    allShops.value = "";
    shop.append(allShops);
    shop.setAttribute("aria-label", "店铺");
    shop.addEventListener("change", () => void load(view));
    const owners = new Set();
    const ownerControl = element("div", undefined, "owner-control");
    const ownerMenu = element("div", undefined, "owner-menu");
    ownerMenu.hidden = true;
    ownerMenu.id = "sf-ship-ready-owners";
    const ownerToggle = button("SKU负责人", () => setOwnerMenu(ownerMenu.hidden), "owner-toggle");
    ownerToggle.setAttribute("aria-label", "SKU负责人");
    ownerToggle.setAttribute("aria-controls", ownerMenu.id);
    ownerToggle.setAttribute("aria-expanded", "false");
    const ownerOptions = element("div", undefined, "owner-options");
    ownerOptions.setAttribute("role", "group");
    ownerOptions.setAttribute("aria-label", "可选 SKU 负责人");
    const clearOwners = button("清除负责人筛选", () => {
      owners.clear();
      for (const box of ownerOptions.querySelectorAll("input")) box.checked = false;
      resetPage();
      setOwnerMenu(false);
      ownerToggle.focus();
    });
    ownerOptions.addEventListener("change", event => {
      const box = event.target;
      if (box.checked) owners.add(box.value);
      else owners.delete(box.value);
      resetPage();
    });
    function setOwnerMenu(open) {
      ownerMenu.hidden = !open;
      ownerToggle.setAttribute("aria-expanded", String(open));
    }
    dialog.addEventListener("pointerdown", event => {
      if (!ownerControl.contains(event.target)) setOwnerMenu(false);
    });
    ownerControl.addEventListener("focusout", event => {
      if (!ownerControl.contains(event.relatedTarget)) setOwnerMenu(false);
    });
    ownerControl.addEventListener("keydown", event => {
      if (event.key === "Escape" && !ownerMenu.hidden) {
        event.preventDefault();
        setOwnerMenu(false);
        ownerToggle.focus();
      }
    });
    ownerMenu.append(ownerOptions, clearOwners);
    ownerControl.append(ownerToggle, ownerMenu);
    const refresh = button("刷新", () => load(view), "secondary");
    controls.append(query, typeControl, shop, ownerControl, refresh);
    const statusBar = element("div", undefined, "toolbar-status");
    const status = element("p", "", "status");
    status.setAttribute("role", "status");
    const deductPlans = element("input");
    deductPlans.type = "checkbox";
    deductPlans.checked = true;
    deductPlans.disabled = true;
    deductPlans.addEventListener("change", () => applyActiveView(view));
    const deductPlansLabel = element("label", undefined, "deduct-plans");
    deductPlansLabel.title = "按当前账号可见的「待处理且未锁库存」FBA 发货计划扣减可发量；同 SKU 新到货时仅保留剩余数量。";
    deductPlansLabel.append(deductPlans, "扣除待处理发货计划");
    statusBar.append(status, deductPlansLabel);
    const contents = element("section", undefined, "results");
    contents.setAttribute("aria-label", "可发货成品列表");
    contents.tabIndex = 0;
    const footer = element("footer");
    const pagination = element("div", undefined, "pagination");
    const pageNumber = element("span");
    const previous = button("上一页", () => changePage(-1), "secondary");
    const next = button("下一页", () => changePage(1), "secondary");
    pagination.append(previous, pageNumber, next);
    const selection = element("div", undefined, "selection");
    const selectAll = element("input");
    selectAll.type = "checkbox";
    selectAll.disabled = true;
    selectAll.addEventListener("change", () => selectFilteredProducts(view));
    const selectAllLabel = element("label", undefined, "select-all");
    selectAllLabel.append(selectAll, "全选筛选结果（跨页）");
    const selectedCount = element("span", "已选 0 条");
    selectedCount.setAttribute("role", "status");
    const create = button("创建发货计划", () => void createShipmentPlan(view), "create-plan");
    create.disabled = true;
    selection.append(selectAllLabel, selectedCount, create);
    footer.append(selection, pagination);
    dialog.append(header, controls, statusBar, contents, footer);
    document.body.append(dialog);

    view = {
      warehouse, scope, query, type, clearType, shop, refresh, status, deductPlans, contents, pagination, pageNumber, previous, next,
      selectAll, selectedCount, create, selected: new Set(), owners, ownerToggle, ownerOptions, clearOwners, page: 1
    };
    const resetPage = () => {
      view.page = 1;
      render(view);
      contents.scrollTop = 0;
    };
    query.addEventListener("input", resetPage);
    type.addEventListener("change", resetPage);
    dialog.showModal();
    closeButton.focus();
    void load(view);
  }

  function changePage(delta) {
    view.page += delta;
    render(view);
    view.contents.scrollTop = 0;
  }

  function product(row) {
    const list = (value, fallback) => (Array.isArray(value) ? value : [fallback ?? value])
      .filter(Boolean).join("、");
    return {
      stockRowId: row.hash_id ? String(row.hash_id) : "",
      productId: String(row.product_id ?? ""),
      warehouseId: String(row.wh_id ?? ""),
      storeId: String(row.store_id ?? row.store_id_list?.[0] ?? ""),
      countryId: String(row.country_id ?? ""),
      inventoryFnsku: String(row.fnsku ?? row.fnsku_list?.[0] ?? ""),
      sku: String(row.sku),
      name: String(row.product_name || row.sku),
      skuOwners: ownerNames(row.permission_name_list),
      warehouse: row.wh_name || "—",
      shops: list(row.store_name_list),
      fnsku: list(row.fnsku_list, row.fnsku),
      msku: list(row.msku_list, row.msku),
      image: row.pic_url || row.img_url,
      quantity: Number(row.good_num),
      combo: Number(row.is_combo) === 1,
      unit: row.unit || ""
    };
  }

  function assertCurrent(state, vm, signature) {
    if (view !== state || state.warehouse !== activeWarehouse()) return false;
    if (vm.loading || JSON.stringify(appliedFilters(vm)) !== signature) {
      throw new Error("领星筛选条件已变化，请刷新预览。");
    }
    return true;
  }

  function finishedProductType(product) {
    const type = Number(product.product_type);
    if (![1, 2].includes(type) || !Array.isArray(product.comboProducts)) return;
    const usedInAssembly = product.comboProducts.some(parent =>
      Number(parent.is_combo) === 1 && Number(parent.is_bundled) !== 1
    );
    if (usedInAssembly) {
      const hasListing = String(product.is_matched_listing);
      if (hasListing === "0") return "material";
      if (hasListing !== "1") return;
    }
    return type === 2 ? "combo" : "basic";
  }

  function capacityKey(item) {
    return item.warehouseId + "/" + item.productId;
  }

  function ownerNames(value) {
    const names = Array.isArray(value) ? value : [value];
    return names.filter(name => typeof name === "string").map(name => name.trim()).filter(Boolean);
  }

  function refreshOwnerOptions(state) {
    const names = new Set(state.owners);
    for (const item of state.results) {
      for (const name of item.skuOwners.length ? item.skuOwners : [""]) names.add(name);
    }
    state.ownerOptions.replaceChildren();
    for (const name of Array.from(names).sort((a, b) => a.localeCompare(b, "zh-CN"))) {
      const label = element("label");
      const box = element("input");
      box.type = "checkbox";
      box.value = name;
      box.checked = state.owners.has(name);
      label.append(box, element("span", name || "未设置负责人"));
      state.ownerOptions.append(label);
    }
  }

  function groupStockBySku(items) {
    const bySku = new Map();
    const seen = new Set();
    for (const item of items) {
      const key = JSON.stringify([item.sku, item.warehouseId, item.stockRowId]);
      if (item.stockRowId && seen.has(key)) continue;
      seen.add(key);
      if (!bySku.has(item.sku)) bySku.set(item.sku, []);
      bySku.get(item.sku).push(item);
    }
    return Array.from(bySku.values(), sources => {
      const byWarehouse = new Map();
      for (const source of sources) {
        const previous = byWarehouse.get(source.warehouseId);
        if (!previous || !source.fromComponents) {
          byWarehouse.set(source.warehouseId, source);
        } else if (previous.fromComponents) {
          byWarehouse.set(source.warehouseId, { ...previous,
            capacity: Math.min(source.warehouseLimit, previous.capacity + source.capacity) });
        }
      }
      const warehouses = Array.from(byWarehouse.values());
      const labels = field => Array.from(new Set(sources.map(source => source[field]).filter(Boolean))).join("、");
      return {
        ...sources[0], sources, warehouses,
        quantity: sources.reduce((sum, source) => sum + source.quantity, 0),
        capacity: warehouses.every(source => source.capacity !== undefined)
          ? warehouses.reduce((sum, source) => sum + source.capacity, 0) : undefined,
        shops: labels("shops"), fnsku: labels("fnsku"), msku: labels("msku"),
        skuOwners: Array.from(new Set(sources.flatMap(source => source.skuOwners))), warehouse: labels("warehouse"),
        inventoryFnsku: sources.length === 1 ? sources[0].inventoryFnsku : ""
      };
    });
  }

  function stockOwnerKey(item) {
    return JSON.stringify([item.warehouseId, item.storeId || "0", item.productId]);
  }

  function contributingSources(item, amazonStores) {
    const result = [];
    for (const warehouse of item.warehouses) {
      const sources = item.sources.filter(source => source.warehouseId === warehouse.warehouseId);
      const owners = new Map();
      const nativeOrigins = [];
      for (const source of sources) {
        const storeId = source.storeId || "0";
        if (!owners.has(storeId)) owners.set(storeId, { sources: [], sets: 0 });
        const owner = owners.get(storeId);
        owner.sources.push(source);
        const sets = source.componentSets || 0;
        // Native rows in one store repeat its component balance. Derived rows represent separate pools.
        owner.sets = source.fromComponents ? owner.sets + sets : Math.max(owner.sets, sets);
        if (!source.fromComponents && source.capacity > 0 && (storeId === "0" || amazonStores.has(storeId))) {
          nativeOrigins.push({ storeId, fnsku: source.fnsku, inventoryFnsku: source.inventoryFnsku, msku: source.msku });
        }
      }
      const limit = warehouse.warehouseLimit || 0;
      let namedSets = 0;
      for (const [storeId, owner] of owners) {
        if (storeId !== "0") namedSets += owner.sets;
        if (!amazonStores.has(storeId) && storeId !== "0") continue;
        for (const source of owner.sources) {
          const capacity = storeId === "0" ? 0 : Math.min(limit, source.componentSets || 0);
          if (source.quantity > 0 || capacity > 0) result.push({ ...source, capacity, ownerLimit: Math.min(limit, owner.sets) });
        }
      }
      const remaining = Math.max(0, limit - namedSets);
      const publicSets = Math.min(remaining, owners.get("0")?.sets || 0);
      const unassigned = { warehouseId: warehouse.warehouseId, storeId: "0", quantity: 0,
        fromComponents: true, fnsku: "", inventoryFnsku: "", msku: "" };
      if (publicSets > 0) result.push({ ...unassigned, shops: "", capacity: publicSets });
      if (remaining > publicSets && nativeOrigins.length) {
        result.push({ ...unassigned, shops: "组件归属待核对", capacity: remaining - publicSets, nativeOrigins });
      }
    }
    return result;
  }

  async function loadProcessingLimits(state, vm, signature, items) {
    const requested = new Map(items.filter(item => item.combo).map(item => [capacityKey(item), {
      wid: item.warehouseId, product_id: item.productId
    }]));
    const list = Array.from(requested.values());
    const limits = new Map();
    state.progress = "正在查询组合产品的同仓最大加工量…";
    render(state);
    for (let offset = 0; offset < list.length; offset += 200) {
      let response;
      try {
        response = await vm.$post("/api/inventory_detail/storageCombBatch", {
          list: list.slice(offset, offset + 200)
        }, {}, null, null, "sf-ship-ready-process-limits");
      } catch {
        // Keep confirmed finished stock available when the capacity service is unavailable.
      }
      if (!assertCurrent(state, vm, signature)) return;
      if (response?.code !== 1 || !Array.isArray(response.data?.list)) continue;
      for (const row of response.data.list) {
        const key = row.wid + "/" + row.productId;
        const limit = stockNumber(row.maxProcessingQuantity);
        if (requested.has(key) && Number.isInteger(limit) && limit >= 0) limits.set(key, limit);
      }
    }
    state.missingLimits = requested.size - limits.size;
    return limits;
  }

  async function loadProductDetails(state, vm, signature, productIds, details = new Map(), catalogFilters = {}) {
    const ids = Array.from(new Set(productIds)).filter(id => /^[1-9]\d*$/.test(id) && !details.has(id));
    const batches = [];
    for (let offset = 0; offset < ids.length; offset += productBatchSize) {
      batches.push(ids.slice(offset, offset + productBatchSize));
    }
    state.progress = "正在核对 " + number.format(ids.length) + " 个 SKU 的成品资料…";
    render(state);
    for (let index = 0; index < batches.length; index += 2) {
      const group = batches.slice(index, index + 2);
      const responses = await Promise.all(group.map((batch, slot) => vm.$post("/api/product/lists", {
        offset: 0,
        length: batch.length,
        is_aux: 0,
        product_type: [1, 2],
        ...catalogFilters,
        selected_product_ids: batch.join(",")
      }, {}, null, null, "sf-ship-ready-products-" + slot)));
      if (!assertCurrent(state, vm, signature)) return;
      for (const [slot, response] of responses.entries()) {
        if (response?.code !== 1 || !Array.isArray(response.list) ||
            response.total == null || response.list.length !== Number(response.total)) {
          throw new Error("领星未返回完整成品资料，请刷新预览重试。");
        }
        const requested = new Set(group[slot]);
        for (const product of response.list) {
          const id = String(product.id);
          if (!requested.has(id)) continue;
          const type = finishedProductType(product);
          details.set(id, {
            type,
            sku: product.sku,
            name: product.product_name || product.sku,
            image: product.pic_url,
            unit: product.unit || "",
            skuOwners: ownerNames(product.permission_user_info),
            parentIds: (Array.isArray(product.comboProducts) ? product.comboProducts : []).filter(parent =>
              Number(parent.is_combo) === 1 && Number(parent.is_bundled) !== 1
            ).map(parent => String(parent.parent_product_id)),
            bomSize: product.sonProducts?.length,
            components: type === "combo" && Array.isArray(product.sonProducts)
              ? product.sonProducts.filter(component => component?.sku || component?.product_name)
                .map(component => ({
                  id: String(component.id ?? ""),
                  sku: component.sku,
                  name: component.product_name,
                  quantity: component.quantity,
                  image: component.pic_url,
                  type: Number(component.is_bundled) === 1 ? "捆绑产品"
                    : { 1: "普通产品", 2: "组合产品" }[component.product_type] || "—"
                }))
              : []
          });
        }
      }
    }
    return details;
  }

  async function readStock(state, vm, signature, filters, positiveOnly = false) {
    const items = [];
    let offset = 0;
    let total;
    let previousQuantity = Infinity;

    do {
      const response = await vm.$post("/api/storage/lists", {
        ...filters,
        sid_list: filters.sid_list,
        is_sku_merge_show: 0,
        is_hide_zero_stock: 0,
        inventoryOwnership: filters.inventoryOwnership === "" ? -1 : filters.inventoryOwnership,
        sort_field: "good_num",
        sort_type: "desc",
        length: requestSize,
        offset,
        has_statistic: false
      }, {}, null, null, "sf-ship-ready-preview");

      if (!assertCurrent(state, vm, signature)) return;
      const rows = response?.data?.list;
      const rowCount = Number(response?.data?.total);
      if (response?.code !== 1 || !Array.isArray(rows) || response.data.total == null ||
          !Number.isSafeInteger(rowCount) || rowCount < 0) {
        throw new Error("领星未返回完整库存数据，请刷新预览重试。");
      }
      if ((total !== undefined && total !== rowCount) || (!rows.length && offset < rowCount)) {
        throw new Error("查询期间库存列表发生变化，请刷新预览。");
      }
      total = rowCount;
      for (const row of rows) {
        const quantity = Number(row.good_num);
        if (row.good_num == null || row.good_num === "" || !Number.isFinite(quantity) || quantity > previousQuantity) {
          throw new Error("领星可用量数据或排序异常，请刷新预览。");
        }
        previousQuantity = quantity;
        if (row.sku && Number(row.is_aux) !== 1 && (quantity > 0 || Number(row.is_combo) === 1)) {
          items.push(product(row));
        }
      }
      offset += rows.length;
      state.progress = "已检查 " + number.format(offset) + " / " + number.format(total) + " 条库存记录…";
      render(state);
    } while (offset < total && (!positiveOnly || previousQuantity > 0));
    return items;
  }

  function assemblyPools(materials, details) {
    const pools = new Map();
    const seen = new Set();
    for (const material of materials) {
      const parents = details.get(material.productId)?.parentIds;
      if (!parents?.length || material.quantity <= 0) continue;
      const country = !material.storeId || material.storeId === "0" ? material.countryId : "";
      const key = JSON.stringify([material.warehouseId, material.storeId, country]);
      const row = JSON.stringify([key, material.productId, material.stockRowId]);
      if (material.stockRowId && seen.has(row)) continue;
      seen.add(row);
      if (!pools.has(key)) pools.set(key, { material, quantities: new Map(), parents: new Set() });
      const pool = pools.get(key);
      pool.quantities.set(material.productId, (pool.quantities.get(material.productId) || 0) + material.quantity);
      for (const id of parents) pool.parents.add(id);
    }
    return pools;
  }

  function buildableSets(detail, quantities) {
    if (!detail.components.length || detail.components.length !== detail.bomSize) return 0;
    const recipe = new Map();
    for (const part of detail.components) {
      const n = Number(part.quantity);
      if (!part.id || !Number.isFinite(n) || n <= 0) return 0;
      recipe.set(part.id, (recipe.get(part.id) || 0) + n);
    }
    return Math.min(...Array.from(recipe, ([id, n]) => Math.floor((quantities.get(id) || 0) / n)));
  }

  // Apply store/warehouse restrictions to components, and product restrictions to the parent.
  function parentCatalogFilters(filters) {
    const result = {};
    if (filters.product_type_list && !String(filters.product_type_list).split(",").includes("2")) return null;
    if (filters.principal_list) return null; // Listing owner is a stock/listing filter, not a catalog owner.
    const searches = JSON.parse(filters.senior_search_list || "[]");
    const fields = searches.map(search => search.search_field);
    if (filters.search_value) fields.push(filters.search_field);
    if (fields.some(field => !["sku", "product_name"].includes(field))) return null;
    if (searches.length) result.senior_search_list = filters.senior_search_list;
    if (filters.search_value) Object.assign(result, { search_field: filters.search_field, search_value: filters.search_value });
    for (const [key, field] of [["cid_list", "cid"], ["bid_list", "bid"], ["gtag_ids", "gtag_ids"]]) {
      if (filters[key]) result[field] = filters[key];
    }
    if (filters.permission_uid_list) result.permission_uid = String(filters.permission_uid_list).split(",");
    if (filters.product_status) result.status = String(filters.product_status).split(",");
    if (filters.product_attribute?.length) result.attribute = filters.product_attribute;
    return result;
  }

  function normalizePendingPlanRow(row, batch) {
    if (!row || Number(row.status) !== 5 || Number(row.lock_status) !== 1 || Number(row.is_relate_list) === 1) return null;
    const quantity = stockNumber(row.shipment_plan_quantity);
    const sku = String(row.sku ?? "").trim();
    const warehouseId = String(row.wid ?? "").trim();
    if (!sku || !warehouseId || !Number.isFinite(quantity) || quantity <= 0) return null;
    return {
      ispId: String(row.isp_id ?? ""),
      orderSn: String(row.order_sn ?? ""),
      batchSeq: String(row.seq || batch?.seq || ""),
      warehouseId,
      storeId: String(row.sid || "0"),
      productId: String(row.product_id ?? ""),
      sku,
      msku: String(row.msku ?? ""),
      fnsku: String(row.fnsku ?? ""),
      isCombo: Number(row.is_combo) === 1,
      quantity,
      createUser: String(row.create_user || batch?.create_user || "")
    };
  }

  function parseIdSet(value) {
    return new Set(String(value ?? "").split(",").map(part => part.trim()).filter(Boolean));
  }

  function filterScopedPendingPlans(pendingPlans, selectedWids, selectedStores) {
    const widSet = selectedWids instanceof Set ? selectedWids : parseIdSet(selectedWids);
    const storeSet = selectedStores instanceof Set ? selectedStores : parseIdSet(selectedStores);
    return (pendingPlans || []).filter(plan => (
      (!widSet.size || widSet.has(plan.warehouseId)) &&
      (!storeSet.size || storeSet.has(plan.storeId))
    ));
  }

  function planMatchesStockBinding(row, plan) {
    const fnskus = (row.fnsku || row.inventoryFnsku || "").split("、").filter(Boolean);
    const mskus = (row.msku || "").split("、").filter(Boolean);
    const fnskuOk = !fnskus.length || (plan.fnsku && fnskus.includes(plan.fnsku));
    const mskuOk = !mskus.length || (plan.msku && mskus.includes(plan.msku));
    return fnskuOk && mskuOk;
  }

  function stockHasBinding(row) {
    return Boolean((row.fnsku || row.inventoryFnsku || "").trim() || (row.msku || "").trim());
  }

  function recordBatchQuantity(batchesMap, batchSeq, quantity) {
    const key = batchSeq || "待处理计划";
    batchesMap.set(key, (batchesMap.get(key) || 0) + quantity);
  }

  function serializeBatches(batchesMap) {
    return Array.from(batchesMap.entries(), ([seq, quantity]) => ({ seq, quantity }));
  }

  function formatBatchSummary(batches) {
    if (!batches?.length) return { short: "", full: "" };
    const full = batches.map(({ seq, quantity }) => seq + "（" + number.format(quantity) + "）").join("、");
    const short = batches.length === 1 ? batches[0].seq : batches[0].seq + " 等 " + batches.length + " 批";
    return { short, full };
  }

  function warehouseBuildableSetsMap(materials, details) {
    const byWarehouse = new Map();
    const seen = new Set();
    for (const material of materials) {
      if (material.quantity <= 0) continue;
      const parents = details.get(material.productId)?.parentIds;
      if (!parents?.length) continue;
      const rowKey = JSON.stringify([material.warehouseId, material.productId, material.stockRowId]);
      if (material.stockRowId && seen.has(rowKey)) continue;
      seen.add(rowKey);
      if (!byWarehouse.has(material.warehouseId)) {
        byWarehouse.set(material.warehouseId, { quantities: new Map(), parents: new Set() });
      }
      const pool = byWarehouse.get(material.warehouseId);
      pool.quantities.set(material.productId, (pool.quantities.get(material.productId) || 0) + material.quantity);
      for (const id of parents) pool.parents.add(id);
    }
    const sets = new Map();
    for (const [warehouseId, { quantities, parents }] of byWarehouse) {
      for (const id of parents) {
        const definition = details.get(id);
        if (definition?.type !== "combo") continue;
        sets.set(warehouseId + "/" + id, buildableSets(definition, quantities));
      }
    }
    return sets;
  }

  function buildResultsFromStock({ items, materialStock, details, parentDetails, limits, rawLimits, amazonStores, parentFilters, planMetaBySku, componentReserveBySku }) {
    const materials = materialStock.filter(item => item.quantity > 0);
    const pools = parentFilters ? assemblyPools(materials, details) : new Map();
    const derived = [];
    const nativeSets = new Map(items.filter(item => item.combo).map(item => [stockOwnerKey(item), 0]));
    const activeParentDetails = parentDetails || details;
    for (const { material, quantities, parents: ids } of pools.values()) {
      for (const id of ids) {
        const definition = activeParentDetails.get(id);
        if (definition?.type !== "combo") continue;
        const sets = buildableSets(definition, quantities);
        const key = stockOwnerKey({ warehouseId: material.warehouseId, storeId: material.storeId, productId: id });
        if (nativeSets.has(key)) {
          nativeSets.set(key, nativeSets.get(key) + sets);
        } else if (sets > 0) {
          derived.push({ ...material, ...definition, productId: id, quantity: 0, combo: true,
            inventoryFnsku: "", fnsku: "", msku: "", stockRowId: "", fromComponents: true, componentSets: sets });
        }
      }
    }
    const candidates = [...items, ...derived];
    const eligible = candidates.filter(item => item.quantity > 0 || limits.get(capacityKey(item)) > 0);
    const stockRows = [];
    let unclassified = 0;
    for (const item of eligible) {
      const detail = details.get(item.productId) || activeParentDetails.get(item.productId);
      const type = detail?.type;
      const capKey = capacityKey(item);
      const warehouseLimit = type === "combo" ? limits.get(capKey) : undefined;
      const rawWarehouseLimit = type === "combo" ? (rawLimits ? rawLimits.get(capKey) : warehouseLimit) : undefined;
      const capacity = item.fromComponents
        ? (warehouseLimit === undefined ? undefined : Math.min(item.componentSets, warehouseLimit))
        : warehouseLimit;
      if (type && type !== "material" && (item.quantity > 0 || capacity > 0)) {
        stockRows.push({
          ...detail, ...item, type, warehouseLimit, rawWarehouseLimit, capacity,
          rawQuantity: item.rawQuantity ?? item.quantity,
          componentSets: item.fromComponents ? item.componentSets : nativeSets.get(stockOwnerKey(item))
        });
      }
      if (type === undefined) unclassified++;
    }
    const grouped = groupStockBySku(stockRows).sort((a, b) => b.quantity - a.quantity || (b.capacity ?? 0) - (a.capacity ?? 0));
    for (const item of grouped) {
      item.rawQuantity = item.sources.reduce((sum, source) => sum + (source.rawQuantity ?? source.quantity), 0);
      item.planSources = contributingSources(item, amazonStores);
      const directMeta = planMetaBySku?.get(item.sku);
      const sharedMeta = componentReserveBySku?.get(item.sku);
      if (directMeta || sharedMeta) {
        item.pendingPlan = {
          quantity: directMeta?.quantity || 0,
          finishedDeducted: directMeta?.finishedDeducted || 0,
          assemblyDeducted: directMeta?.assemblyDeducted || 0,
          batches: directMeta ? serializeBatches(directMeta.batches) : [],
          sharedComponentBatches: sharedMeta ? serializeBatches(sharedMeta.batches) : [],
          componentReserved: Boolean(sharedMeta && (!directMeta || item.warehouses.some(w =>
            w.rawWarehouseLimit !== undefined && w.warehouseLimit !== undefined &&
            w.rawWarehouseLimit - w.warehouseLimit > (directMeta?.assemblyDeducted || 0)
          )))
        };
      }
    }
    return { results: grouped, unclassified };
  }

  function buildPreviewDataset({
    items, materialStock, details, parentDetails, limits, amazonStores, parentFilters,
    pendingPlans, selectedWids, selectedStores
  }) {
    const scopedPlans = filterScopedPendingPlans(pendingPlans, selectedWids, selectedStores);
    const planMetaBySku = new Map();
    const batchSet = new Set();
    for (const plan of scopedPlans) {
      if (plan.batchSeq) batchSet.add(plan.batchSeq);
      if (!planMetaBySku.has(plan.sku)) {
        planMetaBySku.set(plan.sku, { quantity: 0, finishedDeducted: 0, assemblyDeducted: 0, batches: new Map() });
      }
      const meta = planMetaBySku.get(plan.sku);
      meta.quantity += plan.quantity;
      recordBatchQuantity(meta.batches, plan.batchSeq, plan.quantity);
    }

    const rawBuilt = buildResultsFromStock({
      items, materialStock, details, parentDetails, limits, rawLimits: limits, amazonStores, parentFilters,
      planMetaBySku, componentReserveBySku: null
    });

    if (!scopedPlans.length) {
      return {
        rawResults: rawBuilt.results,
        deductedResults: rawBuilt.results,
        unclassified: rawBuilt.unclassified,
        hiddenByPlansCount: 0,
        appliedPlanCount: 0,
        appliedBatchCount: 0,
        reservedComponentsBySku: new Map(),
        reservedComponentsById: new Map()
      };
    }

    const clonedItems = items.map(item => ({ ...item, rawQuantity: item.quantity }));
    const clonedMaterials = materialStock.map(item => ({ ...item, rawQuantity: item.quantity }));
    const rawWhSets = warehouseBuildableSetsMap(clonedMaterials, details);

    const directComboDemand = new Map();
    const reservedComponentsBySku = new Map();
    const reservedComponentsById = new Map();

    const deductFromMatchingMaterialRow = (sourceRow, amount) => {
      if (amount <= 0) return;
      let left = amount;
      for (const mat of clonedMaterials) {
        if (left <= 0 || mat.quantity <= 0) continue;
        const matched = sourceRow.stockRowId && mat.stockRowId
          ? mat.stockRowId === sourceRow.stockRowId && mat.warehouseId === sourceRow.warehouseId
          : mat.warehouseId === sourceRow.warehouseId && mat.productId === sourceRow.productId &&
            (mat.storeId || "0") === (sourceRow.storeId || "0") &&
            (mat.inventoryFnsku || "") === (sourceRow.inventoryFnsku || "");
        if (!matched) continue;
        const take = Math.min(mat.quantity, left);
        mat.quantity -= take;
        left -= take;
      }
    };

    const pickFinishedCandidates = (plan) => {
      const tier1 = [];
      const tier2 = [];
      const tier3 = [];
      for (const row of clonedItems) {
        if (row.warehouseId !== plan.warehouseId || row.sku !== plan.sku || row.quantity <= 0) continue;
        const rowStore = row.storeId || "0";
        const bound = stockHasBinding(row);
        if (rowStore === plan.storeId && plan.storeId !== "0") {
          if (bound && planMatchesStockBinding(row, plan)) tier1.push(row);
          else if (!bound) tier2.push(row);
        } else if (rowStore === "0") {
          if (!bound || planMatchesStockBinding(row, plan)) tier3.push(row);
        }
      }
      return [...tier1, ...tier2, ...tier3];
    };

    const deductComponentStock = (warehouseId, storeId, partId, need) => {
      let left = need;
      const storeRows = [];
      const publicRows = [];
      for (const mat of clonedMaterials) {
        if (mat.warehouseId !== warehouseId || mat.productId !== partId || mat.quantity <= 0) continue;
        const matStore = mat.storeId || "0";
        if (matStore === storeId && storeId !== "0") storeRows.push(mat);
        else if (matStore === "0") publicRows.push(mat);
      }
      for (const mat of [...storeRows, ...publicRows]) {
        if (left <= 0) break;
        const take = Math.min(mat.quantity, left);
        mat.quantity -= take;
        left -= take;
      }
    };

    for (const plan of scopedPlans) {
      const meta = planMetaBySku.get(plan.sku);
      let remaining = plan.quantity;
      for (const row of pickFinishedCandidates(plan)) {
        if (remaining <= 0) break;
        const take = Math.min(row.quantity, remaining);
        row.quantity -= take;
        remaining -= take;
        meta.finishedDeducted += take;
        deductFromMatchingMaterialRow(row, take);
      }

      if (plan.isCombo && remaining > 0) {
        meta.assemblyDeducted += remaining;
        const capKey = plan.warehouseId + "/" + plan.productId;
        if (plan.productId) {
          directComboDemand.set(capKey, (directComboDemand.get(capKey) || 0) + remaining);
        }
        const detail = details.get(plan.productId) || parentDetails?.get(plan.productId);
        for (const part of detail?.components || []) {
          const perSet = stockNumber(part.quantity);
          if (!perSet || perSet <= 0) continue;
          const need = remaining * perSet;
          if (part.id) {
            deductComponentStock(plan.warehouseId, plan.storeId, part.id, need);
            const idKey = plan.warehouseId + "/" + part.id;
            if (!reservedComponentsById.has(idKey)) reservedComponentsById.set(idKey, { quantity: 0, batches: new Map() });
            const entry = reservedComponentsById.get(idKey);
            entry.quantity += need;
            recordBatchQuantity(entry.batches, plan.batchSeq, need);
          }
          if (part.sku) {
            const skuKey = plan.warehouseId + "/" + part.sku;
            if (!reservedComponentsBySku.has(skuKey)) reservedComponentsBySku.set(skuKey, { quantity: 0, batches: new Map() });
            const entry = reservedComponentsBySku.get(skuKey);
            entry.quantity += need;
            recordBatchQuantity(entry.batches, plan.batchSeq, need);
          }
        }
      }
    }

    const netWhSets = warehouseBuildableSetsMap(clonedMaterials, details);
    const netLimits = new Map();
    for (const [capKey, rawLimit] of limits) {
      const direct = directComboDemand.get(capKey) || 0;
      const rawObs = rawWhSets.get(capKey) || 0;
      const netObs = netWhSets.get(capKey) || 0;
      const unobserved = Math.max(0, rawLimit - rawObs);
      const byDirect = Math.max(0, rawLimit - direct);
      const byParts = Math.max(0, netObs + unobserved);
      netLimits.set(capKey, Math.min(byDirect, byParts));
    }

    const componentReserveBySku = new Map();
    for (const [capKey, rawLimit] of limits) {
      const netLimit = netLimits.get(capKey);
      if (netLimit === undefined || netLimit >= rawLimit) continue;
      const [warehouseId, productId] = capKey.split("/");
      const detail = details.get(productId) || parentDetails?.get(productId);
      if (!detail?.sku || !detail.components?.length) continue;
      const batches = new Map();
      for (const part of detail.components) {
        const res = (part.id && reservedComponentsById.get(warehouseId + "/" + part.id)) ||
          (part.sku && reservedComponentsBySku.get(warehouseId + "/" + part.sku));
        if (!res) continue;
        for (const [seq, qty] of res.batches) recordBatchQuantity(batches, seq, qty);
      }
      if (batches.size) {
        if (!componentReserveBySku.has(detail.sku)) componentReserveBySku.set(detail.sku, { batches: new Map() });
        const target = componentReserveBySku.get(detail.sku);
        for (const [seq, qty] of batches) recordBatchQuantity(target.batches, seq, qty);
      }
    }

    const deductedBuilt = buildResultsFromStock({
      items: clonedItems, materialStock: clonedMaterials, details, parentDetails,
      limits: netLimits, rawLimits: limits, amazonStores, parentFilters,
      planMetaBySku, componentReserveBySku
    });

    const rawQuantityBySku = new Map(rawBuilt.results.map(item => [item.sku, item.quantity]));
    for (const item of deductedBuilt.results) {
      if (rawQuantityBySku.has(item.sku)) item.rawQuantity = rawQuantityBySku.get(item.sku);
    }

    const remainingSkus = new Set(deductedBuilt.results.map(item => item.sku));
    const hiddenByPlansCount = rawBuilt.results.filter(item => !remainingSkus.has(item.sku)).length;

    return {
      rawResults: rawBuilt.results,
      deductedResults: deductedBuilt.results,
      unclassified: rawBuilt.unclassified,
      hiddenByPlansCount,
      appliedPlanCount: scopedPlans.length,
      appliedBatchCount: batchSet.size,
      reservedComponentsBySku,
      reservedComponentsById
    };
  }

  async function loadPendingPlans(state, vm, signature, widList) {
    state.progress = "正在核对待处理 FBA 发货计划…";
    render(state);
    const baseParams = {
      receive_warehouse_type: "1",
      status: "5",
      wids: String(widList),
      search_field_time: "gmt_create",
      start_date: "",
      end_date: ""
    };
    const batches = [];
    let offset = 0;
    let total;
    do {
      const response = await vm.$post("/api/fba_plan/planGroupListV2", {
        ...baseParams,
        offset,
        length: pendingPlanBatchSize
      }, {}, null, null, "sf-ship-ready-pending-plans");
      if (!assertCurrent(state, vm, signature)) return;
      const pageList = response?.data?.plan_list;
      const rowCount = Number(response?.data?.total);
      if (response?.code !== 1 || !Array.isArray(pageList) || response.data.total == null ||
          !Number.isSafeInteger(rowCount) || rowCount < 0) {
        throw new Error("领星未返回完整待处理发货计划列表。");
      }
      if ((total !== undefined && total !== rowCount) || (!pageList.length && offset < rowCount)) {
        throw new Error("查询期间待处理发货计划列表发生变化。");
      }
      total = rowCount;
      batches.push(...pageList);
      offset += pageList.length;
    } while (offset < total);

    const toExpand = batches.filter(batch => {
      const previewLen = Array.isArray(batch.list) ? batch.list.length : 0;
      const expected = Number(batch.item_total_count ?? previewLen);
      return Number.isFinite(expected) && previewLen < expected;
    });

    const expandedMap = new Map();
    for (let i = 0; i < toExpand.length; i += pendingPlanExpandConcurrency) {
      const chunk = toExpand.slice(i, i + pendingPlanExpandConcurrency);
      const responses = await Promise.all(chunk.map((batch, slot) => vm.$post("/api/fba_plan/getPlanGroupProducts", {
        ...baseParams,
        ...(batch.ispg_id ? { ispg_id: batch.ispg_id } : { seq: batch.seq })
      }, {}, null, null, "sf-ship-ready-pending-plan-items-" + slot)));
      if (!assertCurrent(state, vm, signature)) return;
      for (const [slot, response] of responses.entries()) {
        const batch = chunk[slot];
        const rows = response?.data?.list;
        const expected = Number(response?.data?.item_total_count ?? batch.item_total_count ?? 0);
        if (response?.code !== 1 || !Array.isArray(rows) || (Number.isFinite(expected) && rows.length < expected)) {
          throw new Error("领星未返回完整发货计划明细。");
        }
        expandedMap.set(batch, rows);
      }
    }

    const seen = new Set();
    const plans = [];
    for (const batch of batches) {
      const rows = expandedMap.get(batch) ?? (Array.isArray(batch.list) ? batch.list : []);
      for (const row of rows) {
        const normalized = normalizePendingPlanRow(row, batch);
        if (!normalized) continue;
        const dedupeKey = normalized.ispId || normalized.orderSn ||
          JSON.stringify([normalized.batchSeq, normalized.warehouseId, normalized.storeId, normalized.sku, normalized.msku, normalized.fnsku, normalized.quantity]);
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        plans.push(normalized);
      }
    }
    return plans;
  }

  function applyActiveView(state) {
    if (!state || !state.rawResults) return;
    const useDeducted = state.deductPlans.checked && !state.pendingPlansError;
    const nextResults = useDeducted ? state.deductedResults : state.rawResults;
    const selectedSkus = new Set(Array.from(state.selected, item => item.sku));
    state.selected.clear();
    for (const item of nextResults) {
      if (selectedSkus.has(item.sku) && isSelectable(item)) state.selected.add(item);
    }
    state.results = nextResults;
    state.page = 1;
    refreshOwnerOptions(state);
    render(state);
    state.contents.scrollTop = 0;
  }

  async function load(state) {
    if (state !== view || state.refresh.disabled) return;
    state.results = undefined;
    state.rawResults = undefined;
    state.deductedResults = undefined;
    state.error = undefined;
    state.unclassified = 0;
    state.missingLimits = 0;
    state.pendingPlansError = false;
    state.hiddenByPlansCount = 0;
    state.appliedPlanCount = 0;
    state.appliedBatchCount = 0;
    state.reservedComponentsBySku = new Map();
    state.reservedComponentsById = new Map();
    state.selected.clear();
    state.componentStocks = new Map();
    state.page = 1;
    state.contents.scrollTop = 0;
    state.refresh.disabled = true;
    state.refresh.setAttribute("aria-busy", "true");
    state.scope.textContent = "领星仓库库存 · 当前筛选";
    state.progress = "正在查询可用库存…";
    render(state);

    try {
      const vm = state.warehouse.__vue__;
      if (vm?.$options?.name !== "WarehouseStock" || typeof vm.$post !== "function" || !vm.filterParams) {
        throw new Error("暂时无法读取领星库存。请刷新库存明细页面后重试。");
      }
      if (vm.loading) throw new Error("领星库存仍在加载，请稍后刷新预览。");
      const filters = appliedFilters(vm);
      const signature = JSON.stringify(filters);
      updateShopOptions(state.shop, vm, state.shop.value, filters.sid_list);
      const selectedStores = state.shop.selectedOptions[0]?.dataset.sids || filters.sid_list;
      state.amazonStores = new Set((vm.sellerComputed ?? [])
        .filter(platform => String(platform.platform_code) === "10001")
        .flatMap(platform => platform.stores ?? [])
        .filter(shop => !shop.disabled).map(shop => String(shop.store_id)));
      if (!filters.wid_list) throw new Error("请关闭预览，在领星选择实际发货仓后再打开。");
      const warehouse = state.warehouse.querySelector(warehouseSelector);
      const warehouseNames = Array.from(warehouse?.querySelectorAll(".tag-normal") ?? [], tag => tag.textContent.trim());
      if (warehouse?.title) {
        state.scope.textContent = warehouse.title + " · 领星当前筛选";
      } else if (warehouseNames.length) {
        state.scope.textContent = warehouseNames.join("、") + " · 领星当前筛选";
      }
      const scoped = { ...filters, sid_list: selectedStores };
      const items = await readStock(state, vm, signature, scoped);
      if (!items) return;
      const parentFilters = parentCatalogFilters(scoped);
      const hasProductFilters = parentFilters && (Object.keys(parentFilters).length || scoped.product_type_list);
      const materialStock = hasProductFilters ? await readStock(state, vm, signature, {
        wid_list: scoped.wid_list, sid_list: selectedStores, inventoryOwnership: scoped.inventoryOwnership,
        mid_list: scoped.mid_list, country_code_list: scoped.country_code_list
      }, true) : items;
      if (!materialStock) return;
      const materials = materialStock.filter(item => item.quantity > 0);
      const details = await loadProductDetails(state, vm, signature, materials.map(item => item.productId));
      if (!details || !assertCurrent(state, vm, signature)) return;
      const pools = parentFilters ? assemblyPools(materials, details) : new Map();
      const parents = [...pools.values()].flatMap(pool => [...pool.parents]);
      const parentDetails = await loadProductDetails(state, vm, signature, parents,
        hasProductFilters ? new Map() : details, parentFilters || {});
      if (!parentDetails || !assertCurrent(state, vm, signature)) return;
      const derived = [];
      const nativeSets = new Map(items.filter(item => item.combo).map(item => [stockOwnerKey(item), 0]));
      for (const { material, quantities, parents: ids } of pools.values()) {
        for (const id of ids) {
          const definition = parentDetails.get(id);
          if (definition?.type !== "combo") continue;
          const sets = buildableSets(definition, quantities);
          const key = stockOwnerKey({ warehouseId: material.warehouseId, storeId: material.storeId, productId: id });
          if (nativeSets.has(key)) {
            nativeSets.set(key, nativeSets.get(key) + sets);
          } else if (sets > 0) {
            derived.push({ ...material, ...definition, productId: id, quantity: 0, combo: true,
              inventoryFnsku: "", fnsku: "", msku: "", stockRowId: "", fromComponents: true, componentSets: sets });
            details.set(id, definition);
          }
        }
      }
      const candidates = [...items, ...derived];
      const limits = await loadProcessingLimits(state, vm, signature, candidates);
      if (!limits || !assertCurrent(state, vm, signature)) return;
      const eligible = candidates.filter(item => item.quantity > 0 || limits.get(capacityKey(item)) > 0);
      if (!await loadProductDetails(state, vm, signature, eligible.map(item => item.productId), details) ||
          !assertCurrent(state, vm, signature)) return;

      let pendingPlans = [];
      try {
        const fetched = await loadPendingPlans(state, vm, signature, scoped.wid_list);
        if (!fetched) return;
        pendingPlans = fetched;
      } catch {
        if (!assertCurrent(state, vm, signature)) return;
        state.pendingPlansError = true;
      }

      if (pendingPlans.length) {
        const scopedPlans = filterScopedPendingPlans(pendingPlans, scoped.wid_list, selectedStores);
        const comboPlanProductIds = scopedPlans.filter(plan => plan.isCombo && plan.productId).map(plan => plan.productId);
        if (comboPlanProductIds.length) {
          try {
            const loaded = await loadProductDetails(state, vm, signature, comboPlanProductIds, details);
            if (!loaded || !assertCurrent(state, vm, signature)) return;
          } catch {
            if (!assertCurrent(state, vm, signature)) return;
            state.pendingPlansError = true;
            pendingPlans = [];
          }
        }
      }

      const dataset = buildPreviewDataset({
        items, materialStock, details, parentDetails, limits, amazonStores: state.amazonStores, parentFilters,
        pendingPlans: state.pendingPlansError ? [] : pendingPlans,
        selectedWids: scoped.wid_list,
        selectedStores
      });
      state.rawResults = dataset.rawResults;
      state.deductedResults = dataset.deductedResults;
      state.unclassified = dataset.unclassified;
      state.hiddenByPlansCount = dataset.hiddenByPlansCount;
      state.appliedPlanCount = dataset.appliedPlanCount;
      state.appliedBatchCount = dataset.appliedBatchCount;
      state.reservedComponentsBySku = dataset.reservedComponentsBySku;
      state.reservedComponentsById = dataset.reservedComponentsById;
      state.results = state.deductPlans.checked && !state.pendingPlansError ? dataset.deductedResults : dataset.rawResults;
      refreshOwnerOptions(state);
    } catch (error) {
      if (view !== state) return;
      state.error = error instanceof Error && /^(领星|查询|暂时|请)/.test(error.message)
        ? error.message
        : "读取库存失败，请刷新预览重试。";
    } finally {
      if (view === state) {
        state.refresh.disabled = false;
        state.refresh.removeAttribute("aria-busy");
        render(state);
      }
    }
  }

  function productIdentity(imageUrl, name, sku) {
    const identity = element("div", undefined, "identity");
    const thumbnail = element("div", undefined, "thumbnail");
    if (typeof imageUrl === "string" && /^https:\/\/image\.distributetop\.com\//i.test(imageUrl)) {
      const image = element("img");
      image.src = imageUrl;
      image.alt = "";
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      image.addEventListener("error", () => image.remove(), { once: true });
      thumbnail.append(image);
    }
    const description = element("div");
    description.append(element("strong", name || "—"), element("span", sku || "—", "sku"));
    identity.append(thumbnail, description);
    return identity;
  }

  function warehouseComponentStock(vm, requests, item) {
    const { warehouseId, productId } = item;
    if (!/^[1-9]\d*$/.test(warehouseId) || !/^[1-9]\d*$/.test(productId)) {
      return Promise.reject(new Error("库存行缺少仓库或产品标识"));
    }
    const key = warehouseId + "-" + productId;
    if (!requests.has(key)) {
      const request = vm.$post("/api/module/inventoryLog/InventoryDetail/getStorageCombData", {
        wid: warehouseId,
        product_id: productId
      }, {}, null, null, "sf-ship-ready-component-" + key).then(response => {
        if (response?.code !== 1 || !Array.isArray(response.data?.list)) {
          throw new Error("领星未返回组件库存");
        }
        return response.data;
      }).catch(error => {
        requests.delete(key);
        throw error;
      });
      requests.set(key, request);
    }
    return requests.get(key);
  }

  function stockNumber(value) {
    if (value == null || String(value).trim() === "") return undefined;
    const quantity = Number(value);
    return Number.isFinite(quantity) ? quantity : undefined;
  }

  function receiptButton(state, item) {
    const node = button(number.format(item.quantity), () => openReceipts(state, item), "receipt-trigger");
    node.setAttribute("aria-label", "查看 " + item.sku + " 入库明细，可用量 " + number.format(item.quantity));
    return node;
  }

  function processingReceiptButton(state, item, quantity) {
    const node = button(number.format(quantity), () => openReceipts(state, item, quantity), "receipt-trigger");
    node.setAttribute("aria-label", "查看 " + item.warehouse + " " + item.sku + " 的加工量关联单据，" + number.format(quantity) + " 套");
    return node;
  }

  function batchMatchesStock(row, item) {
    if (row.sku !== item.sku || String(row.wh_id) !== item.warehouseId ||
        (item.productId && row.product_id != null && String(row.product_id) !== item.productId)) return false;
    if (item.allOwners) return true;
    const ownerId = value => String(value ?? "").replace(/^0$/, "");
    return ownerId(row.store_id) === ownerId(item.storeId) &&
      String(row.fnsku ?? "") === item.inventoryFnsku &&
      (!ownerId(item.countryId) || ownerId(row.country_id) === ownerId(item.countryId));
  }

  async function readBatchPages(vm, params, isCurrent, visit) {
    const requestKey = "sf-ship-ready-receipts-" + ++receiptQuery;
    let offset = 0;
    let total;
    do {
      const result = await vm.$post("/api/batch_detail/list", {
        ...params,
        time_filter_field: "operate_time",
        sort_field: "batch_no",
        sort_type: "desc",
        offset,
        length: 100
      }, {}, null, null, requestKey);
      if (!isCurrent()) return false;
      const rows = result?.data?.list;
      const rowCount = Number(result?.data?.total);
      if (result?.code !== 1 || !Array.isArray(rows) || result.data.total == null ||
          !Number.isSafeInteger(rowCount) || rowCount < 0) {
        throw new Error("领星未返回入库批次，请重试。");
      }
      if ((total !== undefined && rowCount !== total) || (!rows.length && offset < rowCount)) {
        throw new Error("领星批次数据有更新，请重试。");
      }
      total = rowCount;
      visit(rows);
      offset += rows.length;
    } while (offset < total);
    return true;
  }

  async function fetchReceiptBatches(state, item, includeZero, isOpen) {
    const batches = [];
    const sources = item.sources ?? [item];
    const warehouseIds = Array.from(new Set(sources.map(source => source.warehouseId)));
    const storeIds = Array.from(new Set(sources.map(source => source.storeId)));
    const complete = await readBatchPages(state.warehouse.__vue__, {
      wid_list: warehouseIds.join(","),
      sid_list: !item.allOwners && storeIds.every(id => /^[1-9]\d*$/.test(id)) ? storeIds.join(",") : undefined,
      search_field: "sku", search_value: item.sku, show_zero_stock: includeZero ? 1 : 0
    }, isOpen, rows => {
      batches.push(...rows.filter(row => (includeZero || stockNumber(row.good_num) > 0) && sources.some(source => batchMatchesStock(row, source))));
    });
    if (complete) return batches;
  }

  function receiptTable(batches, item) {
    const table = element("table");
    const heading = element("tr");
    const columns = ["入库类型", "入库单据", "关联收货单 / 采购单", "批次号", "入库时间"];
    const showOwner = item.allOwners || item.sources?.length > 1;
    const showWarehouse = item.warehouses?.length > 1;
    if (showWarehouse) columns.push("仓库");
    if (showOwner) columns.push("店铺 / FNSKU");
    columns.push("批次可用量");
    for (const title of columns) {
      const column = element("th", title);
      column.scope = "col";
      heading.append(column);
    }
    table.createTHead().append(heading);
    const body = table.createTBody();
    for (const batch of batches) {
      const row = element("tr");
      const source = element("td", batch.order_sn || "—");
      const linked = element("td");
      for (const [label, numbers, fallback] of [
        ["收货单", batch.delivery_order_sns, batch.delivery_order_sn],
        ["采购单", batch.purchase_order_sns, batch.purchase_order_sn]
      ]) {
        const values = Array.isArray(numbers) && numbers.length ? numbers : String(fallback || "").split(",");
        for (const code of new Set(values.map(value => String(value).trim()).filter(value => value && value !== "-"))) {
          linked.append(element("small", label + " " + code));
        }
      }
      if (!linked.childElementCount) linked.textContent = "—";
      row.append(element("td", batch.type_name || "—"), source, linked, element("td", batch.batch_no || "—"),
        element("td", batch.purchase_in_time || batch.batch_time || "—"));
      if (showWarehouse) row.append(element("td", batch.wh_name || "—"));
      if (showOwner) {
        const owner = element("td", batch.store_name || "—");
        if (batch.fnsku) owner.append(element("small", batch.fnsku));
        row.append(owner);
      }
      const available = stockNumber(batch.good_num);
      row.append(element("td", available === undefined ? "—" : number.format(available), "quantity"));
      body.append(row);
    }
    return table;
  }

  async function assemblyReceiptGroups(state, item, includeZero, isOpen) {
    const stock = await warehouseComponentStock(state.warehouse.__vue__, state.componentStocks, item);
    if (!isOpen()) return;
    const parts = new Map();
    for (const component of stock.list) {
      if (!component.sku) continue;
      const key = JSON.stringify([component.sku, component.productId]);
      if (!parts.has(key)) parts.set(key, {
        sku: component.sku, name: component.productName, productId: String(component.productId ?? ""),
        warehouseId: item.warehouseId, allOwners: true
      });
    }
    const groups = [];
    const components = Array.from(parts.values());
    for (let i = 0; i < components.length; i += 2) {
      const next = await Promise.all(components.slice(i, i + 2).map(async part => ({
        part, batches: await fetchReceiptBatches(state, part, includeZero, isOpen)
      })));
      if (!isOpen()) return;
      groups.push(...next);
    }
    return groups;
  }

  function openReceipts(state, item, processingQuantity) {
    if (view !== state || !item.sku || !/^[1-9]\d*$/.test(item.warehouseId)) return;
    const processing = processingQuantity !== undefined;
    const panel = element("dialog");
    panel.id = "sf-ship-ready-receipts";
    panel.setAttribute("aria-labelledby", "sf-ship-ready-receipt-title");
    const header = element("header");
    const title = element("div");
    const heading = element("h2", processing ? "加工量关联单据" : "入库明细");
    heading.id = "sf-ship-ready-receipt-title";
    const scope = processing ? [item.sku, item.warehouse, "同仓可加工 " + number.format(processingQuantity) + " 套"]
      : [item.sku, item.warehouse, item.shops, item.inventoryFnsku && "FNSKU " + item.inventoryFnsku];
    const description = scope.filter(Boolean).join(" · ");
    title.append(heading, element("p", description, "scope"));
    const done = button("关闭明细", () => panel.close());
    header.append(title, done);
    const controls = element("div", undefined, "receipt-controls");
    const check = element("input");
    check.type = "checkbox";
    check.checked = (processing ? processingQuantity : item.quantity) <= 0;
    const toggle = element("label");
    toggle.append(check, element("span", "包含零可用批次"));
    const status = element("span");
    status.setAttribute("role", "status");
    const retry = button("重试", () => void loadBatches());
    retry.hidden = true;
    controls.append(toggle, status, retry);
    const content = element("section", undefined, "receipt-results");
    content.setAttribute("aria-label", "入库批次");
    content.tabIndex = 0;
    panel.append(header, controls, content);
    panel.addEventListener("cancel", event => {
      event.preventDefault();
      event.stopPropagation();
      panel.close();
    });
    panel.addEventListener("close", () => panel.remove(), { once: true });
    dialog.append(panel);
    panel.showModal();
    done.focus();
    check.addEventListener("change", () => void loadBatches());
    const isOpen = () => view === state && panel.open && panel.isConnected;
    void loadBatches();

    async function loadBatches() {
      check.disabled = true;
      retry.hidden = true;
      status.textContent = "正在查询入库批次…";
      content.replaceChildren();
      try {
        if (processing) {
          const groups = await assemblyReceiptGroups(state, item, check.checked, isOpen);
          if (!groups || !isOpen()) return;
          const count = groups.reduce((sum, group) => sum + group.batches.length, 0);
          status.textContent = number.format(groups.length) + " 种组件 · " + number.format(count) + " 个入库批次";
          if (!groups.length) content.append(element("p", "领星当前未返回组件库存明细。", "empty"));
          for (const { part, batches } of groups) {
            content.append(element("h3", [part.name, part.sku].filter(Boolean).join(" / "), "receipt-part"));
            content.append(batches.length ? receiptTable(batches, part) : element("p", "当前范围内没有入库批次。", "empty"));
          }
          return;
        }
        const batches = await fetchReceiptBatches(state, item, check.checked, isOpen);
        if (!batches || !isOpen()) return;
        status.textContent = "共 " + number.format(batches.length) + " 个批次";
        content.append(batches.length
          ? receiptTable(batches, item)
          : element("p", "当前范围内没有入库批次。", "empty"));
      } catch (error) {
        if (!isOpen()) return;
        status.textContent = error?.message?.startsWith("领星") ? error.message : "读取入库明细失败，请重试。";
        retry.hidden = false;
      } finally {
        if (isOpen()) check.disabled = false;
      }
    }
  }

  function isSelectable(item) {
    return item.planSources.length > 0;
  }

  function selectFilteredProducts(state) {
    const { selectAll, selectableResults, selected, contents } = state;
    const checked = selectAll.checked;
    for (const item of selectableResults) {
      if (checked) selected.add(item);
      else selected.delete(item);
    }
    for (const checkbox of contents.querySelectorAll(".product-checkbox:enabled")) {
      checkbox.checked = checked;
    }
    updateSelection(state);
  }

  function updateSelection(state) {
    const { selected, selectableResults, selectAll } = state;
    const inFilter = selectableResults.filter(item => selected.has(item)).length;
    const outsideFilter = selected.size - inFilter;
    const total = selectableResults.length;
    state.selectedCount.textContent = "已选 " + number.format(selected.size) + " 个 SKU" +
      (outsideFilter ? "（筛选外 " + number.format(outsideFilter) + " 个）" : "");
    selectAll.checked = total > 0 && inFilter === total;
    selectAll.indeterminate = inFilter > 0 && inFilter < total;
    selectAll.disabled = !total || state.refresh.disabled;
    state.create.disabled = !selected.size || state.refresh.disabled;
  }

  function visibleElement(nodes, matches) {
    return Array.from(nodes).find(node => node.getClientRects().length && matches(node));
  }

  async function waitForNative(read, message) {
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      const result = read();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    throw new Error(message);
  }

  function activeShipmentPlan() {
    if (location.pathname !== planPath) return;
    return visibleElement(document.querySelectorAll(".create-shipment-plan"), node =>
      node.__vue__?.$options?.name === "CreateShipmentPlan"
    )?.__vue__;
  }

  function showInventorySelection(picker, items, reasons, added) {
    const body = picker.$el.querySelector(".el-dialog__body");
    if (!body) return;
    body.querySelector("#sf-ship-ready-plan-selection")?.remove();
    const details = element("details");
    details.id = "sf-ship-ready-plan-selection";
    const list = element("ul");
    for (const item of items) {
      const row = element("li");
      const info = element("div");
      for (const warehouse of item.warehouses) {
        const cap = warehouse.warehouseLimit > 0 ? " · 同仓最多可加工 " + number.format(warehouse.warehouseLimit) + " 套" : "";
        info.append(element("strong", warehouse.warehouse + cap));
        for (const source of item.sources.filter(source => source.warehouseId === warehouse.warehouseId)) {
          info.append(element("div", [source.shops || "待选店铺", source.fnsku && "FNSKU " + source.fnsku,
            source.fromComponents ? "按组件归属可加工 " + number.format(source.capacity) + " 套"
              : "成品可用 " + number.format(source.quantity)].filter(Boolean).join(" · ")));
        }
      }
      const reason = reasons.get(item.sku) || "请在领星核对商品";
      row.append(element("strong", item.sku), element("span", reason), info);
      list.append(row);
    }
    details.open = true;
    details.append(element("summary", "已带入 " + added + " 个 SKU，待核对 " + items.length + " 个 SKU"), list);
    body.prepend(details);
    const unwatch = picker.$watch("dialogVisible", visible => {
      if (visible) return;
      details.remove();
      unwatch();
    });
  }

  function createShipmentPlan(state) {
    if (!state || state.create.disabled) return;
    const warehouse = state.warehouse.__vue__;
    if (![true, 1, "1"].includes(warehouse.$store.state.auth?.["api/fba_shipment/createInboundShipmentPlan"])) {
      warehouse.$message.error("当前账号没有添加 FBA 发货计划的权限。");
      return;
    }
    const items = Array.from(state.selected, item => ({
      sku: item.sku,
      productId: item.productId,
      parts: item.components?.filter(part => part.sku && Number(part.quantity) > 0)
        .map(part => ({ sku: part.sku, units: Number(part.quantity) })) ?? [],
      warehouses: item.warehouses.map(({ warehouse, warehouseId, warehouseLimit }) => ({ warehouse, warehouseId, warehouseLimit })),
      sources: item.planSources.map(source => ({
        storeId: source.storeId, warehouseId: source.warehouseId, shops: source.shops, fnsku: source.fnsku,
        inventoryFnsku: source.inventoryFnsku, msku: source.msku, fromComponents: source.fromComponents,
        quantity: source.quantity, capacity: source.capacity, ownerLimit: source.ownerLimit, nativeOrigins: source.nativeOrigins
      }))
    }));
    const reservedComponents = state.deductPlans.checked && !state.pendingPlansError
      ? Object.fromEntries(Array.from(state.reservedComponentsBySku ?? [], ([key, entry]) => [key, entry.quantity]))
      : {};
    const target = warehouse.$router.resolve({ path: "/createShipmentPlan", query: { receive_warehouse_type: "1" } });
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      warehouse.$message.error("浏览器拦截了新计划窗口。请允许领星打开新标签页后重试。");
      return;
    }
    try {
      tab.sessionStorage.setItem(planSelectionKey, JSON.stringify({ items, reservedComponents, created: Date.now() }));
      tab.opener = null;
      tab.location.replace(new URL(target.href, location.origin).href);
    } catch {
      tab.close();
      warehouse.$message.error("无法将所选 SKU 带入新标签页，请重试。");
    }
  }

  async function openPlanPicker(plan) {
    const add = await waitForNative(() => visibleElement(plan.$el.querySelectorAll("button"), node =>
      !node.disabled && node.textContent.trim() === "添加商品"), "领星表单未提供「添加商品」入口。");
    add.click();
    return waitForNative(() => plan.$children.find(child =>
      child.$options?.name === "add-product" && child.dialogVisible && !child.loading && child.sellerList?.length &&
      child.$el.querySelector(".el-dialog__body")), "领星商品选择窗口未加载完成。");
  }

  function filterPicker(picker, items) {
    const sources = items.flatMap(item => item.sources);
    const ids = new Set(sources.map(source => source.storeId));
    const anyStore = sources.some(source => !source.storeId || source.storeId === "0");
    const sids = anyStore ? [] : picker.sellerList.filter(shop => ids.has(String(shop.id))).map(shop => shop.id);
    picker.searchParams = { ...picker.searchParams, sids, wid: "", search_field: "sku", search_value: "", exact_search: 1 };
    picker.seniorSearchList = [{ name: "SKU", search_field: "sku", search_value: items.map(item => item.sku).join("\n") }];
    picker.current_page = 1;
  }

  async function pickerListings(picker, items) {
    filterPicker(picker, items);
    const rows = [];
    let total;
    do {
      await picker.getTableData();
      if (!picker.dialogVisible || picker.tableError) throw new Error("商品列表读取中断，请在「添加商品」核对。");
      const count = Number(picker.total);
      if (picker.total == null || !Number.isSafeInteger(count) || count < 0 || (total !== undefined && count !== total) ||
          !Array.isArray(picker.tableData) || (!picker.tableData.length && rows.length < count)) {
        throw new Error("商品列表已变化，请重新核对所选 SKU。");
      }
      total = count;
      rows.push(...picker.tableData);
      if (rows.length < total) picker.current_page++;
    } while (rows.length < total);
    if (rows.length !== total || new Set(rows.map(row => JSON.stringify([row.sid, row.msku]))).size !== total) {
      throw new Error("商品分页结果有重复或缺失，请重新核对所选 SKU。");
    }
    return rows;
  }

  function bindingMatches(source, row) {
    const fnskus = (source.fnsku || source.inventoryFnsku || "").split("、").filter(Boolean);
    const mskus = (source.msku || "").split("、").filter(Boolean);
    return (!fnskus.length || fnskus.includes(row.fnsku)) && (!mskus.length || mskus.includes(row.msku));
  }

  function matchPlanListing(item, rows) {
    if (item.sources.some(source => !source.storeId || source.storeId === "0")) return { reason: "请确认发货店铺和 Listing" };
    if (new Set(item.sources.map(source => source.storeId)).size > 1) return { reason: "发货量来自多个店铺，请核对店铺和 Listing" };
    const candidates = rows.filter(row => {
      if (row.sku !== item.sku) return false;
      const sources = item.sources.filter(source => source.storeId === String(row.sid));
      if (!sources.length) return false;
      const bound = sources.filter(source => source.fnsku || source.inventoryFnsku || source.msku);
      return !bound.length || bound.some(source => bindingMatches(source, row));
    });
    if (candidates.length === 1 && candidates[0].fnsku) return { row: candidates[0] };
    return { reason: candidates.length > 1 ? "有多个 FBA Listing，请选择" :
      candidates.length ? "Listing 缺少 FNSKU，请核对" : "未找到匹配的 FBA Listing，请核对" };
  }

  // Each warehouse has one assembly limit per finished SKU, independent of its inventory rows.
  async function preparePlanStock(plan, items, reservedComponents = {}) {
    const pools = new Map();
    const users = new Map();
    const shared = new Map();
    for (const item of items) {
      for (const { warehouseId, warehouseLimit } of item.warehouses) {
        const key = warehouseId + "/" + item.sku;
        const recipe = new Map();
        if (warehouseLimit > 0) {
          for (const part of item.parts || []) {
            const partKey = warehouseId + "/" + part.sku;
            recipe.set(partKey, (recipe.get(partKey) || 0) + part.units);
          }
        }
        for (const resource of new Set([key, ...recipe.keys()])) users.set(resource, (users.get(resource) || 0) + 1);
        const sources = item.sources.filter(source => source.warehouseId === warehouseId).map(source => ({ ...source }));
        const ownerLimits = new Map();
        for (const source of sources) {
          if (source.ownerLimit != null && source.storeId && source.storeId !== "0") {
            const id = source.storeId || "0";
            ownerLimits.set(id, Math.max(ownerLimits.get(id) || 0, source.ownerLimit));
          }
        }
        pools.set(key, { warehouseId, productId: item.productId, recipe, capacity: warehouseLimit || 0, sources, ownerLimits });
      }
    }
    // Only shared components need an additional stock read. The preview already knows each SKU's limit.
    const cache = new Map();
    const missing = new Set();
    for (const pool of pools.values()) {
      const keys = [...pool.recipe.keys()].filter(key => users.get(key) > 1 && !shared.has(key));
      if (!keys.length) continue;
      try {
        const data = await warehouseComponentStock(plan, cache, pool);
        for (const part of data.list) {
          const key = pool.warehouseId + "/" + part.sku;
          const balance = stockNumber(part.storageGoodNum);
          if (keys.includes(key) && balance >= 0) {
            const reserved = Number(reservedComponents?.[key]) || 0;
            shared.set(key, Math.max(0, balance - reserved));
            missing.delete(key);
          }
        }
      } catch {
        // Other finished stock can still be filled when a shared component has no confirmed balance.
      }
      for (const key of keys) if (!shared.has(key)) missing.add(key);
    }
    for (const key of missing) shared.set(key, 0);
    if (missing.size) plan.$message.warning("部分共用组件库存未取得，请核对相关 SKU 的加工套数。");
    return { pools, shared, missing };
  }

  function takePlanQuantity(stock, row) {
    const key = row.wid + "/" + row.sku;
    const pool = stock.pools.get(key);
    if (!pool) return;
    const canSupply = source => (!source.storeId || source.storeId === "0" || source.storeId === String(row.sid)) &&
      bindingMatches(source, row);
    const sources = pool.sources.filter(source => canSupply(source) &&
      (!source.nativeOrigins || source.nativeOrigins.some(canSupply)));
    const balance = stock.missing.has(key) ? Infinity : (stock.shared.get(key) ?? Infinity);
    let finished = 0;
    for (const source of sources) {
      const amount = Math.min(Math.max(0, Math.floor(source.quantity)), balance - finished);
      source.quantity -= amount;
      finished += amount;
    }
    if (Number.isFinite(balance)) stock.shared.set(key, balance - finished);
    let assembly = 0;
    for (const source of sources) {
      const owner = source.storeId || "0";
      let amount = Math.min(source.capacity || 0, pool.capacity, pool.ownerLimits.get(owner) ?? Infinity);
      for (const [part, units] of pool.recipe) {
        if (stock.shared.has(part)) amount = Math.min(amount, Math.floor(stock.shared.get(part) / units));
      }
      for (const [part, units] of pool.recipe) {
        if (stock.shared.has(part)) stock.shared.set(part, stock.shared.get(part) - amount * units);
      }
      if (pool.ownerLimits.has(owner)) pool.ownerLimits.set(owner, pool.ownerLimits.get(owner) - amount);
      pool.capacity -= amount;
      if (amount) source.capacity -= amount;
      assembly += amount;
    }
    return finished + assembly;
  }

  function fillConfirmedQuantities(plan, picker, stock, items) {
    const key = row => JSON.stringify([row.sku, String(row.sid), row.msku]);
    const existing = new Set(plan.tableData.map(key));
    const skus = new Set(items.map(item => item.sku));
    const onConfirm = selected => {
      const pending = new Set(selected.filter(row => skus.has(row.sku)).map(key));
      for (const id of existing) pending.delete(id);
      if (!pending.size) return;
      let warehouseHint = false;
      const fill = () => {
        if (activeShipmentPlan() !== plan) return unwatch();
        const positions = new Map(plan.tableData.map((row, index) => [key(row), index]));
        for (const id of pending) {
          const index = positions.get(id);
          if (index === undefined) continue;
          const row = plan.tableData[index];
          if (row.shipment_plan_quantity !== "" && row.shipment_plan_quantity != null) {
            pending.delete(id);
            continue;
          }
          const quantity = takePlanQuantity(stock, row);
          if (quantity === undefined) {
            if (!warehouseHint) plan.$message.info("请选择预览中的发货仓库，以带入计划发货量。");
            warehouseHint = true;
            continue;
          }
          pending.delete(id);
          if (quantity > 0) {
            plan.$set(row, "shipment_plan_quantity", String(quantity));
            plan.handleWhbCode(row);
            plan.inputChange("planned", row, index);
          } else {
            plan.$message.warning(row.sku + " 在当前仓库和 Listing 下没有剩余可分配量，请核对数量。");
          }
        }
        if (!pending.size) unwatch();
      };
      const unwatch = plan.$watch(() => plan.tableData.map(row => row.wid), fill);
      plan.$nextTick(fill);
    };
    picker.$once("submit-addProduct", onConfirm);
    const detach = picker.$watch("dialogVisible", visible => {
      if (visible) return;
      picker.$off("submit-addProduct", onConfirm);
      detach();
    });
  }

  async function populateNewPlan(items, reservedComponents = {}) {
    let plan;
    let picker;
    let locked;
    const reasons = new Map();
    let pending = items;
    let added = 0;
    try {
      plan = await waitForNative(() => {
        const current = activeShipmentPlan();
        return current?.ruleForm && !current.shipmentPlanLoading && current;
      }, "领星 FBA 新计划表单未加载完成。");
      if (String(plan.ruleForm.receive_warehouse_type) !== "1" || plan.ruleForm.seq || plan.ruleForm.ispg_id ||
          plan.tableData.length || plan.dialogVisible_addProduct) throw new Error("当前表单已有内容，请核对后再带入商品。");
      const stock = await preparePlanStock(plan, items, reservedComponents);
      picker = await openPlanPicker(plan);
      fillConfirmedQuantities(plan, picker, stock, pending);
      locked = picker.$el;
      locked.inert = true;
      const rows = await pickerListings(picker, items);
      const matched = [];
      for (const item of items) {
        const { row, reason } = matchPlanListing(item, rows);
        if (row) matched.push(row);
        else reasons.set(item.sku, reason);
      }
      if (activeShipmentPlan() !== plan || !picker.dialogVisible || plan.tableData.length || picker.multiSelection.length) return;
      if (matched.length) {
        picker.multiSelection = matched;
        await picker.handleConfirm();
        const keys = new Set(matched.map(row => JSON.stringify([row.sku, row.sid, row.msku])));
        await waitForNative(() => activeShipmentPlan() === plan && !plan.dialogVisible_addProduct &&
          plan.tableData.filter(row => keys.has(JSON.stringify([row.sku, row.sid, row.msku]))).length === keys.size,
        "请在发货计划中核对已带入的商品行。");
        added = matched.length;
        pending = items.filter(item => reasons.has(item.sku));
        if (!pending.length) {
          plan.$message.success("已带入 " + added + " 个 SKU，请核对计划发货量。");
          return;
        }
        locked.inert = false;
        picker = await openPlanPicker(plan);
        fillConfirmedQuantities(plan, picker, stock, pending);
        locked = picker.$el;
        locked.inert = true;
      }
      if (added || picker.current_page !== 1) {
        filterPicker(picker, pending);
        await picker.getTableData();
      }
      showInventorySelection(picker, pending, reasons, added);
    } catch (error) {
      if (picker?.dialogVisible) showInventorySelection(picker, pending, reasons, added);
      const message = error?.message || "无法带入所选 SKU，请重新打开预览核对。";
      if (plan?.$message) plan.$message.error(message);
      else {
        const notice = element("p", message);
        notice.id = "sf-ship-ready-plan-error";
        notice.setAttribute("role", "alert");
        document.body.append(notice);
      }
    } finally {
      if (locked) locked.inert = false;
    }
  }

  function receivePlanSelection() {
    if (location.pathname !== planPath || new URLSearchParams(location.search).get("receive_warehouse_type") !== "1") return;
    const raw = sessionStorage.getItem(planSelectionKey);
    if (!raw) return;
    sessionStorage.removeItem(planSelectionKey);
    let request;
    try {
      request = JSON.parse(raw);
    } catch {
      return;
    }
    if (Array.isArray(request?.items) && request.items.length && Date.now() - request.created < 120000) {
      void populateNewPlan(request.items, request.reservedComponents || {});
    }
  }

  function productRows(item, index) {
    const row = element("tr");
    const details = element("td");
    const state = view;
    const selectable = isSelectable(item);
    const product = element("div", undefined, "selectable-product");
    const select = element("input", undefined, "product-checkbox");
    select.type = "checkbox";
    select.checked = state.selected.has(item);
    select.disabled = !selectable;
    select.setAttribute("aria-label", "选择 " + item.sku + " 创建发货计划");
    if (!selectable) select.title = "该库存行没有当前账号可用的 Amazon 店铺归属";
    select.addEventListener("change", () => {
      if (select.checked) state.selected.add(item);
      else state.selected.delete(item);
      updateSelection(state);
    });
    product.append(select, productIdentity(item.image, item.name, item.sku));
    details.append(product);
    const kind = element("td");
    kind.append(element("span", item.type === "combo" ? "组合成品" : "单品成品", "kind " + item.type));
    const hasCapacity = item.warehouses.some(source => source.capacity > 0);
    if (item.quantity <= 0 && hasCapacity) kind.append(element("small", "需现场加工", "needs-assembly"));
    const deducting = state.deductPlans.checked && !state.pendingPlansError;
    if (item.pendingPlan?.quantity > 0) {
      const summary = formatBatchSummary(item.pendingPlan.batches);
      const prefix = deducting ? "已扣待处理 " : "待处理计划占 ";
      const note = element("small", prefix + number.format(item.pendingPlan.quantity) + (summary.short ? " · " + summary.short : ""), "pending-plan-note");
      if (summary.full) note.title = "待处理且未锁库存的发货计划：" + summary.full;
      kind.append(note);
    } else if (deducting && item.pendingPlan?.componentReserved) {
      const summary = formatBatchSummary(item.pendingPlan.sharedComponentBatches);
      const note = element("small", "共用组件待处理已占" + (summary.short ? " · " + summary.short : ""), "pending-plan-note");
      if (summary.full) note.title = "共用组件已被待处理发货计划占用：" + summary.full;
      kind.append(note);
    }
    const shop = element("td", item.shops || (hasCapacity ? "待选店铺" : "—"));
    if (item.sources.every(source => source.fromComponents)) shop.append(element("small", "按组件归属"));
    if (item.fnsku) shop.append(element("small", "FNSKU " + item.fnsku));
    if (item.msku) shop.append(element("small", "MSKU " + item.msku));
    const qty = element("td", undefined, "quantity");
    qty.append(receiptButton(state, item));
    if (deducting && item.rawQuantity > item.quantity) {
      qty.append(element("small", "原可用 " + number.format(item.rawQuantity), "deducted-raw"));
    }
    if (item.unit) qty.append(element("small", item.unit));
    const capacity = element("td", undefined, "quantity");
    if (item.type === "combo") {
      for (const warehouse of item.warehouses) {
        const prefix = item.warehouses.length > 1 ? warehouse.warehouse + " " : "";
        const line = element("div", prefix);
        line.append(warehouse.warehouseLimit === undefined ? "—" : processingReceiptButton(state, warehouse, warehouse.warehouseLimit));
        capacity.append(line);
        if (deducting && warehouse.rawWarehouseLimit !== undefined && warehouse.rawWarehouseLimit > warehouse.warehouseLimit) {
          capacity.append(element("small", "原可加工 " + number.format(warehouse.rawWarehouseLimit), "deducted-raw"));
        }
        if (warehouse.fromComponents && warehouse.capacity < warehouse.warehouseLimit) {
          capacity.append(element("small", "按组件归属 " + number.format(warehouse.capacity) + " 套"));
        }
      }
    } else {
      capacity.textContent = "—";
    }
    capacity.title = "同一仓库、同一组合 SKU 各库存行共享最大加工量";
    row.append(details, kind, element("td", item.skuOwners.join("、") || "—"), shop, element("td", item.warehouse), qty, capacity);
    const rows = [row];
    if (item.sources.length > 1) {
      const originRow = element("tr", undefined, "stock-origins");
      originRow.id = "sf-stock-origins-" + index;
      originRow.hidden = true;
      const cell = element("td");
      cell.colSpan = row.cells.length;
      const list = element("ul");
      for (const source of item.sources) {
        const line = element("li");
        const balance = element("span", "成品可用 ");
        balance.append(receiptButton(state, source));
        line.append(element("span", source.warehouse), element("span", source.shops || "待选店铺"),
          element("span", source.fromComponents ? "按组件归属 · 可加工 " + number.format(source.capacity) + " 套" :
            source.fnsku ? "FNSKU " + source.fnsku : "无 FNSKU"),
          element("span", source.msku ? "MSKU " + source.msku : "—"), balance);
        list.append(line);
      }
      cell.append(list);
      originRow.append(cell);
      const toggle = button("库存归属（" + item.sources.length + "）", () => {
        originRow.hidden = !originRow.hidden;
        toggle.setAttribute("aria-expanded", String(!originRow.hidden));
      }, "component-toggle");
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-controls", originRow.id);
      shop.append(toggle);
      rows.push(originRow);
    }
    if (item.type === "combo") {
      item.warehouses.forEach((source, position) => {
        const suffix = item.warehouses.length > 1 ? " · " + source.warehouse : "";
        rows.push(componentRow(source, index + "-" + position, kind, row.cells.length, suffix));
      });
    }
    return rows;
  }

  function componentRow(item, index, kind, columns, suffix) {
    const state = view;
    const components = element("tr", undefined, "component-details");
    components.id = "sf-ship-ready-components-" + index;
    components.hidden = true;
    const cell = element("td");
    cell.colSpan = columns;
    const stockStatus = element("p", "", "component-status");
    stockStatus.setAttribute("role", "status");
    const componentCells = [];
    const target = element("input");
    target.type = "number";
    target.min = "1";
    target.step = "1";
    target.value = "1";
    const targetLabel = element("label", "计划组合套数", "assembly-target");
    targetLabel.append(target);
    const assemblyHeader = element("div", undefined, "assembly-header");
    assemblyHeader.append(targetLabel, stockStatus);
    const highlightShortages = () => {
      const count = target.valueAsNumber;
      for (const component of componentCells) {
        const shortage = Number.isSafeInteger(count) && count > 0 && component.capacity !== undefined &&
          component.capacity < count;
        component.member.classList.toggle("component-shortage", shortage);
        component.warning.hidden = !shortage;
      }
    };
    target.addEventListener("input", highlightShortages);
    if (item.components.length) {
      const heading = element("div", undefined, "component-heading");
      for (const label of ["组件 / SKU", "类型", "每套用量", "同仓可用量", "可组合量"]) {
        heading.append(element("span", label));
      }
      const list = element("ul", undefined, "component-list");
      list.setAttribute("aria-label", item.sku + " 的组件");
      for (const component of item.components) {
        const member = element("li");
        const perSet = stockNumber(component.quantity);
        const available = element("span", "—");
        const assemblable = element("span", "—");
        const warning = element("small", "不足", "shortage-label");
        warning.hidden = true;
        const capacity = element("span");
        capacity.append(assemblable, warning);
        member.append(productIdentity(component.image, component.name, component.sku),
          element("span", component.type), element("span", perSet > 0 ? number.format(perSet) : "—"), available, capacity);
        componentCells.push({ component, perSet, available, assemblable, member, warning });
        list.append(member);
      }
      cell.append(assemblyHeader, heading, list);
    } else {
      cell.textContent = "商品档案暂无组件明细。";
    }
    components.append(cell);
    let stockState;
    const toggle = button("展开组件" + suffix, async () => {
      components.hidden = !components.hidden;
      const label = (components.hidden ? "展开组件" : "收起组件") + suffix;
      toggle.textContent = label;
      toggle.setAttribute("aria-label", label + " " + item.sku);
      toggle.setAttribute("aria-expanded", String(!components.hidden));
      if (components.hidden || !componentCells.length || stockState) return;
      stockState = "loading";
      stockStatus.textContent = "正在查询同仓组件库存…";
      try {
        const data = await warehouseComponentStock(state.warehouse.__vue__, state.componentStocks, item);
        const byId = new Map(data.list.map(row => [String(row.productId ?? ""), row]));
        const bySku = new Map(data.list.map(row => [row.sku, row]));
        const deducting = state.deductPlans.checked && !state.pendingPlansError;
        for (const entry of componentCells) {
          const { component, perSet, available, assemblable } = entry;
          const stock = (component.id && byId.get(component.id)) || bySku.get(component.sku);
          const rawQuantity = stockNumber(stock?.storageGoodNum);
          const reserved = deducting
            ? (state.reservedComponentsById?.get(item.warehouseId + "/" + component.id) ||
               state.reservedComponentsBySku?.get(item.warehouseId + "/" + component.sku))
            : undefined;
          const reservedQty = reserved?.quantity || 0;
          const effectiveQuantity = rawQuantity === undefined ? undefined : Math.max(0, rawQuantity - reservedQty);
          const nativePerSet = stockNumber(stock?.quantity);
          if (effectiveQuantity !== undefined && component.sku) {
            available.replaceChildren(receiptButton(state, {
              sku: component.sku, productId: component.id, warehouseId: item.warehouseId,
              warehouse: item.warehouse, quantity: effectiveQuantity, allOwners: true
            }));
            if (reservedQty > 0 && rawQuantity !== undefined) {
              available.append(element("small", "原 " + number.format(rawQuantity) + " · 计划占 " + number.format(reservedQty), "deducted-raw"));
            }
          } else {
            available.textContent = effectiveQuantity === undefined ? "—" : number.format(effectiveQuantity);
          }
          if (effectiveQuantity !== undefined && perSet > 0 && nativePerSet === perSet) {
            entry.capacity = Math.max(0, Math.floor(effectiveQuantity / perSet));
            assemblable.textContent = number.format(entry.capacity);
          }
        }
        highlightShortages();
        const total = stockNumber(data.idealProcessingQuantity);
        const effectiveTotal = deducting && item.warehouseLimit !== undefined ? item.warehouseLimit : total;
        stockStatus.replaceChildren("同仓整套可组合量 ");
        if (effectiveTotal === undefined) stockStatus.append("—");
        else stockStatus.append(processingReceiptButton(state, item, effectiveTotal), " 套");
        if (deducting && total !== undefined && effectiveTotal !== undefined && total > effectiveTotal) {
          stockStatus.append("（原 " + number.format(total) + " 套）");
        }
        stockState = "loaded";
      } catch {
        stockState = undefined;
        stockStatus.textContent = "组件库存读取失败，收起后可重新展开查询。";
      }
    }, "component-toggle");
    toggle.setAttribute("aria-label", "展开组件" + suffix + " " + item.sku);
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", components.id);
    kind.append(toggle);
    return components;
  }

  function render(state) {
    const { query, type, shop, status, deductPlans, contents, pagination, results } = state;
    query.disabled = !results;
    type.disabled = !results;
    state.clearType.hidden = !type.value;
    state.clearType.disabled = !results;
    shop.disabled = state.refresh.disabled || shop.options.length < 2;
    deductPlans.disabled = !results || Boolean(state.pendingPlansError);
    state.ownerToggle.disabled = !results;
    state.clearOwners.disabled = !state.owners.size;
    const ownerLabels = Array.from(state.owners, name => name || "未设置负责人");
    state.ownerToggle.title = ownerLabels.join("、") || "全部 ERP SKU 负责人";
    const needle = query.value.trim().toLowerCase();
    const matching = results?.filter(item => (
      (!type.value || item.type === type.value) &&
      (!state.owners.size || (item.skuOwners.length ? item.skuOwners : [""]).some(name => state.owners.has(name))) &&
      [item.sku, item.name, item.shops, item.fnsku, item.msku].some(value => value.toLowerCase().includes(needle))
    )) ?? [];
    state.selectableResults = matching.filter(isSelectable);
    updateSelection(state);
    contents.replaceChildren();
    pagination.hidden = true;
    if (!results) {
      status.textContent = state.error || state.progress;
      status.classList.toggle("error", Boolean(state.error));
      return;
    }
    status.classList.remove("error");
    const pages = Math.max(1, Math.ceil(matching.length / displaySize));
    state.page = Math.min(pages, Math.max(1, state.page));
    status.textContent = "符合 " + number.format(matching.length) + " 个成品 SKU";
    if (ownerLabels.length) status.textContent += " · 负责人 " + ownerLabels.join("、");
    if (state.pendingPlansError) {
      status.textContent += " · 待处理发货计划暂未取得（当前未扣减），可刷新重试";
    } else if (state.appliedPlanCount > 0) {
      if (deductPlans.checked) {
        status.textContent += " · 已扣除 " + number.format(state.appliedBatchCount) + " 批待处理计划（" +
          number.format(state.appliedPlanCount) + " 项" +
          (state.hiddenByPlansCount ? "，隐藏 " + number.format(state.hiddenByPlansCount) + " 个已排满 SKU" : "") + "）";
      } else {
        status.textContent += " · 未扣除待处理计划（" + number.format(state.appliedBatchCount) + " 批 / " +
          number.format(state.appliedPlanCount) + " 项）";
      }
    }
    if (state.unclassified) status.textContent += " · " + number.format(state.unclassified) + " 条因成品资料不足未展示";
    if (state.missingLimits) status.textContent += " · " + number.format(state.missingLimits) + " 项同仓最大加工量暂未取得，可刷新重查";
    if (!matching.length) {
      const emptyMessage = results.length
        ? "没有匹配的成品。"
        : (deductPlans.checked && !state.pendingPlansError && state.hiddenByPlansCount > 0
          ? "当前筛选下的可发成品已全部包含在待处理发货计划中（隐藏 " + number.format(state.hiddenByPlansCount) + " 个 SKU）。可取消勾选「扣除待处理发货计划」核对原库存。"
          : "当前筛选下没有可发货的成品。");
      contents.append(element("p", emptyMessage, "empty"));
      return;
    }
    const table = element("table");
    const headings = element("tr");
    const fields = ["产品 / SKU", "类型", "ERP SKU 负责人", "店铺 / FNSKU", "仓库", "成品可用量", "同仓最大加工量"];
    for (const text of fields) {
      const column = element("th", text);
      column.scope = "col";
      headings.append(column);
    }
    table.createTHead().append(headings);
    const body = table.createTBody();
    const start = (state.page - 1) * displaySize;
    body.append(...matching.slice(start, start + displaySize).flatMap(productRows));
    contents.append(table);
    pagination.hidden = pages === 1;
    state.pageNumber.textContent = state.page + " / " + pages;
    state.previous.disabled = state.page === 1;
    state.next.disabled = state.page === pages;
  }

  function sync() {
    frame = undefined;
    const warehouse = activeWarehouse();
    const toolbar = warehouse?.querySelector(toolbarSelector);
    if (view && view.warehouse !== warehouse) close();
    if (!toolbar) {
      entry?.remove();
      entry = undefined;
      return;
    }
    if (entry?.parentElement === toolbar) return;
    entry?.remove();
    entry = button("可发货预览", open);
    entry.id = buttonId;
    toolbar.append(entry);
  }

  function schedule() {
    if (frame === undefined && (entry || route.test(location.pathname))) frame = requestAnimationFrame(sync);
  }

  if (typeof document !== "undefined" && document.body) {
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    window.addEventListener("popstate", schedule);
    schedule();
    receivePlanSelection();
  }
  if (typeof module === "object" && module.exports) {
    module.exports = {
      normalizePendingPlanRow,
      filterScopedPendingPlans,
      buildPreviewDataset,
      formatBatchSummary,
      takePlanQuantity,
      preparePlanStock
    };
  }
})();
