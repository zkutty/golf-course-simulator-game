import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { createPwaPersistenceReport } from "./pwa-save-evidence.mjs";

const STRICT_CSP = "default-src 'self'; base-uri 'self'; connect-src 'self' https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://cloudflareinsights.com; font-src 'self' data:; frame-ancestors 'none'; img-src 'self' data: blob:; manifest-src 'self'; media-src 'self' blob:; object-src 'none'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:";

const port = Number(process.env.COURSECRAFT_PWA_PORT ?? 4175);
const basePath = process.env.COURSECRAFT_PWA_BASE ?? "/";
const trimmedBase = basePath.replace(/^\/+|\/+$/g, "");
const normalizedBase = trimmedBase ? `/${trimmedBase}/` : "/";
const baseURL = process.env.COURSECRAFT_PWA_URL ?? `http://127.0.0.1:${port}${normalizedBase}`;
const args = process.argv.slice(2);
const valueFor = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};
const outputArg = valueFor("--output");
const currentCommit = outputArg
  ? spawnSync("git", ["rev-parse", "HEAD"], { cwd: fileURLToPath(new URL("../", import.meta.url)), encoding: "utf8" }).stdout?.trim()
  : undefined;
const expectedCommit = valueFor("--expected-commit")
  ?? process.env.ZK682_EXPECTED_COMMIT
  ?? process.env.GITHUB_SHA
  ?? process.env.VITE_COMMIT_SHA
  ?? currentCommit;
if (args.some((arg) => arg.startsWith("--") && !["--output", "--expected-commit"].includes(arg))) {
  throw new Error(`Unknown argument: ${args.find((arg) => arg.startsWith("--") && !["--output", "--expected-commit"].includes(arg))}`);
}
if ((outputArg || expectedCommit) && !/^[0-9a-f]{40}$/.test(expectedCommit ?? "")) {
  throw new Error("PWA certification output requires --expected-commit with a full 40-character SHA");
}

async function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", ...options });
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`)));
  });
}

async function downloadBytes(download) {
  const stream = await download.createReadStream();
  if (!stream) throw new Error("Browser delivery did not expose a download stream.");
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function serializedCourseBytes(page) {
  return page.evaluate(() => {
    const course = JSON.parse(window.render_game_to_text?.() ?? "{}").course;
    // Presentation budget is transient render telemetry, not persisted course
    // state; retain every other field in this observable course-byte check.
    const { presentation: _presentation, ...surfaceCare } = course.surfaceCare ?? {};
    return JSON.stringify({ ...course, ...(course.surfaceCare ? { surfaceCare } : {}) });
  });
}

async function indexedDbSaveEvidence(page, slotId) {
  return page.evaluate(async (requestedSlotId) => {
    const requestResult = (request) => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
    });
    const open = indexedDB.open("coursecraft-saves", 1);
    const database = await requestResult(open);
    try {
      const transaction = database.transaction("kv", "readonly");
      const store = transaction.objectStore("kv");
      const manifestText = await requestResult(store.get("coursecraft_saves_manifest_v1"));
      if (typeof manifestText !== "string") throw new Error("IndexedDB save manifest is missing");
      const manifest = JSON.parse(manifestText);
      const slot = manifest.find((entry) => entry.id === requestedSlotId);
      if (!slot) throw new Error(`IndexedDB manifest has no ${requestedSlotId} slot`);
      if (typeof slot.storageKey !== "string") throw new Error(`${requestedSlotId} has no revisioned payload key`);
      const payloadText = await requestResult(store.get(slot.storageKey));
      if (typeof payloadText !== "string") throw new Error(`IndexedDB payload ${slot.storageKey} is missing`);
      const payload = JSON.parse(payloadText);
      const payloadBytes = new TextEncoder().encode(payloadText);
      const payloadDigest = await crypto.subtle.digest("SHA-256", payloadBytes);
      const payloadSha256 = Array.from(new Uint8Array(payloadDigest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const localStorageFallbackKeys = [];
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key === "coursecraft_saves_manifest_v1" || key?.startsWith("coursecraft_save_")) {
          localStorageFallbackKeys.push(key);
        }
      }
      return {
        driver: "indexeddb",
        database: database.name,
        objectStore: store.name,
        slotId: slot.id,
        storageKey: slot.storageKey,
        saveSchemaVersion: payload.schemaVersion,
        payloadBytes: payloadBytes.byteLength,
        payloadSha256,
        localStorageFallbackKeys: localStorageFallbackKeys.sort(),
      };
    } finally {
      database.close();
    }
  }, slotId);
}

let preview = null;
let serveStaleEntry = false;
if (!process.env.COURSECRAFT_PWA_URL) {
  // The production bundle keeps the normal service-worker behavior, while the
  // existing e2e-mode test seam supplies a deterministic complete course only
  // after an offline reload. No release source path is changed for this probe.
  const buildEnvironment = {
    ...process.env,
    VITE_BASE: normalizedBase,
    ...(expectedCommit ? { VITE_COMMIT_SHA: expectedCommit } : {}),
  };
  await run("npm", ["run", "build"], { env: buildEnvironment });
  await run("npx", ["vite", "build", "--mode", "e2e"], { env: buildEnvironment });
  await run(process.execPath, ["scripts/inject-sw-assets.mjs"], { env: { ...process.env, VITE_BASE: normalizedBase } });
  const dist = fileURLToPath(new URL("../dist", import.meta.url));
  const types = { ".css": "text/css", ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
  preview = createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, baseURL).pathname);
    if (!pathname.startsWith(normalizedBase)) { response.writeHead(404).end(); return; }
    const relative = pathname.slice(normalizedBase.length) || "index.html";
    // One real, browser-cacheable wrong-type response. Playwright routing
    // disables the HTTP cache, so this case must run on the preview server.
    if (serveStaleEntry && /^assets\/index-[^/]+\.js$/.test(relative)) {
      serveStaleEntry = false;
      response.writeHead(200, { "content-type": "text/html", "cache-control": "public, max-age=31536000, immutable" });
      response.end("<!doctype html><title>Stale entry</title>");
      return;
    }
    let file = join(dist, relative);
    try {
      if (!(await stat(file)).isFile()) file = join(dist, "index.html");
    } catch { file = join(dist, "index.html"); }
    const body = await readFile(file);
    response.writeHead(200, {
      "content-type": types[extname(file)] ?? "application/octet-stream",
      "cache-control": "no-cache",
      "content-security-policy": STRICT_CSP,
    });
    response.end(body);
  });
  await new Promise((resolve, reject) => { preview.once("error", reject); preview.listen(port, "127.0.0.1", resolve); });
}

// Match perf-smoke: prefer an explicitly provided or preinstalled Chromium so the
// gate runs in sandboxes whose browser build differs from the Playwright default.
const execCandidate = [
  process.env.CHROMIUM_PATH,
  "/opt/pw-browsers/chromium",
].find((candidate) => candidate && existsSync(candidate));
const browser = await chromium.launch({
  headless: true,
  ...(execCandidate ? { executablePath: execCandidate } : {}),
});
// A stalled module or entry stylesheet must not strand a new player on a
// blank document. Test the built HTML under the real CSP without a warm cache.
async function checkLaunchRecovery(browser, baseURL) {
  for (const resource of ["script", "stylesheet", "stale-entry"]) {
    const probe = await browser.newPage({ serviceWorkers: "block" });
    let release;
    const held = new Promise(resolve => { release = resolve; });
    let intercepted = false;
    const target = new URL("?launch-check=1", baseURL).href;
    try {
      if (resource === "stale-entry") serveStaleEntry = true;
      else await probe.route("**/assets/*", async route => {
        if (!intercepted && route.request().resourceType() === resource) {
          intercepted = true;
          if (resource === "stylesheet") return route.abort();
          await held;
        }
        await route.continue().catch(() => {}); // Retry cancels the held request.
      });
      await probe.goto(target, { waitUntil: "commit" });
      const loading = probe.locator("#course-loading");
      const retry = loading.getByRole("link", { name: "Try again" });
      await loading.waitFor({ timeout: 4_000 });
      if (await retry.isVisible()) throw new Error("Launch retry appeared before the slow-load threshold");
      if (resource === "stylesheet") {
        await loading.getByText("The course couldn’t finish loading.").waitFor({ timeout: 4_000 });
      }
      await retry.waitFor({ timeout: 12_000 });
      if (resource === "stale-entry" ? serveStaleEntry : !intercepted) throw new Error("Missing launch test request: " + resource);
      await retry.click();
      release();
      await probe.getByRole("button", { name: "Quick Start", exact: true }).first().waitFor({ timeout: 15_000 });
      if (probe.url() !== target || await loading.count()) throw new Error("Retry did not restore the original launch");
    } finally {
      release();
      await probe.close();
    }
  }
}

const context = await browser.newContext();
// Keep this fresh smoke profile deterministic without deleting storage later:
// no tutorial completion autosave and no time-based autosave during the run.
await context.addInitScript(() => localStorage.setItem("coursecraft_app_profile_v5", JSON.stringify({
  version: 5,
  tutorialOffered: true,
  tutorialCompleted: true,
  gameplay: { autosaveCadence: "off" },
})));
const page = await context.newPage();
const pageErrors = [];
const externalRequestLedger = [];
let persistenceReport = null;
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("request", (request) => {
  const url = request.url();
  if (url.startsWith("data:") || url.startsWith("blob:")) return;
  try {
    if (new URL(url).origin !== new URL(baseURL).origin) externalRequestLedger.push({ method: request.method(), url });
  } catch {
    externalRequestLedger.push({ method: request.method(), url });
  }
});
try {
  if (preview) await checkLaunchRecovery(browser, baseURL);
  await page.goto(baseURL, { waitUntil: "domcontentloaded" });
  await page.evaluate(async () => { await Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(() => reject(new Error("service-worker ready timeout")), 15_000))]); });
  await page.reload({ waitUntil: "domcontentloaded" });
  const registration = await page.evaluate(async () => {
    const active = await navigator.serviceWorker.ready;
    return { controlled: Boolean(navigator.serviceWorker.controller), scope: active.scope, scriptURL: active.active?.scriptURL ?? "" };
  });
  if (!registration.controlled) throw new Error("Service worker did not control the app after reload");
  if (!registration.scope.endsWith(normalizedBase)) throw new Error(`Service-worker scope ${registration.scope} does not match ${normalizedBase}`);
  if (!registration.scriptURL.endsWith(`${normalizedBase}sw.js`)) throw new Error(`Service worker loaded from wrong path: ${registration.scriptURL}`);

  const cachedVisionAssets = () => page.evaluate(async () => {
    const keys = (await caches.keys()).filter((key) => key.startsWith("coursecraft-"));
    const requests = (await Promise.all(keys.map(async (key) => (await caches.open(key)).keys()))).flat();
    return requests.map((request) => request.url).filter((url) => url.includes("/vision/"));
  });
  if ((await cachedVisionAssets()).length) throw new Error("Vision media was precached before the Vision page was opened");

  // Reproduce the ZK-756 report: an older build cached screenshot artwork at
  // the stable, unversioned path. The current page must request its build-
  // revision URL instead of allowing that legacy response to win cache-first.
  await page.evaluate(async () => {
    const cacheKey = (await caches.keys()).find((key) => key.startsWith("coursecraft-"));
    if (!cacheKey) throw new Error("CourseCraft cache was not created");
    const cache = await caches.open(cacheKey);
    const staleArtwork = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    await cache.put(new URL("vision/parkland.jpg", location.href), new Response(staleArtwork, {
      headers: { "content-type": "image/jpeg", "x-coursecraft-fixture": "stale-vision-art" },
    }));
  });

  await page.goto(new URL("?view=vision", baseURL).href, { waitUntil: "domcontentloaded" });
  await page.getByTestId("vision-page").waitFor({ state: "visible" });
  await page.locator("#vision-biomes").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const parklandSource = await page.locator('[data-biome-id="parkland"] img').evaluate((image) => {
    if (!(image instanceof HTMLImageElement)) throw new Error("Parkland artwork is not an image");
    const source = new URL(image.currentSrc);
    return { revision: source.searchParams.get("v"), width: image.naturalWidth };
  });
  if (!parklandSource.revision || parklandSource.width < 768) {
    throw new Error(`Versioned Parkland artwork bypass failed: ${JSON.stringify(parklandSource)}`);
  }
  const viewedVisionAssets = await cachedVisionAssets();
  if (!viewedVisionAssets.some((url) => new URL(url).pathname.endsWith("/vision/coursecraft-world.jpg"))) {
    throw new Error("The viewed Vision hero was not stored in the runtime cache");
  }
  if (!viewedVisionAssets.some((url) => new URL(url).pathname.includes("/vision/parkland") && new URL(url).searchParams.has("v"))) {
    throw new Error("A viewed core Vision gallery image was not stored in the runtime cache");
  }

  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    const response = await fetch(link.href);
    return { url: response.url, body: await response.json() };
  });
  if (!manifest.url.includes(`${normalizedBase}manifest.webmanifest`)) throw new Error(`Manifest loaded from wrong path: ${manifest.url}`);
  if (manifest.body.start_url !== "./" || manifest.body.scope !== "./") throw new Error("Manifest is not deploy-subpath relative");

  await page.goto(baseURL, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Quick Start" }).click();
  const tutorial = page.getByRole("dialog", { name: "First-launch tutorial" });
  if (await tutorial.count()) await tutorial.getByRole("button", { name: "Skip tutorial" }).click();
  const courseCanvas = page.locator(".cc-pixi-stage canvas");
  await courseCanvas.waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForFunction(() => Boolean(
    window.__coursecraftPixiTest?.rendererAtlasState().pathMaterialCrossSection.commit,
  ), undefined, { timeout: 15_000 });
  const runtimeBuildCommit = await page.evaluate(() => (
    window.__coursecraftPixiTest?.rendererAtlasState().pathMaterialCrossSection.commit ?? null
  ));
  if (expectedCommit && runtimeBuildCommit !== expectedCommit) {
    throw new Error(`PWA runtime build commit ${String(runtimeBuildCommit)} does not match expected candidate ${expectedCommit}`);
  }
  const pixels = PNG.sync.read(await courseCanvas.screenshot());
  const colors = new Set();
  const pixelStride = Math.max(1, Math.floor((pixels.width * pixels.height) / 20_000));
  for (let pixel = 0; pixel < pixels.width * pixels.height; pixel += pixelStride) {
    const offset = pixel * 4;
    colors.add(`${pixels.data[offset]},${pixels.data[offset + 1]},${pixels.data[offset + 2]},${pixels.data[offset + 3]}`);
    if (colors.size >= 16) break;
  }
  if (colors.size < 16) throw new Error(`Course canvas did not contain a rendered scene (${colors.size} sampled colors)`);
  // Warm the review surface while online so the deployed worker must retain
  // its actual lazy UI chunk for the later offline export.
  await page.getByTestId("open-architecture-review").click();
  await page.getByTestId("architecture-review").getByRole("button", { name: "Close" }).click();
  if (pageErrors.length) throw new Error(`Gameplay emitted page errors: ${pageErrors.join(" | ")}`);
  const hudChunkUrls = await page.evaluate(() => performance.getEntriesByType("resource")
    .map((entry) => entry.name)
    .filter((url) => /\/assets\/HUD-[^/]+\.js(?:\?|$)/.test(url)));
  if (hudChunkUrls.length !== 1) throw new Error(`Expected one deferred HUD chunk, saw ${JSON.stringify(hudChunkUrls)}`);
  const loadedBiomeAssets = await page.evaluate(() => performance.getEntriesByType("resource")
    .map((entry) => entry.name)
    .filter((url) => url.includes("/atlases/biomes/")));
  if (!loadedBiomeAssets.some((url) => url.includes("parkland"))) {
    throw new Error("Selected Parkland biome bundle was not loaded");
  }
  if (loadedBiomeAssets.some((url) => url.includes("terrain-links") || url.includes("field-links") || url.includes("terrain-desert") || url.includes("field-desert"))) {
    throw new Error("Unselected biome assets were downloaded during Parkland startup");
  }
  const parklandTerrainProof = await page.evaluate(async () => {
    const manifestResponse = await fetch("atlases/biomes/manifest.json", { cache: "no-cache" });
    const biomeManifest = await manifestResponse.json();
    const terrainBundle = biomeManifest.biomes.parkland.high.base.terrain;
    const terrainResponse = await fetch(`atlases/biomes/${terrainBundle.json}`);
    const terrainAtlas = await terrainResponse.json();
    const frame = terrainAtlas.frames.parkland_fairway_base_0;
    return {
      mode: biomeManifest.assetContracts?.parklandTerrain?.mode,
      source: biomeManifest.assetContracts?.parklandTerrain?.source,
      sourceManifestSha256: biomeManifest.assetContracts?.parklandTerrain?.sourceManifestSha256,
      frameSetSha256: biomeManifest.assetContracts?.parklandTerrain?.frameSetSha256,
      atlasScale: terrainAtlas.meta.scale,
      width: frame?.sourceSize?.w,
      height: frame?.sourceSize?.h,
      image: terrainBundle.image,
    };
  });
  if (parklandTerrainProof.mode !== "production-4x"
    || parklandTerrainProof.source !== "src/assets/terrain/parkland-4x"
    || parklandTerrainProof.atlasScale !== "4"
    || parklandTerrainProof.width !== 256
    || parklandTerrainProof.height !== 128
    || !/^[a-f0-9]{64}$/.test(parklandTerrainProof.sourceManifestSha256 ?? "")
    || !/^[a-f0-9]{64}$/.test(parklandTerrainProof.frameSetSha256 ?? "")
    || !/^terrain-parkland-high\.[a-f0-9]{12}\.png$/.test(parklandTerrainProof.image ?? "")) {
    throw new Error(`Parkland runtime did not adopt the content-hashed 4x atlas: ${JSON.stringify(parklandTerrainProof)}`);
  }
  const cachedBiomeAssets = await page.evaluate(async () => {
    const keys = (await caches.keys()).filter((key) => key.startsWith("coursecraft-"));
    const requests = (await Promise.all(keys.map(async (key) => (await caches.open(key)).keys()))).flat();
    return requests.map((request) => request.url).filter((url) => url.includes("/atlases/biomes/"));
  });
  if (!cachedBiomeAssets.some((url) => url.endsWith("/atlases/biomes/manifest.json"))) {
    throw new Error("Stable biome manifest was not available in the PWA cache");
  }
  if (cachedBiomeAssets.some((url) => url.includes("terrain-links") || url.includes("field-links") || url.includes("terrain-desert") || url.includes("field-desert"))) {
    throw new Error("Runtime cache leaked an unselected biome bundle");
  }
  for (const loaded of loadedBiomeAssets) {
    if (!cachedBiomeAssets.includes(loaded)) {
      throw new Error(`Loaded biome asset was not isolated in the runtime cache: ${loaded}`);
    }
  }
  await page.waitForFunction(async (urls) => {
    const matches = await Promise.all(urls.map((url) => caches.match(url, { ignoreVary: true })));
    return matches.every(Boolean);
  }, hudChunkUrls, { timeout: 15_000 });

  // Exercise the production quick-save route while paused so the canonical
  // identity cannot advance between observation and the durable write. This
  // is the actual game repository, not the independent localStorage sentinel
  // retained below for shell continuity evidence.
  const courseBox = await courseCanvas.boundingBox();
  if (!courseBox) throw new Error("Course canvas has no bounds for the quick-save persistence probe");
  await page.mouse.click(courseBox.x + courseBox.width / 2, courseBox.y + courseBox.height / 2);
  await page.keyboard.press("Space");
  await page.waitForFunction(() => window.__coursecraftTest?.state().speed === "paused", undefined, { timeout: 10_000 });
  const offlineSaveBefore = await page.evaluate(() => window.__coursecraftTest?.state());
  if (!offlineSaveBefore) throw new Error("Game-state identity was unavailable before the PWA quick save");
  const priorAnnouncementSequence = await page.locator('.sr-only[role="status"]').getAttribute("data-announcement-sequence");
  await page.keyboard.press("Control+KeyS");
  await page.waitForFunction((priorSequence) => {
    const status = document.querySelector('.sr-only[role="status"]');
    return status?.textContent?.includes("Quick save complete")
      && status.getAttribute("data-announcement-sequence") !== priorSequence;
  }, priorAnnouncementSequence, { timeout: 15_000 });
  const indexedDbSave = await indexedDbSaveEvidence(page, "quick-save");
  const afterSaveHash = await page.evaluate(() => window.__coursecraftTest?.state().courseHash);
  if (afterSaveHash !== offlineSaveBefore.courseHash) throw new Error("Paused game identity changed while committing the PWA quick save");

  await page.evaluate(() => localStorage.setItem("coursecraft_pwa_probe", "offline-save"));
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  if (!(await page.title()).startsWith("CourseCraft")) throw new Error("Offline shell did not load");
  const offlineController = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
  if (!offlineController) throw new Error("Service worker no longer controlled the page after the offline reload");
  const saved = await page.evaluate(() => localStorage.getItem("coursecraft_pwa_probe"));
  if (saved !== "offline-save") throw new Error("Offline local save probe was lost");
  const offlineIndexedDbSave = await indexedDbSaveEvidence(page, "quick-save");
  await page.getByRole("button", { name: "Load Game" }).click();
  const quickSaveSlot = page.getByTestId("save-slot-quick-save");
  await quickSaveSlot.waitFor({ state: "visible", timeout: 15_000 });
  await quickSaveSlot.getByRole("button", { name: "Load", exact: true }).click();
  await page.waitForFunction(() => window.__coursecraftTest?.state().screen === "game", undefined, { timeout: 30_000 });
  await page.waitForFunction((expectedHash) => window.__coursecraftTest?.state().courseHash === expectedHash, offlineSaveBefore.courseHash, { timeout: 30_000 });
  const offlineSaveAfter = await page.evaluate(() => window.__coursecraftTest?.state());
  if (!offlineSaveAfter) throw new Error("Game-state identity was unavailable after the offline PWA load");
  const certificationCommit = expectedCommit ?? runtimeBuildCommit;
  if (outputArg && !/^[0-9a-f]{40}$/.test(certificationCommit ?? "")) {
    throw new Error("PWA evidence cannot be written without a full runtime candidate SHA");
  }
  persistenceReport = certificationCommit ? createPwaPersistenceReport({
    candidateCommit: certificationCommit,
    capturedAt: new Date().toISOString(),
    command: "npm run test:pwa:certification",
    environment: {
      baseUrl: baseURL,
      browser: "chromium",
      browserVersion: browser.version(),
      buildCommit: runtimeBuildCommit,
    },
    before: offlineSaveBefore,
    storedBefore: indexedDbSave,
    storedAfter: offlineIndexedDbSave,
    after: offlineSaveAfter,
  }) : null;
  await courseCanvas.waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForFunction(() => typeof window.__coursecraftTest?.setPropertyFixture === "function", undefined, { timeout: 15_000 });
  await page.evaluate(() => window.__coursecraftTest.setPropertyFixture());
  const offlineCourseBefore = await serializedCourseBytes(page);
  await page.getByTestId("open-architecture-review").focus();
  await page.keyboard.press("Enter");
  const offlineReview = page.getByTestId("architecture-review");
  const offlineIllustration = offlineReview.getByTestId("architecture-create-hole-illustration");
  await offlineIllustration.focus();
  await page.keyboard.press("Enter");
  const offlineIllustrationPreview = offlineReview.getByTestId("hole-illustration-preview");
  await offlineIllustrationPreview.waitFor({ state: "visible" });
  const offlineSvgDownload = page.waitForEvent("download");
  const offlineSvgButton = offlineIllustrationPreview.getByRole("button", { name: "Download single SVG" });
  await offlineSvgButton.focus();
  await page.keyboard.press("Enter");
  const offlineSvgBytes = await downloadBytes(await offlineSvgDownload);
  const offlineSvg = offlineSvgBytes.toString("utf8");
  const offlineSvgRoot = /^<svg\s+([^>]+)>/.exec(offlineSvg);
  if (!offlineSvgRoot
    || !offlineSvgRoot[1].includes('width="3840"')
    || !offlineSvgRoot[1].includes('height="2560"')
    || !offlineSvgRoot[1].includes('viewBox="0 0 960 640"')
    || !offlineSvg.includes('<metadata id="coursecraft-export">')) {
    throw new Error("Offline SVG delivery did not have a 3840 × 2560 single-export root and metadata.");
  }
  const offlinePng = page.waitForEvent("download");
  const offlinePngButton = offlineIllustrationPreview.getByRole("button", { name: "Download single PNG" });
  await offlinePngButton.focus();
  await page.keyboard.press("Enter");
  const offlinePngBytes = await downloadBytes(await offlinePng);
  if (!offlinePngBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    || offlinePngBytes.readUInt32BE(16) !== 3840 || offlinePngBytes.readUInt32BE(20) !== 2560
    || !offlinePngBytes.includes(Buffer.from("tEXtCourseCraft\0"))) {
    throw new Error("Offline PNG delivery was not a truthful metadata-bearing 3840 × 2560 export.");
  }
  const offlineBundleResponses = await page.evaluate(async (urls) => Promise.all(
    urls.map(async (url) => {
      try {
        const response = await fetch(url);
        return response.ok;
      } catch {
        return false;
      }
    }),
  ), loadedBiomeAssets);
  if (offlineBundleResponses.some((ok) => !ok)) {
    throw new Error("Previously loaded biome assets were not available offline");
  }
  const offlineHudResponses = await page.evaluate(async (urls) => Promise.all(urls.map(async (url) => {
    const cached = await caches.match(url, { ignoreVary: true });
    try {
      return { url, cached: Boolean(cached), responseOk: (await fetch(url)).ok };
    } catch {
      return { url, cached: Boolean(cached), responseOk: false };
    }
  })), hudChunkUrls);
  if (offlineHudResponses.some(({ responseOk }) => !responseOk)) {
    const cacheSnapshot = await page.evaluate(async () => Promise.all((await caches.keys()).map(async (key) => {
      const urls = (await (await caches.open(key)).keys()).map((request) => request.url);
      return { key, count: urls.length, hud: urls.filter((url) => url.includes("/assets/HUD-")) };
    })));
    throw new Error(`Deferred HUD chunk was not available after an offline reload: ${JSON.stringify({ offlineHudResponses, cacheSnapshot })}`);
  }
  const offlineHud = page.locator(".cc-hud");
  if (!(await offlineHud.isVisible())) {
    const offlineQuickStart = page.getByRole("button", { name: "Quick Start" });
    try {
      await Promise.any([
        offlineHud.waitFor({ state: "visible", timeout: 15_000 }),
        offlineQuickStart.waitFor({ state: "visible", timeout: 15_000 }),
      ]);
    } catch (error) {
      const body = (await page.locator("body").innerText()).slice(0, 1_000);
      throw new Error(`Offline reload reached neither title nor HUD: ${String(error)}; page errors: ${pageErrors.join(" | ") || "none"}; body: ${body}`);
    }
    if (await offlineQuickStart.isVisible()) {
      await offlineQuickStart.click();
      const offlineTutorial = page.getByRole("dialog", { name: "First-launch tutorial" });
      if (await offlineTutorial.count()) await offlineTutorial.getByRole("button", { name: "Skip tutorial" }).click();
    }
  }
  try {
    await offlineHud.waitFor({ state: "visible", timeout: 15_000 });
  } catch (error) {
    const body = (await page.locator("body").innerText()).slice(0, 1_000);
    throw new Error(`Deferred HUD did not mount during offline Quick Start: ${String(error)}; page errors: ${pageErrors.join(" | ") || "none"}; body: ${body}`);
  }
  const offlineCourseAfter = await serializedCourseBytes(page);
  if (offlineCourseAfter !== offlineCourseBefore) throw new Error("Offline illustration delivery changed serialized course bytes.");
  if (externalRequestLedger.length) throw new Error(`PWA made external requests: ${JSON.stringify(externalRequestLedger)}`);
  if (pageErrors.length) throw new Error(`Offline illustration export emitted page errors: ${pageErrors.join(" | ")}`);
  if (outputArg) {
    const outputPath = resolve(outputArg);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, `${JSON.stringify(persistenceReport, null, 2)}\n`, "utf8");
  }
  console.log(`[pwa-smoke] IndexedDB game-save evidence: ${JSON.stringify(persistenceReport?.evidence ?? { passed: true })}`);
  console.log(`PWA smoke passed at ${baseURL}: strict-CSP gameplay render, Vision cache-on-demand, selected-biome cache isolation, scoped install, external-request ledger empty, service-worker-controlled offline reload, exact IndexedDB game-save survival, course-byte-preserving keyboard illustration SVG/PNG delivery, deferred HUD, and localStorage shell continuity`);
} finally {
  await browser.close();
  preview?.close?.();
}
