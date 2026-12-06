// Adult-side guardian actions are written to guardian_audit (real SQLite, real migrations).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import adult from '../src/v95_parent_api.js';

const ORIGIN = 'https://neluun-v95-auth-test.example.workers.dev';
const sid = 'a'.repeat(64);
const now = () => Math.floor(Date.now() / 1000);
const sha = async s => Array.from(new Uint8Array(await crypto.subtle.digest(
  'SHA-256', new TextEncoder().encode(s))), x => x.toString(16).padStart(2, '0')).join('');
const d1 = db => ({ prepare(sql) {
  const st = db.prepare(sql);
  return { bind: (...a) => ({
    first: async () => st.get(...a) ?? null,
    run: async () => { st.run(...a); return { success: true }; },
    all: async () => ({ results: st.all(...a) }) }) };
} });
const ENV = { SESSION_PEPPER: 'test-session-pepper', OTP_PEPPER: 'test-otp-pepper',
  RESEND_API_KEY: 'fake', EMAIL_FROM: 'NELUUN <noreply@example.org>',
  PARENT_STEP_UP_ENABLED: 'true', AI_ENABLED: 'false' };

async function setup({ audit = true } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  const files = ['0001_init', '0002_parent_access', '0003_family_children', '0004_parent_totp'];
  if (audit) files.push('0005_guardian_audit');
  for (const f of files) db.exec(readFileSync(new URL(`../migrations/${f}.sql`, import.meta.url), 'utf8'));
  const t = now(), hash = await sha(ENV.SESSION_PEPPER + ':' + sid);
  db.prepare('INSERT INTO users(id,email,created_at) VALUES(?,?,?)').run('user-a', 'a@example.org', t);
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)').run(hash, 'user-a', t + 3600, t);
  db.prepare('INSERT INTO parent_grants(session_hash,expires_at,created_at) VALUES(?,?,?)').run(hash, t + 600, t);
  return { db, env: { ...ENV, DB: d1(db), ASSETS: { fetch: async () => new Response('x') } } };
}
const post = (env, path, body = {}) => adult.fetch(new Request(ORIGIN + path, { method: 'POST',
  headers: { cookie: 'neluun_sid=' + sid, origin: ORIGIN, 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
  body: JSON.stringify(body) }), env);
const actions = db => db.prepare('SELECT action,child_id,detail FROM guardian_audit ORDER BY id').all().map(r => r.action);

test('Declare and withdraw are written to the audit log, without personal data', async () => {
  const { db, env } = await setup();
  assert.equal((await post(env, '/api/guardian/declare', { agree: true, confirmGuardian: true })).status, 200);
  assert.deepEqual(actions(db), ['guardian_declare']);
  assert.equal((await post(env, '/api/guardian/withdraw')).status, 200);
  assert.deepEqual(actions(db), ['guardian_declare', 'guardian_withdraw']);
  const cols = db.prepare('PRAGMA table_info(guardian_audit)').all().map(c => c.name).sort();
  assert.deepEqual(cols, ['action', 'child_id', 'created_at', 'detail', 'id', 'user_id']);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM guardian_audit').all()).includes('example.org'));
});

test('A refused declaration is not logged', async () => {
  const { db, env } = await setup();
  assert.equal((await post(env, '/api/guardian/declare', { agree: false })).status, 400);
  assert.deepEqual(actions(db), []);
});

test('Removing an enrolled authenticator is logged; removing none is not', async () => {
  const { db, env } = await setup();
  assert.equal((await post(env, '/api/parent/totp/remove')).status, 200);
  assert.deepEqual(actions(db), []);
  db.prepare('INSERT INTO parent_totp(user_id,secret_enc,confirmed_at,last_step,created_at) VALUES(?,?,?,?,?)')
    .run('user-a', 'sealed', now(), 0, now());
  assert.equal((await post(env, '/api/parent/totp/remove')).status, 200);
  assert.deepEqual(actions(db), ['totp_remove']);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM parent_totp').get().n, 0);
});

test('Audit write failure never blocks the guardian action', async () => {
  const { db, env } = await setup({ audit: false });          // table missing, as on an un-migrated D1
  assert.equal((await post(env, '/api/guardian/declare', { agree: true, confirmGuardian: true })).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM guardian_declarations').get().n, 1);
});

test('Audit rows are removed with the account', async () => {
  const { db, env } = await setup();
  await post(env, '/api/guardian/declare', { agree: true, confirmGuardian: true });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM guardian_audit').get().n, 1);
  db.prepare('DELETE FROM users WHERE id=?').run('user-a');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM guardian_audit').get().n, 0);
});
