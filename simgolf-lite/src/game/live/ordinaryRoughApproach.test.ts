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
  // Include the raised tee and the downhill approach through the trees.
  const elevations = [
    "22111112222222222221111112222222",
    "21111111111222222211111112222222",
    "21111111111111122211111112222222",
    "11111111111111112211111122222222",
    "11100000111111111111111122222222",
    "11100000011111111111111122222222",
    "11100000011111111111111122222222",
    "11110000111111111111111222222222",
    "11111111111111111111122222222222",
    "11111111111111111111222222222222",
    "11111111111111111111222222222222",
    "11111111111111111111222222222222",
    "11111111111111111111222222222222"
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

it("shortens a rough run-up without losing the speed needed to clear the bank", () => {
  const personality = {
    skill: 0.5021080914139748, consistency: 0.5100791043788194, patience: 0.33860785171389585,
    spendPropensity: 0.6878331397101283, pacePreference: 0.579686986617744,
    prefs: { difficulty: -0.3243333940487355, scenery: 0.4869189961533994, price: -0.1925012665614486 },
  };
  const args = { ...fixture(personality, 671745369), from: { x: 84.577424, y: 44.271144 },
    holeId: "hole-9", shotNumber: 2, lie: "rough" };
  const plan = followUpIntent(args);
  const former = { ...plan, target: { x: 85.80329235894143, y: 45.6923018876657 } };
  expect(plan).toMatchObject({ club: "Chip", flightProfile: "low", power: .947359 });
  const play = (intent: ShotIntent, seed: number) => resolveLiveShot({ ...args, intent, shotNumber: 3, seed });
  const preview = play(plan, plan.previewSeed!);
  expect(preview.rest).toEqual(plan.previewRest);
  expect(preview.landing).toEqual(plan.previewLanding);
  const run = (intent: ShotIntent) => {
    let greens = 0, leave = 0, penalties = 0;
    for (let i = 0; i < 512; i++) {
      const shot = play(intent, (0xb29acd05 + Math.imul(i, 0x9e3779b9)) >>> 0);
      greens += Number(shot.lieAfter === "green");
      leave += Math.hypot(shot.rest.x - 86, shot.rest.y - 46);
      penalties += shot.penaltyStrokes;
    }
    return { greens, leave, penalties };
  };
  const before = run(former), after = run(plan);
  expect(after.greens).toBeGreaterThan(before.greens);
  expect(after.greens).toBeLessThan(512);
  expect(after.leave).toBeLessThan(before.leave);
  expect(after.penalties).toBe(0);
});

it("keeps a running line when its apparent improvement fails on a wider spread", () => {
  const personality = {
    skill: 0.4195584448147565, consistency: 0.42026987551711503, patience: 0.4014281792938709,
    spendPropensity: 0.6431290172599256, pacePreference: 0.5677197268232703,
    prefs: { difficulty: -0.31643164982087907, scenery: 0.3417317955475301, price: -0.26798586369492117 },
  };
  const args = { ...fixture(personality, 992386044), from: { x: 85.756395, y: 48.547649 },
    holeId: "hole-9", shotNumber: 2, lie: "rough" };
  const plan = followUpIntent(args);
  expect(plan).toMatchObject({ club: "Chip", flightProfile: "low" });
  const shot = resolveLiveShot({ ...args, intent: plan, shotNumber: 3, seed: 779386485 });
  expect(shot.lieAfter).toBe("green");
  expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
});

function woodlandApproach(personality: Personality, golferSeed: number, seed: number, power: number) {
  const initial = fixture(personality, golferSeed);
  const tee = initial.hole.tee!;
  const drive: ShotIntent = { id: "hole-9-positional", from: tee, target: { x: 95, y: 43 }, kind: "positional",
    club: "5 Iron", power, technique: "normal", flightProfile: "standard", style: "straight_run",
    expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [] };
  const first = resolveLiveShot({ ...initial, holeId: "hole-9", from: tee, lie: "tee", shotNumber: 1, intent: drive, seed });
  expect(first.lieAfter).toBe("rough");
  return { ...initial, holeId: "hole-9", from: first.rest, lie: first.lieAfter, shotNumber: 1, recentOutcomes: [first] };
}

it("pitches wide of the crown when a full chip brings the same trees back into play", () => {
  const personality = {
    skill: 0.41832896968349814, consistency: 0.38852743749506774, patience: 0.4675463306065649,
    spendPropensity: 0.7036993626598268, pacePreference: 0.555879461048171,
    prefs: { difficulty: -0.3433249489031732, scenery: 0.3213297716341913, price: -0.21988599651493135 },
  };
  const args = woodlandApproach(personality, 2549590820, 3494867876, .98);
  expect(args.from).toEqual({ x: 93.250256, y: 41.923367 });
  const plan = followUpIntent(args);
  expect(plan).toMatchObject({ club: "Pitching Wedge", flightProfile: "high" });
  expect(followUpIntent(args)).toEqual(plan);
  const chip: ShotIntent = { ...plan, club: "Chip", flightProfile: "low", style: "chip", power: 1.15,
    target: { x: 86.83107911058629, y: 46.27553035275701 } };
  const play = (intent: ShotIntent, seed: number) => resolveLiveShot({ ...args, intent, shotNumber: 2, seed });
  const preview = play(plan, plan.previewSeed!);
  expect(preview.rest).toEqual(plan.previewRest);
  expect(preview.landing).toEqual(plan.previewLanding);
  function sample(intent: ShotIntent) {
    let trees = 0, deep = 0, leave = 0, penalties = 0;
    for (let i = 0; i < 512; i++) {
      const shot = play(intent, (0x2741905b + Math.imul(i, 0x9e3779b9)) >>> 0);
      trees += Number(shot.sharedOutcome?.collision.kind === "obstacle");
      deep += Number(shot.lieAfter === "deep_rough");
      leave += Math.hypot(shot.rest.x - 86, shot.rest.y - 46);
      penalties += shot.penaltyStrokes;
    }
    return { trees, deep, leave, penalties };
  }
  const before = sample(chip), after = sample(plan);
  expect(after.trees).toBeLessThan(before.trees);
  expect(after.trees).toBeGreaterThan(0);
  expect(after.deep).toBeLessThan(before.deep);
  expect(after.leave).toBeLessThan(before.leave);
  expect(after.penalties).toBe(0);
});

it("keeps the low escape when pitching through the gap adds tree risk", () => {
  const personality = {
    skill: 0.49791434439830484, consistency: 0.6022119101136922, patience: 0.8197340849554167,
    spendPropensity: 0.535840342892334, pacePreference: 0.5203174321213738,
    prefs: { difficulty: -0.18134649940766395, scenery: 0.5983554787002504, price: 0.05378428013063968 },
  };
  const args = woodlandApproach(personality, 2561724421, 633616761, .9471622461776866);
  expect(args.from).toEqual({ x: 93.070364, y: 42.526392 });
  expect(followUpIntent(args)).toMatchObject({ club: "Chip", flightProfile: "low" });
});
