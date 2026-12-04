import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { waitForLegacyBiomeFixture } from "./legacy-biome-fixture";
import { placeableArtInputHashes } from "./placeable-art-evidence";

const root = resolve(import.meta.dirname, "..");
const themes = ["parkland", "links", "desert"] as const;
const qualities = ["high", "medium", "low"] as const;
const seasons = ["spring", "summer", "autumn", "winter"] as const;

for (const theme of themes) test(`present approved placeables across tiers and seasons in ${theme}`, async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  const output = testInfo.outputPath("placeable-art");
  await mkdir(output, { recursive: true });
  const errors: string[] = [];
  const failedAssets: string[] = [];
  const captures: Array<Record<string, unknown>> = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", (response) => {
    if (response.status() >= 400 && /atlases|assets/.test(response.url())) {
      failedAssets.push(`${response.status()} ${response.url()}`);
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?m22Fixture=1&m22Theme=${theme}`);
  await waitForLegacyBiomeFixture(page, { theme, courseName: `M22 ${theme} Visual Release Club`, decorationCount: 11 });
  await page.waitForFunction(() => Boolean(window.__coursecraftPixiTest));
  const canvas = page.locator(".cc-pixi-stage canvas");
  await expect(canvas).toBeVisible();

  async function capture(label: string, quality: typeof qualities[number], season: typeof seasons[number], zoom: number) {
    await page.evaluate(({ quality, season, zoom }) => {
      window.__coursecraftTest!.setGraphicsQualityFixture(quality);
      window.__coursecraftTest!.setRendererSeasonFixture(season);
      window.__coursecraftPixiTest!.focusTileForTest(13, 32, zoom);
    }, { quality, season, zoom });
    await expect.poll(() => page.evaluate(({ quality, season, zoom }) => {
      const state = window.__coursecraftPixiTest!.rendererAtlasState();
      return state.rendered.quality === quality && state.rendered.season === season
        && Math.abs(state.camera.zoom - zoom) < 0.01;
    }, { quality, season, zoom }), { timeout: 90_000 }).toBe(true);
    const bytes = await canvas.screenshot();
    const filename = `${label}.png`;
    if (label === "low-50-spring" || label === "high-100-autumn" || label === "cvd-high-100-winter") {
      await writeFile(resolve(output, filename), bytes);
    }
    const state = await page.evaluate(() => ({
      atlas: window.__coursecraftPixiTest!.rendererAtlasState().rendered,
      colorVision: document.documentElement.dataset.colorVision,
      reducedMotion: document.documentElement.dataset.reducedMotion,
    }));
    captures.push({ label, quality, season, zoom,
      filename: ["low-50-spring", "high-100-autumn", "cvd-high-100-winter"].includes(label) ? filename : null,
      sha256: createHash("sha256").update(bytes).digest("hex"), state });
  }

  for (const quality of qualities) for (const zoom of [0.5, 1]) {
    await capture(`${quality}-${zoom * 100}-spring`, quality, "spring", zoom);
  }
  for (const season of seasons.slice(1)) await capture(`high-100-${season}`, "high", season, 1);

  await page.evaluate(() => {
    const key = "coursecraft_app_profile_v5";
    const profile = JSON.parse(localStorage.getItem(key) ?? "{}");
    profile.accessibility = { ...profile.accessibility, colorVision: "deuteranopia", reducedMotion: true };
    localStorage.setItem(key, JSON.stringify(profile));
  });
  await page.reload();
  await waitForLegacyBiomeFixture(page, { theme, courseName: `M22 ${theme} Visual Release Club`, decorationCount: 11 });
  await page.waitForFunction(() => Boolean(window.__coursecraftPixiTest));
  await expect(page.locator("html")).toHaveAttribute("data-color-vision", "deuteranopia");
  await expect(page.locator("html")).toHaveAttribute("data-reduced-motion", "true");
  await capture("cvd-high-100-winter", "high", "winter", 1);

  expect(errors).toEqual([]);
  expect(failedAssets).toEqual([]);
  await writeFile(resolve(output, "capture.json"), `${JSON.stringify({
    issues: ["ZK-1514", "ZK-1515", "ZK-1516", "ZK-1517"],
    inputs: await placeableArtInputHashes(root),
    theme, fixture: "M22 visual reference", viewport: { width: 1440, height: 900 },
    qualities, seasons, colorVision: "deuteranopia", reducedMotion: true,
    errors, failedAssets, captures,
  }, null, 2)}\n`);
});
