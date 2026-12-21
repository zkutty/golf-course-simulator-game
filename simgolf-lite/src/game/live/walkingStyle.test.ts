import { describe, expect, it } from "vitest";
import { advanceGolfer } from "./golfer";
import { walkingCompany } from "./walkingCompany";
import { walkingStyle, timeWalkingLegs } from "./walkingStyle";
import { followInterval } from "./followWalking";
import { DEFAULT_COURSE } from "../models/defaults";
import { golferPose } from "../render/golferSprites";
import type { Golfer, GolferRenderData, Segment } from "./types";

function walker(id = 1): Golfer {
  const from = { x: 2, y: 4 }, to = { x: 12, y: 4 };
  const walk: Segment = { kind: "walk", from, to, dur: 10, holeIndex: 1 };
  return { id, personId: "regular-" + id, name: "Partner", groupId: "pair", courseId: "course", archetype: "casual",
    personality: { skill: .5, consistency: .5, patience: .5, spendPropensity: .5, prefs: { difficulty: 0, scenery: 0, price: 0 } },
    color: "#445511", segments: [walk, { ...walk, kind: "pause", from: to, dur: 2 }],
    segIndex: 0, segElapsed: 0, pos: from, ball: null, holePar: [3, 3], holeStrokes: [3, 3],
    scoredHoles: 1, currentHole: 1, strokes: 3, scoreToPar: 0, mood: .7, thought: null,
    thoughtUntil: 0, finished: false, spent: 0, wallet: 40, purchasedSegmentIndexes: [], walkLoad: 0 };
}

const row = (id: number, x: number, patch: Partial<GolferRenderData> = {}) =>
  ({ id, x, y: 4, segKind: "walk", dirX: 1, dirY: 0, shot: null, ...patch }) as GolferRenderData;

describe("individual walkers", () => {
  it("uses stable ages and separates playing partners without retiming address", () => {
    const easy = walker(), brisk = walker();
    easy.archetype = "senior"; easy.pacePreference = .2;
    brisk.archetype = "junior"; brisk.pacePreference = .9;
    expect(walkingStyle(easy).age).toBeGreaterThanOrEqual(65);
    expect(walkingStyle(brisk).age).toBeLessThan(18);
    expect(walkingStyle(easy)).toEqual(walkingStyle({ ...easy, name: "Changed" }));
    timeWalkingLegs(easy); timeWalkingLegs(brisk);
    expect(easy.segments[0].dur).toBeGreaterThan(brisk.segments[0].dur);
    expect(easy.segments[1].dur).toBe(2);
    for (const g of [easy, brisk]) advanceGolfer(g, 5, 1);
    expect(easy.pos.x).toBeLessThan(brisk.pos.x);
  });

  it("counts the distance actually walked across tick sizes, spares riders and responds to thirst relief", () => {
    const once = walker(), split = walker(), rider = walker(), push = walker();
    for (const [g, mode] of [[rider, "riding_cart"], [push, "pushcart"]] as const) {
      g.segments[0].mobility = { requestedMode: mode, resolvedMode: mode, minutesSaved: 0, offPathTiles: 0 };
    }
    for (const g of [once, rider, push]) advanceGolfer(g, 11, 1);
    for (let i = 0; i < 44; i++) advanceGolfer(split, .25, 1);
    expect(once.walkLoad).toBeCloseTo(split.walkLoad!, 10);
    expect(rider.walkLoad).toBe(0);
    expect(push.walkLoad).toBeLessThan(once.walkLoad!);
    expect(push.walkLoad).toBeGreaterThan(0);
    const short = walker();
    advanceGolfer(short, 11, 1, undefined, undefined, 5);
    expect(short.walkLoad).toBeCloseTo(once.walkLoad! / 2, 10);
    expect(once.walkLoad).toBeCloseTo(10 / 950, 10);
    const tired = { ...once, walkLoad: .85, needs: { hunger: 80, thirst: 95 } };
    expect(walkingStyle(tired).stride).toBeLessThan(walkingStyle(once).stride);
    expect(walkingStyle(tired).speed).toBeLessThan(walkingStyle({ ...tired, needs: { hunger: 40, thirst: 35 } }).speed);
  });

  it("trades remarks on the way to the next tee only while walking together", () => {
    const a = walker(), b = walker(2);
    const sample = (elapsed: number, patch: Partial<GolferRenderData> = {}) => {
      a.segElapsed = b.segElapsed = elapsed;
      const rows = [row(1, 5, { greenExit: { phase: "leaving", partnerId: 2 } }),
        row(2, 6, { greenExit: { phase: "leaving", partnerId: 1 }, ...patch })];
      walkingCompany([a, b], rows);
      return rows.map(r => r.walkTalk && r.courseRemark);
    };
    expect(sample(2)).toEqual(["nextTee", undefined]);
    expect(sample(3.25)).toEqual([undefined, undefined]);
    expect(sample(4)).toEqual([undefined, "honors"]);
    for (const patch of [{ x: 9 }, { dirX: -1 }, { bridgeWaiting: true }, { shot: "putt" },
      { vendorId: "v", detour: "service" }, { courseRemark: "hungry" }] as const) {
      expect(sample(2, patch)).toEqual([undefined, undefined]);
    }
    a.groupId = "other";
    expect(sample(2)).toEqual([undefined, undefined]);
  });

  it("draws one club from a carried bag before the address and returns to the swing", () => {
    const before = { golfers: [row(1, 3)], vendors: [] };
    const next = row(1, 3.1, { shot: "swing", segKind: "pause", readyClub: "Driver" });
    const after = { golfers: [next], vendors: [] };
    const interval = followInterval(DEFAULT_COURSE, 1, before, after)!;
    const view = interval.sample(interval.duration / 2).golfers[0];
    expect(view.clubProgress).toBeCloseTo(.5);
    const base = { segKind: "pause", shot: "swing", segT: 0, facingOct: 1, walkPhase: .4, timeSec: 1, reaction: null } as const;
    expect(golferPose({ ...base, clubProgress: view.clubProgress })).toMatchObject({ anim: "choose", col: 3 });
    expect(golferPose(base).anim).toBe("swing");
    expect(next.clubProgress).toBeUndefined();
    expect(followInterval(DEFAULT_COURSE, 1, after, after)).toBeUndefined();
    const waiting = row(1, 3.1, { segKind: "pause" });
    const delayed = followInterval(DEFAULT_COURSE, 1, { golfers: [waiting], vendors: [] }, after)!;
    expect(delayed.sample(470).golfers[0].clubProgress).toBeCloseTo(.5);
    for (const patch of [{ vendorOffer: { phase: "offer", progress: .2 } }, { heldForGroup: true },
      { mobilityUnitMode: "riding_cart" }, { shot: "putt" }] as const) {
      expect(followInterval(DEFAULT_COURSE, 1, { golfers: [{ ...waiting, ...patch }], vendors: [] }, after)).toBeUndefined();
    }
    before.golfers[0].shortWalk = true;
    expect(followInterval(DEFAULT_COURSE, 1, before, after)).toBeUndefined();
    const walking = { ...base, segKind: "walk", shot: null, easyStride: true } as const;
    expect(golferPose(walking).anim).toBe("stroll");
    expect(golferPose({ ...walking, talking: true }).anim).toBe("chat");
    expect(golferPose({ ...walking, talking: true, shortWalk: true }).anim).toBe("step");
  });
});

it("keeps walking replies paired while varying the exchange on later holes", () => {
  const a = walker(), b = walker(2);
  const talk = (hole: number, elapsed: number) => {
    for (const g of [a, b]) {
      g.segments[0].holeIndex = hole;
      g.segElapsed = elapsed;
    }
    const rows = [row(1, 5, { greenExit: { phase: "leaving", partnerId: 2 } }),
      row(2, 6, { greenExit: { phase: "leaving", partnerId: 1 } })];
    walkingCompany([a, b], rows);
    return rows.find(r => r.walkTalk)?.courseRemark;
  };
  expect([talk(2, 2), talk(2, 4)]).toEqual(["lead", "allYours"]);
  expect([talk(3, 2), talk(3, 4)]).toEqual(["nextClub", "deciding"]);
  expect(talk(2, 4)).toBe("allYours");
});
