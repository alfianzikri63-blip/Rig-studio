const CACHE_VERSION = 'sw-animation-studio-v7.9.0';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './src/style.css',
  './src/storage.js',
  './src/smart-eye.js',
  './src/face-pack-loader.js',
  './src/wrist-stabilizer.js',
  './src/ai-director.js',
  './src/app.js',
  './public/icon-192.png',
  './public/icon-512.png',
  './public/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_VERSION).then((c) => c.addAll(CORE_ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const net = fetch(event.request).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(event.request, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
