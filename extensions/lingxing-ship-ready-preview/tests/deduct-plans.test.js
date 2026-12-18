"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizePendingPlanRow,
  filterScopedPendingPlans,
  buildPreviewDataset,
  formatBatchSummary,
  takePlanQuantity,
  preparePlanStock
} = require("../preview.js");

function makeStock(overrides = {}) {
  return {
    stockRowId: overrides.stockRowId ?? "row-" + Math.random().toString(36).slice(2, 8),
    productId: "1001",
    warehouseId: "20281",
    storeId: "12439",
    countryId: "4",
    inventoryFnsku: "",
    sku: "SKU-A",
    name: "测试商品 A",
    skuOwners: ["代圆"],
    warehouse: "深圳物联网仓",
    shops: "絮然-CA-代圆",
    fnsku: "",
    msku: "",
    image: "",
    quantity: 30,
    combo: false,
    unit: "个",
    ...overrides
  };
}

function makePlan(overrides = {}) {
  return normalizePendingPlanRow({
    isp_id: "10001",
    order_sn: "R261218001",
    seq: "RP261218002",
    wid: 20281,
    sid: 12439,
    product_id: 1001,
    sku: "SKU-A",
    msku: "SKU-A",
    fnsku: "X001TEST01",
    is_combo: 0,
    status: 5,
    lock_status: 1,
    is_relate_list: 0,
    shipment_plan_quantity: 30,
    create_user: "代圆",
    ...overrides
  });
}

test("normalizePendingPlanRow filters out locked, processed, linked, and zero-qty rows", () => {
  assert.ok(makePlan());
  assert.equal(makePlan({ status: 10 }), null, "已处理 plan must be ignored");
  assert.equal(makePlan({ lock_status: 2 }), null, "已锁定 plan must NOT be double-deducted");
  assert.equal(makePlan({ lock_status: 3 }), null, "已使用 plan must NOT be double-deducted");
  assert.equal(makePlan({ is_relate_list: 1 }), null, "已关联发货单 plan must be ignored");
  assert.equal(makePlan({ shipment_plan_quantity: 0 }), null, "zero qty plan must be ignored");
  assert.equal(makePlan({ shipment_plan_quantity: -5 }), null, "negative qty plan must be ignored");
});

test("single SKU: fully consumed by pending plan is hidden in deducted view, kept in raw view", () => {
  const stock = [makeStock({ productId: "1001", sku: "SKU-A", quantity: 30 })];
  const details = new Map([["1001", { type: "basic", sku: "SKU-A", name: "测试商品 A", parentIds: [], components: [] }]]);
  const ds = buildPreviewDataset({
    items: stock,
    materialStock: stock,
    details,
    parentDetails: details,
    limits: new Map(),
    amazonStores: new Set(["12439"]),
    parentFilters: {},
    pendingPlans: [makePlan({ shipment_plan_quantity: 30 })],
    selectedWids: "20281",
    selectedStores: "12439"
  });
  assert.equal(ds.rawResults.length, 1);
  assert.equal(ds.rawResults[0].quantity, 30);
  assert.equal(ds.deductedResults.length, 0);
  assert.equal(ds.hiddenByPlansCount, 1);
  assert.equal(ds.appliedPlanCount, 1);
  assert.equal(ds.appliedBatchCount, 1);
});

test("single SKU: Dai Yuan's restock scenario (30 planned + 30 newly arrived = 60 in stock -> 30 remaining)", () => {
  const stock = [makeStock({ productId: "1001", sku: "SKU-A", quantity: 60 })];
  const details = new Map([["1001", { type: "basic", sku: "SKU-A", name: "测试商品 A", parentIds: [], components: [] }]]);
  const ds = buildPreviewDataset({
    items: stock,
    materialStock: stock,
    details,
    parentDetails: details,
    limits: new Map(),
    amazonStores: new Set(["12439"]),
    parentFilters: {},
    pendingPlans: [makePlan({ shipment_plan_quantity: 30, seq: "RP261218002" })],
    selectedWids: "20281",
    selectedStores: "12439"
  });
  assert.equal(ds.deductedResults.length, 1);
  const item = ds.deductedResults[0];
  assert.equal(item.quantity, 30);
  assert.equal(item.rawQuantity, 60);
  assert.equal(item.planSources.length, 1);
  assert.equal(item.planSources[0].quantity, 30);
  assert.equal(item.pendingPlan.quantity, 30);
  assert.deepEqual(item.pendingPlan.batches, [{ seq: "RP261218002", quantity: 30 }]);
  assert.equal(ds.hiddenByPlansCount, 0);
});

test("single SKU: deduction respects FNSKU binding priority and store isolation", () => {
  const stock = [
    makeStock({ stockRowId: "s1", storeId: "12439", inventoryFnsku: "X001BOUND", fnsku: "X001BOUND", quantity: 20 }),
    makeStock({ stockRowId: "s2", storeId: "12439", inventoryFnsku: "", fnsku: "", quantity: 25 }),
    makeStock({ stockRowId: "s3", storeId: "11606", shops: "恒向英-CA", inventoryFnsku: "", fnsku: "", quantity: 40 })
  ];
  const details = new Map([["1001", { type: "basic", sku: "SKU-A", name: "测试商品 A", parentIds: [], components: [] }]]);
  const ds = buildPreviewDataset({
    items: stock,
    materialStock: stock,
    details,
    parentDetails: details,
    limits: new Map(),
    amazonStores: new Set(["12439", "11606"]),
    parentFilters: {},
    pendingPlans: [makePlan({ sid: 12439, fnsku: "X001BOUND", shipment_plan_quantity: 30 })],
    selectedWids: "20281",
    selectedStores: ""
  });
  // Bound row (20) deducted first -> 0; then unbound row in same store (25) deducted 10 -> 15; other store (40) untouched!
  assert.equal(ds.deductedResults.length, 1);
  const item = ds.deductedResults[0];
  assert.equal(item.quantity, 55);
  assert.equal(item.rawQuantity, 85);
  const store12439 = item.planSources.find(s => s.storeId === "12439");
  const store11606 = item.planSources.find(s => s.storeId === "11606");
  assert.equal(store12439.quantity, 15);
  assert.equal(store11606.quantity, 40);
});

test("single SKU: over-planned quantity clamps cleanly to 0 without leaking to another store", () => {
  const stock = [
    makeStock({ stockRowId: "s1", storeId: "12439", quantity: 20 }),
    makeStock({ stockRowId: "s2", storeId: "11606", shops: "恒向英-CA", quantity: 50 })
  ];
  const details = new Map([["1001", { type: "basic", sku: "SKU-A", name: "测试商品 A", parentIds: [], components: [] }]]);
  const ds = buildPreviewDataset({
    items: stock,
    materialStock: stock,
    details,
    parentDetails: details,
    limits: new Map(),
    amazonStores: new Set(["12439", "11606"]),
    parentFilters: {},
    pendingPlans: [makePlan({ sid: 12439, shipment_plan_quantity: 35 })],
    selectedWids: "20281",
    selectedStores: ""
  });
  assert.equal(ds.deductedResults.length, 1);
  assert.equal(ds.deductedResults[0].quantity, 50);
  assert.deepEqual(ds.deductedResults[0].planSources.map(s => [s.storeId, s.quantity]), [["11606", 50]]);
});

test("combo SKU: finished stock deducted first, remainder deducted from assembly & BOM components", () => {
  const comboRow = makeStock({ stockRowId: "c1", productId: "2001", sku: "COMBO-1", combo: true, quantity: 10 });
  const partRow = makeStock({ stockRowId: "p1", productId: "3001", sku: "PART-X", combo: false, quantity: 60 });
  const details = new Map([
    ["2001", {
      type: "combo", sku: "COMBO-1", name: "组合1", parentIds: [], bomSize: 1,
      components: [{ id: "3001", sku: "PART-X", name: "组件X", quantity: 2, type: "普通产品" }]
    }],
    ["3001", { type: "material", sku: "PART-X", name: "组件X", parentIds: ["2001"], components: [] }]
  ]);
  const limits = new Map([["20281/2001", 30]]);
  // Plan needs 25 sets: 10 from finished (10 -> 0), 15 from assembly (30 -> 15 sets; 60 - 30 = 30 parts left -> 15 sets)
  const ds = buildPreviewDataset({
    items: [comboRow, partRow],
    materialStock: [comboRow, partRow],
    details,
    parentDetails: details,
    limits,
    amazonStores: new Set(["12439"]),
    parentFilters: {},
    pendingPlans: [makePlan({ product_id: 2001, sku: "COMBO-1", is_combo: 1, shipment_plan_quantity: 25 })],
    selectedWids: "20281",
    selectedStores: "12439"
  });
  assert.equal(ds.deductedResults.length, 1);
  const item = ds.deductedResults[0];
  assert.equal(item.quantity, 0);
  assert.equal(item.rawQuantity, 10);
  assert.equal(item.capacity, 15);
  assert.equal(item.warehouses[0].warehouseLimit, 15);
  assert.equal(item.warehouses[0].rawWarehouseLimit, 30);
  assert.equal(item.planSources[0].capacity, 15);
  assert.equal(ds.reservedComponentsBySku.get("20281/PART-X").quantity, 30);
});

test("shared component across two combo SKUs: pending plan for Combo-1 reduces Combo-2 buildable capacity with zero phantom stock", () => {
  const combo1 = makeStock({ stockRowId: "c1", productId: "2001", sku: "COMBO-1", combo: true, quantity: 0 });
  const combo2 = makeStock({ stockRowId: "c2", productId: "2002", sku: "COMBO-2", combo: true, quantity: 0 });
  const sharedPart = makeStock({ stockRowId: "p1", productId: "3001", sku: "PART-X", combo: false, quantity: 50 });
  const details = new Map([
    ["2001", {
      type: "combo", sku: "COMBO-1", name: "组合1", parentIds: [], bomSize: 1,
      components: [{ id: "3001", sku: "PART-X", name: "组件X", quantity: 1, type: "普通产品" }]
    }],
    ["2002", {
      type: "combo", sku: "COMBO-2", name: "组合2", parentIds: [], bomSize: 1,
      components: [{ id: "3001", sku: "PART-X", name: "组件X", quantity: 1, type: "普通产品" }]
    }],
    ["3001", { type: "material", sku: "PART-X", name: "组件X", parentIds: ["2001", "2002"], components: [] }]
  ]);
  const limits = new Map([["20281/2001", 50], ["20281/2002", 50]]);
  // Plan reserves 30 sets of COMBO-1 -> 30 of PART-X reserved -> only 20 sets left for BOTH COMBO-1 and COMBO-2!
  const ds = buildPreviewDataset({
    items: [combo1, combo2, sharedPart],
    materialStock: [combo1, combo2, sharedPart],
    details,
    parentDetails: details,
    limits,
    amazonStores: new Set(["12439"]),
    parentFilters: {},
    pendingPlans: [makePlan({ product_id: 2001, sku: "COMBO-1", is_combo: 1, shipment_plan_quantity: 30, seq: "RP261218002" })],
    selectedWids: "20281",
    selectedStores: "12439"
  });
  assert.equal(ds.deductedResults.length, 2);
  const c1 = ds.deductedResults.find(i => i.sku === "COMBO-1");
  const c2 = ds.deductedResults.find(i => i.sku === "COMBO-2");
  assert.equal(c1.warehouses[0].warehouseLimit, 20);
  assert.equal(c1.planSources.length, 1);
  assert.equal(c1.planSources[0].capacity, 20);
  assert.equal(c2.warehouses[0].warehouseLimit, 20);
  assert.equal(c2.planSources.length, 1, "must NOT create phantom '组件归属待核对' source");
  assert.equal(c2.planSources[0].capacity, 20);
  assert.equal(c2.pendingPlan.componentReserved, true);
  assert.deepEqual(c2.pendingPlan.sharedComponentBatches, [{ seq: "RP261218002", quantity: 30 }]);
});

test("derived combo (fromComponents=true, no native stock row): fully consumed by pending plan is hidden", () => {
  const part = makeStock({ stockRowId: "p1", productId: "3001", sku: "PART-X", combo: false, quantity: 30 });
  const details = new Map([
    ["2001", {
      type: "combo", sku: "COMBO-DERIVED", name: "派生组合", parentIds: [], bomSize: 1,
      components: [{ id: "3001", sku: "PART-X", name: "组件X", quantity: 1, type: "普通产品" }]
    }],
    ["3001", { type: "material", sku: "PART-X", name: "组件X", parentIds: ["2001"], components: [] }]
  ]);
  const limits = new Map([["20281/2001", 30]]);
  const ds = buildPreviewDataset({
    items: [part],
    materialStock: [part],
    details,
    parentDetails: details,
    limits,
    amazonStores: new Set(["12439"]),
    parentFilters: {},
    pendingPlans: [makePlan({ product_id: 2001, sku: "COMBO-DERIVED", is_combo: 1, shipment_plan_quantity: 30 })],
    selectedWids: "20281",
    selectedStores: "12439"
  });
  assert.equal(ds.rawResults.length, 1);
  assert.equal(ds.rawResults[0].capacity, 30);
  assert.equal(ds.deductedResults.length, 0);
  assert.equal(ds.hiddenByPlansCount, 1);
});

test("store filter isolation: plan from another store is ignored when preview is filtered to Store A", () => {
  const stock = [makeStock({ productId: "1001", sku: "SKU-A", storeId: "12439", quantity: 30 })];
  const details = new Map([["1001", { type: "basic", sku: "SKU-A", name: "测试商品 A", parentIds: [], components: [] }]]);
  const ds = buildPreviewDataset({
    items: stock,
    materialStock: stock,
    details,
    parentDetails: details,
    limits: new Map(),
    amazonStores: new Set(["12439"]),
    parentFilters: {},
    pendingPlans: [makePlan({ sid: 11606, shipment_plan_quantity: 30 })],
    selectedWids: "20281",
    selectedStores: "12439"
  });
  assert.equal(ds.appliedPlanCount, 0);
  assert.equal(ds.deductedResults.length, 1);
  assert.equal(ds.deductedResults[0].quantity, 30);
});

test("multiple pending batches for same SKU accumulate quantities and format summary cleanly", () => {
  const stock = [makeStock({ productId: "1001", sku: "SKU-A", quantity: 100 })];
  const details = new Map([["1001", { type: "basic", sku: "SKU-A", name: "测试商品 A", parentIds: [], components: [] }]]);
  const ds = buildPreviewDataset({
    items: stock,
    materialStock: stock,
    details,
    parentDetails: details,
    limits: new Map(),
    amazonStores: new Set(["12439"]),
    parentFilters: {},
    pendingPlans: [
      makePlan({ isp_id: "1", seq: "RP261218002", shipment_plan_quantity: 30 }),
      makePlan({ isp_id: "2", seq: "RP261217019", shipment_plan_quantity: 25 })
    ],
    selectedWids: "20281",
    selectedStores: "12439"
  });
  assert.equal(ds.deductedResults[0].quantity, 45);
  assert.equal(ds.appliedBatchCount, 2);
  const summary = formatBatchSummary(ds.deductedResults[0].pendingPlan.batches);
  assert.equal(summary.short, "RP261218002 等 2 批");
  assert.equal(summary.full, "RP261218002（30）、RP261217019（25）");
});

test("preparePlanStock + takePlanQuantity deducts reservedComponents when two newly selected combos share a component", async () => {
  const mockPlan = {
    $post: async (url) => {
      assert.equal(url, "/api/module/inventoryLog/InventoryDetail/getStorageCombData");
      return { code: 1, data: { list: [{ sku: "PART-X", storageGoodNum: 50 }] } };
    },
    $message: { warning() {} }
  };
  const items = [
    {
      sku: "COMBO-2", productId: "2002",
      parts: [{ sku: "PART-X", units: 1 }],
      warehouses: [{ warehouse: "深圳物联网仓", warehouseId: "20281", warehouseLimit: 20 }],
      sources: [{ warehouseId: "20281", storeId: "12439", quantity: 0, capacity: 20, ownerLimit: 20 }]
    },
    {
      sku: "COMBO-3", productId: "2003",
      parts: [{ sku: "PART-X", units: 1 }],
      warehouses: [{ warehouse: "深圳物联网仓", warehouseId: "20281", warehouseLimit: 20 }],
      sources: [{ warehouseId: "20281", storeId: "12439", quantity: 0, capacity: 20, ownerLimit: 20 }]
    }
  ];
  // Pending plan already reserved 30 of PART-X (50 - 30 = 20 remaining shared balance)
  const stock = await preparePlanStock(mockPlan, items, { "20281/PART-X": 30 });
  assert.equal(stock.shared.get("20281/PART-X"), 20);
  const q1 = takePlanQuantity(stock, { wid: "20281", sid: "12439", sku: "COMBO-2", fnsku: "F1", msku: "M1" });
  const q2 = takePlanQuantity(stock, { wid: "20281", sid: "12439", sku: "COMBO-3", fnsku: "F2", msku: "M2" });
  assert.equal(q1, 20);
  assert.equal(q2, 0, "second combo must NOT double-use component stock already reserved by pending plan + first combo");
});

test("filterScopedPendingPlans respects multi-warehouse and multi-store filters", () => {
  const plans = [
    makePlan({ isp_id: "1", wid: 20281, sid: 12439 }),
    makePlan({ isp_id: "2", wid: 20281, sid: 11606 }),
    makePlan({ isp_id: "3", wid: 20028, sid: 12439 })
  ];
  assert.equal(filterScopedPendingPlans(plans, "20281", "").length, 2);
  assert.equal(filterScopedPendingPlans(plans, "20281", "12439").length, 1);
  assert.equal(filterScopedPendingPlans(plans, "20281,20028", "12439").length, 2);
});
