import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course, Terrain } from "../models/types";
import { advanceGolfer } from "./golfer";
import { stageGroupTurns } from "./groupTurns";
import { affectedItineraries } from "./objectEdits";
import { acquireFocusedShot, focusedShotMatches, projectFocusedShot, retainFocusedShotAfterReconcile, restoreFocusedShot, snapshotFocusedShot } from "./focusedShot";
import { advanceShotPacingCursor } from "./shotPacing";
import { createLiveState, liveRenderData, reconcileGolfers, spawnGolfer } from "./simulation";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";
import type { Golfer } from "./types";

function fixture() {
  const width = 64, height = 48, tiles: Terrain[] = Array(width * height).fill("fairway");
  const holes = [7, 15, 32, 40].map((y, i) => {
    const tee = { x: 4, y }, green = { x: 52, y };
    tiles[y * width + tee.x] = "tee";
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) tiles[(y + dy) * width + green.x + dx] = "green";
    return { id: `hole-${i}`, tee, green, parMode: "AUTO" as const };
  });
  const layouts = ["north", "south"].map((id, i) => ({ id, name: id, draftHoleIds: holes.slice(i * 2, i * 2 + 2).map(h => h.id),
    publishedHoleIds: holes.slice(i * 2, i * 2 + 2).map(h => h.id), roundLength: 9 as const, state: "open" as const, greenFee: 40, legacyPartial: true }));
  const course: Course = { width, height, name: "Selective planning", tiles, elevations: Array(width * height).fill(0), holes, layouts,
    activeCourseId: "north", obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 40, condition: .8 };
  const world = { ...DEFAULT_WORLD, runSeed: 1708 };
  const live = createLiveState(course, world, 0);
  live.arrivals = [];
  for (const courseId of ["north", "south"]) {
    const party = ["casual", "lowHandicap"].map(archetype => spawnGolfer(live, course,
      { atMinute: 0, archetype: archetype as "casual" | "lowHandicap", courseId, groupId: courseId }));
    stageGroupTurns(party);
    live.golfers.push(...party);
  }
  for (const g of live.golfers) {
    let steps = 0;
    while (g.scoredHoles < 1 && steps++ < 10000) advanceGolfer(g, .05, course.condition);
    expect(g.scoredHoles).toBe(1);
  }
  const watched = live.golfers[2];
  let steps = 0;
  while (!watched.segments[watched.segIndex]?.motion && steps++ < 10000) advanceGolfer(watched, .025, course.condition);
  const owner = acquireFocusedShot(live, world, watched.id)!;
  expect(owner).not.toBeNull();
  for (let i = 0; i < 10; i++) owner.cursor = advanceShotPacingCursor(owner.plan, owner.cursor, 100)!;
  return { course, world, live, owner, watched };
}

function scored(g: Golfer) {
  const ids = new Set(g.holePlans!.slice(0, g.scoredHoles).map(plan => plan.holeId));
  return JSON.stringify({ score: g.scoreToPar, strokes: g.strokes, par: g.holePar.slice(0, g.scoredHoles),
    scores: g.holeStrokes.slice(0, g.scoredHoles), plans: g.holePlans!.slice(0, g.scoredHoles),
    reactions: g.holeReactions!.slice(0, g.scoredHoles), outcomes: g.shotOutcomes!.filter(s => ids.has(s.holeId)) });
}

function assertTurns(party: Golfer[]) {
  const turns = party.flatMap(g => {
    let elapsed = 0;
    return g.segments.slice(g.segIndex).flatMap(s => {
      const start = elapsed;
      elapsed += s.dur;
      return s.motion ? [{ start, end: elapsed, hole: s.holeIndex }] : [];
    });
  }).sort((a, b) => a.start - b.start);
  for (let i = 1; i < turns.length; i++) if (turns[i].hole === turns[i - 1].hole) {
    expect(turns[i].start).toBeGreaterThanOrEqual(turns[i - 1].end - 1e-6);
  }
}

describe("selective object edit reconciliation", () => {
  it("replans one full party deterministically, keeping the other party and watched flight byte-for-byte", () => {
    const run = () => {
      const { course, world, live, owner, watched } = fixture();
      const north = live.golfers.slice(0, 2), south = live.golfers.slice(2);
      const history = live.golfers.map(scored);
      const retained = south.map(g => ({ segments: g.segments, bytes: JSON.stringify(g) }));
      const upcoming = north[0].segments.find((s, i) => i > north[0].segIndex && s.motion)!;
      const edited = { ...course, obstacles: [{ type: "tree" as const, ...upcoming.to }] };
      const affected = affectedItineraries(course, edited, live.golfers)!;
      expect(affected).toEqual(new Set(north.map(g => g.id)));
      live.walkCache.set("obsolete", []);
      reconcileGolfers(live, edited, "geometry", affected);
      expect(live.walkCache.has("obsolete")).toBe(false);
      expect(live.reconcileEpoch).toBe(1);
      for (const [i, g] of south.entries()) {
        expect(g.segments).toBe(retained[i].segments);
        expect(JSON.stringify(g)).toBe(retained[i].bytes);
      }
      expect(live.golfers.map(scored)).toEqual(history);
      assertTurns(north);
      expect(focusedShotMatches(owner, live, world, watched.id)).toBe(false);
      const retainedOwner = retainFocusedShotAfterReconcile(owner, live, world)!;
      expect(retainedOwner).not.toBeNull();
      expect(retainedOwner.segment).toBe(owner.segment);
      expect(retainedOwner.motion).toBe(owner.motion);
      expect(retainedOwner.cursor.elapsedMs).toBe(owner.cursor.elapsedMs);
      expect(focusedShotMatches(retainedOwner, live, world, watched.id)).toBe(true);
      const before = liveRenderData(live, [], edited), after = liveRenderData(live, [], edited);
      projectFocusedShot(owner, before); projectFocusedShot(retainedOwner, after);
      expect(after.find(g => g.id === watched.id)).toEqual(before.find(g => g.id === watched.id));
      const saved = snapshotLiveSimulation({ state: live, pendingCash: 0, speed: "paused", selectedGolferId: watched.id, focusedShot: snapshotFocusedShot(retainedOwner) });
      const restored = restoreLiveSimulation(JSON.parse(JSON.stringify(saved)))!;
      expect(restored).not.toBeNull();
      expect(restoreFocusedShot(restored.focusedShot, restored.state, world)!.cursor).toEqual(retainedOwner.cursor);
      for (const g of north) {
        let steps = 0;
        while (!g.finished && steps++ < 10000) advanceGolfer(g, .5, edited.condition);
        expect(g.finished).toBe(true);
        expect(g.strokes).toBe(g.holeStrokes.reduce((a, b) => a + b, 0));
      }
      return north;
    };
    expect(run()).toEqual(run());
  });

  it.each(["terrain", "pin"] as const)("keeps full invalidation for a %s edit", kind => {
    const { course, world, live, owner } = fixture();
    const original = live.golfers.map(g => g.segments), history = live.golfers.map(scored);
    const edited = kind === "pin" ? { ...course, activePinRotation: "B" as const } : { ...course, tiles: [...course.tiles] };
    expect(affectedItineraries(course, edited, live.golfers)).toBeNull();
    reconcileGolfers(live, edited, kind === "pin" ? "daily-pin" : "geometry", kind === "pin" ? new Set([live.golfers[0].id]) : undefined);
    live.golfers.forEach((g, i) => expect(g.segments).not.toBe(original[i]));
    expect(live.golfers.map(scored)).toEqual(history);
    expect(retainFocusedShotAfterReconcile(owner, live, world)).toBeNull();
    assertTurns(live.golfers.slice(0, 2)); assertTurns(live.golfers.slice(2));
  });

  it("expands a caller's partial selection to the party and leaves an empty selection alone", () => {
    const { course, live } = fixture();
    const original = live.golfers.map(g => g.segments);
    reconcileGolfers(live, course, "geometry", new Set());
    expect(live.reconcileEpoch).toBe(0);
    reconcileGolfers(live, course, "geometry", new Set([live.golfers[0].id]));
    expect(live.golfers[0].segments).not.toBe(original[0]);
    expect(live.golfers[1].segments).not.toBe(original[1]);
    expect(live.golfers[2].segments).toBe(original[2]);
    expect(live.golfers[3].segments).toBe(original[3]);
    assertTurns(live.golfers.slice(0, 2));
  });
});
