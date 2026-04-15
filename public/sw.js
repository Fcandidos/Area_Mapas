const APP_CACHE  = 'talhoes-app-v1';
const TILE_CACHE = 'talhoes-tiles-v1';
const API_CACHE  = 'talhoes-api-v1';

const APP_SHELL = ['/index.html', '/style.css', '/app.js', '/mapaAreaGeral.js', '/mapaOrdemCorte.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP_CACHE).then(c => c.addAll(APP_SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', e => { e.waitUntil(clients.claim()); });

self.addEventListener('fetch', e => {
  const { url } = e.request;
  // Tiles — cache first
  if (/arcgisonline|openstreetmap|arcgis\.com/.test(url)) {
    e.respondWith(caches.open(TILE_CACHE).then(cache =>
      cache.match(e.request).then(hit => hit || fetch(e.request).then(r => {
        if (r.ok) cache.put(e.request, r.clone());
        return r;
      }).catch(() => hit || new Response('', { status: 503 }))
    )));
    return;
  }
  // API — network first, cache fallback
  if (url.includes('/api/')) {
    e.respondWith(caches.open(API_CACHE).then(cache =>
      fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; })
        .catch(() => cache.match(e.request).then(r => r ||
          new Response('{"error":"offline"}', { status: 503, headers: { 'Content-Type': 'application/json' } })))
    ));
    return;
  }
  // App shell — network first
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
