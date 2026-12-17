import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";

const evidenceDir = path.join(process.cwd(), "artifacts", "zk-695", "playwright");
mkdirSync(evidenceDir, { recursive: true });
test.use({ hasTouch: true });

async function startCourse(page: Page, holdAchievementClock = false) {
  if (holdAchievementClock) await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: /Quick Start/ }).click();
  if (holdAchievementClock) {
    await expect(page.getByRole("button", { name: "Skip tutorial" })).toBeVisible();
    // Hold time before the tutorial releases notices: protocol latency must not
    // consume the real achievement lifetime while checking geometry or tapping.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  }
  await page.getByRole("button", { name: "Skip tutorial" }).click();
  let elapsed = 0;
  if (holdAchievementClock) {
    // React may still be waiting for the deferred dock or notification.
    await expect.poll(async () => {
      await page.clock.runFor(100);
      elapsed += 100;
      return await page.getByTestId("design-dock").isVisible() && await page.getByTestId("achievement-toast").isVisible();
    }).toBe(true);
  }
  await expect(page.getByTestId("design-dock")).toBeVisible();
  return elapsed;
}

async function box(locator: Locator) {
  const value = await locator.boundingBox();
  expect(value).not.toBeNull();
  return value!;
}

function overlaps(a: Awaited<ReturnType<typeof box>>, b: Awaited<ReturnType<typeof box>>) {
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
}

async function expectDockClear(page: Page) {
  const dock = await box(page.getByTestId("design-dock"));
  const navigation = await box(page.getByRole("navigation", { name: "Primary game workspaces" }));
  for (const persistent of [page.locator(".cc-live-controls"), page.locator(".cc-minimap, .cc-minimap-toggle")]) {
    if (await persistent.isVisible()) expect(overlaps(dock, await box(persistent))).toBe(false);
  }
  expect(overlaps(dock, navigation)).toBe(false);
  const viewport = page.viewportSize()!;
  expect(dock.x).toBeGreaterThanOrEqual(0);
  expect(dock.y).toBeGreaterThanOrEqual(0);
  expect(dock.x + dock.width).toBeLessThanOrEqual(viewport.width);
  expect(dock.y + dock.height).toBeLessThanOrEqual(viewport.height);
}

test("design dock clears persistent controls and preserves state across collapse and workspaces", async ({ page }) => {
  await startCourse(page);
  const dock = page.getByTestId("design-dock");
  await expect(dock).toHaveAttribute("data-collapsed", "true");
  await expectDockClear(page);
  await page.getByRole("button", { name: "Expand design dock" }).click();
  await expect(dock).toHaveAttribute("data-collapsed", "false");
  await expectDockClear(page);

  await page.getByTestId("design-tool-spline").click();
  await page.getByRole("tab", { name: "Nature" }).click();
  const natureItem = page.locator('[role="option"][aria-disabled="false"]').first();
  await natureItem.click();
  await expect(natureItem).toHaveAttribute("aria-selected", "true");

  const collapse = page.getByRole("button", { name: "Collapse design dock" });
  await collapse.focus();
  await page.keyboard.press("Space");
  await expect(dock).toHaveAttribute("data-collapsed", "true");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  const expand = page.getByRole("button", { name: "Expand design dock" });
  await expect(expand).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dock).toHaveAttribute("data-collapsed", "false");
  await expect(page.getByRole("tab", { name: "Nature" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Terrain" }).click();
  await expect(page.getByTestId("design-tool-spline")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("tab", { name: "Nature" }).click();
  await expect(dock).toHaveAttribute("data-placement-shelf", "true");
  await expect(natureItem).toHaveAttribute("aria-selected", "true");

  await page.getByTestId("workspace-operate").click();
  await expect(dock).toHaveCount(0);
  await page.getByTestId("workspace-design").click();
  await expect(page.getByTestId("design-dock")).toBeVisible();
  await expect(page.getByTestId("design-dock")).toHaveAttribute("data-collapsed", "true");
  await page.getByRole("button", { name: "Expand design dock" }).click();
  await expect(page.getByRole("tab", { name: "Nature" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Terrain" }).click();
  await expect(page.getByTestId("design-tool-spline")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("tab", { name: "Nature" }).click();
  await expect(dock).toHaveAttribute("data-placement-shelf", "true");

  await page.getByRole("button", { name: "Open pause menu" }).click();
  await expect(page.getByRole("dialog", { name: "Game paused" })).toBeVisible();
  await page.getByRole("button", { name: /Resume/ }).click();
  await expectDockClear(page);

  const editor = page.locator(".cc-sidebar-frame");
  await editor.getByRole("button", { name: "Hole Wizard" }).click();
  await expect(page.getByTestId("design-dock")).toHaveCount(0);
  expect(JSON.parse(await page.evaluate(() => window.render_game_to_text!())).editor.designDockVisible).toBe(false);
  await editor.getByRole("button", { name: "Design", exact: true }).click();
  await expect(page.getByTestId("design-dock")).toBeVisible();
  await expect(page.getByTestId("design-dock")).toHaveAttribute("data-collapsed", "true");
  await page.getByRole("button", { name: "Expand design dock" }).click();
  await expect(page.getByRole("tab", { name: "Nature" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Terrain" }).click();
  await expect(page.getByTestId("design-tool-spline")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("tab", { name: "Nature" }).click();
  await expect(dock).toHaveAttribute("data-placement-shelf", "true");
  await page.screenshot({ path: path.join(evidenceDir, "desktop-expanded.png") });
});

test("narrow dock remains a bounded scrollable drawer with touch and keyboard affordances", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startCourse(page);
  await expect(page.getByTestId("design-dock")).toHaveAttribute("data-collapsed", "true");
  await expectDockClear(page);

  await page.getByRole("button", { name: "Expand design dock" }).tap({ timeout: 15_000 });
  await expect(page.locator(".cc-live-controls")).toBeHidden();
  const openMap = page.getByRole("button", { name: "Open course minimap", exact: true });
  await expect(openMap).toBeVisible();
  await expectDockClear(page);
  await openMap.tap({ timeout: 15_000 });
  await expect(page.locator(".cc-minimap")).toBeVisible();
  await expect(page.getByRole("button", { name: "Collapse course minimap", exact: true })).toBeVisible();
  await expectDockClear(page);

  const palette = page.getByRole("listbox");
  await expect(palette).toBeVisible();
  const touchItem = palette.locator('[role="option"][aria-disabled="false"]').nth(1);
  await touchItem.tap({ timeout: 15_000 });
  await expect(touchItem).toHaveAttribute("aria-selected", "true");

  await page.getByRole("button", { name: "Collapse design dock" }).tap({ timeout: 15_000 });
  const expand = page.getByRole("button", { name: "Expand design dock" });
  await expect(expand).toBeVisible();
  await expand.focus();
  await page.keyboard.press("Enter");
  await expect(palette).toBeVisible();
  await expectDockClear(page);
  await page.screenshot({ path: path.join(evidenceDir, "narrow-expanded.png") });
});

test("a fresh achievement leaves the phone design toggle tappable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startCourse(page, true);
  await page.clock.runFor(32);
  const toast = page.getByTestId("achievement-toast");
  const dock = page.getByTestId("design-dock");
  const expand = dock.getByRole("button", { name: "Expand design dock" });
  await expect(toast).toBeVisible();
  expect(overlaps(await box(toast), await box(expand))).toBe(false);
  expect(overlaps(await box(toast), await box(page.locator(".cc-news")))).toBe(false);
  await expand.tap();
  await page.clock.runFor(32);
  await expect(dock).toHaveAttribute("data-collapsed", "false");
  await expect(toast).toBeVisible();
  await toast.tap();
  await expect(toast).toBeHidden();
  await expect(dock).toHaveAttribute("data-collapsed", "false");
});

test("a fresh phone achievement keeps its 4.2-second lifetime", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const elapsed = await startCourse(page, true);
  const toast = page.getByTestId("achievement-toast");
  await expect(toast).toBeVisible();
  await page.clock.runFor(4_199 - elapsed);
  await expect(toast).toBeVisible();
  await page.clock.runFor(1);
  await expect(toast).toBeHidden();
});

for (const [width, height] of [[1280, 720], [768, 850], [390, 844]]) {
  test(`open planting tray leaves the center and lower approach clickable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await startCourse(page);
    const dock = page.getByTestId("design-dock");
    await dock.getByRole("button", { name: "Expand design dock" }).tap();
    await dock.getByRole("tab", { name: "Nature" }).tap();
    const plant = dock.locator('[role="option"][aria-disabled="false"]').first();
    await plant.tap();
    await expect(plant).toHaveAttribute("aria-selected", "true");
    await expect(dock).toHaveAttribute("data-collapsed", "false");
    await expectDockClear(page);
    const canvas = page.locator(".cc-pixi-stage canvas").first();
    await expect.poll(() => canvas.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return [[.5, .5], [.43, .64], [.32, .69], [.19, .64]].map(([x, y]) =>
        document.elementFromPoint(rect.left + x * rect.width, rect.top + y * rect.height) === element
      );
    })).toEqual([true, true, true, true]);
    await dock.getByTestId("design-placement-details").tap();
    await expect(dock.getByTestId("design-inspector")).toBeVisible();
    await dock.getByTestId("design-placement-details").tap();
    await expect(plant).toHaveAttribute("aria-selected", "true");
    await dock.getByRole("button", { name: "Collapse design dock" }).tap();
    await expect(dock).toHaveAttribute("data-collapsed", "true");
    await expect(page.locator(".cc-live-controls")).toBeVisible();
  });
}
