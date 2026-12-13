// Service worker : garde une copie de l'appli sur le téléphone pour qu'elle marche sans Internet.
// Ne touche qu'aux caches qui commencent par "mes-sous-" (une autre appli partage le même site).

const PREFIX = 'mes-sous-';
const CACHE = PREFIX + 'v1';

const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/backup.js',
  './js/calc.js',
  './js/charts.js',
  './js/charts-data.js',
  './icons/ui.svg',
  './js/db.js',
  './js/pin.js',
  './js/suggest.js',
  './js/ui.js',
  './icons/icon.svg',
  './icons/flower.svg',
  './icons/flowers.svg',
  './icons/favicon.ico',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/icon-monochrome-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  if (req.mode === 'navigate') {
    // Pages : la copie locale d'abord (instantané et hors ligne).
    event.respondWith(
      caches.open(CACHE).then((c) => c.match('./index.html', { ignoreSearch: true }).then((r) => r || fetch(req))),
    );
    return;
  }
  event.respondWith(
    caches.open(CACHE).then((c) =>
      c.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)),
    ),
  );
});
