import { expect, test } from "@playwright/test";

test("live overview separates banked cash from booked fees and estimated closing costs", async ({ page }) => {
  await page.goto("/?m47Fixture=1");
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? "{}").course?.name))
    .toBe("M47 18-Hole Certification Course");
  await page.getByTestId("speed-1x").click();
  for (let i = 0; i < 4; i++) await page.evaluate(() => window.advanceTime?.(2_000));
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).simulation.onCourse)).toBeGreaterThan(0);
  await page.getByTestId("speed-paused").click();
  const cash = () => page.evaluate(() => JSON.parse(window.render_game_to_text!()).economy.cash);
  const before = await cash();
  await page.getByRole("button", { name: "Open live overview" }).click();
  const estimate = page.getByTestId("closing-estimate");
  await expect(estimate).toBeVisible();
  const amounts = await estimate.locator("dd").allTextContents();
  const [collected, booked, costs, net] = amounts.map(value => Number(value.replace(/[^0-9.-]/g, "")));
  expect(collected).toBeGreaterThan(0);
  expect(booked).toBeGreaterThan(0);
  expect(costs).toBeGreaterThan(0);
  expect(Math.abs(collected + booked - costs - net)).toBeLessThanOrEqual(2);
  await estimate.locator("summary").click();
  await expect(estimate).toContainText("when golfers start");
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(estimate).toBeInViewport();
    expect(await estimate.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.getByTestId("live-overview").screenshot({ path: test.info().outputPath("close-" + width + ".png") });
  }
  expect(await cash()).toBe(before);
});
