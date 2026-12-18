import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { OpeningComparison } from "../src/game/onboarding/openingDemo";

const evidenceDir = path.join(process.cwd(), "artifacts", "zk-686", "playwright");
mkdirSync(evidenceDir, { recursive: true });
test.setTimeout(900_000);
// The animated Pixi canvas makes retained traces/videos enormous during this
// deliberately long real-authoring acceptance path. Stage screenshots and the
// two intentional product-evidence captures remain available.
const openingEvidence = process.env.COURSECRAFT_OPENING_EVIDENCE === "1";
test.use({ trace: openingEvidence ? "retain-on-failure" : "off", video: openingEvidence ? "on" : "off", screenshot: "only-on-failure" });
test.beforeEach(async ({ page }) => page.setDefaultTimeout(30_000));

type Surface = ReturnType<NonNullable<Window["__coursecraftTest"]>["terrainSurfaceState"]>;

function overlay(page: Page) {
  return page.getByTestId("tutorial-overlay");
}

async function expectStep(page: Page, stage: string) {
  await expect(overlay(page)).toHaveAttribute("data-step-id", stage, { timeout: 30_000 });
}

async function canvas(page: Page) {
  const target = page.locator(".cc-pixi-stage canvas");
  // The editor controls can mount while the deferred renderer is still loading.
  await page.waitForFunction(() => Boolean(window.__coursecraftPixiTest?.viewport()));
  await expect(target).toBeVisible();
  return target;
}

function candidateRoute(surface: Surface, boundaryMargin = 0, length = 10) {
  const { width, height, owned, elevations } = surface;
  const occupied = surface.holes.flatMap((hole) => [hole.tee, hole.green].filter(Boolean));
  const flatMarkerSite = (point: { x: number; y: number }) => {
    const footprint = [];
    for (let y = point.y - 1; y <= point.y + 1; y++) {
      for (let x = point.x - 1; x <= point.x + 1; x++) footprint.push(elevations[y * width + x] ?? 0);
    }
    return Math.max(...footprint) - Math.min(...footprint) <= 1;
  };
  for (let y = 4; y < height - 4; y += 2) {
    for (let x = 4; x + length + 2 < width - 4; x++) {
      const start = { x, y };
      const end = { x: x + length, y };
      if (!Array.from({ length: length + 1 }, (_, offset) => owned[y * width + x + offset]).every(Boolean)) continue;
      // The operator demo teaches landing-area width, not estate-boundary relief.
      // Select geometry before any shots are resolved; never search seeds/scores.
      let hasOwnedMargin = true;
      for (let row = y - boundaryMargin; row <= y + boundaryMargin; row++) {
        for (let col = x - boundaryMargin; col <= end.x + boundaryMargin; col++) {
          if (row < 0 || col < 0 || row >= height || col >= width || !owned[row * width + col]) hasOwnedMargin = false;
        }
      }
      if (!hasOwnedMargin) continue;
      if (!flatMarkerSite(start) || !flatMarkerSite(end)) continue;
      // A mown tile may still belong to a facility or its access route.
      const line = Array.from({ length: length + 1 }, (_, offset) => ({ x: x + offset, y }));
      if (line.some(p => occupied.some(marker => marker && marker.x === p.x && marker.y === p.y))) continue;
      if (line.some(p => surface.facilities.some(facility =>
        (p.x >= facility.x && p.x < facility.x + facility.width
          && p.y >= facility.y && p.y < facility.y + facility.height)
        || facility.access.some(tile => tile.x === p.x && tile.y === p.y)))) continue;
      // Mowing does not clear a tree. Pick clear marker sites without filtering the shot corridor.
      if ([start, end].some(p => surface.obstacles.some(o => p.x === o.x && p.y === o.y))) continue;
      if ([start, end].some((point) => occupied.some((known) => known && Math.hypot(known.x - point.x, known.y - point.y) < 3))) continue;
      return [start, end] as const;
    }
  }
  throw new Error("No owned first-hole route found");
}

async function expectLauncherClear(page: Page) {
  const [launcher, action] = await Promise.all([
    page.getByTestId("bug-report-launcher").boundingBox(),
    page.getByTestId("tutorial-primary-action").boundingBox(),
  ]);
  if (!launcher || !action) throw new Error("Tutorial action or bug-report launcher has no visible rectangle");
  const overlaps = action.x < launcher.x + launcher.width
    && action.x + action.width > launcher.x
    && action.y < launcher.y + launcher.height
    && action.y + action.height > launcher.y;
  expect(overlaps, `tutorial action ${JSON.stringify(action)} overlaps launcher ${JSON.stringify(launcher)}`).toBe(false);
}

async function expectPanelInViewport(page: Page, panel: Locator = page.getByTestId("tutorial-card")) {
  await expect(panel).toBeVisible();
  const card = await panel.boundingBox();
  const viewport = page.viewportSize();
  if (!card || !viewport) throw new Error("Panel or viewport rectangle unavailable");
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(card.y + card.height).toBeLessThanOrEqual(viewport.height + 1);
}

function openingDetails(page: Page) {
  return page.getByTestId("opening-demo-details").getByTestId("opening-technical-details");
}

async function showOpeningDetails(page: Page) {
  const details = openingDetails(page);
  const toggle = details.locator("summary");
  await expect(toggle).toBeVisible();
  if (await details.getAttribute("open") === null) await toggle.click();
  await expect(details).toHaveAttribute("open", "");
}

async function expectComparisonReadable(page: Page) {
  const summary = page.getByTestId("opening-comparison-summary");
  const comparison = page.getByTestId("opening-comparison");
  await expect(page.getByTestId("opening-comparison-state")).toBeVisible();
  await expect(comparison).toBeHidden();
  const toggle = openingDetails(page).locator("summary");
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(openingDetails(page)).toHaveAttribute("open", "");
  await expect(summary).toBeVisible();
  await expect(comparison).toBeVisible();
  await page.getByTestId("opening-comparison-risk").first().scrollIntoViewIfNeeded();
  await expect(page.getByTestId("opening-comparison-risk").first()).toBeVisible();
  await expectPanelInViewport(page);
  const widths = await page.evaluate(() => {
    const details = document.querySelector<HTMLElement>('[data-testid="opening-demo-details"]');
    const table = document.querySelector<HTMLElement>('[data-testid="opening-comparison"]');
    return {
      documentFits: document.documentElement.scrollWidth <= window.innerWidth + 1,
      detailsFit: details ? details.scrollWidth <= details.clientWidth + 1 : false,
      tableFit: table ? table.scrollWidth <= table.clientWidth + 1 : false,
    };
  });
  expect(widths).toEqual({ documentFits: true, detailsFit: true, tableFit: true });
  await toggle.tap();
  await expect(comparison).toBeHidden();
}

async function dismissVisibleAchievementToast(page: Page): Promise<"absent" | "blocked" | "dismissed"> {
  // The optional toast expires on its own. Check and dismiss it in the same
  // browser turn so an expired toast cannot turn into a waiting locator click.
  return page.getByTestId("achievement-toast").first().evaluateAll(([toast]) => {
    if (!(toast instanceof HTMLElement) || !toast.checkVisibility({ checkVisibilityCSS: true })) return "absent";
    const { left, top, width, height } = toast.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    if (!toast.contains(hit)) return "blocked";
    toast.click();
    return "dismissed";
  });
}

async function dismissAchievementToasts(page: Page) {
  const toast = page.getByTestId("achievement-toast");
  const timeout = 5_000;
  const deadline = performance.now() + timeout;
  let dismissals = 0;
  let wasEmpty = false;

  await expect.poll(async () => {
    const empty = await toast.count() === 0;
    const settled = wasEmpty && empty;
    wasEmpty = empty;
    if (!empty && dismissals < 6 && performance.now() < deadline) {
      if (await dismissVisibleAchievementToast(page) === "dismissed") dismissals++;
    }
    return settled;
  }, { timeout, intervals: [100], message: "achievement toast queue stays empty across two checks" }).toBe(true);
}

async function dismissPostOperationOverlays(page: Page, freezeLive = false) {
  const pause = async () => {
    if (!freezeLive) return;
    await page.evaluate(() => window.__coursecraftTest!.pauseLiveSimulation());
    await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).simulation.speed)).toBe("paused");
  };
  await pause();
  let consecutiveClearPasses = 0;
  for (let pass = 0; pass < 12 && consecutiveClearPasses < 2; pass++) {
    let closedLayer = false;
    const weekClose = page.getByTestId("week-close-report");
    if (await weekClose.isVisible().catch(() => false)) {
      await page.getByTestId("week-close-continue").click();
      closedLayer = true;
      await pause();
    }
    const livingClub = page.getByTestId("living-club-panel");
    // During graduation the club can own the next modal while its lazy
    // component is still loading. Wait for its real Close button before
    // attempting the advisor behind it. The tutorial itself hides the club.
    const clubOpening = freezeLive && await page.evaluate(() => JSON.parse(window.render_game_to_text!()).livingClub.panelOpen);
    if (clubOpening || await livingClub.isVisible()) {
      await livingClub.getByRole("button", { name: "Close", exact: true }).click();
      closedLayer = true;
      await pause();
    }
    // A milestone or achievement can hide an outstanding tee offer until
    // acknowledged. Clear them in display order before using the canvas.
    const milestone = page.getByTestId("tutorial-milestone-toast");
    if (await milestone.isVisible()) {
      await milestone.getByRole("button", { name: "Dismiss milestone", exact: true }).click();
      closedLayer = true;
      await pause();
    }
    let dismissedAchievement = false;
    await expect.poll(async () => {
      const result = await dismissVisibleAchievementToast(page);
      dismissedAchievement = result === "dismissed";
      return result;
    }, { timeout: 30_000, message: "achievement toast becomes actionable or expires" }).not.toBe("blocked");
    if (dismissedAchievement) {
      closedLayer = true;
      await pause();
    }
    const teeSetupOffer = page.getByTestId("tee-setup-offer");
    if (await teeSetupOffer.isVisible().catch(() => false)) {
      await teeSetupOffer.getByRole("button", { name: "Not now", exact: true }).click();
      closedLayer = true;
      await pause();
    }
    const advisor = page.getByTestId("advisor-card");
    if (await advisor.isVisible().catch(() => false)) {
      await advisor.getByRole("button", { name: "Got it", exact: true }).click();
      closedLayer = true;
      await pause();
    }
    consecutiveClearPasses = closedLayer ? 0 : consecutiveClearPasses + 1;
    await page.evaluate(() => new Promise<void>((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))));
  }
  expect(consecutiveClearPasses, "post-operation overlays did not stabilize").toBe(2);
}

async function setInGameLocale(page: Page, locale: "en" | "pseudo") {
  await page.getByRole("button").filter({ hasText: "☰" }).click();
  const pause = page.getByTestId("pause-overlay");
  await expect(pause).toBeVisible();
  await pause.locator("button").nth(3).click();
  const settings = page.getByTestId("options-screen");
  await settings.getByRole("tab").nth(3).click();
  await settings.locator("select").last().selectOption(locale);
  await settings.locator("footer button").last().click();
  await pause.locator("button").first().click();
  await expect(page.locator("html")).toHaveAttribute("data-locale", locale);
}

async function focusOpeningHole(page: Page) {
  // The previous real authoring drag can leave Pixi's edge-pan pointer at the
  // course boundary. Re-establish an interior pointer position before the
  // visible Focus action so the test observes only the requested camera glide.
  const stage = await canvas(page);
  const bounds = await stage.boundingBox();
  if (!bounds) throw new Error("Preview-hole canvas has no visible bounds");
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.evaluate(() => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve())));
  await page.getByRole("button", { name: /^Focus (?:on preview hole|and clear the canvas)$/ }).click();
  // Observe the real camera glide; never mutate the renderer to make a click pass.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    let previous: { x: number; y: number } | null = null;
    let stable = 0;
    const timeout = window.setTimeout(() => reject(new Error("Preview-hole camera did not settle within 15 seconds")), 15_000);
    const sample = () => {
      const point = window.__coursecraftPixiTest!.tileToScreen(0, 0);
      if (point && previous && Math.hypot(point.x - previous.x, point.y - previous.y) < 0.01) stable += 1;
      else stable = 0;
      if (stable >= 12) {
        window.clearTimeout(timeout);
        resolve();
        return;
      }
      previous = point;
      window.requestAnimationFrame(sample);
    };
    window.requestAnimationFrame(sample);
  }));
}

async function pagePoint(page: Page, target: Locator, point: { x: number; y: number }) {
  const projection = await page.evaluate(({ x, y }) => {
    const renderer = window.__coursecraftPixiTest!;
    return { point: renderer.tileToScreen(x, y), viewport: renderer.viewport() };
  }, point);
  const box = await target.boundingBox();
  if (!box || !projection.point || !projection.viewport) throw new Error("Course projection unavailable");
  return {
    x: box.x + projection.point.x * box.width / projection.viewport.width,
    y: box.y + projection.point.y * box.height / projection.viewport.height,
  };
}

async function dragRoute(page: Page, target: Locator, start: { x: number; y: number }, end: { x: number; y: number }) {
  const from = await pagePoint(page, target, start);
  const to = await pagePoint(page, target, end);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

async function clickTile(page: Page, target: Locator, point: { x: number; y: number }) {
  const projected = await pagePoint(page, target, point);
  await page.mouse.click(projected.x, projected.y);
}

async function begin(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Quick Start/ }).click();
  await expect(page.getByRole("dialog", { name: "First-launch tutorial" })).toBeVisible();
  await page.getByRole("button", { name: "Start guided course" }).click();
  await expectStep(page, "welcome");
}

async function beginClassic(page: Page) {
  await beginProfile(page, "classic");
}

async function beginProfile(page: Page, profile: "classic" | "simulation", accept = true) {
  await page.goto("/");
  await page.getByRole("button", { name: "New Game" }).click();
  await page.getByRole("button", { name: "Sandbox" }).click();
  await page.getByRole("button", { name: "Next →" }).click();
  await page.getByRole("button", { name: "Next →" }).click();
  await page.getByTestId(`experience-profile-${profile}`).click();
  await page.getByRole("button", { name: "Next →" }).click();
  await page.getByRole("button", { name: "⛳ Start building" }).click();
  await expect(page.getByRole("dialog", { name: "First-launch tutorial" })).toBeVisible();
  if (accept) {
    await page.getByRole("button", { name: "Start guided course" }).click();
    await expectStep(page, "welcome");
  }
}

async function buildFirstHole(page: Page, operatorDemo = false) {
  await page.getByRole("button", { name: "Start designing" }).click();
  await expectStep(page, "paint-fairway");
  const courseCanvas = await canvas(page);
  if (operatorDemo) await page.keyboard.press("f");
  else await page.evaluate(() => window.__coursecraftPixiTest!.fitWholeCourse());
  const surface = await page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState());
  const [start, end] = candidateRoute(surface, operatorDemo ? 4 : 0);
  await dragRoute(page, courseCanvas, start, end);
  await expect(overlay(page).getByRole("button", { name: "Continue" })).toBeEnabled();
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "place-hole");
  await clickTile(page, await canvas(page), start);
  await expect(page.getByTestId("design-hole-status")).toContainText("Place flag");
  await clickTile(page, await canvas(page), end);
  await expect(overlay(page).getByRole("button", { name: "Continue" })).toBeEnabled();
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "route-readability");
  await page.getByRole("button", { name: "The route reads clearly" }).click();
  await expectStep(page, "validate-hole");
  await expect(overlay(page).getByRole("button", { name: "Continue" })).toBeEnabled();
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "invite-group");
}

async function prepareAdditionalHole(page: Page, options: { freezeLive?: boolean }) {
  // At full-course zoom the minimap can cover the far end of a new hole.
  const collapseMap = page.getByRole("button", { name: "Collapse course minimap" });
  if (await collapseMap.isVisible()) await collapseMap.click();
  const surface = await page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState());
  const [start, end] = candidateRoute(surface);
  await page.locator('[data-tutorial-target="editor-tools"]').getByRole("button", { name: "Design", exact: true }).click();
  await dismissPostOperationOverlays(page, options.freezeLive);
  const collapseTray = page.getByRole("button", { name: "Collapse design dock" });
  if (await collapseTray.isVisible()) await collapseTray.click();
  await page.evaluate(() => window.__coursecraftPixiTest!.fitWholeCourse());
  await dragRoute(page, await canvas(page), start, end);
  await expect.poll(() => page.evaluate(({ start, end }) => {
    const { width, tiles } = window.__coursecraftTest!.terrainSurfaceState();
    return tiles.slice(start.y * width + start.x + 1, start.y * width + end.x).filter(tile => tile === "fairway").length;
  }, { start, end })).toBeGreaterThanOrEqual(5);
  const slot = surface.holes.findIndex(hole => !hole.tee && !hole.green);
  expect(slot).toBeGreaterThanOrEqual(0);
  const picker = page.getByLabel("Selected hole", { exact: true });
  await picker.selectOption(String(slot));
  await expect(picker).toHaveValue(String(slot));
  await page.getByRole("button", { name: "Place tee", exact: true }).click();
  await expect(page.getByTestId("design-hole-status")).toContainText("Place tee");
  return [start, end, slot] as const;
}

async function buildAdditionalHole(page: Page, freezeLive = false) {
  await dismissPostOperationOverlays(page, freezeLive);
  const [start, end, slot] = await prepareAdditionalHole(page, { freezeLive });
  await clickTile(page, await canvas(page), start);
  await expect(page.getByTestId("design-hole-status")).toContainText("Place flag");
  await clickTile(page, await canvas(page), end);
  await expect.poll(() => page.evaluate(index =>
    window.__coursecraftTest!.terrainSurfaceState().holes[index], slot))
    .toMatchObject({ tee: start, green: end, valid: true });
}

test("ZK-1155 offers optional repair of a rough first hole through the authoritative fix overlay", async ({ page }) => {
  await begin(page);
  await page.getByRole("button", { name: "Start designing" }).click();
  await expectStep(page, "paint-fairway");
  const courseCanvas = await canvas(page);
  await page.evaluate(() => window.__coursecraftPixiTest!.fitWholeCourse());
  const surface = await page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState());
  const [start, end] = candidateRoute(surface, 0, 30);
  // Four tiles satisfy the lesson's first paint threshold but deliberately
  // leave most of the tee-to-green corridor rough.
  await dragRoute(page, courseCanvas, start, { x: start.x + 3, y: start.y });
  await expect(overlay(page).getByRole("button", { name: "Continue" })).toBeEnabled();
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "place-hole");
  await clickTile(page, await canvas(page), start);
  await clickTile(page, await canvas(page), end);
  await expect(overlay(page).getByRole("button", { name: "Continue" })).toBeEnabled();
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "route-readability");
  await page.getByRole("button", { name: "The route reads clearly" }).click();
  await expectStep(page, "validate-hole");

  await expect(overlay(page).getByTestId("tutorial-primary-action")).toBeEnabled();
  await expect(page.getByTestId("tutorial-show-fix-overlay")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectPanelInViewport(page);
  // Selecting an unplaced alternate tee used to swap the inspector evaluation
  // away from tutorial authority and hide the repair route.
  await page.getByTestId("tee-row-forward").click();
  await expect(page.getByTestId("tutorial-show-fix-overlay")).toBeVisible();
  // Escape remains an editor exit, and the guide action safely restores the
  // authoritative hole and its real control.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("fix-overlay-toggle")).toHaveCount(0);
  await page.getByTestId("tutorial-show-fix-overlay").click();
  await expect(page.getByTestId("fix-overlay-toggle")).toBeChecked();
  await expect(page.getByTestId("fix-overlay-toggle")).toBeFocused();
  const toggleBox = await page.getByTestId("fix-overlay-toggle").boundingBox();
  expect(toggleBox && toggleBox.y >= 0 && toggleBox.y + toggleBox.height <= 844, "direct recovery must reveal the off-screen toggle").toBeTruthy();

  await page.getByRole("button", { name: "Paint fairway along centerline" }).click();
  await expect(overlay(page).getByTestId("tutorial-primary-action")).toBeEnabled();
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "invite-group");
});

test.describe("ZK-1106 private operator opening", () => {
  test.use({ hasTouch: true });

  test("real UI builds, watches, edits and compares one private hole", async ({ page }, testInfo) => {
    const browserErrors: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") browserErrors.push(message.text()); });
    page.on("pageerror", (error) => browserErrors.push(error.message));
    const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text!()));
    const capture = async (name: string, panel?: Locator) => {
      if (process.env.ZK1107_EVIDENCE) {
        const original = page.viewportSize()!;
        for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
          await page.setViewportSize(viewport);
          await page.waitForTimeout(500);
          const directory = `artifacts/zk-1107/${process.env.ZK1107_EVIDENCE}`;
          mkdirSync(directory, { recursive: true });
          await page.screenshot({ path: `${directory}/${name}-${viewport.width}x${viewport.height}.png` });
          await expectPanelInViewport(page, panel);
        }
        await page.setViewportSize(original);
        await page.waitForTimeout(500);
      }
      const file = testInfo.outputPath(`${name}.png`);
      await page.screenshot({ path: file });
      await testInfo.attach(name, { path: file, contentType: "image/png" });
    };
    type PreviewShot = { id: string; number: number; club: string; from: { x: number; y: number }; landing: { x: number; y: number }; rest: { x: number; y: number }; penalties: number };
    type PreviewSummary = { id: string; holeId: string; group: Array<{ name: string; shots: number; shotEvidence: PreviewShot[] }> };
    const previewSummary = (value: unknown): PreviewSummary => {
      if (!value || typeof value !== "object") throw new Error("Expected a retained private-preview receipt");
      const candidate = value as { id?: unknown; holeId?: unknown; group?: unknown };
      if (typeof candidate.id !== "string" || typeof candidate.holeId !== "string" || !Array.isArray(candidate.group)) throw new Error("Private-preview receipt is malformed");
      return {
        id: candidate.id,
        holeId: candidate.holeId,
        group: candidate.group.map((golfer) => {
          const item = golfer as { name?: unknown; shots?: unknown; shotEvidence?: unknown };
          const rawShots = Array.isArray(item.shots) ? item.shots as Array<Record<string, unknown>> : null;
          const shots = rawShots?.length ?? item.shots;
          const shotEvidence = Array.isArray(item.shotEvidence)
            ? item.shotEvidence as PreviewShot[]
            : rawShots?.map((shot) => ({
              id: shot.id as string,
              number: shot.shotNumber as number,
              club: shot.club as string,
              from: shot.from as PreviewShot["from"],
              landing: shot.landing as PreviewShot["landing"],
              rest: shot.rest as PreviewShot["rest"],
              penalties: shot.penaltyStrokes as number,
            }));
          if (typeof item.name !== "string" || typeof shots !== "number" || !Number.isInteger(shots) || shots < 0 || !shotEvidence) throw new Error("Private-preview golfer receipt is malformed");
          return { name: item.name, shots, shotEvidence };
        }),
      };
    };
    const recordedMarkers = (evidence: PreviewSummary) => evidence.group.flatMap((golfer) => golfer.shotEvidence.map(({ id, number, club, from, landing, rest, penalties }) =>
      ({ name: golfer.name, id, number, club, from, landing, rest, penalties })));
    const visiblePenalty = async () => {
      const penaltyText = await page.getByTestId("opening-shot-penalty").textContent();
      const penaltyMatch = penaltyText?.match(/(\d+) penalty stroke/);
      if (!penaltyMatch) throw new Error("Missing visible penalty evidence for the current shot");
      return Number(penaltyMatch[1]);
    };
    const playEveryRecordedShot = async (evidence: PreviewSummary, intermediateCapture: string) => {
      await showOpeningDetails(page);
      const shots = (await state()).onboarding.orderedShots as Array<PreviewShot & { name: string }>;
      const original = recordedMarkers(evidence);
      expect(shots.filter(shot => !shot.id?.includes("-putt-"))).toHaveLength(original.length);
      for (const row of original) expect(shots).toContainEqual(row);
      expect(shots[0].name).not.toBe(shots[1].name);
      for (const golfer of evidence.group) {
        const turns = shots.filter(shot => shot.name === golfer.name);
        for (const [index, shot] of turns.entries()) {
          if (shot.id?.includes("-putt-")) {
            expect(shot.club).toBe("Putter");
            expect(shot.from).toEqual(turns[index - 1].rest);
          }
        }
      }
      expect(shots.length, "private preview must retain more than one resolved shot to prove manual playback").toBeGreaterThan(1);
      let penaltyTotal = 0;
      for (let cursor = (await state()).onboarding.opening.cursor; cursor < shots.length; cursor++) {
        const beforeStep = await state();
        const current = shots[cursor];
        expect(beforeStep.onboarding.opening.cursor, "cursor must advance exactly once per visible recorded shot").toBe(cursor);
        await expect(page.getByTestId("opening-current-shot")).toContainText(current.name);
        await expect(page.getByTestId("opening-current-shot")).toContainText(`shot ${current.number}`);
        await expect(page.getByTestId("opening-current-shot")).toHaveAttribute("data-preview-id", evidence.id);
        await expect(page.getByTestId("opening-current-shot")).toHaveAttribute("data-shot-id", current.id);
        await expect(page.getByTestId("opening-playback-frame")).toContainText(`(${current.from.x}, ${current.from.y})`);
        await expect(page.getByTestId("opening-playback-frame")).toContainText(`landing (${current.landing.x}, ${current.landing.y})`);
        await expect(page.getByTestId("opening-playback-frame")).toContainText(`lie (${current.rest.x}, ${current.rest.y})`);
        await expect(page.getByTestId("opening-demo-details")).toContainText(`Shots: ${cursor}/${shots.length}`);
        const penalty = await visiblePenalty();
        expect(penalty).toBe(current.penalties);
        penaltyTotal += penalty;
        if (cursor === 1) {
          await focusOpeningHole(page);
          await capture(intermediateCapture);
        }
        await page.getByRole("button", { name: "Next recorded shot", exact: true }).click();
        await expect.poll(() => state().then((next) => next.onboarding.opening.cursor)).toBe(cursor + 1);
      }
      expect((await state()).onboarding.opening.cursor).toBe(shots.length);
      return penaltyTotal;
    };
    const started = Date.now();
    // Keep motion enabled while exercising retained playback, speed, and
    // follow cancellation. Reduced-motion equivalence is covered separately.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    await page.getByRole("button", { name: /First-hole operator demo/ }).click();
    await expectStep(page, "welcome");
    expect((await state()).experience.profile).toBe("classic");
    await capture("01-new-private-course");
    await buildFirstHole(page, true);
    await capture("02-built-and-ready-to-invite");
    const before = await state();
    await page.getByRole("button", { name: "Invite group", exact: true }).click();
    await expectStep(page, "observe-play");
    await expect(page.getByTestId("opening-current-shot")).not.toBeEmpty();
    const retainedAtStart = await state();
    const authorityHashes = retainedAtStart.onboarding.authorityHashes;
    const startFrame = retainedAtStart.onboarding.openingPlayback;
    expect(startFrame.shotId).toBe(retainedAtStart.onboarding.preview.group[0].shotEvidence[0].id);
    expect(startFrame.ball).toEqual(startFrame.shot?.from ?? retainedAtStart.onboarding.preview.group[0].shotEvidence[0].from);
    const startPixels = await (await canvas(page)).screenshot();
    await page.getByTestId("opening-speed-0.5").click();
    await page.getByTestId("opening-play-pause").click();
    await expect.poll(() => state().then((value) => value.onboarding.openingPlayback.progress)).toBeGreaterThan(0.12);
    // Playback replaces the frame every 50 ms, so use the visible control's
    // current screen position for genuine mouse input instead of retaining a
    // DOM node across a render boundary.
    const pauseBounds = await page.getByTestId("opening-play-pause").boundingBox();
    if (!pauseBounds) throw new Error("Playback pause control has no visible bounds");
    await page.mouse.click(pauseBounds.x + pauseBounds.width / 2, pauseBounds.y + pauseBounds.height / 2);
    const moving = await state();
    expect(moving.onboarding.openingPlayback.shotId).toBe(startFrame.shotId);
    expect(moving.onboarding.openingPlayback.ball).not.toEqual(startFrame.ball);
    expect(moving.onboarding.authorityHashes).toEqual(authorityHashes);
    const movingPixels = await (await canvas(page)).screenshot();
    expect(movingPixels.equals(startPixels), "retained playback must change visible canvas pixels").toBe(false);
    await page.getByTestId("opening-replay").click();
    expect((await state()).onboarding.authorityHashes).toEqual(authorityHashes);
    await page.getByTestId("opening-skip").click();
    const skipped = await state();
    expect(skipped.onboarding.opening.cursor).toBe(startFrame.total);
    expect(skipped.onboarding.authorityHashes).toEqual(authorityHashes);
    await page.getByTestId("opening-replay").click();
    expect((await state()).onboarding.opening.cursor).toBe(0);
    await page.evaluate(() => window.__coursecraftPixiTest!.focusTileForTest(0, 0, 0.8));
    const priorProjection = await page.evaluate(() => window.__coursecraftPixiTest!.tileToScreen(0, 0)!);
    await page.getByTestId("opening-follow").click();
    await expect(page.getByTestId("opening-follow")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => {
      const current = await page.evaluate(() => window.__coursecraftPixiTest!.tileToScreen(0, 0)!);
      return Math.abs(current.x - priorProjection.x) + Math.abs(current.y - priorProjection.y);
    }).toBeGreaterThan(10);
    await page.getByTestId("opening-follow").click();
    await expect.poll(async () => {
      const current = await page.evaluate(() => window.__coursecraftPixiTest!.tileToScreen(0, 0)!);
      return Math.abs(current.x - priorProjection.x) + Math.abs(current.y - priorProjection.y);
    }).toBeLessThan(2);
    await page.getByTestId("opening-follow").click();
    const panBox = await (await canvas(page)).boundingBox();
    await page.mouse.move(panBox!.x + 300, panBox!.y + 260);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(panBox!.x + 340, panBox!.y + 300, { steps: 4 });
    await page.mouse.up({ button: "middle" });
    await expect(page.getByTestId("opening-follow")).toHaveAttribute("aria-pressed", "false");
    await page.getByTestId("opening-follow").click();
    await (await canvas(page)).dispatchEvent("wheel", { deltaY: -120, clientX: 400, clientY: 300 });
    await expect(page.getByTestId("opening-follow")).toHaveAttribute("aria-pressed", "false");
    expect((await state()).onboarding.authorityHashes).toEqual(authorityHashes);
    await focusOpeningHole(page);
    await capture("03-recorded-shot-on-course");
    const firstBaselinePenalty = await visiblePenalty();
    await page.getByRole("button", { name: "Next recorded shot", exact: true }).click();
    const observed = await state();
    const baselineStateReceipt = structuredClone(observed.onboarding.preview);
    const baselineReceipt = previewSummary(baselineStateReceipt);
    await showOpeningDetails(page);
    const baselineContext = await page.getByTestId("opening-evidence-context").textContent();
    expect(observed.onboarding.opening.cursor).toBe(1);
    expect(observed.economy).toEqual(before.economy);
    expect(observed.simulation.arrivalsRemaining).toBe(0);
    await expect(overlay(page).getByText("Progress saved", { exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: /Continue/ }).click();
    await expectStep(page, "observe-play");
    expect((await state()).onboarding.opening.cursor).toBe(1);
    const baselinePenalties = firstBaselinePenalty + await playEveryRecordedShot(baselineReceipt, "03b-intermediate-baseline-shot");
    expect((await state()).onboarding.preview).toEqual(baselineStateReceipt);
    await page.getByRole("button", { name: "Review reactions", exact: true }).click();
    await expectStep(page, "review-reaction");
    await expect(page.getByTestId("opening-observation")).toBeVisible();
    await expect(page.getByTestId("opening-diagnosis")).toBeHidden();
    for (const golfer of baselineReceipt.group) await expect(page.getByTestId("opening-observation")).toContainText(golfer.name);
    await showOpeningDetails(page);
    await expect(page.getByTestId("opening-diagnosis")).toContainText("Observed:");
    await expect(page.getByTestId("opening-diagnosis")).toContainText("shot");
    await expect(page.getByTestId("opening-diagnosis")).toContainText("landing-region");
    await openingDetails(page).locator("summary").click();
    await capture("04-evidence-backed-opportunity");
    await page.getByRole("button", { name: "Receive preview pennant", exact: true }).click();
    await page.getByRole("button", { name: "Improve this hole", exact: true }).click();
    await expectStep(page, "improve-hole");
    const rewarded = await state();
    expect(rewarded.economy.cash).toBe(before.economy.cash + 750);
    const target = rewarded.onboarding.opening.targetCells[0];
    expect(target).toBeDefined();
    const width = rewarded.course.width;
    const point = { x: target % width, y: Math.floor(target / width) };
    await focusOpeningHole(page);
    const targetIds = rewarded.onboarding.opening.targetCells;
    await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.openingPreview())).toMatchObject({
      targetIds,
      outlineCount: targetIds.length,
    });
    // The outline stays registered to the same authoritative ids while the
    // actual camera rotates. The test only reads renderer diagnostics; all
    // authoring below remains real keyboard and mouse input.
    for (let rotation = 0; rotation < 4; rotation++) {
      await page.keyboard.press("q");
      await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.openingPreview())).toMatchObject({
        targetIds,
        outlineCount: targetIds.length,
      });
      const projected = await page.evaluate(({ x, y }) => window.__coursecraftPixiTest!.tileToScreen(x, y), point);
      const viewport = await page.evaluate(() => window.__coursecraftPixiTest!.viewport());
      expect(projected).not.toBeNull();
      expect(viewport).not.toBeNull();
      expect(projected!.x).toBeGreaterThan(0);
      expect(projected!.x).toBeLessThan(viewport!.width);
      expect(projected!.y).toBeGreaterThan(0);
      expect(projected!.y).toBeLessThan(viewport!.height);
    }
    const dock = page.getByTestId("design-dock");
    if (await dock.getAttribute("data-collapsed") === "true") await dock.getByRole("button", { name: "Expand Design dock" }).click();
    await dock.getByRole("tab", { name: "Terrain", exact: true }).click();
    await dock.getByTestId("design-card-terrain-fairway").click();
    await dock.getByTestId("design-tool-curve").click();
    // Expanding the dock changes the canvas bounds. The visible Focus action
    // deliberately collapses it after material selection, then recenters the
    // same camera. At every supported layout the authoritative target must be
    // delivered to Pixi rather than a DOM overlay.
    const originalViewport = page.viewportSize()!;
    for (const viewportSize of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewportSize);
      await focusOpeningHole(page);
      await expect(dock).toHaveAttribute("data-collapsed", "true");
      const focusedCanvas = await canvas(page);
      const focusedBounds = await focusedCanvas.boundingBox();
      if (!focusedBounds) throw new Error("Focused canvas has no bounds");
      const targetScreen = await pagePoint(page, focusedCanvas, point);
      const { resolvedTarget, targetHit } = await page.evaluate(({ x, y, bounds }) => {
        const viewport = window.__coursecraftPixiTest!.viewport()!;
        const element = document.elementFromPoint(x, y) as HTMLElement | null;
        return {
          resolvedTarget: window.__coursecraftPixiTest!.screenToTile(
            (x - bounds.x) * viewport.width / bounds.width,
            (y - bounds.y) * viewport.height / bounds.height,
          ),
          targetHit: element ? {
            tagName: element.tagName,
            testId: element.dataset.testid ?? null,
            tutorialTarget: element.dataset.tutorialTarget ?? null,
            role: element.getAttribute("role"),
            text: element.textContent?.trim().slice(0, 120) ?? "",
          } : null,
        };
      }, { x: targetScreen.x, y: targetScreen.y, bounds: focusedBounds });
      console.log(`ZK-1141 target hit ${JSON.stringify({ viewportSize, target, point, targetScreen, targetHit })}`);
      expect(resolvedTarget).toEqual(point);
      expect(targetHit?.tagName, `projected target is occluded at ${viewportSize.width}x${viewportSize.height} by ${JSON.stringify(targetHit)}`).toBe("CANVAS");
      const file = testInfo.outputPath(`05-focus-clear-${viewportSize.width}x${viewportSize.height}.png`);
      await page.screenshot({ path: file });
      await testInfo.attach(`focus-clear-${viewportSize.width}x${viewportSize.height}`, { path: file, contentType: "image/png" });
    }
    await page.setViewportSize(originalViewport);
    await focusOpeningHole(page);
    const beforeRejectedPaint = await page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState().tiles);
    await clickTile(page, await canvas(page), { x: point.x + 3, y: point.y });
    await expect(page.getByTestId("opening-paint-recovery")).toContainText("missed the highlighted tiles");
    expect(await page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState().tiles)).toEqual(beforeRejectedPaint);
    await clickTile(page, await canvas(page), point);
    await expect(page.getByRole("button", { name: "Retest the same group", exact: true })).toBeEnabled();
    await capture("05-real-fairway-edit");
    const edited = await state();
    const editedSurface = await page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState());
    const changedIds = editedSurface.tiles.flatMap((terrain, index) => terrain !== beforeRejectedPaint[index] ? [index] : []);
    expect(changedIds).toEqual([target]);
    expect(editedSurface.features.at(-1)?.coverage).toEqual([target]);
    expect(edited.economy.cash).toBeLessThan(rewarded.economy.cash);
    const editDebit = rewarded.economy.cash - edited.economy.cash;
    expect(editDebit).toBe(120);
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("tutorial-primary-action")).toBeDisabled();
    await expectStep(page, "improve-hole");
    expect((await state()).economy).toEqual(rewarded.economy);
    expect((await state()).onboarding.reward).toEqual(rewarded.onboarding.reward);
    await page.keyboard.press("Control+Shift+z");
    await expect(page.getByRole("button", { name: "Retest the same group", exact: true })).toBeEnabled();
    expect((await state()).economy).toEqual(edited.economy);
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("tutorial-primary-action")).toBeDisabled();
    const touchTarget = await pagePoint(page, await canvas(page), point);
    await page.touchscreen.tap(touchTarget.x, touchTarget.y);
    await expect(page.getByRole("button", { name: "Retest the same group", exact: true })).toBeEnabled();
    const touchEditedSurface = await page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState());
    expect(touchEditedSurface.tiles.flatMap((terrain, index) => terrain !== beforeRejectedPaint[index] ? [index] : [])).toEqual([target]);
    expect(touchEditedSurface.features.at(-1)?.coverage).toEqual([target]);
    expect((await state()).economy).toEqual(edited.economy);
    // Repeating the exact committed material is a real no-op: it must not
    // append another surface feature, charge again, or disturb eligibility.
    await clickTile(page, await canvas(page), point);
    const repeatedEdit = await state();
    expect(await page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState())).toEqual(touchEditedSurface);
    expect(repeatedEdit.economy).toEqual(edited.economy);
    expect(repeatedEdit.onboarding.reward).toEqual(rewarded.onboarding.reward);
    await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.openingPreview())).toMatchObject({
      targetIds,
      outlineCount: targetIds.length,
    });
    await expect(overlay(page).getByText("Progress saved", { exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: /Continue/ }).click();
    await expectStep(page, "improve-hole");
    expect((await state()).economy).toEqual(edited.economy);
    expect((await state()).onboarding.reward).toEqual(rewarded.onboarding.reward);
    expect(await page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState())).toEqual(touchEditedSurface);
    await expect(page.getByRole("button", { name: "Retest the same group", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Retest the same group", exact: true }).click();
    await expectStep(page, "retest-play");
    const retestStarted = await state();
    const retestReceipt = previewSummary(retestStarted.onboarding.opening.candidate);
    expect(retestReceipt.holeId).toBe(baselineReceipt.holeId);
    await expect(page.getByTestId("opening-evidence-context")).toContainText(`seed ${retestStarted.onboarding.opening.context.runSeed}`);
    await expect(page.getByTestId("opening-current-shot")).toHaveAttribute("data-preview-id", retestStarted.onboarding.opening.candidate.id);
    await expect(overlay(page).getByText("Progress saved", { exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: /Continue/ }).click();
    await expectStep(page, "retest-play");
    expect((await state()).onboarding.opening.candidate).toEqual(retestStarted.onboarding.opening.candidate);
    expect((await state()).economy).toEqual(edited.economy);
    expect((await state()).onboarding.reward).toEqual(rewarded.onboarding.reward);
    const retestPenalties = await playEveryRecordedShot(retestReceipt, "05b-intermediate-retest-shot");
    expect((await state()).onboarding.preview).toEqual(baselineStateReceipt);
    await page.getByRole("button", { name: "Compare visits", exact: true }).click();
    await expectStep(page, "compare-preview");
    await expect(page.getByTestId("opening-comparison")).toBeHidden();
    await expect(page.getByTestId("opening-comparison-state")).toHaveAttribute("data-state", /positive|neutral|negative/);
    await expect(page.getByTestId("opening-comparison-cost")).toContainText(`$${editDebit}`);
    const compared = await state();
    await capture("06-honest-comparison-with-penalties");
    await showOpeningDetails(page);
    await expect(page.getByTestId("opening-comparison-penalties")).toHaveText(`Recorded penalties: ${baselinePenalties} → ${retestPenalties}.`);
    const comparedReceipt = previewSummary(compared.onboarding.opening.candidate);
    const comparisonMeasures: OpeningComparison["measures"] = compared.onboarding.opening.comparison.measures;
    const countChanges = (measures: typeof comparisonMeasures) => measures.reduce((counts, row) => {
      const compare = (before: number | undefined, after: number | undefined, improvesWhen: "lower" | "higher") => {
        if (!Number.isFinite(before) || !Number.isFinite(after) || before === after) return;
        const improved = improvesWhen === "lower" ? after! < before! : after! > before!;
        if (improved) counts.improved++;
        else counts.worsened++;
      };
      compare(row.strokesBefore, row.strokesAfter, "lower");
      // Details retain hundredths. The verdict ignores changes below a tenth of a point.
      const before = Math.round(row.satisfactionBefore * 100);
      const after = Math.round(row.satisfactionAfter * 100);
      if (Math.abs(after - before) >= 10) compare(before, after, "higher");
      compare(row.penaltiesBefore, row.penaltiesAfter, "lower");
      compare(row.riskBefore, row.riskAfter, "lower");
      compare(row.riskyLeavesBefore, row.riskyLeavesAfter, "lower");
      return counts;
    }, { improved: 0, worsened: 0 });
    const comparisonCounts = countChanges(comparisonMeasures);
    await expect(page.getByTestId("opening-comparison-summary")).toContainText(`${comparisonCounts.improved} improved, ${comparisonCounts.worsened} worsened`);
    const comparisonRows = page.getByTestId("opening-comparison-row");
    await expect(comparisonRows).toHaveCount(comparisonMeasures.length);
    for (const [index, measure] of comparisonMeasures.entries()) {
      const row = comparisonRows.nth(index);
      const cells = row.getByRole("cell");
      const percentage = new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      await expect(cells.nth(0)).toContainText(`${measure.strokesBefore} strokes · ${percentage.format(measure.satisfactionBefore)}% satisfaction`);
      await expect(cells.nth(1)).toContainText(`${measure.strokesAfter} strokes · ${percentage.format(measure.satisfactionAfter)}% satisfaction`);
      await expect(row).toContainText(`Recorded penalties: ${measure.penaltiesBefore}.`);
      await expect(row).toContainText(`Recorded penalties: ${measure.penaltiesAfter}.`);
      await expect(row).toContainText(`Risk ${measure.riskBefore} · risky leaves ${measure.riskyLeavesBefore}.`);
      await expect(row).toContainText(`Risk ${measure.riskAfter} · risky leaves ${measure.riskyLeavesAfter}.`);
    }
    await expect(page.getByTestId("opening-comparison-risk-note")).toHaveText("Risk = penalties + terrain: deep rough 2; rough/sand/water 1. Risky leaves count adverse endpoints.");
    expect(compared.economy).toEqual(edited.economy);
    expect(compared.onboarding.preview).toEqual(baselineStateReceipt);
    expect(compared.onboarding.reward).toEqual(rewarded.onboarding.reward);
    expect(comparedReceipt.holeId).toBe(baselineReceipt.holeId);
    await expectPanelInViewport(page);
    await expect(overlay(page).getByText("Progress saved", { exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: /Continue/ }).click();
    await expectStep(page, "compare-preview");
    expect((await state()).onboarding.opening.candidate).toEqual(compared.onboarding.opening.candidate);
    expect((await state()).economy).toEqual(compared.economy);
    expect((await state()).onboarding.opening.comparison.measures).toEqual(comparisonMeasures);
    await setInGameLocale(page, "pseudo");
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await expectComparisonReadable(page);
      const file = testInfo.outputPath(`06-comparison-pseudo-200-${viewport.width}x${viewport.height}.png`);
      await page.screenshot({ path: file });
      await testInfo.attach(`comparison-pseudo-200-${viewport.width}x${viewport.height}`, { path: file, contentType: "image/png" });
      if (process.env.ZK1107_EVIDENCE) {
        const directory = `artifacts/zk-1107/${process.env.ZK1107_EVIDENCE}`;
        mkdirSync(directory, { recursive: true });
        await page.screenshot({ path: `${directory}/06-comparison-pseudo-200-${viewport.width}x${viewport.height}.png` });
      }
    }
    await page.evaluate(() => localStorage.setItem("coursecraft_locale", "en"));
    await page.reload();
    await page.getByRole("button", { name: /Continue/ }).click();
    await expectStep(page, "compare-preview");
    await testInfo.attach("opening-evidence-context", { body: JSON.stringify({ context: baselineContext, viewport: page.viewportSize(), elapsedSeconds: (Date.now() - started) / 1000, before: baselineReceipt, after: comparedReceipt, penalties: { before: baselinePenalties, after: retestPenalties }, economy: { before: before.economy, rewardCredit: rewarded.economy.cash - before.economy.cash, editDebit, rewarded: rewarded.economy, edited: edited.economy } }, null, 2), contentType: "application/json" });
    const keepVisit = page.getByTestId("opening-keep-visit");
    const beforeKeep = await state();
    expect(await page.evaluate(() => localStorage.getItem("coursecraft_opening_keepsake_v1"))).toBeNull();
    await keepVisit.click();
    await expect(page.getByTestId("opening-keepsake-saved")).toBeVisible();
    expect((await state()).onboarding.authorityHashes).toEqual(beforeKeep.onboarding.authorityHashes);
    await page.reload();
    await page.getByRole("button", { name: /Continue/ }).click();
    await expectStep(page, "compare-preview");
    await expect(page.getByTestId("opening-keepsake-saved")).toBeVisible();
    await page.getByRole("button", { name: "Finish private demo", exact: true }).click();
    await expect(overlay(page)).toHaveCount(0);
    expect((await state()).onboarding).toMatchObject({ active: false, completion: "creative" });

    await canvas(page);
    await page.evaluate(() => window.__coursecraftPixiTest!.fitWholeCourse());
    const { tee, green } = (await page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState())).holes[0];
    expect(tee && green, "A finished hole must be available from the reloaded save").toBeTruthy();
    const targetCenter = { x: (tee!.x + green!.x) / 2, y: (tee!.y + green!.y) / 2 };
    const openClubBook = async () => {
      await page.getByTestId("workspace-legacy").click();
      await page.getByTestId("open-living-club").click();
      const club = page.getByTestId("living-club-panel");
      await club.getByRole("tab", { name: "Club Book" }).click();
      return club;
    };
    await openClubBook();
    const entry = page.getByTestId("opening-keepsake-entry");
    await expect(entry).toBeVisible();
    const savedText = await entry.textContent();
    expect(baselineReceipt.group.some((golfer) => savedText?.includes(golfer.name))).toBe(true);
    await expect(entry).toContainText(before.course.name);
    await capture("07-club-book-after-reload", page.getByTestId("living-club-panel"));
    const beforeRevisit = await state();
    await page.getByTestId("opening-keepsake-revisit").click();
    await expect(page.getByTestId("living-club-panel")).toHaveCount(0);
    await expect.poll(async () => {
      const { center } = (await state()).camera;
      return Math.hypot(center.x - targetCenter.x, center.y - targetCenter.y);
    }).toBeLessThan(0.5);
    const afterRevisit = await state();
    expect(afterRevisit.editor.activeHole).toBe(1);
    expect(afterRevisit.economy).toEqual(beforeRevisit.economy);
    expect(afterRevisit.simulation.speed).toBe(beforeRevisit.simulation.speed);
    expect(afterRevisit.simulation.roundsToday).toBe(beforeRevisit.simulation.roundsToday);
    expect(afterRevisit.onboarding.authorityHashes).toEqual(beforeRevisit.onboarding.authorityHashes);
    expect(afterRevisit.onboarding.opening.candidate).toEqual(beforeRevisit.onboarding.opening.candidate);
    await openClubBook();
    await page.getByTestId("opening-keepsake-remove").click();
    await expect(entry).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("coursecraft_opening_keepsake_v1"))).toBeNull();
    expect(browserErrors).toEqual([]);
  });
});

for (const pathName of ["Watch", "Reduced motion", "Skip to reactions"] as const) {
  test(`ZK-1650 Relaxed New Game · ${pathName} preserves the private pair and one reward`, async ({ page }, testInfo) => {
    const guide = overlay(page);
    const state = () => page.evaluate(() => {
      if (!window.render_game_to_text) throw new Error(document.querySelector("details")?.textContent ?? "Game state unavailable");
      return JSON.parse(window.render_game_to_text());
    });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width: 1360, height: 840 });
    await page.goto("/");
    if (pathName === "Reduced motion") {
      await page.getByRole("button", { name: /Options/ }).click();
      await page.getByRole("tab", { name: "Accessibility" }).click();
      await page.getByLabel("Reduced motion").check();
      await page.getByRole("button", { name: "Done" }).click();
    }
    await page.getByRole("button", { name: "New Game" }).click();
    await page.getByRole("button", { name: "Next →" }).click();
    await page.locator('input[type="number"]').fill("995458");
    await page.getByRole("button", { name: "Next →" }).click();
    await page.getByTestId("experience-profile-relaxed").click();
    await page.getByRole("button", { name: "Next →" }).click();
    await page.getByRole("button", { name: "⛳ Start building" }).click();
    await page.getByRole("button", { name: "Start guided course" }).click();
    await guide.getByRole("button", { name: "New hole" }).click();
    await expectStep(page, "place-hole");
    const stage = await canvas(page);
    // The Pixi canvas mounts before the first playable terrain frame.
    await page.getByTestId("course-renderer-loading").waitFor({ state: "hidden" });
    // Read the projection, bounds and tutorial mask in one frame. Separate
    // round trips can span several slow software-rendered frames on Linux.
    const tee = { x: 105, y: 101 };
    await expect.poll(() => stage.evaluate((element, tile) => {
      const renderer = window.__coursecraftPixiTest!;
      const viewport = renderer.viewport();
      const point = renderer.tileToScreen(tile.x, tile.y);
      if (!point || !viewport) throw new Error("Course projection unavailable");
      const box = element.getBoundingClientRect();
      const x = box.x + point.x * box.width / viewport.width;
      const y = box.y + point.y * box.height / viewport.height;
      return document.elementFromPoint(x, y) === element;
    }, tee)).toBe(true);
    await clickTile(page, stage, tee);
    await expect(page.getByTestId("design-hole-status")).toContainText("Place flag");
    await clickTile(page, stage, { x: 105, y: 75 });
    await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState().holes[0]))
      .toMatchObject({ tee: { x: 105, y: 101 }, green: { x: 105, y: 75 } });
    const invite = guide.getByRole("button", { name: "Invite group", exact: true });
    await expect(invite).toBeEnabled();
    const before = await state();
    expect(before.onboarding.profile).toBe("relaxed");
    await invite.click();
    await expectStep(page, "observe-play");
    const invited = await state();
    expect(invited.onboarding.preview.group).toHaveLength(2);
    await expect(guide.getByRole("button", { name: "Watch", exact: true })).toBeVisible();
    await expect(guide.getByRole("button", { name: "Skip to reactions" })).toBeVisible();
    if (pathName === "Skip to reactions") {
      await guide.getByRole("button", { name: pathName }).click();
    } else {
      await guide.getByRole("button", { name: "Watch", exact: true }).click();
      if (pathName === "Reduced motion") {
        await expect(page.getByTestId("opening-play-pause")).toHaveCount(0);
        await page.getByTestId("opening-step").click();
      } else {
        await expect.poll(() => state().then(s => s.onboarding.openingPlayback?.running)).toBe(true);
        // Observe the actual second shot without serializing the entire game
        // each frame. The paused cursor and saved visit are checked below.
        await expect(guide.getByText(/^Shot 2 of \d+$/)).toBeVisible({ timeout: 20_000 });
        await page.getByTestId("opening-play-pause").click();
      }
      const paused = await state();
      expect(paused.onboarding.openingPlayback.running).toBe(false);
      expect(paused.onboarding.opening.cursor).toBeGreaterThan(0);
      await expect(guide.getByText("Progress saved", { exact: true })).toBeVisible();
      await page.reload();
      await page.getByRole("button", { name: /Continue/ }).click();
      await expectStep(page, "observe-play");
      const restored = await state();
      expect(restored.onboarding.opening).toEqual(paused.onboarding.opening);
      expect(restored.onboarding.preview).toEqual(invited.onboarding.preview);
      expect(restored.onboarding.openingPlayback.running).toBe(false);
      if (pathName === "Watch") {
        await page.getByTestId("opening-play-pause").click();
        await expect.poll(() => state().then(s => s.onboarding.openingPlayback.running)).toBe(true);
      }
      await page.getByTestId("opening-skip").click();
      await guide.getByRole("button", { name: "Review reactions", exact: true }).click();
      await expect(page.getByTestId("opening-observed-golfer").first()).toBeVisible();
    }
    await expectStep(page, "review-reaction");
    await expect(guide.getByTestId("opening-observed-golfer").first()).toContainText("rough");
    await expect(guide).not.toContainText("There is no fairway edit");
    expect((await state()).economy).toEqual(before.economy);
    await page.screenshot({ path: testInfo.outputPath("relaxed-reactions.png") });
    await guide.getByRole("button", { name: "Receive preview pennant" }).click();
    await expectStep(page, "creative-reward");
    await guide.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(guide).toHaveCount(0);
    const after = await state();
    expect(after.onboarding).toMatchObject({ profile: "relaxed", completion: "creative", active: false,
      preview: invited.onboarding.preview, reward: { id: "founders-preview-pennant", cash: 750, reputation: 1 } });
    expect(after.economy.cash).toBe(before.economy.cash + 750);
    expect(after.economy.reputation).toBe(before.economy.reputation + 1);
    expect(after.simulation).toMatchObject({ roundsToday: 0, arrivalsRemaining: 0, onCourse: 0 });
    expect(errors).toEqual([]);
  });
}

test("one-hole invited preview is save-safe, evidence-backed, and rewards exactly once", async ({ page }) => {
  await begin(page);
  await canvas(page);
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).editor.activeRoute)).toBeNull();
  await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.routeOverlay())).toMatchObject({
    geometrySamples: 0,
    semanticTargets: 0,
    fullShotSegments: 0,
    expectedPutts: 0,
  });
  await buildFirstHole(page);
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).editor.activeHole)).toBe(1);
  await expect(page.getByRole("heading", { name: "Hole 1" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).editor.activeRoute)).toMatchObject({
    par: 3,
    fullShots: 1,
    segments: 1,
    semanticTargets: 1,
    expectedPutts: 2,
    plannedStrokes: 3,
  });
  await expect.poll(() => page.evaluate(() => window.__coursecraftPixiTest!.routeOverlay())).toMatchObject({
    visibleLayers: 2,
    semanticTargets: 1,
    fullShotSegments: 1,
    expectedPutts: 2,
  });
  const routeOverlay = await page.evaluate(() => window.__coursecraftPixiTest!.routeOverlay());
  expect(routeOverlay.geometrySamples).toBeGreaterThan(routeOverlay.semanticTargets);
  const activeRoute = await page.evaluate(() => JSON.parse(window.render_game_to_text!()).editor.activeRoute);
  expect(activeRoute.geometrySamples).toBeGreaterThan(activeRoute.semanticTargets);
  await expectPanelInViewport(page);
  await expectLauncherClear(page);
  const beforePreview = await page.evaluate(() => JSON.parse(window.render_game_to_text!()).economy);
  await page.screenshot({ path: path.join(evidenceDir, "01-before-private-invite.png") });

  await page.getByRole("button", { name: "Invite group" }).click();
  await expectStep(page, "observe-play");
  await expect(overlay(page).getByRole("button", { name: "Watch", exact: true })).toBeVisible();
  const observed = await page.evaluate(() => JSON.parse(window.render_game_to_text!()));
  expect(observed.onboarding.preview.group).toHaveLength(2);
  expect(observed.onboarding.preview.group.every((golfer: { shots: number; thought: string }) => golfer.shots > 0 && golfer.thought.length > 0)).toBe(true);
  expect(observed.simulation.arrivalsRemaining).toBe(0);
  expect(observed.economy).toEqual(beforePreview);

  await expect(overlay(page).getByText("Progress saved")).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await page.getByRole("button", { name: /Continue/ }).click();
  await expectStep(page, "observe-play");
  await expect(overlay(page).getByRole("button", { name: "Watch", exact: true })).toBeVisible();
  await overlay(page).getByRole("button", { name: "Skip to reactions", exact: true }).click();
  await expectStep(page, "review-reaction");
  await expect(page.getByTestId("invited-preview-evidence")).toBeVisible();
  await page.getByRole("button", { name: "Receive preview pennant" }).click();
  await expectStep(page, "creative-reward");
  await expect(page.getByTestId("invited-preview-reward-receipt")).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).editor.activeHole)).toBe(1);
  await expectPanelInViewport(page);
  await expectLauncherClear(page);
  const rewarded = await page.evaluate(() => JSON.parse(window.render_game_to_text!()));
  expect(rewarded.economy.cash).toBe(beforePreview.cash + 750);
  expect(rewarded.economy.reputation).toBe(beforePreview.reputation + 1);
  expect(rewarded.onboarding.reward).toMatchObject({ id: "founders-preview-pennant", cash: 750, reputation: 1 });
  await page.screenshot({ path: path.join(evidenceDir, "02-after-preview-reward.png") });

  await page.reload();
  await page.getByRole("button", { name: /Continue/ }).click();
  await expectStep(page, "creative-reward");
  const replay = await page.evaluate(() => JSON.parse(window.render_game_to_text!()).economy);
  expect(replay).toEqual(rewarded.economy);
  expect(rewarded.onboarding.profile).toBe("relaxed");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(overlay(page)).toHaveCount(0);
  const completed = await page.evaluate(() => JSON.parse(window.render_game_to_text!()).onboarding);
  expect(completed).toMatchObject({ active: false, completion: "creative" });
});

test("keyboard, modal, responsive, tooltip, restart, and Simulation JIT paths remain usable", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Options/ }).click();
  await page.getByRole("tab", { name: "Accessibility" }).click();
  await page.getByLabel("Text scale").selectOption("130");
  await page.getByLabel("Reduced motion").check();
  await page.getByRole("button", { name: "Done" }).click();

  await beginProfile(page, "simulation", false);
  await expect(page.getByRole("button", { name: "Start guided course" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "First-launch tutorial" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Game paused" })).toHaveCount(0);
  await dismissAchievementToasts(page);
  await setInGameLocale(page, "pseudo");
  const tutorialLauncher = page.getByTestId("tutorial-launcher");
  await expect(tutorialLauncher).toContainText(/Tütôrïál/);
  await tutorialLauncher.click();
  await expectStep(page, "welcome");
  const welcomeDialog = page.getByRole("dialog", { name: /Shápë ôñë mëmôráblë hôlë/ });
  await expect(welcomeDialog).toBeVisible();
  await expect(welcomeDialog).toContainText(/Sët á tëë áñd á flág/);
  await expectPanelInViewport(page);
  await expectLauncherClear(page);
  const pseudoPrimary = page.getByTestId("tutorial-primary-action");
  await expect(pseudoPrimary).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(welcomeDialog.getByRole("button", { name: /Rëstárt güïdë/ })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(pseudoPrimary).toBeFocused();
  await page.keyboard.press("Escape");
  await expectStep(page, "welcome");
  await expect(welcomeDialog).toBeVisible();
  await expect(pseudoPrimary).toBeFocused();
  await expect(page.getByRole("dialog", { name: /Gámë páüsëd/ })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expectStep(page, "paint-fairway");
  const pseudoPaintDialog = page.getByRole("dialog", { name: /Páïñt á wëlçômïñg fáïrwáÿ/ });
  await expect(pseudoPaintDialog.getByRole("button", { name: /Rëstárt güïdë/ })).toBeFocused();
  await expect(overlay(page).getByText(/Prôgrëss sávëd/)).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => localStorage.setItem("coursecraft_locale", "en"));
  await page.reload();
  await page.getByRole("button", { name: /Continue/ }).click();
  await expectStep(page, "paint-fairway");
  const paintDialog = page.getByRole("dialog", { name: "Paint a welcoming fairway" });
  await expect(paintDialog.getByRole("button", { name: "Restart guide" })).toBeFocused();
  await page.getByRole("button", { name: "Restart guide" }).click();
  await expectStep(page, "welcome");
  await expect(page.getByTestId("tutorial-primary-action")).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("data-reduced-motion", "true");
  expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe("130%");
  for (const viewport of [{ width: 1280, height: 720 }, { width: 800, height: 700 }]) {
    await page.setViewportSize(viewport);
    await expectPanelInViewport(page);
    await expectLauncherClear(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await buildFirstHole(page);
  await page.getByRole("button", { name: "Invite group" }).click();
  await expectStep(page, "observe-play");
  await page.getByRole("button", { name: "Review reactions" }).click();
  await expectStep(page, "review-reaction");
  await page.getByRole("button", { name: "Receive preview pennant" }).click();
  await expectStep(page, "creative-reward");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(overlay(page)).toHaveCount(0);
  await expect(page.getByTestId("tutorial-launcher")).toBeFocused();
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).onboarding)).toMatchObject({
    profile: "simulation",
    active: false,
    completion: "creative",
    jitQueue: ["advanced-design", "enterprise", "legacy"],
  });

  const help = page.getByRole("button", { name: /Help/ });
  await help.hover();
  await expect(page.getByRole("tooltip")).toContainText("searchable reference");
  await help.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Golfopedia" })).toBeVisible();
  await expect(page.getByLabel("Search Golfopedia")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(help).toBeFocused();
  await page.getByRole("button", { name: "Open pause menu" }).click();
  await expect(page.getByRole("dialog", { name: "Game paused" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Game paused" })).toHaveCount(0);
});

test("ZK-1584 Classic watches the first pair and returns to the three-hole guide", async ({ page }, testInfo) => {
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text!()));
  const capture = async (name: string) => {
    if (!openingEvidence) return;
    const file = testInfo.outputPath(`${name}.png`);
    await page.screenshot({ path: file });
    await testInfo.attach(name, { path: file, contentType: "image/png" });
  };
  const guide = overlay(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await beginClassic(page);
  await buildFirstHole(page, true);
  const before = await state();
  await guide.getByRole("button", { name: "Invite group", exact: true }).click();
  await expectStep(page, "observe-play");
  const invitation = (await state()).onboarding;
  expect(invitation.opening).toBeNull();
  expect(invitation.preview.group).toHaveLength(2);
  for (const golfer of invitation.preview.group) await expect(guide).toContainText(golfer.name);
  await expect(page.getByTestId("invited-preview-evidence")).toHaveCount(0);
  await capture("01-classic-invitation");
  await guide.getByRole("button", { name: "Watch", exact: true }).click();
  const first = invitation.preview.group[0].shotEvidence[0];
  await expect.poll(() => state().then((s) => s.onboarding.openingPlayback)).toMatchObject({
    shotId: first.id, landing: first.landing, running: true,
  });
  if (openingEvidence) {
    await expect.poll(() => state().then((s) => s.onboarding.openingPlayback.progress), {
      timeout: 20_000, intervals: [50, 100],
    }).toBeGreaterThanOrEqual(.78);
    await capture("02-classic-landing");
  }
  await expect.poll(() => state().then((s) => s.onboarding.opening.cursor), { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  await page.getByTestId("opening-play-pause").click();
  const paused = await state();
  expect(paused.onboarding.opening.cursor, "One click on Watch plays the second retained shot immediately after the first").toBe(1);
  expect(paused.onboarding.openingPlayback.running).toBe(false);
  expect(paused.onboarding.authorityHashes).toEqual(invitation.authorityHashes);
  await page.getByTestId("opening-follow").click();
  await expect(page.getByTestId("opening-follow")).toHaveAttribute("aria-pressed", "true");
  const bounds = (await (await canvas(page)).boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 3);
  await page.mouse.wheel(0, -120);
  await expect(page.getByTestId("opening-follow")).toHaveAttribute("aria-pressed", "false");
  await expect(guide.getByText("Progress saved", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /Continue/ }).click();
  await expectStep(page, "observe-play");
  const resumed = await state();
  expect(resumed.onboarding.opening).toEqual(paused.onboarding.opening);
  expect(resumed.onboarding.preview).toEqual(invitation.preview);
  expect(resumed.onboarding.openingPlayback.running).toBe(false);
  await page.getByTestId("opening-skip").click();
  await guide.getByRole("button", { name: "Review reactions", exact: true }).click();
  await expectStep(page, "review-reaction");
  await expect(page.getByTestId("opening-observation")).toBeVisible();
  await expect(page.getByTestId("invited-preview-evidence")).toBeVisible();
  await capture("03-classic-reaction");
  await guide.getByRole("button", { name: "Receive preview pennant", exact: true }).click();
  await expectStep(page, "creative-reward");
  const rewarded = await state();
  expect(rewarded.economy.cash).toBe(before.economy.cash + 750);
  expect(rewarded.onboarding.reward).toMatchObject({ id: "founders-preview-pennant", cash: 750 });
  const target = rewarded.onboarding.opening.targetCells[0];
  // An ordinary random site can have no suitable rough. Do not reroll for a diagnosis.
  if (target != null) {
    await expect(guide.getByRole("button", { name: "Keep design", exact: true })).toBeEnabled();
    await guide.getByRole("button", { name: "Improve this hole", exact: true }).click();
    await expectStep(page, "improve-hole");
    await focusOpeningHole(page);
    const width = rewarded.course.width;
    await clickTile(page, await canvas(page), { x: target % width, y: Math.floor(target / width) });
    const retest = guide.getByRole("button", { name: "Retest the same group", exact: true });
    await expect(retest).toBeEnabled();
    await capture("04-classic-edit");
    const edited = await state();
    expect(edited.economy.cash).toBeLessThan(rewarded.economy.cash);
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("tutorial-primary-action")).toBeDisabled();
    expect((await state()).economy).toEqual(rewarded.economy);
    await page.keyboard.press("Control+Shift+z");
    await expect(retest).toBeEnabled();
    expect((await state()).economy).toEqual(edited.economy);
    await retest.click();
    await expectStep(page, "retest-play");
    const revisit = (await state()).onboarding.opening;
    expect(revisit.candidate.runSeed).toBe(revisit.context.runSeed);
    expect(revisit.candidate.group.map(({ id, name, archetype }: { id: string; name: string; archetype: string }) => ({ id, name, archetype }))).toEqual(revisit.context.cohort);
    await page.getByTestId("opening-skip").click();
    await guide.getByRole("button", { name: "Compare visits", exact: true }).click();
    await expectStep(page, "compare-preview");
    await expect(page.getByTestId("opening-comparison-state")).toBeVisible();
    await capture("05-classic-comparison");
    expect((await state()).economy).toEqual(edited.economy);
  }
  await guide.getByRole("button", { name: "Keep design", exact: true }).click();
  await expectStep(page, "public-three");
  await capture("06-classic-handoff");
  const handedOff = await state();
  expect(handedOff.onboarding.opening).toBeNull();
  expect(handedOff.onboarding.milestones).toEqual([]);
  expect(handedOff.onboarding.reward).toEqual(rewarded.onboarding.reward);
  expect(handedOff.onboarding.authorityHashes.rewardLedger).toEqual(rewarded.onboarding.authorityHashes.rewardLedger);
  expect(handedOff.simulation).toMatchObject({ arrivalsRemaining: 0, onCourse: 0, roundsToday: 0 });
});

test("Classic completes three-hole public operations through weekly results and graduation", async ({ page }) => {
  test.setTimeout(1_500_000);
  await beginClassic(page);
  await buildFirstHole(page);
  await page.getByRole("button", { name: "Invite group" }).click();
  await expectStep(page, "observe-play");
  await expect(overlay(page).getByRole("button", { name: "Watch", exact: true })).toBeVisible();
  await overlay(page).getByRole("button", { name: "Skip to reactions", exact: true }).click();
  await expect(page.getByTestId("opening-demo-details")).toHaveCount(0);
  await expectStep(page, "review-reaction");
  await page.getByRole("button", { name: "Receive preview pennant" }).click();
  await expectStep(page, "creative-reward");
  await page.getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "public-three");
  await buildAdditionalHole(page);
  await expectStep(page, "public-three");
  await buildAdditionalHole(page);
  await expect(overlay(page).getByRole("button", { name: "Continue" })).toBeEnabled();
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).onboarding.milestones)).toEqual([3]);
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).onboarding.publicOperation)).toMatchObject({
    unlocked: true,
    validHoles: 3,
  });
  await page.evaluate(() => {
    for (let index = 0; index < 8; index++) window.advanceTime?.(2_000);
  });
  await expect.poll(() => page.evaluate(() => {
    const simulation = JSON.parse(window.render_game_to_text!()).simulation;
    return simulation.onCourse + simulation.roundsToday;
  })).toBeGreaterThan(0);
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "course-pricing");
  await page.getByLabel(/Green fee/).press("ArrowRight");
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "staffing");
  await page.getByRole("button", { name: /Staff level/ }).click();
  // Put focus on the newly highlighted slider before the guide's next paint.
  // Its deferred focus must not take the player's first arrow key.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[data-testid="tutorial-overlay"][data-step-id="maintenance"]')) return;
      observer.disconnect();
      document.querySelector<HTMLInputElement>('[data-testid="management-maintenance-target"]')?.focus();
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-step-id"], childList: true });
  });
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "maintenance");
  const maintenance = page.getByLabel(/Maintenance budget/);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(maintenance).toBeFocused();
  const budget = Number(await maintenance.inputValue());
  await page.keyboard.press("ArrowRight");
  await expect(maintenance).toHaveValue(String(budget + 50));
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "weekly-results");
  // Clear awards earned while opening the public course before settling the week.
  await dismissAchievementToasts(page);
  const currentWeek = await page.evaluate(() => window.__coursecraftTest!.state().week);
  await page.evaluate(() => {
    for (let index = 0; index < 1_120; index++) window.advanceTime?.(2_000);
  });
  // The week counter advances before the deferred report mounts. Require
  // both publications within the same transition budget, then check its UI.
  const weekCloseReport = page.getByTestId("week-close-report");
  await expect.poll(async () => ({
    week: await page.evaluate(() => window.__coursecraftTest!.state().week),
    reports: await weekCloseReport.count(),
  }), { timeout: 60_000 }).toEqual({ week: currentWeek + 1, reports: 1 });
  await expect(weekCloseReport).toBeVisible();
  await expect(weekCloseReport.getByText(`Week ${currentWeek} complete`, { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).simulation.weekReport)).toMatchObject({ week: currentWeek });
  const completedWeekProfit = (await weekCloseReport.locator(".cc-week-close-profit").innerText()).replace(/^Profit /, "");
  await weekCloseReport.getByRole("button", { name: "Continue to Monday", exact: true }).click();
  await expect(weekCloseReport).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).simulation.weekReport)).toBeNull();

  const lastWeek = page.locator('[data-tutorial-target="weekly-report"]').filter({ hasText: "Last week" });
  await expect(lastWeek.getByText("Last week", { exact: true })).toBeVisible();
  await expect(lastWeek.getByText("Profit:", { exact: true }).locator("..")).toHaveText(`Profit: ${completedWeekProfit}`);
  await expect(overlay(page).getByRole("button", { name: "Continue" })).toBeEnabled();
  await overlay(page).getByRole("button", { name: "Continue" }).click();
  await expectStep(page, "graduation");
  await expect(weekCloseReport).toHaveCount(0);
  const finishGuide = overlay(page).getByRole("button", { name: "Finish guide", exact: true });
  await expect(finishGuide).toBeVisible();
  await finishGuide.click();
  await expect(overlay(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).onboarding)).toMatchObject({
    profile: "classic",
    active: false,
    completion: "full",
  });
  await expect(page.getByRole("button", { name: /Help/ })).toBeEnabled();

  // Continue the same authoritative Classic run from its public three-hole
  // operation to a real nine-hole course. This preserves one browser trace
  // across design -> observe -> manage -> improve -> expand instead of using
  // a fixture whose round length merely says nine.
  await dismissPostOperationOverlays(page, true);
  await dismissAchievementToasts(page);
  for (let expectedHoles = 4; expectedHoles <= 9; expectedHoles++) {
    await buildAdditionalHole(page, true);
    await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState().holes.filter((hole) => hole.valid).length)).toBe(expectedHoles);
  }
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).onboarding.milestones)).toEqual([3, 6, 9]);
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).onboarding.publicOperation)).toMatchObject({
    unlocked: true,
    validHoles: 9,
  });
  await page.screenshot({ path: path.join(evidenceDir, "03-classic-nine-hole-management-cycle.png"), fullPage: true });
});

test("additional tees are opt-in through Details, including after restarting the draft", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Quick Start", exact: true }).click();
  await page.getByRole("dialog", { name: "First-launch tutorial" }).getByRole("button", { name: "Skip tutorial", exact: true }).click();
  await canvas(page);
  await buildAdditionalHole(page, true);
  await dismissAchievementToasts(page);
  const offer = page.getByTestId("tee-setup-offer");
  await expect(offer).toBeHidden();
  await expect(page.getByRole("button", { name: "New hole", exact: true })).toBeVisible();

  const [tee, green] = await prepareAdditionalHole(page, { freezeLive: true });
  const placeTee = async () => {
    await clickTile(page, await canvas(page), tee);
    await expect(page.getByTestId("design-hole-status")).toContainText("Place flag");
    await expect(offer).toBeHidden();
  };
  await placeTee();
  await page.getByRole("button", { name: "Back to tee", exact: true }).click();
  await expect(page.getByTestId("design-hole-status")).toContainText("Place tee");
  await expect(offer).toBeHidden();

  await placeTee();
  await clickTile(page, await canvas(page), green);
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.terrainSurfaceState().holes.filter(hole => hole.valid).length)).toBe(2);
  await dismissAchievementToasts(page);
  await expect(offer).toBeHidden();
  await page.locator(".cc-studio-details-toggle").click();
  await page.getByRole("button", { name: "Additional tee boxes", exact: true }).click();
  await expect(offer).toBeVisible();
  await offer.getByTestId("offer-forward-tee").click();
  await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text!()).editor)).toMatchObject({
    activeHole: 2,
    setupPlacement: { kind: "tee", key: "forward" },
  });
});

test("week-close report owns pointer and keyboard input across supported viewports", async ({ page }, testInfo) => {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page.getByRole("button", { name: "Quick Start" }).click();
    await expect.poll(() => page.evaluate(() => window.__coursecraftTest?.state().screen)).toBe("game");
    const tutorialOffer = page.getByRole("dialog", { name: "First-launch tutorial" });
    if (await tutorialOffer.count()) await tutorialOffer.getByRole("button", { name: "Skip tutorial" }).click();

    await canvas(page);
    const pause = page.getByRole("button", { name: "Open pause menu" });
    await pause.focus();
    await expect(pause).toBeFocused();
    await page.evaluate(() => window.__coursecraftTest!.startWeekCloseFixture(3));

    const report = page.getByTestId("week-close-report");
    const continueButton = report.getByTestId("week-close-continue");
    await expect(report).toBeVisible({ timeout: 15_000 });
    await expect(continueButton).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.querySelector<HTMLElement>(".cc-main")?.inert)).toBe(true);

    const main = await page.locator(".cc-main").boundingBox();
    if (!main) throw new Error("Main game surface is unavailable");
    const blockedPoint = { x: main.x + 4, y: main.y + 4 };
    await expect.poll(() => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-testid="week-close-report"]') !== null, blockedPoint)).toBe(true);
    await page.mouse.click(blockedPoint.x, blockedPoint.y);
    await expect(report).toBeVisible();
    await expect(page.getByTestId("pause-overlay")).toHaveCount(0);

    const summary = report.locator("summary");
    const reportBody = report.getByTestId("week-close-body");
    const appearance = await reportBody.evaluate(element => {
      const panel = getComputedStyle(element);
      const app = getComputedStyle(document.querySelector(".cc-app")!);
      const tokens = ["--biome-surface", "--biome-season-surface", "--biome-edge", "--biome-weather-edge"];
      return { background: panel.backgroundColor, tokens: tokens.map(token => ({ token, panel: panel.getPropertyValue(token).trim(), app: app.getPropertyValue(token).trim() })) };
    });
    expect(appearance.background).not.toBe("rgba(0, 0, 0, 0)");
    for (const token of appearance.tokens) { expect(token.app, token.token).not.toBe(""); expect(token.panel, token.token).toBe(token.app); }
    await testInfo.attach(`week-close-appearance-${viewport.width}`, { body: JSON.stringify(appearance), contentType: "application/json" });
    await page.keyboard.press("Tab");
    await expect(reportBody).toBeFocused();
    await continueButton.focus();
    await expect(continueButton).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(summary).toBeFocused();
    await page.keyboard.press("Enter");
    const audiences = report.getByTestId("week-close-audiences");
    await page.keyboard.press("Tab");
    await expect(audiences).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(reportBody).toBeFocused();
    const bodyScroll = await reportBody.evaluate(element => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
    if (bodyScroll.scrollHeight > bodyScroll.clientHeight) {
      await reportBody.evaluate(element => { element.scrollTop = 0; });
      await page.keyboard.press("PageDown");
      await expect.poll(() => reportBody.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    }
    await page.keyboard.press("Shift+Tab");
    await expect(audiences).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(report).toBeVisible();
    await expect(page.getByTestId("pause-overlay")).toHaveCount(0);
    await page.keyboard.press("Shift+Tab");
    await expect(summary).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(continueButton).toBeFocused();
    await testInfo.attach(`week-close-expanded-${viewport.width}`, { body: await page.screenshot({ path: testInfo.outputPath(`zk382-week-close-game-${viewport.width}-green.png`) }), contentType: "image/png" });
    await page.keyboard.press("Enter");
    await expect(report).toHaveCount(0);
    await expect(pause).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.querySelector<HTMLElement>(".cc-main")?.inert)).toBe(false);
  }
});

test.describe("ZK-1649 · tee and flag from New Game", () => {
  test.use({ hasTouch: true });
  for (const input of ["keyboard", "touch"] as const) {
    test(`${input} places both markers once and revisits skipped slots`, async ({ page }) => {
      test.setTimeout(90_000);
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const state = () => page.evaluate(() => ({
        holes: window.__coursecraftTest!.terrainSurfaceState().holes.map(({ tee, green }) => ({ tee, green })),
        cash: JSON.parse(window.render_game_to_text!()).economy.cash,
      }));
      await page.setViewportSize(input === "touch" ? { width: 390, height: 844 } : { width: 1360, height: 840 });
      await page.goto("/");
      await button("New Game").click();
      await button("Next →").click();
      await page.locator('input[type="number"]').fill("995458");
      await button("Next →").click();
      await page.getByTestId("experience-profile-relaxed").click();
      await button("Next →").click();
      await button("⛳ Start building").click();
      await button("Start guided course").click();
      await button("New hole").click();
      const stage = await canvas(page);
      const aim = page.getByLabel(/Hole placement\. Aim/);
      const place = async (x: number, y: number) => {
        const point = await pagePoint(page, stage, { x: input === "touch" ? x : x - 1, y });
        if (input === "touch") {
          const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, point);
          expect(hit, JSON.stringify(point)).toBe("CANVAS");
          await page.touchscreen.tap(point.x, point.y);
        } else {
          await aim.focus();
          await page.mouse.move(point.x, point.y);
          await page.keyboard.press("ArrowRight");
          await page.keyboard.press("Enter");
        }
      };
      // The narrow course pane crops the far west edge of the desktop route.
      const teeY = input === "touch" ? 95 : 101;
      const initial = await state();
      await place(105, teeY);
      await expect(page.getByTestId("design-hole-status")).toContainText("Place flag");
      expect((await state()).cash).toBe(initial.cash);
      await place(105, 75);
      await expect(overlay(page).getByText("Open free practice", { exact: true })).toBeVisible();
      const saved = await state();
      expect(saved.holes[0]).toEqual({ tee: { x: 105, y: teeY }, green: { x: 105, y: 75 } });
      expect(saved.cash).toBeLessThan(initial.cash);
      await overlay(page).getByText("Open free practice", { exact: true }).click();
      await expect(page.getByTestId("live-stat-on-course")).toContainText("2");
      await expect(page.getByLabel("Local practice", { exact: true })).toContainText(/\w+ [A-Z]\./);
      if (input === "touch") {
        const row = page.getByLabel("Local practice", { exact: true });
        const [pane, score] = await Promise.all([stage.boundingBox(), row.boundingBox()]);
        expect(score!.y).toBeGreaterThanOrEqual(pane!.y + pane!.height);
        await expect(row.locator("small")).toBeInViewport({ ratio: 1 });
        await expect(page.getByLabel("Local practice", { exact: true }).getByRole("button", { name: "Close free practice" })).toBeInViewport({ ratio: 1 });
      }
      await page.getByLabel("Local practice", { exact: true }).getByRole("button", { name: "Close free practice" }).click();
      await expect(page.getByLabel("Local practice", { exact: true })).toContainText("Finishing");
      const pick = page.getByLabel("Selected hole");
      await expect(pick).toHaveValue("0");
      await button("New hole").click();
      await expect(pick).toHaveValue("1");
      await expect(page.getByTestId("design-hole-status")).toContainText("Place tee");
      await pick.selectOption("8");
      await expect(pick).toHaveValue("8");
      await pick.selectOption("0");
      await button("New hole").click();
      await expect(pick).toHaveValue("1");
      await pick.selectOption("0");
      await expect(page.getByTestId("design-hole-status")).toContainText("yd · Par");
      await pick.selectOption("2");
      expect(await state()).toEqual(saved);
      await page.getByTestId("design-hole-status").click();
      await page.keyboard.press("Control+KeyS");
      await expect(page.locator('.sr-only[role="status"]')).toContainText("Quick save complete");
      await page.reload();
      await page.getByRole("button", { name: /Continue/ }).click();
      await canvas(page);
      await expect.poll(state).toEqual(saved);
      await pick.selectOption("2");
      await expect(page.getByTestId("design-hole-status")).toContainText("Unfinished");
      await button("Place tee").click();
      await expect(page.getByTestId("design-hole-status")).toContainText("Place tee");
    });
  }
});

test("ZK-1710 · a blank parcel opens on real markers and hands off to Fairway without moving the camera", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const status = page.getByTestId("design-hole-status");
  const state = () => page.evaluate(() => {
    const { economy, camera, editor } = JSON.parse(window.render_game_to_text!());
    const { tee, green, valid } = window.__coursecraftTest!.terrainSurfaceState().holes[0];
    return { cash: economy.cash, center: camera.center, zoom: camera.zoom, tee, green, valid,
      selected: editor.selectedDesignItem, mode: editor.mode };
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await button("New Game").click();
  await button("Next →").click();
  await page.locator('input[type="number"]').fill("995458");
  await button("Next →").click();
  await button("Next →").click();
  await button("⛳ Start building").click();
  await button("Skip tutorial").click();
  const stage = await canvas(page);
  await page.getByTestId("course-renderer-loading").waitFor({ state: "hidden" });
  await expect(status).toHaveText("Hole 1 · Place tee");
  const marker = page.getByTestId("design-place-tee");
  await expect(marker).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("design-place-flag")).toBeDisabled();
  await expect(page.getByTestId("design-card-terrain-tee")).toBeHidden();
  await expect(page.getByTestId("design-card-terrain-green")).toBeHidden();
  const initial = await state();
  const tee = { x: 105, y: 101 };
  const green = { x: 105, y: 75 };
  const place = async (tile: typeof tee) => {
    const point = await pagePoint(page, stage, tile);
    expect(await stage.evaluate((canvas, p) => document.elementFromPoint(p.x, p.y) === canvas, point)).toBe(true);
    await page.mouse.click(point.x, point.y);
  };
  await place(tee);
  await expect(status).toHaveText("Hole 1 · Place flag");
  await place(tee);
  expect(await state()).toEqual(initial);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("design-place-flag")).toBeDisabled();
  expect(await state()).toMatchObject({ tee: null, green: null, cash: initial.cash });
  await marker.click();
  await place(tee);
  await page.locator(".cc-studio-details-toggle").click();
  await expect(status).toHaveText("Hole 1 · Place flag");
  await page.locator(".cc-studio-details-toggle").click();
  await place(green);
  await expect(status).toHaveText("Hole 1 · 260 yd · Par 3");
  await expect.poll(state).toMatchObject({ tee, green, valid: true, cash: initial.cash - 450,
    center: initial.center, zoom: initial.zoom, selected: "terrain:fairway", mode: "PAINT" });
  await expect(page.getByTestId("tee-setup-offer")).toBeHidden();
  await expect(button("Open free practice")).toBeEnabled();
  await expect(button("New hole")).toBeEnabled();
  await page.getByTestId("design-more-surfaces").click();
  await expect(page.getByTestId("design-turf-only-warning")).toContainText("grass only");
  await page.getByTestId("design-card-terrain-green").click();
  await expect.poll(state).toMatchObject({ tee, green, selected: "terrain:green", mode: "PAINT", cash: initial.cash - 450 });
});
