'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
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
  assert.doesNotMatch(user, /^\/\/ @(require|include)\s+/m);
  // 代码里的版本常量与头部一致，导出的配置文件才带对版本
  assert.ok(user.includes(`const SCRIPT_VERSION = '${version}';`));
});

test('userscript only changes the panel draft and never calls the save API itself', () => {
  assert.doesNotMatch(user, /\bsetCustomColumn(New)?\s*\(/);
  assert.doesNotMatch(user, /\bhandleConfim\s*\(/);
  assert.doesNotMatch(user, /\brestoreCustom\s*\(/);
  assert.doesNotMatch(user, /location\.reload\s*\(/);
  assert.doesNotMatch(user, /window\.confirm\s*\(/);
  // 唯一的外部请求是团队模版清单
  assert.equal((user.match(/\bfetch\s*\(/g) || []).length, 1);
  assert.match(user, new RegExp(`const REMOTE_PRESETS_URL =\\s*'${presetsUrl.replaceAll('.', '\\.')}'`));
});

test('team preset list is a valid preset manifest', () => {
  const data = JSON.parse(fs.readFileSync(path.join(root, 'presets.json'), 'utf8'));
  assert.equal(data.version, 1);
  assert.ok(Array.isArray(data.presets));
  for (const preset of data.presets) {
    assert.equal(typeof preset.id, 'string');
    assert.ok(preset.id);
    assert.equal(typeof preset.name, 'string');
    assert.ok(preset.name);
    assert.ok(Number.isInteger(preset.fixedCount) && preset.fixedCount >= 0 && preset.fixedCount <= 7);
    assert.ok(Array.isArray(preset.columns) && preset.columns.length > 0);
    assert.ok(preset.columns.every((column) => typeof column === 'string' && /^[A-Za-z0-9_]+$/.test(column)));
  }
});

test('install links in both READMEs point at the published userscript', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.ok(readme.includes(rawUrl));
  const rootReadme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
  assert.ok(rootReadme.includes(rawUrl));
});
