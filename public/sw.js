// OAuth Atlas service worker: keeps the site usable on slow or flaky connections.
//  - App shell (index.html) and content-hashed assets are cached; pages open offline.
//  - Guides and the library are network-first with a short timeout, falling back to the last copy
//    seen (marked with an `x-oa-offline: 1` header so the UI can say it's an offline copy).
//  - Live generation (POST) and run status are never served from cache.
// Same-origin GET only. No third-party requests are touched.

const SHELL = "oa-shell-v4";
const DATA = "oa-data-v3"; // rename only when the saved format changes: a new name deletes visitors' saved guides
const MAX_DATA_ENTRIES = 60;
const NET_TIMEOUT_MS = 4500;

/**
 * Only this site's own answers are saved: the Worker puts a trace ID on every response and a Wi-Fi sign-in
 * page doesn't have one. The type must fit too, so a guide's Markdown can't replace the page shell (OA-69).
 */
const ours = (res, type) => res.ok && !res.redirected && res.headers.has("x-trace-id") && (res.headers.get("content-type") || "").includes(type);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    const res = await fetch("/", { cache: "no-cache" });
    if (!ours(res, "text/html")) return;
    const html = await res.clone().text();
    await cache.put("/", res);
    // Precache the hashed assets the shell references (e.g. /app.js?v=abc).
    const urls = [...html.matchAll(/(?:src|href)="(\/[\w.-]+\?v=[\w-]+)"/g)].map((m) => m[1]);
    await Promise.all(urls.map((u) => cache.add(u).catch(() => {})));
  })());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (![SHELL, DATA].includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/runs/") || url.pathname === "/sw.js") return; // live state

  const markdown = /^\/g\/[a-z0-9-]+\.md$/.test(url.pathname);
  if (req.mode === "navigate" && !markdown) {
    event.respondWith(networkFirst(req, SHELL, { type: "text/html", fallbackKey: "/", navigation: true }));
  } else if (url.searchParams.has("v")) {
    event.respondWith(cacheFirstVersioned(req));
  } else if (url.pathname.startsWith("/api/guides") || url.pathname === "/api/config" || markdown) {
    event.respondWith(networkFirst(req, DATA, { type: markdown ? "text/markdown" : "json", markOffline: true }));
  }
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// Shown only when a page is opened offline before the app shell was ever saved. Plain HTML: no
// scripts or inline styles, so it passes the site's CSP.
const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline — OAuth Atlas</title></head>
<body><main><h1>You’re offline</h1><p>OAuth Atlas couldn’t load because there’s no connection, and this device hasn’t saved a copy yet.</p><p>Reconnect and reload the page. Once you’ve opened a guide, it stays readable offline.</p></main></body></html>`;

async function networkFirst(req, cacheName, { type, fallbackKey, markOffline, navigation } = {}) {
  const cache = await caches.open(cacheName);
  const network = fetch(req);
  try {
    const res = await withTimeout(network, NET_TIMEOUT_MS);
    // Data that isn't from this site (a Wi-Fi sign-in page) counts as no connection: use the saved copy.
    // Pages are let through, because visitors need to see the sign-in page to sign in.
    if (markOffline && !res.headers.has("x-trace-id")) throw new Error("not ours");
    if (ours(res, type)) {
      await cache.put(fallbackKey || req, res.clone());
      if (cacheName === DATA) trim(cache);
    }
    return res;
  } catch {
    const cached = await cache.match(fallbackKey || req);
    if (cached && ours(cached, type)) {
      // Keep updating in the background if the slow request eventually succeeds.
      network.then((res) => { if (ours(res, type)) cache.put(fallbackKey || req, res); }).catch(() => {});
      if (!markOffline) return cached;
      const headers = new Headers(cached.headers);
      headers.set("x-oa-offline", "1");
      return new Response(cached.body, { status: cached.status, headers });
    }
    try { return await network; } catch {
      if (navigation) return new Response(OFFLINE_HTML, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "x-oa-offline": "1" } });
      return new Response(JSON.stringify({ error: { code: "offline", message: "You're offline and this page hasn't been saved on this device yet." } }),
        { status: 503, headers: { "content-type": "application/json", "x-oa-offline": "1" } });
    }
  }
}

async function cacheFirstVersioned(req) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (ours(res, "")) {
    await cache.put(req, res.clone());
    // Drop older versions of the same asset.
    const path = new URL(req.url).pathname;
    for (const k of await cache.keys()) {
      const u = new URL(k.url);
      if (u.pathname === path && u.search !== new URL(req.url).search) await cache.delete(k);
    }
  }
  return res;
}

async function trim(cache) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DATA_ENTRIES))) await cache.delete(k);
}
