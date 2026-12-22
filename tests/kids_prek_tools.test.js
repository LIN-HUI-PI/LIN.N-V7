// Preschool (幼兒) zone and per-helper small tools.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const learn = readFileSync(new URL('../kids-public/learn.html', import.meta.url), 'utf8');
const studio = readFileSync(new URL('../kids-public/studio.html', import.meta.url), 'utf8');

test('幼兒 button comes before 一年級 (grade 0 first in the grade list)', () => {
  assert.ok(learn.includes("for(let i=0;i<=6;i++)"));
  assert.ok(learn.includes("i===0?'幼兒':nums[i]+'年級'"));
});

test('Preschool zone has three categories with picture + trace items', () => {
  const m = learn.match(/\/\*PRE-START\*\/([\s\S]*?)\/\*PRE-END\*\//)[1];
  const PRE = vm.runInNewContext('(' + m.slice(m.indexOf('const PRE=') + 10, m.indexOf('\n];') + 2).trim() + ')');
  assert.equal(PRE.map(c => c.name).join(','), '注音符號,結合韻,字母大小寫');
  assert.equal(PRE[0].items.map(i => i[0]).join(''), 'ㄅㄆㄇㄈ');
  assert.ok(PRE[1].items.some(i => i[0] === 'ㄧㄚ'));
  assert.equal(PRE[2].items.map(i => i[0]).slice(0, 2).join(','), 'Aa,Bb');
  for (const c of PRE) for (const it of c.items) assert.ok(it[1] && it[2], 'every item has a picture and a word');
});

test('Preschool tracing: needs coverage and little ink outside the letter; nothing stored or sent', () => {
  const m = learn.match(/\/\*PRE-START\*\/([\s\S]*?)\/\*PRE-END\*\//)[1];
  assert.ok(m.includes('s.cover>=.7') && m.includes('s.outside<=.5'));
  assert.ok(!/fetch\(|XMLHttpRequest|toDataURL|toBlob|localStorage|sessionStorage|https?:\/\//.test(m));
  for (const id of ['preWrap', 'preCats', 'preCv', 'preClear', 'preNext', 'preMsg', 'preStars', 'prePic', 'preTitle', 'mainCourse'])
    assert.ok(learn.includes('id="' + id + '"'), id);
  assert.ok(learn.includes('touch-action:none'));
});

test('Preschool zone text avoids banned words', () => {
  const m = learn.match(/\/\*PRE-START\*\/([\s\S]*?)\/\*PRE-END\*\//)[1] + learn.match(/<div id="preWrap"[\s\S]*?<div id="mainCourse">/)[0];
  assert.ok(!/孩童|成人|MiNi/.test(m));
});

test('Every helper except art has a small tool; art has the canvas', () => {
  const m = studio.match(/\/\*TOOLS-START\*\/([\s\S]*?)\/\*TOOLS-END\*\//)[1];
  for (const k of ['fashion', 'science', 'coding', 'story', 'architecture', 'color', 'invention']) assert.ok(new RegExp('\\n' + k + ':function').test(m), k);
  assert.ok(studio.includes('id="toolWrap"') && studio.includes('buildTool(a.purpose)'));
  assert.ok(studio.includes('<canvas id="pad"'));
});

test('Studio tools set text only with textContent and keep nothing', () => {
  const m = studio.match(/\/\*TOOLS-START\*\/([\s\S]*?)\/\*TOOLS-END\*\//)[1];
  assert.ok(!/innerHTML|insertAdjacentHTML|eval\(|fetch\(|localStorage|sessionStorage|https?:\/\//.test(m));
});

test('Sandwich order in the coding tool is the right order', () => {
  assert.ok(studio.includes("var steps=['拿出兩片麵包','抹上果醬','放上水果','蓋上另一片麵包']"));
});

test('Color mixing table is correct', () => {
  for (const x of ["'紅黃':['橘色'", "'黃藍':['綠色'", "'紅藍':['紫色'", "'紅白':['粉紅色'"]) assert.ok(studio.includes(x), x);
});

test('Zhuyin and vowel-combo pictures also show the word in zhuyin', () => {
  for (const x of ["['ㄅ','🍮','布丁','ㄅㄨˋ ㄉㄧㄥ']", "['ㄆ','🍎','蘋果','ㄆㄧㄥˊ ㄍㄨㄛˇ']", "['ㄈ','🏠','房子','ㄈㄤˊ ㄗ˙']", "['ㄩㄝ','🌙','月','ㄩㄝˋ']"]) assert.ok(learn.includes(x), x);
  assert.ok(learn.includes("(it[3]?'　'+it[3]:'')"));
});

test('ㄅㄆㄇㄈ show the teacher-made picture cards (inline, no network)', () => {
  const m = learn.match(/\/\*PRE-START\*\/([\s\S]*?)\/\*PRE-END\*\//)[1];
  for (const k of ['ㄅ', 'ㄆ', 'ㄇ', 'ㄈ']) assert.match(m, new RegExp("'" + k + "':'data:image/webp;base64,"), k);
  assert.ok(learn.includes('id="preImg"'));
  assert.ok(!/https?:\/\//.test(m), 'no URLs in the preschool code');
});

test('下一個 is never locked, so a child can always move on', () => {
  const m = learn.match(/\/\*PRE-START\*\/([\s\S]*?)\/\*PRE-END\*\//)[1];
  assert.ok(!m.includes("$('preNext').disabled=true"));
  assert.ok(!m.includes("preNext').disabled=!"));
});

test('幼兒 has a 上一個 button that steps back and wraps to the previous category', () => {
  assert.ok(learn.includes('id="prePrev"'));
  const m = learn.match(/\/\*PRE-START\*\/([\s\S]*?)\/\*PRE-END\*\//)[1];
  assert.ok(m.includes("$('prePrev').onclick=()=>{if(preIdx>0){preIdx--}else{preCat=(preCat+PRE.length-1)%PRE.length;preIdx=PRE[preCat].items.length-1}"));
  assert.ok(learn.indexOf('id="prePrev"') < learn.indexOf('id="preClear"') && learn.indexOf('id="preClear"') < learn.indexOf('id="preNext"'));
});
