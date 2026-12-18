import { expect, test } from "@playwright/test";

test("shareable vision page links from the title screen and tells the full story", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto("/");
  await page.getByRole("button", { name: /The Vision/ }).click();
  await expect(page).toHaveURL(/[?&]view=vision/);
  await expect(page.getByTestId("vision-page")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Build the course. Shape the world." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Systems that meet on the course." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Play the course you imagined." })).toBeVisible();
  await page.waitForTimeout(1_000);

  const desktop = await page.screenshot({ path: testInfo.outputPath("vision-page-desktop.png") });
  await testInfo.attach("vision-page-desktop", { body: desktop, contentType: "image/png" });

  await page.getByRole("link", { name: "The Systems" }).click();
  await expect(page.locator("#vision-systems")).toBeInViewport();
  await page.waitForTimeout(650);
  await page.screenshot({ path: testInfo.outputPath("vision-page-systems.png") });
  await page.getByRole("link", { name: "Play It" }).click();
  await expect(page.locator("#vision-play")).toBeInViewport();
  await page.locator("#vision-play").evaluate((element) => {
    const scroller = element.closest(".cc-vision");
    if (scroller instanceof HTMLElement) {
      scroller.style.scrollBehavior = "auto";
      scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 72;
    }
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath("vision-page-player-pro-intro.png") });
  await expect(page.getByRole("heading", { name: "Step onto your own fairways" })).toBeVisible();
  await expect(page.getByText("Player Pro · matches · tournaments · growth")).toBeVisible();
  await page.getByRole("heading", { name: "Build a story only you could tell" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("vision-page-player-pro-grid.png") });
  const landscapesLink = page.getByRole("link", { name: "The Landscapes" });
  await landscapesLink.focus();
  await expect(landscapesLink).toBeFocused();
  await landscapesLink.press("Enter");
  await expect(page.locator("#vision-biomes")).toBeInViewport();
  await expect(page.getByRole("heading", { name: "Every landscape asks a different question." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "The CourseCraft foundations" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "More ways to make a course" })).toBeVisible();
  await expect(page.locator(".cc-vision-biome")).toHaveCount(8);
  await expect(page.locator('[data-biome-collection="core"] .cc-vision-biome')).toHaveCount(3);
  await expect(page.locator('[data-biome-collection="expanded"] .cc-vision-biome')).toHaveCount(5);
  await expect(page.locator('[data-biome-id="parkland"]')).toContainText("Parkland");
  await expect(page.locator('[data-biome-id="links"]')).toContainText("Links");
  await expect(page.locator('[data-biome-id="desert"]')).toContainText("Desert");
  await expect(page.locator('[data-biome-id="parkland"] img')).toHaveAttribute("alt", /clear stream, mature trees/i);
  await expect(page.locator('[data-biome-id="links"] img')).toHaveAttribute("alt", /exposed coast with dunes/i);
  await expect(page.locator('[data-biome-id="desert"] img')).toHaveAttribute("alt", /cacti, rocky native planting/i);
  expect(await page.locator(".cc-vision-biome img").evaluateAll((images) => images.every((image) => image.complete && image.naturalWidth > 0))).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("vision-page-biomes.png") });
  await page.locator('[data-biome-collection="expanded"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("vision-page-biomes-expanded-desktop.png") });
  const portrait = page.locator(".cc-vision-caddie-portrait");
  await portrait.scrollIntoViewIfNeeded();
  await expect(portrait.getByRole("img")).toBeVisible();
  await expect(portrait.getByRole("img")).toHaveCSS("background-image", /caddie-portraits/);
  await page.getByRole("link", { name: "The World" }).click();
  await expect(page.locator("#vision-world")).toBeInViewport();
  await page.waitForTimeout(650);
  await page.screenshot({ path: testInfo.outputPath("vision-page-clubhouse.png") });
  await page.getByRole("button", { name: "Back to game" }).first().click();
  await expect(page).not.toHaveURL(/[?&]view=vision/);
  await expect(page.getByRole("button", { name: /The Vision/ })).toBeVisible();

  await page.goto("/?view=vision");
  await expect(page.getByTestId("vision-page")).toBeVisible();
  expect(errors).toEqual([]);
});

test("vision page remains readable on a phone-sized viewport", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?view=vision");
  await expect(page.getByRole("heading", { name: "Build the course. Shape the world." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Buildings with a job to do." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Play the course you imagined." })).toBeVisible();
  await page.waitForTimeout(1_000);

  const mobile = await page.screenshot({ path: testInfo.outputPath("vision-page-mobile.png") });
  await testInfo.attach("vision-page-mobile", { body: mobile, contentType: "image/png" });
  await page.locator("#vision-systems").scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("vision-page-mobile-systems.png") });
  await page.locator("#vision-play").evaluate((element) => {
    const scroller = element.closest(".cc-vision");
    if (scroller instanceof HTMLElement) {
      scroller.style.scrollBehavior = "auto";
      scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 64;
    }
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath("vision-page-mobile-player-pro-intro.png") });
  await page.getByRole("heading", { name: "Every landscape asks a different question." }).scrollIntoViewIfNeeded();
  await expect(page.locator(".cc-vision-biome")).toHaveCount(8);
  await expect(page.locator('[data-biome-collection="core"] .cc-vision-biome')).toHaveCount(3);
  await expect(page.locator('[data-biome-collection="expanded"] .cc-vision-biome')).toHaveCount(5);
  await page.screenshot({ path: testInfo.outputPath("vision-page-mobile-biomes.png") });
  await page.locator('[data-biome-collection="expanded"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("vision-page-biomes-expanded-mobile.png") });
  await page.screenshot({ path: testInfo.outputPath("vision-page-mobile-player-pro-grid.png") });
});

test("vision biome catalog stays complete and readable at a tablet breakpoint", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 820, height: 900 });
  await page.goto("/?view=vision");
  await page.locator("#vision-biomes").scrollIntoViewIfNeeded();
  await expect(page.locator(".cc-vision-biome")).toHaveCount(8);
  expect(await page.locator('[data-biome-id]').evaluateAll((cards) =>
    cards.map((card) => card.getAttribute("data-biome-id")),
  )).toEqual(["parkland", "links", "desert", "tropical-coastal-resort", "temperate-japan", "alpine-mountain", "heathland", "australian-sandbelt"]);
  await page.locator('[data-biome-collection="expanded"]').scrollIntoViewIfNeeded();
  const tablet = await page.screenshot({ path: testInfo.outputPath("vision-page-biomes-expanded-tablet.png") });
  await testInfo.attach("vision-page-biomes-tablet", { body: tablet, contentType: "image/png" });
});

test("vision gallery serves the branded Parkland and Desert art responsively", async ({ page }, testInfo) => {
  const viewports = [
    { name: "phone", width: 390, height: 844, suffix: "-mobile.jpg" },
    { name: "tablet", width: 820, height: 900, suffix: ".jpg" },
    { name: "laptop", width: 1280, height: 800, suffix: ".jpg" },
    { name: "wide-desktop", width: 1680, height: 1050, suffix: ".jpg" },
  ];

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto("/?view=vision");
    const gallery = page.locator("#vision-biomes");
    await gallery.scrollIntoViewIfNeeded();
    await expect(page.locator(".cc-vision-biome")).toHaveCount(8);

    for (const biome of ["parkland", "desert"]) {
      const image = page.locator(`[data-biome-id="${biome}"] img`);
      await image.scrollIntoViewIfNeeded();
      await expect(image).toHaveJSProperty("complete", true);
      await expect(image).toHaveJSProperty("naturalWidth", viewport.name === "phone" ? 768 : 1536);
      await expect(image).toHaveJSProperty("naturalHeight", viewport.name === "phone" ? 432 : 864);
      expect(await image.evaluate(
        (element, expectedPath) => {
          const source = new URL(element.currentSrc);
          return source.pathname.endsWith(expectedPath) && source.searchParams.has("v");
        },
        `/vision/${biome}${viewport.suffix}`,
      )).toBe(true);
    }

    await page.locator('[data-biome-id="parkland"]').scrollIntoViewIfNeeded();
    const screenshot = await page.screenshot({ path: testInfo.outputPath("zk-756", `vision-gallery-${viewport.name}.png`) });
    await testInfo.attach(`vision-gallery-${viewport.name}`, { body: screenshot, contentType: "image/png" });
  }
});

test("vision gallery keeps a branded fallback when artwork is unavailable", async ({ page }, testInfo) => {
  await page.route((url) => url.pathname.endsWith("/vision/parkland.jpg"), (route) => route.abort());
  await page.goto("/?view=vision");
  const parkland = page.locator('[data-biome-id="parkland"]');
  await parkland.scrollIntoViewIfNeeded();
  await expect(parkland).toHaveAttribute("data-image-state", "unavailable");
  await expect(parkland.locator("picture")).toHaveAttribute("data-fallback", "CourseCraft landscape artwork temporarily unavailable");
  await expect(parkland.locator("img")).toHaveAttribute("hidden", "");
  const screenshot = await parkland.screenshot({ path: testInfo.outputPath("zk-756", "vision-gallery-fallback.png") });
  await testInfo.attach("vision-gallery-fallback", { body: screenshot, contentType: "image/png" });
});
