// Static checks on the child learning page (kids-public/learn.html).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../kids-public/learn.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);

test('Child page scripts are valid JavaScript', () => {
  assert.ok(scripts.length >= 2);
  for (const code of scripts) assert.doesNotThrow(() => new vm.Script(code));
});

test('No unlocked local parent area: no records page, no export, no history writes', () => {
  assert.ok(!html.includes('id="parent"'));
  assert.ok(!html.includes('家長學習紀錄'));
  assert.ok(!/getHistory|function parent\(|show\('parent'\)/.test(html));
  assert.ok(!/createObjectURL|new Blob|download\s*=/.test(html));
  assert.ok(!/setItem\(\s*['"]tutor_v5_history/.test(html));
});

test('Legacy local history on the device is purged on load', () => {
  assert.ok(html.includes("removeItem('tutor_v5_history')"));
});

test('Every element id the page script looks up exists', () => {
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const used = [...html.matchAll(/\$\('([A-Za-z0-9_-]+)'\)/g)].map(m => m[1]);
  for (const id of used) assert.ok(ids.has(id), 'missing #' + id);
  for (const id of ['home', 'lesson', 'result']) assert.ok(ids.has(id));
});

test('Parent button only opens the adult family page; no other external hosts', () => {
  const hosts = new Set([...html.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map(m => m[1].toLowerCase()));
  for (const h of hosts) assert.ok(/(^|\.)neluun\.app$/.test(h) || h === 'www.w3.org', 'unexpected host ' + h);
});

test('No tracking or third-party script on the child origin', () => {
  assert.ok(!/google-analytics|googletagmanager|gtag\(|fbq\(|segment|mixpanel|hotjar|<script[^>]+src=/i.test(html));
});

test('Child site uses one name, 學習助理, and no old product names or version labels', () => {
  const index = readFileSync(new URL('../kids-public/index.html', import.meta.url), 'utf8');
  const manifest = readFileSync(new URL('../kids-public/manifest.webmanifest', import.meta.url), 'utf8');
  for (const [name, text] of [['learn', html], ['index', index], ['manifest', manifest]]) {
    assert.ok(!/學習夥伴|學習助手|Learning Partner|Study Partner/.test(text), name + ' old name');
    assert.ok(!/\bV7\b|V9\.\d/.test(text), name + ' version label');
  }
  assert.ok(html.includes('<strong>🌱 學習助理</strong>'));
  assert.ok(html.includes('<title>NELUUN 學習助理</title>'));
  assert.ok(html.includes("'學習助理：'"));
  assert.ok(index.includes('NELUUN Learning Assistant'));
  assert.ok(manifest.includes('NELUUN 學習助理'));
});
