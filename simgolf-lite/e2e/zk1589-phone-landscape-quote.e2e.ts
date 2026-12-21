import { expect, test, type BrowserContext, type Page } from "@playwright/test";

// Chromium touch emulation verifies browser input/layout; this is not a
// physical-phone performance or usability certification.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function checkTouchQuote({ page, context }: { page: Page; context: BrowserContext }, keepDockOpen = false) {
  await page.goto("/");
  await page.getByRole("button", { name: "Quick Start", exact: true }).tap();
  await page.getByRole("button", { name: "Skip tutorial", exact: true }).tap();
  const coursePane = page.locator(".cc-course-pane");
  await expect.poll(async () => (await coursePane.boundingBox())?.height ?? 0).toBeGreaterThan(200);
  const canvas = page.locator(".cc-pixi-stage canvas");
  await expect(canvas).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest?.viewport())).toBeTruthy();
  const achievement = page.getByTestId("achievement-toast").first();
  if (await achievement.isVisible()) await achievement.tap();
  const dock = page.getByTestId("design-dock");
  await expect(dock).toHaveAttribute("data-collapsed", "false");
  await page.getByTestId("design-card-terrain-fairway").tap();
  if (!keepDockOpen) await page.getByRole("button", { name: "Collapse design dock", exact: true }).tap();

  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  if (keepDockOpen) {
    await expect(dock).toHaveAttribute("data-collapsed", "false");
    const dockBounds = await dock.boundingBox();
    expect(dockBounds?.x).toBeGreaterThanOrEqual(bounds!.x + bounds!.width);
  }
  const start = { x: bounds!.x + bounds!.width * .70, y: bounds!.y + bounds!.height * .64 };
  expect(await page.evaluate(({ x, y }) => (
    document.elementFromPoint(x, y)?.tagName
  ), start)).toBe("CANVAS");
  const before = await page.evaluate(() => window.__coursecraftTest!.state());
  const touch = await context.newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
  let touchActive = true;
  try {
    for (let step = 1; step <= 5; step++) {
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: start.x + step * 6, y: start.y + step * 2 }],
      });
    }
    const quote = page.getByTestId("terrain-stroke-preview");
    await expect(quote).toHaveAttribute("data-affordable", "true");
    const net = quote.getByText(/^Net /);
    const cash = quote.getByText(/^Cash /);
    await expect(net).toContainText(/Net \$/);
    await expect(cash).toContainText("Cash $7,250 → $");
    const navBounds = await page.locator(".cc-workspace-nav").boundingBox();
    const quoteBounds = await quote.boundingBox();
    expect(quoteBounds!.y).toBeGreaterThanOrEqual(navBounds!.y + navBounds!.height);
    expect(quoteBounds!.x + quoteBounds!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
    expect(quoteBounds!.y + quoteBounds!.height).toBeLessThan(bounds!.y + bounds!.height);
    // Visibility alone accepts a clipped 1px node. Check the mobile compaction
    // rule leaves the actual financial facts readable before touch release.
    for (const fact of [net, cash]) {
      expect(await fact.evaluate((element) => getComputedStyle(element).clipPath)).toBe("none");
      const factBounds = await fact.boundingBox();
      expect(factBounds!.width).toBeGreaterThan(100);
      expect(factBounds!.height).toBeGreaterThan(10);
    }
    const quotedCharge = Number((await net.innerText()).replace(/[^0-9.]/g, ""));
    const projectedCash = Number((await cash.innerText()).split("→")[1].replace(/[^0-9.]/g, ""));
    expect(quotedCharge).toBeGreaterThan(0);
    expect(projectedCash).toBeCloseTo(before.cash - quotedCharge, 2);
    expect((await page.evaluate(() => window.__coursecraftTest!.state())).terrainVersion).toBe(before.terrainVersion);
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    touchActive = false;
    await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.state().terrainVersion)).toBe(before.terrainVersion + 1);
    expect((await page.evaluate(() => window.__coursecraftTest!.state())).cash).toBeCloseTo(projectedCash, 2);
  } finally {
    if (touchActive) await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await touch.detach();
  }
}

test("fresh Parkland touch edits show the charge and remaining cash below navigation", async ({ page, context }) => {
  await checkTouchQuote({ page, context });
});

test.describe("short landscape", () => {
  test.use({ viewport: { width: 760, height: 390 } });

  test("keeps the open Design dock beside a usable canvas during a touch edit", async ({ page, context }) => {
    await checkTouchQuote({ page, context }, true);
  });
});
