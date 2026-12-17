// Independent of the module graph. Recover only while this document's loading
// fallback still owns the root; a running game must never be reloaded here.
(() => {
  const attemptKey = `coursecraft-launch-recovery:${location.pathname}`;
  let manualRetry = false;
  let navigating = false;
  const entriesIn = (doc) => Array.from(doc.querySelectorAll('script[type=module][src], link[rel=modulepreload], link[rel=stylesheet]'))
    .map((entry) => new URL(entry.getAttribute("src") || entry.getAttribute("href"), location.href))
    .filter((url) => url.origin === location.origin && /\/assets\/[^/]+\.(js|css)$/.test(url.pathname))
    .map((url) => url.href);

  async function recoverRetiredLaunch() {
    const loading = document.querySelector("#course-loading");
    const canRecover = () => loading?.isConnected && !manualRetry && !navigating;
    if (!canRecover() || !navigator.onLine) return;
    // Fail closed if session storage is denied: without a cross-navigation
    // guard a propagation delay could strand the tab in a reload loop.
    try { if (sessionStorage.getItem(attemptKey)) return; } catch { return; }
    const entries = [...new Set(entriesIn(document))];
    if (!entries.length) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      // The new HTML can reach an edge before its own assets. Only a recorded
      // missing entry followed by a complete, correctly typed set justifies a
      // same-document retry. Browsers without responseStatus stay manual.
      const initiallyMissing = entries.some((url) => performance.getEntriesByName(url, "resource")
        .some((entry) => entry.responseStatus === 404 || entry.responseStatus === 410));
      const probes = await Promise.all(entries.map(async (url) => {
        // no-store bypasses both the browser cache and our offline SW fallback.
        // A connection failure or a transient 5xx is not evidence of retirement.
        const response = await fetch(url, { cache: "no-store", redirect: "error", signal: controller.signal });
        await response.body?.cancel();
        const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        return {
          retired: response.status === 404 || response.status === 410,
          ready: response.status === 200 && (new URL(url).pathname.endsWith(".css")
            ? mime === "text/css" : mime === "text/javascript" || mime === "application/javascript"),
        };
      }));
      if (!canRecover()) return;
      if (probes.some((probe) => probe.retired)) {
        const response = await fetch(location.href, { cache: "no-store", redirect: "error", signal: controller.signal });
        if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) return;
        const latest = new DOMParser().parseFromString(await response.text(), "text/html");
        const latestEntries = new Set(entriesIn(latest));
        if (!latest.querySelector("#course-loading") || !latestEntries.size
          || !entries.some((url, index) => probes[index].retired && !latestEntries.has(url))) return;
      } else if (!initiallyMissing || !probes.every((probe) => probe.ready)) return;
      if (!canRecover() || !navigator.onLine) return;
      sessionStorage.setItem(attemptKey, "1");
      if (sessionStorage.getItem(attemptKey) !== "1") return;
      navigating = true;
      // Reload retains the exact scope, query, and fragment. If propagation
      // still returns the old document, the session guard leaves manual retry.
      location.reload();
    } catch {
      // Offline, denied storage, or inconclusive responses leave the link usable.
    } finally {
      clearTimeout(timer);
    }
  }

  function clearAttempt() {
    try { sessionStorage.removeItem(attemptKey); } catch { /* Storage may be denied. */ }
  }

  function watchLaunch() {
    const loading = document.querySelector("#course-loading");
    // The async recovery script can run after the entry module mounts, or
    // DOMContentLoaded may fire after React already replaced the fallback.
    if (!loading) {
      if (document.getElementById("root")?.firstElementChild) clearAttempt();
      return;
    }
    const timer = setTimeout(recoverRetiredLaunch, 8000);
    const observer = new MutationObserver(() => {
      if (loading.isConnected) return;
      clearTimeout(timer);
      observer.disconnect();
      // A successful React commit ends this failed-launch chain. Save data in
      // localStorage, IndexedDB, and all offline caches remain untouched.
      clearAttempt();
    });
    observer.observe(document.getElementById("root"), { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watchLaunch, { once: true });
  else watchLaunch();

  document.addEventListener("click", async (event) => {
    const link = event.target.closest?.("#course-loading .retry a");
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.getAttribute("aria-disabled") === "true" || navigating) return;
    manualRetry = true;
    link.setAttribute("aria-disabled", "true");
    const status = document.querySelector("#course-loading [role=status]");
    if (status) status.textContent = "Checking game files…";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      await Promise.all([...new Set(entriesIn(document))].map(async (url) => {
        // Finish each transfer so the HTTP cache has replaced stale bytes
        // before reloading. No save data or other cached releases are cleared.
        const response = await fetch(url, { cache: "reload", redirect: "error", signal: controller.signal });
        await response.arrayBuffer();
      }));
    } catch {
      // A missing connection must still allow a normal offline navigation.
    } finally {
      clearTimeout(timer);
      if (link.isConnected && !navigating) {
        navigating = true;
        location.reload();
      }
    }
  });
})();
