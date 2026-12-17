import { afterEach, describe, expect, it, vi } from "vitest";
import { replayRequestedMedia } from "./replayRequestedMedia";

const origin = "https://coursecraft.test";
const entry = (path: string, startTime = 1) => ({ name: new URL(path, origin).href, startTime }) as PerformanceEntry;
function browser(controlled = false) {
  const listeners = new Map<string, () => void>();
  const controller = { postMessage: vi.fn() };
  const workers = { controller: controlled ? controller : null, addEventListener: vi.fn((type: string, fn: () => void) => listeners.set(type, fn)), removeEventListener: vi.fn((type: string) => listeners.delete(type)) };
  let observerCallback!: (list: { getEntries(): PerformanceEntry[] }) => void;
  const observer = { observe: vi.fn(), disconnect: vi.fn() };
  class Observer {
    constructor(callback: typeof observerCallback) { observerCallback = callback; }
    observe = observer.observe;
    disconnect = observer.disconnect;
  }
  const entries: PerformanceEntry[] = [];
  vi.stubGlobal("navigator", { serviceWorker: workers });
  vi.stubGlobal("location", { href: origin + "/" });
  vi.stubGlobal("performance", { now: () => 100, getEntriesByType: vi.fn(() => entries) });
  vi.stubGlobal("PerformanceObserver", Observer);
  return { workers, controller, entries, observer, listeners, complete: (values: PerformanceEntry[]) => observerCallback({ getEntries: () => values }), claim: () => { workers.controller = controller; listeners.get("controllerchange")!(); } };
}
afterEach(() => vi.unstubAllGlobals());

describe("first-visit media request replay", () => {
  it("retains observed pre-claim resources even if the resource buffer is replaced", () => {
    const b = browser(); const stop = replayRequestedMedia();
    b.complete([entry("/atlases/parkland.png"), entry("/audio/played.mp3")]);
    expect(b.controller.postMessage).not.toHaveBeenCalled();
    b.claim();
    expect(b.controller.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "CACHE_REQUESTED_MEDIA", urls: [origin + "/atlases/parkland.png", origin + "/audio/played.mp3"] });
    stop(); expect(b.observer.disconnect).toHaveBeenCalledTimes(1); expect(b.listeners.has("controllerchange")).toBe(false);
  });
  it("replays completed and still-in-flight pre-claim resources once, excluding later demands", () => {
    const b = browser(); b.entries.push(entry("/atlases/core.json")); replayRequestedMedia(); b.claim();
    b.complete([entry("/atlases/core.json"), entry("/vision/requested.webp", 80), entry("/audio/later.mp3", 101)]);
    expect(b.controller.postMessage.mock.calls).toEqual([
      [{ type: "CACHE_REQUESTED_MEDIA", urls: [origin + "/atlases/core.json"] }],
      [{ type: "CACHE_REQUESTED_MEDIA", urls: [origin + "/vision/requested.webp"] }],
    ]);
    expect(b.observer.observe).toHaveBeenCalledWith({ type: "resource", buffered: true });
  });
  it("filters API, private, cross-origin and query-bearing resources", () => {
    const b = browser(true);
    b.entries.push(entry("/api/private"), entry("/private/account"), entry("https://other.test/audio/private.mp3"), entry("/audio/track.mp3?token=secret"), entry("/assets/ui.js"), entry("/atlases/selected.png"));
    replayRequestedMedia();
    expect(b.controller.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "CACHE_REQUESTED_MEDIA", urls: [origin + "/atlases/selected.png"] });
  });
  it("replays versioned Vision art without permitting extra parameters", () => {
    const b = browser(true);
    const art = "/vision/parkland.jpg?v=123456abc789";
    b.entries.push(entry(art), entry(art + "&token=private"), entry("/audio/track.mp3?v=123456abc789"));
    replayRequestedMedia();
    expect(b.controller.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "CACHE_REQUESTED_MEDIA", urls: [origin + art] });
  });
  it("does not request any media that the page has not requested", () => {
    const b = browser(true); replayRequestedMedia(); b.complete([]);
    expect(b.controller.postMessage).not.toHaveBeenCalled();
  });
  it("still replays the existing buffer when PerformanceObserver is unavailable", () => {
    const b = browser(true); b.entries.push(entry("/audio/played.mp3")); vi.stubGlobal("PerformanceObserver", undefined);
    const stop = replayRequestedMedia(); expect(b.controller.postMessage).toHaveBeenCalledTimes(1); expect(stop).not.toThrow();
  });
});
