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
  assert.equal(meta('name'), '领星产品表现 列模板一键应用');
  assert.equal(meta('namespace'), 'https://github.com/wrangler1024/crossborder-userscripts');
  assert.equal(meta('match'), 'https://erp.lingxing.com/erp/productExpressionNew*');
  assert.equal(meta('run-at'), 'document-idle');
  assert.equal(meta('grant'), 'none');
  assert.equal(meta('sandbox'), 'raw');
  assert.equal(meta('updateURL'), rawUrl);
  assert.equal(meta('downloadURL'), rawUrl);
  assert.match(user, /^\/\/ @noframes\s*$/m);
  // 只在产品表现页生效：@match 恰好一行，不引入外部脚本，不放行别的域名
  assert.equal((user.match(/^\/\/ @match\s+/gm) || []).length, 1);
  assert.doesNotMatch(user, /^\/\/ @(require|include|connect)\s+/m);
  assert.doesNotMatch(user, /http:\/\//);
  // 代码里的版本常量与头部一致，导出的配置文件才带对版本
  assert.ok(user.includes(`const SCRIPT_VERSION = '${version}';`));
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
  assert.equal(data.version, 1);
  assert.ok(Array.isArray(data.presets));
  const ids = new Set();
  for (const preset of data.presets) {
    assert.equal(typeof preset.id, 'string');
    assert.ok(preset.id);
    assert.ok(!ids.has(preset.id), `重复的模版 id：${preset.id}`);
    ids.add(preset.id);
    assert.equal(typeof preset.name, 'string');
    assert.ok(preset.name);
    assert.ok(Number.isInteger(preset.fixedCount) && preset.fixedCount >= 0 && preset.fixedCount <= 7);
    assert.ok(Array.isArray(preset.columns) && preset.columns.length > 0);
    assert.ok(preset.columns.every((column) => typeof column === 'string' && /^[A-Za-z0-9_]+$/.test(column)));
    // 同一列写两遍时脚本只算一列，写清单时就别重复
    assert.equal(new Set(preset.columns).size, preset.columns.length, `${preset.name} 的列有重复`);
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
  });
  const timers = [];
  const context = {
    window,
    document,
    location: { pathname: '/erp/productExpressionNew' },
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
  return { context, window, listeners, timers };
}

test('injecting the script adds one set of global listeners and dispose removes all of them', () => {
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

  window.__lxpcp.dispose();
  assert.equal(listeners.length, 0);
  assert.equal(timers.filter(Boolean).length, 0);
  assert.equal(window.__lxpcp, undefined);
});

test('outside the product page the script stays idle', () => {
  const { context, window, listeners, timers } = loadUserscript();
  context.location = { pathname: '/erp/saleAnalysis' };
  let asked = 0;
  context.document.querySelectorAll = () => {
    asked += 1;
    return [];
  };
  vm.createContext(context);
  vm.runInContext(user, context);
  // 领星是单页应用：站内跳到别的页面后脚本还在运行，但不能去找那个页面的列设置
  assert.equal(asked, 0);
  timers.filter(Boolean)[0].fn();
  assert.equal(asked, 0);
  assert.equal(listeners.length, 3);
  window.__lxpcp.dispose();
});

function presetFixture(columns, seed = {}, fetch) {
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
  const pvm = { tableFullColumn: columns };
  const draft = { host: { customColumnKey: 'asin' }, panel: { __vue__: pvm }, pvm };
  vm.createContext(context);
  vm.runInContext(user.replace(/\}\)\(\);\s*$/, `
    window.fixture = { S, BUILTIN, openImport, closeDialog, readFile, confirmImport, loadPreset, tpRow,
      deleteImported, getImportedPresets, resolvePreset, isDraftPreset, applyToDraft, refreshRemotePresets };
  })();`), context);
  const api = window.fixture;
  const dialog = { classList: { toggle() {} }, innerHTML: '' };
  api.S.ctx = draft;
  api.S.els.dlgwrap = dialog;
  return {
    ...api, draft, dialog, storage, writes, readers,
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
  assert.equal(f.isDraftPreset(actual, f.draft.pvm), true);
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
  assert.equal(f.isDraftPreset(plan, f.draft.pvm), false);
  f.applyToDraft(plan, f.draft);
  assert.deepEqual(Array.from(plan.columns), ['operation', 'quantity', 'asin']);
  assert.deepEqual([...plan.fixed], ['operation']);
  assert.equal(f.isDraftPreset(plan, f.draft.pvm), true);
  f.draft.pvm.tableFullColumn[0].columnOrder = -1;
  assert.equal(f.isDraftPreset(plan, f.draft.pvm), false);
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
