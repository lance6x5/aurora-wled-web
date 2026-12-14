/* Aurora · © 2026 Silverlight DevTech. All rights reserved. */
/* Offline start-up for the installed app (HTTPS only, so the GitHub Pages edition): the app's own files are kept,
 * newest first from the network and from the cache when there is none. Light and hub requests are never cached. */
var CACHE = 'aurora-app-v0.26.0';   // bump with every release so old files are dropped
// Both designs: Classic at the top folder, New in new/ (design.js picks one). One worker, scoped to the top folder, serves both.
var FILES = ['./', 'index.html', 'app.js', 'more.js', 'extras.js', 'themes.css', 'design.js', 'standalone.js', 'style.css', 'manifest.json', 'icon-192.png', 'icon-512.png',
  'new/', 'new/index.html', 'new/app.js', 'new/more.js', 'new/style.css',
  'new/fonts/antonio-latin-500-normal.woff2', 'new/fonts/antonio-latin-700-normal.woff2', 'new/fonts/sarabun-latin-400-normal.woff2', 'new/fonts/sarabun-latin-600-normal.woff2'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(FILES.map(function (f) { return c.add(f).catch(function () {}); }));   // the hub has no standalone.js
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.indexOf('/api/') >= 0) return;
  e.respondWith(fetch(e.request).then(function (resp) {
    if (resp.ok) {
      var copy = resp.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
    }
    return resp;
  }).catch(function () {
    return caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
      return hit || caches.match(/\/new\//.test(url.pathname) ? 'new/index.html' : 'index.html');
    });
  }));
});
