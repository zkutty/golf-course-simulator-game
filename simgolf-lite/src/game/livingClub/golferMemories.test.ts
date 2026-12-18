import { describe, expect, it } from "vitest";
import { normalizeLoadedSaveResult } from "../../utils/save";
import { DEFAULT_WORLD } from "../models/defaults";
import type { World } from "../models/types";
import type { CompletedRound } from "../retention/types";
import { createPlayerProReferenceCourse } from "../testing/referenceCourse";
import { invitationStatus, inviteReturningPair, witnessDrive, type SharedShot } from "../live/courseEncounters";
import { planEstateDay } from "../live/spawn";
import { createLiveState, stepLive } from "../live/simulation";
import type { Arrival, Golfer, Segment } from "../live/types";
import { normalizeLivingClub, recordLivingClubRound } from "./livingClub";
import { golferMemories, recallBookedPair, sharedRound } from "./golferMemories";

const course = createPlayerProReferenceCourse();
const courseId = course.activeCourseId!;
const holeId = course.holes[0].id!;
const shared = (partnerId: string, encounterId: string): SharedShot => ({
  courseId, holeId, hole: 1, minute: 11, encounterId, partnerId, partner: "Lee K.", hitterId: "a",
  x: 12, y: 24, surface: "rough",
});
const service = {
  courseId, holeId, hole: 1, minute: 35, amount: 8, result: "served" as const, item: "refreshment" as const,
  id: "sale", guestId: 1, personId: "a", guest: "Lee K.",
};
const snack = { courseId, holeId, hole: 1, minute: 38, amount: 10 };
function round(world: World, personId: string, day: number, extra: Partial<CompletedRound> = {}) {
  return recordLivingClubRound(world, course, {
    courseId, personId, golferId: personId === "a" ? 1 : 2, golferName: "Lee K.", archetype: "casual",
    mood: .8, score: 12, scoreToPar: 0, holeStrokes: [4, 4, 4], holePar: [4, 4, 4], ...extra,
  }, day);
}

function outing() {
  let world = round(DEFAULT_WORLD, "a", 0, { sharedShot: shared("b", "first"), refreshment: service,
    snack, needs: { hunger: 12, thirst: 4 } });
  world = round(world, "b", 0, { sharedShot: shared("a", "first") });
  world = round(world, "a", 1, { sharedShot: shared("b", "second") });
  world = round(world, "b", 1, { sharedShot: shared("a", "second") });
  // A newer drive with someone else and declining an unnecessary drink
  // should not erase a specific pairing or the actual earlier purchase.
  return round(world, "a", 2, { sharedShot: shared("c", "third"),
    refreshment: { ...service, id: "pass", amount: 0, result: "satisfied" } });
}

function seats(): Arrival[] {
  const base = { courseId, archetype: "casual" as const, atMinute: 10, groupId: "early" };
  return [
    { ...base, personId: "a", name: "Lee K.", lastSharedShot: shared("c", "third") },
    { ...base },
    { ...base, atMinute: 60, groupId: "late", personId: "b", name: "Lee K.", lastSharedShot: shared("a", "second") },
  ];
}

describe("memories of completed public visits", () => {
  it("keeps first-visit food, drink and gauges through promotion and a full save round trip", () => {
    const saved = JSON.parse(JSON.stringify({ schemaVersion: 14, savedAt: 1, course, world: outing() }));
    const restored = normalizeLoadedSaveResult(saved);
    if (!restored.ok) throw Error("Expected a restorable world");
    const regulars = normalizeLivingClub(restored.payload.world.livingClub).regulars;
    const a = regulars.find(r => r.id === "a");
    const b = regulars.find(r => r.id === "b");
    expect(a?.history[0].needs).toEqual({ hunger: 12, thirst: 4 });
    expect(golferMemories(a)).toMatchObject({ partner: { partnerId: "c" }, together: 1, service, snack });
    expect(golferMemories(a, "b")).toMatchObject({ partner: { encounterId: "second" }, together: 2 });
    expect(golferMemories(b).service).toBeUndefined();
    expect(sharedRound(a, b, courseId)?.encounterId).toBe("second");
    expect(sharedRound(a, b, "elsewhere")).toBeUndefined();
    expect(sharedRound(a, a)).toBeUndefined();
  });

  it("removes mismatched service, self-encounters and invalid needs without dropping the visit", () => {
    const world = outing();
    const visits = world.livingClub!.regulars.find(r => r.id === "a")!.history;
    Object.assign(visits[0], { snack: { ...snack, courseId: "elsewhere" }, refreshment: { ...service, personId: "b" },
      sharedShot: shared("a", "self"), needs: { hunger: 101, thirst: 0 } });
    const person = normalizeLivingClub(world.livingClub).regulars.find(r => r.id === "a")!;
    expect(person.history).toHaveLength(3);
    expect(person.history[0]).toMatchObject({ needs: undefined, snack: undefined, sharedShot: undefined, refreshment: undefined });
    expect(golferMemories(person, "b").together).toBe(1);
  });

  it("counts a shared drive once and expires memories outside the 20-visit journal", () => {
    let world = round(outing(), "a", 3, { sharedShot: shared("b", "second") });
    const get = () => world.livingClub!.regulars.find(r => r.id === "a")!;
    expect(golferMemories(get(), "b").together).toBe(2);
    for (let i = 0; i < 20; i++) world = round({ ...world, week: i + 2 }, "a", 1);
    expect(get().history).toHaveLength(20);
    expect(golferMemories(get())).toEqual({ together: 0 });
  });

  it("finds a returning pair after an intervening outing, keeping tee times and capacity intact", () => {
    const people = outing().livingClub!.regulars;
    const sheet = seats();
    const before = sheet.map(s => [s.atMinute, s.groupId]);
    const host = recallBookedPair(sheet, people);
    expect(host?.personId).toBe("a");
    inviteReturningPair(sheet, people, host);
    expect(invitationStatus({ arrivals: sheet })?.stage).toBe("accepted");
    expect(sheet.map(s => [s.atMinute, s.groupId])).toEqual(before);
    expect(sheet.map(s => s.personId)).toEqual(["a", "b", undefined]);
    expect(sheet.slice(0, 2).map(s => s.lastSharedShot?.encounterId)).toEqual(["second", "second"]);
  });

  it("carries the reciprocal memory through real estate-day planning", () => {
    const world = { ...outing(), reputation: 100 };
    const sheet = planEstateDay(course, world, 173, undefined, 3);
    const returning = sheet.filter(s => s.personId === "a" || s.personId === "b");
    expect(returning).toHaveLength(2);
    expect(new Set(returning.map(s => s.groupId)).size).toBe(1);
    expect(returning.map(s => s.lastSharedShot?.encounterId)).toEqual(["second", "second"]);
    expect(invitationStatus({ arrivals: sheet })?.stage).toBe("accepted");
  });

  it("leaves a full sheet, another layout and one-sided history alone", () => {
    const people = outing().livingClub!.regulars;
    const full = seats().filter(s => s.personId);
    expect(recallBookedPair(full, people)).toBeUndefined();
    const away = seats();
    away[2].courseId = "away";
    expect(recallBookedPair(away, people)).toBeUndefined();
    const b = people.find(p => p.id === "b")!;
    for (const v of b.history) v.sharedShot!.x++;
    expect(recallBookedPair(seats(), people)).toBeUndefined();
  });

  it("a nearby returning partner reacts ahead of a namesake and lifts both moods only once", () => {
    const state = createLiveState(course, DEFAULT_WORLD, 0);
    state.arrivals = ["a", "c", "b"].map(personId => ({
      courseId, atMinute: 0, groupId: "pair", personId, name: "Lee K.", archetype: "casual",
    }));
    state.nextArrivalIdx = state.nextTeeFreeAt = 0;
    stepLive(state, course, .05);
    const [hitter, other, partner] = state.golfers;
    const openingDrive = (g: Golfer) => g.segments.find(s => s.kind === "flight" && s.motion?.events.at(-1)?.kind === "rest"
      && s.motion.identity.shotNumber === 1 && !s.motion.reliefPosition)!;
    function watch(shot: Segment, ...watchers: Golfer[]) {
      for (const watcher of watchers) {
        watcher.pos = shot.from;
        watcher.segIndex = watcher.segments.findIndex(s => s.kind === "pause" && s.holeId === shot.holeId);
        expect(watcher.segIndex).toBeGreaterThanOrEqual(0);
      }
    }
    const drive = openingDrive(hitter);
    hitter.lastSharedShot = { ...shared("b", "second"), holeId: drive.holeId! };
    partner.lastSharedShot = { ...shared("a", "second"), holeId: drive.holeId! };
    hitter.mood = other.mood = .5;
    partner.mood = .999;
    const first = openingDrive(other);
    watch(first, hitter, partner);
    witnessDrive(state, course, other, first);
    expect(other.sharedShot).toBeUndefined();
    watch(drive, other, partner);
    witnessDrive(state, course, hitter, drive);
    witnessDrive(state, course, hitter, drive);
    expect(hitter.sharedShot?.partnerId).toBe("b");
    expect(partner.sharedShot?.partnerId).toBe("a");
    expect(other.sharedShot).toBeUndefined();
    expect([hitter.mood, other.mood, partner.mood]).toEqual([.515, .5, 1]);
  });
});
