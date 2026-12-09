'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const repoRoot = path.resolve(root, '../..');
const name = 'lingxing-product-column-preset';
const userPath = path.join(root, `${name}.user.js`);
const user = fs.readFileSync(userPath, 'utf8');
const rawUrl = `https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/${name}/${name}.user.js`;
const presetsUrl = `https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/${name}/presets.json`;
const productPath = '/erp/productExpressionNew';

const meta = (key) => {
  const match = user.match(new RegExp(`^// @${key}\\s+(.+)$`, 'm'));
  return match ? match[1].trim() : null;
};

test('userscript is syntactically valid', () => {
  execFileSync(process.execPath, ['--check', userPath], { stdio: 'pipe' });
});

test('userscript metadata is installable and updates from the repository main branch', () => {
  assert.match(user, /^\/\/ ==UserScript==/);
  const version = meta('version');
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(meta('name'), '领星 ERP 列模板一键应用');
  assert.equal(meta('namespace'), 'https://github.com/wrangler1024/crossborder-userscripts');
  assert.equal(meta('match'), 'https://erp.lingxing.com/erp/*');
  assert.equal(meta('run-at'), 'document-idle');
  assert.equal(meta('grant'), 'none');
  assert.equal(meta('sandbox'), 'raw');
  assert.equal(meta('updateURL'), rawUrl);
  assert.equal(meta('downloadURL'), rawUrl);
  assert.match(user, /^\/\/ @noframes\s*$/m);
  // 只放行领星 ERP 一个域名：@match 恰好一行，不引入外部脚本
  assert.equal((user.match(/^\/\/ @match\s+/gm) || []).length, 1);
  assert.doesNotMatch(user, /^\/\/ @(require|include|connect)\s+/m);
  assert.doesNotMatch(user, /http:\/\//);
  // 代码里的版本常量与头部一致，导出的配置文件才带对版本
  assert.ok(user.includes(`const SCRIPT_VERSION = '${version}';`));
});

test('the @match rule covers every ERP list page and no other site', () => {
  // Chrome 的匹配规则：* 等于任意一段字符，其余按字面
  const rule = new RegExp('^' + meta('match').split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
  for (const url of [
    'https://erp.lingxing.com/erp/productExpressionNew',
    'https://erp.lingxing.com/erp/mreport/manageBoard',
    'https://erp.lingxing.com/erp/msupply/PurchasePlanBoard',
    'https://erp.lingxing.com/erp/orderList',
  ]) {
    assert.match(url, rule);
  }
  for (const url of [
    'http://erp.lingxing.com/erp/orderList',
    'https://erp.lingxing.com/',
    'https://erp.lingxing.com.cn/erp/orderList',
    'https://www.lingxing.com/erp/orderList',
    'https://erp.lingxing.com/mreport/saleReport',
  ]) {
    assert.doesNotMatch(url, rule);
  }
});

test('userscript only changes the panel draft and never calls the save API itself', () => {
  assert.doesNotMatch(user, /\bsetCustomColumn(New)?\s*\(/);
  assert.doesNotMatch(user, /\bhandleConfim\s*\(/);
  assert.doesNotMatch(user, /\brestoreCustom\s*\(/);
  assert.doesNotMatch(user, /location\.reload\s*\(/);
  assert.doesNotMatch(user, /window\.confirm\s*\(/);
  // 唯一的外部请求是团队模版清单，而且不走别的通道
  assert.equal((user.match(/\bfetch\s*\(/g) || []).length, 1);
  assert.doesNotMatch(user, /\bXMLHttpRequest\b|sendBeacon\s*\(|new\s+WebSocket\s*\(|new\s+EventSource\s*\(|\bGM_[A-Za-z]+/);
  assert.match(user, new RegExp(`const REMOTE_PRESETS_URL =\\s*'${presetsUrl.replaceAll('.', '\\.')}'`));
});

test('team preset list is a valid preset manifest', () => {
  const data = JSON.parse(fs.readFileSync(path.join(root, 'presets.json'), 'utf8'));
  assert.equal(data.version, 2);
  assert.ok(Array.isArray(data.presets));
  // pages 按页面的列配置键分组：产品表现以外的页面，模版写在这里
  assert.ok(data.pages && typeof data.pages === 'object' && !Array.isArray(data.pages));
  const ids = new Set();
  const check = (preset, where) => {
    assert.equal(typeof preset.id, 'string');
    assert.ok(preset.id, `${where} 里的模版缺 id`);
    assert.ok(!ids.has(preset.id), `重复的模版 id：${preset.id}`);
    ids.add(preset.id);
    assert.equal(typeof preset.name, 'string');
    assert.ok(preset.name);
    assert.ok(Number.isInteger(preset.fixedCount) && preset.fixedCount >= 0 && preset.fixedCount <= 7);
    assert.ok(Array.isArray(preset.columns) && preset.columns.length > 0);
    assert.ok(preset.columns.every((column) => typeof column === 'string' && /^[A-Za-z0-9_]+$/.test(column)));
    // 同一列写两遍时脚本只算一列，写清单时就别重复
    assert.equal(new Set(preset.columns).size, preset.columns.length, `${preset.name} 的列有重复`);
    for (const key of ['page', 'path']) {
      if (key in preset) assert.equal(typeof preset[key], 'string', `${preset.name} 的 ${key} 要写成字符串`);
    }
  };
  data.presets.forEach((preset) => check(preset, 'presets'));
  for (const [key, list] of Object.entries(data.pages)) {
    assert.ok(key);
    assert.ok(Array.isArray(list), `pages.${key} 要是数组`);
    list.forEach((preset) => check(preset, `pages.${key}`));
  }
});

// 只给出脚本启动时会碰到的几个全局对象，用来验证监听和定时器不会泄漏
function loadUserscript() {
  const listeners = [];
  const emitter = (type) => ({
    addEventListener: (event, fn) => listeners.push({ type, event, fn }),
    removeEventListener: (event, fn) => {
      const i = listeners.findIndex((l) => l.type === type && l.event === event && l.fn === fn);
      if (i > -1) listeners.splice(i, 1);
    },
  });
  const window = Object.assign(emitter('window'), { console });
  const document = Object.assign(emitter('document'), {
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: () => ({ style: {}, appendChild() {} }),
    head: { appendChild() {} },
  });
  const timers = [];
  const context = {
    window,
    document,
    location: { pathname: productPath },
    console,
    setInterval: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearInterval: (id) => {
      delete timers[id - 1];
    },
    setTimeout,
    clearTimeout,
  };
  return { context, window, document, listeners, timers };
}

test('injecting the script adds one set of global listeners and teardown removes all of them', () => {
  const { context, window, listeners, timers } = loadUserscript();
  vm.createContext(context);
  vm.runInContext(user, context);
  assert.equal(window.__lxpcp.version, meta('version'));
  assert.equal(listeners.length, 3);
  assert.equal(timers.filter(Boolean).length, 1);
  assert.deepEqual(
    listeners.map((l) => `${l.type}:${l.event}`).sort(),
    ['document:click', 'window:click', 'window:keydown']
  );

  // 升级或调试时的重复注入：先卸掉上一个实例，不会变成两套
  vm.runInContext(user, context);
  assert.equal(listeners.length, 3);
  assert.equal(timers.filter(Boolean).length, 1);

  window.__lxpcp.teardown();
  assert.equal(listeners.length, 0);
  assert.equal(timers.filter(Boolean).length, 0);
  assert.equal(window.__lxpcp, undefined);
});

test('on every ERP page the script keeps looking for the column panel', () => {
  const { context, window, listeners, timers } = loadUserscript();
  context.location = { pathname: '/erp/mreport/manageBoard' };
  let asked = 0;
  context.document.querySelectorAll = () => {
    asked += 1;
    return [];
  };
  vm.createContext(context);
  vm.runInContext(user, context);
  // 领星是单页应用：站内跳到别的页面后脚本还在运行，每个页面都要去找它自己的列设置
  assert.ok(asked > 0);
  timers.filter(Boolean)[0].fn();
  assert.equal(asked, 2);
  assert.equal(listeners.length, 3);
  window.__lxpcp.teardown();
  timers.filter(Boolean).length && timers.filter(Boolean)[0].fn();
  assert.equal(asked, 2, 'a stopped instance no longer polls');
  assert.equal(listeners.length, 0);
});

// 0.4.4 的对外形态：入口在 window.__lxpcp 上、只认 dispose()，启动时只卸载同样带 dispose() 的实例
const fakeOld = `
  (function () {
    if (window.__lxpcp && typeof window.__lxpcp.dispose === 'function') window.__lxpcp.dispose();
    const own = [];
    const on = (target, event) => {
      const fn = () => {};
      target.addEventListener(event, fn);
      own.push([target, event, fn]);
    };
    on(window, 'click');
    const timer = setInterval(() => {}, 400);
    const dispose = () => {
      clearInterval(timer);
      own.forEach(([target, event, fn]) => target.removeEventListener(event, fn));
      if (window.__lxpcp && window.__lxpcp.dispose === dispose) delete window.__lxpcp;
    };
    window.__lxpcp = { version: '0.4.4', dispose };
  })();`;

test('two installed versions leave one running instance', () => {
  // 本版在旧版之后启动：旧版当场卸掉
  const after = loadUserscript();
  vm.createContext(after.context);
  vm.runInContext(fakeOld, after.context);
  assert.equal(after.window.__lxpcp.version, '0.4.4');
  vm.runInContext(user, after.context);
  assert.equal(after.window.__lxpcp.version, meta('version'));
  assert.equal(after.listeners.length, 3);
  assert.equal(after.timers.filter(Boolean).length, 1);
  after.window.__lxpcp.teardown();

  // 旧版在本版之后启动：旧版认不出本版、卸不掉它；本版下一轮巡查时把旧版卸掉
  const before = loadUserscript();
  vm.createContext(before.context);
  vm.runInContext(user, before.context);
  vm.runInContext(fakeOld, before.context);
  assert.equal(before.window.__lxpcp.version, '0.4.4');
  assert.equal(before.listeners.length, 4);
  const [ours] = before.timers.filter(Boolean);
  ours.fn();
  assert.equal(before.window.__lxpcp.version, meta('version'));
  assert.equal(before.listeners.length, 3);
  assert.equal(before.timers.filter(Boolean).length, 1);
  before.window.__lxpcp.teardown();
  assert.equal(before.listeners.length, 0);
  assert.equal(before.timers.filter(Boolean).length, 0);
  assert.equal(before.window.__lxpcp, undefined);
});

test('the layout check retires a foreign instance before it touches the panel', () => {
  // 旧版在本版之后启动、又赶在本版巡查之前把按钮挂到了同一个面板上：本版的布局检查会被它的按钮触发。
  // 这时不能先挪自己的按钮（两边的检查会轮流把按钮挪回去，页面卡死），要先卸掉它
  const callback = user.match(/const obs = new MutationObserver\(\(\) => \{([\s\S]*?)\n    \}\);\n    obs\.observe/)[1];
  const retireAt = callback.indexOf('ownEntry();');
  assert.ok(retireAt > -1, '布局检查里要先认入口');
  assert.ok(retireAt < callback.indexOf('ensureLayout();'), '先卸掉别的实例，再管自己的布局');
  assert.ok(retireAt < callback.indexOf('unmount();'), '卸掉别的实例之前不动自己的按钮');

  const { context, window, listeners, timers } = loadUserscript();
  context.document.querySelectorAll = () => [];
  vm.createContext(context);
  vm.runInContext(user.replace(/\}\)\(\);\s*$/, 'window.fixture = { ownEntry }; })();'), context);
  vm.runInContext(fakeOld, context);
  assert.equal(window.__lxpcp.version, '0.4.4');
  window.fixture.ownEntry();
  assert.equal(window.__lxpcp.version, meta('version'));
  assert.equal(listeners.length, 3);
  assert.equal(timers.filter(Boolean).length, 1);
  // 入口本来就是本版的：什么都不做
  window.fixture.ownEntry();
  assert.equal(window.__lxpcp.version, meta('version'));
  assert.equal(listeners.length, 3);
  window.__lxpcp.teardown();
  assert.equal(listeners.length, 0);
});

test('the column panel with the open drawer wins and panels kept out of sight are skipped', () => {
  const { context, window, timers } = loadUserscript();
  const hostOf = (key, shown, open) => ({
    tableColumn: [],
    customColumnKey: key,
    isDrawerVisible: open,
    $el: { getClientRects: () => (shown ? [{}] : []) },
  });
  const nodes = [
    { __vue__: hostOf('visited-page', false, true) },
    { __vue__: hostOf('first-table', true, false) },
    { __vue__: hostOf('second-table', true, false) },
  ];
  context.document.querySelectorAll = () => nodes;
  vm.createContext(context);
  vm.runInContext(user.replace(/\}\)\(\);\s*$/, 'window.fixture = { S, findHost }; })();'), context);
  const { S } = window.fixture;
  const tick = timers.filter(Boolean)[0].fn;

  tick();
  assert.equal(S.host, nodes[1].__vue__, 'no drawer open: the first panel on the page');
  // 一张页面有两个表格：点开第二个的抽屉，按钮挂到开着的那个上
  nodes[2].__vue__.isDrawerVisible = true;
  tick();
  assert.equal(S.host, nodes[2].__vue__);
  // 抽屉关上以后：还认得到页面上的面板（图标还显示着），只是不挂按钮
  nodes[2].__vue__.isDrawerVisible = false;
  tick();
  assert.equal(S.host, nodes[1].__vue__);
  // 这张页面被领星留在内存里（人已经切到别的页面）：面板看不见，就不认
  nodes[1].__vue__.$el.getClientRects = () => [];
  nodes[2].__vue__.$el.getClientRects = () => [];
  tick();
  assert.equal(S.host, null);
  window.__lxpcp.teardown();
});

function presetFixture(columns, seed = {}, fetch, pathname = productPath) {
  const { context, window } = loadUserscript();
  const storage = new Map(Object.entries(seed));
  const writes = [];
  const readers = [];
  let rejectedKey;
  context.console = { warn() {} };
  context.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem(key, value) {
      writes.push(key);
      if (key === rejectedKey) throw new Error('QuotaExceededError');
      storage.set(key, value);
    },
  };
  context.FileReader = class {
    readAsText(file) {
      readers.push(this);
      this.result = file.text;
    }
  };
  context.fetch = fetch;
  context.document.contains = () => true;
  context.location = { pathname };
  const pvm = { tableFullColumn: columns };
  const draft = { host: { customColumnKey: 'asin' }, panel: { __vue__: pvm }, pvm };
  vm.createContext(context);
  vm.runInContext(user.replace(/\}\)\(\);\s*$/, `
    window.fixture = { S, BUILTIN, openImport, closeDialog, readFile, confirmImport, loadPreset, tpRow,
      deleteImported, getImportedPresets, getRemotePresets, resolvePreset, isDraftPreset, applyToDraft, refreshRemotePresets,
      fixedLimit, appliesTo, presetsFor, buildBundle, remindUnsaved, detectDraftChange, nativeChanged, isSavedDraft, rememberClean, tick,
      onDrawerOpen, remindWhenReady, copyCurrentJson, parseBundle, findHeader, resetState };
  })();`), context);
  const api = window.fixture;
  const dialog = { classList: { toggle() {} }, innerHTML: '', remove() {} };
  api.S.ctx = draft;
  api.S.els.dlgwrap = dialog;
  return {
    ...api, context, draft, dialog, storage, writes, readers,
    rejectWritesTo(key) { rejectedKey = key; },
  };
}

const col = (property, options = {}) => ({ property, visible: true, ...options });
const fileOf = (name, columns, fixedCount) => {
  const text = JSON.stringify([{ name, columns, fixedCount }]);
  return { name: name + '.json', size: Buffer.byteLength(text), text };
};

test('failed same-name import preserves legacy presets and allows retry', () => {
  const oldKey = 'lxpcp.mine.v1';
  const priorImports = 'lxpcp.imported.v1';
  const importedKey = 'lxpcp.imported.v2';
  const old = JSON.stringify([{ name: '巡检', columns: ['quantity'] }]);
  const prior = JSON.stringify([{ name: '库存', columns: ['quantity'] }]);
  const f = presetFixture([col('quantity'), col('profit')], { [oldKey]: old, [priorImports]: prior });
  f.openImport();
  f.readFile(fileOf('巡检', ['profit']));
  f.readers[0].onload();
  f.rejectWritesTo(importedKey);
  f.confirmImport();
  assert.equal(f.storage.get(oldKey), old);
  assert.equal(f.storage.get(priorImports), prior);
  assert.deepEqual(f.writes, [importedKey]);
  assert.deepEqual(Array.from(f.getImportedPresets(), (p) => p.name), ['库存', '巡检']);
  assert.equal(f.S.loaded, null);
  assert.match(f.dialog.innerHTML, /导入失败/);

  f.rejectWritesTo(null);
  f.confirmImport();
  assert.equal(f.S.loaded.name, '巡检');
  let saved = f.getImportedPresets();
  assert.equal(saved[1].columns[0], 'profit');
  saved.forEach((p) => f.deleteImported(p));
  saved = f.getImportedPresets();
  assert.equal(saved.length, 0, 'empty migrated list does not resurrect legacy presets');
  assert.equal(f.storage.get(oldKey), old);
});

test('selecting a replacement file disables confirmation and only the latest read updates the preview', () => {
  const f = presetFixture([col('quantity'), col('profit')]);
  f.openImport();
  f.readFile(fileOf('A', ['quantity']));
  f.readers[0].onload();
  assert.equal(f.S.dialog.file.name, 'A.json');
  f.readFile(fileOf('B', ['quantity']));
  assert.equal(f.S.dialog.file, null);
  assert.match(f.dialog.innerHTML, /data-dlg-ok disabled/);
  f.confirmImport();
  assert.equal(f.writes.length, 0);
  f.readFile(fileOf('C', ['profit']));
  f.readers[2].onload();
  f.readers[1].onload();
  f.readers[1].onerror();
  assert.equal(f.S.dialog.file.name, 'C.json');
  f.confirmImport();
  assert.equal(f.getImportedPresets()[0].name, 'C');
});

test('a completed read from a closed import dialog does not affect a new dialog', () => {
  const f = presetFixture([col('quantity')]);
  f.openImport();
  f.readFile(fileOf('A', ['quantity']));
  f.closeDialog();
  f.openImport();
  f.readers[0].onload();
  assert.equal(f.S.dialog.file, null);
  assert.match(f.dialog.innerHTML, /data-dlg-ok disabled/);
});

test('import keeps the original fixed column positions and stores columns unavailable in this dimension', () => {
  const f = presetFixture([col('volume', { title: '销量' }), col('profit'), col('price'), col('refund')]);
  f.openImport();
  f.readFile(fileOf('巡检', ['销量', 'other', 'profit', 'price', 'refund'], 2));
  f.readers[0].onload();
  assert.match(f.dialog.innerHTML, /匹配 4\/5 列/);
  f.confirmImport();

  const [saved] = f.getImportedPresets();
  assert.deepEqual(Array.from(saved.columns), ['volume', 'other', 'profit', 'price', 'refund']);
  const actual = f.resolvePreset(saved, f.draft.pvm);
  assert.deepEqual([...actual.fixed], ['volume']);
  assert.equal(f.isDraftPreset(actual, f.draft.pvm, f.draft), true);
  assert.match(f.S.strip.html, /缺 1 列已跳过/);
  f.draft.pvm.tableFullColumn.push(col('other'));
  assert.deepEqual([...f.resolvePreset(saved, f.draft.pvm).fixed], ['volume', 'other']);
});

test('loaded status compares the order and fixation of mandatory columns as well', () => {
  const f = presetFixture([
    col('asin', { alwaysShow: true, fixed: 'left' }),
    col('quantity', { columnOrder: 1 }),
    col('operation', { forceFixed: true, visible: false }),
  ]);
  const plan = f.resolvePreset({ columns: ['quantity'], fixedCount: 0 }, f.draft.pvm);
  assert.equal(f.isDraftPreset(plan, f.draft.pvm, f.draft), false);
  f.applyToDraft(plan, f.draft);
  assert.deepEqual(Array.from(plan.columns), ['operation', 'quantity', 'asin']);
  assert.deepEqual([...plan.fixed], ['operation']);
  assert.equal(f.isDraftPreset(plan, f.draft.pvm, f.draft), true);
  f.draft.pvm.tableFullColumn[0].columnOrder = -1;
  assert.equal(f.isDraftPreset(plan, f.draft.pvm, f.draft), false);
});

// 有原生顶栏的面板：顶栏右侧的「＊当前模板存在变更」标志，领星认为有改动时才渲染出来
function nativeHeader(f) {
  const state = { changed: false, oldStyle: false };
  const header = {
    get classList() { return { contains: (c) => c === 'lxpcp-synth' && state.oldStyle }; },
    querySelector: (s) => (s === '.ak-warning-text' && state.changed ? { textContent: '*当前模板存在变更' } : null),
  };
  f.draft.panel.querySelector = (s) => (s === '.custom-header' ? header : null);
  return state;
}

test('the unsaved reminder compares with what the panel looked like before anything was touched', () => {
  // 带分组表头的报表页：已保存的配置按分组记列顺序（同组的列编号相同），面板一打开领星就重新编号。两边的顺序对不上，但并没有未保存的调整
  const grouped = (f) => {
    f.draft.pvm.tableFullColumn[0].columnOrder = 1;
    f.draft.pvm.tableFullColumn[1].columnOrder = 0;
    f.draft.pvm.deepColumns = [col('a', { columnOrder: 0.5 }), col('b', { columnOrder: 0.5 })];
  };
  const f = presetFixture([col('a'), col('b')]);
  const native = nativeHeader(f);
  grouped(f);
  // 第一次打开：领星没标「变更」，面板里的就是已保存的那套
  f.remindUnsaved();
  assert.equal(f.S.strip, null, 'no false alarm while the page itself shows no change');
  assert.equal(f.S.clean, 'b|a');

  // 点了原生「取消」：草稿复原了，领星的标志却不会熄。重新打开时不能再提醒
  native.changed = true;
  f.remindUnsaved();
  assert.equal(f.S.strip, null, 'a restored draft is not reported again');

  // 点面板外面把抽屉关掉，改过的草稿留在面板里：重新打开时要提醒
  f.draft.pvm.tableFullColumn[1].visible = false;
  f.remindUnsaved();
  assert.match(f.S.strip.html, /还没保存的调整/);

  // 没见过这个面板没改动时的样子（一打开领星就标着变更）：已保存的配置和草稿每列的显示、固定一样，就不提醒
  const h = presetFixture([col('a'), col('b')]);
  nativeHeader(h).changed = true;
  grouped(h);
  h.remindUnsaved();
  assert.equal(h.S.strip, null, 'column numbers that do not line up are not a change');
  h.draft.pvm.deepColumns[1].visible = false;
  h.remindUnsaved();
  assert.match(h.S.strip.html, /还没保存的调整/);

  // 老式面板（没有原生顶栏、没有标志）：只能拿草稿和已保存的配置比。已保存配置里的列顺序编号和面板里的对不上，也不该误报
  const g = presetFixture([col('a'), col('b')]);
  nativeHeader(g).oldStyle = true;
  assert.equal(g.nativeChanged(g.draft), null);
  grouped(g);
  g.remindUnsaved();
  assert.equal(g.S.strip, null, 'column numbers that do not line up are not a change on an old-style panel either');
  g.draft.pvm.tableFullColumn[1].visible = false;
  g.remindUnsaved();
  assert.match(g.S.strip.html, /还没保存的调整/);

  // 保存之后：领星不一定会把「变更」标志熄掉，面板里现在是刚保存的那套，不能再提醒
  const k = presetFixture([col('a'), col('b')]);
  const kn = nativeHeader(k);
  k.draft.pvm.deepColumns = [col('a'), col('b')];
  k.remindUnsaved();
  assert.equal(k.S.clean, 'a|b');
  kn.changed = true;
  k.draft.pvm.tableFullColumn = [col('a'), col('c')];
  k.draft.pvm.deepColumns = [col('a'), col('c')];
  k.remindUnsaved();
  assert.equal(k.S.strip, null, 'a draft that was just saved is not reported as unsaved');
});

test('on an old-style panel the first opening in the page counts as the untouched state', () => {
  // 老式面板没有原生顶栏、没有「变更」标志；已保存配置里的列顺序编号和面板里的对不上
  const f = presetFixture([col('a'), col('b')]);
  nativeHeader(f).oldStyle = true;
  f.draft.pvm.tableFullColumn[0].columnOrder = 1;
  f.draft.pvm.tableFullColumn[1].columnOrder = 0;
  f.draft.pvm.deepColumns = [col('a', { columnOrder: 0.5 }), col('b', { columnOrder: 0.5 })];
  f.S.fresh = true;
  // 面板还在读配置：草稿没定型，先不记
  f.draft.pvm.loading = true;
  f.rememberClean(f.draft);
  assert.equal(f.S.clean, null);
  f.draft.pvm.loading = false;
  f.rememberClean(f.draft);
  assert.equal(f.S.clean, 'b|a');
  assert.equal(f.S.fresh, false);
  f.remindUnsaved();
  assert.equal(f.S.strip, null, 'no false alarm on the first opening');

  // 点面板外面把抽屉关掉，改过的草稿留在面板里：重新打开时要提醒
  f.draft.pvm.tableFullColumn[1].visible = false;
  f.remindUnsaved();
  assert.match(f.S.strip.html, /还没保存的调整/);

  // 点了原生「取消」之后重开：不再提醒
  f.draft.pvm.tableFullColumn[1].visible = true;
  f.S.strip = null;
  f.remindUnsaved();
  assert.equal(f.S.strip, null);
});

test('switching the column key on the same table counts as another panel', () => {
  // 产品表现的 ASIN、父ASIN、MSKU、SKU、SPU 维度共用同一个表格组件，切维度只是换列配置键（店铺维度才是另一个组件）
  const f = presetFixture([col('a'), col('b')]);
  const native = nativeHeader(f);
  const host = { customColumnKey: 'asin', _uid: 7, isDrawerVisible: false, tableColumn: [], $el: { getClientRects: () => [{}] } };
  f.context.document.querySelectorAll = (s) => (s === '.vxe-table--header-setting' ? [{ __vue__: host }] : []);
  f.draft.host = host;
  f.tick();
  assert.equal(f.S.host, host);
  assert.equal(f.S.fresh, true);
  // 抽屉关着时轮询不挂按钮；面板上下文由测试直接给出
  const reopen = () => { f.S.ctx = f.draft; };
  reopen();
  f.rememberClean(f.draft);
  assert.equal(f.S.clean, 'a|b');

  // 切到 MSKU 维度：同一个组件、另一个键。领星的「变更」标志在上个维度载入过模版之后一直亮着
  host.customColumnKey = 'msku';
  f.draft.pvm.tableFullColumn = [col('c'), col('d')];
  native.changed = true;
  f.tick();
  reopen();
  assert.equal(f.S.clean, null, 'the untouched look of the previous dimension is not carried over');
  assert.equal(f.S.fresh, true, 'this dimension has not been recorded in this page yet');
  f.rememberClean(f.draft);
  f.remindUnsaved();
  assert.equal(f.S.strip, null, 'no false alarm on the first opening of another dimension');
  assert.equal(f.S.clean, 'c|d');

  // 同一个维度再打开（比如点了原生「取消」之后）：还是拿它自己的样子比
  f.remindUnsaved();
  assert.equal(f.S.strip, null);
  f.draft.pvm.tableFullColumn[1].visible = false;
  f.remindUnsaved();
  assert.match(f.S.strip.html, /还没保存的调整/);

  // 回到 ASIN 维度：本页见过它，不是第一次打开
  host.customColumnKey = 'asin';
  f.draft.pvm.tableFullColumn = [col('a'), col('b')];
  f.tick();
  assert.equal(f.S.fresh, false);
});

test('column renumbering by the page right after a load is not taken as a manual change', () => {
  const f = presetFixture([col('a'), col('b'), col('c')]);
  const native = nativeHeader(f);
  const preset = { id: 'p1', name: '巡检', fixedCount: 0, columns: ['a', 'b'] };
  assert.equal(f.loadPreset(preset), true);
  native.changed = true;
  // 载入后领星按分组重新编号：按插件的算法，a、b 的先后换了
  f.draft.pvm.tableFullColumn[1].columnOrder = -1;
  f.detectDraftChange();
  assert.equal(f.S.manual, false);
  assert.doesNotMatch(f.S.strip.html, /手动调整/);

  // 稳定以后：下拉里这套模版标着「已载入」
  f.S.settle = 0;
  assert.match(f.tpRow(preset, 0, f.draft), /已载入/);
  // 这之后再动面板，才算手动调整
  f.draft.pvm.tableFullColumn[0].visible = false;
  f.detectDraftChange();
  assert.equal(f.S.manual, true);
  assert.match(f.S.strip.html, /之后有手动调整/);
  assert.doesNotMatch(f.tpRow(preset, 0, f.draft), /已载入/);
});

test('once the page has adjusted a loaded draft, the strip describes the final result', () => {
  // 带分组表头的页面（如发货结算报告）：模版没写分组表头「回款」、却留着它下面的子列。
  // 领星的规则是子列还显示时分组表头跟着显示，载入那一刻算出来的「隐藏 1 列」并不成立
  const f = presetFixture([col('refund', { columnOrder: 0 }), col('nowSettlement', { columnOrder: 1 })]);
  const preset = { id: 'p1', name: '回款明细', fixedCount: 0, columns: ['nowSettlement'] };
  assert.equal(f.loadPreset(preset, true), true);
  assert.match(f.S.strip.html, /^已导入并载入「回款明细」：隐藏 1 列/);
  // 领星把分组表头显示回来（放回原来的位置），还在「刚载入」的那段时间里
  f.draft.pvm.tableFullColumn[0].visible = true;
  f.draft.pvm.tableFullColumn[0].columnOrder = 0;
  f.draft.pvm.tableFullColumn[1].columnOrder = 1;
  f.detectDraftChange();
  assert.match(f.S.strip.html, /隐藏 1 列/, 'nothing is rewritten before the page is done');
  f.S.settle = 0;
  f.detectDraftChange();
  assert.equal(f.S.strip.html, '已导入并载入「回款明细」：与当前一致');
  assert.match(f.tpRow(preset, 0, f.draft), /已载入/);
  // 载入时模版缺列，重写后仍然写着
  const g = presetFixture([col('a'), col('b'), col('c'), col('d'), col('e')]);
  const wide = { id: 'p2', name: '巡检', fixedCount: 0, columns: ['a', 'b', 'c', 'd', 'gone'] };
  assert.equal(g.loadPreset(wide, false), true);
  assert.equal(g.S.strip.html, '已载入「巡检」：隐藏 1 列 · 缺 1 列已跳过');
  // 领星按自己的规则重新编号，列的先后变了
  g.draft.pvm.tableFullColumn[3].columnOrder = -1;
  g.detectDraftChange();
  g.S.settle = 0;
  g.detectDraftChange();
  assert.equal(g.S.strip.html, '已载入「巡检」：隐藏 1 列 · 顺序已调整 · 缺 1 列已跳过');
  // 这之后再动面板，才算手动调整
  g.draft.pvm.tableFullColumn[0].visible = false;
  g.detectDraftChange();
  assert.match(g.S.strip.html, /之后有手动调整/);
  assert.doesNotMatch(g.tpRow(wide, 0, g.draft), /已载入/);
  // 打开抽屉时发现面板里是一套模版：这种提示条只有模版名，没有改动说明
  const h = presetFixture([col('a'), col('b')], {
    'lxpcp.remote.v1': JSON.stringify([{ id: 'only-a', name: '只看A', fixedCount: 0, columns: ['a'] }]),
  });
  nativeHeader(h).changed = true;
  h.draft.pvm.tableFullColumn[1].visible = false;
  h.remindUnsaved();
  assert.equal(h.S.strip.html, '面板里现在是「只看A」');
  h.remindUnsaved();
  assert.equal(h.S.strip.html, '面板里现在是「只看A」', 'opening the panel again leaves this strip alone');
});

test('once the page no longer flags a change the loaded reminder goes away, even if the draft is unchanged', () => {
  const f = presetFixture([col('a'), col('b', { visible: false })]);
  const native = nativeHeader(f);
  assert.equal(f.loadPreset({ id: 'p1', name: '巡检', fixedCount: 0, columns: ['a'] }), true);
  native.changed = true;
  f.S.settle = 0;
  f.detectDraftChange();
  assert.ok(f.S.loaded);
  assert.equal(f.S.strip.act, '未保存，点「保存并应用」生效');

  // 点了原生「保存并应用」：草稿一个字没变，只是领星不再标「变更」
  native.changed = false;
  f.detectDraftChange();
  assert.equal(f.S.loaded, null);
  assert.equal(f.S.strip, null);
});

test('import and team presets reject eight effective fixed columns without changing the draft', () => {
  const columns = Array.from({length: 7}, (_, i) => 'col' + i);
  const f = presetFixture([...columns.map((id) => col(id)), col('forced', {forceFixed: true, fixed: 'left'})]);
  const source = {name: '七列固定', columns, fixedCount: 7};
  const before = JSON.stringify(f.draft.pvm.tableFullColumn);
  const plan = f.resolvePreset(source, f.draft.pvm);
  assert.equal(plan.fixed.size, 8);
  assert.match(f.tpRow(source, 0, f.draft), /超过 7 列上限.*不可用/);
  assert.equal(f.loadPreset(source), false);
  assert.match(f.S.strip.html, /超过 7 列上限/);

  f.openImport();
  f.readFile(fileOf(source.name, columns, 7));
  f.readers[0].onload();
  assert.match(f.dialog.innerHTML, /超过 7 列上限/);
  assert.match(f.dialog.innerHTML, /data-dlg-ok disabled/);
  assert.equal(f.writes.length, 0);
  assert.equal(JSON.stringify(f.draft.pvm.tableFullColumn), before);

  assert.equal(f.loadPreset({ ...source, fixedCount: 6 }), true);
  assert.equal(f.draft.pvm.tableFullColumn.filter((c) => c.fixed === 'left').length, 7);
  assert.equal(f.draft.pvm.tableFullColumn.find((c) => c.property === 'forced').fixed, 'left');
});

test('confirmation rechecks the fixed limit before replacing the previous preset', () => {
  const columns = Array.from({length: 7}, (_, i) => 'col' + i);
  const previous = JSON.stringify([{name: '原模版', columns: ['col0']}]);
  const f = presetFixture(columns.map((id) => col(id)), {'lxpcp.mine.v1': previous});
  f.openImport();
  f.readFile(fileOf('原模版', columns, 7));
  f.readers[0].onload();
  assert.match(f.dialog.innerHTML, /原模版.json/);
  f.draft.pvm.tableFullColumn.push(col('forced', {forceFixed: true, fixed: 'left'}));
  f.confirmImport();
  assert.match(f.dialog.innerHTML, /超过 7 列上限/);
  assert.match(f.dialog.innerHTML, /data-dlg-ok disabled/);
  assert.equal(f.writes.length, 0);
  assert.equal(f.getImportedPresets()[0].columns.length, 1);
});

test('confirmation imports only still-valid presets from a multi-preset file', () => {
  const f = presetFixture([col('volume'), col('profit')], {
    'lxpcp.mine.v1': JSON.stringify([{name: '利润', columns: ['profit']}]),
  });
  const text = JSON.stringify([
    {name: '利润', columns: ['volume', 'profit']},
    {name: '销量', columns: ['volume']},
  ]);
  f.openImport();
  f.readFile({name: '两套.json', text, size: Buffer.byteLength(text)});
  f.readers[0].onload();
  assert.match(f.dialog.innerHTML, /2 套模版/);
  f.draft.pvm.tableFullColumn.pop();
  f.confirmImport();
  assert.match(f.S.strip.html, /已导入 1 套模版/);
  assert.match(f.S.strip.html, /已跳过 1 套不可用模版/);
  assert.deepEqual(Array.from(f.getImportedPresets(), (p) => [p.name, ...p.columns]), [
    ['利润', 'profit'], ['销量', 'volume'],
  ]);
  assert.equal(f.S.loaded, null);
});

test('the fixed column limit follows the panel: 5 or 4 on some pages, 7 by default', () => {
  const columns = Array.from({length: 6}, (_, i) => 'col' + i);
  const f = presetFixture(columns.map((id) => col(id)));
  const source = {name: '六列固定', columns, fixedCount: 6};
  assert.equal(f.fixedLimit(f.draft), 7);
  assert.equal(f.loadPreset(source), true);

  f.draft.host.customConfig = { limitFix: 5 };
  assert.equal(f.fixedLimit(f.draft), 5);
  assert.match(f.tpRow(source, 0, f.draft), /超过 5 列上限.*不可用/);
  assert.equal(f.loadPreset({ ...source, fixedCount: 5 }), true);

  f.draft.host.customConfig = { limitFix: 4 };
  assert.equal(f.loadPreset({ ...source, fixedCount: 5 }), false);
  assert.match(f.S.strip.html, /超过 4 列上限/);
  f.draft.host.customConfig = { limitFix: 0 };
  assert.equal(f.fixedLimit(f.draft), 7, 'a panel without a limit keeps the default');
});

test('a preset only shows on the page it was made for', () => {
  const f = presetFixture([col('quantity')]);
  const builtinOn = (key, path) => Array.from(f.presetsFor({ customColumnKey: key }, path).builtin, (p) => p.id);
  assert.deepEqual(builtinOn('board-performance-custom-table', '/erp/mreport/manageBoard'), ['tongyong-1209-sale-board']);
  assert.deepEqual(builtinOn('t-product-expression-new-asin', productPath), ['tongyong-1208']);
  // 别的页面不出现。产品表现的其他维度里只有 1208（和 0.4.x 一样，列对不上时显示「不可用」）；统计模版只在自己那个维度出现
  assert.equal(builtinOn('new-msku-key-1', '/erp/mreport/ProfitStatisticsNew').length, 0);
  assert.deepEqual(builtinOn('t-product-expression-new-sku', productPath), ['tongyong-1208']);
  assert.deepEqual(builtinOn('t-product-expression-new-asin', '/erp/other'), []);

  // page 和 path 都写时两个都要对上；path 认下级地址，不认只是开头相同的地址
  const scoped = { id: 'x', name: 'x', fixedCount: 0, columns: ['quantity'], page: 'k', path: '/erp/a' };
  assert.equal(f.appliesTo(scoped, { customColumnKey: 'k' }, '/erp/a'), true);
  assert.equal(f.appliesTo(scoped, { customColumnKey: 'k' }, '/erp/a/detail'), true);
  assert.equal(f.appliesTo(scoped, { customColumnKey: 'k' }, '/erp/ab'), false);
  assert.equal(f.appliesTo(scoped, { customColumnKey: 'k2' }, '/erp/a'), false);
  // page、path 都不写的模版不限页面
  assert.equal(f.appliesTo({ ...scoped, page: undefined, path: undefined }, { customColumnKey: 'k2' }, '/erp/ab'), true);
});

test('presets saved by the old script belong to the product page', () => {
  const f = presetFixture([col('quantity')], {
    'lxpcp.remote.v1': JSON.stringify([{ name: '旧清单', columns: ['quantity'] }]),
    'lxpcp.imported.v2': JSON.stringify([{ name: '旧导入', columns: ['quantity'] }]),
  });
  const product = { customColumnKey: 't-product-expression-new-asin' };
  assert.deepEqual(Array.from(f.presetsFor(product, productPath).remote, (p) => p.name), ['旧清单']);
  assert.deepEqual(Array.from(f.presetsFor(product, productPath + '/asin').imported, (p) => p.name), ['旧导入']);
  const other = f.presetsFor({ customColumnKey: 'new-msku-key-2' }, '/erp/mreport/ProfitStatisticsNew');
  assert.equal(other.remote.length, 0);
  assert.equal(other.imported.length, 0);
});

test('the four statistics presets load on their own pages with the agreed fixed columns', () => {
  const agreed = [
    ['tongyong-1209-sale-board', 'board-performance-custom-table', 18, 2],
    ['tongyong-1209-asin360', 't-product-expression-detail-new', 26, 2],
    ['tongyong-1209-sale-analysis', 'new-sale-analysis-column-v3', 19, 2],
    ['tongyong-1209-settle-profit', 'new-msku-key-2', 21, 5],
  ];
  for (const [id, page, count, fixedCount] of agreed) {
    const f = presetFixture([]);
    const preset = f.BUILTIN.find((p) => p.id === id);
    assert.ok(preset, `缺内置模版 ${id}`);
    assert.equal(preset.name, '通用模板1209');
    assert.equal(preset.page, page);
    assert.equal(preset.columns.length, count);
    assert.equal(new Set(preset.columns).size, count, `${id} 的列有重复`);
    assert.ok(preset.columns.every((c) => typeof c === 'string' && /^[A-Za-z0-9_]+$/.test(c)));

    f.draft.pvm.tableFullColumn = preset.columns.map((c) => col(c));
    f.draft.host.customColumnKey = page;
    assert.deepEqual(Array.from(f.presetsFor(f.draft.host, '/erp/any').builtin, (p) => p.id), [id]);
    assert.equal(f.loadPreset(preset), true);
    const shown = f.draft.pvm.tableFullColumn.filter((c) => c.visible);
    assert.equal(shown.length, count);
    assert.deepEqual(shown.slice(0, fixedCount).map((c) => c.property), preset.columns.slice(0, fixedCount));
    assert.equal(shown.filter((c) => c.fixed === 'left').length, fixedCount);
  }
});

test('builtin preset loads exactly 44 columns with five fixed and preserves the system column', () => {
  const f = presetFixture([]);
  const [builtin] = f.BUILTIN;
  const system = { visible: true, fixed: 'left' };
  const pvm = f.draft.pvm;
  pvm.tableFullColumn = [system, ...Array.from(builtin.columns, (id) => col(id)), col('other')];
  f.draft.checkVm = { set visibleColumns(ids) { system.visible = ids.includes(system.property); } };
  const result = f.applyToDraft(f.resolvePreset(builtin, pvm), f.draft);
  assert.equal(result.after.columns.length, 44);
  assert.deepEqual(Array.from(result.after.columns), Array.from(builtin.columns));
  assert.deepEqual([...result.after.fixed], Array.from(builtin.columns.slice(0, 5)));
  assert.equal(system.visible, true);
});

test('an imported preset stays on the page where it was imported', () => {
  const f = presetFixture([col('quantity'), col('profit')]);
  const importedOn = (path) => f.presetsFor(f.draft.host, path).imported;
  const pick = (name, columns) => {
    f.openImport();
    f.readFile(fileOf(name, columns));
    f.readers[f.readers.length - 1].onload();
    f.confirmImport();
  };
  f.context.location = { pathname: '/erp/a' };
  pick('巡检', ['quantity']);
  assert.deepEqual(Array.from(f.getImportedPresets(), (p) => [p.name, p.page, p.path]), [['巡检', 'asin', '/erp/a']]);

  // 另一个页面看不到它；同名再导入一套，是另一个页面的
  f.context.location = { pathname: '/erp/b' };
  assert.equal(importedOn('/erp/b').length, 0);
  pick('巡检', ['profit']);
  assert.equal(importedOn('/erp/a').length, 1);
  assert.equal(importedOn('/erp/b').length, 1);

  // 回到原来的页面：同名覆盖只动这个页面的那套（被覆盖的那套挪到末尾）
  f.context.location = { pathname: '/erp/a' };
  pick('巡检', ['quantity', 'profit']);
  assert.deepEqual(
    Array.from(f.getImportedPresets(), (p) => [p.path, ...p.columns]).sort(),
    [['/erp/a', 'quantity', 'profit'], ['/erp/b', 'profit']]
  );
});

test('exported files record their page, and importing one from another page says so', () => {
  const f = presetFixture([col('quantity'), col('profit')], undefined, undefined, '/erp/a');
  const text = JSON.stringify(f.buildBundle(f.draft, [{ name: '巡检', fixedCount: 1, columns: ['quantity', 'profit'] }]));
  const bundle = JSON.parse(text);
  assert.equal(bundle.erpColumnKey, 'asin');
  assert.equal(bundle.pagePath, '/erp/a');
  assert.match(bundle.note, /同一个页面/);

  // 同一个页面导入：没有提示
  f.openImport();
  f.readFile({ name: '巡检.json', text, size: 100 });
  f.readers[0].onload();
  assert.equal(f.S.dialog.notes.length, 0);

  // 别的页面导入：提示一下，导入后归当前页面
  f.closeDialog();
  f.openImport();
  f.context.location = { pathname: '/erp/b' };
  f.readFile({ name: '巡检.json', text, size: 100 });
  f.readers[1].onload();
  assert.match(f.S.dialog.notes.join(''), /来自别的页面或维度/);
  f.confirmImport();
  assert.deepEqual(Array.from(f.getImportedPresets(), (p) => [p.page, p.path]), [['asin', '/erp/b']]);
});

test('the team list publishes presets per page and overrides a builtin preset with the same id', async () => {
  const manifest = {
    version: 2,
    presets: [{ name: '产品表现新', columns: ['quantity'] }],
    pages: {
      'board-performance-custom-table': [{ id: 'tongyong-1209-sale-board', name: '看板改版', columns: ['quantity'] }],
      'new-msku-key-2': [{ name: '结算利润', columns: ['quantity'] }],
    },
  };
  const f = presetFixture([col('quantity')], {}, async () => ({ ok: true, json: async () => manifest }));
  await f.refreshRemotePresets(true);
  const names = (list) => Array.from(list, (p) => p.name);

  // 看板：远端有同 id 的，内置那套让位
  const board = f.presetsFor({ customColumnKey: 'board-performance-custom-table' }, '/erp/mreport/manageBoard');
  assert.deepEqual(names(board.remote), ['看板改版']);
  assert.equal(board.builtin.length, 0);
  // 结算利润：远端和内置各一套
  const profit = f.presetsFor({ customColumnKey: 'new-msku-key-2' }, '/erp/mreport/ProfitStatisticsNew');
  assert.deepEqual(names(profit.remote), ['结算利润']);
  assert.deepEqual(names(profit.builtin), ['通用模板1209']);
  // presets 那一组是产品表现的
  const product = f.presetsFor({ customColumnKey: 't-product-expression-new-asin' }, productPath);
  assert.deepEqual(names(product.remote), ['产品表现新']);
  assert.deepEqual(names(product.builtin), ['通用模板1208']);
  assert.equal(f.presetsFor({ customColumnKey: 't-product-expression-new-asin' }, '/erp/other').remote.length, 0);

  // 只写 pages 的清单也认
  const g = presetFixture([col('quantity')], {}, async () => ({
    ok: true,
    json: async () => ({ version: 2, presets: [], pages: manifest.pages }),
  }));
  await g.refreshRemotePresets(true);
  assert.equal(g.getRemotePresets().length, 2);
});

test('failed team cache write keeps the previous sync time and permits retry', async () => {
  const cacheKey = 'lxpcp.remote.v1';
  const timeKey = 'lxpcp.remote.at.v1';
  const old = JSON.stringify([{ name: '旧清单', columns: ['quantity'] }]);
  const f = presetFixture([], { [cacheKey]: old, [timeKey]: '1' }, async () => ({
    ok: true,
    json: async () => ({ presets: [{ name: '新清单', columns: ['profit'] }] }),
  }));
  f.rejectWritesTo(cacheKey);
  await f.refreshRemotePresets(false);
  assert.equal(f.storage.get(cacheKey), old);
  assert.equal(f.storage.get(timeKey), '1');
  assert.deepEqual(f.writes, [cacheKey]);

  f.rejectWritesTo(null);
  await f.refreshRemotePresets(false);
  assert.equal(JSON.parse(f.storage.get(cacheKey))[0].name, '新清单');
  assert.ok(Number(f.storage.get(timeKey)) > 1);
  assert.deepEqual(f.writes, [cacheKey, cacheKey, timeKey]);
});

test('install links in both READMEs point at the published userscript', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.ok(readme.includes(rawUrl));
  const rootReadme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
  assert.ok(rootReadme.includes(rawUrl));
});

// 抽屉关上再打开（简化成插件状态上的两个动作：关上时状态从头开始，打开时走 onDrawerOpen）
function closeDrawer(f) {
  f.resetState();
  f.S.drawerOpen = false;
}

test('after a preset is saved, opening the panel again does not report an unsaved change', () => {
  // 独立评审指出的：保存后领星不一定会把「变更」标志熄掉，老式面板根本没有这个标志。
  // 只拿「面板没改动时的样子」比，会把刚保存的说成「还没保存」
  const run = (style) => {
    const f = presetFixture([col('a'), col('b')]);
    f.draft.pvm.deepColumns = [col('a'), col('b')];
    const native = nativeHeader(f);
    if (style === 'old') native.oldStyle = true;
    if (style === 'lit') native.changed = true; // 一打开领星就标着变更的页面
    f.S.fresh = true;
    f.onDrawerOpen();
    assert.equal(f.S.strip, null);
    assert.equal(f.S.clean, 'a|b');
    // 载入一套模版，点原生「保存并应用」：领星保存后关掉抽屉
    assert.equal(f.loadPreset({ id: 'p1', name: '只看A', fixedCount: 0, columns: ['a'] }, false), true);
    closeDrawer(f);
    assert.equal(f.S.strip, null);
    // 保存后的样子：草稿和已保存的配置都是只显示 a；标志还亮着（或者没有标志）
    f.draft.pvm.tableFullColumn = [col('a'), col('b', { visible: false })];
    f.draft.pvm.deepColumns = [col('a'), col('b', { visible: false })];
    if (style !== 'old') native.changed = true;
    f.onDrawerOpen();
    assert.equal(f.S.strip, null, style + ': a draft that was just saved is not reported');
    // 这之后载入另一套、点面板外面关掉：没保存的草稿还是要提醒
    assert.equal(f.loadPreset({ id: 'p2', name: '两列都看', fixedCount: 0, columns: ['a', 'b'] }, false), true);
    closeDrawer(f);
    f.onDrawerOpen();
    assert.match(f.S.strip.html, /还没保存的调整/, style + ': an unsaved draft is still reported after a save');
  };
  ['flag-stays-lit', 'old', 'lit'].forEach(run);
});

test('showing a hidden fixed column and unfixing it counts as a change', () => {
  // 领星里取消勾选不会清掉固定标记：已保存的配置里有「隐藏但还标着固定」的列。
  // 它和「显示、不固定」不能记成同一个样子，否则残留草稿把它显示出来时发现不了
  const f = presetFixture([col('a'), col('b', { visible: false, fixed: 'left' })]);
  f.draft.pvm.deepColumns = [col('a'), col('b', { visible: false, fixed: 'left' })];
  f.S.fresh = true;
  f.onDrawerOpen();
  assert.equal(f.S.strip, null);
  closeDrawer(f);
  f.draft.pvm.tableFullColumn[1].visible = true;
  f.draft.pvm.tableFullColumn[1].fixed = undefined;
  nativeHeader(f).changed = true;
  f.onDrawerOpen();
  assert.match(f.S.strip.html, /还没保存的调整/);
});

test('the unsaved check waits until the panel has finished loading', () => {
  const f = presetFixture([col('a'), col('b')]);
  const native = nativeHeader(f);
  f.S.fresh = true;
  f.onDrawerOpen();
  assert.equal(f.S.clean, 'a|b');
  closeDrawer(f);
  // 改过的草稿留在面板里；重新打开时面板还在读配置
  f.draft.pvm.tableFullColumn[1].visible = false;
  native.changed = true;
  f.draft.pvm.loading = true;
  f.onDrawerOpen();
  assert.equal(f.S.remindPending, true);
  assert.equal(f.S.strip, null, 'nothing is concluded while the panel is loading');
  // 读完了：补上那一次查看
  f.draft.pvm.loading = false;
  f.remindWhenReady();
  assert.equal(f.S.remindPending, false);
  assert.match(f.S.strip.html, /还没保存的调整/);

  // 还没来得及看就载入了模版：保留载入的提示条，不被覆盖
  const g = presetFixture([col('a'), col('b')]);
  g.draft.pvm.loading = true;
  g.onDrawerOpen();
  g.draft.pvm.loading = false;
  g.loadPreset({ id: 'p1', name: '巡检', fixedCount: 0, columns: ['a'] }, false);
  g.remindWhenReady();
  assert.equal(g.S.remindPending, false);
  assert.match(g.S.strip.html, /^已载入「巡检」/);
  // 再轮询也不会反复去查
  g.remindWhenReady();
  assert.match(g.S.strip.html, /^已载入「巡检」/);
});

test('on an old-style panel without a saved configuration the first opening still counts as the untouched state', () => {
  const f = presetFixture([col('a'), col('b')]);
  nativeHeader(f).oldStyle = true;
  f.S.fresh = true;
  f.onDrawerOpen();
  assert.equal(f.S.clean, 'a|b');
  closeDrawer(f);
  f.onDrawerOpen();
  assert.equal(f.S.strip, null, 'an untouched draft is not reported');
  assert.equal(f.S.clean, 'a|b', 'the baseline is kept when there is no saved configuration to compare with');
  f.draft.pvm.tableFullColumn[1].visible = false;
  closeDrawer(f);
  f.onDrawerOpen();
  assert.match(f.S.strip.html, /还没保存的调整/);
});

test('a panel that had a preset loaded before its first look is no longer treated as first opened', () => {
  const f = presetFixture([col('a'), col('b')]);
  const host = { customColumnKey: 'asin', _uid: 7, isDrawerVisible: false, tableColumn: [], $el: { getClientRects: () => [{}] } };
  f.context.document.querySelectorAll = (s) => (s === '.vxe-table--header-setting' ? [{ __vue__: host }] : []);
  f.draft.host = host;
  f.tick();
  assert.equal(f.S.fresh, true);
  f.draft.pvm.loading = true;
  f.S.drawerOpen = true;
  f.onDrawerOpen();
  assert.equal(f.S.clean, null, 'the draft is not settled yet');
  f.draft.pvm.loading = false;
  f.S.ctx = f.draft;
  assert.equal(f.loadPreset({ id: 'p1', name: '巡检', fixedCount: 0, columns: ['a'] }, false), true);
  // 切到别的维度再切回来：不算第一次打开，没保存的草稿不会被记成「没改动时的样子」
  f.S.drawerOpen = false;
  host.customColumnKey = 'msku';
  f.tick();
  host.customColumnKey = 'asin';
  f.tick();
  assert.equal(f.S.fresh, false);
  assert.deepEqual(Array.from(f.S.seen), ['asin#7']);
});

test('the loaded reminder only goes away on its own once the page has flagged the change', () => {
  // 有的页面载入后不亮「变更」标志：不能拿「没亮」当成已保存，否则下一轮提示条就没了
  const f = presetFixture([col('a'), col('b', { visible: false })]);
  nativeHeader(f);
  assert.equal(f.loadPreset({ id: 'p1', name: '巡检', fixedCount: 0, columns: ['a'] }, false), true);
  f.S.settle = 0;
  f.detectDraftChange();
  assert.match(f.S.strip.html, /^已载入「巡检」/, 'the strip stays while the page never flags anything');
});

test('a strip the user closed is not brought back when the page adjusts the loaded draft', () => {
  const f = presetFixture([col('refund', { columnOrder: 0 }), col('nowSettlement', { columnOrder: 1 })]);
  assert.equal(f.loadPreset({ id: 'p1', name: '回款明细', fixedCount: 0, columns: ['nowSettlement'] }, false), true);
  f.S.strip = null; // 点了 ×
  f.draft.pvm.tableFullColumn[0].visible = true;
  f.detectDraftChange();
  f.S.settle = 0;
  f.detectDraftChange();
  assert.equal(f.S.strip, null);
  assert.equal(f.S.loadedStrip.html, '已载入「回款明细」：顺序已调整', 'the text kept for later is still corrected');
});

test('on the product page an imported preset belongs to the whole page, as before 0.5.0', () => {
  // 产品表现的几个维度各有一个列配置键。在一个维度导入的，别的维度也看得到（列对不上时显示「不可用」），和 0.4.x 一样
  const f = presetFixture([col('a'), col('b')]);
  const pick = (name, columns) => {
    f.openImport();
    f.readFile(fileOf(name, columns));
    f.readers[f.readers.length - 1].onload();
    f.confirmImport();
  };
  pick('巡检', ['a']);
  assert.deepEqual(Array.from(f.getImportedPresets(), (p) => [p.name, p.page, p.path]), [['巡检', undefined, productPath]]);
  const otherDimension = { customColumnKey: 't-product-expression-new-parent_asin' };
  assert.equal(f.presetsFor(otherDimension, productPath).imported.length, 1);
  assert.equal(f.presetsFor(otherDimension, '/erp/other').imported.length, 0);
  // 同名覆盖按整个页面算
  f.draft.host = otherDimension;
  f.loadPreset({ id: 'x', name: '临时', fixedCount: 0, columns: ['a', 'b'] }, false);
  pick('巡检', ['a', 'b']);
  assert.deepEqual(Array.from(f.getImportedPresets(), (p) => [p.name, ...p.columns]), [['巡检', 'a', 'b']]);
  // 复制出来的模版不带 page：贴进 presets 后各个维度都能看到
  const copied = [];
  f.context.navigator = { clipboard: { writeText: (text) => (copied.push(text), Promise.resolve()) } };
  f.copyCurrentJson();
  assert.equal(JSON.parse(copied[0])[0].page, undefined);
  // 别的页面照旧按列配置键区分，复制出来带着 page
  const g = presetFixture([col('a')], {}, undefined, '/erp/a');
  g.context.navigator = { clipboard: { writeText: (text) => (copied.push(text), Promise.resolve()) } };
  g.copyCurrentJson();
  assert.equal(JSON.parse(copied[1])[0].page, 'asin');
});

test('a team list file that keeps presets under pages can be imported', () => {
  const f = presetFixture([col('a'), col('b')]);
  const text = JSON.stringify({
    version: 2,
    presets: [],
    pages: { asin: [{ name: '看A', columns: ['a'] }], other: [{ name: '别的页面', columns: ['zzz'] }] },
  });
  const r = f.parseBundle(text, f.draft);
  assert.deepEqual(Array.from(r.presets, (p) => [p.name, p.issue ? '不可用' : '可导入']), [
    ['看A', '可导入'],
    ['别的页面', '不可用'],
  ]);
  f.openImport();
  f.readFile({ name: 'presets.json', text, size: 100 });
  f.readers[0].onload();
  assert.match(f.S.dialog.notes.join(''), /已跳过 1 套不可用模版/);
  f.confirmImport();
  assert.deepEqual(Array.from(f.getImportedPresets(), (p) => [p.name, p.page]), [['看A', undefined]], 'imported on the product page: the whole page');
  assert.equal(f.parseBundle('{"version": 2, "pages": {}}', f.draft).error, '文件里没有模版');
  assert.equal(f.parseBundle('{"foo": 1}', f.draft).error, '文件里没找到模版（缺 presets 字段）');
});

test('the native header wins over the one the script added, and none is added while the panel loads', () => {
  const f = presetFixture([]);
  const native = { id: 'native' };
  const own = { id: 'own' };
  const panelOf = (hasNative) => ({
    querySelector: (s) => (s === '.custom-header:not(.lxpcp-synth)' ? (hasNative ? native : null) : own),
  });
  const none = { querySelector: () => null };
  assert.equal(f.findHeader(panelOf(true), true), native, 'a native header is used even while the panel loads');
  // 老式面板：用脚本自己补的那一条
  assert.equal(f.findHeader(panelOf(false), true), own);
  assert.equal(f.findHeader(panelOf(false), false), own);
  // 一条顶栏都还没有：读配置时先不补，等下一轮（原生顶栏可能还没渲染出来）；不读配置了就是真没有，由调用方补一条
  assert.equal(f.findHeader(none, true), false, 'wait for the next poll');
  assert.equal(f.findHeader(none, false), null, 'no header at all: the caller adds one');
});

test('a retired old version that removed the shared style sheet gets it back', () => {
  const { context, window } = loadUserscript();
  let style = null;
  context.document.getElementById = (id) => (id === 'lxpcp-style' ? style : null);
  context.document.head = {
    appendChild(el) {
      style = el;
    },
  };
  context.document.createElement = () => ({
    remove() {
      style = null;
    },
  });
  context.document.querySelectorAll = () => [];
  vm.createContext(context);
  vm.runInContext(user.replace(/\}\)\(\);\s*$/, 'window.fixture = { injectStyle, ownEntry }; })();'), context);
  // 本版挂上面板时插入的样式
  window.fixture.injectStyle();
  const ownStyle = style;
  assert.ok(ownStyle);
  // 0.4.4 在本版之后启动：启动时插入同名的样式节点，卸载时会删掉它
  vm.runInContext(
    fakeOld
      .replace('const dispose = () => {', "const dispose = () => { const st = document.getElementById('lxpcp-style'); if (st) st.remove();")
      .replace(
        "window.__lxpcp = { version: '0.4.4', dispose };",
        "if (!document.getElementById('lxpcp-style')) { const st = document.createElement('style'); st.id = 'lxpcp-style'; document.head.appendChild(st); } window.__lxpcp = { version: '0.4.4', dispose };"
      ),
    context
  );
  assert.equal(window.__lxpcp.version, '0.4.4');
  assert.equal(style, ownStyle, 'the old version found the sheet already there and did not add another');
  // 本版巡查时把旧版卸掉：旧版删了样式节点，本版补回来
  window.fixture.ownEntry();
  assert.equal(window.__lxpcp.version, meta('version'));
  assert.ok(style && style !== ownStyle, 'the style sheet is added again for this version');
  window.__lxpcp.teardown();
});
