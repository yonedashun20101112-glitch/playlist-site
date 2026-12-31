const CACHE_NAME = 'dsl-shell-year-source-v19';
const SHELL = [
  './',
  'index.html',
  'admin.html',
  'spotify-callback.html',
  'admin.css',
  'admin-awards.css',
  'admin-responsive.css',
  'admin.js?v=reset2027',
  'admin-awards.js',
  'song-identity.js',
  'awards-engine.js',
  'awards-page.js',
  'awards.css',
  'migration-matcher.js',
  'spotify-playlists.js',
  'streaming-services.css?v=20261230-end-selection',
  'streaming-services.js?v=sheet2027',
  'data-sync.js?v=reset2027',
  'site.webmanifest',
  'site-2027.webmanifest',
  'branding.js',
  'year-reset.js',
  'end-selection.js',
  'dsl-hero.css?v=2027-logo',
  'dsl-hero.js?v=2027-logo',
  'dsl-2027-32.png',
  'dsl-2027-180.png',
  'dsl-2027-192.png',
  'dsl-2027-512.png',
  'dsl-2027-1024.png',
  'icon-192.png',
  'icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('dsl-shell-') && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function isFreshContent(request) {
  const url = new URL(request.url);
  return request.mode === 'navigate' || /\.(?:html|css|js|webmanifest)$/.test(url.pathname);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (isFreshContent(request)) {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
          return response;
        })
        .catch(() => caches.match(request).then(response => response || caches.match('index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
      return response;
    }))
  );
});
