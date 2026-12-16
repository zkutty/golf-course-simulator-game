import { expect, test, type Locator, type Page } from "@playwright/test";

async function checkParent(panel: Locator, page: Page) {
  await expect(panel).toBeVisible();
  const measurements = await panel.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const parent = element.parentElement!.getBoundingClientRect();
    return {
      left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
      parentLeft: parent.left, parentRight: parent.right,
      parentTop: parent.top, parentBottom: parent.bottom,
      width: element.clientWidth, scrollWidth: element.scrollWidth,
      root: getComputedStyle(document.documentElement).fontSize,
    };
  });
  expect(measurements.root).toBe("20.8px");
  expect(measurements.left).toBeGreaterThanOrEqual(measurements.parentLeft - 1);
  expect(measurements.right).toBeLessThanOrEqual(measurements.parentRight + 1);
  expect(measurements.top).toBeGreaterThanOrEqual(measurements.parentTop - 1);
  expect(measurements.bottom).toBeLessThanOrEqual(measurements.parentBottom + 1);
  expect(measurements.right).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(measurements.bottom).toBeLessThanOrEqual(page.viewportSize()!.height);
  expect(measurements.scrollWidth).toBeLessThanOrEqual(measurements.width + 1);
  for (const control of await panel.locator("button:enabled, input:enabled, select:enabled").all()) {
    await control.focus();
    await expect(control).toBeFocused();
    const bounds = await control.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const panel = element.closest(".cc-hole-inspector, .cc-golfer-inspector, [data-testid=live-overview]")!.getBoundingClientRect();
      return { text: element.textContent, rect: rect.toJSON(), panel: panel.toJSON() };
    });
    expect(bounds.rect.left, JSON.stringify(bounds)).toBeGreaterThanOrEqual(bounds.panel.left - 1);
    expect(bounds.rect.right, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.panel.right + 1);
    expect(bounds.rect.top, JSON.stringify(bounds)).toBeGreaterThanOrEqual(bounds.panel.top - 1);
    expect(bounds.rect.bottom, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.panel.bottom + 1);
  }
}

for (const locale of ["en", "pseudo"] as const) {
  test(`ZK-382 inspectors fit actual gameplay parents at 130% ${locale}`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await page.addInitScript((locale) => {
      localStorage.setItem("coursecraft_locale", locale);
      localStorage.setItem("coursecraft_app_profile_v5", JSON.stringify({
        version: 5, tutorialOffered: true, tutorialCompleted: true,
        accessibility: { textScale: 130, reducedMotion: true },
        gameplay: { autosaveCadence: "off" },
      }));
    }, locale);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/?m23Fixture=1");
    const hole = page.locator(".cc-hole-inspector");
    await expect(hole).toBeVisible();
    for (const width of [320, 768]) {
      await page.setViewportSize({ width, height: 800 });
      await checkParent(hole, page);
      await hole.evaluate((element) => { element.scrollTop = 0; });
      await page.screenshot({ path: testInfo.outputPath(`hole-${width}.png`) });
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/?m47Fixture=1");
    await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? "{}").course?.name), { timeout: 45_000 }).toBe("M47 18-Hole Certification Course");
    await page.getByTestId("speed-1x").click();
    const onCourse = () => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? "{}").simulation?.onCourse ?? 0);
    const minRosterSize = 16;
    for (let step = 0; step < 24 && await onCourse() < minRosterSize; step++) {
      await page.evaluate(() => window.advanceTime?.(2_000));
    }
    await expect.poll(onCourse, { timeout: 30_000 }).toBeGreaterThanOrEqual(minRosterSize);
    // The ordered list is a live tee sheet. Pause with the player control
    // so a group finishing or arriving cannot replace a focused row mid-check.
    const pause = page.getByTestId("speed-paused");
    await pause.click();
    await expect(pause).toHaveAttribute("aria-pressed", "true");
    await page.locator('button[aria-label][aria-pressed]').filter({ hasText: "👥" }).click();
    const live = page.getByTestId("live-overview");
    await expect(live).toBeVisible();
    const golferRows = live.locator("button:has(b)");
    expect(await golferRows.count()).toBeGreaterThanOrEqual(minRosterSize);
    for (const width of [320, 768]) {
      await page.setViewportSize({ width, height: 800 });
      await checkParent(live, page);
      // The closed history must not expose hidden actions. Expanding it by
      // keyboard must make the first current guest reachable by Tab.
      const history = live.getByTestId("visit-history");
      const summary = history.locator("summary");
      const visit = history.locator("button").first();
      await expect(visit).toBeHidden();
      await summary.focus();
      await page.keyboard.press("Enter");
      await expect(visit).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(visit).toBeFocused();
      await expect(visit).toBeInViewport();
      await summary.focus();
      await page.keyboard.press("Enter");
      await expect(visit).toBeHidden();
      await expect(summary).toBeFocused();
      await live.evaluate((element) => { element.scrollTop = 0; });
      await page.screenshot({ path: testInfo.outputPath(`live-${width}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await golferRows.first().click();
    const golfer = page.locator(".cc-golfer-inspector");
    await expect(golfer).toBeVisible();
    for (const width of [320, 768]) {
      await page.setViewportSize({ width, height: 800 });
      await checkParent(golfer, page);
      await golfer.evaluate((element) => { element.scrollTop = 0; });
      await page.screenshot({ path: testInfo.outputPath(`golfer-${width}.png`) });
    }
    expect(errors).toEqual([]);
  });
}
