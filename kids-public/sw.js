// NELUUN Learning Assistant (child origin) - service worker.
// Caches ONLY the public entry shell. The learning page (/learn, /learn.html) is gated by a
// parent-approved, time-limited session, so it is never cached or answered offline.
// /api/* is never touched. Everything not on the allowlist goes straight to the network.
const CACHE = 'neluun-kids-shell-20261217d';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];
const ALLOW = new Set(['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png']);

self.addEventListener('install', event => event.waitUntil(
  caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || !ALLOW.has(url.pathname)) return;
  event.respondWith(
    fetch(req).then(res => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        event.waitUntil(caches.open(CACHE).then(c => c.put(url.pathname === '/index.html' ? '/' : req, copy)));
      }
      return res;
    }).catch(() => caches.match(url.pathname === '/index.html' ? '/' : req, { ignoreSearch: true }))
  );
});
