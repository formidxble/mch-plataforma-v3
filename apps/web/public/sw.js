/**
 * Service Worker estrictamente para activos estáticos del mismo origen.
 * Nunca intercepta llamadas a APIs externas ni almacena respuestas con datos personales.
 */
const PREFIX = 'mch-static-';
const CACHE = `${PREFIX}v3`;
const BASE = self.registration.scope;

const STATIC_EXT = /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?)$/i;
/** Lista cerrada de lo que se puede guardar, relativa a la raíz de la plataforma. Todo lo demás va directo a la red. */
const PAGES = new Set(['', 'index.html']);
const IMAGES = new Set(['icon-192.png', 'favicon-32.png', 'escudo.png', 'apple-touch-icon.png']);
const DOCS = new Set(['manifest.webmanifest', 'catalogo/oa-catalog.json', 'catalogo/oa-sugerencias.json']);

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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(BASE)) return;

  const path = url.pathname.slice(new URL(BASE).pathname.length);
  const isNav = PAGES.has(path);
  const isHashedAsset = path.startsWith('assets/') && STATIC_EXT.test(path);
  const isImage = IMAGES.has(path);
  const isStaticDoc = DOCS.has(path);

  if (!isNav && !isHashedAsset && !isImage && !isStaticDoc) return;

  const isVersionedCatalog = path === 'catalogo/oa-catalog.json' && url.searchParams.has('v');
  if (isHashedAsset || isImage || isVersionedCatalog) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') {
          if (isVersionedCatalog) {
            const keys = await cache.keys();
            await Promise.all(keys.filter((k) => new URL(k.url).pathname.endsWith('/catalogo/oa-catalog.json') && k.url !== req.url).map((k) => cache.delete(k)));
          }
          void cache.put(req, res.clone());
        }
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
