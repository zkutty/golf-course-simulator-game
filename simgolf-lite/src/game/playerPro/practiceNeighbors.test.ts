import { describe, expect, it } from "vitest";
import { DEFAULT_STATE } from "../gameState";
import { applyAction } from "../../core/reducer";
import type { PlayerPlayableRound } from "../models/playerProTypes";
import { advanceNeighbor, startNeighbors } from "./practiceNeighbors";
import { validNeighbor } from "./neighborCursor";
import { snapshotNeighbors } from "../../ui/playerPro/usePlayerShotPlayback";
import type { SavePayload } from "../../utils/save";

function threeHoles() {
  let state = structuredClone(DEFAULT_STATE);
  const { course } = state;
  course.tiles.fill("rough");
  course.elevations.fill(0);
  course.obstacles = [];
  course.buildings = [];
  for (const [i, y] of [20, 10, 30].entries()) {
    state = applyAction(state, { type: "PLACE_HOLE", holeIndex: i, tee: { x: 12, y }, green: { x: 31, y } });
  }
  const layout = state.course.layouts![0]!;
  layout.state = "open";
  layout.publishedHoleIds = state.course.holes.map(h => h.id!);
  const home = state.course.holes[0]!;
  const round = { id: "practice-neighbors", kind: "exhibition", opponent: { id: "other" },
    phase: "awaiting_shot", currentHoleIndex: 0, practicePartner: { version: 1, shots: [], status: "waiting" },
    course: { courseId: layout.id, holes: [{ ...home, pin: home.green }] } } as unknown as PlayerPlayableRound;
  return { course: state.course, round, layout };
}

describe("neighboring practice groups", () => {
  it("plays separate committed shots, scores once per golfer and brings in fresh groups", () => {
    const { course, round } = threeHoles();
    const original = JSON.stringify({ course, round });
    const groups = startNeighbors(course, round, 995463);
    expect(groups).toHaveLength(2);
    expect(new Set(groups.flatMap(g => g.plan.evidence.group.map(p => p.id))).size).toBe(4);
    expect(new Set(groups.map(g => g.cursor.holeId)).size).toBe(2);
    expect(advanceNeighbor(groups[0]!, 65)?.marker).toBeDefined();
    expect(advanceNeighbor(groups[1]!, 65)).toBeUndefined();
    const finishes = [];
    for (const group of groups) {
      const first = group.plan.evidence.id;
      const played = new Set<string>();
      let elapsed = 0;
      for (; elapsed < 150000; elapsed += 80) {
        const frame = advanceNeighbor(group, 80);
        if (!frame) continue;
        if (frame.scores) {
          expect(frame.marker.complete).toBe(true);
          expect(frame.scores.map(s => s.strokes)).toEqual(group.plan.evidence.group.map(g => g.strokes));
          expect(frame.scores.every(s => s.holed)).toBe(true);
          finishes.push(elapsed);
          break;
        }
        expect(frame.marker.shot.motion?.identity.holeId).toBe(group.cursor.holeId);
        if (frame.marker.progress === 1) played.add(frame.marker.golferId + '/' + frame.marker.shotId);
      }
      expect([...played]).toEqual(group.plan.shots.map(s => s.golferId + '/' + s.shotId));
      expect(group.plan.shots.some(s => s.shot.club === "Putter")).toBe(true);
      for (let i = 0; i < 60; i++) advanceNeighbor(group, 100);
      expect(group.cursor.visit).toBe(2);
      expect(group.plan.evidence.id).not.toBe(first);
    }
    expect(finishes).toHaveLength(2);
    expect(finishes[0]).not.toBe(finishes[1]);
    expect(JSON.stringify({ course, round })).toBe(original);
  });

  it("freezes independent clocks and restores both at the same lie without writing into a prior save", () => {
    const { course, round } = threeHoles();
    const groups = startNeighbors(course, round, 777);
    for (let i = 0; i < 220; i++) groups.forEach(g => advanceNeighbor(g, 55));
    const before = groups.map(g => advanceNeighbor(g, 0));
    const payload = { world: { playerPro: { activeRound: round } } } as unknown as SavePayload;
    const clock = { roundId: round.id, cursors: groups.map(g => g.cursor) };
    expect(snapshotNeighbors(payload, { ...clock, roundId: "stale" })).toBe(payload);
    const saved = snapshotNeighbors(payload, clock);
    const restored = JSON.parse(JSON.stringify(saved.world.playerPro!.activeRound!));
    const resumed = startNeighbors(course, restored, 777);
    expect(resumed.map(g => advanceNeighbor(g, 0))).toEqual(before);
    expect(groups.map(g => advanceNeighbor(g, 83))).toEqual(resumed.map(g => advanceNeighbor(g, 83)));
    expect(saved.world.playerPro!.activeRound!.neighbors).toEqual(restored.neighbors);
    expect(round.neighbors).toBeUndefined();
    expect(validNeighbor({ ...groups[0]!.cursor, phase: NaN })).toBeFalsy();
  });

  it("excludes closed, unpublished, duplicate and unplayable holes", () => {
    const { course, round, layout } = threeHoles();
    const start = () => startNeighbors(course, round, 7);
    expect(startNeighbors(course, { ...round, practicePartner: undefined }, 7)).toEqual([]);
    layout.state = "closed";
    expect(start()).toEqual([]);
    layout.state = "open";
    layout.publishedHoleIds = [course.holes[0]!.id!];
    expect(start()).toEqual([]);
    layout.publishedHoleIds = course.holes.map(h => h.id!);
    course.holes[1] = { ...course.holes[0]!, id: course.holes[1]!.id };
    course.holes[2]!.green = null;
    expect(start()).toEqual([]);
  });
});
