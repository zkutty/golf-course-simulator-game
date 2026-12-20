import { expect, it } from "vitest";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { DEFAULT_WORLD } from "../models/defaults";
import { createLiveState, spawnGolfer } from "./simulation";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { queueLink, stoppedShot } from "./queueWatch";

function fixture() {
  const course = createTournamentStandardsCourse();
  const live = createLiveState(course, DEFAULT_WORLD, 0);
  const guest = spawnGolfer(live, course, { groupId: "a", atMinute: 20, archetype: "casual" });
  live.groups = ["c", "closed", "b", "a", "other"].map((id, i) => ({
    id, courseId: id === "other" ? "second" : "first", bookedAt: i, startedAt: [40, 35, 30, 20, 25][i],
    finishedAt: id === "closed" ? 38 : null, golferIds: [i + 1], blocked: id === "c" || id === "b",
    waitMinutes: 0, interventions: 0, pickups: 0,
  }));
  live.golfers = live.groups.map(({ id, courseId }, i) => ({ ...guest, id: i + 1, courseId, groupId: id,
    name: id, currentHole: 14, finished: id === "closed" }));
  return live;
}

it("finds play beyond a waiting party in actual start order and reports when the original guest clears", () => {
  const live = fixture();
  const order = live.groups!.map(g => g.id);
  expect(queueLink(live, 1)).toEqual({ kind: "ahead", id: 4, name: "a", hole: 15, groups: 2 });
  expect(live.groups!.map(g => g.id)).toEqual(order);
  expect(queueLink(live, 4, 1)).toEqual({ kind: "return", id: 1, name: "c", waiting: true });
  live.groups![2].blocked = false;
  expect(queueLink(live, 1)).toEqual({ kind: "ahead", id: 3, name: "b", hole: 15, groups: 1 });
  expect(queueLink(live, 4, 1)).toMatchObject({ id: 1, next: { id: 3, groups: 1 } });
  expect(queueLink(live, 3, 1)).toEqual({ kind: "return", id: 1, name: "c", waiting: true });
  live.groups![0].blocked = false;
  expect(queueLink(live, 1)).toBeUndefined();
  expect(queueLink(live, 4, 1)).toMatchObject({ waiting: false });
  live.golfers[0].finished = true;
  expect(queueLink(live, 4, 1)).toBeUndefined();
});

it("chooses a member still on the occupied hole and never jumps to an absent or unrelated guest", () => {
  const live = fixture();
  live.golfers.push({ ...live.golfers[3], id: 6 });
  live.golfers[3].currentHole = 15;
  expect(queueLink(live, 1)).toMatchObject({ id: 6, hole: 15 });
  expect(queueLink(live, 4, 1)).toEqual({ kind: "return", id: 1, name: "c", waiting: true });
  live.golfers = live.golfers.filter(g => g.groupId !== "a");
  expect(queueLink(live, 1)).toBeUndefined();
  expect(queueLink(live, 5, 1)).toBeUndefined();
  expect(queueLink(live, 42)).toBeUndefined();
});

it("waits for a stopped shot to finish and forgets it after a new result or hole", () => {
  const g = fixture().golfers[3];
  const point = { x: 15, y: 2 }, at = { point, heightYards: 0 };
  const obstacle = { ...point, type: "rock" as const };
  const motion = createRetainedShotMotion({
    identity: { shotId: "blocked", holeId: "15", shotNumber: 2, seed: 41, club: "Chip", style: "chip", modelVersion: "club_styles_v1" },
    yardsPerTile: 10, from: at, landing: at, physicalRest: at, rollPath: [at], holed: false,
    flight: {
      geometry: { version: 1, from: point, to: { x: 16, y: 2 }, startHeightYards: 0, endHeightYards: 0, apexHeightYards: 1 },
      endSampleIndex: 0, sampleDivisions: 20, obstacle,
      collision: { kind: "obstacle", point, obstacleType: "rock", distanceFromStartYards: 0,
        clearance: { point, obstacleType: "rock", relationship: "through", pathHeightYards: 0, requiredHeightYards: 1, clearanceYards: -1 } },
    },
    timing: { flightEnd: .7, landing: .7 },
  })!;
  const leg = { holeIndex: 14, from: point, to: point, dur: 1 };
  g.segments = [{ ...leg, kind: "flight", motion }, { ...leg, kind: "pause" }, { ...leg, kind: "flight" }];
  g.segIndex = 0;
  expect(stoppedShot(g)).toBeUndefined();
  g.segIndex = 1;
  expect(stoppedShot(g)).toEqual({ name: "a", hole: 15, obstacle });
  g.currentHole++;
  expect(stoppedShot(g)).toBeUndefined();
  g.currentHole--;
  g.segments[0].motion = { ...motion, physicalRest: { ...at, point: { x: 15.2, y: 2 } } };
  expect(stoppedShot(g)).toBeUndefined();
  g.segments[0].motion = motion;
  g.segIndex = 3;
  expect(stoppedShot(g)).toBeUndefined();
});
