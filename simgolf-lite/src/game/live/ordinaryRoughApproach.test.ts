import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createFlatGreenSurfaceV1, createGreenProgram, createHealthyGreenLocalState } from "../greens/greenSurface";
import { createGolferCapabilities } from "./capabilities";
import type { ShotIntent } from "./m47Types";
import type { Personality } from "./personality";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// Frozen ordinary-rough returns approach a single-cell green from uphill
// and level lies. The former chip powers are all below the old 1.08 gate.
function fixture(personality: Personality, seed: number) {
  const capabilities = createGolferCapabilities({ personality, seed });
  const course: Course = { name: "Ordinary rough green approach", width: 220, height: 140, yardsPerTile: 10,
    tiles: new Array(220 * 140).fill("rough"), elevations: new Array(220 * 140).fill(1),
    holes: [{ id: "hole-9", tee: { x: 108, y: 46 }, green: { x: 86, y: 46 }, parMode: "MANUAL", parManual: 3 }],
    obstacles: [
      { x: 94, y: 50, type: "bush" }, { x: 82, y: 48, type: "bush" }, { x: 92, y: 36, type: "bush" },
      { x: 89, y: 43, type: "tree", origin: "natural" }, { x: 88, y: 42, type: "tree", origin: "natural" },
      { x: 91, y: 43, type: "tree", origin: "natural" }, { x: 88, y: 44, type: "tree", origin: "natural" },
    ],
    buildings: [], baseGreenFee: 60, condition: .75 };
  for (const [x, y] of [[88, 41], [87, 42], [88, 42], [89, 42], [88, 43], [89, 43], [90, 43],
    [91, 43], [92, 43], [88, 44], [89, 44], [90, 44], [88, 45]]) course.tiles[y * course.width + x] = "deep_rough";
  for (let x = 88; x <= 106; x++) course.tiles[46 * course.width + x] = "fairway";
  course.tiles[46 * course.width + 108] = "tee";
  course.tiles[46 * course.width + 86] = "green";
  const elevations = [
    "221111122222222222211",
    "211111111112222222111",
    "211111111111111222111",
    "111111111111111122111",
    "111000001111111111111",
    "111000000111111111111",
    "111000000111111111111",
    "111100001111111111111",
    "111111111111111111111",
    "111111111111111111112",
    "111111111111111111112",
    "111111111111111111112",
    "111111111111111111112"
  ];
  elevations.forEach((row, j) => [...row].forEach((height, i) => {
    course.elevations[(37 + j) * course.width + 80 + i] = Number(height);
  }));
  course.greenSurface = createFlatGreenSurfaceV1();
  course.greenProgram = createGreenProgram("balanced");
  course.greenLocalState = createHealthyGreenLocalState(course);
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  return { course, hole: course.holes[0], snapshot, personality, capabilities };
}

const cases = [
  { label: "312347", golferSeed: 2324893406, shotNumber: 1,
    personality: {"skill": 0.7420086667872966, "consistency": 0.7322306965477765, "patience": 0.6292708982899785, "spendPropensity": 0.5637098195031285, "prefs": {"difficulty": 0.3576063840277493, "scenery": 0.3058603144437075, "price": 0.11640594655647873}, "pacePreference": 0.7136201996542513},
    from: {"x": 83.370739, "y": 45.184467}, former: {"target": {"x": 85.51669196769005, "y": 46.08661991899403}, "power": 0.922796, "flightProfile": "low", "style": "chip", "shotSlope": {"version": 1, "flatDistanceYards": 23.27873284521129, "targetElevationDelta": 0, "playsLikeDistanceYards": 23.27873284521129, "localGradient": {"alongTargetLine": 0, "crossTargetLine": 0}, "handedness": "right", "sidehill": "flat", "naturalCurveBiasTiles": 0}} },
  { label: "894780", golferSeed: 3844323010, shotNumber: 1,
    personality: {"skill": 0.8089251598156989, "consistency": 0.7951135898754, "patience": 0.5686336278356612, "spendPropensity": 0.4778664581105113, "prefs": {"difficulty": 0.35616792399436237, "scenery": 0.31299384877085684, "price": 0.061104996614158164}, "pacePreference": 0.7919115649163723},
    from: {"x": 83.92903, "y": 43.623813}, former: {"target": {"x": 85.61141258538115, "y": 45.50592244550098}, "power": 1.05019, "flightProfile": "low", "style": "chip", "shotSlope": {"version": 1, "flatDistanceYards": 25.244300601200585, "targetElevationDelta": 1, "playsLikeDistanceYards": 27.744300601200585, "localGradient": {"alongTargetLine": 0.03955880245506438, "crossTargetLine": 0.705999363419204}, "handedness": "right", "sidehill": "ball_above_feet", "naturalCurveBiasTiles": -0.318389617814364}} },
  { label: "3752560", golferSeed: 10309724, shotNumber: 2,
    personality: {"skill": 0.49172297758050265, "consistency": 0.6362709399312734, "patience": 0.7697571884142235, "spendPropensity": 0.6657643804792315, "prefs": {"difficulty": -0.17392020372208208, "scenery": 0.51265379099641, "price": 0.05271242344751955}, "pacePreference": 0.5469630312640221},
    from: {"x": 84.116674, "y": 44.023786}, former: {"target": {"x": 85.57538124144772, "y": 45.53934505200305}, "power": 1.036216, "flightProfile": "low", "style": "chip", "shotSlope": {"version": 1, "flatDistanceYards": 21.035080357251722, "targetElevationDelta": 1, "playsLikeDistanceYards": 23.535080357251722, "localGradient": {"alongTargetLine": 0.013513571041751993, "crossTargetLine": 0.7069776399559604}, "handedness": "right", "sidehill": "ball_above_feet", "naturalCurveBiasTiles": -0.30692749985360135}} }
] as const;

it.each(cases)("increases physical green arrivals from ordinary rough for $label", (frozen) => {
  const args = { ...fixture(frozen.personality, frozen.golferSeed), from: frozen.from,
    lie: "rough", shotNumber: frozen.shotNumber, holeId: "hole-9" };
  const selected = followUpIntent(args);
  const former: ShotIntent = { ...selected, ...frozen.former, club: "Chip", technique: "normal" };
  expect(frozen.former.power).toBeLessThan(1.08);
  expect(followUpIntent(args)).toEqual(selected);
  let arrivals = 0, formerArrivals = 0, leave = 0;
  for (let index = 0; index < 160; index++) {
    // These strikes are separate from both planning spreads.
    const seed = (123456789 + Math.imul(index, 0x9e3779b9)) >>> 0;
    const shot = resolveLiveShot({ ...args, intent: selected, seed });
    const before = resolveLiveShot({ ...args, intent: former, seed });
    arrivals += Number(shot.holed || shot.lieAfter === "green");
    formerArrivals += Number(before.holed || before.lieAfter === "green");
    leave += Math.hypot(shot.rest.x - 86, shot.rest.y - 46) * 10;
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.lieAfter).not.toBe("sand");
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
  }
  expect(arrivals).toBeGreaterThan(formerArrivals + 15);
  expect(leave / 160).toBeLessThan(10);
  expect(resolveLiveShot({ ...args, intent: selected, seed: selected.previewSeed! }).rest).toEqual(selected.previewRest);
});
