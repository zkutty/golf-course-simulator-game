import { describe, expect, it } from "vitest";
import type { PlayerPlayableRound, PlayerShotTrace } from "../../game/models/playerProTypes";
import { createRetainedShotMotion } from "../../game/rules/shotMotion";
import { ISO_ROTATIONS, worldToIso } from "../../game/render/iso";
import { createControlledRoundSnapshotV2 } from "../../game/rules/roundSnapshot";
import { practiceWatcher, practiceWatcherExit } from "./practiceWatcher";
import { playerStrokeTimeline } from "../../game/playerPro/shotPlayback";

const pin = { x: 64, y: 74 };
function trace(id: string, from: { x: number; y: number }, rest: { x: number; y: number }, holed = false): PlayerShotTrace {
  const at = (point: typeof pin) => ({ point, heightYards: 5 });
  const motion = createRetainedShotMotion({
    identity: { shotId: id, holeId: "h1", shotNumber: 1, seed: 1, club: "Putter", style: "putt", modelVersion: "club_styles_v1" },
    yardsPerTile: 10, from: at(from), landing: at(from), physicalRest: at(rest), flight: null,
    rollPath: [at(from), at(rest)], holed,
  })!;
  return { id, holeId: "h1", shotNumber: 1, club: "Putter", from, rest, holed,
    sharedOutcome: { motion } } as unknown as PlayerShotTrace;
}

function fixture(): PlayerPlayableRound {
  const shot = trace("human-shot", { x: 62.065, y: 74.288 }, { x: 63.87, y: 74.04 });
  shot.greenPutting = { strokes: [trace("tap-in", shot.rest, pin, true).sharedOutcome!.motion!] } as PlayerShotTrace["greenPutting"];
  return {
    id: "practice-heron", kind: "exhibition", phase: "flight", currentHoleIndex: 0,
    pendingShot: shot, shots: [], ball: { x: 69.135, y: 74.967 },
    scorecard: [{ holeId: "h1", complete: false }], opponent: { id: "morgan", name: "Morgan" },
    practicePartner: { version: 1, status: "holed", shots: [trace("partner-shot-h1-1", { x: 65, y: 73 }, pin, true)] },
    course: { width: 100, height: 100, yardsPerTile: 10,
      tiles: Array(10_000).fill("green"), elevations: Array(10_000).fill(2), obstacles: [],
      holes: [{ id: "h1", pin, tee: { x: 10, y: 10 } }] },
  } as unknown as PlayerPlayableRound;
}

describe("practiceWatcher", () => {
  it("keeps Morgan beside Heron's cup through lag and tap-in at every rotation, clear of the approach walk", () => {
    const round = fixture();
    const routes = [{ points: [{ x: 69.135, y: 74.967 }, { x: 62.065, y: 74.288 }] },
      { points: [{ x: 62.065, y: 74.288 }, { x: 63.87, y: 74.04 }, pin] }];
    const watcher = practiceWatcher(round, 0, routes);
    expect(watcher).not.toBeNull();
    expect(watcher!.partner).toBe(true);
    expect(watcher!.elevation).toBe(2);
    expect(Math.hypot(watcher!.point.x - pin.x, watcher!.point.y - pin.y)).toBeGreaterThanOrEqual(1.2);
    expect(Math.hypot(watcher!.point.x - pin.x, watcher!.point.y - pin.y)).toBeLessThanOrEqual(2.11);
    for (const rotation of ISO_ROTATIONS) {
      expect(practiceWatcher(round, rotation, routes)).toBe(watcher);
      const screen = worldToIso(watcher!.point.x + .5, watcher!.point.y + .5, watcher!.elevation, rotation);
      for (const point of [pin, round.pendingShot!.from, round.pendingShot!.rest]) {
        const target = worldToIso(point.x + .5, point.y + .5, 2, rotation);
        expect(Math.abs(screen.x - target.x) > 20 || Math.abs(screen.y - target.y) > 38).toBe(true);
      }
    }
    expect(practiceWatcher({ ...round, shotPresentation: { version: 1, shotId: round.pendingShot!.id, progress: .9 } },
      270, routes.map(route => ({ points: route.points })))).toBe(watcher);
    expect(round.practicePartner!.shots).toHaveLength(1);
    expect(round.shots).toHaveLength(0);
  });

  it("uses the inactive human's retained ball while the partner putts", () => {
    const round = fixture();
    round.pendingShot = { ...trace("partner-shot-h1-2", round.pendingShot!.from, round.pendingShot!.rest),
      greenPutting: round.pendingShot!.greenPutting };
    round.practicePartner = { version: 1, status: "playing", shots: [] };
    round.ball = { x: 64.3, y: 72.9 };
    round.shots = [trace("human-completed", { x: 67, y: 70 }, round.ball)];
    const watcher = practiceWatcher(round, 0);
    expect(watcher).not.toBeNull();
    expect(watcher!.partner).toBe(false);
    expect(Math.hypot(watcher!.point.x - round.ball.x, watcher!.point.y - round.ball.y)).toBeLessThanOrEqual(2.11);
  });

  it("shows a nearby waiting partner without using a pending future hole-out as their status", () => {
    const round = fixture();
    round.practicePartner = { version: 1, status: "waiting", shots: [trace("partner-shot-h1-1", pin, { x: 64.3, y: 72.9 })] };
    expect(practiceWatcher(round, 0)?.partner).toBe(true);
    const noPastShot = { ...round, practicePartner: { ...round.practicePartner, shots: [] } };
    expect(practiceWatcher(noPastShot, 0)).toBeNull();
    const distant = { ...round, practicePartner: { ...round.practicePartner,
      shots: [trace("partner-shot-h1-1", pin, { x: 10, y: 10 })] } };
    expect(practiceWatcher(distant, 0)).toBeNull();
  });

  it("fails closed on picked-up, missing, inconsistent, wrong-hole or invalid retained histories", () => {
    const mutations: ((round: PlayerPlayableRound) => void)[] = [
      round => { round.practicePartner!.status = "picked_up"; },
      round => { round.practicePartner!.shots = []; },
      round => { round.practicePartner!.status = "waiting"; },
      round => { round.practicePartner!.shots[0].holeId = "old-hole"; },
      round => { round.practicePartner!.shots[0].sharedOutcome = undefined; },
      round => { round.practicePartner!.shots[0] = trace("partner-shot-h1-1", pin, { x: 20, y: 20 }, true); },
      round => { round.practicePartner!.shots[0].greenPutting = { strokes: [{ version: 2 }] } as unknown as PlayerShotTrace["greenPutting"]; },
      round => { round.pendingShot!.id = "partner-shot-h1-2"; },
    ];
    for (const change of mutations) {
      const round = fixture(); change(round);
      expect(practiceWatcher(round, 0)).toBeNull();
    }
  });

  it.each(["water", "wetland", "sand", "deep_rough", "out_of_play", "out_of_bounds"])("never steps across surrounding %s to a clear island", terrain => {
    const round = fixture();
    round.course.tiles.fill(terrain);
    round.course.tiles[74 * 100 + 64] = "green";
    for (const x of [62, 66]) round.course.tiles[74 * 100 + x] = "green";
    expect(practiceWatcher(round, 0)).toBeNull();
  });

  it("never crosses trees or cliffs, even if their far side is legal", () => {
    const trees = fixture();
    trees.course.obstacles = Array.from({ length: 16 }, (_, i) => ({
      x: pin.x + Math.cos(i * Math.PI / 8) * .8, y: pin.y + Math.sin(i * Math.PI / 8) * .8, type: "tree",
    }));
    expect(practiceWatcher(trees, 0)).toBeNull();
    const cliff = fixture();
    cliff.course.elevations.fill(20);
    cliff.course.elevations[74 * 100 + 64] = 2;
    expect(practiceWatcher(cliff, 0)).toBeNull();
  });

  it("honors frozen boundary/penalty masks even when the visible terrain is grass", () => {
    const round = fixture();
    const inBounds = Array(10_000).fill(false); inBounds[74 * 100 + 64] = true;
    const rules = createControlledRoundSnapshotV2({ width: 100, height: 100, inBounds,
      penaltyMask: Array(10_000).fill(false), holeClassifications: [] });
    expect(rules.ok).toBe(true);
    if (rules.ok) round.rulesSnapshot = rules.value;
    expect(practiceWatcher(round, 0)).toBeNull();
  });

  it("rechecks changed route identities, rejects corrupt routes, and never invents a fallback", () => {
    const round = fixture();
    const first = practiceWatcher(round, 0)!;
    expect(first).not.toBeNull();
    const blocked = [{ points: [first.point] }];
    const second = practiceWatcher(round, 0, blocked);
    expect(second?.point).not.toEqual(first.point);
    expect(practiceWatcher(round, 0, [{ points: [{ x: NaN, y: 1 }] }])).toBeNull();
    const covering = Array.from({ length: 13 }, (_, i) => ({ points: [
      { x: pin.x - 3, y: pin.y - 3 + i * .5 }, { x: pin.x + 3, y: pin.y - 3 + i * .5 },
    ] }));
    expect(practiceWatcher(round, 0, covering)).toBeNull();
    expect(practiceWatcher(round, 0)).toEqual(first);
  });
});

function exitFixture() {
  const round = fixture();
  const from = { x: 69.13537, y: 74.966917 }, lie = { x: 62.065247, y: 74.288299 };
  const near = { x: 64.1072301858008, y: 74.05170729204302 };
  const approach = trace("human-shot", from, lie);
  approach.club = "7 Iron";
  approach.carryYards = 0;
  approach.sharedOutcome!.motion!.identity.club = "7 Iron";
  approach.greenPutting = { strokes: [trace("lag", lie, near).sharedOutcome!.motion!,
    trace("tap", near, pin, true).sharedOutcome!.motion!] } as PlayerShotTrace["greenPutting"];
  round.pendingShot = approach;
  round.ball = from;
  round.practicePartner!.shots = [trace("partner-shot-h1-1", { x: 63.89722987381998, y: 74.01202136857704 }, pin, true)];
  return { round, timeline: playerStrokeTimeline(approach, round.course) };
}

describe("practiceWatcherExit", () => {
  it.each(ISO_ROTATIONS)("walks from the retained Heron tap stance to the actual watcher at rotation %i", rotation => {
    const { round, timeline } = exitFixture();
    const watcher = practiceWatcher(round, rotation, timeline.routes)!;
    const startMs = timeline.elapsedAt(timeline.spans[1].start);
    const origin = round.practicePartner!.shots[0].sharedOutcome!.motion!.from.point;
    const walkMs = Math.round(Math.max(650, Math.hypot(origin.x - watcher.point.x, origin.y - watcher.point.y) * 10 * 85));
    const sample = (elapsed: number) => practiceWatcherExit(round, rotation, timeline, timeline.progressAt(elapsed));
    const start = sample(startMs)!;
    expect(start).not.toBeNull();
    expect(start.point).toEqual(round.practicePartner!.shots[0].sharedOutcome!.motion!.from.point);
    expect(start).toMatchObject({ walking: false, distance: 0, partner: true, elevation: 2 });
    expect(sample(0)!.point).toEqual(start.point);
    const middle = sample(startMs + walkMs / 2)!;
    expect(middle.walking).toBe(true);
    expect(middle.distance).toBeCloseTo(middle.remaining);
    expect(Math.hypot(middle.direction.x, middle.direction.y)).toBeCloseTo(1);
    const end = sample(startMs + walkMs)!;
    expect(end.point).toEqual(watcher.point);
    expect(end).toMatchObject({ walking: false, remaining: 0 });
    for (const progress of [timeline.spans[1].contact, timeline.spans[2].start, timeline.spans[2].contact, 1]) {
      expect(practiceWatcherExit(round, rotation, timeline, progress)!.point).toEqual(watcher.point);
    }
    let previous = start;
    for (let i = 1; i <= 120; i++) {
      const pose = sample(startMs + walkMs * i / 120)!;
      expect(pose.elevation).toBe(2);
      expect(Math.hypot(pose.point.x - previous.point.x, pose.point.y - previous.point.y)).toBeLessThan(.03);
      expect(pose.distance).toBeGreaterThanOrEqual(previous.distance);
      previous = pose;
    }
  });

  it("restores the same pose from the saved cursor with a fresh round and timeline", () => {
    const { round, timeline } = exitFixture();
    const before = JSON.stringify(round);
    const progress = timeline.progressAt(timeline.elapsedAt(timeline.spans[1].start) + 1300);
    const expected = practiceWatcherExit(round, 0, timeline, progress);
    expect(expected?.walking).toBe(true);
    const saved = JSON.parse(JSON.stringify({ ...round, shotPresentation: { version: 1, shotId: round.pendingShot!.id, progress } }));
    const restoredTimeline = playerStrokeTimeline(saved.pendingShot, saved.course);
    expect(practiceWatcherExit(saved, 0, restoredTimeline, saved.shotPresentation.progress)).toEqual(expected);
    expect(practiceWatcherExit(round, 0, timeline, progress)).toEqual(expected);
    expect(JSON.stringify(round)).toBe(before);
  });

  it("clears the moving incoming golfer and its retained ball throughout the entire arrival in all four views", () => {
    const { round, timeline } = exitFixture();
    const route = timeline.routes[1]!;
    expect(route.points).toHaveLength(2);
    const startMs = timeline.elapsedAt(timeline.spans[1].start);
    const arrivalMs = Math.round(Math.max(650, Math.min(4000, route.distance * 10 * 85)));
    const ball = timeline.strokes[1]!.from.point;
    for (let i = 0; i <= 240; i++) {
      const t = i / 240, smooth = t * t * (3 - 2 * t);
      const actor = { x: route.points[0].x + (route.points[1].x - route.points[0].x) * smooth,
        y: route.points[0].y + (route.points[1].y - route.points[0].y) * smooth };
      const pose = practiceWatcherExit(round, 0, timeline, timeline.progressAt(startMs + arrivalMs * t))!;
      expect(pose).not.toBeNull();
      for (const rotation of ISO_ROTATIONS) {
        const screen = worldToIso(pose.point.x + .5, pose.point.y + .5, pose.elevation, rotation);
        const playing = worldToIso(actor.x + .5, actor.y + .5, 2, rotation);
        const retainedBall = worldToIso(ball.x + .5, ball.y + .5, 2, rotation);
        expect(Math.abs(screen.x - playing.x) > 30 || Math.abs(screen.y - playing.y) > 42).toBe(true);
        expect(Math.abs(screen.x - retainedBall.x) > 20 || Math.abs(screen.y - retainedBall.y) > 38).toBe(true);
      }
    }
    expect(practiceWatcherExit(round, 0, timeline, timeline.spans[1].start)!.point)
      .toEqual(round.practicePartner!.shots[0].from);
  });

  it("supports the actual inactive human identity while the partner arrives", () => {
    const { round } = exitFixture();
    const prior = round.practicePartner!.shots[0];
    round.shots = [prior];
    round.practicePartner = { version: 1, status: "playing", shots: [] };
    round.scorecard[0].complete = true;
    round.pendingShot!.id = "partner-shot-current";
    round.pendingShot!.sharedOutcome!.motion!.identity.shotId = round.pendingShot!.id;
    const timeline = playerStrokeTimeline(round.pendingShot!, round.course);
    expect(practiceWatcherExit(round, 0, timeline, 0)).toMatchObject({ partner: false, point: prior.from, walking: false });
  });

  it("rejects occupied departure stances and cannot squeeze its trip into an incoming tap-in walk", () => {
    for (const occupiedBy of ["golfer", "ball", "timing"]) {
      const { round } = exitFixture();
      const stance = round.practicePartner!.shots[0].from;
      const from = occupiedBy === "golfer" ? stance : { x: 62.2, y: 74.3 };
      const lie = occupiedBy === "ball" ? stance : { x: 62.065247, y: 74.288299 };
      const approach = trace("human-shot", from, lie);
      approach.club = "7 Iron";
      approach.carryYards = 0;
      approach.sharedOutcome!.motion!.identity.club = "7 Iron";
      approach.greenPutting = { strokes: [trace("tap", lie, pin, true).sharedOutcome!.motion!] } as PlayerShotTrace["greenPutting"];
      round.pendingShot = approach;
      const timeline = playerStrokeTimeline(approach, round.course);
      expect(practiceWatcher(round, 0, timeline.routes)).not.toBeNull();
      for (const progress of [0, .5, .8, 1]) expect(practiceWatcherExit(round, 0, timeline, progress)).toBeNull();
    }
  });

  it("honors the authoritative penalty mask along the whole departing corridor", () => {
    const { round } = exitFixture();
    const penaltyMask = Array(10_000).fill(false);
    penaltyMask[73 * 100 + 63] = true;
    const rules = createControlledRoundSnapshotV2({ width: 100, height: 100,
      inBounds: Array(10_000).fill(true), penaltyMask, holeClassifications: [] });
    expect(rules.ok).toBe(true);
    if (rules.ok) round.rulesSnapshot = rules.value;
    const timeline = playerStrokeTimeline(round.pendingShot!, round.course);
    expect(practiceWatcherExit(round, 0, timeline, 0)).toBeNull();
    expect(practiceWatcherExit(round, 0, timeline, .7)).toBeNull();
  });

  it("rejects corrupt route distances and mismatched retained endpoints without unbounded sampling", () => {
    for (const corrupt of ["distance", "endpoint"]) {
      const { round, timeline } = exitFixture();
      const route = timeline.routes[1]!;
      if (corrupt === "distance") route.distance = 1e100;
      else route.points[0] = { x: 66, y: 76 };
      expect(practiceWatcherExit(round, 0, timeline, 0)).toBeNull();
      expect(practiceWatcherExit(round, 0, timeline, .8)).toBeNull();
    }
  });

  it("returns null throughout unsupported, reduced, corrupt or unsafe exits for a static watcher fallback", () => {
    const changes: ((round: PlayerPlayableRound) => void)[] = [
      round => { round.practicePartner = undefined; },
      round => { round.practicePartner!.status = "picked_up"; },
      round => { round.practicePartner!.shots = []; },
      round => { round.practicePartner!.shots[0].sharedOutcome!.motion!.identity.club = "7 Iron"; },
      round => { round.practicePartner!.shots[0] = trace("partner-shot-h1-1", { x: 70, y: 70 }, pin, true); },
      round => { round.pendingShot!.club = "Putter"; },
      round => { round.course.obstacles.push({ type: "tree", x: 64, y: 73.3 } as never); },
      round => { round.course.tiles[73 * 100 + 63] = "water"; },
      round => { round.course.elevations[73 * 100 + 63] = 20; },
    ];
    for (const change of changes) {
      const { round } = exitFixture(); change(round);
      const timeline = playerStrokeTimeline(round.pendingShot!, round.course);
      for (const progress of [0, .4, .6, .9, 1]) expect(practiceWatcherExit(round, 0, timeline, progress)).toBeNull();
    }
    const { round, timeline } = exitFixture();
    expect(practiceWatcher(round, 0, timeline.routes)).not.toBeNull();
    expect(practiceWatcherExit(round, 0, timeline, .5, true)).toBeNull();
    for (const value of [NaN, Infinity, -.1, 1.1]) expect(practiceWatcherExit(round, 0, timeline, value)).toBeNull();
    expect(practiceWatcherExit(round, 0, playerStrokeTimeline(round.pendingShot!), .5)).toBeNull();
  });
});
