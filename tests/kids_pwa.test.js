// Child origin PWA: manifest, icons, service worker behaviour, and Worker delivery.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import kids from '../src/v95_kids_api.js';

const dir = new URL('../kids-public/', import.meta.url);
const read = f => readFileSync(new URL(f, dir), 'utf8');
const manifest = JSON.parse(read('manifest.webmanifest'));

function pngSize(file) {
  const b = readFileSync(new URL(file, dir));
  assert.equal(b.subarray(1, 4).toString(), 'PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test('Manifest is installable and scoped to the child origin root', () => {
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.lang, 'zh-TW');
  assert.ok(manifest.name.includes('學習助理'));
  for (const size of ['192x192', '512x512']) {
    const icon = manifest.icons.find(i => i.sizes === size);
    assert.ok(icon, 'icon ' + size);
    assert.ok(existsSync(new URL('.' + icon.src, dir)), icon.src);
    assert.deepEqual(pngSize('.' + icon.src), size.split('x').map(Number));
  }
});

test('Entry page links the manifest and registers the worker; learn page does not register', () => {
  const index = read('index.html'), learn = read('learn.html');
  assert.ok(index.includes('rel="manifest" href="/manifest.webmanifest"'));
  assert.ok(index.includes("serviceWorker.register('/sw.js'"));
  assert.ok(index.includes('rel="apple-touch-icon"'));
  assert.ok(learn.includes('rel="manifest"'));
  assert.ok(!learn.includes('serviceWorker'));
});

// Run sw.js in a sandbox with fake Cache API / fetch.
function loadSW({ online = true, cached = {} } = {}) {
  const listeners = {}, store = { ...cached }, puts = [], deleted = [];
  const caches = {
    open: async () => ({
      addAll: async urls => { for (const u of urls) store[u] = 'shell:' + u; },
      put: async (k, v) => { const key = typeof k === 'string' ? k : new URL(k.url).pathname; store[key] = v; puts.push(key); }
    }),
    keys: async () => ['old-cache', 'neluun-kids-shell-20261217c'],
    delete: async k => { deleted.push(k); return true; },
    match: async k => {
      const key = typeof k === 'string' ? k : new URL(k.url).pathname;
      return store[key];
    }
  };
  const fetched = [];
  const sandbox = {
    self: { location: { origin: 'https://kids.neluun.app' }, skipWaiting() {}, clients: { claim: async () => {} },
      addEventListener: (t, fn) => { listeners[t] = fn; } },
    caches, URL, Response,
    fetch: async req => {
      fetched.push(new URL(req.url).pathname);
      if (!online) throw new Error('offline');
      const res = { ok: true, type: 'basic', text: async () => 'net' }; res.clone = () => res; return res;
    }
  };
  vm.runInNewContext(readFileSync(new URL('sw.js', dir), 'utf8'), sandbox);
  async function request(path, { method = 'GET', origin = 'https://kids.neluun.app' } = {}) {
    const req = { method, url: origin + path };
    let handled = false, result;
    listeners.fetch({ request: req, respondWith: p => { handled = true; result = p; }, waitUntil: p => p });
    return { handled, res: handled ? await result : null };
  }
  return { listeners, store, puts, deleted, fetched, request };
}

test('Service worker precaches only the public entry shell', async () => {
  const sw = loadSW();
  let p; sw.listeners.install({ waitUntil: x => { p = x; } }); await p;
  assert.deepEqual(Object.keys(sw.store).sort(), ['/', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest']);
});

test('Service worker never touches the learning page, the API, non-GET or cross-origin requests', async () => {
  const sw = loadSW();
  for (const path of ['/learn', '/learn.html', '/api/kids/me', '/api/kids/enter', '/api/kids/health', '/api/anything', '/sw.js', '/other'])
    assert.equal((await sw.request(path)).handled, false, path);
  assert.equal((await sw.request('/', { method: 'POST' })).handled, false);
  assert.equal((await sw.request('/', { origin: 'https://evil.example' })).handled, false);
  assert.deepEqual(sw.puts, []);
});

test('Entry shell is network-first and cached; offline falls back to the cached shell only', async () => {
  const online = loadSW();
  const r = await online.request('/');
  assert.ok(r.handled); assert.equal(await r.res.text(), 'net');
  assert.deepEqual(online.puts, ['/']);
  const off = loadSW({ online: false, cached: { '/': 'cached-shell' } });
  assert.equal((await off.request('/')).res, 'cached-shell');
  assert.equal((await off.request('/index.html')).res, 'cached-shell');
  // learning page offline: not intercepted, so the browser shows its own error, never cached content
  assert.equal((await off.request('/learn')).handled, false);
});

test('Activation removes old caches', async () => {
  const sw = loadSW(); let p;
  sw.listeners.activate({ waitUntil: x => { p = x; } }); await p;
  assert.deepEqual(sw.deleted, ['old-cache']);
});

test('Worker delivers PWA files without any session, and never caches the learning page headers away', async () => {
  const seen = [];
  const env = { ASSETS: { fetch: async req => { seen.push(new URL(req.url).pathname); return new Response('x'); } } };
  for (const p of ['/', '/sw.js', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png']) {
    const res = await kids.fetch(new Request('https://kids.neluun.app' + p), env);
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get('cache-control'), 'no-cache', p);
    assert.equal(res.headers.get('x-frame-options'), 'DENY', p);
  }
  assert.deepEqual(seen, ['/', '/sw.js', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png']);
});

test('Service worker file has no api, learn or analytics references in its cache list', () => {
  const src = read('sw.js');
  const shell = src.match(/const SHELL = (\[[^\]]*\])/)[1];
  assert.ok(!/api|learn/i.test(shell));
  assert.ok(!/analytics|gtag/i.test(src));
});
