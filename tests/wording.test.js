// Product wording: the lock button says 家長管理, and old 成人/孩童 labels are gone from user-facing text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const files = [
  'public/family.html', 'public/v95_parent_client.js', 'src/v95_parent_api.js', 'src/v95_kids_api.js',
  ...readdirSync('site-public').filter(f => f.endsWith('.html')).map(f => 'site-public/' + f),
  ...readdirSync('kids-public').filter(f => f.endsWith('.html')).map(f => 'kids-public/' + f)
];

test('No old 成人 / 孩童 labels in user-facing files', () => {
  for (const f of files) {
    const t = readFileSync(f, 'utf8');
    assert.ok(!/成人|孩童/.test(t), f + ' still contains 成人 or 孩童');
  }
});

test('Parent page lock button and messages use 家長管理', () => {
  const family = readFileSync('public/family.html', 'utf8');
  assert.ok(family.includes('id="lock" class="secondary" type="button">鎖定家長管理</button>'));
  const client = readFileSync('public/v95_parent_client.js', 'utf8');
  for (const s of ['家長管理保持鎖定', '家長管理尚未驗證', '伺服器未核發家長管理權限', '請先完成個人助理登入']) assert.ok(client.includes(s), s);
  const api = readFileSync('src/v95_parent_api.js', 'utf8');
  for (const s of ['NELUUN 家長管理安全驗證', '已寄出家長管理驗證碼', '家長管理已鎖定', '請先在個人助理入口用 Email 登入']) assert.ok(api.includes(s), s);
});

test('System check names the two sites 個人助理站 and 學習助理站', () => {
  const family = readFileSync('public/family.html', 'utf8');
  for (const s of ['個人助理站密鑰指紋', '學習助理站密鑰指紋', '學習助理站網址尚未設定']) assert.ok(family.includes(s), s);
});

test('Public site calls the personal assistant 個人助理 and states it is for grown-ups', () => {
  for (const f of ['index', 'terms', 'privacy']) {
    const t = readFileSync(`site-public/${f}.html`, 'utf8');
    assert.ok(t.includes('供大人使用'), f);
  }
});
