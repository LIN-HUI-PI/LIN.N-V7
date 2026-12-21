// Child pages: review unit placement, one-row header, art canvas, trimmed idea lists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const learn = readFileSync(new URL('../kids-public/learn.html', import.meta.url), 'utf8');
const studio = readFileSync(new URL('../kids-public/studio.html', import.meta.url), 'utf8');

test('Review unit is named 總複習 and comes after 圓 (last)', () => {
  assert.ok(learn.includes("G3.map(x=>[x.k,x.name]).concat([['all','總複習']])"));
  assert.ok(!learn.includes('綜合練習'));
  assert.ok(learn.includes("let unit='angle'"), 'first unit is the default, not the review');
});

test('Home header keeps 學習助理 and its buttons on one row', () => {
  assert.ok(learn.includes('header{flex-wrap:nowrap}'));
  assert.ok(learn.includes('white-space:nowrap'));
  assert.ok(learn.includes('<span class="hdrbtns">'));
});

test('The struck-out line is removed from the home card', () => {
  assert.ok(!learn.includes('不用急著答對，我們可以慢慢想懂。'));
});

test('Studio ideas: 1 to 2 fixed ideas per purpose', () => {
  const m = studio.match(/var IDEAS=\{([\s\S]*?)\n\};/);
  const ideas = vm.runInNewContext('({' + m[1] + '})');
  assert.equal(Object.keys(ideas).length, 8);
  for (const k of Object.keys(ideas)) assert.ok(ideas[k].length >= 1 && ideas[k].length <= 2, k);
});

test('Art helper: blank canvas, black pen, eraser, clear; nothing stored or sent', () => {
  assert.ok(studio.includes('<canvas id="pad"'));
  assert.ok(studio.includes("'#000'") && studio.includes("'#fff'"));
  for (const id of ['penBtn', 'eraBtn', 'clrBtn', 'artWrap']) assert.ok(studio.includes('id="' + id + '"'), id);
  assert.ok(studio.includes("a.purpose!=='art'"), 'canvas only for the art helper');
  assert.ok(studio.includes('touch-action:none'));
  const code = [...studio.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x => x[1])[0];
  assert.ok(!/toDataURL|toBlob|FormData|createObjectURL|localStorage|fetch\([^)]*pad/.test(code.slice(code.indexOf('var pad='))));
});

test('Art ideas do not ask for colours the black pen cannot make', () => {
  const m = studio.match(/\nart:\[([^\]]*)\]/)[1];
  assert.ok(!/顏色/.test(m));
});
