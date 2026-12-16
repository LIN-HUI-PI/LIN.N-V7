import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const page = readFileSync('public/index.html', 'utf8');
const inline = page.match(/<script>([\s\S]*?)<\/script>/)[1];
const vaultSrc = readFileSync('public/vault.js', 'utf8');
const NOTE = '只給我自己看的筆記 marker-3391';

function boot({ seed = true, existing = null } = {}) {
  const events = new Map(), storage = existing || new Map();
  if (seed && !existing) storage.set('neluun_v8_local', JSON.stringify({ tasks: [], notes: [NOTE], grade: 3, completed: 0, attempts: 0, history: [] }));
  const fakeStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k)
  };
  const mod = { exports: {} };
  vm.runInNewContext(vaultSrc, { module: mod, TextEncoder, TextDecoder, btoa, atob, Uint8Array, Promise, JSON, Math, Object, Number, String, Error });
  const vault = mod.exports.createVault({ storage: fakeStorage, crypto: webcrypto, iterations: 1000 });
  const clock = { t: Date.now() };
  class MockDate extends Date { static now() { return clock.t; } }
  let tick = null;
  const app = { innerHTML: '', addEventListener: (t, f) => events.set(t, f) };
  const me = { ok: true, authenticated: false, authEnabled: true, aiEnabled: false, aiCostGuardReady: true, plan: 'guest', dailyAiLimit: 0, dailyAiUsed: 0, dailyAiRemaining: 0 };
  const sandbox = {
    console, document: { getElementById: () => app, body: { style: {} }, addEventListener() {} },
    window: { addEventListener() {}, scrollTo() {}, NeluunVault: vault },
    location: { protocol: 'https:', hostname: 'x.example' }, confirm: () => true, alert() {},
    localStorage: fakeStorage,
    fetch: async () => ({ ok: true, json: async () => me }),
    FormData: class { constructor(f) { this.f = f.values; } get(k) { return this.f[k] ?? null; } },
    navigator: {}, URL, Date: MockDate, Math, setInterval: (fn) => { tick = fn; return 1; }
  };
  vm.runInNewContext(inline, sandbox, { timeout: 3000 });
  const click = (action, extra = {}) => events.get('click')({ target: { closest: (sel) => (sel === '[data-saction]' ? null : { dataset: { action, ...extra } }) } });
  const submit = (vaultKind, values) => events.get('submit')({ target: { dataset: { vault: vaultKind }, values }, preventDefault() {} });
  // The vault uses real (async) crypto: wait for the page to show the result instead of guessing ticks.
  const until = async (fn) => { for (let i = 0; i < 150; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } };
  const settle = async (re) => until(() => (re instanceof RegExp ? re.test(app.innerHTML) : false));
  return { app, storage, vault, click, submit, settle, until, clock, tick: () => tick && tick() };
}

async function enabled(h) {
  h.click('mode', { mode: 'adult' }); h.click('adultYou');
  assert.match(h.app.innerHTML, /本機筆記 PIN 鎖/);
  h.submit('enable', { pin: 'quiet-lamp-92', pin2: 'quiet-lamp-92' }); await h.settle(/PIN LOCK ON/);
  assert.match(h.app.innerHTML, /PIN LOCK ON/);
}

test('Turning the PIN lock on removes the plain notes from storage and keeps working', async () => {
  const h = boot(); await enabled(h);
  assert.equal(h.storage.has('neluun_v8_local'), false);
  assert.ok(!h.storage.get('neluun_vault_v1').includes('marker-3391'));
  h.click('adultTool');
  assert.match(h.app.innerHTML, /marker-3391/);
  await h.vault.flush();
  assert.equal(h.storage.has('neluun_v8_local'), false, 'saving must go to the vault, not plain storage');
});

test('Mismatching PIN entries are refused and nothing is encrypted', async () => {
  const h = boot();
  h.click('mode', { mode: 'adult' }); h.click('adultYou');
  h.submit('enable', { pin: 'quiet-lamp-92', pin2: 'something-else' }); await h.settle(/兩次輸入的 PIN 不一樣/);
  assert.match(h.app.innerHTML, /兩次輸入的 PIN 不一樣/);
  assert.equal(h.vault.enabled(), false);
  assert.ok(h.storage.get('neluun_v8_local').includes('marker-3391'));
});

test('Locking shows only the lock screen, never the notes; wrong PIN is refused, right PIN restores', async () => {
  const h = boot(); await enabled(h);
  h.click('vaultLockNow');
  assert.match(h.app.innerHTML, /NELUUN 已上鎖/);
  assert.ok(!h.app.innerHTML.includes('marker-3391'));
  h.submit('unlock', { pin: 'wrong-pin-1' }); await h.settle(/PIN 不對/);
  assert.match(h.app.innerHTML, /PIN 不對/);
  assert.match(h.app.innerHTML, /NELUUN 已上鎖/);
  h.submit('unlock', { pin: 'quiet-lamp-92' }); await h.until(() => !/NELUUN 已上鎖/.test(h.app.innerHTML));
  assert.ok(!/NELUUN 已上鎖/.test(h.app.innerHTML));
  h.click('adultTool');
  assert.match(h.app.innerHTML, /marker-3391/);
});

test('Idle for more than five minutes locks automatically; activity before that does not', async () => {
  const h = boot(); await enabled(h);
  h.clock.t += 4 * 60 * 1000; h.tick();
  assert.ok(!/NELUUN 已上鎖/.test(h.app.innerHTML));
  h.clock.t += 2 * 60 * 1000; h.tick();
  assert.match(h.app.innerHTML, /NELUUN 已上鎖/);
  assert.ok(!h.app.innerHTML.includes('marker-3391'));
});

test('A page opened with the lock on starts locked and has not put any plain data back', async () => {
  const h = boot(); await enabled(h); await h.vault.flush();
  const again = boot({ existing: h.storage });
  assert.match(again.app.innerHTML, /NELUUN 已上鎖/);
  assert.ok(!again.app.innerHTML.includes('marker-3391'));
  assert.equal(again.storage.has('neluun_v8_local'), false);
  again.submit('unlock', { pin: 'quiet-lamp-92' }); await again.until(() => !/NELUUN 已上鎖/.test(again.app.innerHTML));
  again.click('mode', { mode: 'adult' }); again.click('adultTool');
  assert.match(again.app.innerHTML, /marker-3391/);
});

test('Forgot PIN: wiping removes the lock and every local copy, and the page works again', async () => {
  const h = boot(); await enabled(h); await h.vault.flush();
  h.click('vaultLockNow');
  h.click('vaultForgot');
  assert.equal(h.vault.enabled(), false);
  for (const k of ['neluun_vault_v1', 'neluun_vault_fail', 'neluun_studios_v1', 'neluun_studios_x1']) assert.equal(h.storage.has(k), false, k);
  for (const [k, v] of h.storage) assert.ok(!String(v).includes('marker-3391'), 'no copy of the notes left in ' + k);
  assert.ok(!/NELUUN 已上鎖/.test(h.app.innerHTML));
});

test('Without the vault script the page still works with plain local storage', () => {
  const h = boot();
  const events = new Map(), storage = new Map();
  const app = { innerHTML: '', addEventListener: (t, f) => events.set(t, f) };
  const sandbox = {
    console, document: { getElementById: () => app, body: { style: {} } }, window: { addEventListener() {}, scrollTo() {} },
    location: { protocol: 'https:', hostname: 'x.example' }, confirm: () => true, alert() {},
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    fetch: async () => ({ ok: true, json: async () => ({ ok: true, authenticated: false }) }), FormData: class {}, navigator: {}, URL, Date, Math
  };
  vm.runInNewContext(inline, sandbox, { timeout: 3000 });
  assert.ok(app.innerHTML.length > 100);
  assert.ok(h);
});
