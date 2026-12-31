import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const learn = fs.readFileSync('kids-public/learn.html', 'utf8');

function bank() {
  const m = learn.match(/\/\*CN3-BANK-START\*\/([\s\S]*?)\/\*CN3-BANK-END\*\//);
  assert.ok(m, 'CN3 bank markers');
  const ctx = {};
  vm.runInNewContext(`const q=(p,a,correct,h,why)=>({p,a,correct,h,why});${m[1]};this.CN3=CN3;`, ctx);
  return ctx.CN3;
}

test('國語三年級題庫結構正確', () => {
  const B = bank();
  assert.equal(B.map(u => u.k).join(','), 'l7,l10,l11,l12');
  assert.equal(B[0].name, '部首和詞語');
  for (const u of B) assert.ok(u.qs.length >= 9 && u.qs.length <= 15, u.k);
  const qs = B.flatMap(u => u.qs);
  for (const x of qs) {
    assert.equal(x.a.length, 3, x.p);
    assert.equal(new Set(x.a).size, 3, x.p);
    assert.ok(x.correct >= 0 && x.correct < 3, x.p);
    assert.ok(x.h && x.why, x.p);
    assert.ok(!x.p.includes('看圖'), '無圖題不可寫看圖');
  }
  assert.equal(new Set(qs.map(x => x.p)).size, qs.length);
});

test('國語三年級有單元按鈕並接上出題', () => {
  assert.ok(learn.includes("subject==='chinese'&&grade===3"));
  assert.ok(learn.includes("cunit='l7'"));
  assert.ok(learn.includes('CN3.map(x=>[x.k,x.name])'));
  assert.ok(learn.includes("G3.map(x=>[x.k,x.name]).concat([['all','總複習']])"));
});

test('國語題庫是原創：沒有整句照抄課文', () => {
  const text = JSON.stringify(bank());
  for (const line of ['長長的老街', '淡水的過往', '淡水的現在', '愈嚼愈香', '靜靜的看著河口', '輕輕的搖盪', '萬里無雲好天氣', '葡萄香氣直入鼻', '開口一唱肉落地', '心情就特別愉悅', '免得孩子們跑進來', '要是有模仿貓', '發揮特長']) {
    assert.ok(!text.includes(line), line);
  }
});

test('國語題目不依賴課文，單元名稱不用課次', () => {
  for (const u of bank()) {
    assert.ok(!/第.+課/.test(u.name), u.name);
    for (const x of u.qs) assert.ok(!/課文|課名|模仿貓/.test(x.p + x.h + x.why), x.p);
  }
});
