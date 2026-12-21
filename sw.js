/* Mes passes WCS — service worker : l'appli s'ouvre sans réseau, et les vidéos sont lues depuis le téléphone. */
const VERSION = 'v20';
const SHELL = 'wcs-shell-' + VERSION;
const VIDEOS = 'wcs-videos-v1';
const FILES = ['./', 'index.html', 'store.js', 'zip.js', 'backup.js', 'manifest.webmanifest',
  'fonts/archivo-latin-600-normal.woff2', 'fonts/archivo-latin-700-normal.woff2', 'fonts/archivo-latin-800-normal.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('wcs-shell-') && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

function sliced(blob, range, type) {
  const m = /bytes=(\d*)-(\d*)/.exec(range || ''), size = blob.size;
  let a = m && m[1] !== '' ? +m[1] : null, b = m && m[2] !== '' ? +m[2] : null;
  if (a == null && b != null) { a = Math.max(0, size - b); b = size - 1; }
  if (a == null) a = 0;
  if (b == null || b >= size) b = size - 1;
  if (a >= size || a > b) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(blob.slice(a, b + 1), { status: 206, headers: { 'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': String(b - a + 1), 'Accept-Ranges': 'bytes' } });
}
async function video(req, path) {
  const hit = await (await caches.open(VIDEOS)).match(path);
  if (!hit) return new Response('', { status: 404 });
  const range = req.headers.get('range');
  if (!range) return hit;
  return sliced(await hit.blob(), range, hit.headers.get('Content-Type') || 'video/mp4');
}
// Appli : copie du téléphone d'abord (démarrage immédiat, même sans réseau), mise à jour en arrière-plan.
async function shell(req, event) {
  const c = await caches.open(SHELL);
  const key = req.mode === 'navigate' ? 'index.html' : req;
  const hit = await c.match(key, { ignoreSearch: true });
  const net = fetch(req.mode === 'navigate' ? 'index.html' : req, { cache: 'no-cache' })
    .then(r => { if (r && r.ok && r.type === 'basic') c.put(key, r.clone()); return r; })
    .catch(() => null);
  if (hit) { event.waitUntil(net); return hit; }
  return (await net) || new Response('Hors connexion', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return;
  if (u.pathname.startsWith('/_blob/') || u.pathname.startsWith('/_thumb/')) { e.respondWith(video(req, u.pathname)); return; }
  if (!u.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  e.respondWith(shell(req, e));
});
