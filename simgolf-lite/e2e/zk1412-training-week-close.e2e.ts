import { expect, test, type Page } from "@playwright/test";

async function trainingAutosave(page: Page) {
  return page.evaluate(async () => {
    const { loadSlot } = await import("/src/utils/saveStore.ts");
    const saved = await loadSlot("auto-0");
    if (!saved?.live?.trainingTime) return null;
    return {
      cash: saved.world.cash,
      weekProfit: saved.world.lastWeekProfit,
      report: saved.history?.at(-1),
      history: saved.history,
      training: saved.world.playerPro?.training,
      settlementLedger: saved.world.playerPro?.settlementLedger,
      powerXp: saved.world.playerPro?.skillXp.power,
      receipt: saved.live.trainingTime,
    };
  });
}

test("ZK-1412 resumes a paid Sunday training session only after the restored week report is acknowledged", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.evaluate(async () => {
    const { createPlayerProReferenceCourse } = await import("/src/game/testing/referenceCourse.ts");
    const { createDefaultPlayerPro } = await import("/src/game/playerPro/playerPro.ts");
    const { createLiveState } = await import("/src/game/live/simulation.ts");
    const { snapshotLiveSimulation } = await import("/src/game/live/persistence.ts");
    const { appendDayToLedger, createWeekLedger } = await import("/src/game/live/weeklyLedger.ts");
    const { DEFAULT_WORLD } = await import("/src/game/models/defaults.ts");
    const { starterPropertyCourse } = await import("/src/game/property/property.ts");
    const { saveToSlot } = await import("/src/utils/saveStore.ts");
    const property = starterPropertyCourse();
    property.assets.push({
      id: "range", kind: "driving_range", name: "Learning Range", category: "practice", tier: 1,
      x: 15, y: 15, width: 12, height: 5, capacity: 20, condition: 1, price: 20, enabled: true,
    });
    const course = { ...createPlayerProReferenceCourse(), property };
    const world = {
      ...DEFAULT_WORLD, cash: 250_000, reputation: 75,
      // The opening group includes a pro-shop buyer before play forms a tee queue.
      runSeed: 1338,
      staffRoster: [{ id: "coach", name: "Morgan", role: "club_pro" as const, shiftStart: 0, shiftEnd: 840, weeklyWage: 500 }],
      playerPro: createDefaultPlayerPro({ seed: DEFAULT_WORLD.runSeed }),
    };
    const sunday = createLiveState(course, world, 6);
    sunday.dayMinute = 830.025;
    sunday.arrivals = [];
    let weekLedger = createWeekLedger(1);
    for (let dayIndex = 0; dayIndex < 6; dayIndex++) {
      weekLedger = appendDayToLedger(weekLedger, {
        dayIndex, rounds: 4, revenue: 400, costs: 250, profit: 150, avgSatisfaction: 82, reputationDelta: .25,
        conditionDelta: 0, promoters: 3, detractors: 0, willReturnRate: .8,
        revenueBreakdown: { greenFees: 400, concessions: 0, byConcession: {}, transactions: [] },
      });
    }
    await saveToSlot("zk1412-sunday", "manual", "Sunday practice fixture", {
      course, world, history: [], live: snapshotLiveSimulation({
        pendingCash: 0, speed: "paused", state: sunday, selectedGolferId: null, weekLedger,
      }),
    });
  });
  await page.reload();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const readState = () => page.evaluate(() => window.__coursecraftTest?.state());
  await expect.poll(readState).toMatchObject({ screen: "game", week: 1, dayMinute: 830.025, cash: 250_000 });
  await page.getByTestId("workspace-operate").click();
  await page.getByTestId("open-player-pro").click();
  const panel = page.getByTestId("player-pro-panel");
  await panel.getByRole("tab", { name: "Training", exact: true }).click();
  await panel.getByText("Learning Range · Power", { exact: true }).locator("../..").getByRole("button", { name: "Train" }).click();

  const report = page.getByTestId("week-close-report");
  const continueButton = report.getByRole("button", { name: "Continue to Monday", exact: true });
  async function expectPausedReport(phase: "training" | "restore") {
    // The week can be paused while the lazy report still shows a loading status.
    // Share the original three five-second checks across mounting and verification.
    const deadline = performance.now() + 15_000;
    const remaining = () => {
      const ms = Math.floor(deadline - performance.now());
      if (ms <= 0) throw new Error(`Week report verification exceeded 15 seconds during ${phase}`);
      return ms;
    };
    const check = () => ({ timeout: Math.min(5_000, remaining()) });
    await expect(report).toBeVisible({ timeout: remaining() });
    await expect(report.getByText("Week 1 complete", { exact: true })).toBeVisible(check());
    await expect(report).toHaveAttribute("data-resume-speed", "paused", check());
    if (phase === "restore") {
      await expect(continueButton).toBeFocused(check());
    } else {
      await expect.poll(readState, check()).toMatchObject({ week: 2, dayMinute: 0, speed: "paused", weekReportOpen: true });
    }
  }

  await expectPausedReport("training");
  await expect.poll(() => trainingAutosave(page)).toMatchObject({
    receipt: { completedWeek: 1, remainingSteps: 800, resumeSpeed: "paused", settlementId: "training-1-6-1" },
    report: { visitors: 24, revenueBreakdown: { greenFees: 2400 } },
    training: [{ id: "training-1-6-1", minutes: 50, cost: 60, skill: "power", evidence: 4 }],
    powerXp: 4,
  });
  const saved = await trainingAutosave(page);
  expect(saved?.cash).toBe(250_000 + (saved?.weekProfit ?? 0) - 900 - 60);
  await page.evaluate(() => window.advanceTime?.(2_000));
  expect(await readState()).toMatchObject({ week: 2, dayMinute: 0, speed: "paused", cash: saved?.cash });

  await page.reload();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expectPausedReport("restore");
  expect(await readState()).toMatchObject({ dayMinute: 0, cash: saved?.cash });
  await testInfo.attach("restored Sunday report", { body: await page.screenshot(), contentType: "image/png" });
  await page.keyboard.press("Enter");
  await expect(report).toHaveCount(0);
  await expect.poll(readState).toMatchObject({ week: 2, speed: "paused", weekReportOpen: false });
  const completed = await readState();
  expect(completed?.dayMinute).toBeCloseTo(40, 4);

  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("Control+KeyS");
  await expect(page.locator('.sr-only[role="status"]')).toContainText("Quick save complete");
  const readback = await page.evaluate(async () => {
    const { listSlots, loadSlotResult } = await import("/src/utils/saveStore.ts");
    const slots = await listSlots();
    const slot = slots.find(({ id }) => id === "quick-save");
    const loaded = await loadSlotResult("quick-save");
    if (!loaded.ok) {
      return { ok: false, slot, error: loaded.error, availableSlotIds: slots.map(({ id }) => id) } as const;
    }
    const { course, world, live, history } = loaded.payload;
    if (!slot || !live) {
      return { ok: false, slot, error: { code: !slot ? "MISSING_SLOT_REVISION" : "MISSING_LIVE_STATE" } } as const;
    }
    return {
      ok: true,
      slot,
      monday: {
        courseName: course.name,
        week: world.week,
        cash: world.cash,
        weekProfit: world.lastWeekProfit,
        history,
        training: world.playerPro?.training,
        settlementLedger: world.playerPro?.settlementLedger,
        powerXp: world.playerPro?.skillXp.power,
        pending: live.trainingTime ?? null,
        pendingCash: live.pendingCash,
        weekLedger: live.weekLedger,
        speed: live.speed,
        dayIndex: live.state.dayIndex,
        dayMinute: live.state.dayMinute,
        dayOver: live.state.dayOver,
        greenFees: live.state.greenFeeCollected,
        concessions: live.state.concessionCollected,
      },
    } as const;
  });
  if (!readback.ok) {
    await testInfo.attach("Monday quick save readback failure", {
      body: JSON.stringify(readback, null, 2), contentType: "application/json",
    });
    throw new Error(`Could not read the Monday quick save (${readback.error.code}): ${JSON.stringify(readback.error)}`);
  }
  if (!saved || !completed) throw new Error("Missing Sunday checkpoint or Monday live state");
  const { slot, monday } = readback;
  expect(slot).toMatchObject({ id: "quick-save", kind: "manual", courseName: monday.courseName, week: 2, cash: Math.round(monday.cash) });
  expect(slot.storageKey).toBeTruthy();
  expect(slot.savedAt).toBeGreaterThan(0);
  expect(slot.seq).toBeGreaterThan(0);
  expect(monday).toMatchObject({
    week: 2,
    weekProfit: saved.weekProfit,
    powerXp: 4,
    pending: null,
    pendingCash: 0,
    weekLedger: { week: 2, days: [] },
    speed: "paused",
    dayIndex: 0,
    dayOver: false,
  });
  expect(monday.training).toEqual(saved.training);
  expect(saved.settlementLedger).toEqual(["training-1-6-1"]);
  expect(monday.settlementLedger).toEqual(saved.settlementLedger);
  expect(monday.history).toEqual(saved.history);
  expect(monday.dayMinute).toBeCloseTo(40, 4);
  expect(monday.dayMinute).toBe(completed.dayMinute);
  expect(Number.isFinite(monday.greenFees)).toBe(true);
  expect(monday.greenFees).toBeGreaterThanOrEqual(0);
  expect(Number.isFinite(monday.concessions)).toBe(true);
  expect(monday.concessions).toBeGreaterThan(0);
  expect(monday.cash).toBeCloseTo(saved.cash + monday.greenFees + monday.concessions, 6);
  expect(monday.cash).toBe(completed.cash);

  await page.reload();
  await page.getByTestId("start-menu").getByRole("button", { name: "Load Game", exact: true }).click();
  const revision = await page.evaluate(async (id) => {
    const { listSlots } = await import("/src/utils/saveStore.ts");
    return (await listSlots()).find((entry) => entry.id === id);
  }, slot.id);
  expect(revision).toEqual(slot);
  await page.getByTestId("save-slot-quick-save").getByRole("button", { name: "Load", exact: true }).click();
  await expect.poll(readState).toMatchObject({
    screen: "game",
    courseHash: completed.courseHash,
    week: monday.week,
    dayMinute: monday.dayMinute,
    cash: monday.cash,
    speed: "paused",
    weekReportOpen: false,
  });
  await expect(report).toHaveCount(0);
  const reloaded = await readState();
  await testInfo.attach("training clock and paid receipt", {
    body: JSON.stringify({ saved, completed, slot, monday, reloaded }, null, 2), contentType: "application/json",
  });
});
