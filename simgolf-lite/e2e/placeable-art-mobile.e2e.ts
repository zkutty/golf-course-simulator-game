import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { waitForLegacyBiomeFixture } from "./legacy-biome-fixture";
import { placeableArtInputHashes } from "./placeable-art-evidence";

const root = resolve(import.meta.dirname, "..");
const themes = ["parkland", "links", "desert"] as const;

for (const theme of themes) test(`placeable catalog remains visible on mobile in ${theme}`, async ({ page }, testInfo) => {
  test.setTimeout(180_000);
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
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?m22Fixture=1&m22Theme=${theme}`);
  await waitForLegacyBiomeFixture(page, { theme, courseName: `M22 ${theme} Visual Release Club`, decorationCount: 11 });
  await page.waitForFunction(() => Boolean(window.__coursecraftPixiTest));
  await page.evaluate(() => window.__coursecraftTest!.setGraphicsQualityFixture("medium"));
  const toast = page.getByTestId("achievement-toast");
  // The optional notification can expire between a visibility check and a click.
  for (let i = 0; i < 8 && await toast.isVisible(); i++) {
    await toast.evaluateAll(nodes => (nodes[0] as HTMLElement | undefined)?.click());
  }
  await expect(toast).toBeHidden();
  // Compact Parkland starts closed to keep the first flag placement unobstructed.
  const openMap = page.locator(".cc-minimap-toggle");
  if (theme === "parkland") await openMap.click();
  await expect(page.locator(".cc-minimap")).toHaveAttribute("data-render-state", "ready");
  await page.locator(".cc-minimap-collapse").click();
  await expect(openMap).toBeVisible();
  const canvas = page.locator(".cc-pixi-stage canvas");
  await expect(canvas).toBeVisible();
  const captures: Array<Record<string, unknown>> = [];
  for (const rotation of [0, 90]) {
    if (rotation > 0) await page.keyboard.press("e");
    await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? "{}").camera?.rotation),
      { timeout: 10_000 }).toBe(rotation);
    for (const zoom of [0.5, 1]) {
      await page.evaluate(({ zoom }) => window.__coursecraftPixiTest!.focusTileForTest(13, 32, zoom), { zoom });
      await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.rendererAtlasState().rendered.quality),
        { timeout: 30_000 }).toBe("medium");
      await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.rendererAtlasState().camera.zoom),
        { timeout: 10_000 }).toBeCloseTo(zoom, 2);
      const bytes = await canvas.screenshot();
      const filename = `decor-${zoom * 100}-r${rotation}.png`;
      await writeFile(resolve(output, filename), bytes);
      captures.push({ rotation, zoom, filename,
        sha256: createHash("sha256").update(bytes).digest("hex") });
    }
  }
  expect(errors).toEqual([]);
  expect(failedAssets).toEqual([]);
  await writeFile(resolve(output, "capture.json"), `${JSON.stringify({
    issue: "ZK-1517", theme, fixture: "M22 visual reference", quality: "medium",
    viewport: { width: 390, height: 844 }, rotations: [0, 90], zooms: [0.5, 1],
    minimapCollapse: "real pointer click",
    inputs: await placeableArtInputHashes(root),
    errors, failedAssets, captures,
  }, null, 2)}\n`);
});
