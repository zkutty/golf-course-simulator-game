import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { waitForLegacyBiomeFixture } from "./legacy-biome-fixture";
import { placeableArtInputHashes } from "./placeable-art-evidence";

const root = resolve(import.meta.dirname, "..");
const themes = ["parkland", "links", "desert"] as const;

for (const theme of themes) test(`dense placeable scene renders in ${theme}`, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const output = testInfo.outputPath("placeable-art");
  await mkdir(output, { recursive: true });
  const errors: string[] = [];
  const failedAssets: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (entry) => { if (entry.type() === "error") errors.push(entry.text()); });
  page.on("response", (response) => {
    if (response.status() >= 400 && /atlases|assets/.test(response.url())) {
      failedAssets.push(`${response.status()} ${response.url()}`);
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?perfFixture=1&perfTheme=${theme}`);
  await waitForLegacyBiomeFixture(page, {
    theme, courseName: "M12 Render Performance Club", minimumObstacleCount: 500,
  });
  const course = await page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? "{}").course);
  expect(course.decorations.length).toBeGreaterThanOrEqual(250);
  await page.waitForFunction(() => Boolean(window.__coursecraftPixiTest));
  await page.evaluate(() => window.__coursecraftTest!.setGraphicsQualityFixture("high"));
  const canvas = page.locator(".cc-pixi-stage canvas");
  const captures: Array<{ focus: { x: number; y: number }; zoom: number; sha256: string; filename: string }> = [];
  for (const focus of [{ x: 6, y: 31 }, { x: 52, y: 31 }]) {
    for (const zoom of [0.5, 1]) {
      await page.evaluate(({ x, y, zoom: target }) =>
        window.__coursecraftPixiTest!.focusTileForTest(x, y, target), { ...focus, zoom });
      await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.rendererAtlasState().rendered.quality),
        { timeout: 30_000 }).toBe("high");
      await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.rendererAtlasState().camera.zoom),
        { timeout: 10_000 }).toBeCloseTo(zoom, 2);
      const bytes = await canvas.screenshot();
      const filename = `x${focus.x}-y${focus.y}-z${zoom * 100}.png`;
      await writeFile(resolve(output, filename), bytes);
      captures.push({ focus, zoom, filename, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
  }
  expect(errors).toEqual([]);
  expect(failedAssets).toEqual([]);
  await writeFile(resolve(output, "capture.json"), JSON.stringify({
    issue: "ZK-1517", theme, fixture: "M12 Render Performance Club",
    inputs: await placeableArtInputHashes(root),
    minimumObstacles: 500, decorations: course.decorations.length, quality: "high",
    viewport: { width: 1440, height: 900 }, errors, failedAssets, captures,
  }, null, 2) + "\n");
});
