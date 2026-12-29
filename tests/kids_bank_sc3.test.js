import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const learn = fs.readFileSync('kids-public/learn.html', 'utf8');

function bank() {
  const m = learn.match(/\/\*SC3-BANK-START\*\/([\s\S]*?)\/\*SC3-BANK-END\*\//);
  assert.ok(m, 'SC3 bank markers');
  const ctx = {};
  vm.runInNewContext(`const q=(p,a,correct,h,why)=>({p,a,correct,h,why});${m[1]};this.SC3=SC3;`, ctx);
  return ctx.SC3;
}

test('自然三年級題庫結構正確', () => {
  const B = bank();
  assert.equal(B.map(u => u.k).join(','), 'u2,u3,u4');
  const all = B.flatMap(u => u.qs);
  for (const x of all) {
    assert.equal(x.a.length, 3, x.p);
    assert.equal(new Set(x.a).size, 3, x.p);
    assert.ok(x.correct >= 0 && x.correct < 3, x.p);
    assert.ok(x.h && x.why, x.p);
    assert.ok(!x.p.includes('看圖'), x.p);
  }
  assert.equal(new Set(all.map(x => x.p)).size, all.length);
  for (const u of B) assert.ok(u.qs.length >= 8 && u.qs.length <= 30, u.name);
});

test('自然三年級有單元按鈕與總複習並接上出題', () => {
  assert.ok(learn.includes("subject==='science'&&grade===3"));
  assert.ok(learn.includes("sunit='u4'"));
  assert.ok(learn.includes('SC3.map(x=>[x.k,x.name])'));
  assert.ok(learn.includes("G3.map(x=>[x.k,x.name]).concat([['all','總複習']])"));
});

test('自然題庫沒有「不宜評量」的內容（空氣砲、飄浮的迴紋針）', () => {
  const text = JSON.stringify(bank());
  for (const w of ['空氣砲', '迴紋針', '紙杯']) assert.ok(!text.includes(w), w);
});

test('自然單元3、4 補上課本的吸盤、空氣品質、清潔與氣泡水題目', () => {
  const B = bank();
  const text = (k) => JSON.stringify(B.find(u => u.k === k).qs);
  for (const w of ['吸盤', 'AQI', '空氣汙染']) assert.ok(text('u3').includes(w), w);
  for (const w of ['蝶豆花', '洗碗精', '二氧化碳']) assert.ok(text('u4').includes(w), w);
});

test('自然題目不沿用課本原句與原情境', () => {
  const text = JSON.stringify(bank());
  for (const w of ['水上漂浮床', '旗子飄得越高', '砂糖加進紅茶', '把杯子垂直倒放']) assert.ok(!text.includes(w), w);
});
