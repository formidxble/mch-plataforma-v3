/**
 * Service Worker estrictamente para activos estáticos del mismo origen.
 * Nunca intercepta llamadas a APIs externas ni almacena respuestas con datos personales.
 */
const CACHE = 'mch-static-v1';
const BASE = self.registration.scope;

const STATIC_EXT = /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?|webmanifest|json)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(['./', './index.html', './manifest.webmanifest', './icon-192.png', './favicon-32.png', './escudo.png']).catch(() => undefined),
    ),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(BASE)) return;

  const path = url.pathname;
  const isNav = req.mode === 'navigate' || path.endsWith('/') || path.endsWith('/index.html');
  const isHashedAsset = path.includes('/assets/') && STATIC_EXT.test(path);
  const isImage = /\.png$/i.test(path);
  const isStaticDoc = path.endsWith('/manifest.webmanifest') || path.includes('/catalogo/oa-catalog.json');

  if (!isNav && !isHashedAsset && !isImage && !isStaticDoc) return;

  if (isHashedAsset || isImage) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') void cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // HTML, manifest y catálogo público: network-first con fallback a caché para aperturas con señal débil.
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      try {
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') void cache.put(req, res.clone());
        return res;
      } catch {
        const hit = await cache.match(req);
        if (hit) return hit;
        if (isNav) {
          const shell = await cache.match('./index.html');
          if (shell) return shell;
        }
        return Response.error();
      }
    }),
  );
});
