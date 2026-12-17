import { describe, expect, it } from "vitest";
import { computeHoleTerrainStats } from "../eval/terrainStats";
import { ballTerrainAt } from "../geometry/bunkerContact";
import { createGreenRolloutContext } from "../greens/greenRollout";
import { DEFAULT_WORLD } from "../models/defaults";
import { terrainMaintenanceWeight } from "../models/terrainEconomics";
import type { Course, Terrain } from "../models/types";
import {
  caddieRecommendation, commitPlayerShot, createDefaultPlayerPro, previewPlayableShot, startPlayableRound,
} from "../playerPro/playerPro";
import { tickWeek } from "../sim/tickWeek";
import { commitDay } from "./commitDay";
import { liveCourseSnapshot, resolveLiveShot, terrainAt } from "./livePhysics";
import type { GolferCapabilities, ShotIntent } from "./m47Types";

function courseFixture(): Course {
  const width = 20;
  const height = 16;
  const hole = { id: "tree-bed", tee: { x: 2, y: 7 }, green: { x: 14, y: 7 }, parManual: 3, parMode: "MANUAL" } as const;
  const tiles: Terrain[] = new Array(width * height).fill("fairway");
  tiles[hole.tee.y * width + hole.tee.x] = "tee";
  tiles[hole.green.y * width + hole.green.x] = "green";
  return {
    name: "Tree Bed", width, height, tiles, elevations: new Array(width * height).fill(0),
    holes: [hole], obstacles: [{ type: "tree", x: 6, y: 7 }], buildings: [],
    yardsPerTile: 10, baseGreenFee: 60, condition: .9,
    layouts: [{
      id: "tree-bed", name: "Tree Bed", draftHoleIds: [hole.id], publishedHoleIds: [hole.id],
      roundLength: 9, state: "open", greenFee: 60, legacyPartial: true,
    }],
    activeCourseId: "tree-bed",
  };
}

const capabilities: GolferCapabilities = {
  version: 1, seed: 17, power: 70, accuracy: 85, irons: 70, shortGame: 85, recovery: 65, consistency: 85,
  riskTolerance: .5, challengeSeeking: .5, sceneryAffinity: .5, valueSensitivity: .5,
  riskStyle: "balanced", strengths: ["accuracy", "shortGame"], weaknesses: ["power", "recovery"],
};

describe("tree beds at shot contact and in course management", () => {
  it("keeps the rounded footprint in shot coordinates and respects protected lies and bunker banks", () => {
    const course = courseFixture();
    expect(terrainAt(course, { x: 6, y: 7 })).toBe("rough");
    expect(terrainAt(course, { x: 6.55, y: 7 })).toBe("rough");
    expect(terrainAt(course, { x: 6.49, y: 7.49 })).toBe("fairway");
    expect(terrainAt(course, { x: 7, y: 7 })).toBe("fairway");

    for (const protectedTerrain of ["green", "tee", "deep_rough", "waste_area", "sand", "water", "wetland", "path"] as const) {
      const tiles = course.tiles.slice();
      tiles[7 * course.width + 7] = protectedTerrain;
      const protectedCourse = { ...course, tiles };
      const noTree = { ...protectedCourse, obstacles: [] };
      for (const x of [6.51, 6.8, 7, 7.28]) {
        expect(ballTerrainAt(protectedCourse, { x, y: 7 })).toBe(ballTerrainAt(noTree, { x, y: 7 }));
      }
      const otherSide = tiles.slice();
      otherSide[7 * course.width + 5] = protectedTerrain;
      expect(ballTerrainAt({ ...protectedCourse, tiles: otherSide }, { x: 5, y: 7 })).toBe(protectedTerrain);
    }

    for (const terrain of ["water", "wetland", "path"] as const) {
      const tiles = course.tiles.slice();
      tiles[7 * course.width + 5] = terrain;
      const adjacentHazard = { ...course, tiles };
      expect(ballTerrainAt(adjacentHazard, { x: 5.8, y: 7 })).toBe(terrain);
      expect(ballTerrainAt(adjacentHazard, { x: 6, y: 7 })).toBe("rough");
    }
  });

  it("carries the same tree ground through live collision and frozen rollout", () => {
    const course = courseFixture();
    const snapshot = liveCourseSnapshot({ course, teeSet: "member", pinRotation: "A", modernShotModel: true, capabilities });
    const frozen = JSON.stringify(snapshot);
    const from = { x: 5, y: 7 };
    const intent: ShotIntent = {
      id: "chip-through-trunk", kind: "approach", from, target: { x: 9, y: 7 },
      club: "Chip", power: 1, technique: "normal", flightProfile: "low",
      expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 1, facts: [],
    };
    const outcome = resolveLiveShot({ snapshot, holeId: "tree-bed", shotNumber: 2, from,
      lie: terrainAt(course, from), intent, capabilities, seed: 17 });
    expect(outcome.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
    expect(outcome.lieAfter).toBe("rough");
    expect(outcome.greenRollout?.lieAfter).toBe("rough");
    expect(outcome.facts).toContainEqual({ code: "outcome", detail: "rest:rough" });

    const cleared = { ...course, obstacles: [] };
    const rollout = createGreenRolloutContext(course);
    course.obstacles[0].x = 11;
    expect(terrainAt(cleared, outcome.rest)).toBe("fairway");
    expect(rollout.sampleSurface(outcome.rest).terrain).toBe("rough");
    expect(ballTerrainAt(snapshot, outcome.rest)).toBe("rough");
    expect(JSON.stringify(snapshot)).toBe(frozen);
  });

  it("uses ordinary rough effects for Player Pro advice and recovery from a frozen tree lie", () => {
    const course = courseFixture();
    const career = createDefaultPlayerPro({ seed: 17 });
    const started = startPlayableRound({
      course, world: { ...DEFAULT_WORLD, playerPro: career }, layoutId: "tree-bed",
      kind: "exhibition", practiceHoleId: "tree-bed",
    });
    if (!started.ok) throw new Error(started.reason);
    const teePreview = previewPlayableShot(started.round, career.skills, {
      club: "7 Iron", aim: { x: 6, y: 7 }, power: 1, technique: "normal",
    });
    expect(teePreview.landingTerrain).toBe("rough");

    const ball = { x: 6.4, y: 7 };
    const round = { ...started.round, ball, lie: ballTerrainAt(started.round.course, ball) };
    course.obstacles.length = 0;
    const selection = caddieRecommendation(round, career.skills);
    const snapshot = JSON.stringify(round);
    const preview = previewPlayableShot(round, career.skills, selection);
    expect(preview.available).toBe(true);
    expect(preview.shotEffects?.lieEffect.sourceLie).toBe("rough");
    expect(commitPlayerShot(round, career.skills, selection).pendingShot?.lieBefore).toBe("rough");
    expect(JSON.stringify(round)).toBe(snapshot);
  });

  it("counts tree care as rough in hole stats and both settlement paths without repainting", () => {
    const course = courseFixture();
    const cleared = { ...course, obstacles: [] };
    const painted = JSON.stringify(course.tiles);
    const stats = computeHoleTerrainStats(course, course.holes[0], 0);
    const baselineStats = computeHoleTerrainStats(cleared, course.holes[0], 0);
    expect(stats.corridor.fairway).toBe(baselineStats.corridor.fairway - 1);
    expect(stats.corridor.rough).toBe(baselineStats.corridor.rough + 1);

    const week = tickWeek(course, DEFAULT_WORLD, 17);
    const baselineWeek = tickWeek(cleared, DEFAULT_WORLD, 17);
    const fairwayPremium = terrainMaintenanceWeight("fairway") - terrainMaintenanceWeight("rough");
    expect(week.result.maintenancePressure?.totalWeight).toBeCloseTo(baselineWeek.result.maintenancePressure!.totalWeight - fairwayPremium);
    const dayArgs = { world: DEFAULT_WORLD, revenue: 0, dayIndex: 0,
      reactions: { rounds: 0, avgSatisfaction: 0, promoters: 0, detractors: 0, willReturnRate: 0 } };
    const day = commitDay({ ...dayArgs, course });
    const baselineDay = commitDay({ ...dayArgs, course: cleared });
    expect(day.result.surfaceCare!.totalDemand).toBeLessThan(baselineDay.result.surfaceCare!.totalDemand);
    for (const tiles of [course.tiles, week.course.tiles, day.course.tiles]) expect(JSON.stringify(tiles)).toBe(painted);
  });
});
