import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import type { Course } from "../models/types";
import { advanceGolfer } from "./golfer";
import { restoreLiveSimulation, snapshotLiveSimulation } from "./persistence";
import { createLiveState, reconcileGolfers, stepLive } from "./simulation";

function fixture(tournament = false, runSeed = 0) {
  const width = 60, height = 24;
  const tiles: Course["tiles"] = Array(width * height).fill("fairway");
  const tee = { x: 4, y: 12 }, green = { x: 50, y: 12 };
  tiles[12 * width + 4] = "tee";
  for (let y = 10; y <= 14; y++) tiles.fill("green", y * width + 47, y * width + 54);
  const course: Course = {
    name: "Gimme", width, height, tiles, elevations: Array(width * height).fill(0),
    holes: [{ id: "gimme", tee, green, parMode: "MANUAL", parManual: 4 }],
    obstacles: [], buildings: [], yardsPerTile: 10, condition: .8, baseGreenFee: 65,
  };
  const state = createLiveState(course, { ...DEFAULT_WORLD, runSeed }, 0);
  state.arrivals = [{ atMinute: 0, archetype: "casual", groupId: "pair",
    tournament: tournament ? { eventId: "event", entrantId: "entrant", name: "Pat", skill: .5 } : undefined }];
  state.nextArrivalIdx = state.nextTeeFreeAt = 0;
  stepLive(state, course, .05);
  return { course, state, golfer: state.golfers[0] };
}

describe("public pickups in the scored itinerary", () => {
  it("retains a longer missed putt, walks to its rest, scores one more and restores without a replay", () => {
    const { course, state, golfer } = fixture();
    const owner = golfer.shotOutcomes!.at(-1)!;
    const putting = owner.greenPutting!;
    expect(putting.putts).toBe(2);
    expect(putting.strokes).toHaveLength(1);
    const lag = putting.strokes![0];
    expect(lag.events.at(-1)?.kind).toBe("rest");
    expect(putting.gimme?.from).toEqual(lag.physicalRest.point);
    const flights = golfer.segments.filter(s => s.kind === "flight");
    expect(flights.at(-1)?.motion).toEqual(lag);
    const expected = flights.length + 1 + golfer.shotOutcomes!.reduce((total, shot) => total + shot.penaltyStrokes, 0);
    expect(golfer.holeStrokes[0]).toBe(expected);
    expect(golfer.holeReactions![0]).toMatchObject({ actualScore: expected, gimme: true });
    const position = golfer.segments.indexOf(flights.at(-1)!);
    const retrieval = golfer.segments.slice(position + 1).filter(s => s.holeIndex === 0);
    expect(retrieval.every(s => s.kind === "walk")).toBe(true);
    expect(retrieval.at(-1)?.to).toEqual(putting.gimme!.from);
    expect(golfer.scoredHoles).toBe(0);
    const raw = snapshotLiveSimulation({ state, pendingCash: 0, speed: "1x", selectedGolferId: golfer.id });
    const saved = JSON.parse(JSON.stringify(raw));
    const restored = restoreLiveSimulation(saved)!.state;
    const player = restored.golfers[0];
    expect(player.segments).toEqual(golfer.segments);
    advanceGolfer(player, 1000, course.condition);
    expect(player.scoredHoles).toBe(1);
    expect(player.strokes).toBe(expected);
    expect(player.holeReactions![player.scoredHoles - 1].gimme).toBe(true);
    advanceGolfer(player, 1000, course.condition);
    expect(player.strokes).toBe(expected);
    saved.state.golfers[0].shotOutcomes.at(-1).greenPutting.gimme.from.x += .01;
    expect(restoreLiveSimulation(saved)).toBeNull();
  });

  it("charges a direct pickup once and rejects a forged pickup or score after saving", () => {
    const { state, golfer } = fixture(false, 92);
    const shot = golfer.shotOutcomes!.at(-1)!;
    expect(shot.greenPutting).toMatchObject({ putts: 1, strokes: [], gimme: { from: shot.rest } });
    expect(golfer.segments.some(segment => segment.shot === "putt")).toBe(false);
    expect(golfer.holeStrokes[0]).toBe(golfer.shotOutcomes!.length + 1);
    const saved = snapshotLiveSimulation({ state, pendingCash: 0, speed: "1x", selectedGolferId: golfer.id });
    expect(restoreLiveSimulation(JSON.parse(JSON.stringify(saved)))).not.toBeNull();
    for (const fault of ["count", "origin", "scale", "cup", "free", "tournament", "lie", "seed"]) {
      const copy = structuredClone(saved);
      const player = copy.state.golfers[0], owner = player.shotOutcomes!.at(-1)!, putt = owner.greenPutting!;
      if (fault === "count") putt.putts = 0;
      if (fault === "origin") putt.gimme!.from.x += .000001;
      if (fault === "scale") putt.gimme!.yardsPerTile = .001;
      if (fault === "cup") putt.cup!.x++;
      if (fault === "free") { player.holeStrokes[0]--; player.holeReactions![0].actualScore--; }
      if (fault === "tournament") player.tournamentId = "event";
      if (fault === "lie") owner.lieAfter = "fairway";
      if (fault === "seed") putt.seed++;
      expect(restoreLiveSimulation(copy), fault).toBeNull();
    }
  });

  it("keeps tournament putts physical on admission and replanning", () => {
    const { course, state, golfer } = fixture(true);
    for (const mode of ["arrival", "edit"] as const) {
      if (mode === "edit") reconcileGolfers(state, course);
      const putting = golfer.shotOutcomes!.at(-1)!.greenPutting!;
      expect(putting.gimme).toBeUndefined();
      expect(putting.putts).toBe(putting.strokes!.length);
      expect(putting.strokes!.at(-1)?.events.at(-1)?.kind).toBe("hole_out");
    }
  });
});
