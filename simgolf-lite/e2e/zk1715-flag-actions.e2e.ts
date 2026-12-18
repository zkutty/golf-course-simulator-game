import { expect, test, type Page } from "@playwright/test";

test.use({ hasTouch: true });

async function placeFirstHole(page: Page, phone: boolean) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await button("New Game").click();
  await button("Next →").click();
  await page.locator('input[type="number"]').fill("995458");
  await button("Next →").click();
  await button("Next →").click();
  await button("⛳ Start building").click();
  await button("Skip tutorial").click();
  await page.waitForFunction(() => window.__coursecraftPixiTest?.viewport());
  await page.getByTestId("course-renderer-loading").waitFor({ state: "hidden" });
  const teeY = phone ? 95 : 101;
  for (const y of [teeY, 75]) {
    await expect(page.getByTestId("flag-action")).toBeHidden();
    const point = await project(page, y);
    expect(point.clear).toBe(true);
    if (phone) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
  }
  await expect(page.getByTestId("flag-action")).toBeVisible();
  return teeY;
}

async function project(page: Page, row: number) {
  return page.locator(".cc-pixi-stage canvas").evaluate((canvas, y) => {
    const renderer = window.__coursecraftPixiTest!;
    const tile = renderer.tileToScreen(105, y)!;
    const view = renderer.viewport()!;
    const r = canvas.getBoundingClientRect();
    const x = r.left + tile.x * r.width / view.width;
    const top = r.top + tile.y * r.height / view.height;
    return { x, y: top, clear: document.elementFromPoint(x, top) === canvas };
  }, row);
}

const read = (page: Page) => page.evaluate(() => {
  const api = window.__coursecraftTest!;
  const sim = JSON.parse(window.render_game_to_text!()).simulation;
  return { hole: api.terrainSurfaceState().holes[0], cash: api.state().cash, following: sim.following,
    onCourse: sim.onCourse, starts: sim.roundsToday, speed: sim.speed };
});

for (const [width, height] of [[360, 780], [390, 844], [1280, 720], [1360, 840]]) {
  test(`ZK-1715 · practice beside the saved flag and build the next hole at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const phone = width < 500;
    const teeY = await placeFirstHole(page, phone);
    const action = page.getByTestId("flag-action");
    await expect(action).toContainText("Start practice");
    await expect(action).toContainText("2 play free");
    await expect(action).toBeInViewport({ ratio: 1 });
    for (const control of [action, page.getByTestId("flag-dismiss")]) {
      const bounds = await control.boundingBox();
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      expect(bounds!.width).toBeGreaterThanOrEqual(44);
    }
    for (const row of [teeY, 85, 75]) expect((await project(page, row)).clear).toBe(true);
    const placed = await read(page);
    expect(placed).toMatchObject({ cash: 99_550, starts: 0, hole: { valid: true } });
    if (phone) await action.tap();
    else await action.click();
    const pair = page.getByLabel("Local practice", { exact: true });
    await expect(pair.locator("small")).toContainText(/\w+ [A-Z]\. · \w+ [A-Z]\./);
    await expect(page.getByTestId("practice-progress")).toContainText("1/9");
    await expect(action).toBeHidden();
    await expect.poll(async () => (await project(page, teeY)).clear && (await project(page, 75)).clear).toBe(true);
    expect(await read(page)).toMatchObject({ cash: placed.cash, starts: 0, hole: placed.hole });
    const close = pair.getByRole("button", { name: "Close free practice" });
    if (phone) await close.tap();
    else await close.click();
    await expect(pair).toContainText("Finishing");
    await expect(action).toBeHidden();
    const build = pair.getByRole("button", { name: "Build next hole" });
    if (phone) await build.tap();
    else await build.click();
    await expect(page.getByTestId("design-hole-status")).toHaveText("Hole 2 · Place tee");
    expect(await read(page)).toMatchObject({ cash: placed.cash, starts: 0, hole: placed.hole });
  });
}

test("ZK-1715 · dismissing a flag leaves the brush, balance and sidebar action available", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 840 });
  await placeFirstHole(page, false);
  const placed = await read(page);
  const action = page.getByTestId("flag-action");
  await action.focus();
  await page.keyboard.press("Escape");
  await expect(action).toBeHidden();
  await expect(page.getByTestId("design-card-terrain-fairway")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Open free practice", exact: true })).toBeEnabled();
  expect(await read(page)).toEqual(placed);
});

for (const phone of [true, false]) {
  test(`ZK-1715 · watch the first paid group via ${phone ? "touch with the green at the edge" : "keyboard"}`, async ({ page }) => {
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1360, height: 840 });
    await page.goto("/?m47Fixture=1");
    await page.waitForFunction(() => window.__coursecraftPixiTest?.viewport());
    await page.getByTestId("course-renderer-loading").waitFor({ state: "hidden" });
    const action = page.getByTestId("flag-action");
    await expect(action).toContainText("Watch first group");
    await expect(action).toContainText("Open to the public");
    expect(await read(page)).toMatchObject({ speed: "paused", starts: 0 });
    await expect(action).toBeVisible();
    if (phone) {
      await expect(page.locator(".cc-flag-actions-leader")).toHaveCount(0);
      await action.tap();
    } else await action.press("Enter");
    await expect.poll(async () => (await read(page)).following).not.toBeNull();
    const playing = await read(page);
    expect(playing.starts).toBeGreaterThan(0);
    expect(playing.onCourse).toBeGreaterThan(0);
    await expect(page.getByTestId("flag-action")).toBeHidden();
    await expect(page.getByLabel("Local practice", { exact: true })).toBeHidden();
    if (phone) {
      const inspector = page.locator(".cc-golfer-inspector");
      const details = inspector.getByRole("button", { name: "Details +" });
      await expect(details).toBeVisible();
      expect((await inspector.boundingBox())!.height).toBeLessThanOrEqual(64);
      await details.tap();
      await expect(inspector.locator(".cc-golfer-follow")).toBeVisible();
      await inspector.getByRole("button", { name: "Details −" }).tap();
      await expect(details).toBeVisible();
      await inspector.locator(".cc-golfer-close").tap();
      await expect.poll(async () => (await read(page)).speed).toBe("paused");
    }
  });
}
