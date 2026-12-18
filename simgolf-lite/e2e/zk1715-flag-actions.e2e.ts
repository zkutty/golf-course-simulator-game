import { expect, test, type Page } from "@playwright/test";

test.use({ hasTouch: true });

async function startParkland(page: Page) {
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
}

async function placeFirstHole(page: Page, phone: boolean) {
  await startParkland(page);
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

async function project(page: Page, row: number, column = 105) {
  return page.locator(".cc-pixi-stage canvas").evaluate((canvas, [xTile, y]) => {
    const renderer = window.__coursecraftPixiTest!;
    const tile = renderer.tileToScreen(xTile, y)!;
    const view = renderer.viewport()!;
    const r = canvas.getBoundingClientRect();
    const x = r.left + tile.x * r.width / view.width;
    const top = r.top + tile.y * r.height / view.height;
    return { x, y: top, clear: document.elementFromPoint(x, top) === canvas };
  }, [column, row]);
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
    const sidebar = page.locator(".cc-sidebar-frame");
    const dock = page.locator(".cc-design-dock");
    await expect(sidebar).toBeVisible();
    await expect(dock).toBeVisible();
    const dockCollapsed = await dock.getAttribute("data-collapsed");
    const courseBefore = await page.locator(".cc-course-frame").boundingBox();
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
    await expect(page.locator(".cc-app")).toHaveClass(/cc-watch-mode/);
    await expect(sidebar).toBeHidden();
    await expect(dock).toBeHidden();
    const courseWatching = await page.locator(".cc-course-frame").boundingBox();
    expect(phone ? courseWatching!.height : courseWatching!.width)
      .toBeGreaterThan((phone ? courseBefore!.height : courseBefore!.width) + 200);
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
    } else {
      await page.getByRole("button", { name: "Stop following golfer", exact: true }).click();
    }
    await expect(page.locator(".cc-app")).not.toHaveClass(/cc-watch-mode/);
    await expect(sidebar).toBeVisible();
    await expect(dock).toBeVisible();
    await expect(dock).toHaveAttribute("data-collapsed", dockCollapsed!);
    await expect.poll(async () => (await read(page)).speed).toBe("paused");
    const courseRestored = await page.locator(".cc-course-frame").boundingBox();
    expect(courseRestored!.width).toBeCloseTo(courseBefore!.width, 0);
    expect(courseRestored!.height).toBeCloseTo(courseBefore!.height, 0);
  });
}

test("ZK-1718 · a long diagonal stays put and offers practice below a crowded phone map", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await startParkland(page);
  const points = [[105, 95], [101, 48]] as const;
  const route = () => Promise.all(points.map(([x, y]) => project(page, y, x)));
  const before = await route();
  for (const point of before) {
    expect(point.clear).toBe(true);
    await page.touchscreen.tap(point.x, point.y);
  }
  const row = page.getByTestId("practice-row");
  await expect(row).toContainText("Hole 1");
  const start = row.getByRole("button", { name: /Start practice/ });
  await expect(start).toBeInViewport({ ratio: 1 });
  const saved = await read(page);
  expect(saved).toMatchObject({ cash: 99550, starts: 0, hole: {
    tee: { x: 105, y: 95 }, green: { x: 101, y: 48 }, issues: ["Mostly rough on main line"],
  } });
  // A touch release must not activate a newly expanded minimap.
  expect(await route()).toEqual(before);
  await start.tap();
  await expect(page.getByLabel("Local practice", { exact: true })).toContainText("Free practice");
  await expect(row).toBeHidden();
  await expect(page.getByTestId("practice-progress")).toContainText("Mow fairway · 0/9 valid");
  await expect.poll(async () => {
    const framed = await route();
    return framed.every(point => point.clear) && Math.abs(framed[0].x - before[0].x) > 2;
  }).toBe(true);
  expect(await read(page)).toMatchObject({ cash: saved.cash, starts: 0, hole: saved.hole });
});

test("ZK-1718 · finish the ninth fairway to celebrate and watch the first paid tee", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1360, height: 840 });
  await startParkland(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const milestone = page.getByTestId("tutorial-milestone-toast");
  // A fresh parcel. Use the same editor controls as the recorded round.
  const lanes = [[128,98,148], [137,90,115], [115,84,137], [137,78,115], [115,72,130],
    [130,66,108], [108,60,86], [86,54,108], [108,46,86]];
  const valid = () => page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState().holes.filter(h => h.valid).length);
  const clear = async () => {
    for (const control of [page.getByTestId("achievement-toast").first(), milestone.getByRole("button", { name: "Dismiss milestone" }),
      button("Collapse course minimap"), button("Collapse design dock")]) {
      if (await control.isVisible()) await control.click();
    }
  };
  for (const [index, [from, y, to]] of lanes.entries()) {
    await clear();
    if (index) await button("New hole").click();
    await expect(page.getByTestId("design-hole-status")).toContainText("Place tee");
    for (const x of [from, to]) {
      const point = await project(page, y, x);
      expect(point.clear).toBe(true);
      await page.mouse.click(point.x, point.y);
    }
    await expect(button("New hole")).toBeVisible();
    if (index === 8) {
      expect(await valid()).toBe(8);
      await expect(milestone).toBeHidden();
      expect((await read(page)).starts).toBe(0);
    }
    await clear();
    const margin = Math.sign(to - from) * 2;
    const a = await project(page, y, from + margin);
    const b = await project(page, y, to - margin);
    expect(a.clear && b.clear).toBe(true);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 14 });
    await page.mouse.up();
    await expect.poll(valid).toBe(index + 1);
  }
  await expect(milestone).toContainText("Your first nine, complete");
  await expect(milestone).toContainText("taking public starts");
  await expect(page.locator(".cc-sidebar-frame").getByTestId("tutorial-milestone-toast")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Watch a group", exact: true })).toBeHidden();
  await page.getByRole("button", { name: /Watch first group/ }).click();
  await expect.poll(async () => (await read(page)).following).not.toBeNull();
  expect((await read(page)).starts).toBeGreaterThan(0);
  const sample = await page.evaluate(() => window.__coursecraftTest!.getWatchSample());
  expect(sample.following).toBe(sample.golfer?.id);
  expect(sample.groups).toBeGreaterThan(0);
  expect(sample.golfer?.scores).toHaveLength(sample.golfer!.scoredHoles);
  expect(["low", "medium", "high"]).toContain(sample.quality);
  await expect(milestone).toBeHidden();
});

test("ZK-1719 · a saved flag exposes green turf within thumb reach without moving the pin", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await placeFirstHole(page, true);
  await page.getByTestId("flag-dismiss").tap();
  const expand = page.getByRole("button", { name: "Expand design dock" });
  if (await expand.isVisible()) await expand.tap();
  const green = page.getByTestId("design-card-terrain-green");
  await expect(page.getByTestId("design-more-surfaces")).toHaveAttribute("aria-expanded", "false");
  await expect(green).toBeInViewport({ ratio: 1 });
  const before = await read(page);
  await green.tap();
  await expect(page.getByTestId("design-turf-only-warning")).toBeVisible();
  await page.getByRole("button", { name: "Collapse design dock" }).tap();
  await expect.poll(async () => (await project(page, 75, 104)).clear).toBe(true);
  const point = await project(page, 75, 104);
  await page.touchscreen.tap(point.x, point.y);
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState().tiles.filter(t => t === "green").length)).toBe(2);
  expect(await read(page)).toMatchObject({ hole: before.hole, cash: before.cash - 300, starts: 0 });
});
