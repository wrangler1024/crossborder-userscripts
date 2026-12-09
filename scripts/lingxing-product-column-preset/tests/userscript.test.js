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

test('install links in both READMEs point at the published userscript', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.ok(readme.includes(rawUrl));
  const rootReadme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
  assert.ok(rootReadme.includes(rawUrl));
});
