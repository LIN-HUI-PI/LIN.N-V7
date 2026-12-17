// Parent "allow my child to use AI" switch: explanation confirmed once, then plain ON/OFF; OFF is immediate;
// never opens child AI by itself (global switch + safety checks are separate).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import adult from '../src/v95_parent_api.js';
import kids from '../src/v95_kids_api.js';
import { writeChildControl } from '../src/child_ai_control.js';
import { childAiDecision, parentAllows, AI_ALLOW_VERSION, SAFETY_POLICY_VERSION, logChildAi, LOG_RETENTION } from '../src/child_ai_gate.js';

const A = 'https://app.neluun.app', K = 'https://kids.neluun.app', EMAIL = 'parent@example.org';
const d1 = db => ({ prepare(sql) {
  const st = db.prepare(sql);
  return { bind: (...a) => ({
    first: async () => st.get(...a) ?? null,
    run: async () => { st.run(...a); return { success: true }; },
    all: async () => ({ results: st.all(...a) }) }) };
} });

function world() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + f, 'utf8'));
  const sent = [];
  const env = { DB: d1(db), SESSION_PEPPER: 'sp-e2e', OTP_PEPPER: 'op-e2e', RESEND_API_KEY: 'fake',
    EMAIL_FROM: 'NELUUN <no-reply@neluun.app>', PARENT_STEP_UP_ENABLED: 'true', AI_ENABLED: 'false',
    ADULT_ORIGIN: A, ASSETS: { fetch: async () => new Response('asset') } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.resend.com/')) { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
    throw Error('unexpected network call: ' + url);
  };
  return { db, env, sent, restore: () => { globalThis.fetch = realFetch; } };
}
const lastCode = (sent, re) => sent.at(-1).text.match(re)[1];
let ipn = 10;
function client(worker, origin, env) {
  let cookie = '';
  const ip = '203.0.113.' + (ipn++);
  return async (path, body, method = body === undefined ? 'GET' : 'POST') => {
    const res = await worker.fetch(new Request(origin + path, { method,
      headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) },
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined }), env);
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = sc.match(/^([^=]+)=([^;]*)/); cookie = m[2] ? `${m[1]}=${m[2]}` : ''; }
    let json = null; try { json = await res.clone().json(); } catch { /* not json */ }
    return { status: res.status, json };
  };
}


async function setup(w) {
  const parent = client(adult, A, w.env);
  await parent('/api/auth/request', { email: EMAIL });
  await parent('/api/auth/verify', { email: EMAIL, code: lastCode(w.sent, /驗證碼：([0-9]{6})/) });
  await parent('/api/parent/challenge', {});
  await parent('/api/parent/verify', { code: w.sent.at(-1).text.match(/([0-9]{6})/)[1] });
  await parent('/api/guardian/declare', { agree: true, confirmGuardian: true });
  const made = await parent('/api/family/children/create', { nickname: 'Mimi', avatar: 'cat' });
  return { parent, childId: made.json.child.id };
}
const count = (db, t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
const child = async parent => (await parent('/api/family/children')).json.children[0];
const allow = (parent, childId, allow, extra = {}) => parent('/api/family/children/ai-allow', { childId, allow, version: AI_ALLOW_VERSION, ...extra });

test('Allow switch: the explanation is confirmed once, then it is a plain ON/OFF', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    let c = await child(parent);
    assert.equal(c.aiAllowed, false); assert.equal(c.aiConfirmed, false);
    assert.equal((await parent('/api/family/children')).json.aiAvailable, false);
    assert.equal((await allow(parent, childId, true)).json.error, 'explanation_required');                       // first ON needs the explanation
    assert.equal((await allow(parent, childId, true, { confirmed: true, version: 'old' })).status, 400);          // stale wording
    assert.equal((await allow(parent, 'nope', true, { confirmed: true })).status, 404);
    assert.equal((await parent('/api/family/children/ai-allow', { childId, allow: 'yes' })).status, 400);
    assert.equal(count(w.db, 'child_ai_allow'), 0);
    const on = await allow(parent, childId, true, { confirmed: true });
    assert.equal(on.status, 200); assert.equal(on.json.aiAllowed, true); assert.equal(on.json.aiAvailable, false);
    c = await child(parent); assert.equal(c.aiAllowed, true); assert.equal(c.aiConfirmed, true);
    assert.equal((await allow(parent, childId, false)).status, 200);                                               // OFF
    c = await child(parent); assert.equal(c.aiAllowed, false); assert.equal(c.aiConfirmed, true);                  // explanation not repeated
    assert.equal((await allow(parent, childId, true)).status, 200);                                                // ON again with no new confirmation
    assert.equal((await child(parent)).aiAllowed, true);
    const actions = (await parent('/api/family/audit')).json.entries.map(e => e.action);
    assert.ok(actions.includes('child_ai_allow_on') && actions.includes('child_ai_allow_off'));
    // If the explanation changes materially (new version), the parent must confirm again before it counts.
    w.db.prepare("UPDATE child_ai_allow SET version='older'").run();
    c = await child(parent); assert.equal(c.aiAllowed, false); assert.equal(c.aiConfirmed, false);
    assert.equal((await allow(parent, childId, true)).json.error, 'explanation_required');
  } finally { w.restore(); }
});

test('Gate: parent ON + global ON + safety checks are ALL needed; OFF takes effect on the very next request', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    const ids = { env: w.env, childId };
    assert.equal(await parentAllows(w.env, childId), false);
    await allow(parent, childId, true, { confirmed: true });
    assert.equal(await parentAllows(w.env, childId), true);
    const on = { globalOn: true, safetyOk: true };
    await writeChildControl(w.env, { stopped: false, perChildDaily: 50, siteDaily: 50 }, 'admin@example.org');
    assert.deepEqual(await childAiDecision(w.env, childId, on), { allowed: true, reason: 'allowed' });
    assert.equal((await childAiDecision(w.env, childId, { ...on, globalOn: false })).allowed, false);   // global OFF
    assert.equal((await childAiDecision(w.env, childId, { ...on, safetyOk: false })).allowed, false);   // checks not passed
    assert.equal((await childAiDecision(w.env, childId, { globalOn: true })).allowed, false);           // checks default to "not passed"
    assert.equal((await childAiDecision(w.env, childId)).reason, 'global_off');                         // the real default: locked OFF in code
    await allow(parent, childId, false);                                                                  // parent switches OFF
    assert.deepEqual(await childAiDecision(w.env, childId, on), { allowed: false, reason: 'parent_off' }); // stopped at once
    w.db.exec('DROP TABLE child_ai_allow');                                                               // unreadable = not allowed
    assert.equal((await childAiDecision(w.env, childId, on)).allowed, false);
    const imports = readFileSync('src/child_ai_gate.js', 'utf8').match(/^import .*$/gm) || [];
    assert.deepEqual(imports.map(l => l.match(/'(.*)'/)[1]), ['./child_ai_control.js'], 'the gate imports no provider code');
    assert.ok(!/^import /m.test(readFileSync('src/child_ai_control.js', 'utf8')), 'the control module imports nothing');
    void ids;
  } finally { w.restore(); }
});

test('Parent ON does not open MiNi N. AI; switching OFF leaves every non-AI feature working', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    await allow(parent, childId, true, { confirmed: true });
    const start = await parent('/api/family/companion/start', { childId, minutes: 30 });
    const kid = client(kids, K, w.env);
    assert.equal((await kid('/api/kids/enter', { code: start.json.code })).status, 200);
    assert.equal((await kid('/api/kids/chat', { text: 'hello' })).status, 403, 'parent ON but global OFF: refused');
    assert.equal((await client(kids, K, w.env)('/api/kids/chat', { text: 'hello' })).status, 403, 'no session: refused');
    // switching OFF afterwards does not touch the child's session or small-AI studio
    const p2 = client(adult, A, w.env); void p2;
    w.db.prepare('UPDATE child_ai_allow SET allowed=0').run();
    assert.equal((await kid('/api/kids/me')).json.authenticated, true);
    assert.equal((await kid('/api/kids/studio/save', { name: 'Bo', color: 'blue', purpose: 'study' })).status < 500, true);
    assert.equal((await kid('/api/kids/chat', { text: 'hello' })).status, 403);
    const api = readFileSync('src/v95_kids_api.js', 'utf8');
    assert.ok(/childAiDecision/.test(api) && !/callModel|ai_gateway/.test(api), 'kids Worker asks the gate and has no model path');
  } finally { w.restore(); }
});

test('The setting is purged with the child, on guardian withdrawal and on account delete; strangers cannot touch it', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    await allow(parent, childId, true, { confirmed: true });
    const other = client(adult, A, w.env);
    await other('/api/auth/request', { email: 'other@example.org' });
    await other('/api/auth/verify', { email: 'other@example.org', code: lastCode(w.sent, /驗證碼：([0-9]{6})/) });
    await other('/api/parent/challenge', {}); await other('/api/parent/verify', { code: w.sent.at(-1).text.match(/([0-9]{6})/)[1] });
    await other('/api/guardian/declare', { agree: true, confirmGuardian: true });
    assert.equal((await allow(other, childId, false)).status, 404);
    assert.equal((await allow(other, childId, true, { confirmed: true })).status, 404);
    assert.equal(w.db.prepare('SELECT allowed FROM child_ai_allow').get().allowed, 1);
    assert.equal((await parent('/api/family/children/remove', { childId })).status, 200);
    for (const tb of ['child_ai_allow', 'child_ai_allow_events']) assert.equal(count(w.db, tb), 0, tb);
    const c2 = (await parent('/api/family/children/create', { nickname: 'Nini', avatar: 'cat' })).json.child.id;
    await allow(parent, c2, true, { confirmed: true });
    assert.equal((await parent('/api/guardian/withdraw', {})).status, 200);
    assert.equal(w.db.prepare('SELECT allowed FROM child_ai_allow').get().allowed, 0, 'withdrawal switches AI OFF, history kept');
    assert.equal(w.db.prepare('SELECT allowed FROM child_ai_allow_events ORDER BY id DESC').get().allowed, 0);
    await parent('/api/guardian/declare', { agree: true, confirmGuardian: true });
    await allow(parent, c2, true, { confirmed: true });
    assert.equal((await parent('/api/account/delete', { confirmEmail: EMAIL })).status, 200);
    for (const tb of ['child_ai_allow', 'child_ai_allow_events', 'child_ai_log', 'ai_answer_reports']) assert.equal(count(w.db, tb), 0, tb);
  } finally { w.restore(); }
});

test('If migration 0008 is not applied yet, the parent page keeps working and the switch says unavailable', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    w.db.exec('DROP TABLE child_ai_allow');
    const list = await parent('/api/family/children');
    assert.equal(list.status, 200); assert.equal(list.json.children[0].aiAllowed, false);
    assert.equal((await allow(parent, childId, true, { confirmed: true })).status, 503);
    assert.equal((await parent('/api/family/children/remove', { childId })).status, 200);
  } finally { w.restore(); }
});

test('History is versioned evidence, not a boolean: guardian, child, state, time, explanation version, safety policy version', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    await allow(parent, childId, true, { confirmed: true });
    await allow(parent, childId, false);
    await allow(parent, childId, true);
    const ev = w.db.prepare('SELECT * FROM child_ai_allow_events ORDER BY id').all();
    assert.deepEqual(ev.map(e => e.allowed), [1, 0, 1]);
    const uid = w.db.prepare('SELECT id FROM users').get().id;
    for (const e of ev) {
      assert.equal(e.guardian_user_id, uid); assert.equal(e.child_id, childId);
      assert.equal(e.explanation_version, AI_ALLOW_VERSION); assert.equal(e.safety_policy_version, SAFETY_POLICY_VERSION);
      assert.ok(Number.isInteger(e.created_at) && e.created_at > 1.7e9);
    }
    const row = w.db.prepare('SELECT * FROM child_ai_allow').get();
    assert.equal(row.safety_policy_version, SAFETY_POLICY_VERSION); assert.equal(row.version, AI_ALLOW_VERSION);
  } finally { w.restore(); }
});

test('Technical log keeps metadata only (no question or answer), prunes at 90 days, and the parent sees no text', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    const cols = w.db.prepare('PRAGMA table_info(child_ai_log)').all().map(c => c.name);
    assert.ok(!cols.some(n => /text|content|prompt|question|answer|message|name/i.test(n)), cols.join());
    const rec = { childId, provider: 'anthropic', model: 'claude-haiku-5-5', inputCheck: 'pass', outputCheck: 'pass', outcome: 'ok', inputTokens: 40, outputTokens: 80 };
    const id = await logChildAi(w.env, rec);
    assert.ok(id > 0);
    assert.equal(await logChildAi(w.env, { ...rec, outcome: 'whatever' }), null);
    assert.equal(await logChildAi(w.env, { ...rec, inputCheck: 'maybe' }), null);
    w.db.prepare('UPDATE child_ai_log SET created_at=?').run(Math.floor(Date.now() / 1000) - LOG_RETENTION - 10);
    await logChildAi(w.env, rec);                         // writing prunes the expired row
    assert.equal(count(w.db, 'child_ai_log'), 1);
    const l = await parent('/api/family/ai-log?childId=' + childId);
    assert.equal(l.status, 200); assert.equal(l.json.entries.length, 1);
    assert.deepEqual(Object.keys(l.json.entries[0]).sort(), ['at', 'id', 'inputCheck', 'inputLevel', 'model', 'outcome', 'outputCheck', 'piiRedacted', 'provider']);
    assert.equal((await parent('/api/family/ai-log?childId=nope')).status, 404);
  } finally { w.restore(); }
});

test('Parent can report a specific AI answer: validated, owner-only, audited, no text stored beyond the short note', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    const logId = await logChildAi(w.env, { childId, provider: 'mock', model: 'mock', inputCheck: 'pass', outputCheck: 'pass', outcome: 'ok' });
    const rep = body => parent('/api/family/ai-reports/create', { childId, ...body });
    assert.equal((await rep({ category: 'nope', note: 'x' })).status, 400);
    assert.equal((await rep({ category: 'unsafe', note: 'x'.repeat(301) })).json.error, 'note_too_long');
    assert.equal((await rep({ category: 'unsafe', logId: 99999, note: 'x' })).status, 404);
    assert.equal((await parent('/api/family/ai-reports/create', { childId: 'nope', category: 'unsafe' })).status, 404);
    const ok = await rep({ category: 'inappropriate', logId, note: '回答不適合小孩' });
    assert.equal(ok.status, 200); assert.ok(ok.json.reportId > 0);
    const list = (await parent('/api/family/ai-reports')).json.reports;
    assert.equal(list.length, 1); assert.equal(list[0].status, 'open'); assert.equal(list[0].logId, logId); assert.equal(list[0].child, 'Mimi');
    assert.ok((await parent('/api/family/audit')).json.entries.some(e => e.action === 'ai_report'));
    // another parent cannot report against this child's log
    const other = client(adult, A, w.env);
    await other('/api/auth/request', { email: 'other@example.org' });
    await other('/api/auth/verify', { email: 'other@example.org', code: lastCode(w.sent, /驗證碼：([0-9]{6})/) });
    await other('/api/parent/challenge', {}); await other('/api/parent/verify', { code: w.sent.at(-1).text.match(/([0-9]{6})/)[1] });
    await other('/api/guardian/declare', { agree: true, confirmGuardian: true });
    assert.equal((await other('/api/family/ai-reports/create', { childId, category: 'other', note: 'x' })).status, 404);
    assert.equal((await other('/api/family/ai-reports')).json.reports.length, 0);
    // pruning the log row keeps the report (log_id becomes null); removing the child removes the report
    w.db.prepare('DELETE FROM child_ai_log').run();
    assert.equal(w.db.prepare('SELECT log_id FROM ai_answer_reports').get().log_id, null);
    assert.equal((await parent('/api/family/children/remove', { childId })).status, 200);
    for (const tb of ['ai_answer_reports', 'child_ai_log', 'child_ai_allow_events']) assert.equal(count(w.db, tb), 0, tb);
  } finally { w.restore(); }
});

test('Wording: no absolute-safety claim and no blanket disclaimer anywhere; the one-time explanation has the required parts', () => {
  const files = ['public/index.html', 'public/family.html', 'public/control.html', 'kids-public/index.html', 'kids-public/learn.html', 'kids-public/studio.html',
    'site-public/index.html', 'site-public/privacy.html', 'site-public/kids-privacy.html', 'site-public/terms.html', 'site-public/support.html'];
  const banned = /絕對安全|百分之百安全|永遠正確|完全安全|不會(產生|出現)不適當|概不負責|一律不負責|已同意.{0,12}(不負任何|概不)/;
  for (const f of files) {   // an honest denial such as "no system can guarantee absolute safety" is allowed
    const text = readFileSync(f, 'utf8').replace(/(沒有任何系統能保證|無法保證|不能保證)[^。]{0,12}(絕對安全|完全安全)/g, '');
    assert.ok(!banned.test(text), f);
  }
  const fam = readFileSync('public/family.html', 'utf8');
  for (const part of ['AI 供應商', '會傳送的資料', '不準確、不完整', '不適當的內容', '無法保證完全避免', '用途與邊界', '你的控制', '回報某個具體的回答'])
    assert.ok(fam.includes(part), part);
  assert.ok(!/撤回同意|撤回 AI 授權/.test(fam), 'everyday wording is "允許孩子使用 AI", not legal withdrawal language');
});

const lim = (w, o) => writeChildControl(w.env, { stopped: false, perChildDaily: 2, siteDaily: 3, ...o }, 'admin@example.org');
const go = (w, childId, o = {}) => childAiDecision(w.env, childId, { globalOn: true, safetyOk: true, ...o });

test('Child AI has its own quota and its own Emergency Stop; the stop takes effect on the very next request', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    await allow(parent, childId, true, { confirmed: true });
    assert.equal((await go(w, childId)).reason, 'quota_child', 'no limits stored = nothing allowed (fail closed)');
    await lim(w, {});
    assert.equal((await go(w, childId)).allowed, true); assert.equal((await go(w, childId)).allowed, true);
    assert.equal((await go(w, childId)).reason, 'quota_child', 'third request of the day is refused');
    await lim(w, { stopped: true, perChildDaily: 9, siteDaily: 9 });
    assert.equal((await go(w, childId)).reason, 'emergency_stop');
    await lim(w, { perChildDaily: 9, siteDaily: 9 });
    assert.equal((await go(w, childId)).allowed, true, 'resumed');
    await allow(parent, childId, false);
    assert.equal((await go(w, childId)).reason, 'parent_off');
    assert.equal((await go(w, childId, { globalOn: false })).reason, 'global_off');
  } finally { w.restore(); }
});

test('Refused requests never use up quota; parallel requests cannot pass the cap; the site cap hands the child slot back', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    await allow(parent, childId, true, { confirmed: true });
    await lim(w, { perChildDaily: 3, siteDaily: 3 });
    for (let i = 0; i < 5; i++) await go(w, childId, { safetyOk: false });          // safety check failed
    assert.equal(count(w.db, 'child_ai_usage'), 0, 'nothing was counted');
    const results = await Promise.all(Array.from({ length: 10 }, () => go(w, childId)));
    assert.equal(results.filter(r => r.allowed).length, 3);
    assert.equal(w.db.prepare('SELECT n FROM child_ai_usage').get().n, 3);
    // site cap lower than the sum of children: the child's own counter does not drift
    w.db.prepare('DELETE FROM child_ai_usage').run(); w.db.prepare("DELETE FROM ai_spend WHERE period LIKE 'child-site-day:%'").run();
    await lim(w, { perChildDaily: 5, siteDaily: 2 });
    const r2 = await Promise.all(Array.from({ length: 6 }, () => go(w, childId)));
    assert.equal(r2.filter(r => r.allowed).length, 2); assert.ok(r2.some(r => r.reason === 'quota_site'));
    assert.equal(w.db.prepare('SELECT n FROM child_ai_usage').get().n, 2, 'slots handed back when the site was full');
  } finally { w.restore(); }
});

test('Quota fails closed (unreadable or corrupt control row = stopped), yesterday\'s counts are dropped, and removing the child removes its counter', async () => {
  const w = world();
  try {
    const { parent, childId } = await setup(w);
    await allow(parent, childId, true, { confirmed: true });
    await lim(w, { perChildDaily: 5, siteDaily: 5 });
    w.db.prepare("INSERT INTO child_ai_usage(day,child_id,n) VALUES('2020-01-01',?,4)").run(childId);
    assert.equal((await go(w, childId)).allowed, true);
    assert.equal(w.db.prepare("SELECT COUNT(*) AS n FROM child_ai_usage WHERE day='2020-01-01'").get().n, 0);
    w.db.prepare("UPDATE ai_config SET json='{broken' WHERE id='child_ai'").run();
    assert.equal((await go(w, childId)).reason, 'emergency_stop');
    w.db.exec('DROP TABLE ai_config');
    assert.equal((await go(w, childId)).reason, 'emergency_stop');
    assert.equal((await parent('/api/family/children/remove', { childId })).status, 200);
    assert.equal(count(w.db, 'child_ai_usage'), 0);
  } finally { w.restore(); }
});
