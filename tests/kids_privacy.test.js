// The child privacy page and retention doc must match what the code actually does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { CODE_TTL, SESSION_CHOICES, MAX_CHILDREN } from '../src/v95_family_shared.js';
import { AUDIT_RETENTION, FAMILY_ROUTES } from '../src/v95_family_api.js';

const page = readFileSync('site-public/kids-privacy.html', 'utf8');
const doc = readFileSync('docs/KIDS_DATA_RETENTION.md', 'utf8');
const text = page.replace(/<[^>]+>/g, ' ');

test('Stated lifetimes equal the constants in the code', () => {
  assert.equal(CODE_TTL, 600);
  assert.ok(text.includes(`${CODE_TTL / 60} 分鐘內失效`));
  const max = Math.max(...SESSION_CHOICES);
  assert.equal(max, 60);
  assert.ok(text.includes(`最長 ${max} 分鐘`));
  assert.ok(text.includes(SESSION_CHOICES.join('、').replace(/、(\d+)$/, '、$1').replace(/(\d+)、(\d+)、(\d+)/, '$1、$2 或 $3')));
  assert.equal(AUDIT_RETENTION, 180 * 86400);
  assert.ok(text.includes('180 天'));
  assert.ok(MAX_CHILDREN >= 1);
});

test('Page is honest about status, guardian verification and AI', () => {
  assert.match(text, /草稿/);
  assert.match(text, /尚未經律師審查/);
  assert.match(text, /不等於法定監護關係已被驗證/);
  assert.match(text, /AI 目前對孩子完全關閉/);
  assert.match(text, /不使用分析或追蹤工具/);
  assert.ok(!/符合\s*(COPPA|GDPR|個資法)/i.test(text), 'must not claim legal compliance');
});

test('Page has no scripts, trackers or third-party hosts', () => {
  assert.ok(!/<script|<iframe|<img/i.test(page));
  const hosts = new Set([...page.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map(m => m[1].toLowerCase()));
  for (const h of hosts) assert.ok(/(^|\.)neluun\.app$/.test(h), h);
});

test('Public site builds with the page, and every public page links to it', () => {
  execFileSync('node', ['scripts/prepare_v95_worker.mjs', 'site'], { stdio: 'pipe' });
  assert.ok(existsSync('v95-site/kids-privacy.html'));
  for (const f of ['index', 'privacy', 'terms', 'support', 'kids-privacy'])
    assert.ok(readFileSync(`site-public/${f}.html`, 'utf8').includes('href="/kids-privacy.html"'), f);
  assert.ok(readFileSync('kids-public/index.html', 'utf8').includes('https://neluun.app/kids-privacy.html'));
});

test('Every table in the retention doc exists in a migration, and every child-data table is documented', () => {
  const sql = readdirSync('migrations').map(f => readFileSync('migrations/' + f, 'utf8')).join('\n');
  const created = new Set([...sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(m => m[1]));
  const serverPart = doc.split('## Stored on the child device')[0];
  const documented = [...serverPart.matchAll(/\| `(\w+)` \|/g)].map(m => m[1]);
  assert.deepEqual(new Set(documented), new Set(['children', 'child_entry_codes', 'child_sessions', 'child_ai', 'child_ai_versions', 'child_ai_allow', 'child_ai_allow_events', 'child_ai_usage', 'child_ai_log', 'ai_answer_reports', 'guardian_audit', 'rate_limits']));
  for (const t of documented) assert.ok(created.has(t), t);
  for (const t of ['children', 'child_entry_codes', 'child_sessions', 'guardian_audit']) assert.ok(created.has(t));
});

test('Audit table stores no personal columns, as the page states', () => {
  const sql = readFileSync('migrations/0005_guardian_audit.sql', 'utf8');
  const body = sql.match(/CREATE TABLE IF NOT EXISTS guardian_audit \(([\s\S]*?)\);/)[1];
  const cols = body.split('\n').map(l => l.trim().split(/\s+/)[0]).filter(c => /^[a-z_]+$/.test(c));
  assert.deepEqual(cols, ['id', 'user_id', 'action', 'child_id', 'detail', 'created_at']);
  assert.ok(FAMILY_ROUTES['/api/family/audit'] === 'GET');
});

test('Every audited action in the code is labelled in the parent page, the policy and the retention doc', () => {
  const src = ['src/v95_family_api.js', 'src/v95_parent_api.js'].map(f => readFileSync(f, 'utf8')).join('\n');
  const actions = [...new Set([...src.matchAll(/audit\(env,\s*[\w.]+,\s*'(\w+)'/g)].map(m => m[1]))].sort();
  assert.deepEqual(actions, ['ai_report', 'child_ai_allow_off', 'child_ai_allow_on', 'child_ai_clear', 'child_create', 'child_remove', 'companion_end', 'companion_start', 'guardian_declare', 'guardian_withdraw', 'totp_remove']);
  const family = readFileSync('public/family.html', 'utf8');
  for (const a of actions) {
    assert.ok(family.includes(a + ':'), 'family.html label ' + a);
    assert.ok(doc.includes(a), 'doc ' + a);
  }
  for (const phrase of ['聲明與撤回監護聲明', '移除驗證器', '新增孩子', '刪除孩子', '開啟與關閉 AI 允許', '回報 AI 回答', '清除孩子的創作', '開始陪同', '結束陪同']) assert.ok(text.includes(phrase), phrase);
  assert.ok(family.includes('AUDIT_NO_CHILD'), 'account-level actions are not shown as deleted children');
});

test('Data-flow section matches the code today: no AI question path, nothing promised as live', async () => {
  assert.match(text, /資料流向一覽/);
  assert.match(text, /外部 AI 公司.{0,6}不會收到孩子的任何資料/);
  assert.match(text, /日後（尚未開放）/);
  assert.ok(!/已取得家長同意|已通過.{0,6}審查|已完成.{0,6}審查/.test(text), 'no claim that unfinished safeguards are done');
  const api = readFileSync('src/v95_kids_api.js', 'utf8');
  assert.match(api, /async function chat[\s\S]{0,400}childAiDecision[\s\S]{0,300}child_ai_disabled/);   // the child chat path asks the gate and is closed
  assert.ok(!/callModel|ai_gateway|api\.openai|api\.anthropic|googleapis|fetch\(\s*['"`]https?:/.test(api), 'kids API never calls an outside service');
  assert.equal([...api.matchAll(/\bfetch\(/g)].length, 1 + 1);   // the Worker's own handler and the static-asset lookup only
});

test('Numbers and flows written on the public pages match the code (limits, durations, who verifies how)', async () => {
  const { CODE_TTL, SESSION_CHOICES, MAX_CHILDREN } = await import('../src/v95_family_shared.js');
  const { AUDIT_RETENTION } = await import('../src/v95_family_api.js');
  const { LOG_RETENTION } = await import('../src/child_ai_gate.js');
  const kp = readFileSync('site-public/kids-privacy.html', 'utf8'), pp = readFileSync('site-public/privacy.html', 'utf8');
  const text = h => h.replace(/<[^>]*>/g, ' ');
  assert.equal(CODE_TTL, 600); assert.ok(text(kp).includes('10 分鐘'));
  assert.deepEqual(SESSION_CHOICES, [30, 45, 60]); assert.ok(text(kp).includes('30、45 或 60 分鐘'));
  assert.equal(AUDIT_RETENTION / 86400, 180); assert.ok(text(kp).includes('180 天') && text(pp).includes('180 天'));
  assert.equal(LOG_RETENTION / 86400, 90); assert.ok(text(kp).includes('90 天'));
  const src = readFileSync('src/index.js', 'utf8');
  assert.ok(/SESSION_SHORT_SECONDS = 24 \* 3600/.test(src) && /SESSION_REMEMBER_SECONDS = 30 \* 24 \* 3600/.test(src));
  assert.ok(text(pp).includes('24 小時') && text(pp).includes('30 天'));
  const parent = readFileSync('src/v95_parent_api.js', 'utf8');
  assert.ok(/GRANT_TTL = 600/.test(parent) && /use_totp/.test(parent), 'step-up: email code, or the authenticator once enrolled; valid 10 minutes');
  assert.ok(/驗證器 App，則改用驗證器/.test(kp) && /信箱的 6 位數驗證碼/.test(kp), 'the page must not claim the authenticator is mandatory');
  assert.ok(MAX_CHILDREN >= 1);
});
