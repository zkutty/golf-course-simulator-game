import { expect, test } from "@playwright/test";

function cameraState() {
  return JSON.parse(window.render_game_to_text?.() ?? "{}").camera;
}

test("ZK-471 Details and the grid preserve framing while explicit overview remains available", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?m20Fixture=1&m20Theme=parkland");
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screen), {
    timeout: 90_000,
  }).toBe("game");
  await expect(page.getByTestId("course-renderer-loading")).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest?.viewport())).toBeTruthy();

  await expect(page.getByRole("button", { name: "Cozy", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Architect", exact: true })).toHaveCount(0);
  const initialCamera = await page.evaluate(cameraState);
  const details = page.getByRole("button", { name: "Details", exact: true });
  await details.click();
  await expect(details).toHaveAttribute("aria-expanded", "true");
  const detailsCamera = await page.evaluate(cameraState);
  expect(detailsCamera.center).toEqual(initialCamera.center);
  expect(detailsCamera.zoom).toBe(initialCamera.zoom);

  const grid = page.getByRole("checkbox", { name: "Grid", exact: true });
  await grid.check();
  await expect.poll(() => page.evaluate(cameraState)).toMatchObject({ viewMode: "ARCHITECT" });
  const gridCamera = await page.evaluate(cameraState);
  expect(gridCamera.center).toEqual(initialCamera.center);
  expect(gridCamera.zoom).toBe(initialCamera.zoom);

  await grid.uncheck();
  await expect.poll(() => page.evaluate(cameraState)).toMatchObject({ viewMode: "COZY" });
  const ungriddedCamera = await page.evaluate(cameraState);
  expect(ungriddedCamera.center).toEqual(initialCamera.center);
  expect(ungriddedCamera.zoom).toBe(initialCamera.zoom);
  await details.click();
  await expect(details).toHaveAttribute("aria-expanded", "false");

  await page.keyboard.press("f");
  await expect.poll(() => page.evaluate(cameraState)).toMatchObject({ viewMode: "COZY" });
  const overviewCamera = await page.evaluate(cameraState);
  expect(overviewCamera.zoom).toBeLessThanOrEqual(initialCamera.zoom);
  expect(overviewCamera.visibleEstateBounds).toBeTruthy();

  const shot = await page.screenshot({ fullPage: true });
  await testInfo.attach("zk470-471-camera-overview", {
    body: shot,
    contentType: "image/png",
  });

  expect(errors).toEqual([]);
});
