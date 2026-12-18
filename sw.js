// Offline support: keeps a copy of the app on the device so it opens and
// plays without a connection (online games still need one).
//
//  - The page itself (index.html) comes from the network when there is one,
//    so updates show up straight away, and from the copy when offline.
//  - Scripts and the stylesheet carry a ?v= fingerprint (see stamp.py): a
//    fingerprinted file never changes, so the copy is used without asking.
//  - Engines, pieces, fonts and icons are kept once fetched.
//  - Puzzle and opening data: the copy is used, and refreshed in the background.
//
// Only this site's own files are kept. Nothing from other sites (the online
// signalling servers, the relay) passes through here.

const CACHE = "atlas-chess-v2"; // change the name to drop every kept file (e.g. new icons)
const CORE = [
  "./",
  "manifest.webmanifest",
  "favicon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "vendor/fonts/roboto-latin-wght-normal.woff2",
  "vendor/fonts/roboto-mono-latin-wght-normal.woff2",
  "vendor/stockfish/stockfish-19-lite-single.js",
  "vendor/stockfish/stockfish-19-lite-single.wasm",
  "data/puzzles.json",
  "data/openings.json",
];

/** The fingerprinted scripts and stylesheet the given index.html asks for. */
function stampedUrls(html) {
  const urls = new Set();
  for (const m of html.matchAll(/"\.?\/?((?:js\/|vendor\/|config\.js|styles\.css)[^"?]*\?v=\w+)"/g)) urls.add(m[1]);
  return [...urls];
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(CORE);
      const html = await (await cache.match("./")).text();
      await cache.addAll(stampedUrls(html));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

/** Drops fingerprinted files an older version used, so the copy doesn't grow forever. */
async function prune(html) {
  const keep = new Set(stampedUrls(html).map((u) => new URL(u, self.registration.scope).href));
  const cache = await caches.open(CACHE);
  for (const req of await cache.keys()) if (new URL(req.url).searchParams.has("v") && !keep.has(req.url)) await cache.delete(req);
}

async function pageFirstFromNetwork(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) {
      await cache.put("./", res.clone());
      res.clone().text().then(prune).catch(() => {});
    }
    return res;
  } catch {
    return (await cache.match("./")) ?? Response.error();
  }
}

async function copyFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.status === 200) cache.put(request, res.clone());
  return res;
}

async function copyThenRefresh(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  const fresh = fetch(request)
    .then((res) => {
      if (res.ok && res.status === 200) cache.put(request, res.clone());
      return res;
    })
    .catch(() => hit ?? Response.error());
  return hit ?? fresh;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (req.mode === "navigate" || path === "" || path === "index.html") return event.respondWith(pageFirstFromNetwork(req));
  if (path === "sw.js" || path.startsWith("videos/")) return; // videos stream from the network, never kept
  if (url.searchParams.has("v") || /^(vendor|icons)\//.test(path) || path === "favicon.svg") return event.respondWith(copyFirst(req));
  event.respondWith(copyThenRefresh(req));
});
