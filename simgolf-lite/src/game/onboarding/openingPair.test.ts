import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Point } from "../models/types";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { walkPathAuthority } from "../live/walkPath";
import { openingGolferPose, openingPairRoutes, pairWalkingMs, stationFeet } from "../render/openingGolfers";
import { ISO_ROTATIONS, tileCenterIso } from "../render/iso";
import type { InvitedPreviewEvidence, InvitedPreviewGolferEvidence, InvitedPreviewShotEvidence } from "./invitedPreview";
import { routedOpeningShots } from "./openingWalkTiming";
import { projectOpeningTurn, advanceOpeningPlaybackPhase, diagnoseOpening, openingPlaybackFrame, openingShots, openingStrokeTiming } from "./openingDemo";

const tee = { x: 4, y: 6 }, pin = { x: 18, y: 6 };
const course = { ...DEFAULT_COURSE, width: 24, height: 15, tiles: Array(24 * 15).fill("fairway"), buildings: [], decorations: [] };
const ground = { rotation: 0 as const, surfaceHeightAt: () => 0, walkable: walkPathAuthority(course).isWalkable };

function golfer(id: string, path: Point[], puttTo: Point[]): InvitedPreviewGolferEvidence {
  const shots: InvitedPreviewShotEvidence[] = path.map((rest, i) => ({
    id: id + (i + 1), shotNumber: i + 1, club: i ? "Chip" : "Driver", intent: "safe",
    from: path[i - 1] ?? tee, landing: rest, rest, lieAfter: i === path.length - 1 ? "green" : "fairway", penaltyStrokes: 0,
  }));
  const putts = puttTo.map((point, i) => {
    const from = { point: puttTo[i - 1] ?? path.at(-1)!, heightYards: 0 };
    const end = { point, heightYards: 0 };
    return createRetainedShotMotion({
      identity: { shotId: id + path.length + "-putt-" + (i + 1), holeId: "hole", shotNumber: path.length + i + 1,
        seed: 12, club: "Putter", style: "putt", modelVersion: "test" },
      yardsPerTile: 10, from, landing: from, physicalRest: end, rollPath: [from, end], flight: null, holed: point === pin,
    })!;
  });
  return {
    id, name: id, archetype: "casual", reaction: "pleased", shots, strokes: path.length + putts.length,
    par: 4, expectedScore: 4, satisfaction: 88, thought: "",
    scoreEvidence: {
      version: 1, finish: "automatic-putts",
      swings: shots.map((shot, i) => {
        const extra = i === shots.length - 1 ? putts : [];
        return { physicalRest: shot.rest, penaltyStrokes: 0, automaticPutts: extra.length, strokeCost: 1 + extra.length, putts: extra };
      }),
    },
  };
}

const visit: InvitedPreviewEvidence = {
  id: "visit", holeId: "hole", holeIndex: 0, runSeed: 7, version: 1, courseName: "Pair", holeFingerprint: "f",
  playback: { version: 1, pin },
  group: [
    golfer("A", [{ x: 14, y: 5 }, { x: 17.7, y: 6 }], [pin]),
    golfer("B", [{ x: 9, y: 7 }, { x: 12, y: 6 }, { x: 18, y: 7 }], [{ x: 18.1, y: 6 }, pin]),
  ],
};

describe("independent invited pair", () => {
  it("keeps the two walk-in silhouettes separate on either side of a narrow green", () => {
    // Two tee shots just beyond and just short of the flag. The guest
    // already ahead must cross the near side to get to their waiting spot.
    const from = { x: 4, y: 6 }, cup = { x: 14, y: 6 };
    const short = { x: 13.499, y: 5.868 };
    for (const long of [{ x: 14.15, y: 5.678 }, { x: 14.294, y: 5.678 }]) {
      const a = { golferId: "A", lie: from, ball: long, finished: false };
      const b = { golferId: "B", lie: from, finished: false };
      const pair = {
        pin: cup, start: [a, { ...b, aim: { x: 13.139, y: 5.868 } }],
        end: [{ ...a, lie: long }, { ...b, lie: short, ball: short, aim: { x: 14.002, y: 6.246 } }],
      };
      const frame = { ...openingPlaybackFrame(visit, 1, 1)!, pair };
      const trips = openingPairRoutes(frame, course, ground);
      const leader = trips.get("A")!, striker = trips.get("B")!;
      expect(Math.abs(striker.start - leader.start)).toBeCloseTo(.04);
      const ms = pairWalkingMs(trips) / .8;
      for (const trip of trips.values()) {
        expect(ms * (trip.end - trip.start) / trip.route!.length).toBeCloseTo(1080, -1);
      }
      for (const rotation of ISO_ROTATIONS) {
        const view = { ...ground, rotation };
        expect(openingPairRoutes(frame, course, view)).toEqual(trips);
        let worst = 0;
        for (let i = 20; i <= 100; i++) {
          const step = { ...frame, transferProgress: i / 100, transferDurationMs: ms };
          const p = openingGolferPose(step, view, "striker", false, 4, null, striker).center;
          const q = openingGolferPose(step, view, "partner", false, 4, null, leader).center;
          worst = Math.max(worst, Math.max(0, 26 - Math.abs(p.x - q.x)) * Math.max(0, 39 - Math.abs(p.y - q.y)));
        }
        expect(worst).toBeLessThan(26 * 39 * .12);
      }
    }
  });

  function approach(one: Point, ball: Point) {
    // One elevation step down on the approach changes the two stride profiles.
    const site = { ...course, width: 78, height: 48, tiles: Array(78 * 48).fill("rough"),
      elevations: Array.from({ length: 78 * 48 }, (_, i) => i % 78 < (i < 40 * 78 ? 65 : 66) ? 3 : 2) };
    site.tiles.fill("fairway", 40 * 78 + 60, 40 * 78 + 69);
    site.tiles[40 * 78 + 59] = "tee";
    site.tiles[40 * 78 + 69] = "green";
    site.tiles[39 * 78 + 69] = "fairway";
    const view = { ...ground, walkable: walkPathAuthority(site).isWalkable };
    const from = { x: 59, y: 40 };
    const a = { golferId: "A", lie: from, ball: one, finished: false };
    const b = { golferId: "B", lie: from, finished: false };
    const pin = { x: 69, y: 40 };
    const frame = {
      ...openingPlaybackFrame(visit, 1, 1)!,
      pair: { pin, start: [a, { ...b, aim: { x: 68.139, y: 39.868 } }],
        end: [{ ...a, lie: a.ball }, { ...b, lie: ball, ball, aim: pin }] },
    };
    return { frame, site, view };
  }

  it("keeps the exact walk clock when a different lead clears a projected crossing", () => {
    const { frame, site, view } = approach({ x: 69.5, y: 40.67 }, { x: 68.5, y: 39.4 });
    const trips = openingPairRoutes(frame, site, view);
    expect(pairWalkingMs(trips)).toBe(11860);
    expect(trips.get("A")!.start).toBeLessThan(trips.get("B")!.start);
  });

  it("gives a passing player room before settling at the same waiting spot", () => {
    const { frame, site, view } = approach({ x: 67.8, y: 40.14 }, { x: 68.5, y: 40.7 });
    const trips = openingPairRoutes(frame, site, view);
    const first = trips.get("A")!, second = trips.get("B")!;
    expect(first.start).toBeCloseTo(.2);
    expect(second.start).toBeCloseTo(.28);
    expect(pairWalkingMs(trips)).toBe(11264);
    const pause = first.passing!;
    const hold = first.start + (first.end - first.start) * (pause.arrive + pause.leave) / 2;
    const held = { ...frame, transferProgress: hold };
    expect(openingGolferPose(held, view, "partner", false, 4, null, first)).toMatchObject({
      foot: pause.point, gait: 0, club: null, recoveredBall: false,
    });
    expect(openingGolferPose(held, view, "partner", true, 4, null, first).foot).toEqual(first.from);

    // A bridge with no shoulder must retain the supported route.
    const narrow = openingPairRoutes(frame, site, { ...view,
      walkable: (x, y) => view.walkable(x, y) && (x < 64 || x > 66 || y === 40),
    });
    expect(narrow.get("A")!.passing).toBeUndefined();
    expect(narrow.get("A")!.route).toEqual(first.route);
    expect(pairWalkingMs(narrow)).toBe(pairWalkingMs(trips));
    for (const rotation of ISO_ROTATIONS) {
      const rotated = { ...view, rotation };
      expect(openingPairRoutes(frame, site, rotated)).toEqual(trips);
      for (let i = 20; i <= 100; i++) {
        const step = { ...frame, transferProgress: i / 100 };
        const p = openingGolferPose(step, rotated, "striker", false, 4, null, second);
        const q = openingGolferPose(step, rotated, "partner", false, 4, null, first);
        expect(Math.hypot(p.foot.x - q.foot.x, p.foot.y - q.foot.y)).toBeGreaterThan(.78);
        const width = Math.max(0, 26 - Math.abs(p.center.x - q.center.x));
        const height = Math.max(0, 39 - Math.abs(p.center.y - q.center.y));
        expect(width * height).toBeLessThan(26 * 39 * .12);
        expect(q.marked).toBeUndefined();
        expect(q.recoveredBall).toBe(false);
        if (i === 100) {
          expect(q.foot.x).toBeCloseTo(66.48);
          expect(q.foot.y).toBeCloseTo(40.14);
          expect(q.gait).toBe(0);
        }
      }
    }
  });

  it("paces the longer drive by the routed feet without stretching the swing or rushing the shorter walk", () => {
    const shots = routedOpeningShots(visit, course);
    const timing = openingStrokeTiming(shots, 1);
    const baseline = openingStrokeTiming(openingShots(visit), 1);
    expect(timing.strokeMs).toBe(baseline.strokeMs);
    expect(timing.totalMs - timing.strokeMs).toBeGreaterThan(5800);
    const frame = projectOpeningTurn(visit, shots, 1, timing.strokeMs / timing.totalMs)!;
    expect(frame.transferProgress).toBeCloseTo(.2);
    const routes = openingPairRoutes(frame, course, ground);
    for (const [id, route] of routes) {
      const ms = frame.transferDurationMs! * (route.end - route.start);
      expect(ms / route.route!.length).toBeCloseTo(1080, -1);
      const role = id === frame.golferId ? "striker" : "partner";
      const sample = (t: number, rotation: typeof ISO_ROTATIONS[number]) => openingGolferPose(
        { ...frame, transferProgress: route.start + t * (route.end - route.start) },
        { ...ground, rotation }, role, false, 4, null, route);
      for (const rotation of ISO_ROTATIONS) {
        const a = sample(.5, rotation).foot, b = sample(.5 + 100 / ms, rotation).foot;
        expect(a).toEqual(sample(.5, 0).foot);
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(.104);
      }
    }
    const fast = routedOpeningShots(visit, course, 1.22);
    expect(fast[1].pairWalkMs! / 1.22).toBeCloseTo(shots[1].pairWalkMs!);
  });

  it("recovers visible elapsed time without changing normal cadence or leaping into the next turn", () => {
    const shots = openingShots(visit);
    const { strokeMs, totalMs } = openingStrokeTiming(shots, 0);
    const phase = (strokeMs + totalMs) / 2 / totalMs;
    const next = (elapsed: number, speed: number) => advanceOpeningPlaybackPhase(shots, 0, phase, elapsed, speed);
    expect(next(40, .5)).toBeCloseTo(phase + 20 / totalMs, 10);
    expect(next(280, .5)).toBeCloseTo(phase + 140 / totalMs, 10);
    expect(next(2_000, .5)).toBeCloseTo(phase + 200 / totalMs, 10);
    expect(next(2_000, 1)).toBeCloseTo(next(100, 2), 10);
    const finished = advanceOpeningPlaybackPhase(shots, 0, .995, 550, 2);
    expect(finished).toBe(1);
    expect(openingPlaybackFrame(visit, 0, finished)).toMatchObject({ shotId: "A1", progress: 1 });
    expect(openingPlaybackFrame(visit, 1, 0)).toMatchObject({ shotId: "B1", progress: 0, addressProgress: 0, ball: tee });
  });

  it("preserves swing and putt identities, tees in order, then plays away including consecutive turns", () => {
    const saved = JSON.stringify(visit);
    const turns = openingShots(visit);
    expect(turns.map(turn => turn.shotId)).toEqual(["A1", "B1", "B2", "B3", "A2", "B3-putt-1", "A2-putt-1", "B3-putt-2"]);
    expect(turns.at(-1)?.shot).toMatchObject({ shotNumber: 5, lieAfter: "cup", club: "Putter", rest: pin });
    expect(turns[5].shot.lieAfter).toBe("green");
    expect(JSON.stringify(visit)).toEqual(saved);
    const legacy = { ...visit, playback: undefined };
    expect(openingShots(legacy).map(turn => turn.shotId)).toEqual(["A1", "A2", "B1", "B2", "B3"]);
    expect(diagnoseOpening(course, visit)).toEqual(diagnoseOpening(course, legacy));
  });

  it("keeps the partner ball at rest through consecutive turns and removes it only after hole-out", () => {
    for (const i of [1, 2, 3]) for (const phase of [0, .33, .7, 1]) {
      const frame = openingPlaybackFrame(visit, i, phase)!;
      expect(frame.partner).toMatchObject({ golferId: "A", finished: false, ball: visit.group[0].shots[0].rest });
      expect(frame.resultReaction).toBeUndefined();
    }
    expect(openingPlaybackFrame(visit, 0, 0)?.partner?.ball).toBeUndefined();
    expect(openingPlaybackFrame(visit, 7, 0)?.partner).toMatchObject({ golferId: "A", finished: true, ball: undefined });
    expect(openingPlaybackFrame(visit, 6, 1)?.resultReaction).toBe("pleased");
    expect(openingPlaybackFrame(visit, 8, 0)?.complete).toBe(true);
  });

  it("keeps the first finisher clear of both a lag and a tap-in without crossing the green again", () => {
    const first = golfer("A", [{ x: 15, y: 7 }, pin], []);
    first.shots[1].lieAfter = "cup";
    const replay = { ...visit, group: [first, golfer("B", [{ x: 17.48, y: 5.67 }], [{ x: 18.1, y: 6.4 }, pin])] };
    const turns = openingShots(replay);
    const parked = openingPairRoutes(openingPlaybackFrame(replay, 2, 1)!, course, ground).get("A")!.to;
    for (let i = 3; i < turns.length; i++) {
      const frame = openingPlaybackFrame(replay, i, 0)!;
      expect(frame.partner).toMatchObject({ finished: true, ball: undefined });
      for (const rotation of ISO_ROTATIONS) {
        const view = { ...ground, rotation };
        const routes = openingPairRoutes(frame, course, view);
        expect(routes.get("A")).toMatchObject({ from: parked, to: parked, route: null });
        const active = openingGolferPose({ ...frame, addressProgress: 1 }, view, "striker", false, 4, null, routes.get("B"));
        const ball = tileCenterIso(frame.shot.from.x, frame.shot.from.y, 0, rotation);
        expect(active.club!.x).toBeCloseTo(ball.x, 8);
        expect(active.club!.y).toBeCloseTo(ball.y - 4, 8);
        const partner = openingGolferPose(frame, view, "partner", false, 4, null, routes.get("A"));
        expect(Math.abs(partner.center.x - active.center.x)).toBeGreaterThan(12);
        expect(Math.abs(partner.center.x - ball.x)).toBeGreaterThan(12);
      }
    }
  });

  it("never draws a walk across a disconnected bank", () => {
    const island = { ...course, tiles: course.tiles.slice() };
    for (let y = 0; y < island.height; y++) island.tiles[y * island.width + 7] = "water";
    const surface = { ...ground, walkable: walkPathAuthority(island).isWalkable };
    const frame = openingPlaybackFrame(visit, 1, 1)!;
    const routes = openingPairRoutes(frame, island, surface);
    for (const [id, transfer] of routes) {
      expect(transfer.route).toBeNull();
      const pose = (t: number) => openingGolferPose({ ...frame, transferProgress: t }, surface,
        id === frame.golferId ? "striker" : "partner", false, 4, null, transfer);
      expect(pose(0)).toMatchObject({ foot: transfer.from, opacity: 1, gait: 0 });
      expect(pose((transfer.start + transfer.end) / 2).opacity).toBe(0);
      expect(pose(1)).toMatchObject({ foot: transfer.to, opacity: 1, gait: 0 });
    }
  });

  it("stays planted through flight, staggers departures, and arrives at the next stance in every view", () => {
    const turns = openingShots(visit);
    for (const [i, turn] of turns.entries()) {
      const frame = openingPlaybackFrame(visit, i, 1)!;
      const routes = openingPairRoutes(frame, course, ground);
      let closest = 10;
      let closestPin = 10;
      for (let n = 0; n <= 100; n++) {
        const [a, b] = Array.from(routes.entries(), ([id, route]) => openingGolferPose({ ...frame, transferProgress: n / 100 }, ground, turn.golferId === id ? "striker" : "partner", false, 4, null, route).foot);
        closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y));
        closestPin = Math.min(closestPin, Math.hypot(a.x - pin.x, a.y - pin.y), Math.hypot(b.x - pin.x, b.y - pin.y));
      }
      expect(closest).toBeGreaterThan(.7);
      expect(closestPin).toBeGreaterThan(.3);
      if (i === 1) expect(new Set([...routes.values()].map(route => route.start)).size).toBe(2);
      const { strokeMs, totalMs } = openingStrokeTiming(turns, i);
      const mid = openingPlaybackFrame(visit, i, .6 * strokeMs / totalMs)!;
      for (const [id, transfer] of routes) {
        const role = turn.golferId === id ? "striker" : "partner";
        const pose = (t: number, reduced = false) =>
          openingGolferPose({ ...frame, transferProgress: t }, ground, role, reduced, 4, null, transfer);
        expect(openingGolferPose(mid, ground, role, false, 4, null, transfer).foot).toEqual(transfer.from);
        expect(pose(.72, true)).toEqual(pose(.24, true));
        expect(pose(.54)).toEqual(pose(.54));
        if (i === 1) {
          expect(pose(.27).gait > 0).toBe(transfer.start < .27);
          expect(pose(.6).gait).toBeGreaterThan(0);
        }
        if (i === turns.length - 1) continue;
        const next = openingPlaybackFrame(visit, i + 1, 0)!;
        for (const rotation of ISO_ROTATIONS) {
          const rest = openingPairRoutes(next, course, { ...ground, rotation }).get(id)!.from;
          expect(pose(1).foot.x).toBeCloseTo(rest.x, 7);
          expect(pose(1).foot.y).toBeCloseTo(rest.y, 7);
        }
      }
    }
  });

  it("reads only longer putts before address and keeps the same roll clock", () => {
    const shots = openingShots(visit);
    const i = shots.findIndex(s => s.shot.club === "Putter");
    const { readMs, strokeMs, totalMs } = openingStrokeTiming(shots, i);
    expect(readMs).toBeGreaterThan(0);
    const frame = openingPlaybackFrame(visit, i, .5 * readMs / totalMs)!;
    expect(frame).toMatchObject({ readProgress: .5, progress: 0, addressProgress: 0, ball: frame.shot.from });
    const address = openingPlaybackFrame(visit, i, readMs / totalMs)!;
    const pose = (f: typeof frame, reduced = false) => openingGolferPose(f, ground, "striker", reduced, 4);
    expect(pose(frame).waist.y).toBeGreaterThan(pose(address).waist.y);
    expect(pose(frame, true)).toEqual(pose(address, true));
    expect(openingPlaybackFrame(visit, i, (readMs + .51 * strokeMs) / totalMs)?.progress).toBeCloseTo(.5);
    expect(openingStrokeTiming(shots, shots.length - 1).readMs).toBe(0);
  });

  it("marks a waiting ball in the line until its owner addresses the next putt", () => {
    const evidence = { ...visit, group: [
      golfer("A", [{ x: 16, y: 6 }], [pin]), golfer("B", [{ x: 17, y: 6.04 }], [pin]),
    ] };
    const shots = openingShots(evidence);
    const [a, b] = shots.slice(-2);
    expect(a.pair!.start[1]).toMatchObject({ marked: true, ball: b.shot.from });
    expect(b.pair!.start.some(p => p.marked)).toBe(false);
    expect(b.shot.from).toEqual({ x: 17, y: 6.04 });
  });

  it("shares the protected putts only while the same ball remains marked", () => {
    const first = { x: 18.51, y: 6.136 }, short = { x: 18.011, y: 6.047 };
    const leave = { x: 18.012, y: 6.017 };
    const evidence = { ...visit, group: [golfer("A", [first], [short, pin]), golfer("B", [leave], [pin])] };
    const original = structuredClone(evidence);
    const shots = openingShots(evidence);
    const [mark, putt, tap, replace] = shots.slice(-4);
    expect([mark, putt, tap, replace].map(s => s.golferId)).toEqual(["B", "A", "A", "B"]);
    expect(mark.pair!.end[1].markedFor).toEqual([{ lie: first, aim: short }, { lie: short, aim: pin }]);
    expect(putt.pair!.start[1].markedFor).toBe(tap.pair!.start[1].markedFor);
    expect(replace.pair!.start[1].markedFor).toBeUndefined();
    expect(evidence).toEqual(original);
  });

  function threePutts() {
    // Osprey Dunes. The first waiting spot is also the pre-mark stance.
    // Choosing a new side for each putt used to walk A straight through B.
    const at = (x: number, y: number) => ({ x: pin.x + x, y: pin.y + y });
    const evidence = { ...visit, group: [
      golfer("A", [at(.00082, .02532)], [pin]),
      golfer("B", [at(-.62105, -.18869), at(.11959, .5816)], [at(-.05127, -.00121), at(.03249, -.00424), pin]),
    ] };
    evidence.group[1].shots[1].landing = at(-.055, .46);
    return evidence;
  }

  it("steps in to mark, then stays clear through three putts under the same coin", () => {
    const evidence = threePutts(), original = structuredClone(evidence);
    const turns = routedOpeningShots(evidence, course);
    const routes = (index: number) => openingPairRoutes(projectOpeningTurn(evidence, turns, index, 1)!, course, ground);
    const mark = routes(2).get("A")!;
    expect(mark.stop?.kind).toBe("mark");
    expect(routes(2).get("B")!.passing?.readingLine).toBe(true);
    for (const i of [4, 3]) {
      const trip = routes(i).get("A")!;
      expect(trip.from).toEqual(mark.to);
      expect(trip.route).toBeNull();
    }
    const replace = routes(5).get("A")!;
    expect(replace.from).toEqual(mark.to);
    expect(replace.stop?.kind).toBe("replace");
    for (const i of [2, 3, 4]) {
      const trips = routes(i);
      for (let tick = 0; tick <= 80; tick++) {
        const frame = { ...projectOpeningTurn(evidence, turns, i, 1)!, transferProgress: .2 + tick / 100 };
        const a = openingGolferPose(frame, ground, "partner", false, 0, null, trips.get("A"));
        const b = openingGolferPose(frame, ground, "striker", false, 0, null, trips.get("B"));
        expect(Math.hypot(a.foot.x - b.foot.x, a.foot.y - b.foot.y)).toBeGreaterThan(.78);
      }
    }
    expect(evidence).toEqual(original);
  });

  it("keeps the original stations if the longer wait would put a shoe over the bank", () => {
    const evidence = threePutts();
    const bank = { ...course, tiles: [...course.tiles] };
    bank.tiles[(pin.y - 2) * course.width + pin.x] = "water";
    const turns = routedOpeningShots(evidence, bank);
    expect(turns.some(turn => turn.pair?.end.some(p => p.markWait))).toBe(false);
    expect(turns.filter(turn => turn.pair?.start.some(p => p.marked))).toHaveLength(3);
  });

  it("plants both shoes, reaches the cup and lifts the ball only after a physical sink", () => {
    const shots = openingShots(visit);
    for (const [i, turn] of shots.entries()) {
      const frame = openingPlaybackFrame(visit, i, 1)!;
      const route = openingPairRoutes(frame, course, ground).get(turn.golferId)!;
      if (turn.shot.motion?.events.at(-1)?.kind !== "hole_out") {
        expect(route.stop?.kind).not.toBe("pickup");
        continue;
      }
      const stop = route.stop!;
      expect(stop.kind).toBe("pickup");
      const time = (u: number) => route.start + (route.end - route.start) * (stop.arrive + (stop.leave - stop.arrive) * u);
      for (const rotation of ISO_ROTATIONS) {
        const pose = (u: number, reduced = false) => openingGolferPose({ ...frame, transferProgress: time(u) },
          { ...ground, rotation }, "striker", reduced, 4, null, route);
        const cup = tileCenterIso(pin.x, pin.y, 0, rotation), bent = pose(.52);
        expect(bent.foot).toEqual(stop.point);
        expect(bent.gait).toBe(0);
        expect(bent.arms[0].hand.x).toBeCloseTo(cup.x);
        expect(bent.arms[0].hand.y + 4.8).toBeCloseTo(cup.y);
        expect(pose(.46).recoveredBall).toBe(false);
        expect(bent.recoveredBall).toBe(true);
        expect(pose(.85).arms[0].hand.y).toBeLessThan(bent.arms[0].hand.y);
        expect(pose(.99).recoveredBall).toBe(false);
        expect(pose(.52, true).recoveredBall).toBe(false);
        expect(pose(.52)).toEqual(bent);
      }
      for (const other of [{ ...frame, index: -1 }, { ...frame, shot: { ...turn.shot, motion: undefined } },
        { ...frame, shot: { ...turn.shot, penaltyStrokes: 1 } }]) {
        expect(openingPairRoutes(other, course, ground).get(turn.golferId)?.stop).toBeUndefined();
      }
      const blocked = { ...ground, walkable: (x: number, y: number) => x !== pin.x || y !== pin.y };
      expect(openingPairRoutes(frame, course, blocked).get(turn.golferId)?.stop).toBeUndefined();
    }
  });

  it("does not play the next drive or repeat a celebration on the shared exit", () => {
    const frame = { ...openingPlaybackFrame(visit, 0, 0)!, index: -1, progress: 1, transferProgress: .05 };
    for (const role of ["striker", "partner"] as const) {
      const pose = openingGolferPose(frame, ground, role, false, 4);
      expect(pose.bag).toBeTruthy();
      expect(pose.club).toBeNull();
      expect(pose.reaction).toBeNull();
    }
  });

  it("keeps a diagonal handoff clear of the new striker's torso in all four views", () => {
    const lie = { x: pin.x + .82, y: pin.y + .52 };
    const replay = { ...visit, group: [
      golfer("A", [{ x: pin.x - 1.44, y: pin.y - .24 }], [pin]), golfer("B", [lie], [pin]),
    ] };
    const frame = openingPlaybackFrame(replay, 2, 1)!;
    for (const rotation of ISO_ROTATIONS) {
      const view = { ...ground, rotation };
      const route = openingPairRoutes(frame, course, view).get("B");
      const actor = openingGolferPose(frame, view, "partner", false, 4, null, route);
      const ball = tileCenterIso(lie.x, lie.y, 0, rotation);
      expect(Math.abs(ball.x - actor.center.x)).toBeGreaterThan(8);
    }
  });

  it("exchanges the ball and marker under the same hand in every view", () => {
    const shots = openingShots(visit);
    const seen = new Set();
    for (const [i, shot] of shots.entries()) {
      const frame = openingPlaybackFrame(visit, i, 1)!;
      for (const [id, route] of openingPairRoutes(frame, course, ground)) {
        const stop = route.stop;
        if (!stop || stop.kind === "pickup") continue;
        seen.add(stop.kind);
        const role = id === shot.golferId ? "striker" : "partner";
        for (const rotation of ISO_ROTATIONS) {
          const pose = (u: number) => openingGolferPose({ ...frame, transferProgress: route.start + (route.end - route.start) *
            (stop.arrive + (stop.leave - stop.arrive) * u) }, { ...ground, rotation }, role, false, 4, null, route);
          const at = tileCenterIso(stop.target.x, stop.target.y, 0, rotation);
          for (const u of [.47, .53]) {
            const actor = pose(u);
            expect(actor.arms[0].hand.x).toBeCloseTo(at.x);
            expect(actor.arms[0].hand.y + 4.8).toBeCloseTo(at.y);
            expect(actor.marked).toBe(stop.kind === "mark" ? u > .5 : u < .5);
            expect(actor.recoveredBall).toBe(actor.marked);
          }
        }
      }
    }
    expect(seen).toEqual(new Set(["mark", "replace"]));
  });

  it("trades a gesture and nod without moving feet or looping after departure", () => {
    const end = openingPlaybackFrame(visit, openingShots(visit).length, 0)!;
    const routes = openingPairRoutes(end, course, ground);
    const pose = (farewell: number, role: "striker" | "partner", reduced = false) =>
      openingGolferPose({ ...end, farewell }, ground, role, reduced, 4, null,
        routes.get(role === "striker" ? end.golferId : end.partner!.golferId));
    expect(pose(.22, "striker").arms[1].hand).not.toEqual(pose(0, "striker").arms[1].hand);
    expect(pose(.345, "partner").head).not.toEqual(pose(0, "partner").head);
    for (const role of ["striker", "partner"] as const) {
      expect(pose(.5, role).bag!.base.y).toBeGreaterThan(pose(0, role).bag!.base.y + 2);
      expect(pose(1, role).bag).toEqual(pose(0, role).bag);
    }
    expect(pose(.62, "partner").foot).toEqual(pose(0, "partner").foot);
    expect(pose(.4, "partner", true)).toEqual(pose(0, "partner", true));
    expect(pose(1, "striker")).toEqual(pose(0, "striker"));
  });

  function closeChip() {
    const at = (x: number, y: number) => ({ x: pin.x + x, y: pin.y + y });
    const evidence = { ...visit, group: [
      golfer("A", [at(.204596, -.624322), at(.421515, .204321)], [at(.006864, .009812), pin]),
      golfer("B", [at(.005858, .004607)], [pin]),
    ] };
    evidence.group[0].shots[1].landing = at(.404, .061);
    return evidence;
  }

  it("keeps the bag pocket clear of the other ball when bending to mark", () => {
    const frame = openingPlaybackFrame(closeChip(), 2, 1)!;
    const trip = openingPairRoutes(frame, course, ground).get("B")!;
    const stop = trip.stop!;
    const transferProgress = trip.start + (trip.end - trip.start) * (stop.arrive + stop.leave) / 2;
    for (const rotation of ISO_ROTATIONS) {
      const view = { ...ground, rotation };
      const pose = openingGolferPose({ ...frame, transferProgress }, view, "partner", false, 4, null, trip);
      expect(pose.foot).toEqual(stop.point);
      const { base, rim } = pose.bag!;
      // A ball already clear of the bag keeps the same ordinary carry.
      const clear = { ...frame.shot, rest: { x: pin.x + 1, y: pin.y + 1 } };
      const normal = openingGolferPose({ ...frame, shot: clear, transferProgress }, view, "partner", false, 4, null, trip);
      expect(normal.bag!.base).not.toEqual(base);
      expect(normal.foot).toEqual(pose.foot);
      expect(normal.arms).toEqual(pose.arms);
      expect(normal.marked).toBe(pose.marked);
      const ball = tileCenterIso(frame.shot.rest.x, frame.shot.rest.y, 0, rotation);
      // The widest part of the bag is the pocket just above its heel.
      const x = base.x + .36 * (rim.x - base.x);
      const y = base.y + .36 * (rim.y + 2 - base.y);
      expect(Math.hypot(x - ball.x, y - (ball.y - 4))).toBeGreaterThan(5);
    }
  });

  it("reads from the side when both walkers would round the coin together", () => {
    const evidence = closeChip();
    const frame = openingPlaybackFrame(evidence, 2, 1)!;
    const trips = openingPairRoutes(frame, course, ground);
    const a = trips.get("A")!, b = trips.get("B")!;
    expect(b.stop?.kind).toBe("mark");
    expect(a.passing?.readingLine).toBe(true);
    expect(a.start).toBeGreaterThan(b.start);
    expect((1 - a.end) * pairWalkingMs(trips) / .8).toBeGreaterThanOrEqual(749);
    expect(a.passing!.exit.legs.at(-1)!.from).toEqual(a.route!.legs.at(-1)!.from);
    expect(a.to).toEqual(stationFeet(frame.pair!.end, pin, ground, course)[0]);
    // Block only the read. The ordinary path must still work without
    // retiming either the transfer or the marking hand.
    const bank = { ...course, tiles: [...course.tiles] };
    bank.tiles[pin.y * bank.width + pin.x + 2] = "water";
    const normal = openingPairRoutes(frame, bank, { ...ground, walkable: walkPathAuthority(bank).isWalkable });
    expect(normal.get("A")!.passing).toBeUndefined();
    expect(normal.get("B")).toEqual(b);
    expect(pairWalkingMs(normal)).toBe(pairWalkingMs(trips));
    const next = openingPlaybackFrame(evidence, 3, 0)!;
    expect(openingPairRoutes(next, course, ground).get("B")!.from).toEqual(b.to);
    for (let tick = 0; tick <= 80; tick++) {
      const turn = { ...frame, transferProgress: .2 + tick / 100 };
      const p = openingGolferPose(turn, ground, "striker", false, 0, null, a).foot;
      const q = openingGolferPose(turn, ground, "partner", false, 0, null, b).foot;
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(.78);
    }
  });

  function lastExchange() {
    // Two short leaves at the lip put the returning marker owner directly
    // between the first finisher and the usual waiting spot.
    const tap = { x: pin.x + .00686, y: pin.y + .00981 };
    const leave = { x: pin.x + .00586, y: pin.y + .00461 };
    return { ...visit, group: [
      golfer("A", [{ x: pin.x + .4215, y: pin.y + .2043 }], [tap, pin]),
      golfer("B", [leave], [pin]),
    ] };
  }

  it("steps back after pickup without moving the hand contacts, marker or next address", () => {
    const evidence = lastExchange(), saved = structuredClone(evidence);
    const turns = routedOpeningShots(evidence, course);
    const frame = projectOpeningTurn(evidence, turns, 3, 1)!;
    const trips = openingPairRoutes(frame, course, ground);
    const a = trips.get("A")!, b = trips.get("B")!;
    const original = openingPairRoutes(openingPlaybackFrame(evidence, 3, 1)!, course, ground);
    const before = original.get("A")!;
    expect(a.stop?.kind).toBe("pickup");
    expect(b.stop?.kind).toBe("replace");
    expect(b).toEqual(original.get("B"));
    expect(a.stop?.point).toEqual(before.stop?.point);
    expect(pairWalkingMs(trips)).toBe(pairWalkingMs(original));
    expect(turns[3].pairWalkMs).toBe(pairWalkingMs(original));
    for (const key of ["arrive", "leave"] as const) {
      expect(a.start + (a.end - a.start) * a.stop![key])
        .toBeCloseTo(before.start + (before.end - before.start) * before.stop![key], 10);
    }
    let gap = Infinity, cup = Infinity;
    for (let i = 0; i <= 160; i++) {
      const step = { ...frame, transferProgress: i / 160 };
      const p = openingGolferPose(step, ground, "striker", false, 4, null, a).foot;
      const q = openingGolferPose(step, ground, "partner", false, 4, null, b).foot;
      gap = Math.min(gap, Math.hypot(p.x - q.x, p.y - q.y));
      cup = Math.min(cup, Math.hypot(p.x - pin.x, p.y - pin.y));
    }
    expect(gap).toBeGreaterThan(.78);
    expect(cup).toBeGreaterThan(.32);
    expect(evidence).toEqual(saved);
  });

  it("keeps the waiting spot on a seek, rotation and departure without crossing a blocked bank", () => {
    const evidence = lastExchange();
    const turns = routedOpeningShots(evidence, course);
    const last = projectOpeningTurn(evidence, turns, 4, 0)!;
    const retreat = turns[3].pair!.end[0].retreat;
    expect(retreat).toBeDefined();
    for (const rotation of ISO_ROTATIONS) {
      const view = { ...ground, rotation };
      const paths = openingPairRoutes(last, course, view);
      expect(paths.get("A")).toMatchObject({ from: retreat, to: retreat, route: null });
      expect(stationFeet(last.pair!.end, pin, view, course)[0]).toEqual(retreat);
      expect(pairWalkingMs(paths)).toBe(turns[4].pairWalkMs);
    }
    const blocked = { ...course, tiles: course.tiles.slice() };
    blocked.tiles[pin.y * blocked.width + pin.x - 2] = "water";
    const rerouted = routedOpeningShots(evidence, blocked);
    expect(rerouted[3].pair!.end[0].retreat).toBeUndefined();
    expect(rerouted[4].pair!.end[0].retreat).toBeUndefined();
    expect(routedOpeningShots(evidence, course, .9)[4].pair!.end[0].retreat).toEqual(retreat);
  });

  it("keeps the returning marker owner out of the pickup lane", () => {
    const start = { x: pin.x - 1.53, y: pin.y + .15 }, wait = { x: pin.x - .62, y: pin.y + .06 };
    const evidence = { ...visit, group: [golfer("A", [start], [pin]), golfer("B", [wait], [pin])] };
    const frame = openingPlaybackFrame(evidence, 2, 1)!;
    const routes = openingPairRoutes(frame, course, ground);
    expect(routes.get("B")?.stop?.kind).toBe("replace");
    let nearest = Infinity, gap = Infinity;
    for (let i = 0; i <= 100; i++) {
      const f = { ...frame, transferProgress: i / 100 };
      const a = openingGolferPose(f, ground, "striker", false, 4, null, routes.get("A")).foot;
      const b = openingGolferPose(f, ground, "partner", false, 4, null, routes.get("B")).foot;
      const x = Math.abs(a.x - b.x), y = Math.abs(a.y - b.y);
      expect(Math.hypot(b.x - wait.x, b.y - wait.y)).toBeGreaterThan(.22);
      nearest = Math.min(nearest, Math.hypot(x, y));
      if ((x + y) * 16 < 32) gap = Math.min(gap, Math.abs(x - y) * 32);
    }
    expect(nearest).toBeGreaterThan(.7);
    expect(gap).toBeGreaterThan(14);
  });
});
