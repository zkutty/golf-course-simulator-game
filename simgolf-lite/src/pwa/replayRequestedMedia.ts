/** Recover requests made while a first-visit worker was still installing. */
export function replayRequestedMedia(): () => void {
  const workers = navigator.serviceWorker;
  const scope = new URL(import.meta.env.BASE_URL, location.href);
  const sent = new Set<string>();
  const requested = new Map<string, number>();
  let claimedAt: number | undefined;
  const replay = (entries: PerformanceEntry[]) => {
    for (const entry of entries) {
      if ((claimedAt !== undefined && entry.startTime > claimedAt) || sent.has(entry.name)) continue;
      const url = new URL(entry.name, scope);
      if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) continue;
      const path = url.pathname.slice(scope.pathname.length);
      if (!/^(audio|atlases|vision)\//.test(path)) continue;
      if (url.search && !(path.startsWith("vision/") && /^\?v=(?:[a-f0-9]{12}|local)$/.test(url.search))) continue;
      requested.set(url.href, entry.startTime);
    }
    const controller = workers.controller;
    if (!controller) return;
    claimedAt ??= performance.now();
    const urls: string[] = [];
    for (const [url, startTime] of requested) {
      if (startTime <= claimedAt && !sent.has(url)) {
        sent.add(url);
        urls.push(url);
      }
    }
    requested.clear();
    if (urls.length) controller.postMessage({ type: "CACHE_REQUESTED_MEDIA", urls });
  };
  // Entries for pre-claim requests may finish after controllerchange. Observe
  // completions as well as the existing buffer, without replaying later loads.
  const observer = typeof PerformanceObserver === "undefined" ? undefined : new PerformanceObserver((list) => replay(list.getEntries()));
  observer?.observe({ type: "resource", buffered: true });
  const onController = () => replay(performance.getEntriesByType("resource"));
  workers.addEventListener("controllerchange", onController);
  onController();
  return () => {
    observer?.disconnect();
    workers.removeEventListener("controllerchange", onController);
  };
}
