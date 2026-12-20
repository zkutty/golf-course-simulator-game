import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createFlatGreenSurfaceV1, createGreenProgram, createHealthyGreenLocalState } from "../greens/greenSurface";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent, generateRecoveryCandidates } from "./strategicOptions";

it("exits to the side that gives the next stroke a clear line through the trees", () => {
  const width = 120;
  const course: Course = { name: "Sideways exits", width, height: 60, yardsPerTile: 10,
    tiles: new Array(width * 60).fill("rough"), elevations: new Array(width * 60).fill(1),
    holes: [{ id: "hole-9", tee: { x: 108, y: 46 }, green: { x: 86, y: 46 }, parMode: "MANUAL", parManual: 4 }],
    obstacles: [[89, 43], [88, 42], [91, 43], [88, 44]].map(([x, y]) => ({ type: "tree" as const, x, y })),
    buildings: [], baseGreenFee: 60, condition: .75 };
  course.tiles[46 * width + 86] = "green";
  for (let y = 45; y <= 47; y++) for (let x = 88; x < 108; x++) course.tiles[y * width + x] = "fairway";
  for (const [y, first, last] of [[41, 88, 88], [42, 87, 89], [43, 88, 92], [44, 88, 90]]) {
    for (let x = first; x <= last; x++) course.tiles[y * width + x] = "deep_rough";
    for (let x = 84; x < (y === 41 || y === 44 ? 88 : 89); x++) course.elevations[y * width + x] = 0;
  }
  course.greenSurface = createFlatGreenSurfaceV1();
  course.greenProgram = createGreenProgram("balanced");
  course.greenLocalState = createHealthyGreenLocalState(course);
  const personality = {"skill": 0.4991494308458641, "consistency": 0.5862145741237327, "patience": 0.7742847295012325, "spendPropensity": 0.5644489640602842, "prefs": {"difficulty": -0.18529504896141588, "scenery": 0.5702010721201077, "price": -0.04556338570546358}, "pacePreference": 0.5592590241692961};
  const capabilities = createGolferCapabilities({ personality, seed: 110967245 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  const from = { x: 92.593505, y: 42.031501 };
  const hole = { ...course.holes[0], tee: from };
  const args = { course, hole, snapshot, capabilities, personality, from, lie: "rough" as const, shotNumber: 1 };
  const exits = generateRecoveryCandidates({ ...args, sampleCount: 1 });
  const away = exits.find(intent => intent.target.y < 41 && intent.target.x < from.x && intent.club === "Chip")!;
  const chosen = followUpIntent(args);
  expect(chosen.target.y).toBeGreaterThan(from.y);
  expect(chosen.club).toBe("Chip");
  function playPair(intent: typeof chosen, i: number) {
    const escape = resolveLiveShot({ ...args, intent, holeId: "hole-9", shotNumber: 2,
      seed: (0x61709c45 + Math.imul(i, 0x9e3779b9)) >>> 0 });
    expect(escape.sharedOutcome?.collision.kind).toBe("none");
    expect(escape.penaltyStrokes).toBe(0);
    const next = { ...args, from: escape.rest, hole: { ...hole, tee: escape.rest },
      recentOutcomes: [escape], lie: escape.lieAfter, shotNumber: 2 };
    const result = resolveLiveShot({ ...next, intent: followUpIntent(next), holeId: "hole-9", shotNumber: 3,
      seed: (0x60032212 + Math.imul(i, 0x9e3779b9)) >>> 0 });
    return { yards: Math.hypot(result.rest.x - 86, result.rest.y - 46) * 10, result };
  }
  let before = 0, after = 0;
  for (let i = 0; i < 16; i++) {
    before += playPair(away, i).yards;
    const { yards, result } = playPair(chosen, i);
    expect(result.penaltyStrokes).toBe(0);
    expect(result.sharedOutcome?.collision.kind).toBe("none");
    after += yards;
  }
  expect(after / 16).toBeLessThan(before / 16 - 10);
});
