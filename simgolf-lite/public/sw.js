const VERSION = "coursecraft-__CACHE_VERSION__";
const scopeUrl = new URL("./", self.registration.scope);
const scoped = (path = "") => new URL(path, scopeUrl).href;
const SHELL = ["", "manifest.webmanifest", "icons/coursecraft-192.svg", "icons/coursecraft-512.svg", "atlases/biomes/manifest.json"].map(scoped);
const PRECACHE = []; // __COURSECRAFT_PRECACHE__
const pending = new Map();
const pathInScope = (url) => url.origin === scopeUrl.origin && url.pathname.startsWith(scopeUrl.pathname) ? url.pathname.slice(scopeUrl.pathname.length) : null;
const isMedia = (relativePath) => relativePath.startsWith("atlases/") || relativePath.startsWith("audio/") || relativePath.startsWith("vision/");
const isStatic = (path) => isMedia(path) || /^(assets|icons)\//.test(path) || path === "manifest.webmanifest" || path === "launch-recovery.js";
const isPublic = (request, url) => {
  const path = pathInScope(url);
  if (request.method !== "GET" || path === null || request.headers.has("Authorization") || request.cache === "no-store") return false;
  // VisionPage keys static artwork by build revision. Retain the full URL.
  return !url.search || (path.startsWith("vision/") && /^\?v=(?:[a-f0-9]{12}|local)$/.test(url.search));
};
const isComplete = (response) => response.status === 200 && !response.headers.has("Content-Range") && !/\b(no-store|private)\b/i.test(response.headers.get("Cache-Control") || "") && response.headers.get("Vary") !== "*";

// Keep media Vary-sensitive. Only hashed Vite chunks have one representation
// across request headers. Both lookups are confined to the current release.
async function completeResponse(event) {
  const request = event.request;
  const relativePath = pathInScope(new URL(request.url));
  const cache = await caches.open(VERSION);
  const matchOptions = relativePath.startsWith("assets/") ? { ignoreVary: true } : undefined;
  if (matchOptions) matchOptions.cacheName = VERSION;
  const cached = matchOptions ? await caches.match(event.request, matchOptions) : await cache.match(event.request);
  const valid = (response) => isComplete(response) && !(matchOptions && response.headers.get("Content-Type")?.includes("text/html"));
  if (cached && valid(cached)) return cached;
  const key = request.url;
  if (!pending.has(key)) {
    // Finish the demanded file even if an audio element changes tracks while
    // it loads. Redirects cannot turn a public static URL into an external fetch.
    const networkRequest = new Request(request, { cache: cached ? "reload" : request.cache, redirect: "error", signal: new AbortController().signal });
    const work = fetch(networkRequest).then(async (response) => {
      if (valid(response)) {
        // Quota/write failures must not break an otherwise successful request.
        await cache.put(event.request, response.clone()).catch(() => undefined);
      }
      return response;
    });
    pending.set(key, work);
    work.then(() => pending.delete(key), () => pending.delete(key));
  }
  return (await pending.get(key)).clone();
}

async function audioResponse(request) {
  const headers = new Headers(request.headers);
  headers.delete("Range");
  headers.delete("If-Range");
  // A range is a demand for this track, not a reason to cache a partial file.
  const response = await completeResponse({ request: new Request(request, { headers }) });
  if (!isComplete(response)) return response;
  const range = request.headers.get("Range");
  if (!range) return response;
  const ifRange = request.headers.get("If-Range");
  if (ifRange && (ifRange.startsWith("W/") || (ifRange !== response.headers.get("ETag") && ifRange !== response.headers.get("Last-Modified")))) return response;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  // A server may ignore unsupported/malformed ranges, including multipart.
  if (!match || (!match[1] && !match[2])) return response;
  const body = await response.arrayBuffer();
  const length = body.byteLength;
  const start = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(length - 1, Number(match[2])) : length - 1;
  const responseHeaders = new Headers(response.headers);
  responseHeaders.delete("Content-Encoding");
  responseHeaders.delete("Transfer-Encoding");
  responseHeaders.set("Accept-Ranges", "bytes");
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= length || (!match[1] && Number(match[2]) === 0)) {
    responseHeaders.set("Content-Range", `bytes */${length}`);
    responseHeaders.set("Content-Length", "0");
    return new Response(null, { status: 416, headers: responseHeaders });
  }
  responseHeaders.set("Content-Range", `bytes ${start}-${end}/${length}`);
  responseHeaders.set("Content-Length", String(end - start + 1));
  return new Response(body.slice(start, end + 1), { status: 206, headers: responseHeaders });
}

self.addEventListener("install", (event) => event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll([...new Set([...SHELL, ...PRECACHE])]))));
self.addEventListener("activate", (event) => event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== VERSION && key.startsWith("coursecraft-")).map((key) => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
  // The first page may request art/music before this worker claims it. Replay
  // only the media URLs that this same-scope page actually requested.
  if (event.data?.type !== "CACHE_REQUESTED_MEDIA" || !event.source?.url || pathInScope(new URL(event.source.url)) === null || !Array.isArray(event.data.urls)) return;
  event.waitUntil(Promise.allSettled([...new Set(event.data.urls)].map(async (value) => {
    if (typeof value !== "string") return;
    const url = new URL(value, scopeUrl);
    const request = new Request(url);
    if (isPublic(request, url) && isMedia(pathInScope(url))) await completeResponse({ request });
  })));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (!isPublic(request, url)) return;
  const path = pathInScope(url);
  // Runtime APIs, private routes and unrelated origins never enter this cache.
  if (/^(api|private)(\/|$)/.test(path)) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(async (response) => {
      if (isComplete(response)) {
        const cache = await caches.open(VERSION);
        await cache.put(scoped(), response.clone()).catch(() => undefined);
      }
      return response;
    }).catch(async () => (await caches.open(VERSION)).match(scoped())));
  } else if (isStatic(path)) {
    event.respondWith(path.startsWith("audio/") ? audioResponse(request) : completeResponse(event));
  }
});
