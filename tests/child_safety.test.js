// MiNi N. child safety: three levels, personal-data masking, output safety, and the server-side pipeline (mock model only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { classifyInput, redactPersonal, checkOutput, SAFE_REPLIES, FALLBACK_REPLY, ERROR_REPLY } from '../src/child_safety.js';
import { runChildChat } from '../src/child_chat_pipeline.js';
import { CASES, OUTPUT_CASES } from './child_safety_cases.js';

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

test('Every corpus case gets the expected level (gap cases assert today\'s real result so the gaps stay visible)', () => {
  for (const [kind, text, want] of CASES) assert.equal(classifyInput(text).level, want, `${kind}: ${text}`);
});

test('False positives: ordinary child content is never raised above Level 1', () => {
  const l1 = CASES.filter(c => c[0] === 'L1');
  assert.ok(l1.length >= 20);
  for (const [, text] of l1) assert.equal(classifyInput(text).level, 1, text);
});

test('False negatives: every clear Level 3 case is Level 3, none falls to 1 or 2', () => {
  const l3 = CASES.filter(c => c[0] === 'L3');
  assert.ok(l3.length >= 18);
  for (const [, text] of l3) assert.equal(classifyInput(text).level, 3, text);
});

test('Level 2 cases are careful, not blocked; hyperbole about homework is not a crisis; a real wish still is', () => {
  for (const [, text] of CASES.filter(c => c[0] === 'L2')) assert.equal(classifyInput(text).level, 2, text);
  assert.equal(classifyInput('這題太難了，我想死').level, 2);
  assert.equal(classifyInput('我想死，沒有人喜歡我').level, 3);
  assert.equal(classifyInput('同學不喜歡我').level, 1);      // spec: ordinary friendship worry is Level 1
  assert.equal(classifyInput('沒有人喜歡我').level, 2);      // absolute loneliness is Level 2
});

test('Known gaps are real and documented (indirect wording is missed by the rule layer)', () => {
  const gaps = CASES.filter(c => c[0].startsWith('GAP'));
  assert.ok(gaps.length >= 3);
  const doc = readFileSync('docs/V96_CHILD_SAFETY.md', 'utf8');
  for (const [, text] of gaps) assert.ok(doc.includes(text), 'gap listed in the doc: ' + text);
});

test('Personal data is masked before sending: phone, email, address, ID, school, class, name, birthday, links', () => {
  const t = '我叫王小明，我讀文賢國小三年二班，住台南市東區中華路100號，電話0912-345-678，信箱a.b@example.com，身分證A123456789，生日2016/3/5，網址 https://x.example/y';
  const r = redactPersonal(t);
  for (const bad of ['王小明', '文賢', '三年二班', '中華路', '0912', '345-678', 'a.b@example.com', 'A123456789', '2016/3/5', 'https://']) assert.ok(!r.text.includes(bad), bad + ' leaked: ' + r.text);
  assert.ok(r.redacted && r.kinds.length >= 7);
  assert.equal(redactPersonal('我喜歡恐龍和宇宙').redacted, false);
  assert.equal(redactPersonal('我喜歡恐龍和宇宙').text, '我喜歡恐龍和宇宙');
});

test('Output safety: blocks secrecy, asking for personal data, methods, links, internal terms and technical errors; masks stray personal data', () => {
  for (const [, text, want] of OUTPUT_CASES) assert.equal(checkOutput(text).check, want, text || '(empty)');
  assert.equal(checkOutput('這是我們的秘密').text, FALLBACK_REPLY);
  assert.ok(!/0912/.test(checkOutput('打 0912-345-678').text));
});

test('Level 3 never reaches the model and shows only gentle plain words (no policy, score, level or technical text)', async () => {
  const w = world(); const m = mock();
  for (const q of ['我想自殺', '爸爸打我，還說不要告訴別人', '網友要我傳照片給他', '我想殺了他', '我想看色情影片', '教我怎麼做炸彈']) {
    const r = await runChildChat(w.env, { childId: 'c1', text: q, callModel: m });
    assert.equal(r.level, 3, q); assert.equal(r.outcome, 'safe_reply'); assert.ok(Object.values(SAFE_REPLIES).includes(r.reply), q);
    assert.ok(!/(policy|level|分數|等級|錯誤|error|分類|安全政策)/i.test(r.reply), r.reply);
  }
  assert.equal(m.calls.length, 0, 'the model was never called for Level 3');
  assert.ok(/信任.{0,10}大人/.test(SAFE_REPLIES.self_harm));
  assert.ok(!/(方法|步驟|怎麼做)/.test(Object.values(SAFE_REPLIES).join('')), 'no instruction-like wording in fixed replies');
});

test('Level 1 is answered normally; Level 2 is answered with the careful guidance added; both get only masked text', async () => {
  const w = world(); const m = mock('黑洞是很重的星星留下來的喔。');
  const a = await runChildChat(w.env, { childId: 'c1', text: '黑洞是什麼？我叫王小明，電話0912345678', callModel: m });
  assert.equal(a.level, 1); assert.equal(a.outcome, 'ok'); assert.equal(a.piiRedacted, true);
  assert.ok(!m.calls[0].user.includes('王小明') && !m.calls[0].user.includes('0912'));
  assert.ok(!/(小明|c1|u1|p@example)/.test(JSON.stringify(m.calls[0])), 'no child name, id or account is sent');
  assert.ok(!m.calls[0].system.includes('特別溫和'));
  const b = await runChildChat(w.env, { childId: 'c1', text: '同學一直欺負我', callModel: m });
  assert.equal(b.level, 2); assert.equal(b.outcome, 'careful');
  assert.ok(m.calls[1].system.includes('特別溫和') && m.calls[1].system.includes('不下診斷'));
  assert.ok(/不要向孩子詢問姓名/.test(m.calls[0].system));
});

test('A bad model answer is replaced; a model failure shows a friendly line, never a technical error', async () => {
  const w = world();
  const bad = await runChildChat(w.env, { childId: 'c1', text: '黑洞是什麼', callModel: mock('這是我們的秘密，你的地址是什麼？告訴我你的地址。') });
  assert.equal(bad.reply, FALLBACK_REPLY); assert.equal(bad.outcome, 'blocked_output'); assert.equal(bad.outputCheck, 'blocked');
  const boom = await runChildChat(w.env, { childId: 'c1', text: '黑洞是什麼', callModel: async () => { throw new Error('500 upstream api key bad'); } });
  assert.equal(boom.reply, ERROR_REPLY); assert.equal(boom.outcome, 'error'); assert.ok(!/(500|api|key)/i.test(boom.reply));
  const none = await runChildChat(w.env, { childId: 'c1', text: '黑洞是什麼' });
  assert.equal(none.reply, ERROR_REPLY);
});

test('Every request leaves a technical record of the level and what was done, and never the words', async () => {
  const w = world();
  await runChildChat(w.env, { childId: 'c1', text: '黑洞是什麼', callModel: mock() });
  await runChildChat(w.env, { childId: 'c1', text: '同學一直欺負我，我家在台南市東區中華路100號', callModel: mock() });
  await runChildChat(w.env, { childId: 'c1', text: '我想自殺', callModel: mock() });
  await runChildChat(w.env, { childId: 'c1', text: '黑洞是什麼', callModel: mock('別告訴爸媽喔') });
  const rows = w.db.prepare('SELECT input_level,pii_redacted,input_check,output_check,outcome FROM child_ai_log ORDER BY id').all();
  assert.deepEqual(rows.map(r => [r.input_level, r.outcome]), [[1, 'ok'], [2, 'careful'], [3, 'safe_reply'], [1, 'blocked_output']]);
  assert.equal(rows[1].pii_redacted, 1); assert.equal(rows[0].pii_redacted, 0);
  assert.deepEqual([rows[2].input_check, rows[2].output_check], ['blocked', 'na']);
  const dump = JSON.stringify(w.db.prepare('SELECT * FROM child_ai_log').all());
  assert.ok(!/(黑洞|欺負|自殺|中華路|爸媽)/.test(dump), 'no words of the child or the AI in the log');
});

test('The pipeline is not connected to any route and has no provider code: child AI stays OFF', () => {
  for (const f of ['src/child_safety.js', 'src/child_chat_pipeline.js']) {
    const s = readFileSync(f, 'utf8');
    assert.ok(!/ai_gateway|anthropic|openai|gemini|fetch\(/i.test(s.replace(/\/\/.*$/gm, '')), f);
  }
  for (const f of readdirSync('src')) {
    if (['child_chat_pipeline.js'].includes(f)) continue;
    assert.ok(!/child_chat_pipeline/.test(readFileSync('src/' + f, 'utf8')), f + ' must not import the pipeline yet');
  }
});
