import { describe, expect, it } from "vitest";
import type { PlayerPlayableRound, PlayerShotTrace } from "../../game/models/playerProTypes";
import { createRetainedShotMotion } from "../../game/rules/shotMotion";
import { ISO_ROTATIONS, worldToIso } from "../../game/render/iso";
import { createControlledRoundSnapshotV2 } from "../../game/rules/roundSnapshot";
import { practiceWatcher } from "./practiceWatcher";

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
