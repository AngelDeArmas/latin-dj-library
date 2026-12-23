// Keeps the app opening without internet. Uses the network first, so updates arrive, but does not wait long on a weak signal.
const V = 'v5', F = ['./', 'config.js', 'know.js', 'ask.js', 'backend.js', 'supabase.js', 'manifest.webmanifest', 'icon.png', 'icon-192.png', 'phone.svg'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(F.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V && x !== 'fonts').map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.host)) return e.respondWith(caches.open('fonts').then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { c.put(e.request, r.clone()); return r })));
  if (u.origin !== location.origin) return; const page = e.request.mode === 'navigate'; if (u.search && !page) return; const key = page ? './' : e.request;
  const net = fetch(e.request, { cache: 'no-cache' }).then(async r => { if (r.ok) await (await caches.open(V)).put(key, r.clone()); return r }); e.waitUntil(net.catch(() => 0));
  e.respondWith(caches.match(key).then(hit => hit ? Promise.race([net.catch(() => hit), new Promise(r => setTimeout(() => r(hit), 3500))]) : net)) });
