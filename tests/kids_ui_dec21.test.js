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

test('The angle-comparison question has a drawn figure and no longer refers to unseen angles', () => {
  assert.ok(!learn.includes('角 A 的兩邊張得比角 B 更開'));
  assert.ok(learn.includes("q('看圖，哪一個角比較大？'"));
  assert.ok(learn.includes("fig:{k:'angles',a:35,b:75,la:120,lb:70}"), 'A is smaller but has longer sides');
  assert.ok(learn.includes('id="fig"') && learn.includes('drawFig(x.fig)') && learn.includes('fig:x.fig'));
});
test('Every question that says 看圖 carries a figure', () => {
  const bank = learn.slice(learn.indexOf('/*G3-BANK-START*/'), learn.indexOf('/*G3-BANK-END*/'));
  const lines = bank.split('\n').filter(l => l.includes('看圖'));
  assert.ok(lines.length >= 1);
  for (const l of lines) assert.ok(l.includes('fig:'), l.slice(0, 40));
});

test('社會 is a subject with a starter bank (answers valid, 3 options each)', () => {
  assert.ok(learn.includes("['social','🏘️','社會']"));
  const m = learn.match(/social:\[(q\([\s\S]*?\))\],philosophy:/)[1];
  const q = (p, a, c, h, w) => ({ p, a, c, h, w });
  const list = vm.runInNewContext('[' + m + ']', { q });
  assert.ok(list.length >= 5);
  for (const x of list) { assert.equal(x.a.length, 3); assert.ok(x.c >= 0 && x.c < 3); assert.ok(x.h && x.w); }
  assert.equal(list[0].a[list[0].c], '東');
  assert.equal(list[1].a[list[1].c], '東方');
});
