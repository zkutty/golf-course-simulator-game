import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const outputRoot = resolve(
  process.env.ZK1201_EVIDENCE_DIR ?? join(tmpdir(), "zk1201-depth-relief-evidence"),
);
const commit = process.env.ZK1201_COMMIT ?? "working-tree";

async function captureCourseCanvas(page: Page, path: string): Promise<void> {
  const canvas = page.locator(".cc-pixi-stage canvas");
  await expect(canvas).toBeVisible({ timeout: 120_000 });
  const clip = await canvas.boundingBox();
  if (!clip) throw new Error("Course canvas has no visible capture bounds.");
  await page.screenshot({
    path,
    clip,
    animations: "disabled",
    caret: "hide",
    timeout: 120_000,
  });
}

test("ZK-1201 keeps bunker, shoreline, and landform depth readable through four rotations", async ({ page }) => {
  test.setTimeout(15 * 60_000);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await mkdir(outputRoot, { recursive: true });
  await page.addInitScript(() => {
    localStorage.setItem("coursecraft_app_profile_v5", JSON.stringify({
      version: 5,
      tutorialOffered: true,
      tutorialCompleted: true,
      accessibility: { reducedMotion: true },
    }));
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?m35LandformFixture=1");
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screen), {
    timeout: 90_000,
  }).toBe("game");
  await page.waitForFunction(() => Boolean(window.__coursecraftPixiTest));
  const canvas = page.locator(".cc-pixi-stage canvas");
  await expect(canvas).toBeVisible();
  const initialHash = await page.evaluate(() => window.__coursecraftTest!.state().courseHash);
  const captures: Array<{
    rotation: number;
    hazard: string;
    scale: string;
    zoom: number;
    focus: { x: number; y: number };
    depth: unknown;
    file: string;
  }> = [];

  for (let turn = 0; turn < 4; turn++) {
    const rotation = turn * 90;
    if (turn > 0) await page.keyboard.press("e");
    await expect.poll(() => page.evaluate(() => (
      JSON.parse(window.render_game_to_text?.() ?? "{}").camera?.rotation
    ))).toBe(rotation);
    for (const hazard of [
      { label: "lake", focus: { x: 8, y: 16 } },
      { label: "bunker", focus: { x: 21, y: 7 } },
    ]) {
      for (const view of [
        { label: "normal", zoom: 1 },
        { label: "2x", zoom: 2 },
      ]) {
        await page.evaluate(({ focus, zoom }) => {
          window.__coursecraftTest!.setGraphicsQualityFixture("high");
          window.__coursecraftPixiTest!.focusTileForTest(focus.x, focus.y, zoom);
        }, { focus: hazard.focus, zoom: view.zoom });
        await expect.poll(() => page.evaluate(() => {
          const camera = window.__coursecraftPixiTest!.rendererAtlasState().camera;
          return {
            zoom: Number(camera.zoom.toFixed(3)),
            targetZoom: Number(camera.targetZoom.toFixed(3)),
          };
        }), { timeout: 30_000 }).toEqual({
          zoom: view.zoom,
          targetZoom: view.zoom,
        });
        await expect.poll(() => page.evaluate(({ terrain }) => {
          const diagnostics = window.__coursecraftPixiTest!.rendererAtlasState().landformDepth;
          const hazards = diagnostics.hazards.filter((entry) => entry.terrain === terrain);
          return {
            macroActive: diagnostics.macro.active,
            joinedMeshesReady: diagnostics.waterSurfaceOwners.joinedMeshes > 0,
            hazardsReady: hazards.length > 0 && hazards.every((entry) => entry.nearFaces > 0 && entry.farFaces > 0),
          };
        }, { terrain: hazard.label === "lake" ? "water" as const : "sand" as const }), {
          timeout: 90_000,
        }).toMatchObject({
          macroActive: true,
          joinedMeshesReady: true,
          hazardsReady: true,
        });
        const depth = await page.evaluate(({ terrain }) => {
          const diagnostics = window.__coursecraftPixiTest!.rendererAtlasState().landformDepth;
          return {
            macro: diagnostics.macro,
            waterSurfaceOwners: diagnostics.waterSurfaceOwners,
            hazards: diagnostics.hazards.filter((entry) => entry.terrain === terrain),
          };
        }, { terrain: hazard.label === "lake" ? "water" as const : "sand" as const });
        expect(depth.macro.active).toBe(true);
        expect(depth.waterSurfaceOwners.chunkSprites).toBe(0);
        expect(depth.waterSurfaceOwners.chunkFoam).toBe(0);
        expect(depth.waterSurfaceOwners.joinedMeshes).toBeGreaterThan(0);
        expect(depth.hazards.length).toBeGreaterThan(0);
        expect(depth.hazards.every((entry) => entry.nearFaces > 0 && entry.farFaces > 0)).toBe(true);
        // Actual joined surface separation, not the old forced bank-only drop.
        expect(Math.min(...depth.hazards.map((entry) => entry.minimumDropPx)))
          .toBeGreaterThanOrEqual(hazard.label === "lake" ? 6 : 2);
        expect(depth.hazards.every((entry) => entry.floorBoundaryOwner === "shared" && entry.interiorFaceAreaPx > 50)).toBe(true);
        const file = resolve(outputRoot, `zk1201-r${rotation}-${hazard.label}-${view.label}.png`);
        await captureCourseCanvas(page, file);
        captures.push({
          rotation,
          hazard: hazard.label,
          scale: view.label,
          zoom: view.zoom,
          focus: hazard.focus,
          depth,
          file,
        });
      }
    }
  }

  const finalHash = await page.evaluate(() => window.__coursecraftTest!.state().courseHash);
  // The full M35 snapshot includes live.state.paidStarts = 0. The course and world are unchanged.
  expect(initialHash).toBe("e0de8fc6");
  expect(finalHash).toBe(initialHash);
  expect(errors).toEqual([]);
  expect(captures).toHaveLength(16);

  // The M35 fixture proves the dedicated relief scene, while the immutable
  // M19 authority course catches a bank that only appears joined in that
  // smaller fixture. These are detail crops only: they do not replace ZK-473's
  // full raw matrix.
  await page.goto("/?m19Fixture=1");
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screen), {
    timeout: 90_000,
  }).toBe("game");
  await page.waitForFunction(() => Boolean(window.__coursecraftPixiTest));
  await expect(canvas).toBeVisible();
  const m19InitialHash = await page.evaluate(() => window.__coursecraftTest!.state().courseHash);
  const m19Captures: Array<{
    rotation: number;
    hazard: "lake" | "bunker" | "green";
    quality: "medium" | "high";
    zoom: number;
    focus: { x: number; y: number };
    depth: unknown;
    file: string;
  }> = [];
  for (let turn = 0; turn < 4; turn++) {
    const rotation = turn * 90;
    if (turn > 0) await page.keyboard.press("e");
    await expect.poll(() => page.evaluate(() => (
      JSON.parse(window.render_game_to_text?.() ?? "{}").camera?.rotation
    ))).toBe(rotation);
    for (const hazard of [
      { label: "lake" as const, focus: { x: 24, y: 26 } },
      { label: "bunker" as const, focus: { x: 32, y: 15 } },
      { label: "green" as const, focus: { x: 39, y: 20 } },
    ]) {
      for (const quality of hazard.label === "lake" ? ["medium", "high"] as const : ["high"] as const) {
      await page.evaluate(({ focus, quality }) => {
        window.__coursecraftTest!.setGraphicsQualityFixture(quality);
        window.__coursecraftPixiTest!.focusTileForTest(focus.x, focus.y, 2);
      }, { ...hazard, quality });
      await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.rendererAtlasState().rendered.quality), {
        message: `M19 r${rotation} ${hazard.label}: rendered quality transition`,
        timeout: 30_000,
      })
        .toBe(quality);
      await expect.poll(() => page.evaluate(() => {
        const camera = window.__coursecraftPixiTest!.rendererAtlasState().camera;
        return Number(camera.zoom.toFixed(3)) === 2 && Number(camera.targetZoom.toFixed(3)) === 2;
      }), { timeout: 30_000 }).toBe(true);
      await page.waitForTimeout(180);
      const depth = await page.evaluate(({ terrain }) => {
        const diagnostics = window.__coursecraftPixiTest!.rendererAtlasState().landformDepth;
        return diagnostics.hazards.filter((entry) => entry.terrain === terrain);
      }, { terrain: hazard.label === "lake" ? "water" as const : hazard.label === "bunker" ? "sand" as const : "sand" as const });
      const owners = await page.evaluate(() => window.__coursecraftPixiTest!.rendererAtlasState().landformDepth.waterSurfaceOwners);
      expect(owners.chunkSprites).toBe(0);
      expect(owners.chunkFoam).toBe(0);
      expect(owners.joinedMeshes).toBeGreaterThan(0);
      if (hazard.label !== "green") {
        expect(depth.length).toBeGreaterThan(0);
        expect(depth.every((entry) => entry.nearFaces > 0 && entry.farFaces > 0)).toBe(true);
        expect(Math.min(...depth.map((entry) => entry.minimumDropPx)))
          .toBeGreaterThanOrEqual(hazard.label === "lake" ? 6 : 2);
        expect(depth.every((entry) => entry.floorBoundaryOwner === "shared" && entry.interiorFaceAreaPx > 50)).toBe(true);
      }
      const file = resolve(outputRoot, `zk1201-m19-r${rotation}-${hazard.label}-${quality}-detail.png`);
      await captureCourseCanvas(page, file);
      m19Captures.push({ rotation, hazard: hazard.label, quality, zoom: 2, focus: hazard.focus, depth: { hazards: depth, waterSurfaceOwners: owners }, file });
      }
    }
  }
  const m19FinalHash = await page.evaluate(() => window.__coursecraftTest!.state().courseHash);
  // M19 includes the new live.state.paidStarts = 0 alongside the original course and world.
  expect(m19InitialHash).toBe("f0518dc2");
  expect(m19FinalHash).toBe(m19InitialHash);
  expect(m19Captures).toHaveLength(16);
  expect(new Set(m19Captures.map((capture) => `${capture.rotation}:${capture.hazard}:${capture.quality}`)).size).toBe(16);
  expect(errors).toEqual([]);
  await writeFile(resolve(outputRoot, "zk1201-depth-relief-report.json"), `${JSON.stringify({
    version: 1,
    issue: "ZK-1201",
    commit,
    fixture: "m35LandformFixture",
    viewport: { width: 1440, height: 900 },
    quality: "high",
    command: "ZK1201_EVIDENCE_DIR=<dir> ZK1201_COMMIT=<sha> npx playwright test e2e/zk1201-depth-relief.e2e.ts --workers=1 --retries=0",
    initialHash,
    finalHash,
    captures,
    m19Authority: {
      fixture: "m19Fixture",
      initialHash: m19InitialHash,
      finalHash: m19FinalHash,
      captures: m19Captures,
    },
    consoleAndPageErrors: errors,
  }, null, 2)}\n`);
});
