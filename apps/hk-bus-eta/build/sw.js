const BASE = "/bus-eta-lite/";
const VERSION = "buseta-lite-v37";
const SHELL = [
  BASE,
  BASE + "index.html",
  BASE + "styles.css",
  BASE + "app.js",
  BASE + "vendor/hk-bus-eta.esm.js",
  BASE + "manifest.json",
  BASE + "img/logo192.png",
  BASE + "img/logo512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith("buseta-lite-") && k !== VERSION)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method !== "GET") return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      if (req.mode === "navigate") {
        const cached = await cache.match("/bus-eta-lite/index.html");
        try {
          const fresh = await fetch(req);
          if (fresh.ok) {
            cache.put("/bus-eta-lite/index.html", fresh.clone());
            return fresh;
          }
          return cached || fresh;
        } catch {
          return cached || new Response("", { status: 503 });
        }
      }
      if (url.pathname.startsWith("/bus-eta-lite/")) {
        // The shell is precached per VERSION and a deploy bumps VERSION, so a
        // cache hit is current: serve it without re-downloading on every load.
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res.ok) cache.put(req, res.clone());
          return res;
        } catch {
          return new Response("", { status: 404 });
        }
      }
      return fetch(req);
    })()
  );
});