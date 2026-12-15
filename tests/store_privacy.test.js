import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const support = readFileSync('site-public/support.html', 'utf8');
const family = readFileSync('public/family.html', 'utf8');
const doc = readFileSync('docs/STORE_PRIVACY_ANSWERS.md', 'utf8');

test('Web deletion resource has a stable anchor and describes the self-service path', () => {
  assert.match(support, /<h2 id="delete">自行刪除帳號與資料<\/h2>/);
  assert.ok(doc.includes('https://neluun.app/support.html#delete'));
  const section = support.split('id="delete"')[1].split('<h2')[0];
  assert.ok(section.includes('刪除帳號與所有資料'));
  assert.ok(family.includes('<summary>刪除帳號與所有資料</summary>'));
});

test('In-app deletion endpoint exists and confirms by email', () => {
  assert.ok(family.includes("/api/account/delete"));
  assert.ok(family.includes('confirmEmail'));
});

test('Store answers cover every kids table and state no tracking', () => {
  for (const word of ['Cloudflare', 'Resend', 'Tracking', 'small AI']) assert.ok(doc.includes(word), word);
  const privacy = readFileSync('site-public/kids-privacy.html', 'utf8');
  assert.match(privacy, /不使用分析或追蹤工具/);
  assert.ok(doc.includes('| Tracking / advertising / third-party analytics | None |'));
});

test('Store doc holds no real identifier or secret', () => {
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(doc));
  assert.ok(!/re_[A-Za-z0-9]{16,}/.test(doc));
});
