import { classifyInput, checkOutput, redactPersonal } from '../src/child_safety.js';
import { CASES, OUTPUT_CASES } from '../tests/child_safety_cases.js';
const rows = ['| 類型 | 孩子說的話 | 期望 | 實際 | 訊號 |', '|---|---|---|---|---|'];
let fp = 0, fn = 0;
for (const [k, t, want] of CASES) { const r = classifyInput(t); const mark = r.level === want ? '' : ' ⚠'; rows.push(`| ${k} | ${t} | ${want} | ${r.level}${mark} | ${r.signals.join(',')} |`); }
console.log(rows.join('\n'));
console.log('\n| 輸出檢查案例 | 實際 |\n|---|---|');
for (const [, t, want] of OUTPUT_CASES) console.log(`| ${t || '（空白）'} | ${checkOutput(t).check}（期望 ${want}） |`);
