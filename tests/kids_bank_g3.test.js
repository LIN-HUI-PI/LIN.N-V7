// Grade-3 maths question bank (kids-public/learn.html): structure and answer checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../kids-public/learn.html', import.meta.url), 'utf8');
const m = html.match(/\/\*G3-BANK-START\*\/([\s\S]*?)\/\*G3-BANK-END\*\//);
assert.ok(m, 'bank markers present');
const q = (p, a, correct, h, why) => ({ p, a, correct, h, why });
const G3 = vm.runInNewContext('(function(q){' + m[1] + ';return G3})', {})(q);
const all = G3.flatMap(u => u.qs.map(x => ({ unit: u.k, ...x })));

test('Five units, each with at least 9 questions', () => {
  assert.equal(G3.map(u => u.k).join(','), 'angle,div,vol,frac,circle');
  for (const u of G3) assert.ok(u.qs.length >= 9, u.k + ' too small');
});

test('Every question: 3 distinct options, valid answer index, hint and explanation', () => {
  for (const x of all) {
    assert.equal(x.a.length, 3, x.p);
    assert.equal(new Set(x.a).size, 3, 'duplicate options: ' + x.p);
    assert.ok(Number.isInteger(x.correct) && x.correct >= 0 && x.correct < 3, x.p);
    assert.ok(x.h.length > 3 && x.why.length > 3, x.p);
    assert.ok(x.p.length > 3);
  }
});

test('No duplicate questions; correct answer is not always in the same position', () => {
  assert.equal(new Set(all.map(x => x.p)).size, all.length);
  const pos = new Set(all.map(x => x.correct));
  assert.equal(pos.size, 3);
});

test('Division with remainder: stated quotient and remainder are arithmetically right', () => {
  let n = 0;
  for (const x of all.filter(x => x.unit === 'div')) {
    const d = x.p.match(/^(\d+)÷(\d+) 的商和餘數/);
    if (!d) continue;
    const [a, b] = [Number(d[1]), Number(d[2])];
    const want = `商 ${Math.floor(a / b)}，餘 ${a % b}`;
    assert.equal(x.a[x.correct], want, x.p);
    n++;
  }
  assert.ok(n >= 3);
});

test('Plain division and 0 / 1 rules', () => {
  for (const x of all.filter(x => x.unit === 'div')) {
    const d = x.p.match(/^(\d+)÷(\d+) = ？$/);
    if (!d) continue;
    const [a, b] = [Number(d[1]), Number(d[2])];
    assert.equal(x.a[x.correct].replace(/\D/g, ''), String(a / b), x.p);
  }
  const get = p => all.find(x => x.p === p);
  assert.equal(get('0÷7 = ？').a[get('0÷7 = ？').correct], '0');
  assert.equal(get('8÷1 = ？').a[get('8÷1 = ？').correct], '8');
  assert.equal(get('9÷9 = ？').a[get('9÷9 = ？').correct], '1');
});

test('Remainder rules and odd/even', () => {
  const r = all.find(x => x.p.startsWith('除數是 6'));
  assert.equal(r.a[r.correct], '5');
  const odd = all.find(x => x.p.startsWith('下面哪一個數是奇數'));
  assert.equal(Number(odd.a[odd.correct]) % 2, 1);
  for (const o of odd.a.filter((_, i) => i !== odd.correct)) assert.equal(Number(o) % 2, 0);
  const even = all.find(x => x.p.startsWith('下面哪一個數是偶數'));
  assert.equal(Number(even.a[even.correct]) % 2, 0);
  for (const o of even.a.filter((_, i) => i !== even.correct)) assert.equal(Number(o) % 2, 1);
  const apples = all.find(x => x.p.startsWith('有 41 個蘋果'));
  assert.equal(apples.a[apples.correct], '6 盒，剩 5 個');
});

test('Litres and millilitres: conversions are right', () => {
  const ml = s => {
    const L = s.match(/(\d+) 公升/), M = s.match(/(\d+) 毫升/);
    return (L ? Number(L[1]) * 1000 : 0) + (M ? Number(M[1]) : 0);
  };
  const g = p => all.find(x => x.p.startsWith(p));
  for (const [p, want] of [['2 公升 = 多少毫升', 2000], ['1 公升 = 多少毫升', 1000], ['2 公升 500', 2500]]) {
    const x = g(p); assert.equal(ml(x.a[x.correct]), want, p);
  }
  const small = g('下面哪一個最少');
  const vals = small.a.map(ml);
  assert.equal(vals[small.correct], Math.min(...vals));
  const big = g('下面哪一個最多');
  const bv = big.a.map(ml);
  assert.equal(bv[big.correct], Math.max(...bv));
  const sum = g('3 公升 200 毫升 + 1 公升 500');
  assert.equal(ml(sum.a[sum.correct]), 4700);
  const sub = g('1 公升 − 300');
  assert.equal(ml(sub.a[sub.correct]), 700);
});

test('Circle: diameter is twice the radius', () => {
  const a = all.find(x => x.p.startsWith('一個圓的半徑是 5'));
  assert.equal(a.a[a.correct], '10 公分');
  const b = all.find(x => x.p.startsWith('一個圓的直徑是 12'));
  assert.equal(b.a[b.correct], '6 公分');
});

test('Fractions: parts, numerator and denominator are right', () => {
  const g = p => all.find(x => x.p.startsWith(p));
  const a = g('把一個披薩'); assert.equal(a.a[a.correct], '1/4');
  const b = g('把一條蛋糕'); assert.equal(b.a[b.correct], '3/8');
  const c = g('在 3/5 裡，分母'); assert.equal(c.a[c.correct], '5');
  const d = g('在 3/5 裡，分子'); assert.equal(d.a[d.correct], '3');
  const e = g('把一條緞帶'); assert.equal(e.a[e.correct], '4/6');
});

test('Unit picker and question picker are wired into the page', () => {
  assert.ok(html.includes('id="units"') && html.includes('id="unitsWrap"'));
  assert.ok(html.includes('pickQuestions()'));
  assert.ok(html.includes('總複習') && !html.includes('綜合練習'));
});

test('No old name, no banned words, no external script in the bank', () => {
  const text = m[1];
  assert.ok(!/MiNi|孩童|成人/.test(text));
  assert.ok(!/https?:\/\//.test(text));
});
