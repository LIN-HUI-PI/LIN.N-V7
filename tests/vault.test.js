import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const source = readFileSync('public/vault.js', 'utf8');
function load() {
  const sandbox = { module: { exports: {} }, TextEncoder, TextDecoder, btoa, atob, Uint8Array, Promise, JSON, Math, Object, Number, String, Error };
  vm.runInNewContext(source, sandbox);
  return sandbox.module.exports;
}
const { createVault, VAULT_KEY } = load();

function memoryStorage(failOn) {
  const m = new Map();
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (failOn && k === failOn) throw new Error('quota'); m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); }
  };
}
const make = (storage, extra = {}) => createVault({ storage, crypto: webcrypto, iterations: 1000, ...extra });
const NOTES = JSON.stringify({ tasks: [{ text: '買菜', done: false }], notes: ['私密筆記 secret-note-7781'] });

test('Enabling the lock encrypts the data and removes the plain copies', async () => {
  const st = memoryStorage(); st.setItem('neluun_v8_local', NOTES); st.setItem('neluun_studios_v1', '{"a":1}');
  const v = make(st);
  assert.equal(v.enabled(), false);
  const r = await v.enable('482913');
  assert.equal(r.ok, true);
  assert.equal(v.enabled(), true);
  assert.equal(st.getItem('neluun_v8_local'), null);
  assert.equal(st.getItem('neluun_studios_v1'), null);
  const stored = st.getItem(VAULT_KEY);
  assert.ok(!stored.includes('secret-note-7781') && !stored.includes('買菜'));
  assert.equal(v.get('neluun_v8_local'), NOTES);
});

test('Locked vault returns nothing and accepts no writes; the right PIN restores the data', async () => {
  const st = memoryStorage(); st.setItem('neluun_v8_local', NOTES);
  const v = make(st); await v.enable('482913'); v.lock();
  assert.equal(v.unlocked(), false);
  assert.equal(v.get('neluun_v8_local'), null);
  assert.equal(v.set('neluun_v8_local', 'x'), false);
  const bad = await v.unlock('000111');
  assert.equal(bad.ok, false);
  assert.equal(v.get('neluun_v8_local'), null);
  assert.equal((await v.unlock('482913')).ok, true);
  assert.equal(v.get('neluun_v8_local'), NOTES);
});

test('Changes are saved encrypted and survive a reload', async () => {
  const st = memoryStorage(); st.setItem('neluun_v8_local', NOTES);
  const v = make(st); await v.enable('482913');
  v.set('neluun_v8_local', '{"notes":["新的 note-5542"]}');
  await v.flush();
  assert.ok(!st.getItem(VAULT_KEY).includes('note-5542'));
  const again = make(st);
  assert.equal(again.unlocked(), false);
  assert.equal((await again.unlock('482913')).ok, true);
  assert.equal(again.get('neluun_v8_local'), '{"notes":["新的 note-5542"]}');
  again.remove('neluun_v8_local'); await again.flush();
  const third = make(st); await third.unlock('482913');
  assert.equal(third.get('neluun_v8_local'), null);
});

test('Five wrong tries start a waiting period that even the right PIN must respect', async () => {
  const st = memoryStorage(); st.setItem('neluun_v8_local', NOTES);
  let t = 1_000_000;
  const v = make(st, { now: () => t }); await v.enable('482913'); v.lock();
  for (let i = 0; i < 4; i++) { const r = await v.unlock('wrong-pin'); assert.equal(r.ok, false); assert.ok(!r.wait); }
  const fifth = await v.unlock('wrong-pin');
  assert.equal(fifth.ok, false); assert.equal(fifth.wait, 30);
  const during = await v.unlock('482913');
  assert.equal(during.ok, false); assert.ok(during.wait > 0);
  t += 31_000;
  assert.equal((await v.unlock('482913')).ok, true);
  assert.equal(v.waitSeconds(), 0);
});

test('A tampered encrypted copy never unlocks', async () => {
  const st = memoryStorage(); st.setItem('neluun_v8_local', NOTES);
  const v = make(st); await v.enable('482913'); v.lock();
  const blob = JSON.parse(st.getItem(VAULT_KEY));
  const bytes = Buffer.from(blob.ct, 'base64'); bytes[0] ^= 1; blob.ct = bytes.toString('base64');
  st.setItem(VAULT_KEY, JSON.stringify(blob));
  assert.equal((await v.unlock('482913')).ok, false);
});

test('Changing the PIN: the old one stops working and the new one works', async () => {
  const st = memoryStorage(); st.setItem('neluun_v8_local', NOTES);
  const v = make(st); await v.enable('482913');
  assert.equal((await v.change('wrong-old', 'brand-new-pin')).ok, false);
  assert.equal((await v.change('482913', 'brand-new-pin')).ok, true);
  v.lock();
  assert.equal((await v.unlock('482913')).ok, false);
  assert.equal((await v.unlock('brand-new-pin')).ok, true);
  assert.equal(v.get('neluun_v8_local'), NOTES);
});

test('Turning the lock off needs the PIN and returns the data as plain storage', async () => {
  const st = memoryStorage(); st.setItem('neluun_v8_local', NOTES);
  const v = make(st); await v.enable('482913');
  assert.equal((await v.disable('000111')).ok, false);
  assert.equal(v.enabled(), true);
  assert.equal((await v.disable('482913')).ok, true);
  assert.equal(v.enabled(), false);
  assert.equal(st.getItem('neluun_v8_local'), NOTES);
  assert.equal(st.getItem(VAULT_KEY), null);
});

test('Forgotten PIN: wipe removes the encrypted copy and every local trace', async () => {
  const st = memoryStorage(); st.setItem('neluun_v8_local', NOTES); st.setItem('neluun_studios_x1', '{}');
  const v = make(st); await v.enable('482913'); v.lock();
  await v.unlock('bad'); // leaves a failure counter behind
  v.wipe();
  assert.equal(v.enabled(), false);
  for (const k of ['neluun_v8_local', 'neluun_studios_v1', 'neluun_studios_x1', VAULT_KEY, 'neluun_vault_fail'])
    assert.equal(st.getItem(k), null, k);
});

test('If the encrypted copy cannot be written, the plain data is kept', async () => {
  const st = memoryStorage(VAULT_KEY); st.setItem('neluun_v8_local', NOTES);
  const v = make(st);
  await assert.rejects(() => v.enable('482913'));
  assert.equal(st.getItem('neluun_v8_local'), NOTES);
  assert.equal(v.enabled(), false);
});

test('PIN rules: at least 6 characters, no repeats or runs, digit-only short PINs are flagged weak', () => {
  const { validatePin } = load();
  assert.equal(validatePin('12345').ok, false);
  assert.equal(validatePin('111111').ok, false);
  assert.equal(validatePin('123456').ok, false);
  assert.equal(validatePin('x'.repeat(65)).ok, false);
  assert.deepEqual({ ...validatePin('482913') }, { ok: true, weak: true });
  assert.deepEqual({ ...validatePin('quiet-lamp-92') }, { ok: true, weak: false });
});

test('Enabling twice is refused and does not change the stored copy', async () => {
  const st = memoryStorage(); st.setItem('neluun_v8_local', NOTES);
  const v = make(st); await v.enable('482913');
  const before = st.getItem(VAULT_KEY);
  assert.equal((await v.enable('another-pin-1')).ok, false);
  assert.equal(st.getItem(VAULT_KEY), before);
});
