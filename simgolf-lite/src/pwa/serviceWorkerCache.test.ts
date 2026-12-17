import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const origin = "https://coursecraft.test";
const version = "coursecraft-__CACHE_VERSION__";
type EventInput = { request?: Request; data?: unknown; source?: { url: string }; respondWith?(value: Promise<Response | undefined>): void; waitUntil?(value: Promise<unknown>): void };

// Run the shipping script with real Request/Response bodies and independent caches.
function handler(response = new Response("complete fixture"), scope = "/") {
  const listeners = new Map<string, (event: EventInput) => void>();
  const stores = new Map<string, Map<string, Response>>();
  const key = (input: RequestInfo | URL) => typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const store = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name)!;
  };
  const cache = {
    match: vi.fn(async (input: RequestInfo | URL, _options?: unknown) => store(version).get(key(input))?.clone()),
    put: vi.fn(async (input: RequestInfo | URL, value: Response) => {
      if (value.status === 206) throw new TypeError("Partial response unsupported");
      store(version).set(key(input), new Response(await value.arrayBuffer(), { status: value.status, headers: value.headers }));
    }),
    addAll: vi.fn(async (_urls: string[]) => undefined),
  };
  const caches = {
    match: vi.fn(async (input: Request, options: { cacheName: string; ignoreVary: boolean }) =>
      store(options.cacheName).get(key(input))?.clone()),
    open: vi.fn(async (name: string) => { expect(name).toBe(version); return cache; }), keys: vi.fn(async () => [...stores.keys()]), delete: vi.fn(async (name: string) => stores.delete(name)) };
  const fetch = vi.fn(async (_request: Request) => response.clone());
  const claim = vi.fn(async () => undefined);
  runInNewContext(source, {
    URL, Request, Response, Headers, AbortController, caches, fetch,
    self: { registration: { scope: origin + scope }, clients: { claim }, addEventListener: (name: string, listener: (event: EventInput) => void) => listeners.set(name, listener) },
  });
  const request = (path: string, init: RequestInit = {}, mode?: string) => {
    const input = new Request(new URL(path, origin), init);
    if (mode) Object.defineProperty(input, "mode", { value: mode });
    let promise: Promise<Response | undefined> | undefined;
    listeners.get("fetch")!({ request: input, respondWith: (value) => { promise = value; } });
    return { input, promise };
  };
  const message = async (urls: unknown[], sourceUrl = origin + scope) => {
    let work: Promise<unknown> | undefined;
    listeners.get("message")!({ data: { type: "CACHE_REQUESTED_MEDIA", urls }, source: { url: sourceUrl }, waitUntil: (value) => { work = value; } });
    await work;
  };
  const lifecycle = async (type: string) => {
    let work: Promise<unknown> | undefined;
    listeners.get(type)!({ waitUntil: (value) => { work = value; } });
    await work;
  };
  return { request, message, lifecycle, caches, cache, fetch, store, claim };
}

describe("shipping service-worker offline media", () => {
  it("caches selected art and serves the exact bytes on offline reload", async () => {
    const h = handler(new Response("selected atlas", { headers: { Vary: "Accept-Encoding" } }));
    expect(await (await h.request("/atlases/biomes/parkland.png").promise)!.text()).toBe("selected atlas");
    h.fetch.mockRejectedValue(new TypeError("offline"));
    expect(await (await h.request("/atlases/biomes/parkland.png").promise)!.text()).toBe("selected atlas");
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.cache.match).toHaveBeenLastCalledWith(expect.any(Request));
    expect(h.caches.match).not.toHaveBeenCalled();
    expect([...h.store(version).keys()]).toEqual([origin + "/atlases/biomes/parkland.png"]);
  });
  it("fetches a demanded range as one complete track then returns the requested bytes", async () => {
    const h = handler(new Response("0123456789", { headers: { "Content-Type": "audio/mpeg", "Content-Encoding": "gzip" } }));
    const r = await h.request("/audio/music/played.mp3", { headers: { Range: "bytes=2-5" } }).promise;
    expect(r!.status).toBe(206); expect(await r!.text()).toBe("2345");
    expect(r!.headers.get("Content-Range")).toBe("bytes 2-5/10");
    expect(r!.headers.get("Content-Length")).toBe("4"); expect(r!.headers.has("Content-Encoding")).toBe(false);
    expect(h.fetch).toHaveBeenCalledTimes(1); expect(h.fetch.mock.calls[0][0].headers.has("Range")).toBe(false);
    expect(h.cache.put.mock.calls[0][1].status).toBe(200);
    h.fetch.mockRejectedValue(new TypeError("offline"));
    const offline = await h.request("/audio/music/played.mp3", { headers: { Range: "bytes=-3" } }).promise;
    expect(offline!.status).toBe(206); expect(await offline!.text()).toBe("789"); expect(h.fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["bytes=3-", 206, "3456789", "bytes 3-9/10"],
    ["bytes=0-999", 206, "0123456789", "bytes 0-9/10"],
    ["bytes=-999", 206, "0123456789", "bytes 0-9/10"],
    ["bytes=10-", 416, "", "bytes */10"],
    ["bytes=4-2", 416, "", "bytes */10"],
    ["bytes=-0", 416, "", "bytes */10"],
    ["bytes=0-1,4-5", 200, "0123456789", null],
    ["invalid", 200, "0123456789", null],
  ])("answers cached range %s correctly", async (range, status, body, contentRange) => {
    const h = handler(); h.store(version).set(origin + "/audio/track.mp3", new Response("0123456789")); h.fetch.mockRejectedValue(new TypeError("offline"));
    const r = await h.request("/audio/track.mp3", { headers: { Range: range } }).promise;
    expect(r!.status).toBe(status); expect(await r!.text()).toBe(body); expect(r!.headers.get("Content-Range")).toBe(contentRange);
    expect(h.fetch).not.toHaveBeenCalled();
  });
  it("honors If-Range and never combines a stale validator with cached bytes", async () => {
    const h = handler(new Response("0123456789", { headers: { ETag: '"current"' } }));
    const stale = await h.request("/audio/track.mp3", { headers: { Range: "bytes=2-3", "If-Range": '"old"' } }).promise;
    expect(stale!.status).toBe(200);
    const valid = await h.request("/audio/track.mp3", { headers: { Range: "bytes=2-3", "If-Range": '"current"' } }).promise;
    expect(valid!.status).toBe(206); expect(await valid!.text()).toBe("23");
  });
  it.each([
    new Response("partial", { status: 206, headers: { "Content-Range": "bytes 0-6/14" } }),
    new Response("partial disguised as full", { headers: { "Content-Range": "bytes 0-6/14" } }),
    new Response("secret", { headers: { "Cache-Control": "private" } }),
    new Response("secret", { headers: { "Cache-Control": "no-store" } }),
    new Response("vary", { headers: { Vary: "*" } }),
    new Response("not found", { status: 404 }),
  ])("never stores incomplete, private, uncacheable or failed responses %#", async (response) => {
    const h = handler(response); const r = await h.request("/audio/track.mp3").promise;
    expect(r!.status).toBe(response.status); expect(await r!.text()).toBe(await response.clone().text()); expect(h.cache.put).not.toHaveBeenCalled();
  });
  it.each(["/api/bug-reports/config", "/private/account", "/account", "https://other.test/atlases/art.png", "/audio/track.mp3?token=secret"])("does not intercept or cache %s", (path) => {
    const h = handler(); expect(h.request(path).promise).toBeUndefined(); expect(h.caches.open).not.toHaveBeenCalled(); expect(h.fetch).not.toHaveBeenCalled();
  });
  it("does not intercept authenticated or non-GET static requests", () => {
    const h = handler();
    expect(h.request("/audio/track.mp3", { headers: { Authorization: "Bearer private" } }).promise).toBeUndefined();
    expect(h.request("/audio/track.mp3", { method: "POST" }).promise).toBeUndefined();
    expect(h.fetch).not.toHaveBeenCalled();
  });
  it("replays only requested same-scope media and skips cached or duplicate URLs", async () => {
    const h = handler(new Response("backfilled"), "/game/");
    h.store(version).set(origin + "/game/atlases/already.png", new Response("already"));
    await h.message(["/game/atlases/already.png", "/game/atlases/selected.json", "/game/atlases/selected.json", "/game/audio/played.mp3", "/game/api/private", "/atlases/out-of-scope.png", "https://other.test/audio/private.mp3", "/game/audio/token.mp3?secret=1", null]);
    expect(h.fetch.mock.calls.map(([r]) => r.url).sort()).toEqual([origin + "/game/atlases/selected.json", origin + "/game/audio/played.mp3"]);
    await h.message(["/game/audio/played.mp3"]); expect(h.fetch).toHaveBeenCalledTimes(2);
    await h.message(["/game/atlases/another.png"], "https://other.test/game/"); expect(h.fetch).toHaveBeenCalledTimes(2);
  });
  it("deduplicates simultaneous replay and fetch demands", async () => {
    const h = handler();
    let release!: (response: Response) => void;
    h.fetch.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const replay = h.message(["/atlases/selected.png"]);
    const request = h.request("/atlases/selected.png").promise;
    await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledTimes(1));
    release(new Response("shared")); await replay;
    expect(await (await request)!.text()).toBe("shared"); expect(h.cache.put).toHaveBeenCalledTimes(1);
  });
  it("finishes demanded media independently of an aborted element and blocks redirects", async () => {
    const h = handler(); const abort = new AbortController();
    const result = h.request("/audio/played.mp3", { signal: abort.signal }).promise;
    await result; abort.abort();
    expect(h.fetch.mock.calls[0][0].signal.aborted).toBe(false);
    expect(h.fetch.mock.calls[0][0].redirect).toBe("error");
  });
  it("ignores Vary only for hashed application chunks in this release", async () => {
    const h = handler();
    const path = "/assets/app-abcd.js";
    h.store("coursecraft-old").set(origin + path, new Response("stale"));
    h.store(version).set(origin + path, new Response("active"));
    const request = h.request(path);
    expect(await (await request.promise)!.text()).toBe("active");
    expect(h.caches.match).toHaveBeenCalledWith(request.input, { ignoreVary: true, cacheName: version });
    expect(h.fetch).not.toHaveBeenCalled();
  });
  it("keeps viewed Vision revisions distinct from old art and rejects additional parameters", async () => {
    const h = handler(new Response("current"));
    const path = "/vision/parkland.jpg";
    h.store(version).set(origin + path, new Response("old"));
    const revised = path + "?v=0123456789ab";
    expect(await (await h.request(revised).promise)!.text()).toBe("current");
    expect(h.store(version).has(origin + revised)).toBe(true);
    expect(h.request(revised + "&token=private").promise).toBeUndefined();
  });
  it("never reads a previous release cache", async () => {
    const h = handler(new Response("current")); h.store("coursecraft-old").set(origin + "/atlases/art.png", new Response("stale"));
    expect(await (await h.request("/atlases/art.png").promise)!.text()).toBe("current");
    expect(h.caches.open).toHaveBeenCalledWith(version);
  });
  it("keeps installation media-light and removes only old CourseCraft versions on activation", async () => {
    const h = handler(); h.store("coursecraft-old"); h.store("unrelated");
    await h.lifecycle("install");
    expect(h.cache.addAll.mock.calls[0][0].filter((url) => /\/(audio|atlases|vision)\//.test(url))).toEqual([origin + "/atlases/biomes/manifest.json"]);
    await h.lifecycle("activate"); expect(h.caches.delete).toHaveBeenCalledExactlyOnceWith("coursecraft-old"); expect(h.claim).toHaveBeenCalledTimes(1);
  });
  it("serves cached-shell navigation fallback from this version only", async () => {
    const h = handler(); h.store(version).set(origin + "/", new Response("offline shell")); h.fetch.mockRejectedValue(new TypeError("offline"));
    expect(await (await h.request("/course", {}, "navigate").promise)!.text()).toBe("offline shell"); expect(h.cache.put).not.toHaveBeenCalled();
  });
  it("keeps network responses usable when cache storage is full", async () => {
    const h = handler(new Response("network bytes")); h.cache.put.mockRejectedValue(new DOMException("quota"));
    expect(await (await h.request("/atlases/art.png").promise)!.text()).toBe("network bytes");
  });
});
