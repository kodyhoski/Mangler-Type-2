// Offline cache. Bump VERSION whenever files change so phones pick up the update.
const VERSION = 'tl-v2';
const FILES = ['./', 'index.html', 'app.js', 'ops.js', 'worker.js', 'tinywasi.js', 'manifest.json', 'icon-180.png', 'icon-512.png',
  'wasm/distort.wasm', 'wasm/pvoc.wasm', 'wasm/blur.wasm', 'wasm/stretch.wasm', 'wasm/csound.wasm', 'wasm/chuck.wasm'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => { e.respondWith(caches.match(e.request).then(r => r || fetch(e.request))); });
