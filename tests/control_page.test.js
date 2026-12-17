import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const page = readFileSync('public/control.html', 'utf8');
test('Control Center page: parses, has every required control, no external scripts, no forbidden wording', () => {
  const js = page.split('<script>').pop().split('</script>')[0];
  const f = join(mkdtempSync(join(tmpdir(), 'cc-')), 'c.js'); writeFileSync(f, js);
  execFileSync(process.execPath, ['--check', f]);
  for (const id of ['enabled', 'childAi', 'provider', 'model', 'freeDaily', 'paidDaily', 'globalDaily', 'globalMonthly', 'budget', 'save', 'emergency', 'usage', 'recent', 'audit', 'valve', 'reports'])
    assert.ok(page.includes(`id="${id}"`), id);
  assert.match(page, /id="childAi" disabled/);
  assert.ok(!/<script[^>]+src=/.test(page));
  assert.ok(!/成人|孩童/.test(page));
  assert.ok(page.includes('noindex'));
  for (const p of ['/api/admin/ai/status', '/api/admin/ai/config', '/api/admin/ai/emergency-stop', '/api/admin/ai/reports', '/api/admin/ai/reports/status', '/api/parent/challenge', '/api/parent/verify', '/api/parent/totp/verify'])
    assert.ok(page.includes(p), p);
  assert.ok(!/sk-[A-Za-z0-9]{10,}/.test(page) && !page.includes('sss' + '10017sss'), 'no key and no admin email in the page');
});
test('Control Center is not linked from the public app or the site', () => {
  for (const f of ['public/index.html', 'site-public/index.html', 'kids-public/index.html'])
    assert.ok(!readFileSync(f, 'utf8').includes('control.html'), f);
});

test('Control Center has the child-AI section: separate stop, resume and limits, wired to the three admin endpoints', () => {
  const page = readFileSync('public/control.html', 'utf8');
  for (const id of ['childState', 'childStop', 'childResume', 'perChild', 'siteChild', 'childSave', 'childUsed']) assert.ok(page.includes('id="' + id + '"'), id);
  for (const p of ['/api/admin/ai/child-stop', '/api/admin/ai/child-resume', '/api/admin/ai/child-limits']) assert.ok(page.includes(p), p);
  assert.ok(/孩子 AI 緊急停止/.test(page) && /全域開關鎖定關閉/.test(page));
});
