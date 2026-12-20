import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import { releaseBalanceProperty } from "../testing/releaseBalanceFixtures";
import { createSystemControlState } from "../experience/systemControl";
import { createLiveState, roundReactions, stepLive } from "./simulation";
import { publicBookings } from "./publicBookings";
import { commitDay } from "./commitDay";
import { closingEstimate, estimateDailyUpkeep } from "./closingEstimate";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";
import { previewTeeSheet } from "./teeSheetPreview";
import { createM26MultiCourseReferenceCourse } from "../testing/referenceCourse";
import { consumeClock, FIXED_GAME_STEP_MINUTES } from "./clock";
import { LIVE } from "./liveConfig";

function relaxed(runSeed: number) {
  return { ...DEFAULT_WORLD, runSeed, experienceProfile: "relaxed" as const,
    economicPressure: "friendly" as const, systemControl: createSystemControlState("relaxed") };
}

describe("public tee sheets and the live closing estimate", () => {
  it.each([["parkland", 9], ["links", 18], ["desert", 9]] as const)(
    "preserves the public field on %s with %i holes and leaves time to finish", (theme, size) => {
      const course = releaseBalanceProperty(theme, size);
      for (const seed of [995458, 995463, 995471]) {
        const world = relaxed(seed);
        const manual = relaxed(seed);
        manual.systemControl.overrides.pace = "manual";
        const fixed = createLiveState(course, manual, 0);
        const live = createLiveState(course, world, 0);
        const guests = (day: typeof live) => day.arrivals.map(a => [a.personId, a.groupId, a.archetype]);
        expect(guests(live)).toEqual(guests(fixed));
        expect(live.arrivals.length).toBeGreaterThan(4);
        expect(publicBookings(live)).toEqual(publicBookings(fixed));
        expect(live.arrivals[0].atMinute).toBe(fixed.arrivals[0].atMinute);
        expect(live.arrivals.at(-1)!.atMinute).toBeGreaterThan(fixed.arrivals.at(-1)!.atMinute);
        expect(live.arrivals.at(-1)!.atMinute).toBeLessThan(LIVE.day.closeMinute - 21 * size);
        expect(previewTeeSheet(course, world, 0, false).starts).toEqual(live.groups!.map(g => g.bookedAt));
      }
    });

  it("counts remaining locked fees across courses, excluding stale, unquoted and past-cutoff starts", () => {
    const course = createM26MultiCourseReferenceCourse();
    const live = createLiveState(course, relaxed(995463), 0);
    const [a, b] = course.layouts!;
    const prices = live.perCourse!;
    const first = live.arrivals[0];
    live.arrivals = [first, { ...first, courseId: a.id }, { ...first, courseId: b.id },
      { ...first, courseId: a.id, atMinute: 700 }];
    live.nextArrivalIdx = 1;
    live.pace!.perCourse[a.id].compensationCost = 12;
    live.pace!.perCourse[b.id].overtimeCost = 8;
    expect(publicBookings(live)).toEqual({ bookedStarts: 2, bookedFees: a.greenFee + b.greenFee, paceCosts: 20 });
    delete prices[a.id].bookedGreenFee;
    expect(publicBookings(live)?.bookedFees).toBe(b.greenFee);
    live.dayMinute = 620;
    expect(publicBookings(live)?.bookedStarts).toBe(0);
  });

  it("keeps money already collected out of future cash and reflects purchases without changing profit", () => {
    const course = releaseBalanceProperty("parkland", 9);
    const world = relaxed(995463);
    const upkeep = estimateDailyUpkeep(course, world, 0);
    const quote = (cash: number, receipts: number, starts: number) =>
      closingEstimate({ ...world, cash }, upkeep, { bookedFees: 650 - receipts, bookedStarts: 10 - starts, paceCosts: 0 },
        receipts, starts, 0);
    const morning = quote(1000, 0, 0);
    const afterFee = quote(1065, 65, 1);
    const afterPurchase = quote(165, 65, 1);
    expect(afterFee.closingCash).toBeCloseTo(morning.closingCash);
    expect(afterPurchase.closingCash).toBeCloseTo(afterFee.closingCash - 900);
    expect(afterPurchase.net).toBe(morning.net);
    expect(quote(0, 650, 10).closingCash).toBeLessThan(0);
  });

  it("moves a booked fee into receipts once, survives reload and never settles a forecast", () => {
    const course = releaseBalanceProperty("parkland", 9), world = relaxed(995463);
    const live = createLiveState(course, world, 0);
    const upkeep = estimateDailyUpkeep(course, world, 0);
    const quote = (day: typeof live) => closingEstimate(world, upkeep, publicBookings(day)!,
      day.greenFeeCollected + day.concessionCollected, day.roundsStarted, 0);
    const opening = quote(live);
    expect(opening.receipts).toBe(0);
    const before = JSON.stringify([world, course, live]);
    expect(quote(live)).toEqual(opening);
    expect(JSON.stringify([world, course, live])).toBe(before);
    const { steps } = consumeClock(60_000, "1x", 0, LIVE.relaxedMinuteRate);
    let cash = 0;
    for (let i = 0; i < steps; i++) cash += stepLive(live, course, FIXED_GAME_STEP_MINUTES, world).cashDelta;
    expect(cash).toBeGreaterThan(0);
    expect(quote(live).receipts).toBe(cash);
    expect(quote(live).bookedFees + cash).toBe(opening.bookedFees);
    const snapshot = snapshotLiveSimulation({ state: live, speed: "2x", pendingCash: cash, selectedGolferId: null });
    const restored = restoreLiveSimulation(snapshot)!.state;
    expect(quote(restored)).toEqual(quote(live));
    for (let i = 0; i < 25_000 && !restored.dayOver; i++) {
      cash += stepLive(restored, course, FIXED_GAME_STEP_MINUTES, world).cashDelta;
    }
    expect(restored.dayOver).toBe(true);
    const closing = quote(restored);
    expect(closing.bookedFees).toBe(0);
    expect(closing.receipts).toBe(cash);
    const day = commitDay({ course, world: { ...world, cash: world.cash + cash }, dayIndex: 0, revenue: cash,
      reactions: roundReactions(restored), pace: restored.pace, perCourse: restored.perCourse, mobility: restored.m51 });
    expect(day.world.cash - world.cash).toBeCloseTo(day.result.profit);
    // No formal lot on this fixture, so public overflow alone costs $108.
    expect(day.result.revenueBreakdown.propertyCosts).toBe(108);
    expect(Math.abs(day.result.profit - closing.net)).toBeLessThan(6);
    expect(quote(restored)).toEqual(closing);
    const larger = releaseBalanceProperty("parkland", 18);
    const next = previewTeeSheet(larger, day.world, 1, false);
    expect(next.finish).toBe(next.last! + 18 * 21);
  }, 20_000);
});
