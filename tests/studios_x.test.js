import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(join(here, '../public/index.html'), 'utf8');
const inline = page.match(/<script>([\s\S]*?)<\/script>/)[1];
const block = inline.match(/\/\*STUDIOS:START\*\/([\s\S]*?)\/\*STUDIOS:END\*\//)[1];

function pure() {
  const ctx = { html: (x) => String(x), app: { addEventListener() {} }, s: {}, localStorage: { getItem: () => null, setItem() {} }, FormData: class {}, Date, Math };
  vm.runInNewContext(block + ';this.api={hexNorm,contrast,contrastGrade,harmony,hexToHsl,hslToHex,dayAdd,reviewCard,dueCards,setResearchStatus,hasHardEvidence,riskScore,riskLevel,riskWarn,riskSort,setRiskStatus,xClean}', ctx);
  return ctx.api;
}

test('hexNorm accepts #RGB/#RRGGBB only and normalizes case', () => {
  const { hexNorm } = pure();
  assert.equal(hexNorm('#abc'), '#AABBCC');
  assert.equal(hexNorm('c9a35b'), '#C9A35B');
  for (const bad of ['', 'zzz', '#12', '#1234567', 'red', null, '#12345g']) assert.equal(hexNorm(bad), null);
});

test('WCAG contrast: black/white is 21, same color is 1, grades follow thresholds', () => {
  const { contrast, contrastGrade } = pure();
  assert.ok(Math.abs(contrast('#000000', '#FFFFFF') - 21) < 1e-9);
  assert.ok(Math.abs(contrast('#777777', '#777777') - 1) < 1e-9);
  assert.ok(Math.abs(contrast('#777777', '#FFFFFF') - 4.478) < 0.01); // known reference value ~4.48
  assert.equal(contrastGrade(21), 'AAA');
  assert.equal(contrastGrade(4.5), 'AA');
  assert.equal(contrastGrade(3), 'AA large');
  assert.equal(contrastGrade(2.99), 'fail');
});

test('harmony: complementary/triadic of red are exact; analogous keeps base; mono has 5 steps', () => {
  const { harmony } = pure();
  assert.deepEqual([...harmony('#FF0000', 'complementary')], ['#FF0000', '#00FFFF']);
  assert.deepEqual([...harmony('#FF0000', 'triadic')], ['#FF0000', '#00FF00', '#0000FF']);
  const an = harmony('#C9A35B', 'analogous');
  assert.equal(an.length, 3); assert.equal(an[1], '#C9A35B');
  assert.equal(harmony('#336699', 'mono').length, 5);
  assert.equal(harmony('nope', 'mono'), null);
  assert.equal(harmony('#336699', 'unknown'), null);
});

test('hsl round trip is stable for sample colors', () => {
  const { hexToHsl, hslToHex } = pure();
  for (const c of ['#C9A35B', '#17140F', '#336699', '#FFFFFF', '#000000', '#FF00AA']) {
    const { h, s, l } = hexToHsl(c);
    assert.equal(hslToHex(h, s, l), c);
  }
});

test('Leitner review: again→box1 due +1, good advances, easy skips, cap at box 5, month rollover', () => {
  const { reviewCard, dayAdd, dueCards } = pure();
  assert.equal(dayAdd('2026-12-31', 1), '2027-01-01');
  assert.equal(dayAdd('2028-02-28', 1), '2028-02-29');
  const c = { id: 'a', front: 'f', back: 'b', box: 2, due: '2026-12-01' };
  assert.deepEqual({ ...reviewCard(c, 'again', '2026-12-01') }, { id: 'a', front: 'f', back: 'b', box: 0, due: '2026-12-02' });
  assert.equal(reviewCard(c, 'good', '2026-12-01').due, '2026-12-09');
  assert.equal(reviewCard(c, 'easy', '2026-12-01').box, 4);
  assert.equal(reviewCard({ ...c, box: 4 }, 'easy', '2026-12-01').due, '2026-12-17');
  assert.equal(reviewCard(c, 'bogus', '2026-12-01'), c);
  const list = [{ ...c, id: 'x', due: '2026-12-03' }, { ...c, id: 'y', due: '2026-11-30' }, { ...c, id: 'z', due: '2026-12-01' }];
  assert.deepEqual(dueCards(list, '2026-12-01').map(x => x.id), ['y', 'z']);
});

test('Research: inference/self-report cannot support or refute; hard evidence can', () => {
  const { setResearchStatus } = pure();
  const r = { evidence: [{ id: '1', text: 't', label: 'inferred' }, { id: '2', text: 't', label: 'reported' }], status: 'open' };
  assert.equal(setResearchStatus(r, 'supported').ok, false);
  assert.equal(setResearchStatus(r, 'refuted').ok, false);
  assert.equal(r.status, 'open');
  assert.equal(setResearchStatus(r, 'testing').ok, true);
  r.evidence.push({ id: '3', text: 't', label: 'verified' });
  assert.equal(setResearchStatus(r, 'supported').ok, true);
  assert.equal(r.status, 'supported');
  assert.equal(setResearchStatus(r, 'nonsense').ok, false);
});

test('Risk register: score, level thresholds, sort, warning and status guard', () => {
  const { riskScore, riskLevel, riskSort, riskWarn, setRiskStatus } = pure();
  const mk = (L, I, extra = {}) => ({ id: `${L}${I}`, title: 't', likelihood: L, impact: I, irreversible: false, mitigation: '', status: 'open', ...extra });
  assert.equal(riskScore(mk(3, 5)), 15);
  assert.equal(riskLevel(mk(3, 5)), 'high');
  assert.equal(riskLevel(mk(2, 4)), 'medium');
  assert.equal(riskLevel(mk(2, 3)), 'low');
  assert.equal(riskLevel(mk(7 / 7 * 2, 4)), 'medium');
  assert.deepEqual(riskSort([mk(1, 1), mk(5, 5), mk(2, 5)]).map(r => riskScore(r)), [25, 10, 1]);
  assert.equal(riskSort([mk(2, 2), mk(2, 2, { id: 'irr', irreversible: true })])[0].id, 'irr');
  assert.ok(riskWarn(mk(1, 1, { irreversible: true })));
  assert.equal(riskWarn(mk(1, 1, { irreversible: true, mitigation: 'x' })), '');
  const r = mk(4, 4);
  assert.equal(setRiskStatus(r, 'mitigated').ok, false);
  r.mitigation = 'backup';
  assert.equal(setRiskStatus(r, 'mitigated').ok, true);
});

test('xClean drops invalid entries, never trusts saved status, caps lengths', () => {
  const { xClean } = pure();
  const d = xClean({
    brand: [{ id: 'b', name: 'Brand', colors: ['#abc', 'javascript:alert(1)', 'red', '"><script>'] }, { id: 'c', name: '' }],
    art: [{ id: 'a', name: 'p', kind: 'weird', colors: ['#fff', 'bxd'] }, { id: 'e', name: 'none', colors: ['bxd'] }],
    cards: [{ id: '1', front: 'f', back: 'b', box: 99, due: 'garbage' }, { id: '2', front: '', back: 'b' }],
    research: [{ id: 'r', question: 'q', status: 'supported', evidence: [{ id: 'e', text: 'guess', label: 'inferred' }, { id: 'f', text: 'x', label: 'made-up' }] }],
    risks: [{ id: 'k', title: 't', likelihood: 3, impact: 3, status: 'mitigated', mitigation: '' }, { id: 'l', title: 't', likelihood: 9, impact: 1 }, { id: 'm', title: 't', likelihood: 2.5, impact: 1 }]
  });
  assert.deepEqual([...d.brand[0].colors], ['#AABBCC']);
  assert.equal(d.brand.length, 1);
  assert.deepEqual([...d.art[0].colors], ['#FFFFFF']);
  assert.equal(d.art[0].kind, 'mono');
  assert.equal(d.art.length, 1);
  assert.equal(d.cards.length, 1);
  assert.equal(d.cards[0].box, 0);
  assert.match(d.cards[0].due, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(d.research[0].status, 'open');
  assert.equal(d.research[0].evidence.length, 1);
  assert.equal(d.risks.length, 1);
  assert.equal(d.risks[0].status, 'open');
  assert.equal(xClean('garbage').risks.length, 0);
});

// UI flow through the real inline script
function ui() {
  const events = new Map(), storage = new Map(), alerts = [];
  const app = { innerHTML: '', addEventListener: (t, f) => events.set(t, f) };
  const me = { ok: true, authenticated: false, authEnabled: true, aiEnabled: false, aiCostGuardReady: true, plan: 'guest', dailyAiLimit: 0, dailyAiUsed: 0, dailyAiRemaining: 0 };
  const calls = [];
  const sandbox = {
    console, document: { getElementById: () => app, body: { style: {} } }, window: { addEventListener() {}, scrollTo() {} },
    location: { protocol: 'https:', hostname: 'x.example' }, confirm: () => true, alert: (m) => alerts.push(m),
    localStorage: { getItem: (k) => storage.get(k) || null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    fetch: async (url) => { calls.push(String(url)); return { ok: true, json: async () => me }; },
    FormData: class { constructor(f) { this.f = f.values; } get(k) { return this.f[k] ?? null; } },
    navigator: {}, URL, Date, Math
  };
  vm.runInNewContext(inline, sandbox, { timeout: 3000 });
  const click = (action, dataset = {}) => events.get('click')({ target: { closest: (sel) => sel === '[data-saction]' ? { dataset: { saction: action, ...dataset } } : { dataset: { action: '' } } } });
  const submit = (kind, values) => events.get('submit')({ target: { dataset: { sform: kind }, values }, preventDefault() {} });
  const legacy = (action, extra = {}) => events.get('click')({ target: { closest: () => ({ dataset: { action, ...extra } }) } });
  const saved = () => JSON.parse(storage.get('neluun_studios_x1') || 'null');
  return { app, storage, alerts, calls, click, submit, legacy, saved };
}
async function open(id) { const u = ui(); await new Promise(r => setImmediate(r)); u.legacy('view', { target: 'tools' }); u.click('open', { id }); return u; }

test('UI Brand: valid card saved with contrast table; bad color rejected', async () => {
  const u = await open('brand');
  u.submit('x-brand', { name: '野食光', positioning: '早餐', audience: '上班族', keywords: 'a, b，c', colors: '#c9a35b #17140f' });
  assert.equal(u.saved().brand.length, 1);
  assert.deepEqual(u.saved().brand[0].colors, ['#C9A35B', '#17140F']);
  assert.equal(u.saved().brand[0].keywords.length, 3);
  assert.match(u.app.innerHTML, /白字/);
  u.submit('x-brand', { name: 'bad', colors: '#12' });
  assert.equal(u.saved().brand.length, 1);
  assert.equal(u.alerts.length, 1);
});

test('UI Art: generate preview then save; save without preview is rejected', async () => {
  const u = await open('art');
  u.submit('x-artSave', { name: 'x' });
  assert.equal(u.saved(), null);
  u.submit('x-artGen', { base: '#FF0000', kind: 'complementary' });
  assert.match(u.app.innerHTML, /#00FFFF/);
  u.submit('x-artSave', { name: '紅青', note: 'n' });
  assert.deepEqual(u.saved().art[0].colors, ['#FF0000', '#00FFFF']);
  u.submit('x-artGen', { base: 'nope', kind: 'mono' });
  assert.equal(u.alerts.length, 2);
});

test('UI Learning: add card, reveal, grade moves due date forward', async () => {
  const u = await open('learning');
  u.submit('x-card', { front: 'Q', back: 'A' });
  assert.match(u.app.innerHTML, /到期 1／共 1 張/);
  assert.ok(!u.app.innerHTML.includes('data-grade'), 'grade buttons hidden before reveal');
  u.click('x-show');
  assert.match(u.app.innerHTML, /data-grade="good"/);
  const id = u.saved().cards[0].id;
  u.click('x-grade', { id, grade: 'good' });
  assert.equal(u.saved().cards[0].box, 1);
  assert.match(u.app.innerHTML, /到期 0／共 1 張/);
});

test('UI Research: cannot mark supported on inference; can after verified evidence', async () => {
  const u = await open('research');
  u.submit('x-rq', { question: 'Q?', hypothesis: 'H' });
  const rid = u.saved().research[0].id;
  u.submit('x-ev', { rid, text: 'guess', label: 'inferred' });
  u.submit('x-rstatus', { rid, status: 'supported' });
  assert.equal(u.saved().research[0].status, 'open');
  assert.match(u.alerts.at(-1), /不能標為已獲支持/);
  u.submit('x-ev', { rid, text: 'ran test', label: 'verified' });
  u.submit('x-rstatus', { rid, status: 'supported' });
  assert.equal(u.saved().research[0].status, 'supported');
  const ev = u.saved().research[0].evidence.find(e => e.label === 'verified').id;
  u.click('x-delEv', { id: rid, ev });
  assert.equal(u.saved().research[0].status, 'testing');
});

test('UI Safety: risk added, irreversible without mitigation is warned, status guarded', async () => {
  const u = await open('safety');
  u.submit('x-risk', { title: 'R', likelihood: '4', impact: '5', irreversible: 'on', mitigation: '' });
  assert.match(u.app.innerHTML, /不可逆且尚無緩解措施/);
  const rid = u.saved().risks[0].id;
  u.submit('x-rkstatus', { rid, status: 'mitigated', mitigation: '' });
  assert.equal(u.saved().risks[0].status, 'open');
  u.submit('x-rkstatus', { rid, status: 'mitigated', mitigation: '改為可還原' });
  assert.equal(u.saved().risks[0].status, 'mitigated');
  u.submit('x-risk', { title: 'bad', likelihood: '9', impact: '1' });
  assert.equal(u.saved().risks.length, 1);
});

test('Extended studios use their own key and make no network calls', async () => {
  assert.ok(page.includes('neluun_studios_x1'));
  const u = await open('learning');
  const before = u.calls.length;
  u.submit('x-card', { front: 'Q', back: 'A' });
  u.click('x-show');
  assert.equal(u.calls.length, before);
  assert.ok(!/fetch\(|XMLHttpRequest|\/api\//.test(block));
});
