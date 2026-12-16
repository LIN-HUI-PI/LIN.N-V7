/* NELUUN local vault: encrypts the notes, to-dos and studio data kept in this browser.
 * PIN -> PBKDF2-SHA256 -> AES-GCM key. Everything runs on this device; the server never sees the PIN
 * or the plain data. A forgotten PIN cannot be recovered by anyone. */
(function (root) {
  'use strict';
  var VAULT_KEY = 'neluun_vault_v1';
  var FAIL_KEY = 'neluun_vault_fail';
  var PROTECTED = ['neluun_v8_local', 'neluun_studios_v1', 'neluun_studios_x1'];
  var ITERATIONS = 600000;

  function toB64(buf) {
    var bytes = new Uint8Array(buf), out = '';
    for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return btoa(out);
  }
  function fromB64(text) {
    var raw = atob(text), bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }

  function validatePin(pin) {
    if (typeof pin !== 'string') return { ok: false, message: '請輸入 PIN。' };
    if (pin.length < 6) return { ok: false, message: 'PIN 至少 6 個字。' };
    if (pin.length > 64) return { ok: false, message: 'PIN 最多 64 個字。' };
    if (/^(.)\1+$/.test(pin)) return { ok: false, message: 'PIN 不能全部是同一個字。' };
    if ('0123456789'.indexOf(pin) >= 0 || '9876543210'.indexOf(pin) >= 0)
      return { ok: false, message: 'PIN 不能是連續的數字。' };
    return { ok: true, weak: /^[0-9]+$/.test(pin) && pin.length < 8 };
  }

  function createVault(opts) {
    var storage = opts.storage, cryptoApi = opts.crypto, now = opts.now || Date.now;
    var iterations = opts.iterations || ITERATIONS, subtle = cryptoApi.subtle;
    var encoder = new TextEncoder(), decoder = new TextDecoder();
    var cache = null, aesKey = null, saltB64 = null, pending = Promise.resolve();

    function read(key) { try { return storage.getItem(key); } catch (e) { return null; } }
    function write(key, value) { storage.setItem(key, value); }
    function drop(key) { try { storage.removeItem(key); } catch (e) { /* ignore */ } }

    async function deriveKey(pin, salt, iter) {
      var base = await subtle.importKey('raw', encoder.encode(pin.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
      return subtle.deriveKey(
        { name: 'PBKDF2', salt: salt, iterations: iter || iterations, hash: 'SHA-256' },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    }
    async function seal(key, map) {
      var iv = cryptoApi.getRandomValues(new Uint8Array(12));
      var ct = await subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, encoder.encode(JSON.stringify(map)));
      return { iv: toB64(iv), ct: toB64(ct) };
    }
    async function open(key, blob) {
      var plain = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(blob.iv) }, key, fromB64(blob.ct));
      var map = JSON.parse(decoder.decode(plain));
      if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('bad vault');
      return map;
    }
    function parseBlob() {
      var raw = read(VAULT_KEY);
      if (!raw) return null;
      try {
        var b = JSON.parse(raw);
        if (b && b.v === 1 && b.salt && b.iv && b.ct && Number.isInteger(b.iter) && b.iter >= 1000) return b;
      } catch (e) { /* fall through */ }
      return null;
    }
    function writeBlob(salt, sealed, iter) {
      write(VAULT_KEY, JSON.stringify({ v: 1, iter: iter, salt: salt, iv: sealed.iv, ct: sealed.ct }));
    }

    function failState() {
      try { var f = JSON.parse(read(FAIL_KEY) || '{}'); return { n: Number(f.n) || 0, until: Number(f.until) || 0 }; }
      catch (e) { return { n: 0, until: 0 }; }
    }
    function waitSeconds() {
      var f = failState(), left = Math.ceil((f.until - now()) / 1000);
      return left > 0 ? left : 0;
    }
    function recordFailure() {
      var f = failState(); f.n += 1;
      // From the 5th wrong try: 30 s, then doubling, at most 15 minutes. This only slows a person using the
      // page; it cannot stop someone who copies the stored data and guesses offline.
      f.until = f.n >= 5 ? now() + Math.min(900, 30 * Math.pow(2, f.n - 5)) * 1000 : 0;
      write(FAIL_KEY, JSON.stringify(f));
    }

    function schedulePersist() {
      pending = pending.then(async function () {
        if (!cache || !aesKey) return;
        var b = parseBlob();
        writeBlob(saltB64, await seal(aesKey, cache), b ? b.iter : iterations);
      }).catch(function () { /* a failed write keeps the previous encrypted copy */ });
      return pending;
    }

    var api = {
      validatePin: validatePin,
      protectedKeys: PROTECTED,
      enabled: function () { return !!parseBlob(); },
      unlocked: function () { return cache !== null; },
      waitSeconds: waitSeconds,
      get: function (key) { return cache && Object.prototype.hasOwnProperty.call(cache, key) ? cache[key] : null; },
      set: function (key, value) {
        if (!cache) return false;
        cache[key] = String(value); schedulePersist(); return true;
      },
      remove: function (key) {
        if (!cache) return false;
        delete cache[key]; schedulePersist(); return true;
      },
      flush: function () { return pending; },
      lock: function () { cache = null; aesKey = null; saltB64 = null; },

      /** Turn the lock on: encrypt the current data, then remove the plain copies. */
      enable: async function (pin) {
        var check = validatePin(pin);
        if (!check.ok) return { ok: false, message: check.message };
        if (api.enabled()) return { ok: false, message: 'PIN 鎖已經啟用。' };
        var map = {};
        PROTECTED.forEach(function (k) { var v = read(k); if (v !== null && v !== undefined) map[k] = v; });
        var salt = cryptoApi.getRandomValues(new Uint8Array(16));
        var key = await deriveKey(pin, salt);
        writeBlob(toB64(salt), await seal(key, map), iterations);
        // Only after the encrypted copy is safely written do the plain copies go.
        PROTECTED.forEach(drop);
        drop(FAIL_KEY);
        cache = map; aesKey = key; saltB64 = toB64(salt);
        return { ok: true, weak: check.weak };
      },
      unlock: async function (pin) {
        var blob = parseBlob();
        if (!blob) return { ok: false, message: '尚未啟用 PIN 鎖。' };
        var wait = waitSeconds();
        if (wait > 0) return { ok: false, wait: wait, message: '嘗試次數過多，請 ' + wait + ' 秒後再試。' };
        try {
          var key = await deriveKey(String(pin || ''), fromB64(blob.salt), blob.iter);
          var map = await open(key, blob);
          cache = map; aesKey = key; saltB64 = blob.salt; drop(FAIL_KEY);
          return { ok: true };
        } catch (e) {
          recordFailure();
          var w = waitSeconds();
          return { ok: false, wait: w, message: w ? 'PIN 不對。請 ' + w + ' 秒後再試。' : 'PIN 不對。' };
        }
      },
      change: async function (oldPin, newPin) {
        var check = validatePin(newPin);
        if (!check.ok) return { ok: false, message: check.message };
        var blob = parseBlob();
        if (!blob || !cache) return { ok: false, message: '請先解鎖。' };
        try { await open(await deriveKey(String(oldPin || ''), fromB64(blob.salt), blob.iter), blob); }
        catch (e) { return { ok: false, message: '目前的 PIN 不對。' }; }
        var salt = cryptoApi.getRandomValues(new Uint8Array(16));
        var key = await deriveKey(newPin, salt);
        await pending;
        writeBlob(toB64(salt), await seal(key, cache), iterations);
        aesKey = key; saltB64 = toB64(salt);
        return { ok: true, weak: check.weak };
      },
      /** Turn the lock off: the data goes back to plain storage on this device. */
      disable: async function (pin) {
        var blob = parseBlob();
        if (!blob || !cache) return { ok: false, message: '請先解鎖。' };
        try { await open(await deriveKey(String(pin || ''), fromB64(blob.salt), blob.iter), blob); }
        catch (e) { return { ok: false, message: 'PIN 不對。' }; }
        await pending;
        Object.keys(cache).forEach(function (k) { if (PROTECTED.indexOf(k) >= 0) write(k, cache[k]); });
        drop(VAULT_KEY); drop(FAIL_KEY);
        api.lock();
        return { ok: true };
      },
      /** Forgotten PIN: nothing can be recovered. Remove the encrypted copy and every local trace. */
      wipe: function () {
        drop(VAULT_KEY); drop(FAIL_KEY); PROTECTED.forEach(drop);
        api.lock();
      }
    };
    return api;
  }

  var exported = { createVault: createVault, validatePin: validatePin, PROTECTED: PROTECTED, VAULT_KEY: VAULT_KEY, ITERATIONS: ITERATIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (root) {
    root.NeluunVaultFactory = exported;
    try {
      if (root.crypto && root.crypto.subtle && root.localStorage) root.NeluunVault = createVault({ storage: root.localStorage, crypto: root.crypto });
    } catch (e) { /* storage blocked: the page works without the lock */ }
  }
})(typeof window !== 'undefined' ? window : null);
