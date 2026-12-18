import { test, expect, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import type { currentShotEvidenceText } from "../src/game/live/currentShotEvidence";

type ObservedGolfer = {
  id: number;
  segment: string;
  ballMotion: null | { active: boolean; identity: { shotId: string } };
  shotEvidence: ReturnType<typeof currentShotEvidenceText>;
};

const state = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? "{}"));
const saved = (page: Page) => page.evaluate(async (path) => (await import(path)).loadSlot("quick-save"), "/src/utils/saveStore.ts");
// At 1× an 80 ms tick is shorter than the shortest flight.
const tick = (page: Page) => page.evaluate(() => window.__coursecraftTest!.advanceLiveClock(80, "1x"));
const maxTicks = 250;
const quickSave = async (page: Page) => {
  const announcement = page.locator('.sr-only[role="status"]');
  const previousSequence = Number(await announcement.getAttribute("data-announcement-sequence"));
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("Control+KeyS");
  await expect.poll(async () => Number(await announcement.getAttribute("data-announcement-sequence")))
    .toBeGreaterThan(previousSequence);
  await expect(announcement).toContainText("Quick save complete");
};

test("current-shot channel follows actual live action and survives keyboard save/reload", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/?m47Fixture=1");
  const play = page.getByTestId("speed-1x");
  const pause = page.getByTestId("speed-paused");
  await expect(play).toBeVisible();
  await play.focus();
  await page.keyboard.press("Enter");
  await expect(play).toHaveAttribute("aria-pressed", "true");
  // Freeze the clock before sampling so the first save still captures the flight.
  await pause.focus();
  await page.keyboard.press("Enter");
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  let flight: { id: number; shotId: string } | undefined;
  for (let i = 0; i < maxTicks; i++) {
    await tick(page);
    const golfers: ObservedGolfer[] = (await state(page)).golfers;
    const golfer = golfers.find(({ segment, ballMotion, shotEvidence }) =>
      segment === "flight" && ballMotion?.active && shotEvidence.phase === "intent" &&
      shotEvidence.shotId === ballMotion.identity.shotId,
    );
    if (golfer?.ballMotion) {
      flight = { id: golfer.id, shotId: golfer.ballMotion.identity.shotId };
      break;
    }
  }
  expect(flight, "a visible live flight is required").toBeDefined();
  const { id: flyingId, shotId } = flight!;
  const during = await state(page);
  await page.screenshot({ path: info.outputPath("live-flight.png"), fullPage: true });
  await quickSave(page);
  const beforeSave = await saved(page);
  const before = beforeSave.live.state.golfers.find((g: { id: number }) => g.id === flyingId);
  expect(beforeSave.live.speed).toBe("paused");
  expect(before?.segments[before.segIndex]).toMatchObject({ kind: "flight", shotId });
  let observedResult = false;
  for (let i = 0; i < maxTicks; i++) {
    await tick(page);
    const golfers: ObservedGolfer[] = (await state(page)).golfers;
    const evidence = golfers.find((golfer) => golfer.id === flyingId)?.shotEvidence;
    observedResult = evidence?.phase === "result" && evidence.truth.id === shotId;
    if (observedResult) break;
  }
  expect(observedResult, "a completed observed shot must yield a result").toBe(true);
  await quickSave(page);
  const afterSave = await saved(page);
  const after = afterSave.live.state.golfers.find((g: { id: number }) => g.id === flyingId);
  expect(afterSave.live.speed).toBe("paused");
  expect(after?.segIndex).toBeGreaterThan(before.segIndex);
  await page.getByRole("button", { name: "Open live overview" }).click();
  await page.getByTestId("live-overview").locator("button:has(b)").filter({ hasText: after.name }).click();
  const inspector = page.locator(".cc-golfer-inspector");
  const follow = inspector.locator("button.cc-golfer-follow[aria-pressed]");
  await expect(follow).toHaveAccessibleName(/follow/i);
  await follow.focus();
  await expect(follow).toBeFocused();
  const channel = page.getByTestId("golfer-shot-evidence");
  await expect(channel).toHaveCount(1);
  await expect(channel).toHaveAccessibleName("Selected golfer shot evidence");
  const selected = (await state(page)).selectedGolferEvidence;
  expect(selected.golferId).toBe(flyingId);
  expect(selected.channel.phase).toBe("result");
  expect(selected.channel.truth.id).toBe(shotId);
  await expect(channel).toHaveAttribute("data-phase", selected.channel.phase);
  const selectedTelemetry = (await state(page)).golfers.find((g: { id: number }) => g.id === selected.golferId);
  expect(selectedTelemetry.shotEvidence).toEqual(selected.channel);
  if (selected.channel.phase === "result") {
    expect(selectedTelemetry.latestRuling).not.toBeNull();
    expect(selected.channel.truth.appliedWind).toEqual(selectedTelemetry.latestSharedOutcome.appliedWind);
    await expect(channel).toContainText("penalty stroke(s)");
    await expect(channel).toContainText("Applied carry response:");
    await expect(channel).toContainText(/(headwind|tailwind|neutral)/);
    await expect(channel).toContainText("Centerline shift:");
  } else {
    expect(selectedTelemetry.latestRuling).toBeNull();
    expect(selectedTelemetry.latestSharedOutcome).toBeNull();
  }
  await channel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("single-channel.png"), fullPage: true });
  await page.reload();
  await expect(page.getByTestId("speed-1x")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /load game/i }).focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("save-slot-quick-save").getByRole("button", { name: "Load", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screenBase)).toBe("in-game");
  const savedPositions = afterSave.live.state.golfers.map(
    (g: { id: number; pos: { x: number; y: number } }) => [g.id, g.pos.x, g.pos.y],
  );
  // The screen shell becomes visible before the loaded live snapshot finishes
  // its state/status refresh. Keep exact equality, but wait for that boundary.
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().golferPositions)).toEqual(savedPositions);
  expect((await saved(page)).live.state.golfers.find((g: { id: number }) => g.id === flyingId).shotOutcomes).toEqual(after.shotOutcomes);
  const reloaded = await state(page);
  expect(reloaded.golfers.find((g: { id: number }) => g.id === selected.golferId).shotEvidence).toEqual(selected.channel);
  expect(reloaded.golfers.find((g: { id: number }) => g.id === selected.golferId).latestSharedOutcome.appliedWind).toEqual(selectedTelemetry.latestSharedOutcome.appliedWind);
  await page.screenshot({ path: info.outputPath("reloaded.png"), fullPage: true });
  writeFileSync(info.outputPath("evidence.json"), JSON.stringify({ during, before, after, selected, reloaded, errors }, null, 2));
  expect(errors).toEqual([]);
});
