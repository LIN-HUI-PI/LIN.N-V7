// Little AI Studio v0.1: real SQLite, real migrations, real Worker code. No model is ever called.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import kids from '../src/v95_kids_api.js';
import { handleFamily } from '../src/v95_family_api.js';
import { AI_COLORS, AI_PURPOSES, AI_VERSIONS_KEPT } from '../src/v95_family_shared.js';

const ORIGIN = 'https://neluun-v95-kids-test.example.workers.dev';
const ENV0 = { SESSION_PEPPER: 'sp', OTP_PEPPER: 'op' };
const now = () => Math.floor(Date.now() / 1000);
const sha = async s => Array.from(new Uint8Array(await crypto.subtle.digest(
  'SHA-256', new TextEncoder().encode(s))), x => x.toString(16).padStart(2, '0')).join('');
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
async function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync(new URL('../migrations', import.meta.url)).sort())
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const t = now();
  db.prepare('INSERT INTO users(id,email,created_at) VALUES(?,?,?)').run('u1', 'a@example.org', t);
  db.prepare('INSERT INTO guardian_declarations(user_id,declared_at,withdrawn_at,policy_version) VALUES(?,?,NULL,?)').run('u1', t, 'v1');
  const tokens = {};
  for (const [id, nick] of [['c1', 'Mimi'], ['c2', 'Lulu']]) {
    db.prepare('INSERT INTO children(id,guardian_user_id,nickname,avatar,created_at) VALUES(?,?,?,?,?)').run(id, 'u1', nick, 'cat', t);
    const token = (id === 'c1' ? 'a' : 'b').repeat(64); tokens[id] = token;
    db.prepare('INSERT INTO child_sessions(token_hash,child_id,guardian_user_id,expires_at,created_at) VALUES(?,?,?,?,?)')
      .run(await sha(ENV0.SESSION_PEPPER + ':child-session:' + token), id, 'u1', t + 1800, t);
  }
  const env = { ...ENV0, DB: d1(db), ASSETS: { fetch: async req => new Response('ASSET:' + new URL(req.url).pathname) } };
  return { db, env, tokens };
}
const call = (env, method, path, { token, body, origin = ORIGIN } = {}) => kids.fetch(new Request(ORIGIN + path, {
  method,
  headers: { ...(token ? { cookie: 'neluun_kid=' + token } : {}), ...(method === 'POST' ? { origin, 'content-type': 'application/json' } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body)
}), env);
const save = (env, token, body) => call(env, 'POST', '/api/kids/studio/save', { token, body });

test('A child creates, reads and changes their own small AI', async () => {
  const { env, tokens } = await setup();
  assert.equal((await (await call(env, 'GET', '/api/kids/studio', { token: tokens.c1 })).json()).ai, null);
  const made = await save(env, tokens.c1, { name: 'Pip', color: 'blue', purpose: 'science' });
  assert.equal(made.status, 200);
  let d = await (await call(env, 'GET', '/api/kids/studio', { token: tokens.c1 })).json();
  assert.deepEqual(d.ai, { name: 'Pip', color: 'blue', purpose: 'science' });
  assert.equal(d.versions.length, 1);
  assert.equal(d.childAIEnabled, false);
  // Same values again: no new version. A real change: new version.
  assert.equal((await (await save(env, tokens.c1, { name: 'Pip', color: 'blue', purpose: 'science' })).json()).changed, false);
  await save(env, tokens.c1, { name: 'Pip', color: 'pink', purpose: 'art' });
  d = await (await call(env, 'GET', '/api/kids/studio', { token: tokens.c1 })).json();
  assert.equal(d.ai.color, 'pink'); assert.equal(d.versions.length, 2); assert.equal(d.versions[0].color, 'pink');
});

test('Children are isolated from each other; no session means no access', async () => {
  const { env, tokens } = await setup();
  await save(env, tokens.c1, { name: 'Pip', color: 'blue', purpose: 'science' });
  const other = await (await call(env, 'GET', '/api/kids/studio', { token: tokens.c2 })).json();
  assert.equal(other.ai, null); assert.equal(other.versions.length, 0);
  assert.equal((await call(env, 'GET', '/api/kids/studio')).status, 401);
  assert.equal((await save(env, undefined, { name: 'X', color: 'blue', purpose: 'art' })).status, 401);
  assert.equal((await save(env, 'f'.repeat(64), { name: 'X', color: 'blue', purpose: 'art' })).status, 401);
});

test('Input is limited to a clean name and fixed colour and purpose lists', async () => {
  const { env, tokens } = await setup();
  const bad = [
    { name: '', color: 'blue', purpose: 'art' }, { name: 'a'.repeat(13), color: 'blue', purpose: 'art' },
    { name: 'me@mail.com', color: 'blue', purpose: 'art' }, { name: 'ok', color: '#ff0000', purpose: 'art' },
    { name: 'ok', color: 'blue', purpose: 'free text here' }, { name: 'ok​', color: 'blue', purpose: 'art' },
    { name: ['x'], color: 'blue', purpose: 'art' }
  ];
  for (const b of bad) assert.equal((await save(env, tokens.c1, b)).status, 400, JSON.stringify(b));
  let n = 0;
  for (const color of AI_COLORS) assert.equal((await save(env, tokens.c1, { name: 'Ok' + n++, color, purpose: 'art' })).status, 200);
  for (const purpose of AI_PURPOSES) assert.equal((await save(env, tokens.c1, { name: 'Ok' + n++, color: 'blue', purpose })).status, 200);
});

test('Saving needs a same-origin JSON request, and is rate limited', async () => {
  const { env, tokens } = await setup();
  const r = await call(env, 'POST', '/api/kids/studio/save', { token: tokens.c1, body: { name: 'A', color: 'blue', purpose: 'art' }, origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  let last = 0;
  for (let i = 0; i < 45; i++) last = (await save(env, tokens.c1, { name: 'N' + i, color: 'blue', purpose: 'art' })).status;
  assert.equal(last, 429);
});

test('Only the newest versions are kept', async () => {
  const { env, db, tokens } = await setup();
  for (let i = 0; i < AI_VERSIONS_KEPT + 5; i++) await save(env, tokens.c1, { name: 'V' + i, color: 'blue', purpose: 'art' });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM child_ai_versions WHERE child_id=?').get('c1').n, AI_VERSIONS_KEPT);
  assert.equal(db.prepare('SELECT name FROM child_ai').get().name, 'V' + (AI_VERSIONS_KEPT + 4));
});

test('Deleting the child removes the small AI and its versions; so does account deletion', async () => {
  const { env, db, tokens } = await setup();
  await save(env, tokens.c1, { name: 'Pip', color: 'blue', purpose: 'art' });
  await save(env, tokens.c2, { name: 'Lu', color: 'pink', purpose: 'story' });
  db.prepare('DELETE FROM children WHERE id=?').run('c1');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM child_ai WHERE child_id='c1'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM child_ai_versions WHERE child_id='c1'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM child_ai WHERE child_id='c2'").get().n, 1);
  db.prepare('DELETE FROM users WHERE id=?').run('u1');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM child_ai').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM child_ai_versions').get().n, 0);
});

test('Guardian can clear one child\'s creations only, and it is audited without content', async () => {
  const { env, db, tokens } = await setup();
  await save(env, tokens.c1, { name: 'Pip', color: 'blue', purpose: 'art' });
  await save(env, tokens.c2, { name: 'Lu', color: 'pink', purpose: 'story' });
  const fam = (childId, userId = 'u1') => handleFamily(new Request('https://x.example/api/family/children/ai-clear', {
    method: 'POST', headers: { origin: 'https://x.example', 'content-type': 'application/json' }, body: JSON.stringify({ childId })
  }), env, { id: userId }, '/api/family/children/ai-clear');
  assert.equal((await fam('c1', 'someone-else')).status, 404);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM child_ai').get().n, 2);
  assert.equal((await fam('c1')).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM child_ai WHERE child_id='c1'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM child_ai_versions WHERE child_id='c1'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM child_ai WHERE child_id='c2'").get().n, 1);
  const row = db.prepare("SELECT * FROM guardian_audit WHERE action='child_ai_clear'").get();
  assert.equal(row.child_id, 'c1');
  assert.ok(!JSON.stringify(row).includes('Pip'));
  // The child's own session is not ended by clearing creations.
  assert.equal((await call(env, 'GET', '/api/kids/me', { token: tokens.c1 })).status, 200);
});

test('Studio page is served only to a live child session', async () => {
  const { env, tokens } = await setup();
  const anon = await call(env, 'GET', '/studio');
  assert.equal(anon.status, 302); assert.equal(anon.headers.get('location'), '/');
  const ok = await call(env, 'GET', '/studio', { token: tokens.c1 });
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('cache-control'), 'no-store');
});

test('Studio page: valid script, no external hosts, no trackers, no model call, no storage of creations', () => {
  const html = readFileSync(new URL('../kids-public/studio.html', import.meta.url), 'utf8');
  const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.equal(code.length, 1);
  assert.doesNotThrow(() => new vm.Script(code[0]));
  assert.ok(!/https?:\/\//.test(html.replace(/<!doctype[^>]*>/i, '')), 'no absolute URLs');
  assert.ok(!/<script[^>]+src=|<link[^>]+href="https?:|<img|<iframe/i.test(html));
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(code[0]));
  assert.ok(!/innerHTML|insertAdjacentHTML|eval\(|new Function/.test(code[0]), 'child-entered text is only ever set with textContent');
  assert.ok(!/api\/kids\/chat|openai|anthropic|gemini/i.test(html));
  for (const p of AI_PURPOSES) assert.ok(code[0].includes(p + ':['), 'idea list for ' + p);
});

test('Child AI chat stays disabled', async () => {
  const { env, tokens } = await setup();
  assert.equal((await call(env, 'POST', '/api/kids/chat', { token: tokens.c1, body: { q: 'hi' } })).status, 403);
});

test('Learn page links to the studio', () => {
  assert.ok(readFileSync(new URL('../kids-public/learn.html', import.meta.url), 'utf8').includes('href="/studio"'));
});
