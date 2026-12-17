// Independent of the module graph. A previous deployment could return the
// HTML shell at an immutable bundle URL, which survives ordinary navigation.
document.addEventListener("click", async (event) => {
  const link = event.target.closest?.("#course-loading .retry a");
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (link.getAttribute("aria-disabled") === "true") return;
  link.setAttribute("aria-disabled", "true");
  const status = document.querySelector("#course-loading [role=status]");
  status.textContent = "Checking game files…";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const entries = document.querySelectorAll('script[type=module][src], link[rel=modulepreload], link[rel=stylesheet]');
    await Promise.all(Array.from(entries, async (entry) => {
      const url = new URL(entry.src || entry.href);
      if (url.origin !== location.origin || !/\/assets\/[^/]+\.(js|css)$/.test(url.pathname)) return;
      // Finish each transfer so the HTTP cache has replaced the stale bytes
      // before reloading. No save data or other cached releases are cleared.
      const response = await fetch(url, { cache: "reload", redirect: "error", signal: controller.signal });
      await response.arrayBuffer();
    }));
  } catch {
    // A missing connection must still allow a normal offline navigation.
  } finally {
    clearTimeout(timer);
    if (link.isConnected) location.reload();
  }
});
