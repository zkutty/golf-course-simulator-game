import { expect, test } from "@playwright/test";

test("settled Parkland seasons change the rendered landscape without editing the course", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Quick Start", exact: true }).click();
  await page.getByRole("button", { name: "Skip tutorial", exact: true }).click();
  await page.waitForFunction(() => !!window.__coursecraftPixiTest?.viewport());
  await page.evaluate(() => window.__coursecraftTest!.setGraphicsQualityFixture("high"));
  const course = () => page.evaluate(() => {
    const { tiles, elevations, owned, obstacles, holes } = window.__coursecraftTest!.terrainSurfaceState();
    return JSON.stringify([tiles, elevations, owned, obstacles, holes]);
  });
  const before = await course();
  const signatures = new Set<string>();
  for (const [season, week] of [["spring", 4], ["summer", 12], ["autumn", 20], ["winter", 28]] as const) {
    await page.evaluate(name => window.__coursecraftTest!.setRendererSeasonFixture(name, "settled"), season);
    await page.waitForFunction(({ season, week }) => {
      const { requested, rendered } = window.__coursecraftPixiTest!.rendererAtlasState();
      return window.__coursecraftTest!.weekCloseState().week === week &&
        rendered.season === season && rendered.quality === "high" &&
        rendered.seasonalVisualSignature === requested.seasonalVisualSignature;
    }, { season, week }, { timeout: 30_000 });
    signatures.add(await page.evaluate(() =>
      window.__coursecraftPixiTest!.rendererAtlasState().rendered.seasonalVisualSignature));
    expect(await course() === before, season + " should preserve the course").toBe(true);
  }
  expect(signatures.size).toBe(4);
});
