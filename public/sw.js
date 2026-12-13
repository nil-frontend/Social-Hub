const CACHE_NAME = "social-hub-shell-v3";
const PRECACHE_URLS = [
  "/offline.html",
  "/offline.js",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/logo.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("social-hub-shell-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Security & Dev HMR safety: Never cache API routes, auth callbacks, RSC payloads, or dev HMR updates
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    url.pathname.startsWith("/_next/webpack-hmr") ||
    url.pathname.includes(".hot-update.") ||
    url.searchParams.has("_rsc") ||
    request.headers.get("RSC") === "1"
  ) {
    return;
  }

  // On localhost/127.0.0.1, Next.js dev mode serves unhashed /_next/static/chunks/*.js URLs.
  // Never cache-first those on local hosts or SSR HTML will mismatch stale client JS bundles.
  const isLocalHost =
    url.hostname === "localhost" || url.hostname === "127.0.0.1";

  const isImmutableAsset =
    (!isLocalHost && url.pathname.startsWith("/_next/static/")) ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/offline.js" ||
    url.pathname === "/logo.svg";

  if (isImmutableAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((networkResponse) => {
          if (networkResponse.ok && networkResponse.type === "basic") {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // Navigation requests: strictly network-first (no authenticated HTML caching), offline fallback only
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await caches.match("/offline.html");
        return (
          offline ||
          new Response("Offline — please reconnect to use Social-Hub.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          })
        );
      })
    );
  }
});
