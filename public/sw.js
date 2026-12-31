// Minimal offline-fallback service worker: caches only offline.html and the brand logo.
// All API calls and site assets always fetch fresh from network so updates show immediately.
const CACHE_NAME = 'thihariya-offline-v1';
const OFFLINE_ASSETS = [
  '/offline.html',
  '/images/thihariya-rent-logo.png?v=3',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(OFFLINE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.pathname === '/images/thihariya-rent-logo.png') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/images/thihariya-rent-logo.png?v=3'))
    );
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/offline.html'))
    );
  }
});
