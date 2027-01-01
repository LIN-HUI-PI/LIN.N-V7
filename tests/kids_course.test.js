// LUÉN course page: only reviewed Studio content, only for a live child session, never in production.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import kids from '../src/v95_kids_api.js';
import { readCourse, readReleased } from '../src/v95_course.js';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

function fakeDb(lessons, questions, seen = []) {
  return { prepare(sql) { seen.push(sql); return { bind: () => ({
    all: async () => ({ results: sql.includes('luen_lessons') ? lessons : questions }) }) }; } };
}

test('Only published rows are queried, with SELECT statements only', async () => {
  const seen = [];
  await readCourse(fakeDb([], [], seen));
  assert.equal(seen.length, 2);
  for (const sql of seen) {
    assert.match(sql, /^SELECT /);
    assert.match(sql, /\.status='published'/);
    assert.match(sql, /u\.stage='primary'/);
  }
});

test('Broken answers are skipped; missing binding reports not connected', async () => {
  const row = (id, i) => ({ id, prompt: 'p', options_json: '["a","b"]', answer_json: JSON.stringify({ correct_index: i, explanation: 'e' }), hint: '' });
  const out = await readCourse(fakeDb([], [row('ok', 1), row('bad', 5)]));
  assert.deepEqual(out.questions.map(q => q.id), ['ok']);
  assert.equal((await readCourse(undefined)).connected, false);
});

test('Without a child session the page redirects and the API refuses', async () => {
  const env = { DB: { prepare() { throw Error('unused'); } }, OTP_PEPPER: 'x', SESSION_PEPPER: 'y' };
  const page = await kids.fetch(new Request('https://k.test/course'), env);
  assert.equal(page.status, 302);
  const api = await kids.fetch(new Request('https://k.test/api/kids/course'), env);
  assert.equal(api.status, 401);
});

test('Page script is valid and never injects HTML', () => {
  const html = read('kids-public/course.html');
  new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  assert.ok(!/innerHTML|insertAdjacentHTML|localStorage/.test(html));
});

test('Studio database is bound for test builds only', () => {
  assert.ok(read('scripts/prepare_v95_worker.mjs').includes('if(!PROD&&studio){'));
});

test('The learning page links to the course page', () => {
  assert.ok(read('kids-public/learn.html').includes('id="courseLink" href="/course"'));
});

test('Released copy: SELECT only; missing tables report not connected', async () => {
  const seen = [];
  const row = { id: 'a', prompt: 'p', options_json: '["x","y"]', correct: 0, explanation: '', hint: '' };
  const out = await readReleased({ prepare(sql) { seen.push(sql); return { bind: () => ({
    all: async () => ({ results: sql.includes('course_questions') ? [row] : [] }) }) }; } });
  assert.equal(out.questions.length, 1);
  for (const sql of seen) assert.match(sql, /^SELECT /);
  const none = await readReleased({ prepare() { throw Error('no such table'); } });
  assert.equal(none.connected, false);
});

test('The course entry shows only for grade 3 and keeps readable colours', () => {
  const html = read('kids-public/learn.html');
  assert.ok(html.includes("$('courseLink').classList.toggle('hidden',grade!==3)"));
  assert.ok(!/id="courseLink"[^>]*color:inherit/.test(html));
});
