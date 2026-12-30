import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const d1 = db => ({ prepare(sql) { const st = db.prepare(sql);
  return { bind: (...a) => ({ first: async () => st.get(...a) ?? null, run: async () => { st.run(...a); return { success: true }; }, all: async () => ({ results: st.all(...a) }) }) }; } });
function world() {
  const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + f, 'utf8'));
  db.exec("INSERT INTO users(id,email,created_at) VALUES('u1','p@example.org',1)");
  db.exec("INSERT INTO children(id,guardian_user_id,nickname,avatar,created_at) VALUES('c1','u1','小明','cat',1)");
  return { db, env: { DB: d1(db) } };
}
const mock = (text = '好的，我們一起來看看。') => { const calls = []; const fn = async a => { calls.push(a); return { text, inputTokens: 10, outputTokens: 20 }; }; fn.calls = calls; return fn; };
import { runUnitAsk } from '../src/child_unit_ask.js';
import { childAiDecision, AI_ALLOW_VERSION } from '../src/child_ai_gate.js';

const Q = { unit: '分數', prompt: '一條緞帶平分成 8 段，用掉 3 段，是幾分之幾？', options: ['3/5', '3/8', '5/8'], answerIndex: 1, why: '平分成 8 段，用了 3 段。' };
const getQuestion = async id => (id === 'q1' ? Q : null);
function allowed() {
  const w = world();
  w.db.prepare("INSERT INTO child_ai_allow(child_id,guardian_user_id,allowed,version,safety_policy_version,confirmed_at,updated_at) VALUES('c1','u1',1,?,'t',1,1)").run(AI_ALLOW_VERSION);
  w.db.prepare("INSERT INTO ai_config(id,json,updated_at,updated_by) VALUES('child_ai',?,1,'t')").run(JSON.stringify({ stopped: false, perChildDaily: 50, siteDaily: 100 }));
  return w;
}
const run = (env, fn, extra = {}) => runUnitAsk(env, { childId: 'c1', questionId: 'q1', ask: 'why', getQuestion, callModel: fn, globalOn: true, ...extra });

test('Global switch is still locked: the model is never called', async () => {
  const { env } = allowed(); const fn = mock();
  const r = await run(env, fn, { globalOn: undefined });
  assert.equal(r.reason, 'global_off'); assert.equal(fn.calls.length, 0);
  assert.equal((await childAiDecision(env, 'c1', { safetyOk: true })).allowed, false);
});

test('Parent OFF: the model is never called', async () => {
  const { env } = world(); const fn = mock();
  assert.equal((await run(env, fn)).ok, false); assert.equal(fn.calls.length, 0);
});

test('Only fixed buttons and known questions; typed text never reaches the model', async () => {
  const { env } = allowed(); const fn = mock('因為平分成八段。');
  assert.equal((await run(env, fn, { ask: '陪我聊天' })).reason, 'bad_ask');
  assert.equal((await run(env, fn, { questionId: 'nope' })).reason, 'unknown_question');
  assert.equal(fn.calls.length, 0);
  assert.equal((await run(env, fn, { text: '我的電話是0912345678' })).ok, true);
  assert.ok(!JSON.stringify(fn.calls).includes('0912345678'));
});

test('A hint or retelling that gives the answer away is blocked; an explanation may say it', async () => {
  const { env } = allowed();
  for (const ask of ['hint', 'retell']) assert.equal((await run(env, mock('答案是 3/8 喔。'), { ask })).reason, 'blocked_output');
  assert.equal((await run(env, mock('先看看分成幾段。'), { ask: 'hint' })).ok, true);
  assert.equal((await run(env, mock('答案是 3/8，因為用了三段。'), { ask: 'why' })).ok, true);
});

test('Unsafe output and model failure never reach the child', async () => {
  const { env } = allowed();
  assert.equal((await run(env, mock('看這裡 https://example.com'))).ok, false);
  const r = await run(env, async () => { throw new Error('secret detail'); });
  assert.equal(r.reason, 'model_error'); assert.ok(!r.reply.includes('secret'));
});
