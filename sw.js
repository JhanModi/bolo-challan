// Offline support: the whole app is installed into one cache, so billing works
// with no signal and opens instantly on weak signal.
//
// Production: every app file is served from the installed version's cache, so
// all files always come from the SAME version (a half-updated app could fail to
// start). A new version installs in the background as a complete set; the next
// launch uses it. VERSION is stamped by scripts/build.mjs from the app version
// plus a hash of every file, so any change to any file ships as an update.
//
// Local development (localhost): network first, so edits show up on reload.
const VERSION = 'bolo-0.5.1-dev';
const FONTS = 'bolo-fonts'; // survives app updates, so Gujarati text stays right offline
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'vendor/qrcode.js',
  'js/app.js', 'js/parser.js', 'js/catalog.js', 'js/db.js', 'js/i18n.js', 'js/format.js', 'js/icons.js',
  'js/ui.js', 'js/speech.js', 'js/challan.js', 'js/report.js', 'js/demo.js',
  'js/config.js', 'js/backup.js', 'js/diagnostics.js', 'js/boot.js', 'js/lock.js', 'js/gdrive.js', 'js/customers.js', 'js/commands.js', 'js/cart.js', 'js/names.js', 'js/cues.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];
const DEV = ['localhost', '127.0.0.1'].includes(self.location.hostname);

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the HTTP cache, so the set is really this version's files
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== FONTS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Google Fonts: cache on first use so Gujarati text looks right offline too
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      try { const res = await fetch(req); if (res.ok) c.put(req, res.clone()); return res; } catch { return hit || Response.error(); }
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (DEV) {
    e.respondWith(fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
    return;
  }

  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = (await c.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? await c.match('index.html') : null);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    } catch {
      return (req.mode === 'navigate' && (await c.match('index.html'))) || Response.error();
    }
  }));
});
