import { manualPower, selectIllustratedShot, showShotOptions } from "./player-shot-controls";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import { assertUncoveredRoi, captureClock, installCaptureClock } from "./retained-shot-capture-clock";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { sampleRetainedShotMotion, type RetainedShotMotionV1 } from "../src/game/rules/shotMotion";
import { worldToIso, type IsoRotation } from "../src/game/render/iso";
import type { PlayerShotRenderDiagnostics } from "../src/ui/renderer/scenes/overlaysDiagnosticsScene";

// Only initial course/career setup uses a fixture. Every round start, aim,
// selection, commit, pause, skip and completion below uses the actual UI.
const textState = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? "{}"));
const roundState = async (page: Page) => (await textState(page)).playerPro.activeRound;
const playback = (page: Page) => page.evaluate(() => (window as unknown as { __ccPlayerShotPlayback?: PlayerShotRenderDiagnostics }).__ccPlayerShotPlayback ?? null);

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  return errors;
}

async function enterRound(page: Page, shotStyles = true, pseudo = false, fitWholeCourse = true, scenario?: "woodland" | "slopes") {
  await page.getByRole("button", { name: pseudo ? /Qüïçk Stárt/ : "Quick Start", exact: !pseudo }).click();
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screen)).toBe("game");
  const tutorial = page.getByRole("dialog", { name: pseudo ? /Fïrst-láüñçh tütôrïál/ : "First-launch tutorial" });
  if (await tutorial.count()) await tutorial.getByRole("button", { name: pseudo ? /Skïp tütôrïál/ : "Skip tutorial" }).click();
  await page.evaluate(({ highSkill, terrain }) => window.__coursecraftTest!.setPlayerProFixture(highSkill ? { shotStyles: true, scenario: terrain } : undefined), { highSkill: shotStyles, terrain: scenario });
  await page.getByTestId("workspace-operate").click();
  await page.getByTestId("open-player-pro").click();
  await page.getByTestId("player-pro-tab-play").click();
  await page.getByTestId("start-player-round").click();
  await expect(page.getByTestId("player-shot-hud")).toBeVisible();
  await expect.poll(async () => (await roundState(page))?.phase).toBe("awaiting_shot");
  await expect.poll(() => page.evaluate(() => Boolean(window.__coursecraftPixiTest))).toBe(true);
  if (fitWholeCourse) await page.evaluate(() => window.__coursecraftPixiTest!.fitWholeCourse());
}

async function aimForward(page: Page, touch = false) {
  const round = await roundState(page);
  const target = { x: Math.min(54, round.ball.x + 14), y: 8 };
  const screen = await page.evaluate((at) => window.__coursecraftPixiTest!.tileToScreen(at.x, at.y), target);
  if (!screen) throw new Error("Aim target has no visible projection");
  const stage = page.locator(".cc-pixi-stage");
  if (touch) await stage.tap({ position: screen });
  else await stage.click({ position: screen });
  await expect.poll(async () => (await roundState(page)).aim?.x).not.toBeNull();
  const picked = (await roundState(page)).aim;
  expect(Math.abs(picked.x - target.x)).toBeLessThan(1);
  expect(Math.abs(picked.y - target.y)).toBeLessThan(1);
}

async function savedPendingMotion(page: Page, shotId: string): Promise<RetainedShotMotionV1 | null> {
  return page.evaluate(async (id) => {
    const path = "/src/utils/saveStore.ts";
    const repository = await import(path);
    const slots = await repository.listSlots();
    for (const slot of slots) {
      const saved = await repository.loadSlot(slot.id);
      const shot = saved?.world.playerPro?.activeRound?.pendingShot;
      if (shot?.id === id) return shot.sharedOutcome?.motion ?? null;
    }
    return null;
  }, shotId);
}

type BackgroundResult<T> = { ok: true; value: T } | { ok: false; error: unknown };
function settle<T>(pending: Promise<T>): Promise<BackgroundResult<T>> {
  return pending.then((value) => ({ ok: true, value }), (error: unknown) => ({ ok: false, error }));
}
function resolved<T>(result: BackgroundResult<T>): T {
  if (!result.ok) throw result.error;
  return result.value;
}
async function captureAirborne(page: Page, info: TestInfo, progress: number, index: number, phase: "airborne" | "rollout" = "airborne",
  ready = () => captureClock(page).acquire(progress, phase), verifySave?: () => Promise<void>) {
  await ready();
  const clock = captureClock(page);
  const pauseProof = await clock.nativePause();
  const frozen = pauseProof.frame!;
  const remainingBudget = () => clock.remainingFreezeBudget();
  await verifySave?.();
  await expect.poll(async () => (await playback(page))?.progress, { timeout: remainingBudget() }).toBe(frozen.progress);
  await expect.poll(() => savedPendingMotion(page, frozen.shotId)).not.toBeNull();
  const motion = (await savedPendingMotion(page, frozen.shotId))!;
  const state = await textState(page);
  const expected = sampleRetainedShotMotion(motion, frozen.motionProgress)!;
  expect(frozen.phase).toBe(phase);
  expect(frozen.point.x).toBeCloseTo(expected.point.x, 7);
  expect(frozen.point.y).toBeCloseTo(expected.point.y, 7);
  expect(frozen.heightYards).toBeCloseTo(expected.heightYards, 7);
  const iso = worldToIso(expected.point.x + .5, expected.point.y + .5, expected.heightYards / 2.5, state.camera.rotation as IsoRotation);
  expect(frozen.ball.x).toBeCloseTo(iso.x, 6);
  expect(frozen.ball.y).toBeCloseTo(iso.y, 6);
  if (phase === "airborne") expect(frozen.ball.y).toBeLessThan(frozen.shadow.y);
  else expect(frozen.ball.y).toBeCloseTo(frozen.shadow.y, 6);
  const transform = await page.evaluate(() => window.__coursecraftPixiTest!.cameraTransform());
  if (!transform) throw new Error("Missing renderer camera transform");
  const canvas = page.locator(".cc-pixi-stage canvas");
  const bounds = await canvas.boundingBox();
  if (!bounds) throw new Error("Missing committed canvas");
  const pausedOverlay = await clock.clearView(`${phase}-${index}`, pauseProof);
  const body = await canvas.screenshot({ path: info.outputPath(`${phase}-${index}.png`) });
  await info.attach(`${phase}-${index}`, { body, contentType: "image/png" });
  const pixels = PNG.sync.read(body);
  const x = ((frozen.ball.x - transform.world.pivot.x) * transform.world.scale.x + transform.world.position.x) * pixels.width / bounds.width;
  const y = ((frozen.ball.y - 2 - transform.world.pivot.y) * transform.world.scale.y + transform.world.position.y) * pixels.height / bounds.height;
  expect(x).toBeGreaterThan(4);
  expect(x).toBeLessThan(pixels.width - 4);
  expect(y).toBeGreaterThan(4);
  expect(y).toBeLessThan(pixels.height - 4);
  await assertUncoveredRoi(page, { x, y }, 3, pixels, bounds);
  let visibleBallPixels = 0;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const offset = (Math.round(y + dy) * pixels.width + Math.round(x + dx)) * 4;
    // Actual clear-view compositor pixels at the exact native-paused pose.
    // The original radius and neutral-ball RGB predicate remain unchanged.
    const rgb = [pixels.data[offset], pixels.data[offset + 1], pixels.data[offset + 2]];
    if (Math.min(...rgb) > 70 && Math.max(...rgb) - Math.min(...rgb) < 25) visibleBallPixels++;
  }
  expect(visibleBallPixels, "visible ball must occupy its retained projected position in the clear composited canvas").toBeGreaterThan(0);
  const record = { style: motion.identity.style, frozen, motion, motionIdentity: motion.identity, expected, camera: state.camera, transform, viewport: page.viewportSize(), compositedPauseBackdrop: false, pausedOverlay, visibleBallPixels, imageHash: createHash("sha256").update(body).digest("hex") };
  return record;
}

async function chooseStyle(page: Page, club: string, style: string, pointerAim = true) {
  if (!pointerAim) await page.getByTestId("player-shot-hud").getByRole("button", { name: "Use caddie line" }).click();
  await page.getByTestId("player-shot-club").selectOption(club);
  await selectIllustratedShot(page, style);
  const power = await manualPower(page);
  await power.focus();
  await page.keyboard.press("Home");
  await expect(power).toHaveValue("25");
  if (pointerAim) await aimForward(page);
  await expect(page.getByTestId("commit-player-shot")).toBeEnabled();
}

async function keepShotVisibleBesidePauseMenu(page: Page) {
  // Actual middle-button camera input keeps the moving ball visible beside the
  // pause dialog. The readonly projection is used only to aim the pan gesture.
  for (let step = 0; step < 5; step++) {
    const ball = (await roundState(page)).ball;
    const point = await page.evaluate((at) => window.__coursecraftPixiTest!.tileToScreen(at.x, at.y), ball);
    const bounds = await page.locator(".cc-pixi-stage").boundingBox();
    if (!point || !bounds) throw new Error("Shot camera projection is unavailable");
    if (Math.abs(point.x - 330) < 30 && Math.abs(point.y - 420) < 30) return;
    await page.mouse.move(bounds.x + 320, bounds.y + 420);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(bounds.x + 320 + Math.max(-180, Math.min(180, 330 - point.x)),
      bounds.y + 420 + Math.max(-150, Math.min(150, 420 - point.y)), { steps: 4 });
    await page.mouse.up({ button: "middle" });
    await page.waitForFunction(() => {
      const camera = window.__coursecraftPixiTest!.cameraTransform()?.camera;
      return camera && Math.abs(camera.center.x - camera.targetCenter.x) < .01
        && Math.abs(camera.center.y - camera.targetCenter.y) < .01;
    });
  }
}

async function waitForCommittedStyle(page: Page, style: string, before: number) {
  await expect.poll(async () => (await roundState(page)).phase).not.toBe("flight");
  const after = await roundState(page);
  expect(after.strokes).toBe(before + 1);
  expect(after.recentTrace.shotStyle).toBe(style);
  return after;
}

test("shot styles commit actual UI input and retained motion owns visible airborne frames", async ({ page }, info) => {
  const errors = watchErrors(page);
  const clock = await installCaptureClock(page, info, { maxRuns: 512, maxLogicalMs: 50000 });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await enterRound(page);
  await page.getByTestId("player-shot-club").selectOption("Driver");
  await showShotOptions(page);
  for (const unavailable of ["high_spin", "pitch"]) {
    await expect(page.getByTestId("player-shot-style-" + unavailable)).toHaveCount(0);
  }
  await page.getByTestId("player-shot-club").selectOption("7 Iron");
  const highSpinButton = page.getByTestId("player-shot-style-high_spin");
  await highSpinButton.focus();
  await page.keyboard.press("Enter");
  await expect(highSpinButton).toHaveAttribute("aria-pressed", "true");
  await showShotOptions(page);
  await expect(page.getByTestId("player-shot-flight-high")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("player-shot-flight-low").focus();
  await page.keyboard.press("Enter");
  await expect(highSpinButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("player-shot-flight-high")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#player-shot-flight-constraint")).toContainText("requires high");
  await showShotOptions(page, false);
  const origin = await page.evaluate(() => window.__coursecraftPixiTest!.tileToScreen(4, 8));
  const stageBounds = await page.locator(".cc-pixi-stage").boundingBox();
  if (!origin || !stageBounds) throw new Error("Shot camera target is unavailable");
  await page.mouse.move(stageBounds.x + origin.x, stageBounds.y + origin.y);
  const initialNativeZoom = await page.evaluate(() => {
    const camera = window.__coursecraftPixiTest!.cameraTransform()?.camera;
    return camera ? { zoom: camera.zoom, targetZoom: camera.targetZoom } : null;
  });
  expect(initialNativeZoom).not.toBeNull();
  let nativeWheelCount = 0;
  for (let notch = 0; notch < 8; notch++) {
    await page.waitForFunction(() => {
      const camera = window.__coursecraftPixiTest!.cameraTransform()?.camera;
      return camera && Math.abs(camera.zoom - camera.targetZoom) < .0001;
    });
    const zoom = await page.evaluate(() => window.__coursecraftPixiTest!.cameraTransform()?.camera.zoom ?? 0);
    if (zoom >= .65) break;
    await page.mouse.wheel(0, -120);
    nativeWheelCount++;
    await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.cameraTransform()?.camera.zoom ?? 0)).toBeGreaterThan(zoom + .02);
  }
  await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.cameraTransform()?.camera.zoom ?? 0)).toBeGreaterThan(.64);
  await page.waitForFunction(() => {
    const camera = window.__coursecraftPixiTest!.cameraTransform()?.camera;
    return camera && Math.abs(camera.zoom - camera.targetZoom) < .001
      && Math.abs(camera.center.x - camera.targetCenter.x) < .01
      && Math.abs(camera.center.y - camera.targetCenter.y) < .01;
  });
  await clock.holdQuiescent("player");
  await chooseStyle(page, "7 Iron", "straight_run");
  const aimedRound = await roundState(page);
  const originalTarget = { x: Math.min(54, aimedRound.ball.x + 14), y: 8 };
  const nativeAimReadiness = await page.evaluate((target) => {
    const stage = document.querySelector<HTMLElement>(".cc-pixi-stage");
    const canvas = stage?.querySelector("canvas");
    const projected = window.__coursecraftPixiTest!.tileToScreen(target.x, target.y);
    const bounds = stage?.getBoundingClientRect();
    const camera = window.__coursecraftPixiTest!.cameraTransform()?.camera;
    if (!stage || !canvas || !projected || !bounds || !camera) throw new Error("Native aim readiness geometry is unavailable");
    const finite = Number.isFinite(projected.x) && Number.isFinite(projected.y);
    const inside = finite && projected.x >= 0 && projected.x < bounds.width && projected.y >= 0 && projected.y < bounds.height;
    const hit = inside ? document.elementFromPoint(bounds.x + projected.x, bounds.y + projected.y) : null;
    return { originalTarget: target, projectedTarget: projected,
      stageBounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
      finalNativeZoom: { zoom: camera.zoom, targetZoom: camera.targetZoom },
      hitIdentity: { tagName: hit?.tagName ?? null, testId: hit?.getAttribute("data-testid") ?? null,
        ariaLabel: hit?.getAttribute("aria-label") ?? null },
      uncovered: inside && hit === canvas };
  }, originalTarget);
  expect(nativeAimReadiness.uncovered, "original native aim target is uncovered by the canvas after the actual click").toBe(true);
  await info.attach("fullstyles-native-zoom-readiness", { body: JSON.stringify({ initialNativeZoom, nativeWheelCount,
    ...nativeAimReadiness }), contentType: "application/json" });
  await expect(page.getByTestId("player-shot-rules-preview")).toHaveCount(0);
  await expect(page.getByTestId("player-shot-auto-putt-preview")).toHaveCount(0);
  const before = await roundState(page);
  const firstPhase = () => clock.acquire(.12, "airborne");
  const captures = [];
  await page.getByTestId("commit-player-shot").click();
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("Control+KeyS");
  const verifyFirstSave = () => expect.poll(async () => {
    await clock.flushTimers();
    return page.locator('.sr-only[role="status"]').textContent();
  }).toContain("Quick save complete");
  for (const [index, progress] of [.12, .32, .54].entries()) captures.push(await captureAirborne(page, info, progress, index,
    "airborne", index === 0 ? firstPhase : undefined, index === 0 ? verifyFirstSave : undefined));
  expect(new Set(captures.map((capture) => capture.imageHash)).size).toBe(3);
  expect(new Set(captures.map((capture) => JSON.stringify(capture.frozen.point))).size).toBe(3);
  await clock.completeNaturally();
  const first = await waitForCommittedStyle(page, "straight_run", before.strokes);
  const authority = captures[0].motion;
  expect(first.recentTrace.physicalRest).toEqual(authority.physicalRest.point);
  await page.screenshot({ path: info.outputPath("first-shot-rest.png"), fullPage: true });

  const committed = [];
  const styledCaptures = [];
  for (const [club, value] of [["7 Iron", "high_spin"], ["Pitching Wedge", "pitch"], ["5 Iron", "draw"], ["7 Iron", "fade"], ["Chip", "chip"], ["5 Iron", "punch"], ["Pitching Wedge", "flop"], ["Putter", "putt"]]) {
    await chooseStyle(page, club, value, false);
    await keepShotVisibleBesidePauseMenu(page);
    const count = (await roundState(page)).strokes;
    await page.getByTestId("commit-player-shot").click();
    await expect(page.getByTestId("skip-player-shot")).toBeVisible();
    if (["high_spin", "pitch", "draw", "fade"].includes(value)) {
      styledCaptures.push(await captureAirborne(page, info, .30, 3 + styledCaptures.length));
    } else if (value === "chip" || value === "putt") {
      styledCaptures.push(await captureAirborne(page, info, value === "chip" ? .74 : .15, 3 + styledCaptures.length, "rollout"));
    }
    await page.getByTestId("skip-player-shot").click();
    await clock.run(16, "render original styled native Skip");
    const result = await waitForCommittedStyle(page, value, count);
    committed.push(result.recentTrace);
  }
  const highSpin = styledCaptures.find((capture) => capture.style === "high_spin")!;
  const draw = styledCaptures.find((capture) => capture.style === "draw")!;
  const fade = styledCaptures.find((capture) => capture.style === "fade")!;
  expect(highSpin.motion.facts.launchAngleDegrees!).toBeGreaterThan(captures[0].motion.facts.launchAngleDegrees!);
  expect(highSpin.motion.flight!.geometry.apexHeightYards).toBeGreaterThan(captures[0].motion.flight!.geometry.apexHeightYards);
  expect(draw.motion.flight!.geometry.curve!.lateralOffsetTiles * fade.motion.flight!.geometry.curve!.lateralOffsetTiles).toBeLessThan(0);
  expect(styledCaptures.map((capture) => capture.style)).toEqual(["high_spin", "pitch", "draw", "fade", "chip", "putt"]);
  writeFileSync(info.outputPath("shot-style-evidence.json"), JSON.stringify({ setupOnlyFixture: "shotStyles", seed: 360037, viewport: page.viewportSize(), captures, styledCaptures, committed, errors }, null, 2));
  expect(errors).toEqual([]);
  await clock.finalize();
});

test("native real-time retained shot advances visibly and completes once", async ({ page }, info) => {
  // Deliberately no Clock: passive browser observation spans normal native play.
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await enterRound(page);
  await chooseStyle(page, "7 Iron", "straight_run");
  const before = await roundState(page);
  const observed = settle(page.evaluate((beforeStrokes) => new Promise<{
    frames: PlayerShotRenderDiagnostics[];
    shotId: string;
    completedStrokes: number;
  }>((resolve, reject) => {
    const frames: PlayerShotRenderDiagnostics[] = [];
    let shotId: string | undefined;
    let request = 0;
    const timeout = setTimeout(() => {
      cancelAnimationFrame(request);
      reject(new Error("Real-time native shot did not naturally complete within 30000ms"));
    }, 30000);
    const tick = () => {
      const state = JSON.parse(window.render_game_to_text?.() ?? "{}");
      const round = state.playerPro?.activeRound;
      const frame = (window as unknown as { __ccPlayerShotPlayback?: PlayerShotRenderDiagnostics }).__ccPlayerShotPlayback;
      const driver = round?.presentation;
      if (round?.pendingShot?.id) shotId ??= round.pendingShot.id;
      if (shotId && frame?.shotId === shotId && driver?.shotId === shotId
        && driver.progress === frame.progress && frame.phase !== "address"
        && frames.at(-1)?.progress !== frame.progress) frames.push(structuredClone(frame));
      if (shotId && round?.phase !== "flight" && round?.pendingShot === null && round?.recentTrace?.id === shotId) {
        clearTimeout(timeout);
        if (round.strokes !== beforeStrokes + 1) reject(new Error("Real-time completion scored a different stroke count"));
        else resolve({ frames, shotId, completedStrokes: round.strokes });
        return;
      }
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
  }), before.strokes));
  let observation: Awaited<typeof observed>;
  try {
    await page.getByTestId("commit-player-shot").click();
  } finally {
    // Even a native commit failure owns and awaits its bounded observation.
    observation = await observed;
  }
  const actual = resolved(observation);
  expect(new Set(actual.frames.map((frame) => frame.progress)).size).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("Control+KeyS");
  await expect(page.locator('.sr-only[role="status"]')).toContainText("Quick save complete");
  const saved = await page.evaluate(async () => {
    const path = "/src/utils/saveStore.ts";
    return (await import(path)).loadSlot("quick-save");
  });
  const completed = saved.world.playerPro.activeRound;
  const shot = completed.shots.at(-1);
  const motion = shot.sharedOutcome.motion as RetainedShotMotionV1;
  expect(saved.world.runSeed).toBe(360037);
  expect(shot.id).toBe(actual.shotId);
  expect(motion.identity.shotId).toBe(actual.shotId);
  expect(completed.phase).not.toBe("flight");
  expect(completed.pendingShot).toBeNull();
  expect(completed.strokes).toBe(before.strokes + 1);
  expect(completed.penalties).toBe(before.penalties + shot.penaltyStrokes);
  expect(completed.shots.filter((shot: { id: string }) => shot.id === actual.shotId)).toHaveLength(1);
  for (const frame of actual.frames) {
    const expected = sampleRetainedShotMotion(motion, frame.motionProgress)!;
    expect(frame.phase).toBe(expected.phase);
    expect(frame.point.x).toBeCloseTo(expected.point.x, 7);
    expect(frame.point.y).toBeCloseTo(expected.point.y, 7);
    expect(frame.heightYards).toBeCloseTo(expected.heightYards, 7);
  }
  const after = await waitForCommittedStyle(page, "straight_run", before.strokes);
  expect(after.recentTrace.id).toBe(actual.shotId);
  expect(after.strokes).toBe(actual.completedStrokes);
  writeFileSync(info.outputPath("native-real-time-retained-shot.json"), JSON.stringify({ actual, saved, errors }, null, 2));
  expect(errors).toEqual([]);
});

test("default career explains learned skill gates in shot details", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await enterRound(page, false);
  await page.getByTestId("player-shot-club").selectOption("7 Iron");
  await expect(page.getByTestId("player-shot-style-high_spin")).toHaveCount(0);
  await page.getByTestId("player-shot-details").locator("summary").first().click();
  await page.getByText("Style availability and requirements", { exact: true }).click();
  await expect(page.getByTestId("player-shot-details")).toContainText("Requires Irons 62");
  await page.screenshot({ path: info.outputPath("locked-style-requirements.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test.describe("touch and accessibility", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("pseudo muted reduced-motion 200% text preserves touch commit and bounds", async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Options", exact: true }).tap();
    await page.getByRole("tab", { name: "Audio", exact: true }).tap();
    await page.getByLabel("Mute all audio").check();
    await page.getByRole("tab", { name: "Accessibility", exact: true }).tap();
    await page.getByLabel("Reduced motion").check();
    await page.getByLabel("Text scale").selectOption("130");
    await page.getByLabel("Language preview").selectOption("pseudo");
    await page.getByTestId("options-screen").locator("footer button").last().tap();
    await enterRound(page, true, true);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await expect(page.locator("html")).toHaveAttribute("data-locale", "pseudo");
    await expect(page.locator("html")).toHaveAttribute("data-reduced-motion", "true");
    const hud = page.getByTestId("player-shot-hud");
    await page.getByTestId("player-shot-club").selectOption("Pitching Wedge");
    await selectIllustratedShot(page, "pitch", true);
    await expect(hud).toContainText("⟦");
    const bounds = await hud.boundingBox();
    if (!bounds) throw new Error("Touch HUD is not measurable");
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(391);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(845);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
    await (await manualPower(page, true)).fill("25");
    const before = (await roundState(page)).strokes;
    const commit = page.getByTestId("commit-player-shot");
    await commit.scrollIntoViewIfNeeded();
    await commit.tap();
    const after = await waitForCommittedStyle(page, "pitch", before);
    const profile = await page.evaluate(() => JSON.parse(localStorage.getItem("coursecraft_app_profile_v5") ?? "{}"));
    expect(profile.audio.masterMuted).toBe(true);
    const audio = await page.evaluate(async () => {
      const path = "/src/audio/AudioManager.ts";
      return (await import(path)).audioManager.debugSnapshot();
    });
    expect(audio.masterMuted).toBe(true);
    await page.screenshot({ path: info.outputPath("touch-pseudo-muted-reduced-200pct.png"), fullPage: true });
    writeFileSync(info.outputPath("accessibility-evidence.json"), JSON.stringify({ profile, viewport: page.viewportSize(), rootText: "200%", after, errors }, null, 2));
    expect(errors).toEqual([]);
  });
});

test("selected live golfer follows its retained current segment without revealing future motion", async ({ page }, info) => {
  const errors = watchErrors(page);
  const clock = await installCaptureClock(page, info, { maxRuns: 160, maxLogicalMs: 2000 });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/?m47Fixture=1");
  await expect(page.getByTestId("speed-1x")).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(
    window.__coursecraftPixiTest?.viewportInputState()?.attached && window.__coursecraftPixiTest.cameraTransform()?.camera,
  ))).toBe(true);
  await clock.holdQuiescent("live");
  await page.getByTestId("speed-1x").click();
  // Clock shortcuts ignore controls. Establish focus before observing a flight.
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await expect.poll(() => page.evaluate(() => document.activeElement?.matches(
    "input, textarea, select, button, a[href], [role='button'], [contenteditable='true']",
  ) ?? false)).toBe(false);
  let actor: { id: number; ballMotion: { active: boolean } } | undefined;
  for (let step = 0; step < 100; step++) {
    await page.evaluate(() => window.__coursecraftTest!.advanceLiveClock(200, "1x"));
    actor = (await textState(page)).golfers.find((golfer: { ballMotion?: { active: boolean } }) => golfer.ballMotion?.active);
    if (actor) break;
  }
  expect(actor, "an actual modern live flight is required").toBeDefined();
  await page.keyboard.press("Space");
  const pausedBeforeFrames = await textState(page);
  expect(pausedBeforeFrames.simulation.speed).toBe("paused");
  await clock.run(32, "native Space freeze proof on original live finite-step state");
  const pausedState = await textState(page);
  expect(pausedState.golfers).toEqual(pausedBeforeFrames.golfers);
  expect(pausedState.simulation.speed).toBe("paused");
  const current = pausedState.golfers.find((golfer: { id: number }) => golfer.id === actor!.id);
  expect(current?.ballMotion?.active).toBe(true);
  expect(current?.ballMotion?.identity).toBeTruthy();
  await page.getByRole("button", { name: "Open live overview" }).click();
  const overview = page.getByTestId("live-overview");
  // The overview exposes actual golfers in the same visible row order.
  const index = (await textState(page)).golfers.findIndex((golfer: { id: number }) => golfer.id === actor!.id);
  const overviewPublicationDeadline = performance.now() + 5000;
  const checkOverviewPublicationDeadline = () => {
    if (performance.now() >= overviewPublicationDeadline) throw new Error("Paused overview UI publication exceeded the original 5000ms deadline");
  };
  expect(Number.isInteger(index), "original live actor index is present").toBe(true);
  expect(index).toBeGreaterThanOrEqual(0);
  const readPausedOverviewAuthority = async () => {
    checkOverviewPublicationDeadline();
    const value = await textState(page);
    checkOverviewPublicationDeadline();
    expect(value.simulation.speed).toBe("paused");
    expect(value.playerPro.activeRound).toBeNull();
    const liveActor = value.golfers.find((golfer: { id: number }) => golfer.id === actor!.id);
    expect(liveActor?.ballMotion?.active).toBe(true);
    expect(liveActor?.ballMotion).toEqual(current.ballMotion);
    return { golfers: value.golfers, authorityHashes: value.onboarding.authorityHashes,
      simulationGolfers: value.simulation.golfers, speed: value.simulation.speed,
      dayMinute: value.simulation.dayMinute, clock: value.simulation.clock, round: value.playerPro.activeRound };
  };
  const pausedOverviewAuthority = await readPausedOverviewAuthority();
  let overviewRowReady = false;
  for (let step = 0; step <= 20; step++) {
    checkOverviewPublicationDeadline();
    const rowCount = await overview.locator("button:has(b)").count();
    checkOverviewPublicationDeadline();
    expect(await readPausedOverviewAuthority()).toEqual(pausedOverviewAuthority);
    if (rowCount > index) { overviewRowReady = true; break; }
    if (step === 20) break;
    checkOverviewPublicationDeadline();
    await clock.run(16, "paused overview UI publication");
    checkOverviewPublicationDeadline();
    expect(await readPausedOverviewAuthority()).toEqual(pausedOverviewAuthority);
  }
  expect(overviewRowReady, "original overview row published within 20 normal steps").toBe(true);
  checkOverviewPublicationDeadline();
  await overview.locator("button:has(b)").nth(index).click();
  const inspectorPublicationDeadline = performance.now() + 5000;
  const remainingInspectorPublicationBudget = () => {
    const remaining = inspectorPublicationDeadline - performance.now();
    if (remaining <= 0) throw new Error("Paused inspector UI publication exceeded the original 5000ms deadline");
    return remaining;
  };
  const readPausedInspectorAuthority = async () => {
    remainingInspectorPublicationBudget();
    const value = await textState(page);
    remainingInspectorPublicationBudget();
    expect(value.selectedGolferEvidence?.golferId).toBe(actor!.id);
    expect(value.simulation.speed).toBe("paused");
    expect(value.playerPro.activeRound).toBeNull();
    const liveActor = value.golfers.find((golfer: { id: number }) => golfer.id === actor!.id);
    expect(liveActor?.ballMotion?.active).toBe(true);
    expect(liveActor?.ballMotion).toEqual(current.ballMotion);
    expect({ golfers: value.golfers, authorityHashes: value.onboarding.authorityHashes,
      simulationGolfers: value.simulation.golfers, speed: value.simulation.speed,
      dayMinute: value.simulation.dayMinute, clock: value.simulation.clock, round: value.playerPro.activeRound }).toEqual(pausedOverviewAuthority);
  };
  await readPausedInspectorAuthority();
  let inspectorAttached = false;
  for (let step = 0; step <= 20; step++) {
    remainingInspectorPublicationBudget();
    const inspectorCount = await page.locator(".cc-golfer-inspector").count();
    remainingInspectorPublicationBudget();
    await readPausedInspectorAuthority();
    if (inspectorCount > 0) { inspectorAttached = true; break; }
    if (step === 20) break;
    remainingInspectorPublicationBudget();
    await clock.run(16, "paused inspector UI publication");
    remainingInspectorPublicationBudget();
    await readPausedInspectorAuthority();
  }
  expect(inspectorAttached, "original inspector attached within 20 normal steps").toBe(true);
  await expect(page.locator(".cc-golfer-inspector")).toBeVisible({ timeout: remainingInspectorPublicationBudget() });
  remainingInspectorPublicationBudget();
  await readPausedInspectorAuthority();
  await expect.poll(async () => (await textState(page)).selectedGolferEvidence?.golferId).toBe(actor!.id);
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("Control+KeyS");
  await expect.poll(async () => {
    await clock.flushTimers();
    return page.locator('.sr-only[role="status"]').textContent();
  }).toContain("Quick save complete");
  const saved = await page.evaluate(async () => {
    const path = "/src/utils/saveStore.ts";
    return (await import(path)).loadSlot("quick-save");
  });
  const golfer = saved.live.state.golfers.find((value: { id: number }) => value.id === actor!.id);
  const segment = golfer.segments[golfer.segIndex];
  const motion = segment.motion as RetainedShotMotionV1;
  expect(motion).toBeTruthy();
  const pose = sampleRetainedShotMotion(motion, golfer.segElapsed / segment.dur)!;
  expect(current.ballMotion.identity).toEqual(motion.identity);
  expect(current.ballMotion.pose.point.x).toBeCloseTo(pose.point.x, 5);
  expect(current.ballMotion.pose.point.y).toBeCloseTo(pose.point.y, 5);
  expect(golfer.ball.x).toBeCloseTo(pose.point.x, 5);
  expect(golfer.ball.y).toBeCloseTo(pose.point.y, 5);
  expect(current.ballMotion).not.toHaveProperty("groundPath");
  await page.screenshot({ path: info.outputPath("selected-live-retained-flight.png"), fullPage: true });
  writeFileSync(info.outputPath("selected-live-evidence.json"), JSON.stringify({ seed: saved.world.runSeed, actor: current, identity: motion.identity, pose, viewport: page.viewportSize(), errors }, null, 2));
  expect(errors).toEqual([]);
  await clock.finalize();
});

test("midflight autosave reload resumes the same retained shot without rescoring", async ({ page }, info) => {
  const errors = watchErrors(page);
  const clock = await installCaptureClock(page, info, { maxRuns: 160, maxLogicalMs: 8000 });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await enterRound(page);
  await clock.holdQuiescent("player");
  await chooseStyle(page, "7 Iron", "straight_run");
  const before = await roundState(page);
  await page.getByTestId("commit-player-shot").click();
  await clock.acquire(.25, "airborne", true);
  const initialPause = await clock.nativePause();
  const paused = initialPause.frame!;
  const pausedBody = await page.locator(".cc-pixi-stage canvas").screenshot({ path: info.outputPath("midflight-before-reload-paused.png") });
  await info.attach("midflight-before-reload-paused", { body: pausedBody, contentType: "image/png" });
  const readCheckpoint = () => page.evaluate(async (shotId) => {
    const path = "/src/utils/saveStore.ts";
    const repository = await import(path);
    const autos = (await repository.listSlots()).filter((slot: { kind: string }) => slot.kind === "auto");
    for (const slot of autos) {
      const saved = await repository.loadSlot(slot.id);
      const round = saved?.world.playerPro?.activeRound;
      if (round?.phase === "flight" && round.pendingShot?.id === shotId && round.shotPresentation?.progress > 0) {
        return { id: slot.id, round, seed: saved.world.runSeed, camera: saved.camera };
      }
    }
    return null;
  }, paused.shotId);
  await expect.poll(readCheckpoint).not.toBeNull();
  const saved = (await readCheckpoint())!;
  expect(saved.round.shotPresentation.progress).toBeGreaterThan(0);
  expect(saved.round.shotPresentation.progress).toBeLessThan(1);
  const motion = saved.round.pendingShot.sharedOutcome.motion as RetainedShotMotionV1;
  await page.reload();
  await page.getByRole("button", { name: "Load Game", exact: true }).click();
  const reloadPublicationDeadline = performance.now() + 5000;
  const remainingReloadPublicationBudget = () => {
    const remaining = reloadPublicationDeadline - performance.now();
    if (remaining <= 0) throw new Error("Reload saved-slot UI publication exceeded the 5000ms deadline");
    return remaining;
  };
  remainingReloadPublicationBudget();
  const reloadMenuState = await textState(page);
  remainingReloadPublicationBudget();
  const reloadMenuAuthority = {
    authorityHashes: reloadMenuState.onboarding.authorityHashes,
    golfers: reloadMenuState.golfers, simulation: reloadMenuState.simulation,
    round: reloadMenuState.playerPro.activeRound,
  };
  const readReloadMenuAuthority = async () => {
    remainingReloadPublicationBudget();
    const checkpoint = await readCheckpoint();
    remainingReloadPublicationBudget();
    expect(checkpoint, "Original persisted autosave checkpoint remains exact before native Load").toEqual(saved);
    remainingReloadPublicationBudget();
    const value = await textState(page);
    remainingReloadPublicationBudget();
    expect(value.screen).toBe("menu");
    expect(value.screenBase).toBe("title");
    expect(value.modal).toBe("save-load");
    expect(value.paused).toBe(false);
    expect(value.simulation.speed).toBe("paused");
    expect(value.playerPro.activeRound).toBeNull();
    expect(value.golfers.some((golfer: { ballMotion?: { active: boolean } }) => golfer.ballMotion?.active)).toBe(false);
    expect({ authorityHashes: value.onboarding.authorityHashes, golfers: value.golfers,
      simulation: value.simulation, round: value.playerPro.activeRound }).toEqual(reloadMenuAuthority);
  };
  await readReloadMenuAuthority();
  let reloadSlotAttached = false;
  for (let step = 0; step <= 20; step++) {
    remainingReloadPublicationBudget();
    const slotCount = await page.getByTestId(`save-slot-${saved.id}`).count();
    remainingReloadPublicationBudget();
    await readReloadMenuAuthority();
    if (slotCount > 0) { reloadSlotAttached = true; break; }
    if (step === 20) break;
    remainingReloadPublicationBudget();
    await clock.run(16, "reload saved-slot UI publication before native Load");
    remainingReloadPublicationBudget();
    await readReloadMenuAuthority();
  }
  expect(reloadSlotAttached, "Original saved slot attached within 20 normal steps").toBe(true);
  remainingReloadPublicationBudget();
  const restoreStarted = performance.now();
  await page.getByTestId(`save-slot-${saved.id}`).getByRole("button", { name: "Load", exact: true }).click();
  const firstRestored = await clock.acquireRestoredIdentity(paused.shotId, restoreStarted, saved.round.shotPresentation.progress);
  expect(firstRestored.logicalMs).toBeLessThanOrEqual(128);
  expect(firstRestored.frame.progress).toBe(saved.round.shotPresentation.progress);
  const firstPose = sampleRetainedShotMotion(motion, firstRestored.frame.motionProgress)!;
  expect(firstRestored.frame.point).toEqual(firstPose.point);
  expect(firstRestored.frame.heightYards).toBe(firstPose.heightYards);
  const titleCamera = await page.evaluate(() => window.__coursecraftPixiTest!.cameraTransform()!.camera);
  expect(saved.camera).toBeTruthy();
  expect(titleCamera.zoom).toBeCloseTo(saved.camera.zoom, 6);
  expect(titleCamera.center.x).toBeCloseTo(saved.camera.center.x, 6);
  expect(titleCamera.center.y).toBeCloseTo(saved.camera.center.y, 6);
  const resumedPause = await clock.nativePause();
  const resumed = resumedPause.frame;
  if (!resumed) throw new Error("Actual paused resumed shot diagnostics are required");
  expect(resumed.shotId).toBe(paused.shotId);
  const resumedRound = await roundState(page);
  expect(resumed.progress).toBeGreaterThanOrEqual(saved.round.shotPresentation.progress);
  await expect(page.getByTestId("player-shot-hud")).toBeVisible();
  await clock.clearView("midflight-restored", resumedPause);
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("Control+KeyS");
  await expect.poll(async () => {
    await clock.flushTimers();
    return page.locator('.sr-only[role="status"]').textContent();
  }).toContain("Quick save complete");
  const reloadedSave = await page.evaluate(async () => {
    const path = "/src/utils/saveStore.ts";
    return (await import(path)).loadSlot("quick-save");
  });
  expect(reloadedSave.world.playerPro.activeRound.pendingShot.sharedOutcome.motion).toEqual(motion);
  expect(reloadedSave.world.runSeed).toBe(saved.seed);
  expect(resumedRound.strokes).toBe(before.strokes);
  const titleLoadReadiness = clock.restoredReadiness;
  // Load again from a running game's already-presented renderer. Native Load
  // must replace that renderer and release the new flight's presentation gate.
  await clock.nativePause();
  const outgoingCanvas = await page.locator(".cc-pixi-stage canvas").elementHandle();
  await page.getByTestId("pause-overlay").getByRole("button", { name: "📁 Load game", exact: true }).click();
  const mountedSlot = page.getByTestId("save-slot-quick-save");
  for (let step = 0; step < 20 && !await mountedSlot.count(); step++) await clock.run(16, "publish saved slots with actual game paused");
  expect(await mountedSlot.count()).toBe(1);
  const mountedRestoreStarted = performance.now();
  await mountedSlot.getByRole("button", { name: "Load", exact: true }).click();
  await clock.acquireRestoredIdentity(paused.shotId, mountedRestoreStarted, reloadedSave.world.playerPro.activeRound.shotPresentation.progress);
  expect(await outgoingCanvas!.evaluate((canvas) => canvas.isConnected), "Native in-game Load tears down its outgoing renderer").toBe(false);
  const mountedLoadReadiness = clock.restoredReadiness;
  const mountedCamera = await page.evaluate(() => window.__coursecraftPixiTest!.cameraTransform()!.camera);
  expect(mountedCamera.zoom).toBeCloseTo(reloadedSave.camera.zoom, 6);
  expect(mountedCamera.center.x).toBeCloseTo(reloadedSave.camera.center.x, 6);
  expect(mountedCamera.center.y).toBeCloseTo(reloadedSave.camera.center.y, 6);
  expect((await roundState(page)).strokes).toBe(before.strokes);
  await page.getByTestId("skip-player-shot").click();
  await clock.run(16, "render original restored-shot native Skip");
  const completed = await waitForCommittedStyle(page, "straight_run", before.strokes);
  expect(completed.recentTrace.id).toBe(paused.shotId);
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("Control+KeyS");
  await expect.poll(() => page.evaluate(async () => {
    const path = "/src/utils/saveStore.ts";
    const saved = await (await import(path)).loadSlot("quick-save");
    return saved?.world.playerPro?.activeRound?.shots.at(-1)?.sharedOutcome?.motion;
  })).toEqual(motion);
  expect(completed.recentTrace.physicalRest).toEqual(motion.physicalRest.point);
  await page.screenshot({ path: info.outputPath("midflight-reloaded-rest.png"), fullPage: true });
  writeFileSync(info.outputPath("reload-evidence.json"), JSON.stringify({ saved, paused, firstRestored, resumed, completed, readiness: titleLoadReadiness, mountedLoadReadiness, titleCamera, mountedCamera, savedCamera: saved.camera, mountedSavedCamera: reloadedSave.camera, viewport: page.viewportSize(), errors }, null, 2));
  expect(errors).toEqual([]);
  await clock.finalize();
});

test("ordinary selected AI golfer displays three canonical airborne positions", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/?m47Fixture=1");
  await expect(page.getByTestId("speed-1x")).toBeVisible();
  await page.evaluate(() => window.__coursecraftTest!.pauseLiveSimulation());
  let actorId: number | undefined;
  for (let step = 0; step < 2000; step++) {
    await page.evaluate(() => window.__coursecraftTest!.advanceLiveClock(20, "1x"));
    const actor = (await textState(page)).golfers.find((golfer: { id: number; ballMotion?: { active: boolean; pose: { phase: string; time: number } } }) =>
      golfer.ballMotion?.active && golfer.ballMotion.pose.phase === "airborne" && golfer.ballMotion.pose.time <= .30);
    if (actor) { actorId = actor.id; break; }
  }
  expect(actorId, "a real early airborne AI segment is required").toBeDefined();
  await page.getByRole("button", { name: "Open live overview" }).click();
  const actors = (await textState(page)).golfers;
  await page.getByTestId("live-overview").locator("button:has(b)").nth(actors.findIndex((golfer: { id: number }) => golfer.id === actorId)).click();
  await expect(page.locator(".cc-golfer-inspector")).toBeVisible();
  await expect.poll(async () => (await textState(page)).selectedGolferEvidence?.golferId).toBe(actorId);
  const follow = page.locator(".cc-golfer-follow");
  if (await follow.getAttribute("aria-pressed") !== "true") await follow.click();
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  const stage = page.locator(".cc-pixi-stage");
  const stageBounds = await stage.boundingBox();
  if (!stageBounds) throw new Error("Missing live stage bounds");
  await page.mouse.move(stageBounds.x + stageBounds.width * .5, stageBounds.y + stageBounds.height * .45);
  for (let notch = 0; notch < 8; notch++) {
    const camera = await page.evaluate(() => window.__coursecraftPixiTest!.cameraTransform()!.camera);
    if (camera.targetZoom >= .75) break;
    await page.mouse.wheel(0, -120);
    await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.cameraTransform()!.camera.targetZoom)).toBeGreaterThan(camera.targetZoom);
  }
  const captures = [];
  let shotId: string | null = null;
  for (const [index, target] of [.15, .35, .55].entries()) {
    for (let step = 0; step < 20; step++) {
      const actor = (await textState(page)).golfers.find((golfer: { id: number }) => golfer.id === actorId);
      if (actor.ballMotion?.pose.time >= target) break;
      await page.evaluate(() => window.__coursecraftTest!.advanceLiveClock(20, "1x"));
    }
    await page.waitForFunction(() => {
      const camera = window.__coursecraftPixiTest!.cameraTransform()?.camera;
      return camera && Math.abs(camera.zoom - camera.targetZoom) < .001
        && Math.abs(camera.center.x - camera.targetCenter.x) < .01
        && Math.abs(camera.center.y - camera.targetCenter.y) < .01;
    });
    const state = await textState(page);
    const current = state.golfers.find((golfer: { id: number }) => golfer.id === actorId);
    expect(current.ballMotion.pose.phase).toBe("airborne");
    expect(current.ballMotion.active).toBe(true);
    shotId ??= current.ballMotion.identity.shotId;
    expect(current.ballMotion.identity.shotId).toBe(shotId);
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
    await page.keyboard.press("Control+KeyS");
    const readSavedActor = () => page.evaluate(async (id) => {
      const path = "/src/utils/saveStore.ts";
      const saved = await (await import(path)).loadSlot("quick-save");
      return saved ? { seed: saved.world.runSeed, golfer: saved.live.state.golfers.find((golfer: { id: number }) => golfer.id === id) } : null;
    }, actorId!);
    await expect.poll(async () => {
      const saved = await readSavedActor();
      if (!saved?.golfer) return -1;
      const segment = saved.golfer.segments[saved.golfer.segIndex];
      return saved.golfer.segElapsed / segment.dur;
    }).toBeCloseTo(current.segmentProgress, 6);
    const saved = (await readSavedActor())!;
    const golfer = saved.golfer;
    const segment = golfer.segments[golfer.segIndex];
    const motion = segment.motion as RetainedShotMotionV1;
    const expected = sampleRetainedShotMotion(motion, golfer.segElapsed / segment.dur)!;
    expect(expected.phase).toBe("airborne");
    expect(expected.time).toBeLessThan(motion.flight!.endTime);
    expect(current.ballMotion.identity).toEqual(motion.identity);
    expect(current.ballMotion.pose.point.x).toBeCloseTo(expected.point.x, 7);
    expect(current.ballMotion.pose.point.y).toBeCloseTo(expected.point.y, 7);
    expect(current.ballMotion.pose.heightYards).toBeCloseTo(expected.heightYards, 7);
    expect(golfer.ball.x).toBeCloseTo(expected.point.x, 7);
    expect(golfer.ball.y).toBeCloseTo(expected.point.y, 7);
    const iso = worldToIso(expected.point.x + .5, expected.point.y + .5, expected.heightYards / 2.5, state.camera.rotation as IsoRotation);
    const transform = (await page.evaluate(() => window.__coursecraftPixiTest!.cameraTransform()))!;
    const canvas = stage.locator("canvas");
    const bounds = (await canvas.boundingBox())!;
    const body = await canvas.screenshot({ path: info.outputPath(`ai-airborne-${index}.png`) });
    await info.attach(`ai-airborne-${index}`, { body, contentType: "image/png" });
    const pixels = PNG.sync.read(body);
    const x = ((iso.x - transform.world.pivot.x) * transform.world.scale.x + transform.world.position.x) * pixels.width / bounds.width;
    const y = ((iso.y - 2 - transform.world.pivot.y) * transform.world.scale.y + transform.world.position.y) * pixels.height / bounds.height;
    expect(x).toBeGreaterThan(4); expect(x).toBeLessThan(pixels.width - 4);
    expect(y).toBeGreaterThan(4); expect(y).toBeLessThan(pixels.height - 4);
    let ballPixels = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const offset = (Math.round(y + dy) * pixels.width + Math.round(x + dx)) * 4;
      const rgb = [pixels.data[offset], pixels.data[offset + 1], pixels.data[offset + 2]];
      if (Math.min(...rgb) > 200 && Math.max(...rgb) - Math.min(...rgb) < 25) ballPixels++;
    }
    expect(ballPixels, "ordinary AI ball must be visible at its retained airborne projection").toBeGreaterThan(0);
    captures.push({ seed: saved.seed, actorId, current, motion, expected, iso, transform, camera: state.camera,
      projection: { x, y }, ballPixels, imageHash: createHash("sha256").update(body).digest("hex") });
  }
  expect(new Set(captures.map((capture) => JSON.stringify(capture.expected.point))).size).toBe(3);
  expect(new Set(captures.map((capture) => capture.imageHash)).size).toBe(3);
  writeFileSync(info.outputPath("ai-airborne-evidence.json"), JSON.stringify({ actualSimulationStepMs: 20, viewport: page.viewportSize(), captures, errors }, null, 2));
  expect(errors).toEqual([]);
});


test("club labels use the actual round's frozen actor carries", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await enterRound(page);
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("Control+KeyS");
  await expect(page.locator('.sr-only[role="status"]')).toContainText("Quick save complete");
  const profile = await page.evaluate(async () => {
    const repository = await import("/src/utils/saveStore.ts");
    for (const slot of await repository.listSlots()) {
      const saved = await repository.loadSlot(slot.id);
      const round = saved?.world.playerPro?.activeRound;
      if (round?.phase === "awaiting_shot") return round.course.distanceProfile;
    }
    return null;
  });
  expect(profile).toBeTruthy();
  const carries = profile!.clubCarryYards;
  const clubIds = { Driver: "driver", "3 Wood": "three_wood", "5 Iron": "five_iron", "7 Iron": "seven_iron",
    "Pitching Wedge": "pitching_wedge" } as const;
  await expect(page.getByTestId("player-shot-club").locator("option")).toHaveCount(5);
  for (const [label, id] of Object.entries(clubIds)) {
    await expect(page.getByTestId("player-shot-club").locator(`option[value="${label}"]`)).toHaveText(`${label} · ${Math.round(carries[id])} yd`);
  }
  await page.getByTestId("player-shot-club").selectOption("Driver");
  await page.screenshot({ path: info.outputPath("calibrated-club-labels.png"), fullPage: true });
  writeFileSync(info.outputPath("calibrated-club-labels.json"), JSON.stringify({ profile,
    labels: await page.getByTestId("player-shot-club").locator("option").allTextContents(), errors }, null, 2));
  expect(errors).toEqual([]);
});

test.describe("Phone aiming", () => {
  test.use({ hasTouch: true });

  test("small phone keeps Play shot in reach and restores automatic power after a manual shot choice", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/");
    await enterRound(page, true, false, false);
    const play = page.getByTestId("commit-player-shot");
    const toggle = page.getByTestId("player-shot-power-toggle");
    const navigation = page.getByRole("navigation", { name: "Primary game workspaces" });
    const workspaceTabs = navigation.locator(".cc-workspace-tabs");
    const tabsBefore = await workspaceTabs.boundingBox();
    for (const workspace of ["design", "operate", "legacy"]) {
      await expect(page.getByTestId(`workspace-${workspace}`)).toBeInViewport({ ratio: 1 });
    }
    const moreNavigation = navigation.getByRole("button", { name: "More navigation" });
    await expect(moreNavigation).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("open-contextual-inspector")).not.toBeVisible();
    await moreNavigation.tap();
    await expect(moreNavigation).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("open-contextual-inspector")).toHaveAccessibleName("Inspect");
    for (const action of ["open-contextual-inspector", "open-player-pro", "open-tournaments", "open-property-management"]) {
      await expect(page.getByTestId(action)).toBeInViewport({ ratio: 1 });
    }
    expect(await workspaceTabs.boundingBox()).toEqual(tabsBefore);
    await page.keyboard.press("Escape");
    await expect(moreNavigation).toHaveAttribute("aria-expanded", "false");
    await expect(moreNavigation).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(play).toBeInViewport({ ratio: 1 });
    for (const summary of await page.getByTestId("player-shot-hud").locator(".cc-shot-disclosures > details > summary").all()) {
      await expect(summary).toBeInViewport({ ratio: 1 });
    }
    await expect(toggle).toHaveAccessibleName(/Automatic power/);
    // Wait for the shot camera to replace the whole-course view and settle.
    await page.waitForFunction(() => {
      const pixi = window.__coursecraftPixiTest!;
      const camera = pixi.cameraTransform()?.camera;
      const tee = pixi.tileToScreen(4, 8), target = pixi.tileToScreen(18, 8);
      return tee && target && target.x - tee.x > 75 && tee.x > 0 && tee.y > 0
        && camera && Math.abs(camera.zoom - camera.targetZoom) < .001
        && Math.abs(camera.center.x - camera.targetCenter.x) < .01
        && Math.abs(camera.center.y - camera.targetCenter.y) < .01;
    });
    await aimForward(page, true);
    await expect(toggle).toContainText("96%");
    const power = await manualPower(page, true);
    await power.fill("90");
    const readout = page.getByTestId("player-shot-landing-readout");
    await expect(readout).toBeVisible();
    await expect(readout).toContainText("131 yd");
    await expect(readout).toContainText("9.6 yd");
    await expect(power).toBeInViewport({ ratio: 1 });
    await expect(play).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("player-shot-hud")).toHaveJSProperty("scrollTop", 0);
    await toggle.tap();
    await expect(toggle).toHaveAccessibleName("Manual power 90%");
    await selectIllustratedShot(page, "draw", true);
    await expect(page.getByTestId("player-shot-more-shots")).not.toHaveAttribute("open", "");
    await page.getByRole("button", { name: "Use caddie line" }).tap();
    await expect(toggle).toHaveAccessibleName(/Automatic power/);
    const short = await page.evaluate(() => window.__coursecraftPixiTest!.tileToScreen(12, 8));
    if (!short) throw new Error("Missing short approach projection");
    await page.locator(".cc-pixi-stage").tap({ position: short });
    await expect(page.getByTestId("player-shot-club")).toHaveValue("Pitching Wedge");
    await expect(toggle).toContainText("72%");
    await expect(play).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("player-shot-hud")).toHaveJSProperty("scrollTop", 0);
  });

  test("phone leaves the shot line tappable and a stinger runs farther than high loft", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await enterRound(page, true, false, false);
    const panel = page.getByTestId("player-shot-hud");
    const stage = page.locator(".cc-pixi-stage");
    for (const workspace of ["design", "operate", "legacy"]) {
      await expect(page.getByTestId(`workspace-${workspace}`)).toBeInViewport({ ratio: 1 });
    }
    await expect(page.getByRole("button", { name: "More navigation" })).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => {
      const hud = await panel.boundingBox(), course = await stage.boundingBox();
      return hud && course ? (hud.y - course.y) / course.height : 0;
    }).toBeGreaterThan(.5);
    await expect.poll(() => page.evaluate(() => {
      const pixi = window.__coursecraftPixiTest!;
      const tee = pixi.tileToScreen(4, 8), target = pixi.tileToScreen(18, 8);
      return tee && target ? Math.abs(tee.x - target.x) : 0;
    })).toBeGreaterThan(110);
    const details = page.getByTestId("player-shot-details");
    const play = page.getByTestId("commit-player-shot");
    await expect(play).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("player-shot-metrics")).not.toBeVisible();
    await expect(page.getByTestId("player-shot-aim-hint")).toBeVisible();
    await expect(page.locator(".cc-round-edit-lock")).toHaveCount(0);
    await aimForward(page, true);
    await expect(page.getByTestId("player-shot-aim-hint")).not.toBeVisible();
    await expect(page.getByTestId("player-shot-club")).toHaveValue("7 Iron");
    const toggle = page.getByTestId("player-shot-power-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toContainText("96%");
    await expect(page.getByTestId("player-shot-power")).not.toBeVisible();
    const primary = page.getByTestId("player-shot-style");
    await expect(primary.locator("button svg")).toHaveCount(3);
    await expect(primary.locator('button[aria-pressed="true"]')).toHaveCount(1);
    await expect(page.getByTestId("landing-readout-carry")).toHaveText("140 yd");
    await expect(page.getByTestId("player-shot-landing-readout")).toBeVisible();
    await expect(play).toBeInViewport({ ratio: 1 });
    await page.getByTestId("player-shot-club").selectOption("5 Iron");
    const power = await manualPower(page, true);
    await power.fill("90");
    await toggle.tap();
    await expect(power).not.toBeVisible();
    await selectIllustratedShot(page, "straight_run", true);
    await showShotOptions(page, true, true);
    await page.getByTestId("player-shot-flight-high").tap();
    await details.locator("summary").first().tap();
    await expect(page.getByTestId("player-shot-metrics")).toBeVisible();
    const number = async (metric: string) => parseFloat(await page.getByTestId("player-shot-" + metric).innerText());
    const launch = await number("launch"), roll = await number("ground-roll");
    await selectIllustratedShot(page, "stinger", true);
    await showShotOptions(page, false, true);
    expect(await number("launch")).toBeLessThan(launch);
    expect(await number("ground-roll")).toBeGreaterThan(roll);
    await expect(page.getByTestId("player-shot-path-key")).toBeVisible();
    await expect(page.getByTestId("landing-readout-roll")).toHaveText(await page.getByTestId("player-shot-ground-roll").innerText());
    await details.locator("summary").first().tap();
    const closer = await page.evaluate(() => window.__coursecraftPixiTest!.tileToScreen(12, 8));
    if (!closer) throw new Error("Closer target should be tappable");
    await stage.tap({ position: closer });
    await expect.poll(async () => (await roundState(page)).aim.x).toBe(12);
    await expect(page.getByTestId("player-shot-club")).toHaveValue("5 Iron");
    await expect(toggle).toContainText("90%");
    await expect(primary.getByTestId("player-shot-style-stinger")).toHaveAttribute("aria-pressed", "true");
    await aimForward(page, true);
    await page.getByTestId("commit-player-shot").tap();
    await expect.poll(async () => (await roundState(page)).ball.x).toBeGreaterThan(18);
    const next = await roundState(page);
    expect(next.aim.x).toBeGreaterThan(next.ball.x);
    await expect(primary.locator('[data-shot-style="stinger"][aria-pressed="true"]')).toHaveCount(0);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});

for (const terrain of ["woodland", "slopes"] as const) {
  test(`projected carry and roll follow the ${terrain} landing and stop at contact`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto("/");
    await enterRound(page, true, false, false, terrain);
    const label = page.getByTestId("player-shot-landing-readout");
    await expect(label).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
      const pixi = window.__coursecraftPixiTest!;
      return (pixi.tileToScreen(18, 8)?.x ?? 0) - (pixi.tileToScreen(4, 8)?.x ?? 0);
    })).toBeGreaterThan(350);
    await aimForward(page);
    await page.getByTestId("player-shot-club").selectOption("5 Iron");
    await (await manualPower(page)).fill("90");
    await showShotOptions(page);
    await page.getByTestId("player-shot-flight-high").click();
    await expect(label).toBeVisible();
    await expect(page.getByTestId("landing-readout-carry")).toHaveText("131 yd");
    await expect(page.getByTestId("landing-readout-roll")).toHaveText(terrain === "slopes" ? "12.9 yd" : "7.4 yd");
    const before = await label.getAttribute("data-landing-x");
    await page.mouse.move(524, 383);
    await page.mouse.wheel(0, 185);
    await expect.poll(() => label.getAttribute("data-landing-x")).not.toBe(before);
    await expect(label).toBeInViewport({ ratio: 1 });
    const box = await label.boundingBox(), hud = await page.getByTestId("player-shot-hud").boundingBox();
    if (!box || !hud) throw new Error("Missing shot layout");
    expect(box.x + box.width).toBeLessThan(hud.x);
    await selectIllustratedShot(page, "stinger");
    if (terrain === "woodland") {
      await expect(label).toHaveCount(0);
      await expect(page.getByRole("status").filter({ hasText: /meets a tree at 71 yd/ }).first()).toBeVisible();
      await selectIllustratedShot(page, "straight_run");
      await showShotOptions(page);
      await page.getByTestId("player-shot-flight-high").click();
      await expect(label).toBeVisible();
    } else {
      await expect(page.getByTestId("landing-readout-roll")).toHaveText("31.7 yd");
    }
  });
}
