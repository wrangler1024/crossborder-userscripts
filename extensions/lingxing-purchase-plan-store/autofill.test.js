const assert = require("node:assert/strict");
const test = require("node:test");
const { createAutofill } = require("./autofill");

function plan(number, store, extra = {}) {
  return {
    isOrigin: true,
    is_combo: 1,
    product_id: 900,
    plan_id: number,
    plan_sn: number,
    uni_key: number,
    sid: store,
    ...extra,
  };
}

function single(id, number, extra = {}) {
  return {
    treeRowId: id,
    isOrigin: true,
    is_combo: 0,
    product_id: 901,
    parent_product_id: 900,
    plan_id: number,
    plan_sn: number,
    uni_key: number,
    sid: "",
    fnsku: "",
    quantity_real: 20,
    ...extra,
  };
}

function testForm(plans, tableData) {
  const changes = [];
  const view = {
    isPurchaseBuild: true,
    purchaseMode: 1,
    platforms: [{ stores: ["10", 20].map((id) => ({ store_id: id })) }],
    originProductInfoListByCombo: plans,
    tableData,
    $utils: { clone: (row) => structuredClone(row) },
    $set: (row, name, value) => { row[name] = value; },
    isHasSid: () => true,
    setPlatformByRow: (row) => { row.hasGetPlatforms = true; },
    async sidChange(row) {
      if (!tableData.includes(row) && row.sid) assert.equal(row.hasGetPlatforms, true);
      row.store_info = row.sid ? { store_id: row.sid } : {};
      row.seller_name = row.sid ? `Store ${row.sid}` : "";
    },
    updateOriginProductListByTableData: (rows) => { changes.push(...rows); },
  };
  return { view, changes, run: createAutofill(view, () => true) };
}

test("the same component SKU inherits each original plan's store", async () => {
  const rows = [
    single("one", "PP1"),
    single("two", "PP2"),
    single("ordinary", "PP1", { parent_product_id: null }),
  ];
  const form = testForm([plan("PP1", "10"), plan("PP2", "20")], rows);
  await form.run();
  assert.deepEqual(rows.map((row) => row.sid), ["10", 20, ""]);
  assert.deepEqual(rows.map((row) => row.quantity_real), [20, 20, 20]);
  assert.deepEqual(form.changes, rows.slice(0, 2));
});

test("ambiguous, missing, unauthorized and nonmatching plans keep the store empty", async () => {
  const rows = [
    single("ambiguous", "PP1"),
    single("unavailable", "PP2"),
    single("missing", "PP3"),
    single("unrelated", "PP4", { plan_sn: "PP3", uni_key: "" }),
    single("unauthorized", "PP5"),
  ];
  const { view, run } = testForm([
    plan("PP1", "10"), plan("PP1", "20"), plan("PP2", "30"),
    plan("PP3", ""), plan("PP5", "10"),
  ], rows);
  view.isHasSid = (row) => row.treeRowId !== "unauthorized";
  await run();
  assert.deepEqual(rows.map((row) => row.sid), ["", "", "", "", ""]);
});

test("a preselected or manually cleared store stays as the purchaser set it", async () => {
  const auto = single("auto", "PP1");
  const manual = single("manual", "PP1", { sid: "20" });
  const { view, run, changes } = testForm([plan("PP1", "10")], [auto, manual]);
  await run();
  assert.equal(auto.sid, "10");
  assert.equal(manual.sid, "20");
  auto.sid = "";
  manual.sid = "";
  await view.sidChange(auto);
  await view.sidChange(manual);
  view.tableData = [{ ...auto, sid: "" }, { ...manual, sid: "" }];
  await run();
  assert.deepEqual(view.tableData.map((row) => row.sid), ["", ""]);
  assert.deepEqual(changes, [auto]);
});

test("a native replacement draft row with the same ID inherits again", async () => {
  const row = single("one", "PP1");
  const { view, run } = testForm([plan("PP1", "10")], [row]);
  await run();
  assert.equal(row.sid, "10");
  const replacement = single("one", "PP1");
  view.tableData = [replacement];
  await run();
  assert.equal(replacement.sid, "10");
});

test("combination mode captures the source store and only single mode fills rows", async () => {
  const source = plan("PP1", "10");
  const row = single("one", "PP1");
  const { view, run } = testForm([source], [row]);
  view.purchaseMode = 2;
  await run();
  assert.equal(row.sid, "");
  source.sid = "20";
  view.purchaseMode = 1;
  await run();
  assert.equal(row.sid, "10");
});

test("a manual store or replaced draft wins during the native lookup", async () => {
  for (const action of ["manual", "replace", "leave"]) {
    const row = single("one", "PP1");
    const { view, changes } = testForm([plan("PP1", "10")], [row]);
    const updateStore = view.sidChange;
    let release;
    let current = true;
    const delayed = new Promise((resolve) => { release = resolve; });
    view.sidChange = async (draft) => {
      await delayed;
      await updateStore.call(view, draft);
    };

    const running = createAutofill(view, () => current)();
    if (action === "manual") row.sid = "20";
    if (action === "replace") view.tableData = [single("one", "PP1")];
    if (action === "leave") current = false;
    release();
    await running;
    assert.equal(row.sid, action === "manual" ? "20" : "");
    assert.deepEqual(changes, []);
  }
});
