import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import test from "node:test";
import { chromium } from "playwright";

// Isolated launch documents exercise the real browser cache/navigation behavior
// without rebuilding dist or starting a second full PWA certification run.
const recovery = await readFile(process.env.LAUNCH_RECOVERY_SOURCE ?? new URL("../public/launch-recovery.js", import.meta.url), "utf8");
const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'";
const shell = (revision) => `<!doctype html><html><head><script async src="./launch-recovery.js"></script></head><body>
<div id="root"><div id="course-loading"><span role="status">Loading the course…</span>
<div class="retry"><a href="">Try again</a></div></div></div>
<script type="module" src="./assets/${revision}.js"></script>
<link rel="modulepreload" href="./assets/${revision}-other.js"></body></html>`;
const newModule = 'document.getElementById("root").innerHTML = "<button>Game ready</button>";';

async function fixture(browser, options, run) {
  const state = { navigations: [], documentChecks: 0, assetChecks: 0, ...options };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy", csp);
    if (url.pathname.endsWith("/launch-recovery.js")) {
      response.setHeader("Content-Type", "text/javascript");
      response.end(recovery);
    } else if (url.pathname.includes("/assets/")) {
      if (request.headers["sec-fetch-dest"] === "empty") state.assetChecks++;
      if (state.holdAsset && request.headers["sec-fetch-dest"] === "empty") await state.holdAsset;
      response.setHeader("Content-Type", "text/javascript");
      const missedRollout = state.rollout && state.navigations.length === 1 && request.headers["sec-fetch-dest"] !== "empty";
      if (state.rollout === "bad-mime" && !missedRollout) response.setHeader("Content-Type", "text/html");
      if (url.pathname.includes("/old") || state.newAssetsRetired || missedRollout) {
        response.statusCode = state.assetStatus ?? 404;
        response.end("");
      } else {
        response.end(newModule);
      }
    } else {
      const navigation = request.headers["sec-fetch-dest"] === "document";
      if (navigation) state.navigations.push(request.url);
      else state.documentChecks++;
      if (!navigation && state.documentOffline) { request.socket.destroy(); return; }
      const revision = navigation
        ? (!state.initialNew && (state.navigations.length === 1 || state.persistent) ? "old" : "new")
        : (state.unchanged ? "old" : "new");
      response.setHeader("Content-Type", "text/html");
      response.end(shell(revision));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const context = await browser.newContext({ serviceWorkers: "block" });
  if (state.storageDenied) await context.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", { get() { throw new Error("Denied"); } });
  });
  const page = await context.newPage();
  // Playwright's clock replaces Resource Timing with an empty timeline.
  // Exercise the initial response codes with the browser's real clock.
  if (!state.rollout) await page.clock.install();
  const target = `http://127.0.0.1:${server.address().port}/preview/course/?fixture=rollover&seed=17#saved-slot`;
  try {
    await page.goto(target);
    await page.evaluate(() => localStorage.setItem("saved-course", "unsaved-test-course"));
    await run({ page, state, target });
    assert.equal(await page.evaluate(() => localStorage.getItem("saved-course")), "unsaved-test-course");
  } finally {
    await context.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

const settle = async (page) => {
  // Advance only the launch threshold; allow real network requests to settle.
  await page.clock.fastForward(8100);
  await page.waitForTimeout(250);
};

test("pre-React rollout recovery", async (t) => {
  const executablePath = [process.env.CHROMIUM_PATH, "/opt/pw-browsers/chromium"].find((path) => path && existsSync(path));
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  try {
    await t.test("old document + retired module moves once to the new document, retaining scope/query/hash", async () => {
      await fixture(browser, {}, async ({ page, state, target }) => {
        await settle(page);
        await page.getByRole("button", { name: "Game ready" }).waitFor({ timeout: 4000 });
        await page.waitForLoadState("load");
        assert.equal(page.url(), target);
        assert.equal(state.navigations.length, 2);
        assert.equal(state.documentChecks, 1);
        assert.equal(await page.evaluate(() => sessionStorage.getItem(`coursecraft-launch-recovery:${location.pathname}`)), null,
          "a successful React takeover ends the failed-launch chain");
        await page.clock.fastForward(60000);
        await page.waitForTimeout(150);
        assert.equal(state.navigations.length, 2, "successful game must never reload again");
      });
    });
    await t.test("new document recovers once when its own initially missing files arrive", async () => {
      await fixture(browser, { initialNew: true, rollout: true }, async ({ page, state, target }) => {
        await page.getByRole("button", { name: "Game ready" }).waitFor({ timeout: 12000 });
        assert.equal(page.url(), target);
        assert.equal(state.navigations.length, 2);
        assert.equal(state.assetChecks, 2);
        assert.equal(await page.evaluate(() => sessionStorage.getItem(`coursecraft-launch-recovery:${location.pathname}`)), null);
      });
    });
    await t.test("a second changed document with retired modules also stops after one navigation", async () => {
      await fixture(browser, { newAssetsRetired: true, assetStatus: 410 }, async ({ page, state }) => {
        await settle(page);
        await page.waitForTimeout(150);
        await page.clock.fastForward(60000);
        await page.waitForTimeout(150);
        assert.equal(state.navigations.length, 2);
        assert.equal(state.documentChecks, 1);
        await page.getByRole("link", { name: "Try again" }).waitFor();
      });
    });
    await t.test("persistent propagation stops after one navigation and leaves manual retry", async () => {
      await fixture(browser, { persistent: true }, async ({ page, state }) => {
        await settle(page);
        await page.waitForFunction(() => sessionStorage.getItem(`coursecraft-launch-recovery:${location.pathname}`) === "1");
        await page.waitForTimeout(150);
        await page.clock.fastForward(60000);
        await page.waitForTimeout(250);
        assert.equal(state.navigations.length, 2);
        assert.equal(state.documentChecks, 1);
        await page.getByRole("link", { name: "Try again" }).waitFor();
        state.persistent = false;
        await page.getByRole("link", { name: "Try again" }).click();
        await page.getByRole("button", { name: "Game ready" }).waitFor();
        assert.equal(state.navigations.length, 3, "one explicit manual retry must cause one navigation");
      });
    });
    for (const [name, options] of [
      ["unchanged document", { unchanged: true }],
      ["initially missing files that return HTML", { initialNew: true, rollout: "bad-mime" }],
      ["a transient 503 on first load", { initialNew: true, rollout: true, assetStatus: 503 }],
      ["document network failure", { documentOffline: true }],
      ["transient server error", { assetStatus: 503 }],
      ["denied session storage", { storageDenied: true }],
    ]) {
      await t.test(`${name} keeps manual recovery without navigation loops`, async () => {
        await fixture(browser, options, async ({ page, state }) => {
          if (options.rollout) {
            await page.waitForTimeout(8500);
            assert.equal(state.assetChecks, 2);
          } else {
            await settle(page);
            await page.clock.fastForward(60000);
          }
          await page.waitForTimeout(150);
          assert.equal(state.navigations.length, 1);
          await page.getByRole("link", { name: "Try again" }).waitFor();
        });
      });
    }
    await t.test("offline launch does not probe or navigate", async () => {
      await fixture(browser, {}, async ({ page, state }) => {
        await page.context().setOffline(true);
        await settle(page);
        assert.equal(state.assetChecks, 0);
        assert.equal(state.navigations.length, 1);
      });
    });
    await t.test("a game that already started never probes or navigates", async () => {
      await fixture(browser, { initialNew: true }, async ({ page, state }) => {
        await page.getByRole("button", { name: "Game ready" }).waitFor();
        await page.clock.fastForward(60000);
        await page.waitForTimeout(150);
        assert.equal(state.assetChecks, 0);
        assert.equal(state.documentChecks, 0);
        assert.equal(state.navigations.length, 1);
      });
    });
    await t.test("recovery script arriving after mount clears a previous attempt without reloading", async () => {
      await fixture(browser, { initialNew: true }, async ({ page, state }) => {
        await page.getByRole("button", { name: "Game ready" }).waitFor();
        await page.evaluate(() => sessionStorage.setItem(`coursecraft-launch-recovery:${location.pathname}`, "1"));
        await page.addScriptTag({ url: "./launch-recovery.js" });
        assert.equal(await page.evaluate(() => sessionStorage.getItem(`coursecraft-launch-recovery:${location.pathname}`)), null);
        await settle(page);
        assert.equal(state.assetChecks, 0);
        assert.equal(state.navigations.length, 1);
      });
    });
    await t.test("React takeover during a check prevents automatic navigation", async () => {
      let release;
      const holdAsset = new Promise((resolve) => { release = resolve; });
      try {
        await fixture(browser, { holdAsset }, async ({ page, state }) => {
          await settle(page);
          assert.ok(state.assetChecks > 0, "asset check must actually be in flight");
          await page.evaluate(() => { document.getElementById("root").innerHTML = "<button>Unsaved game</button>"; });
          release();
          await page.clock.fastForward(60000);
          await page.waitForTimeout(150);
          assert.equal(state.navigations.length, 1);
          await page.getByRole("button", { name: "Unsaved game" }).waitFor();
        });
      } finally { release(); }
    });
    await t.test("manual retry racing the automatic probe navigates once", async () => {
      let release;
      const holdAsset = new Promise((resolve) => { release = resolve; });
      try {
        await fixture(browser, { holdAsset }, async ({ page, state }) => {
          await settle(page);
          assert.ok(state.assetChecks > 0);
          await page.getByRole("link", { name: "Try again" }).click();
          release();
          await page.getByRole("button", { name: "Game ready" }).waitFor();
          assert.equal(state.navigations.length, 2);
          assert.equal(state.documentChecks, 0, "manual intent cancels automatic recovery");
        });
      } finally { release(); }
    });
  } finally { await browser.close(); }
});
