import { describe, expect, it } from "vitest";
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
