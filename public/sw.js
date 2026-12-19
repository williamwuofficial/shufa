// Pages come from the network when online, so updates arrive; everything else is kept on the device after first use.
// DATA: versioned (?v=N) fonts and dictionaries. APP: built files with hashed names.
const DATA = 'shufa-data', APP = 'shufa-app';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(APP).then((c) => c.addAll(['./', 'icon.svg', 'manifest.webmanifest']))); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(APP).then((c) => c.put('./', copy))); }
      return r;
    }).catch(() => caches.match('./', { cacheName: APP })));
    return;
  }
  const name = u.searchParams.has('v') ? DATA : APP;
  e.respondWith(caches.open(name).then(async (c) => {
    const hit = await c.match(e.request.url); if (hit) return hit;
    const r = await fetch(e.request);
    if (r.status === 200) { const copy = r.clone(); e.waitUntil(c.put(e.request.url, copy).catch(() => {})); }
    return r;
  }));
});
self.addEventListener('message', (e) => { // drop files from older builds and data versions
  if (e.data?.type !== 'tidy') return;
  const keep = new Set(e.data.keep), v = String(e.data.v), data = e.data.data && new Set(e.data.data);
  e.waitUntil((async () => {
    const a = await caches.open(APP); for (const k of await a.keys()) if (new URL(k.url).pathname.includes('/assets/') && !keep.has(k.url)) await a.delete(k);
    const d = await caches.open(DATA); for (const k of await d.keys()) if (data ? !data.has(k.url) : new URL(k.url).searchParams.get('v') !== v) await d.delete(k);
  })());
});
