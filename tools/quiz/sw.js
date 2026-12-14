/* Service worker: offline support and updates.
   - App shell files: cache-first (the build stamps the version in, so every release gets a new cache)
   - data/*.json: network-first (latest questions when online, the cached copy when offline)
   - images, fonts: stale-while-revalidate */
const VERSION = '1cd61f9e5f';
const SHELL = `shell-${VERSION}`;
const DATA = 'data-v1';
const RUNTIME = 'runtime-v1';
const SHELL_FILES = ['./', 'index.html', 'app.js', 'style.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

const scoped = (p) => new URL(p, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((f) => new Request(scoped(f), { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('shell-') && key !== SHELL) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function networkFirst(req) {
  const cache = await caches.open(DATA);
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) {
      // drop copies of older versions (?v=...)
      for (const old of await cache.keys(req, { ignoreSearch: true })) await cache.delete(old);
      await cache.put(req, res.clone());
    }
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req, key) {
  const hit = await caches.match(key ?? req, { ignoreSearch: true });
  return hit || fetch(req);
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(RUNTIME);
  const hit = await cache.match(event.request);
  const fresh = fetch(event.request).then((res) => {
    if (res.ok || res.type === 'opaque') cache.put(event.request, res.clone());
    return res;
  }).catch(() => hit);
  if (hit) { event.waitUntil(fresh); return hit; }
  return fresh;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const scope = self.registration.scope;

  if (req.mode === 'navigate' && url.href.startsWith(scope)) {
    event.respondWith(cacheFirst(req, scoped('index.html')));
    return;
  }
  if (url.href.startsWith(scoped('data/'))) {
    event.respondWith(networkFirst(req));
    return;
  }
  const bare = url.origin + url.pathname;
  if (SHELL_FILES.some((f) => scoped(f) === bare)) {
    event.respondWith(cacheFirst(req));
    return;
  }
  event.respondWith(staleWhileRevalidate(event));
});
