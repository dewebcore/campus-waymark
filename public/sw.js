const CACHE = 'waymark-shell-v3';
const BASE = new URL(self.registration.scope).pathname;
const PUBLIC_FILES = [BASE + 'icon.svg', BASE + 'manifest.webmanifest'];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Always revalidate: a stale copy from the HTTP cache would pin the old build.
    const fresh = url => new Request(url, { cache: 'reload' });
    await cache.addAll([BASE, ...PUBLIC_FILES].map(fresh));
    const shell = await cache.match(BASE);
    if (!shell) return;
    const html = await shell.text();
    const assets = [...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^\"]+)"/g)]
      .map(match => new URL(match[1], self.location.origin).pathname);
    await cache.addAll(assets.map(fresh));
    // Drop assets from earlier builds so the cache does not grow with every release.
    for (const request of await cache.keys()) {
      const path = new URL(request.url).pathname;
      if (path.startsWith(BASE + 'assets/') && !assets.includes(path)) await cache.delete(request);
    }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('waymark-shell-') && key !== CACHE).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith(BASE + 'api/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match(BASE).then(response => response || Response.error())));
  } else if (url.pathname.startsWith(BASE + 'assets/') || PUBLIC_FILES.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async cache => {
      const cached = await cache.match(event.request);
      if (cached) return cached;
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    }));
  }
});
self.addEventListener('message', event => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});
