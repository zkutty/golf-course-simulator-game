import { expect, test, type CDPSession } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

async function readWeekCloseScalar(session: CDPSession, field: "speed" | "week"): Promise<unknown> {
  const { result, exceptionDetails } = await session.send("Runtime.evaluate", {
    expression: `window.__coursecraftTest.weekCloseState().${field}`,
    returnByValue: true,
  });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  if (!Object.prototype.hasOwnProperty.call(result, "value") || result.unserializableValue !== undefined) {
    throw new Error(`Unserializable week-close ${field} observation (${result.type})`);
  }
  return result.value;
}

test("quick start → playable course → live week → save → reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Quick Start" }).click();
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screen)).toBe("game");

  const result = await page.evaluate(() => window.__coursecraftTest!.runGoldenWeek());
  expect(result.rounds).toBeGreaterThan(0);
  expect(result.week).toBe(2);
  expect(Number.isFinite(result.cash)).toBe(true);
  expect(result.afterHash).toBe(result.beforeHash);

  await page.reload();
  const continueButton = page.getByRole("button", { name: "Continue" });
  await expect(continueButton).toBeEnabled();
  await continueButton.click();
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().week)).toBe(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("Sunday closes one authoritative week, pauses, and resumes explicitly", async ({ page }) => {
  const weekCloseSession = await page.context().newCDPSession(page);
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Quick Start" }).click();
    await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screen)).toBe("game");
    const tutorialOffer = page.getByRole("dialog", { name: "First-launch tutorial" });
    if (await tutorialOffer.count()) await tutorialOffer.getByRole("button", { name: "Skip tutorial" }).click();
    await page.evaluate(() => window.__coursecraftTest!.startWeekCloseFixture(3));

    const report = page.getByTestId("week-close-report");
    await expect(report).toBeVisible({ timeout: 15_000 });
    await expect(report.getByText("Week 3 complete")).toBeVisible();
    await expect(report).toHaveAttribute("data-resume-speed", "4x");
    await expect.poll(() => readWeekCloseScalar(weekCloseSession, "speed")).toBe("paused");
    await expect.poll(() => readWeekCloseScalar(weekCloseSession, "week")).toBe(4);
    await page.screenshot({ path: "/tmp/coursecraft-m31-week-close.png", fullPage: true });

    await page.getByTestId("week-close-continue").click();
    await expect(report).toHaveCount(0);
    await expect.poll(() => readWeekCloseScalar(weekCloseSession, "speed")).toBe("4x");
  } finally {
    await weekCloseSession.detach();
  }
});

test("screen flow, hard pause, dirty guard, and save acknowledgement", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New Game" }).click();
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screenBase)).toBe("setup-wizard");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screenBase)).toBe("title");

  await page.getByRole("button", { name: "Quick Start" }).click();
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screenBase)).toBe("in-game");
  const tutorialOffer = page.getByRole("dialog", { name: "First-launch tutorial" });
  if (await tutorialOffer.count()) {
    await tutorialOffer.getByRole("button", { name: "Skip tutorial" }).click();
  }
  await page.evaluate(() => window.__coursecraftTest!.runGoldenWeek());
  // Quick Start uses the Relaxed clock. Confirm the live clock is running,
  // then play through the first 6:20 booking with normal simulation steps.
  const dawn = await page.evaluate(() => window.__coursecraftTest!.state().dayMinute);
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.state().dayMinute)).toBeGreaterThan(dawn);
  await page.evaluate(() => {
    for (let i = 0; i < 8; i++) window.advanceTime!(2_000);
  });
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.state().golferPositions.length), { timeout: 10_000 }).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.state().dirty)).toBe(true);

  const guardBeforeSave = await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(guardBeforeSave).toBe(true);

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pause-overlay")).toBeVisible();
  const frozen = await page.evaluate(() => window.__coursecraftTest!.state());
  expect(frozen.speed).toBe("paused");
  await page.waitForTimeout(600);
  const stillFrozen = await page.evaluate(() => window.__coursecraftTest!.state());
  expect(stillFrozen.dayMinute).toBe(frozen.dayMinute);
  expect(stillFrozen.golferPositions).toEqual(frozen.golferPositions);

  await page.getByRole("button", { name: /save game/i }).click();
  await expect(page.getByText("E2E golden path")).toBeVisible();
  await page.getByRole("button", { name: "Overwrite" }).first().click();
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.state().dirty)).toBe(false);
  const guardAfterSave = await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(guardAfterSave).toBe(false);

  await page.keyboard.press("Escape"); // close save/load, pause remains
  await expect(page.getByTestId("pause-overlay")).toBeVisible();
  await page.keyboard.press("Escape"); // resume
  await expect(page.getByTestId("pause-overlay")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.state().speed)).toBe("4x");
});

test("every checked-in historical save fixture migrates", async ({ page }) => {
  await page.goto("/");
  const fixtures = ["save-v1.json"];
  for (const fixture of fixtures) {
    const text = readFileSync(path.join(process.cwd(), "e2e", "fixtures", fixture), "utf8");
    const result = await page.evaluate(
      (fixtureText) => window.__coursecraftTest!.validateFixture(fixtureText),
      text
    );
    expect(result).toEqual({ ok: true, migratedFrom: 1 });
  }
});

test("options apply live and persist independently across reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Options" }).click();
  await expect(page.getByTestId("options-screen")).toBeVisible();

  await page.getByLabel("Autosave cadence").selectOption("off");
  await page.getByLabel("Default game speed").selectOption("2x");
  await page.getByRole("tab", { name: "Graphics" }).click();
  await page.getByLabel("Animations master").uncheck();
  await page.getByLabel("Resolution scale").fill("0.75");
  await page.getByRole("tab", { name: "Audio" }).click();
  await page.getByLabel("Master volume").fill("0.55");
  await page.getByRole("tab", { name: "Accessibility" }).click();
  await page.getByLabel("Text scale").selectOption("115");
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe("115%");
  await page.getByRole("button", { name: "Done" }).click();

  await page.reload();
  await page.getByRole("button", { name: "Options" }).click();
  await expect(page.getByLabel("Autosave cadence")).toHaveValue("off");
  await expect(page.getByLabel("Default game speed")).toHaveValue("2x");
  await page.getByRole("tab", { name: "Graphics" }).click();
  await expect(page.getByLabel("Animations master")).not.toBeChecked();
  await expect(page.getByLabel("Resolution scale")).toHaveValue("0.75");
  await page.getByRole("tab", { name: "Audio" }).click();
  await expect(page.getByLabel("Master volume")).toHaveValue("0.55");
  await page.getByRole("tab", { name: "Accessibility" }).click();
  await expect(page.getByLabel("Text scale")).toHaveValue("115");
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("coursecraft_app_profile_v5") ?? "null"));
  expect(stored).toMatchObject({ version: 5, gameplay: { autosaveCadence: "off", defaultGameSpeed: "2x" }, accessibility: { textScale: 115 } });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reset Accessibility" }).click();
  await expect(page.getByLabel("Text scale")).toHaveValue("100");
  const reset = await page.evaluate(() => JSON.parse(localStorage.getItem("coursecraft_app_profile_v5") ?? "null"));
  expect(reset.audio.masterVolume).toBe(0.55);
});
test("keyboard-only options, remapping, conflicts, and save/load round-trip", async ({ page }) => {
  await page.goto("/");
  for (let i = 0; i < 8; i++) {
    if (await page.getByRole("button", { name: "Options" }).evaluate((node) => node === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(page.getByRole("button", { name: "Options" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Close options" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("button", { name: "Done" })).toBeFocused();

  await page.getByRole("tab", { name: "Accessibility" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Configure keybindings…" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Rebind Pause / resume" }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("KeyP");
  await expect(page.getByRole("button", { name: "Rebind Pause / resume" })).toHaveText("P");

  await page.getByRole("button", { name: "Rebind Speed 1×" }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("KeyP");
  await expect(page.getByRole("alert")).toContainText("already assigned");
  await page.keyboard.press("Escape");
  await page.getByTestId("keybindings-panel").getByRole("button", { name: "Done" }).focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("options-screen").getByRole("button", { name: "Done" }).focus();
  await page.keyboard.press("Enter");

  await page.getByRole("button", { name: "Quick Start" }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screenBase)).toBe("in-game");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Skip tutorial" }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("KeyP");
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().speed)).toBe("paused");
  await page.keyboard.press("KeyP");
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().speed)).toBe("1x");
  await page.keyboard.press("Control+KeyS");
  await expect(page.locator('.sr-only[role="status"]')).toContainText("Quick save complete");

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /load game/i }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("save-slot-quick-save")).toContainText("Quick Save", { timeout: 30_000 });
  await page.getByTestId("save-slot-quick-save").getByRole("button", { name: "Load", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screenBase)).toBe("in-game");

  await page.reload();
  await page.getByRole("button", { name: "Options" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: "Accessibility" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Configure keybindings…" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Rebind Pause / resume" })).toHaveText("P");
});
test("accessible palettes, patterns, text scaling, and reduced motion apply live", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Options" }).click();
  await page.getByRole("tab", { name: "Accessibility" }).click();
  await page.getByLabel("Terrain patterns").check();
  await page.getByLabel("Reduced motion").check();
  await page.getByLabel("Text scale").selectOption("130");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Quick Start" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.reducedMotion)).toBe("true");
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe("130%");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Skip tutorial" }).click();

  for (const mode of ["deuteranopia", "protanopia", "tritanopia"]) {
    await page.evaluate((colorVision) => {
      const key = "coursecraft_app_profile_v5";
      const profile = JSON.parse(localStorage.getItem(key)!);
      profile.accessibility.colorVision = colorVision;
      localStorage.setItem(key, JSON.stringify(profile));
      window.dispatchEvent(new CustomEvent("coursecraft-profile-change"));
    }, mode);
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.colorVision), { timeout: 30_000 }).toBe(mode);
    await test.info().attach(`terrain-${mode}`, { body: await page.screenshot(), contentType: "image/png" });
  }

  const details = page.getByRole("button", { name: "Details", exact: true });
  if (await details.getAttribute("aria-expanded") === "false") await details.click();
  await page.getByRole("button", { name: "Flyover" }).click();
  await expect(page.getByText("Flyover is disabled while reduced motion is on.")).toBeVisible();
});
