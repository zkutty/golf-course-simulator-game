import { describe, expect, it } from "vitest";
import { advanceNeeds, cartPassDue, initialNeeds, noticeNeeds, relieveNeeds, serviceBudget, serviceHint } from "./golferNeeds";
import { buildingEntrance } from "../models/buildings";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course, Terrain } from "../models/types";
import { recordLivingClubRound } from "../livingClub/livingClub";
import { createLiveState, liveRenderData, stepLive } from "./simulation";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";
import { confirmJointStart, inviteReturningPair, invitationStatus, latestSnackPurchase, courseRemark, offerRefreshment, witnessDrive } from "./courseEncounters";
import type { CompletedRound } from "../retention/types";
import { refreshmentNote, sharedShotNote } from "../../ui/courseEncounterNotes";

function pair() {
  const width = 60, height = 24;
  const tiles: Terrain[] = Array(width * height).fill("fairway");
  const holes = [5, 12, 19].map((y, i) => {
    const tee = { x: 4, y }, green = { x: 39, y };
    tiles[y * width + 4] = "tee";
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) tiles[(y + dy) * width + 39 + dx] = "green";
    return { id: "test-" + i, name: "Hole " + i, tee, green, parMode: "AUTO" as const };
  });
  const course: Course = { name: "Heron", width, height, tiles, elevations: Array(width * height).fill(0),
    holes, buildings: [], obstacles: [], yardsPerTile: 10, condition: .8, baseGreenFee: 65 };
  const world = { ...DEFAULT_WORLD, runSeed: 1142 };
  const live = createLiveState(course, world, 0);
  live.arrivals = ["a", "b"].map(personId => ({ personId, name: "Lee K.", groupId: "pair", atMinute: 0, archetype: "casual" as const }));
  live.nextArrivalIdx = live.nextTeeFreeAt = 0;
  stepLive(live, course, .05);
  // This fixture tests service mechanics with willing $8 buyers, retaining
  // the original deterministic shot plans from run seed 1142.
  live.seed = 1240;
  const [a, b] = live.golfers;
  return { live, course, world, a, b };
}
const beverage = { menu: "refreshments", passes: 3, price: 8, alcoholLimit: 1 } as const;
function stop() {
  const { a, live } = pair();
  a.scoredHoles = 1;
  a.wallet = 50;
  a.spent = 61;
  live.dayMinute = 60;
  live.beverageCoverageByCourse![a.courseId!] = 1;
  return { a, live };
}
describe("witnessed play and refreshment stops", () => {
  it("uses nearby partners on a finished drive and remembers the place after reload", () => {
    const { live, course, a, b } = pair();
    for (let i = 0; i < 2000 && !a.sharedShot; i++) stepLive(live, course, .05);
    expect(a.sharedShot?.partnerId).toEqual("b");
    expect(b.sharedShot?.partnerId).toEqual("a");
    expect(liveRenderData(live).filter(g => g.courseRemark)).toHaveLength(1);
    const saved = snapshotLiveSimulation({ state: live, speed: "paused", pendingCash: 0, selectedGolferId: a.id });
    const restored = restoreLiveSimulation(JSON.parse(JSON.stringify(saved)))!.state;
    expect(restored.golfers[0].sharedShot).toEqual(a.sharedShot);
    const hitter = a.sharedShot!.hitterId === a.personId ? a : b;
    const watcher = hitter === a ? b : a;
    expect(sharedShotNote(hitter.sharedShot!)).toContain("watched my drive");
    expect(sharedShotNote(watcher.sharedShot!)).toContain("’s drive finish");
    const drive = hitter.segments.find(s => s.kind === "flight")!;
    const old = { ...hitter.sharedShot!, surface: "rough" as const };
    hitter.lastSharedShot = old;
    watcher.lastSharedShot = { ...watcher.sharedShot!, surface: "rough" };
    hitter.sharedShot = watcher.sharedShot = undefined;
    watcher.pos = drive.from;
    watcher.segIndex = watcher.segments.findIndex(s => s.kind === "pause" && s.holeId === drive.holeId);
    course.tiles[old.y * course.width + old.x] = "fairway";
    watcher.groupId = "another";
    witnessDrive(live, course, hitter, drive);
    expect(hitter.sharedShot).toBeUndefined();
    watcher.groupId = hitter.groupId;
    witnessDrive(live, course, hitter, drive);
    expect(sharedShotNote(hitter.sharedShot!)).toContain("fairway now");
    expect(courseRemark(watcher, live.dayMinute)).toBe("fairway");
    expect(courseRemark(hitter, live.dayMinute + 3)).toBe("again");
    expect(courseRemark(watcher, live.dayMinute + 6)).toBeUndefined();
    hitter.sharedShot = watcher.sharedShot = undefined;
    watcher.personId = "namesake";
    witnessDrive(live, course, hitter, drive);
    expect(courseRemark(watcher, live.dayMinute)).not.toBe("fairway");
  });
  it("keeps namesakes independent through promotion and preserves the first visit", () => {
    const { course, world, a } = pair();
    const record = (personId: string, golferId: number): CompletedRound => ({
      personId, golferId, golferName: a.name, archetype: a.archetype, courseId: a.courseId,
      score: 12, scoreToPar: 0, holeStrokes: [4, 4, 4], holePar: [4, 4, 4], mood: .8,
    });
    const first = recordLivingClubRound(world, course, record("a", 1), 0);
    const both = recordLivingClubRound(first, course, record("b", 2), 0);
    expect(both.livingClub?.regulars).toHaveLength(0);
    const again = recordLivingClubRound(both, course, record("b", 1), 1);
    expect(again.livingClub?.regulars.map(r => r.id)).toEqual(["b"]);
    expect(again.livingClub?.regulars[0].history.map(v => v.day)).toEqual([0, 1]);
  });
  it("distinguishes a missing shift from a closed route and respects a service limit", () => {
    const thirsty = { hunger: 12, thirst: 78 };
    expect(serviceHint(thirsty, beverage, false)).toBe("staff");
    expect(serviceHint(thirsty, { ...beverage, passes: 0 }, false)).toBe("passes");
    expect(serviceHint(thirsty, beverage, true, "limit")).toBeUndefined();
    expect(serviceHint(thirsty, beverage, true, "cost")).toBe("price");
    expect(serviceHint(thirsty, beverage, true)).toBeUndefined();
    expect(serviceHint({ hunger: 80, thirst: 10 }, beverage, false)).toBe("food");
    expect(serviceHint({ hunger: 10, thirst: 10 }, beverage, false)).toBeUndefined();
  });

  it("records a mobile sale once, independently of shops, mood messages and the first fee", () => {
    const { a, live } = stop();
    const fee = structuredClone(live.receipts);
    expect(offerRefreshment(live, a, beverage)).toBe(8);
    expect(offerRefreshment(live, a, beverage)).toBe(0);
    expect(a.spent).toBe(69);
    const saved = snapshotLiveSimulation({ state: live, speed: "paused", pendingCash: 0, selectedGolferId: a.id });
    const restored = restoreLiveSimulation(JSON.parse(JSON.stringify(saved)))!.state;
    expect(offerRefreshment(restored, restored.golfers[0], beverage)).toBe(0);
    expect(restored.concessionTransactions).toHaveLength(1);
    const corrupt = JSON.parse(JSON.stringify(saved));
    corrupt.state.refreshments[0].result = "cost";
    expect(restoreLiveSimulation(corrupt)).toBeNull();
    expect(a.wallet).toBe(42);
    expect(live.concessionByType).toEqual({ beverage_cart: 8 });
    expect(live.receipts).toEqual(fee);
    expect(live.concessionTransactions).toMatchObject([{ personId: "a", buildingType: "beverage_cart", holeId: "test-0", amount: 8 }]);
    expect(refreshmentNote(a.refreshment!)).toContain("Lee K.");
    expect(courseRemark(a, live.dayMinute)).toBe("drink");
    expect(courseRemark(a, live.dayMinute + 1.5)).toBe("served");
    expect(courseRemark(a, live.dayMinute + 3)).toBe("served");
    a.scoredHoles = 2;
    live.dayMinute += 6;
    expect(offerRefreshment(live, a, beverage)).toBe(0);
    expect(a.refreshment?.result).toBe("satisfied");
    expect(a.hospitalityDelay).toBe(2);
  });
  it("stays quiet through a fee-only visit and when there is no playing partner", () => {
    const { a, live } = stop();
    for (a.scoredHoles = 1; a.scoredHoles <= 3; a.scoredHoles++) {
      expect(offerRefreshment(live, a, { ...beverage, menu: "off" })).toBe(0);
      expect(courseRemark(a, live.dayMinute)).toBeUndefined();
    }
    expect(live.refreshments ?? []).toEqual([]);
    expect(a.spent).toBe(61);
    expect(live.concessionTransactions).toHaveLength(0);
    const solo = pair();
    solo.live.golfers = [solo.a];
    for (let i = 0; i < 2000 && !solo.a.scoredHoles; i++) stepLive(solo.live, solo.course, .05);
    expect(solo.a.scoredHoles).toBeGreaterThan(0);
    expect(solo.a.sharedShot).toBeUndefined();
  });
  it("keeps a funded decline quiet, distinguishes absent staff and excludes departed golfers", () => {
    const { a, live } = stop();
    expect(offerRefreshment(live, a, { ...beverage, price: 40 })).toBe(0);
    expect(a.refreshment?.result).toBe("cost");
    expect(courseRemark(a, live.dayMinute)).toBeUndefined();
    a.scoredHoles++;
    live.beverageCoverageByCourse![a.courseId!] = 0;
    expect(offerRefreshment(live, a, beverage)).toBe(0);
    expect(a.refreshment?.result).toBe("unavailable");
    expect(courseRemark(a, live.dayMinute)).toBe("request");
    a.finished = true;
    a.scoredHoles++;
    expect(offerRefreshment(live, a, beverage)).toBe(0);
    expect(a.spent).toBe(61);
    expect(live.concessionTransactions).toHaveLength(0);
    expect(live.refreshments).toHaveLength(2);
  });
});

it("separates a named invitation, shared booking, and actual start without adding demand", () => {
  const { live, a, b, course } = pair();
  for (let i = 0; i < 2000 && !a.sharedShot; i++) stepLive(live, course, .05);
  const people = [{ id: "a", name: "Lee" }, { id: "b", name: "Sam" }];
  const seats = [
    { ...live.arrivals[0], courseId: a.courseId, name: "Lee", lastSharedShot: a.sharedShot },
    { ...live.arrivals[1], courseId: a.courseId, personId: undefined, name: undefined },
    { ...live.arrivals[1], courseId: a.courseId, name: "Sam", lastSharedShot: b.sharedShot, atMinute: 60, groupId: "later" },
  ];
  const solo = seats.slice(0, 1).map(s => ({ ...s }));
  inviteReturningPair(solo, people);
  expect(invitationStatus({ arrivals: solo })?.stage).toBe("invited");
  const times = seats.map(s => [s.groupId, s.atMinute]);
  inviteReturningPair(seats, people);
  expect(seats.map(s => [s.groupId, s.atMinute])).toEqual(times);
  expect(seats.map(s => s.personId)).toEqual(["a", "b", undefined]);
  expect(invitationStatus({ arrivals: seats })).toEqual({ stage: "accepted", host: "Lee", partner: "Sam" });
  const group = { ...live.groups![0], courseId: a.courseId!, id: "pair", startedAt: 5, golferIds: [1, 2] };
  expect(invitationStatus({ arrivals: seats, groups: [group] })?.stage).toBe("accepted");
  const separate = structuredClone(seats);
  separate[1].groupId = "other";
  expect(invitationStatus({ arrivals: separate })?.stage).toBe("separate");
  confirmJointStart(seats, [a, { ...b, personId: "namesake" }]);
  expect(invitationStatus({ arrivals: seats })?.stage).toBe("accepted");
  confirmJointStart(seats, [a, b]);
  expect(invitationStatus({ arrivals: JSON.parse(JSON.stringify(seats)), groups: [group] })?.stage).toBe("arrived");
  const coincidence = seats.slice(0, 2).map(s => ({ ...s, invitedPartner: undefined }));
  inviteReturningPair(coincidence, people);
  expect(invitationStatus({ arrivals: coincidence })).toBeUndefined();
  expect(invitationStatus({ arrivals: live.arrivals })).toBeUndefined();
});

describe("individual appetite and paid service", () => {
  it("tracks heat, time and food separately, with bounded, seed-stable gauges", () => {
    const start = initialNeeds(24);
    expect(initialNeeds(24)).toEqual(start);
    expect(initialNeeds(25)).not.toEqual(start);
    const warm = advanceNeeds(start, 20, 96), cool = advanceNeeds(start, 20, 62);
    expect(warm.hunger).toBe(cool.hunger);
    expect(warm.thirst).toBeGreaterThan(cool.thirst);
    expect(advanceNeeds(warm, 0)).toEqual(warm);
    expect(advanceNeeds(cool, 400)).toEqual({ hunger: 100, thirst: 100 });
    expect(relieveNeeds(start, "snack")).toEqual({ hunger: 0, thirst: 0 });
    expect(serviceBudget(warm, .3, "refreshment")).toBeGreaterThan(serviceBudget(cool, .3, "refreshment"));
    expect(serviceBudget(warm, .3, "snack")).toBeLessThan(serviceBudget(warm, .8, "snack"));
  });

  it("spreads a configured number of passes across short and full routings", () => {
    for (let holes = 1; holes <= 36; holes++) {
      let previous: number[] = [];
      for (let passes = 0; passes <= holes + 1; passes++) {
        const n = Math.min(holes, passes);
        const due = Array.from({ length: holes }, (_, i) => i + 1).filter(hole => cartPassDue(hole, holes, passes));
        expect(due).toHaveLength(n);
        expect(due).toEqual(expect.arrayContaining(previous));
        if (passes === 1) expect(due).toEqual([Math.ceil(holes / 2)]);
        if (passes === 2 && holes === 3) expect(due).toEqual([1, 2]);
        previous = due;
      }
    }
  });

  it.each(["hungry", "thirsty"] as const)("lets a %s guest react briefly without interrupting a shot", kind => {
    const { a, live } = pair();
    const minute = live.dayMinute;
    const mood = a.mood;
    a.needs = kind === "hungry" ? { hunger: 88, thirst: 4 } : { hunger: 10, thirst: 89 };
    noticeNeeds(a, minute);
    expect(a.mood).toBeLessThan(mood);
    expect(courseRemark(a, minute)).toBe(kind);
    expect(courseRemark(a, minute + 3)).toBeUndefined();
    a.ball = a.pos;
    expect(courseRemark(a, minute + 1)).toBeUndefined();
  });

  it("uses each guest's current needs including a wait, and keeps public spending separate", () => {
    const { a, b, live, course } = pair();
    a.needs = { hunger: 85, thirst: 2 };
    b.needs = { hunger: 10, thirst: 88 };
    a.hospitalityDelay = 4;
    stepLive(live, course, 2);
    expect(a.needs.hunger).toBeCloseTo(85.62);
    expect(b.needs.thirst).toBeGreaterThan(88);
    live.beverageCoverageByCourse![a.courseId!] = 1;
    a.scoredHoles = b.scoredHoles = 1;
    a.wallet = b.wallet = 40;
    const before = a.needs;
    expect(offerRefreshment(live, a, beverage)).toBe(0);
    expect(a.refreshment?.result).toBe("satisfied");
    expect(a.needs).toEqual(before);
    expect(offerRefreshment(live, b, beverage)).toBe(8);
    expect(b.needs.thirst).toBeLessThan(35);
    expect(b.needs.hunger).toBeCloseTo(10.62);
    expect([a.wallet, b.wallet]).toEqual([40, 32]);
    expect(live.concessionTransactions).toMatchObject([{ personId: "b", amount: 8 }]);
  });

  it.each(["junior", "licensed", "limit", "no attendant", "no cash"] as const)("honors %s service rules", scenario => {
    const { a, live } = stop();
    a.needs = { hunger: 85, thirst: 90 };
    a.needsUpdatedAt = live.dayMinute;
    if (scenario === "junior") a.archetype = "junior";
    if (scenario === "limit") a.alcoholUnits = 1;
    if (scenario === "no attendant") live.beverageCoverageByCourse![a.courseId!] = 0;
    if (scenario === "no cash") a.wallet = 0;
    const served = scenario === "junior" || scenario === "licensed";
    expect(offerRefreshment(live, a, { ...beverage, menu: "beer_wine" })).toBe(served ? 8 : 0);
    expect(a.refreshment?.result).toBe(served ? "served" : scenario === "limit" ? "limit"
      : scenario === "no attendant" ? "unavailable" : "cost");
    expect(live.concessionTransactions).toHaveLength(Number(served));
    expect(a.needs.hunger).toBe(scenario === "licensed" ? 53 : 85);
    expect(a.needs.thirst).toBe(served ? scenario === "junior" ? 30 : 46 : 90);
    expect(live.pace?.alcoholicDrinks).toBe(Number(scenario === "licensed"));
  });

  it("retains a paid stop through a later decline, save, and completed round", () => {
    const { a, live, course } = pair();
    a.wallet = 8;
    a.needs = { hunger: 6, thirst: 91 };
    live.beverageCoverageByCourse![a.courseId!] = 1;
    live.operationsByCourse![a.courseId!].beverage = beverage;
    for (let n = 0; n < 500 && a.scoredHoles < 2; n++) stepLive(live, course, .25);
    expect(a.lastDrink).toMatchObject({ result: "served", hole: 1 });
    // A live decline now needs a nearby attendant and its visible reply. This
    // receipt-retention unit supplies that later offer directly.
    offerRefreshment(live, a, beverage);
    expect(a.refreshment?.result).not.toBe("served");
    const saved = snapshotLiveSimulation({ state: live, selectedGolferId: a.id, speed: "paused", pendingCash: 0 });
    const restored = restoreLiveSimulation(saved)!.state;
    const person = restored.golfers.find(p => p.id === a.id)!;
    expect(person.needs).toEqual(a.needs);
    expect(person.lastDrink).toEqual(a.lastDrink);
    saved.state.golfers[0].lastDrink!.amount++;
    expect(restoreLiveSimulation(saved)).toBeNull();
    const finished: CompletedRound[] = [];
    while (restored.dayMinute < 180 && !person.finished) finished.push(...stepLive(restored, course, .25).completedRounds);
    const round = finished.find(r => r.golferId === a.id);
    expect(round?.refreshment).toEqual(a.lastDrink);
    expect(round?.needs).toEqual(person.needs);
    expect(restored.concessionTransactions.filter(r => r.golferId === a.id)).toHaveLength(1);
  });

  it.each(["open", "gone", "unaffordable", "full", "remote", "repriced", "recent"] as const)("requires the actual snack-bar visit and charges once when %s", scenario => {
    const { a, live, course } = pair();
    const site = { type: "snack_bar" as const, id: "hut", x: 30, y: 8, price: scenario === "repriced" ? 25 : 7 };
    if (scenario !== "gone") course.buildings.push(site);
    a.wallet = scenario === "unaffordable" ? 6 : 20;
    a.needs = scenario === "full" ? { hunger: 2, thirst: 3 } : { hunger: 91, thirst: 80 };
    if (scenario === "recent") a.lastRefreshmentAt = live.dayMinute;
    const door = scenario === "remote" ? a.pos : buildingEntrance(course, site);
    a.segments.splice(a.segIndex, 0, {
      kind: "pause", dur: 4, from: door, to: door, holeId: a.holeIds![0], holeIndex: 0,
      concession: { amount: 7, buildingId: site.id, buildingType: site.type, buildingX: site.x, buildingY: site.y, item: "Food & drink" },
    });
    const cash = stepLive(live, course, .25).cashDelta;
    if (scenario !== "open") {
      expect(cash).toBe(0);
      expect(a.snack).toBeUndefined();
      expect(live.concessionTransactions).toHaveLength(0);
      expect(a.needs.hunger).toBeGreaterThan(scenario === "full" ? 2 : 91);
      return;
    }
    expect(cash).toBe(7);
    expect(a.snack).toMatchObject({ amount: 7, hole: 1, holeId: a.holeIds![0] });
    expect(a.needs.hunger).toBeCloseTo(26.0775);
    expect(a.needs.thirst).toBeLessThan(33);
    expect(courseRemark(a, live.dayMinute)).toBe("snack");
    const saved = snapshotLiveSimulation({ state: live, selectedGolferId: a.id, speed: "paused", pendingCash: 7 });
    const restored = restoreLiveSimulation(saved)!.state;
    expect(stepLive(restored, course, .25).cashDelta).toBe(0);
    expect(restored.golfers[0].snack).toEqual(a.snack);
    expect(restored.concessionTransactions).toMatchObject([{ personId: a.personId, holeId: a.holeIds![0], amount: 7 }]);
    const orphan = structuredClone(saved);
    orphan.state.concessionTransactions = [];
    expect(restoreLiveSimulation(orphan)).toBeNull();
    saved.state.golfers[0].snack!.holeId = "other";
    expect(restoreLiveSimulation(saved)).toBeNull();
  });

  it("loads old saves without imposing historical hunger and rejects invalid gauges", () => {
    const { live, a } = pair();
    live.dayMinute += 180;
    const saved = snapshotLiveSimulation({ state: live, selectedGolferId: a.id, speed: "paused", pendingCash: 0 });
    const guest = saved.state.golfers[0];
    guest.needs = guest.needsUpdatedAt = undefined;
    const restored = restoreLiveSimulation(saved)!.state;
    expect(restored.golfers[0].needsUpdatedAt).toBe(live.dayMinute);
    expect(restored.golfers[0].needs!.thirst).toBeLessThan(50);
    guest.needs = { hunger: -5, thirst: 105 };
    expect(restoreLiveSimulation(saved)).toBeNull();
  });
});

it("spaces repeated requests without skipping a hole’s mood cost, and remembers the line on reload", () => {
  const { a, live } = pair();
  a.needs = { hunger: 17, thirst: 92 };
  const mood = a.mood;
  noticeNeeds(a, 0);
  noticeNeeds(a, 45);
  expect(courseRemark(a, 45)).toBeUndefined();
  expect(mood - a.mood).toBeCloseTo(.054);
  const heard = new Set();
  for (let i = 1; i <= 4; i++) {
    live.dayMinute = i * 110;
    noticeNeeds(a, live.dayMinute);
    const line = courseRemark(a, live.dayMinute);
    expect(line).toBeDefined();
    heard.add(line);
    expect(courseRemark(a, live.dayMinute + 2)).toBeUndefined();
  }
  expect(heard.size).toBe(4);
  const save = JSON.parse(JSON.stringify(snapshotLiveSimulation({ state: live, speed: "paused", pendingCash: 0, selectedGolferId: a.id })));
  const restored = restoreLiveSimulation(save)!.state;
  expect(courseRemark(restored.golfers[0], live.dayMinute)).toBe(courseRemark(a, live.dayMinute));
  save.state.golfers[0].needRemark.repeat = 5;
  expect(restoreLiveSimulation(save)).toBeNull();
  a.needs = { hunger: 83, thirst: 22 };
  noticeNeeds(a, live.dayMinute + 2);
  expect(courseRemark(a, live.dayMinute + 2)).toBe("hungry");
});

it("uses only the selected golfer's latest snack sale and yields to a newer cart stop", () => {
  const guest = { id: 1, name: "Dana" };
  const sale = { id: "snack", golferId: 1, golferName: "Dana", buildingType: "snack_bar" as const,
    buildingX: 5, buildingY: 5, amount: 9, item: "Food & drink", atMinute: 180.85 };
  const cart = { guestId: 1, guest: "Dana", id: "cart", courseId: "a", holeId: "five", hole: 5,
    minute: 120, item: "refreshment" as const, result: "unavailable" as const, amount: 0 };
  const others = [{ ...sale, golferId: 2 }, { ...sale, golferName: "Alex" }, { ...sale, buildingType: "pro_shop" as const }];
  expect(latestSnackPurchase(guest, [])).toBeUndefined();
  expect(latestSnackPurchase(guest, others)).toBeUndefined();
  expect(latestSnackPurchase({ ...guest, refreshment: cart }, [{ ...sale, amount: 8, atMinute: 72 }, sale, ...others]))
    .toEqual({ amount: 9, atMinute: 180.85 });
  expect(latestSnackPurchase({ ...guest, refreshment: { ...cart, minute: 205 } }, [sale])).toBeUndefined();
});
