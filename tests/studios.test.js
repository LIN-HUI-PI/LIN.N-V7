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

// Pure-logic sandbox: only the calculation/cleaning functions, no DOM.
function pure() {
  const ctx = { html: (x) => String(x), app: { addEventListener() {} }, s: {}, localStorage: { getItem: () => null, setItem() {} }, FormData: class {}, Date, Math };
  vm.runInNewContext(block + ';this.api={studioNum,studioItemCost,studioRow,studioClean,fmt,STUDIOS}', ctx);
  return ctx.api;
}

test('studioNum accepts only finite numbers within range', () => {
  const { studioNum } = pure();
  assert.equal(studioNum('12.5', 0, 100), 12.5);
  assert.equal(studioNum('', 0, 100), null);
  assert.equal(studioNum('abc', 0, 100), null);
  assert.equal(studioNum('-1', 0, 100), null);
  assert.equal(studioNum('101', 0, 100), null);
  assert.equal(studioNum('Infinity', 0, 1e9), null);
  assert.equal(studioNum(null, 0, 100), null);
});

test('cost, margin and cost percentage are computed from recipe lines', () => {
  const { studioRow } = pure();
  const ings = [{ id: 'a', name: '蛋', unit: '個', cost: 6 }, { id: 'b', name: '餅皮', unit: '張', cost: 5 }];
  const item = { id: 'x', name: '蛋餅', price: 35, recipe: [{ ingId: 'a', qty: 1 }, { ingId: 'b', qty: 1 }] };
  const r = studioRow(item, ings, 35);
  assert.equal(r.cost, 11);
  assert.equal(r.margin, 24);
  assert.ok(Math.abs(r.costPct - 31.4285714) < 1e-6);
  assert.ok(Math.abs(r.marginPct - 68.5714286) < 1e-6);
  assert.equal(r.flag, 'ok');
});

test('items above the target cost percentage are flagged high', () => {
  const { studioRow } = pure();
  const ings = [{ id: 'a', name: '肉', unit: '克', cost: 0.5 }];
  const item = { id: 'x', name: '排餐', price: 100, recipe: [{ ingId: 'a', qty: 100 }] };
  assert.equal(studioRow(item, ings, 35).flag, 'high');
  assert.equal(studioRow(item, ings, 60).flag, 'ok');
});

test('missing ingredient and empty recipe are flagged, never silently zero-cost ok', () => {
  const { studioRow } = pure();
  const missing = studioRow({ id: 'x', name: 'n', price: 50, recipe: [{ ingId: 'gone', qty: 2 }] }, [], 35);
  assert.equal(missing.flag, 'missing');
  const none = studioRow({ id: 'y', name: 'n', price: 50, recipe: [] }, [], 35);
  assert.equal(none.flag, 'norecipe');
});

test('zero price does not divide by zero', () => {
  const { studioRow } = pure();
  const r = studioRow({ id: 'z', name: 'free', price: 0, recipe: [{ ingId: 'a', qty: 1 }] }, [{ id: 'a', name: 'a', unit: 'u', cost: 1 }], 35);
  assert.equal(r.costPct, null);
  assert.equal(r.marginPct, null);
});

test('studioClean drops invalid data and enforces limits', () => {
  const { studioClean } = pure();
  const d = studioClean({
    ingredients: [{ id: 'a', name: 'ok', unit: 'g', cost: 1 }, { id: 'b', name: '', unit: 'g', cost: 1 }, { id: 'c', name: 'neg', unit: 'g', cost: -3 }, null],
    items: [{ id: 'i', name: 'item', price: 10, recipe: [{ ingId: 'a', qty: 2 }, { ingId: 'a', qty: 'x' }] }, { id: 'j', name: 'bad', price: 'NaN' }],
    targetCostPct: 500
  });
  assert.equal(d.ingredients.length, 1);
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].recipe.length, 1);
  assert.equal(d.targetCostPct, 35);
  assert.equal(studioClean('garbage').items.length, 0);
  assert.equal(studioClean({ ingredients: Array.from({ length: 500 }, (_, i) => ({ id: 'i' + i, name: 'n', unit: 'u', cost: 1 })) }).ingredients.length, 200);
});

test('six studios are defined and all are marked ready (batch 2)', () => {
  const { STUDIOS } = pure();
  assert.equal(STUDIOS.map(x => x.id).join(','), 'brand,art,learning,business,research,safety');
  assert.equal(STUDIOS.filter(x => x.ready).length, 6);
});

test('studio code never calls the network or AI endpoints', () => {
  assert.ok(!/fetch\(|XMLHttpRequest|\/api\//.test(block), 'studios block must stay local-only');
});

// Full UI flow through the real inline script.
function ui() {
  const events = new Map(), storage = new Map();
  const app = { innerHTML: '', addEventListener: (t, f) => events.set(t, f) };
  const me = { ok: true, authenticated: false, authEnabled: true, aiEnabled: false, aiCostGuardReady: true, plan: 'guest', dailyAiLimit: 0, dailyAiUsed: 0, dailyAiRemaining: 0 };
  const sandbox = {
    console, document: { getElementById: () => app, body: { style: {} } }, window: { addEventListener() {}, scrollTo() {} },
    location: { protocol: 'https:', hostname: 'x.example' }, confirm: () => true, alert() {},
    localStorage: { getItem: (k) => storage.get(k) || null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    fetch: async () => ({ ok: true, json: async () => me }),
    FormData: class { constructor(f) { this.f = f.values; } get(k) { return this.f[k] ?? null; } },
    navigator: {}, URL, Date, Math
  };
  vm.runInNewContext(inline, sandbox, { timeout: 3000 });
  const click = (action, dataset = {}) => events.get('click')({ target: { closest: (sel) => sel === '[data-saction]' ? { dataset: { saction: action, ...dataset } } : { dataset: { action: dataset.legacy || '' } } } });
  const submit = (kind, values) => events.get('submit')({ target: { dataset: { sform: kind }, values }, preventDefault() {} });
  const legacy = (action, extra = {}) => events.get('click')({ target: { closest: () => ({ dataset: { action, ...extra } }) } });
  return { app, storage, click, submit, legacy };
}

test('UI: home page shows six studios; opening Business and adding data computes margin', async () => {
  const u = ui();
  await new Promise(r => setImmediate(r));
  u.legacy('view', { target: 'home' });
  for (const n of ['Brand Studio', 'Art Studio', 'Learning Studio', 'Business Studio', 'Research Lab', 'Safety Lab']) assert.match(u.app.innerHTML, new RegExp(n));
  assert.match(u.app.innerHTML, /Shared AI Core/);
  assert.match(u.app.innerHTML, /尚未啟用/);
  u.click('open', { id: 'business' });
  assert.match(u.app.innerHTML, /LOCAL ONLY/);
  u.submit('ing', { name: '蛋', unit: '個', cost: '6' });
  u.submit('item', { name: '蛋餅', price: '35' });
  const saved = JSON.parse(u.storage.get('neluun_studios_v1'));
  assert.equal(saved.ingredients.length, 1);
  assert.equal(saved.items.length, 1);
  u.submit('recipe', { itemId: saved.items[0].id, ingId: saved.ingredients[0].id, qty: '2' });
  assert.match(u.app.innerHTML, /蛋餅/);
  assert.match(u.app.innerHTML, /成本 12/);
  u.click('back');
  assert.match(u.app.innerHTML, /AI Professional Workspace/);
});

test('UI: invalid input is rejected and not stored; Safety Lab states it is not a validated model', async () => {
  const u = ui();
  await new Promise(r => setImmediate(r));
  u.legacy('view', { target: 'tools' });
  u.click('open', { id: 'business' });
  u.submit('ing', { name: '蛋', unit: '個', cost: 'abc' });
  assert.equal(u.storage.get('neluun_studios_v1'), undefined);
  u.click('back');
  u.click('open', { id: 'safety' });
  assert.match(u.app.innerHTML, /LOCAL ONLY/);
  assert.match(u.app.innerHTML, /不是經過驗證的安全模型/);
});

test('Studio data is stored under its own key, separate from the backup/import store', () => {
  assert.ok(page.includes("neluun_studios_v1"));
  const m = inline.match(/const STORE\s*=\s*['"]([^'"]+)['"]/);
  assert.ok(!m || m[1] !== 'neluun_studios_v1');
});
