// Daily Sound Log production b2caea022a17492e8be2
// Network only. Never cache API, OAuth, media, navigations or error responses.
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil((async () => {
  if (self.registration.scope !== new URL("/playlist-site/", self.location.origin).href) return;
  // CacheStorage is shared by origin. Retire only the cache named by the legacy root worker.
  await caches.delete("dsl-shell-year-source-v19");
  await self.clients.claim();
})()));
