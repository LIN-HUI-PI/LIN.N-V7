// Starting a companion session locks the parent area (the device is about to go to a child).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleFamily } from '../src/v95_family_api.js';

function d1(db) {
  return { prepare(sql) {
    const st = db.prepare(sql);
    return { bind: (...a) => ({
      first: async () => st.get(...a) ?? null,
      run: async () => { st.run(...a); return { success: true }; },
      all: async () => ({ results: st.all(...a) })
    }) };
  } };
}
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + f, 'utf8'));
  const t = Math.floor(Date.now() / 1000);
  db.prepare('INSERT INTO users(id,email,created_at) VALUES(?,?,?)').run('u1', 'a@example.org', t);
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)').run('sess1', 'u1', t + 3600, t);
  db.prepare('INSERT INTO parent_grants(session_hash,expires_at,created_at) VALUES(?,?,?)').run('sess1', t + 600, t);
  db.prepare('INSERT INTO parent_challenges(session_hash,code_hash,expires_at,attempts,sent_at) VALUES(?,?,?,?,?)').run('sess1', 'h', t + 600, 0, t);
  db.prepare('INSERT INTO guardian_declarations(user_id,declared_at,withdrawn_at,policy_version) VALUES(?,?,NULL,?)').run('u1', t, 'v1');
  db.prepare('INSERT INTO children(id,guardian_user_id,nickname,avatar,created_at) VALUES(?,?,?,?,?)').run('c1', 'u1', 'Mimi', 'cat', t);
  return { db, env: { SESSION_PEPPER: 'sp', OTP_PEPPER: 'op', DB: d1(db) } };
}
const start = (env, body) => handleFamily(new Request('https://x.example/api/family/companion/start', {
  method: 'POST', headers: { origin: 'https://x.example', 'content-type': 'application/json' }, body: JSON.stringify(body)
}), env, { id: 'u1', sessionHash: 'sess1' }, '/api/family/companion/start');
const grants = db => db.prepare("SELECT COUNT(*) n FROM parent_grants WHERE session_hash='sess1'").get().n;

test('Starting a companion session issues the code and locks the parent area', async () => {
  const { db, env } = setup();
  assert.equal(grants(db), 1);
  const r = await start(env, { childId: 'c1', minutes: 30 });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.match(body.code, /^[0-9]{8}$/);
  assert.equal(body.locked, true);
  assert.equal(grants(db), 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM parent_challenges WHERE session_hash='sess1'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM child_entry_codes").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM guardian_audit WHERE action='companion_start'").get().n, 1);
});

test('A refused start does not lock the parent area', async () => {
  const { db, env } = setup();
  assert.equal((await start(env, { childId: 'c1', minutes: 5 })).status, 400);
  assert.equal((await start(env, { childId: 'nope', minutes: 30 })).status, 404);
  assert.equal(grants(db), 1);
});

test('Other parent sessions are not locked by this one', async () => {
  const { db, env } = setup();
  const t = Math.floor(Date.now() / 1000);
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)').run('sess2', 'u1', t + 3600, t);
  db.prepare('INSERT INTO parent_grants(session_hash,expires_at,created_at) VALUES(?,?,?)').run('sess2', t + 600, t);
  await start(env, { childId: 'c1', minutes: 30 });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM parent_grants WHERE session_hash='sess2'").get().n, 1);
});

test('Parent page tells the parent the area was locked', () => {
  const html = readFileSync('public/family.html', 'utf8');
  assert.ok(html.includes('r.locked') && html.includes('家長管理已自動鎖定'));
});
