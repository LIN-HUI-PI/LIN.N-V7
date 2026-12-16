// End-to-end check of the whole family flow, using the real adult and kids Workers on one real SQLite DB
// (all migrations). Only the email provider is faked. Run: node --test tests/e2e_flow.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import adult from '../src/v95_parent_api.js';
import kids from '../src/v95_kids_api.js';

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

test('Parent sign-in -> verification -> declare -> child -> companion code -> child enters -> logout everywhere -> delete account', async () => {
  const w = world();
  try {
    const parent = client(adult, A, w.env);

    // 1. Email sign-in
    assert.equal((await parent('/api/auth/request', { email: EMAIL })).status, 200);
    assert.equal(w.sent.at(-1).to[0], EMAIL);
    const login = await parent('/api/auth/verify', { email: EMAIL, code: lastCode(w.sent, /驗證碼：([0-9]{6})/) });
    assert.equal(login.status, 200);
    assert.equal((await parent('/api/me')).json.authenticated, true);

    // 2. Parent area is locked until a second check
    assert.equal((await parent('/api/family/children')).status, 403);
    assert.equal((await parent('/api/family/children/create', { nickname: 'Mimi', avatar: 'cat' })).status, 403);

    // 3. Wrong second-step code refused, then the emailed one accepted
    assert.equal((await parent('/api/parent/challenge', {})).status, 200);
    const sentCount = w.sent.length;
    const real = w.sent.at(-1).text.match(/([0-9]{6})/)[1];
    const wrong = real === '000000' ? '111111' : '000000';
    assert.notEqual((await parent('/api/parent/verify', { code: wrong })).status, 200);
    assert.equal(w.sent.length, sentCount);
    assert.equal((await parent('/api/parent/verify', { code: real })).status, 200);

    // 4. Guardian declaration, then a child profile
    assert.equal((await parent('/api/guardian/declare', { agree: true, confirmGuardian: true })).status, 200);
    const made = await parent('/api/family/children/create', { nickname: 'Mimi', avatar: 'cat' });
    assert.equal(made.status, 200);
    const childId = made.json.child.id;

    // 5. Companion code: issued, locks the parent area, and works exactly once on the kids site
    const start = await parent('/api/family/companion/start', { childId, minutes: 30 });
    assert.equal(start.status, 200);
    assert.match(start.json.code, /^[0-9]{8}$/);
    assert.equal(start.json.locked, true);
    assert.equal((await parent('/api/family/children')).status, 403, 'parent area re-locks when a companion starts');

    const kid = client(kids, K, w.env);
    assert.equal((await kid('/api/kids/enter', { code: '00000000' })).status, 401);
    assert.equal((await kid('/api/kids/enter', { code: start.json.code })).status, 200);
    assert.equal((await kid('/api/kids/me')).json.authenticated, true);
    const again = client(kids, K, w.env);
    assert.equal((await again('/api/kids/enter', { code: start.json.code })).status, 401, 'a code cannot be reused');
    assert.equal((await kid('/api/kids/chat', { text: 'hi' })).status, 403, 'child AI stays off');

    // 6. The child site has no adult API, and the adult site has no child API
    assert.equal((await kid('/api/family/children')).status, 404);
    assert.equal((await parent('/api/kids/me')).status, 404);

    // 7. Logout everywhere removes every session, grant and challenge
    assert.equal((await parent('/api/auth/logout-all', {})).status, 200);
    assert.equal(w.db.prepare('SELECT COUNT(*) n FROM sessions').get().n, 0);
    assert.equal((await parent('/api/me')).json.authenticated, false);

    // 8. Sign in again, verify again, delete the account: nothing of it remains
    assert.equal((await parent('/api/auth/request', { email: EMAIL })).status, 200);
    const code2 = lastCode(w.sent, /驗證碼：([0-9]{6})/);
    assert.equal((await parent('/api/auth/verify', { email: EMAIL, code: code2 })).status, 200);
    assert.equal((await parent('/api/parent/challenge', {})).status, 200);
    assert.equal((await parent('/api/parent/verify', { code: w.sent.at(-1).text.match(/([0-9]{6})/)[1] })).status, 200);
    assert.equal((await parent('/api/account/delete', { confirmEmail: 'someone@else.org' })).status, 400);
    assert.equal((await parent('/api/account/delete', { confirmEmail: EMAIL })).status, 200);
    for (const t of ['users', 'sessions', 'children', 'child_entry_codes', 'child_sessions', 'guardian_declarations', 'parent_grants', 'parent_challenges'])
      assert.equal(w.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, 0, t + ' is empty after deletion');
    assert.equal((await kid('/api/kids/me')).json.authenticated, false, 'the old child session no longer works');
  } finally { w.restore(); }
});
