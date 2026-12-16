import { expect, test } from "@playwright/test";

test("a painted Parkland bend keeps its tile picks, price and undo history through rotation", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: "Quick Start", exact: true }).click();
  await page.getByRole("button", { name: "Skip tutorial", exact: true }).click();
  await page.waitForFunction(() => !!window.__coursecraftPixiTest?.viewport());
  await page.evaluate(() => window.__coursecraftTest!.setGraphicsQualityFixture("high"));
  await page.waitForFunction(() => window.__coursecraftPixiTest!.rendererAtlasState().rendered.quality === "high");
  const toast = page.getByTestId("achievement-toast").first();
  if (await toast.isVisible()) await toast.click();
  const mini = page.locator(".cc-minimap-collapse");
  if (await mini.isVisible()) await mini.click();
  const dock = page.getByTestId("design-dock");
  const expand = dock.getByRole("button", { name: "Expand design dock" });
  if (await expand.isVisible()) await expand.click();
  await page.locator("#design-tab-terrain").click();
  await dock.getByTestId("design-card-terrain-fairway").click();
  await dock.getByRole("button", { name: "Collapse design dock" }).click();
  await page.evaluate(() => window.__coursecraftPixiTest!.focusTileForTest(88, 56, 0.89));
  await page.waitForFunction(() => window.__coursecraftPixiTest!.cameraTransform()?.camera.zoom === 0.89);

  const course = () => page.evaluate(() => {
    const api = window.__coursecraftTest!;
    const { tiles, elevations, obstacles, owned, holes } = api.terrainSurfaceState();
    return JSON.stringify([api.state().cash, tiles, elevations, obstacles, owned, holes]);
  });
  const before = await course();
  const screenPoints = (tiles: number[][]) => page.evaluate(cells => {
    const api = window.__coursecraftPixiTest!;
    const view = api.viewport()!;
    const rect = document.querySelector(".cc-pixi-stage canvas")!.getBoundingClientRect();
    return cells.map(([x, y]) => {
      const p = api.tileToScreen(x, y)!;
      return { x: rect.left + p.x * rect.width / view.width, y: rect.top + p.y * rect.height / view.height };
    });
  }, tiles);
  const curve = () => page.evaluate(() => window.__coursecraftPixiTest!.terrainPreview()?.fairwayCurve ?? null);
  const points = await screenPoints([[80, 55], [85, 55], [89, 57], [95, 57]]);
  await page.mouse.move(points[0].x, points[0].y);
  await page.mouse.down();
  for (let i = 1; i < points.length; i++) {
    const { x, y } = points[i];
    const distance = Math.hypot(x - points[i - 1].x, y - points[i - 1].y);
    await page.mouse.move(x, y, { steps: Math.ceil(distance / 12) });
  }
  const card = page.getByTestId("terrain-stroke-preview");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-breakdown", "false");
  const compactHeight = (await card.boundingBox())!.height;
  const cash = await card.locator(".cc-stroke-summary__cash").innerText();
  await page.keyboard.down("Shift");
  await expect(card).toHaveAttribute("data-breakdown", "true");
  expect((await card.boundingBox())!.height).toBeGreaterThan(compactHeight + 30);
  await expect(card.locator(".cc-stroke-summary__cash")).toHaveText(cash);
  await page.keyboard.up("Shift");
  await expect(card).toHaveAttribute("data-breakdown", "false");
  await expect.poll(curve).toMatchObject({
    changedCells: 21, acceptedCells: 21, excludedCells: 0, affordable: true, hover: false,
  });
  expect((await curve())!.edgeSamples).toBeGreaterThan(21);
  expect(await course() === before).toBe(true);
  await page.mouse.up();
  await expect(page.getByTestId("terrain-stroke-preview")).toBeHidden();
  await expect.poll(curve).toBeNull();
  const after = await course();
  expect(JSON.parse(after)[0]).toBeLessThan(JSON.parse(before)[0]);

  // A pass over existing turf charges only the newly covered cells.
  // Cancelling it should clear the curve without consuming an undo step.
  const [inside, outside] = await screenPoints([[84, 55], [84, 52]]);
  await page.mouse.move(inside.x, inside.y);
  await page.mouse.down();
  await page.mouse.move(outside.x, outside.y, { steps: 12 });
  await expect.poll(curve).toMatchObject({ acceptedCells: 4, changedCells: 3, affordable: true });
  await expect(page.getByTestId("terrain-stroke-preview")).toContainText(/3 tiles/i);
  const [tip] = await screenPoints([[89, 51]]);
  await page.mouse.move(tip.x, tip.y, { steps: 18 });
  const quote = page.getByTestId("terrain-stroke-preview");
  await expect(quote).toContainText("Release to apply");
  // The short quote fits above this stroke. Its full breakdown would
  // cover the end of the same stroke, so it must move to the clear side.
  const small = await quote.boundingBox();
  expect(small!.y + small!.height).toBeLessThan(tip.y);
  await page.keyboard.down("Shift");
  await expect(quote).toHaveAttribute("data-side", "left");
  const box = await quote.boundingBox();
  expect(box!.x + box!.width).toBeLessThan(tip.x);
  await page.keyboard.up("Shift");
  expect(await course() === after).toBe(true);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(curve).toBeNull();
  expect(await course() === after).toBe(true);

  const rotation = () => page.evaluate(() => window.__coursecraftPixiTest!.rendererAtlasState().parklandComposable.camera.rotation);
  const initial = await rotation();
  const seen = new Set<number>();
  for (let i = 0; i < 4; i++) {
    const angle = await rotation();
    seen.add(angle);
    // Check adjacent centers on opposite sides of the smoothed shoulder.
    const picks = await page.evaluate(() => {
      const api = window.__coursecraftPixiTest!;
      const { tiles, width } = window.__coursecraftTest!.terrainSurfaceState();
      return [55, 56].map(y => {
        const p = api.tileToScreen(87, y)!;
        const cell = api.screenToTile(p.x, p.y)!;
        return [cell.x, cell.y, tiles[cell.y * width + cell.x]];
      });
    });
    expect(picks).toEqual([[87, 55, "rough"], [87, 56, "fairway"]]);
    await page.keyboard.press("e");
    await expect.poll(rotation).not.toBe(angle);
  }
  expect(seen.size).toBe(4);
  expect(await rotation()).toBe(initial);
  expect(await course() === after).toBe(true);
  const feedback = page.getByTestId("editor-feedback");
  await dock.getByRole("button", { name: "Undo terrain edit" }).click();
  await expect.poll(async () => await course() === before).toBe(true);
  await expect(feedback).toHaveAttribute("role", "status");
  await expect(feedback).toHaveText("Terrain edit undone.");
  await dock.getByRole("button", { name: "Redo terrain edit" }).click();
  await expect.poll(async () => await course() === after).toBe(true);
  await expect(feedback).toHaveAttribute("role", "status");
  await expect(feedback).toHaveText("Terrain edit restored.");
  await expand.click();
  await dock.getByRole("checkbox", { name: "Show full cost breakdown" }).check();
  await dock.getByRole("button", { name: "Collapse design dock" }).click();
  await page.evaluate(() => window.__coursecraftTest!.setPaintCash(1));
  const blocked = await course();
  const [target] = await screenPoints([[87, 55]]);
  await page.mouse.move(target.x, target.y);
  await page.mouse.down();
  await expect.poll(curve).toMatchObject({ affordable: false, changedCells: 1 });
  await expect(quote).toHaveAttribute("data-breakdown", "true");
  await expect(quote).toContainText("Release without changes");
  await expect(quote).not.toContainText("Release to apply");
  await page.mouse.up();
  await expect.poll(curve).toBeNull();
  await expect(feedback).toHaveAttribute("role", "alert");
  await expect(feedback).toContainText("Build blocked");
  expect(await course() === blocked).toBe(true);
});
