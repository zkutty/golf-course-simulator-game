import { describe, expect, it } from "vitest";
import { buildingEntrance } from "../models/buildings";
import { createNewGame } from "../gen/newGame";
import { visitEvent, withVisitHistory } from "../retention/visitEvents";
import { createSystemControlState } from "../experience/systemControl";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";
import { createLiveState, spawnGolfer, stepLive } from "./simulation";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createTournamentEvent, scheduleTournament } from "../tournaments/tournaments";
import { previewNextSheet, previewTeeSheet } from "./teeSheetPreview";
import { bookedTeeTimes } from "./publicBookings";
import { activeCourseLayout, updateLayout } from "../models/courseLayouts";
import { planDay, spaceStarterSheet } from "./spawn";
import { consumeClock, FIXED_GAME_STEP_MINUTES } from "./clock";
import type { LiveState } from "./types";
import { LIVE } from "./liveConfig";
import { PACE_PRESETS } from "./pace";

function opening(fee = 65) {
  const { course, world } = createNewGame({
    mode: "challenge", theme: "parkland", seed: 995458, courseName: "Morning",
    experienceProfile: "relaxed", economicPressure: "friendly",
  });
  const tiles = course.tiles.slice();
  const holes = course.holes.slice();
  for (const [i, [x, y, gx, gy]] of [[110,101,109,75],[102,73,102,56],[95,56,95,85]].entries()) {
    holes[i] = { ...holes[i], tee: { x, y }, green: { x: gx, y: gy } };
    for (let j = 0; j <= Math.abs(gy - y); j++) {
      const center = Math.round(x + (gx - x) * j / Math.abs(gy - y));
      for (let dx = -1; dx <= 1; dx++) tiles[(y + j * Math.sign(gy - y)) * course.width + center + dx] = "fairway";
    }
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) tiles[(gy + dy) * course.width + gx + dx] = "green";
    tiles[y * course.width + x] = "tee";
  }
  const layouts = course.layouts!.map(layout => ({ ...layout, greenFee: fee }));
  return { course: { ...course, holes, tiles, layouts }, world };
}

function reload(state: LiveState) {
  const snapshot = snapshotLiveSimulation({state, speed: "1x", pendingCash: 0, selectedGolferId: null});
  return restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot)))!.state;
}

describe("automated starter tee sheet", () => {
  it("preserves demand, minimum gaps, group membership, and the last tee across seeds", () => {
    const { course, world } = opening();
    for (let seed = 995458; seed < 995481; seed++) {
      const initial = planDay(course, world, seed).slice(0, 36);
      const spaced = spaceStarterSheet(initial, course, world);
      expect(spaced.map(a => ({ ...a, atMinute: 0 }))).toEqual(initial.map(a => ({ ...a, atMinute: 0 })));
      expect(spaced[0].atMinute).toBe(initial[0].atMinute);
      expect(spaced.at(-1)!.atMinute).toBeLessThan(LIVE.day.lastArrivalMinute);
      expect(spaced.at(-1)!.atMinute).toBeGreaterThan(initial.at(-1)!.atMinute);
      for (let i = 1; i < spaced.length; i++) {
        const gap = spaced[i].atMinute - spaced[i - 1].atMinute;
        if (initial[i].groupId === initial[i - 1].groupId) expect(gap).toBe(0);
        else expect(gap).toBeGreaterThanOrEqual(initial[i].atMinute - initial[i - 1].atMinute);
      }
    }
  });

  it("adapts the Relaxed preset while respecting explicit and legacy manual spacing", () => {
    const { course, world } = opening();
    const initial = planDay(course, world, 995463).slice(0, 36);
    const sheet = (operations: typeof PACE_PRESETS.relaxed) =>
      spaceStarterSheet(initial, { ...course, layouts: [{ ...course.layouts[0], operations }] }, world);
    const relaxed = PACE_PRESETS.relaxed;
    expect(sheet(relaxed).at(-1)!.atMinute).toBeGreaterThan(initial.at(-1)!.atMinute);
    expect(sheet({ ...relaxed, starterSpacing: "manual" })).toBe(initial);
    expect(sheet({ ...relaxed, teeIntervalMinutes: 15 })).toBe(initial);
    expect(sheet({ ...PACE_PRESETS.balanced, starterSpacing: "manual" })).toBe(initial);
    expect(sheet({ ...relaxed, teeIntervalMinutes: 15, starterSpacing: "adaptive" })).not.toBe(initial);
  });

  it("keeps manual controls, other profiles, legacy partial routes and single groups intact", () => {
    const { course, world } = opening();
    const initial = planDay(course, world, 995458);
    const single = initial.filter(a => a.groupId === initial[0].groupId);
    expect(spaceStarterSheet(single, course, world)).toEqual(single);
    expect(spaceStarterSheet(initial, course, { ...world, experienceProfile: "classic" })).toBe(initial);
    const controls = createSystemControlState("relaxed");
    controls.overrides.pace = "manual";
    expect(spaceStarterSheet(initial, course, { ...world, systemControl: controls })).toBe(initial);
    const adjusted = { ...course, layouts: [{ ...course.layouts[0], operations: PACE_PRESETS.brisk }] };
    expect(spaceStarterSheet(initial, adjusted, world)).toBe(initial);
    const full = { ...course, holes: course.holes.map(h => ({ ...h, tee: course.holes[0].tee, green: course.holes[0].green })) };
    const legacy = { ...full, layouts: [{ ...full.layouts[0], legacyPartial: true }] };
    expect(spaceStarterSheet(initial, legacy, world)).toBe(initial);
    expect(spaceStarterSheet(initial, full, world).at(-1)!.atMinute).toBeGreaterThan(initial.at(-1)!.atMinute);
    expect(spaceStarterSheet(initial, full, { ...world, systemControl: controls })).toBe(initial);
  });

  it("shares crowded public starts on 18 without splitting a party or losing guests", () => {
    const course = createTournamentStandardsCourse();
    const { world } = opening();
    const parties = [1, 2, 3, 2, 1, 4, 2, 2, 3, 1, 1, 1, 3, 4, 2, 1, 1];
    const draw = parties.flatMap((size, i) => Array.from({ length: size }, (_, j) => ({
      archetype: "casual" as const, groupId: "party-" + i, name: i + "." + j,
      atMinute: 20 + 10 * (i + Math.floor(i / 10)),
    })));
    const original = structuredClone(draw);
    const sheet = spaceStarterSheet(draw, course, world);
    expect(draw).toEqual(original);
    expect(sheet.map(g => g.name)).toEqual(draw.map(g => g.name));
    const times = [...new Set(sheet.map(g => g.atMinute))];
    expect(times.length).toBeLessThan(parties.length);
    expect(times[0]).toBe(20);
    expect(times.at(-1)!).toBeLessThanOrEqual(461);
    times.forEach((at, i) => {
      const party = sheet.filter(g => g.atMinute === at);
      expect(party.length).toBeLessThanOrEqual(4);
      expect(new Set(party.map(g => g.groupId)).size).toBe(1);
      if (i) expect(at - times[i - 1]).toBeGreaterThanOrEqual(i % 10 === 0 ? 20 : 10);
    });
    draw.forEach((g, i) => {
      if (i && g.groupId === draw[i - 1].groupId) expect(sheet[i].atMinute).toBe(sheet[i - 1].atMinute);
    });
    const ids = (arrivals: typeof sheet) => arrivals.map(g => g.groupId);
    expect(ids(spaceStarterSheet(draw.slice(0, 6), course, world))).toEqual(ids(draw.slice(0, 6)));
    expect(ids(spaceStarterSheet(draw.map(g => ({ ...g, personId: g.name })), course, world))).toEqual(ids(draw));
    const manual = updateLayout(course, activeCourseLayout(course).id, {
      operations: { ...PACE_PRESETS.balanced, starterSpacing: "manual" },
    });
    expect(spaceStarterSheet(draw, manual, world)).toBe(draw);
    expect(spaceStarterSheet(draw, course, { ...world, experienceProfile: "classic" })).toBe(draw);
    const limited = updateLayout(course, activeCourseLayout(course).id, {
      operations: { ...PACE_PRESETS.balanced, maxGroupSize: 2, starterSpacing: "adaptive" },
    });
    const singles = draw.filter(g => g.name.endsWith(".0"));
    const pairs = spaceStarterSheet(singles, limited, world);
    expect(new Set(ids(pairs)).size).toBe(Math.ceil(singles.length / 2));
  });

  it("finds nearby seats for unassigned singles without splitting parties or rerolling a guest", () => {
    const course = createTournamentStandardsCourse();
    const { world } = opening();
    const sizes = [4, 1, 4, 2, 4, 1, 4, 2, 1, 1, 2, 4, 3, 2, 1, 3, 4, 2];
    const draw = sizes.flatMap((size, i) => Array.from({ length: size }, () => ({
      atMinute: 20 + 10 * (i + Math.floor(i / 10)), groupId: "g" + i, archetype: "casual" as const,
    })));
    const original = structuredClone(draw);
    const sheet = spaceStarterSheet(draw, course, world, true);
    expect(draw).toEqual(original);
    const source = sheet.map((a, i) => a.publicDrawIndex ?? i);
    expect([...source].sort((a, b) => a - b)).toEqual(draw.map((_, i) => i));
    expect(new Set(sheet.map(a => a.groupId)).size).toBe(13);
    const shared = sheet.filter(a => a.groupId === sheet[source.indexOf(15)].groupId);
    expect(shared.map(a => source[sheet.indexOf(a)])).toEqual([9, 10, 4, 15]);
    expect(sheet[0].atMinute).toBe(20);
    expect(sheet.at(-1)!.atMinute).toBeLessThanOrEqual(461);
    for (const id of new Set(draw.map(a => a.groupId))) {
      const members = sheet.filter((_, i) => draw[source[i]].groupId === id);
      expect(new Set(members.map(a => a.groupId)).size).toBe(1);
    }
    const named = draw.map((g, i) => i === 15 ? { ...g, name: "Reserved" } : g);
    expect(spaceStarterSheet(named, course, world, true)).toEqual(spaceStarterSheet(named, course, world));
    const live = createLiveState(course, world, 0);
    live.arrivals = sheet;
    const restored = reload(live);
    const seat = source.indexOf(15);
    const prior = spawnGolfer({ ...live, nextGolferId: 16 }, course, draw[15]);
    const moved = spawnGolfer({ ...restored, nextGolferId: seat + 1 }, course, restored.arrivals[seat]);
    expect(moved.id).not.toBe(prior.id);
    expect(moved).toMatchObject({ name: prior.name, wallet: prior.wallet, personality: prior.personality,
      capabilities: prior.capabilities, holeStrokes: prior.holeStrokes });
    const bad = snapshotLiveSimulation({ state: live, pendingCash: 0, selectedGolferId: null, speed: "paused" });
    bad.state.arrivals[0].publicDrawIndex = -1;
    expect(restoreLiveSimulation(bad)).toBeNull();
  });

  it("reaches the same paid starts and retained bookings at 1× and 2× with a mid-session reload", () => {
    const { course, world } = opening();
    const run = (speed: "1x" | "2x", restore: boolean) => {
      let day = createLiveState(course, world, 0, { tutorialThreeHolePreview: true });
      for (let n = 0; n < 4; n++) {
        const { steps } = consumeClock(speed === "1x" ? 10000 : 5000, speed);
        for (let j = 0; j < steps; j++) stepLive(day, course, FIXED_GAME_STEP_MINUTES, world);
        if (n === 1 && restore) day = reload(day);
      }
      expect(day.paidStarts).toBeGreaterThan(1);
      return [day.dayMinute, day.greenFeeCollected, day.groups, day.arrivals, day.receipts, day.pace];
    };
    expect(run("1x", false)).toEqual(run("2x", true));
  });
});

describe("booking previews", () => {
  it("keeps the entire opening sheet separate from remaining arrivals and next week's proposed spacing", () => {
    const { course, world } = opening();
    const id = activeCourseLayout(course).id;
    const day = createLiveState(course, world, 6, { tutorialThreeHolePreview: true });
    const booked = day.groups!.map(group => group.bookedAt);
    expect(bookedTeeTimes(day, id)).toEqual(booked);
    const draft = previewNextSheet(course, world, 6, true, 10);
    expect(draft.opening).toEqual({ week: world.week + 1, day: 0 });
    expect(draft.starts.slice(0, 2)).toEqual([20, 30]);
    const saved = reload(day);
    saved.nextArrivalIdx = saved.arrivals.length;
    saved.arrivals.push({ ...saved.arrivals[0], courseId: "other", atMinute: 555 },
      { ...saved.arrivals[0], atMinute: saved.operationsByCourse![id].lastTeeMinute + 1 });
    expect(bookedTeeTimes(saved, id)).toEqual(booked);
    expect(bookedTeeTimes(saved, "other")).toEqual([555]);
    expect(bookedTeeTimes(saved, "unbooked")).toEqual([]);
    expect(previewNextSheet(course, world, 5, true).opening).toEqual({ week: world.week, day: 6 });
  });

  it("matches the actual 995458 draw without mutating active groups or the original sheet", () => {
    const { course, world } = opening();
    const day = createLiveState(course, world, 6, { tutorialThreeHolePreview: true });
    const before = structuredClone(day.groups);
    const auto = previewTeeSheet(course, world, 6, true);
    expect(auto.starts.slice(0, 2)).toEqual([20, 60]);
    expect(auto.starts).toEqual(day.groups?.map(group => group.bookedAt));
    for (const interval of [7, 10, 15]) {
      const manual = previewTeeSheet(course, world, 6, true, interval);
      expect(manual.starts.slice(0, 2)).toEqual([20, 20 + interval]);
      expect(manual.backlog).toBe(true);
      const edited = updateLayout(course, course.layouts[0].id, { operations: {
        ...PACE_PRESETS.balanced, starterSpacing: "manual", teeIntervalMinutes: interval,
      } });
      const saved = JSON.parse(JSON.stringify(edited));
      const actual = createLiveState(saved, world, 6, { tutorialThreeHolePreview: true });
      expect(manual.starts).toEqual(actual.groups?.map(group => group.bookedAt));
      expect(previewTeeSheet(saved, world, 6, true, "adaptive").starts.slice(0, 2)).toEqual([20, 60]);
    }
    expect(day.groups).toEqual(before);
    expect(previewTeeSheet(course, world, 6, true)).toEqual(auto);
  });

  it("shows sparse days without a queue warning and respects an explicit Pace takeover", () => {
    const { course, world } = opening(500);
    const preview = previewTeeSheet(course, world, 0, true);
    expect(preview.starts.length).toBeLessThanOrEqual(1);
    expect(preview.backlog).toBe(false);
    expect(preview.soloStarts).toBeUndefined();
    const controls = createSystemControlState("relaxed");
    controls.overrides.pace = "manual";
    const manual = { ...world, systemControl: controls };
    expect(previewTeeSheet(course, manual, 0, true).adaptive).toBe(false);
    expect(previewTeeSheet(course, manual, 0, true, "adaptive").adaptive).toBe(true);
    expect(controls.overrides.pace).toBe("manual");
  });

  it("spaces full public routes and excludes contracted tournament fields", () => {
    const course = createTournamentStandardsCourse();
    const world = { ...opening().world, reputation: 80, cash: 100_000 };
    const booking = createTournamentEvent({ course, world, tier: "local", currentDay: 0, daysAhead: 1 });
    if (!booking.ok) throw new Error(booking.reason);
    const preview = previewTeeSheet(course, world, 1, true);
    const day = createLiveState(course, world, 1);
    expect(preview).toMatchObject({ eligible: true, adaptive: true });
    expect(preview.starts).toEqual(day.groups!.map(g => g.bookedAt));
    expect(preview.golfers).toBe(day.arrivals.length);
    expect(preview.sharedStarts).toBe(true);
    expect(preview.soloStarts).toBe(day.groups!.filter(group =>
      day.arrivals.filter(guest => guest.groupId === group.id).length === 1).length);
    expect(reload(day).arrivals).toEqual(day.arrivals);
    const fixed = previewTeeSheet(course, world, 1, true, 10);
    expect(fixed.sharedStarts).toBe(false);
    expect(fixed.soloStarts).toBeGreaterThanOrEqual(preview.soloStarts!);
    expect(previewTeeSheet(course, { ...world, experienceProfile: "classic" }, 1, true).soloStarts).toBeUndefined();
    expect(preview.starts.length).toBeGreaterThan(1);
    expect(preview.last!).toBeLessThanOrEqual(LIVE.day.closeMinute - course.holes.length * 21);
    expect(previewTeeSheet(course, world, 1, true, 10).starts.slice(0, 2)).toEqual([20, 30]);
    const scheduled = scheduleTournament(world, booking.event);
    expect(bookedTeeTimes(createLiveState(course, scheduled, 1), activeCourseLayout(course).id)).toEqual([]);
    expect(previewNextSheet(course, scheduled, 0, true).soloStarts).toBeUndefined();
    expect(previewNextSheet(course, scheduled, 0, true)).toMatchObject({ tournament: true, starts: [], adaptive: false, eligible: false, backlog: false });
  }, 20_000);

  it("does not promise public starts on closed or ineligible courses", () => {
    const { course, world } = opening();
    expect(previewTeeSheet(course, world, 0, false).starts).toEqual([]);
    const closed = updateLayout(course, course.layouts[0].id, { state: "closed" });
    expect(previewTeeSheet(closed, world, 0, true)).toMatchObject({ starts: [], backlog: false, last: undefined, finish: undefined });
  });
});

describe("visitor receipts", () => {
  it.each([1, 3])("records the actual opening payment once for a group of %i", size => {
    const { course, world } = opening();
    const live = createLiveState(course, world, 0, { tutorialThreeHolePreview: true });
    live.arrivals = Array.from({length: size}, (_, i) => ({...live.arrivals[0], name: "Guest " + i}));
    expect(stepLive(live, course, 20, world).cashDelta).toBe(65 * size);
    expect(live.receipts).toHaveLength(1);
    expect(live.receipts![0]).toMatchObject({kind:"fee", amount:65, holes:3, courseName:"Morning", golferName:"Guest 0", partySize:size, holeId:"hole-1"});
    expect(live.paidStarts).toBe(size);
    expect(live.perCourse!["course-primary"].greenFees).toBe(65 * size);
    const event = visitEvent(live.receipts![0]);
    expect(event.message).toContain("Guest 0 paid $65");
    expect(event.message).toContain("3 holes");
    if (size > 1) expect(event.message).toContain("$195");
    const restored = reload(live);
    expect(stepLive(restored, course, 0.1, world).cashDelta).toBe(0);
    expect(restored.greenFeeCollected).toBe(size * 65);
    expect(restored.receipts).toEqual(live.receipts);
    expect(withVisitHistory([event], restored.receipts!.map(visitEvent))).toEqual([event]);
    expect(withVisitHistory([], restored.receipts!.map(visitEvent))).toEqual([event]);
    expect(withVisitHistory([event], [])).toEqual([]);
  });

  it("keeps the original charge distinct from a daylight refund and counts no finish", () => {
    const { course, world } = opening();
    const day = createLiveState(course, world, 0, { tutorialThreeHolePreview: true });
    day.arrivals = day.arrivals.slice(0, 1);
    expect(stepLive(day, course, 20, world).cashDelta).toBe(65);
    day.operationsByCourse!["course-primary"].daylightPolicy = "strict_sunset";
    day.dayMinute = LIVE.day.closeMinute - .05;
    expect(stepLive(day, course, .05, world).cashDelta).toBe(0);
    const metrics = day.pace!.perCourse["course-primary"];
    expect(metrics).toMatchObject({ greenFeeRevenue: 65, roundsCompleted: 0, roundsIncomplete: 1, refunds: 65 });
    expect(day.perCourse!["course-primary"].roundsFinished).toBe(0);
    expect(day.receipts).toHaveLength(1);
    expect(day.receipts![0].amount).toBe(65);
  });

  it("never relabels a later transaction as the first when loading legacy gross fees", () => {
    const { course, world } = opening();
    const day = createLiveState(course, world, 0, { tutorialThreeHolePreview: true });
    stepLive(day, course, 20, world);
    delete day.receipts;
    delete day.paidStarts;
    const recovered = reload(day);
    const before = recovered.greenFeeCollected;
    stepLive(recovered, course, 60, world);
    expect(recovered.greenFeeCollected).toBeGreaterThan(before);
    expect(recovered.receipts).toBeUndefined();
  });

  it("keeps free starts and declined, removed or replaced services out of the receipt history", () => {
    const { course, world } = opening(0);
    const day = createLiveState(course, world, 0, { tutorialThreeHolePreview: true });
    day.arrivals = day.arrivals.slice(0, 1);
    expect(stepLive(day, course, 20, world).cashDelta).toBe(0);
    expect(day.paidStarts).toBe(0);
    expect(day.receipts).toBeUndefined();
    const guest = day.golfers[0];
    const shop = { type: "snack_bar" as const, id: "kiosk", x: 103, y: 77 };
    course.buildings.push(shop);
    const door = buildingEntrance(course, shop);
    guest.segElapsed = 0;
    guest.segments.splice(guest.segIndex, 0, {
      kind: "pause", from: door, to: door, dur: 4, holeIndex: 0, holeId: guest.holeIds![0],
      concession: { amount: 9, item: "Lunch", buildingId: shop.id, buildingType: shop.type, buildingX: shop.x, buildingY: shop.y },
    });
    guest.wallet = 0;
    expect(stepLive(day, course, 0.05, world).cashDelta).toBe(0);
    expect(day.receipts).toBeUndefined();
    guest.wallet = 30;
    const pending = reload(day);
    for (const buildings of [[], [{ ...shop, id:"replacement" }], [{ ...shop, x: 34 }]]) {
      const stale = reload(pending);
      stepLive(stale, {...course, buildings}, .05, world);
      expect(stale.receipts).toBeUndefined();
    }
    expect(stepLive(day, course, 0.05, world).cashDelta).toBe(9);
    expect(day.receipts).toHaveLength(1);
    const receipt = day.receipts![0];
    expect(receipt).toMatchObject({kind:"sale", amount:9, buildingId:"kiosk", point:{x:103,y:77}, golferId:guest.id});
    expect(visitEvent(receipt).message).toContain(guest.name);
    const restored = reload(day);
    expect(stepLive(restored, course, .05, world).cashDelta).toBe(0);
    expect(restored.receipts).toEqual(day.receipts);
  });
});
