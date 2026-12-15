import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { createM22VisualReferenceCourse } from "../src/game/testing/referenceCourse";
import { waitForLegacyBiomeFixture } from "./legacy-biome-fixture";
import { placeableArtInputHashes } from "./placeable-art-evidence";

const root = resolve(import.meta.dirname, "..");
const themes = ["parkland", "links", "desert"] as const;

for (const theme of themes) test(`certify approved catalog art in ${theme}`, async ({ page }, testInfo) => {
  const fixture = createM22VisualReferenceCourse(theme);
  const natureFocus = fixture.obstacles.filter(({ type }) => type === "tree")
    .reduce((nearest, tree) => Math.hypot(tree.x - 26, tree.y - 32)
      < Math.hypot(nearest.x - 26, nearest.y - 32) ? tree : nearest);
  const output = testInfo.outputPath("placeable-art");
  await mkdir(output, { recursive: true });
  const manifest = JSON.parse(await readFile(resolve(root, "public/atlases/biomes/manifest.json"), "utf8"));
  const approvals = await Promise.all(["approval-port.json", "approval-decor.json", "approval-facilities.json"].map(async (filename) =>
    JSON.parse(await readFile(resolve(root, "art/placeables", filename), "utf8")) as {
      issues?: string[];
      cleanups: Array<{ frame: string }>;
    }));
  const errors: string[] = [];
  const failedAssets: string[] = [];
  const atlasHits = { props: 0, buildings: 0 };
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", (response) => {
    if (response.status() >= 400 && /atlases|assets/.test(response.url())) {
      failedAssets.push(`${response.status()} ${response.url()}`);
    }
    for (const family of ["props", "buildings"] as const) {
      if (response.url().endsWith(manifest.biomes[theme].high.base[family].image) && response.ok()) {
        atlasHits[family]++;
      }
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  const captures: Array<Record<string, unknown>> = [];

  async function ready() {
    await waitForLegacyBiomeFixture(page, { theme, courseName: `M22 ${theme} Visual Release Club`, decorationCount: 11 });
    await page.waitForFunction(() => Boolean(window.__coursecraftPixiTest));
    await page.evaluate(() => window.__coursecraftTest!.setGraphicsQualityFixture("high"));
    await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.rendererAtlasState().rendered.quality),
      { timeout: 30_000 }).toBe("high");
    await expect(page.locator(".cc-pixi-stage canvas")).toBeVisible();
  }

  async function capture() {
    const canvas = page.locator(".cc-pixi-stage canvas");
    const targets = [
      { name: "decor", x: 13, y: 32 },
      { name: "crossings", x: 11, y: 8 },
      { name: "tee-sign", x: 8, y: 21 },
      { name: "nature", x: natureFocus.x, y: natureFocus.y },
    ];
    for (const target of targets) {
      for (const rotation of [0, 90, 180, 270]) {
        if (rotation > 0) await page.keyboard.press("e");
        await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? "{}").camera?.rotation),
          { timeout: 10_000 }).toBe(rotation);
        for (const zoom of rotation === 0 ? [0.5, 1, 2] : [1]) {
          // Let Pixi paint the new focus before checking both values in one trip.
          const focused = await page.evaluate(async ({ x, y, zoom: desired }) => {
            const pixi = window.__coursecraftPixiTest!;
            pixi.focusTileForTest(x, y, desired);
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            const { camera, rendered } = pixi.rendererAtlasState();
            return { zoom: camera.zoom, quality: rendered.quality };
          }, { ...target, zoom });
          if (focused.zoom !== zoom) {
            await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.rendererAtlasState().camera.zoom),
              { timeout: 10_000 }).toBeCloseTo(zoom, 2);
          }
          if (focused.quality !== "high" || focused.zoom !== zoom) {
            await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.rendererAtlasState().rendered.quality),
              { timeout: 30_000 }).toBe("high");
          }
          const bytes = await canvas.screenshot();
          const filename = `${target.name}-${zoom * 100}-r${rotation}.png`;
          await writeFile(resolve(output, filename), bytes);
          const state = await page.evaluate(() => {
            const pixi = window.__coursecraftPixiTest!;
            const transform = pixi.cameraTransform();
            if (!transform) throw new Error("Missing camera transform after catalog capture");
            return { camera: transform.camera, atlas: pixi.rendererAtlasState().rendered };
          });
          expect(state.camera.zoom).toBeCloseTo(zoom, 2);
          expect(state.atlas.quality).toBe("high");
          captures.push({ target: target.name, focus: { x: target.x, y: target.y },
            rotation, zoom, filename,
            sha256: createHash("sha256").update(bytes).digest("hex"), state });
        }
      }
      await page.keyboard.press("e");
      await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? "{}").camera?.rotation),
        { timeout: 10_000 }).toBe(0);
    }
  }

  await page.goto(`/?m22Fixture=1&m22Theme=${theme}`);
  await ready();
  await capture();
  expect(atlasHits.props).toBeGreaterThan(0);
  expect(atlasHits.buildings).toBeGreaterThan(0);
  expect(errors).toEqual([]);
  expect(failedAssets).toEqual([]);
  const settings = await page.evaluate(() => ({
    dpr: window.devicePixelRatio,
    season: window.__coursecraftPixiTest!.rendererAtlasState().rendered.season,
    quality: window.__coursecraftPixiTest!.rendererAtlasState().rendered.quality,
    runtime: window.__coursecraftTest!.stabilityRuntime(),
  }));
  await writeFile(resolve(output, "capture.json"), `${JSON.stringify({
    issues: [...new Set(approvals.flatMap((approval) => approval.issues ?? []))], inputs: await placeableArtInputHashes(root),
    theme, fixture: "M22 visual reference", seed: 210225, viewport: { width: 1440, height: 900 },
    rotations: [0, 90, 180, 270], zooms: [0.5, 1, 2], ...settings,
    approvedFrames: [...new Set(approvals.flatMap((approval) => approval.cleanups.map((item) => item.frame)))],
    atlasHits, errors, failedAssets, captures,
  }, null, 2)}\n`);
});
