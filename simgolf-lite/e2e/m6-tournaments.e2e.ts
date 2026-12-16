import { expect, test } from "@playwright/test";
import { advanceTournamentFixture, bookTournament, openTournamentPanel, publicTournamentFieldEvidence, TOURNAMENT_FIXTURE_READY_TIMEOUT_MS } from "./tournament-readiness";

test("M6 schedules events and presents live tournament standings", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?m24Fixture=1");
  const panel = await openTournamentPanel(page, "M24 Tournament Standards Club");
  await panel.getByTestId("tournament-tier").selectOption("regional");
  const cashBefore = await page.evaluate(() => window.__coursecraftTest!.state().cash);
  await bookTournament(page, panel);
  await expect(page.getByText("Upcoming")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__coursecraftTest!.state().cash)).toBe(cashBefore - 3_500);

  await page.getByLabel("Close tournaments").click();
  await page.evaluate(() => window.__coursecraftTest!.startTournamentFixture());
  const livePanel = await openTournamentPanel(page, "M24 Tournament Standards Club", false);
  await expect(livePanel.getByTestId("active-tournament")).toBeVisible();
  await expect(livePanel.getByTestId("tournament-leaderboard").locator("li")).toHaveCount(8);
  await advanceTournamentFixture(page);
  await expect.poll(
    () => publicTournamentFieldEvidence(page).then(({ rows }) => rows.some((row) => /\b(?:[1-9]|1[0-8]) thru\b/.test(row))),
    { timeout: TOURNAMENT_FIXTURE_READY_TIMEOUT_MS },
  ).toBe(true);
  await expect.poll(
    () => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? "{}").tournament.active?.standings.length),
    { timeout: TOURNAMENT_FIXTURE_READY_TIMEOUT_MS },
  ).toBe(5);
  const shot = await page.screenshot({ fullPage: true, path: "artifacts/m6-tournament-live.png" });
  await testInfo.attach("m6-tournament-live", { body: shot, contentType: "image/png" });

  let advancedToResults = false;
  await expect.poll(
    async () => {
      if (!advancedToResults) {
        await page.evaluate(() => window.__coursecraftTest!.finishTournamentFixture());
        advancedToResults = true;
      }
      return publicTournamentFieldEvidence(page);
    },
    { timeout: TOURNAMENT_FIXTURE_READY_TIMEOUT_MS },
  ).toEqual({ active: false, rows: [] });
  await expect(page.getByTestId("active-tournament")).toBeHidden();
  await expect(page.getByText("Recent results")).toBeVisible();
  await expect(page.getByTestId("tournament-panel").locator("details")).toHaveCount(1);
  await page.getByTestId("tournament-panel").locator("summary").click();
  const results = page.getByTestId("tournament-panel").getByTestId("tournament-leaderboard");
  await expect(results.locator("li")).toHaveCount(8);
  await expect(results.locator('li[data-finished="true"]')).toHaveCount(8);
  const resultsShot = await page.screenshot({ fullPage: true, path: "artifacts/m6-tournament-results.png" });
  await testInfo.attach("m6-tournament-results", { body: resultsShot, contentType: "image/png" });
  expect(errors).toEqual([]);
});
