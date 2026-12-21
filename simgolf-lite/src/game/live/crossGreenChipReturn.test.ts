import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createFlatGreenSurfaceV1, createGreenProgram, createHealthyGreenLocalState } from "../greens/greenSurface";
import { createGolferCapabilities } from "./capabilities";
import type { LiveShotOutcome } from "./m47Types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

function rainySnapshot(course: Course, capabilities: ReturnType<typeof createGolferCapabilities>) {
  return liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
}

function bankCourse(): Course {
  const course: Course = { name: "Cross-green return", width: 220, height: 140, yardsPerTile: 10,
    tiles: new Array(220 * 140).fill("rough"), elevations: new Array(220 * 140).fill(1),
    holes: [{ id: "hole-4", tee: { x: 137, y: 78 }, green: { x: 115, y: 78 }, parMode: "MANUAL", parManual: 3 }],
    obstacles: [], buildings: [], baseGreenFee: 60, condition: .75 };
  course.tiles[78 * 220 + 115] = "green";
  course.tiles[78 * 220 + 117] = course.tiles[78 * 220 + 118] = "fairway";
  const heights = ["1111111", "1111111", "1222111", "1222211", "1222211", "1122211", "1112211"];
  heights.forEach((row, y) => [...row].forEach((height, x) => {
    course.elevations[(75 + y) * 220 + 112 + x] = Number(height);
  }));
  course.greenSurface = createFlatGreenSurfaceV1();
  course.greenProgram = createGreenProgram("balanced");
  course.greenLocalState = createHealthyGreenLocalState(course);
  return course;
}

it.each([
  { label: "narrow", from: { x: 115.572468, y: 79.018026 }, priorFrom: { x: 114.30267, y: 76.981739 } },
  { label: "wide", from: { x: 115.660026, y: 79.01046 }, priorFrom: { x: 114.200434, y: 77.198207 } },
])("corrects a clean chip across a single-cell green before a second stall ($label)", ({ from, priorFrom }) => {
  const course = bankCourse();
  const personality = {"skill": 0.4081658138521016, "consistency": 0.35462431037798525, "patience": 0.3365772819705308, "spendPropensity": 0.6689310998376459, "prefs": {"difficulty": -0.28595519095659255, "scenery": 0.437000676644966, "price": -0.16535983436740936}, "pacePreference": 0.5345700812805445};
  const capabilities = createGolferCapabilities({ personality, seed: 2809369869 });
  const snapshot = rainySnapshot(course, capabilities);
  const prior = { club: "Chip", from: priorFrom, rest: from,
    lieBefore: "rough", lieAfter: "rough", penaltyStrokes: 0,
    sharedOutcome: { collision: { kind: "none" } } } as LiveShotOutcome;
  const args = { course, hole: course.holes[0], snapshot, capabilities, personality, from, lie: "rough",
    holeId: "hole-4", shotNumber: 3, recentOutcomes: [prior] };
  const selected = followUpIntent(args);
  const ordinary = followUpIntent({ ...args, recentOutcomes: undefined });
  expect(selected.facts.some(fact => fact.detail.includes("physical-chip-return"))).toBe(true);
  expect(selected).toEqual(followUpIntent(args));
  let greens = 0, formerGreens = 0, leave = 0, formerLeave = 0;
  for (let i = 0; i < 128; i++) {
    const seed = (0xc9147ab3 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const shot = resolveLiveShot({ ...args, intent: selected, seed });
    const before = resolveLiveShot({ ...args, intent: ordinary, seed });
    greens += Number(shot.holed || shot.lieAfter === "green");
    formerGreens += Number(before.holed || before.lieAfter === "green");
    leave += Math.hypot(shot.rest.x - 115, shot.rest.y - 78);
    formerLeave += Math.hypot(before.rest.x - 115, before.rest.y - 78);
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
  }
  expect(greens).toBeGreaterThanOrEqual(formerGreens);
  expect(leave).toBeLessThan(formerLeave * .8);
});

function cornerCourse(): Course {
  const course: Course = { name: "Corner return", width: 220, height: 140, yardsPerTile: 10,
    tiles: new Array(220 * 140).fill("rough"), elevations: new Array(220 * 140).fill(1),
    holes: [{ id: "hole-5", tee: { x: 115, y: 72 }, green: { x: 130, y: 72 }, parMode: "MANUAL", parManual: 3 }],
    obstacles: [], buildings: [], baseGreenFee: 60, condition: .75 };
  course.tiles[72 * 220 + 130] = "green";
  course.tiles[72 * 220 + 127] = course.tiles[72 * 220 + 128] = "fairway";

  for (let y = 69; y <= 74; y++) {
    course.elevations[y * 220 + 131] = 2;
    course.elevations[y * 220 + 132] = 3;
  }
  course.greenSurface = createFlatGreenSurfaceV1();
  course.greenProgram = createGreenProgram("balanced");
  course.greenLocalState = createHealthyGreenLocalState(course);
  return course;
}

it("allows for unequal runout at a corner after a clean miss at minimum chip power", () => {
  const from = { x: 130.620315, y: 71.956272 };
  const priorFrom = { x: 129.882335, y: 69.43 };
  const course = cornerCourse();
  const personality = {"skill": 0.5548558310139924, "consistency": 0.6082828217186034, "patience": 0.752517153439112, "spendPropensity": 0.5635343139292672, "prefs": {"difficulty": -0.2855238701449707, "scenery": 0.5204560144338757, "price": -0.04540724637918175}, "pacePreference": 0.509480275027454};
  const capabilities = createGolferCapabilities({ personality, seed: 3528921096 });
  const snapshot = rainySnapshot(course, capabilities);
  const prior = { club: "Chip", from: priorFrom, rest: from,
    lieBefore: "rough", lieAfter: "rough", penaltyStrokes: 0,
    sharedOutcome: { collision: { kind: "none" } } } as LiveShotOutcome;
  const args = { course, hole: course.holes[0], snapshot, capabilities, personality, from, lie: "rough",
    holeId: "hole-5", shotNumber: 2, recentOutcomes: [prior] };
  const selected = followUpIntent(args);

  // Compare the previous diagonal inset at the same legal power and loft.
  const diagonal = { ...selected, target: { x: 130.275, y: 72.275 } };
  expect(selected.power).toBe(.25);
  expect(selected.flightProfile).toBe("high");
  expect(selected).toEqual(followUpIntent(args));
  let greens = 0, previous = 0;
  for (let i = 0; i < 128; i++) {
    const seed = (0xc9147ab3 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const play = (intent: typeof selected) => resolveLiveShot({ ...args, shotNumber: 3, intent, seed });
    const shot = play(selected);
    greens += Number(shot.lieAfter === "green");
    previous += Number(play(diagonal).lieAfter === "green");
    expect(shot.sharedOutcome?.physicalRest).toEqual(shot.finalPosition);
    expect(shot.relief?.status).toBe("not_required");
    expect(shot.lieAfter).toBe(course.tiles[Math.floor(shot.rest.y) * course.width + Math.floor(shot.rest.x)]);
  }
  expect(greens).toBeGreaterThan(previous);
  expect(greens).toBeLessThan(128);
});

it("compares loft on the same line after a clean miss beside a raised green", () => {
  const course = bankCourse();
  const from = { x: 115.720289, y: 77.605808 };
  const priorFrom = { x: 114.636779, y: 75.321999 };
  const personality = {"skill": 0.44602999787777664, "consistency": 0.4201854286249727, "patience": 0.5324432437401265, "spendPropensity": 0.7330685478914528, "prefs": {"difficulty": -0.23007195627316832, "scenery": 0.3280807803012431, "price": -0.231323466245085}, "pacePreference": 0.5910403092484922};
  const capabilities = createGolferCapabilities({ personality, seed: 1087004312 });
  const snapshot = rainySnapshot(course, capabilities);
  const prior = { club: "Chip", from: priorFrom, rest: from,
    lieBefore: "rough", lieAfter: "rough", penaltyStrokes: 0,
    sharedOutcome: { collision: { kind: "none" } } } as LiveShotOutcome;
  const args = { course, hole: course.holes[0], snapshot, capabilities, personality, from, lie: "rough",
    holeId: "hole-4", shotNumber: 3, recentOutcomes: [prior] };
  const selected = followUpIntent(args);
  expect(selected.flightProfile).toBe("high");
  expect(selected.power).toBe(.3);
  const bump = { ...selected, flightProfile: "low" as const, style: "chip" as const };
  let highLeave = 0, lowLeave = 0, highGreens = 0, lowGreens = 0;
  for (let i = 0; i < 128; i++) {
    const seed = (0xc9147ab3 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const high = resolveLiveShot({ ...args, shotNumber: 4, intent: selected, seed });
    const low = resolveLiveShot({ ...args, shotNumber: 4, intent: bump, seed });
    highGreens += Number(high.lieAfter === "green");
    lowGreens += Number(low.lieAfter === "green");
    highLeave += Math.hypot(high.rest.x - 115, high.rest.y - 78);
    lowLeave += Math.hypot(low.rest.x - 115, low.rest.y - 78);
    expect(high.penaltyStrokes).toBe(0);
  }
  expect(highGreens).toBeGreaterThanOrEqual(lowGreens);
  expect(highLeave).toBeLessThan(lowLeave);
});

it("replans from a bank rebound without treating a long rough approach as a stall", () => {
  const course = cornerCourse();
  const from = { x: 130.293759, y: 71.992231 };
  const personality = {"skill": 0.9488876503457625, "consistency": 0.9011796853939692, "patience": 0.7371915119762221, "spendPropensity": 0.4924481828759114, "prefs": {"difficulty": 0.6099485336492458, "scenery": 0.19912292197346687, "price": 0.3286849494030078}, "pacePreference": 0.7883359637980658};
  const capabilities = createGolferCapabilities({ personality, seed: 2561724421 });
  const snapshot = rainySnapshot(course, capabilities);
  const args = { course, hole: course.holes[0], snapshot, capabilities, personality, from,
    lie: "rough", holeId: "hole-5", shotNumber: 2 };
  const plan = (terrain: "green" | "rough") => {
    const prior = { club: "Chip", from: { x: 127.952256, y: 71.380221 }, rest: from,
      lieBefore: "fairway", lieAfter: "rough", penaltyStrokes: 0,
      sharedOutcome: { collision: { kind: "terrain", point: from, terrain, distanceFromStartYards: 24.218866 } },
    } as LiveShotOutcome;
    return followUpIntent({ ...args, recentOutcomes: [prior] });
  };
  const rebound = plan("green");
  const ordinary = plan("rough");
  expect(ordinary).toEqual(followUpIntent(args));
  expect(rebound.facts.some(fact => fact.detail.includes("physical-chip-return"))).toBe(true);
  let greens = 0, previous = 0;
  for (let i = 0; i < 128; i++) {
    const seed = (0xc9147ab3 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const play = (intent: typeof rebound) => resolveLiveShot({ ...args, shotNumber: 3, intent, seed });
    greens += Number(play(rebound).lieAfter === "green");
    previous += Number(play(ordinary).lieAfter === "green");
  }
  expect(greens).toBeGreaterThan(previous);
});

it.each([
  { from: { x: 129.916066, y: 72.343 }, flatAim: { x: 130.08, y: 72.2 }, number: 2 },
  { from: { x: 130.033811, y: 71.975542 }, flatAim: { x: 130.16, y: 72.12 }, number: 3 },
])("anticipates sidehill drift at a rough corner on stroke $number", ({ from, flatAim, number }) => {
  const course = cornerCourse();
  const personality = {
    skill: .8089157698489726, consistency: .7042921929992736, patience: .5839651001431048,
    spendPropensity: .5754422979615629, pacePreference: .7443747471272946,
    prefs: { difficulty: .3624314732290805, scenery: .37010557552799583, price: .10846923828124999 },
  };
  const capabilities = createGolferCapabilities({ personality, seed: 1736415371 });
  const snapshot = rainySnapshot(course, capabilities);
  const prior = {
    from: { x: 129.916066, y: 72.343 }, rest: from, club: "Chip", lieAfter: "rough",
    penaltyStrokes: 0, sharedOutcome: { collision: { kind: "none" } },
  } as LiveShotOutcome;
  const args = { course, hole: course.holes[0], holeId: "hole-5", snapshot, from, lie: "rough",
    capabilities, personality, shotNumber: number - 1, recentOutcomes: number === 3 ? [prior] : [] };
  const intent = followUpIntent(args);
  expect(intent).toMatchObject({ club: "Chip", flightProfile: "high", power: .25 });
  const play = (target: typeof from, seed: number) =>
    resolveLiveShot({ ...args, shotNumber: number, intent: { ...intent, target }, seed });
  expect(play(intent.target, intent.previewSeed!).rest).toEqual(intent.previewRest);
  let greens = 0, flatGreens = 0;
  for (let i = 0; i < 256; i++) {
    const seed = (0x61709c45 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const shot = play(intent.target, seed);
    expect(shot.finalPosition).toEqual(shot.sharedOutcome?.physicalRest);
    expect(shot.lieAfter).toBe(course.tiles[Math.floor(shot.rest.y) * course.width + Math.floor(shot.rest.x)]);
    greens += Number(shot.lieAfter === "green");
    flatGreens += Number(play(flatAim, seed).lieAfter === "green");
  }
  expect(greens).toBeGreaterThan(flatGreens);
  expect(greens).toBeLessThan(256);
});

it.each([
  {
    profile: "high", from: { x: 136.281605, y: 83.929171 }, seed: 2322090965,
    skill: .4847927263472229, consistency: .6198127684183419, wide: false,
    originalAim: { x: 136.489284, y: 84.0473368 },
  },
  {
    profile: "low", from: { x: 136.74282, y: 83.334465 }, seed: 2015965624,
    skill: .40746984847821294, consistency: .35501338734291493, wide: true,
    originalAim: { x: 136.97217066666667, y: 83.79438133333333 },
  },
])("checks a rough run-up before the first miss and retains a playable $profile line", ({
  profile, from, seed, skill, consistency, wide, originalAim,
}) => {
  const course = bankCourse();
  const pin = { x: 137, y: 84 };
  course.holes = [{ ...course.holes[0], id: "hole-3", tee: from, green: pin }];
  course.tiles.fill("rough");
  course.tiles[84 * course.width + 137] = "green";
  for (const y of wide ? [83, 84, 85] : [84]) {
    for (const x of [134, 135]) course.tiles[y * course.width + x] = "fairway";
  }
  const heights = ["2111111", "2111000", "2110000", "1110000", "1110000", "2111001", "2111111"];
  heights.forEach((row, y) => [...row].forEach((height, x) => {
    course.elevations[(81 + y) * course.width + 134 + x] = Number(height);
  }));
  course.greenLocalState = createHealthyGreenLocalState(course);
  const personality = {
    skill, consistency, patience: .6, spendPropensity: .5, pacePreference: .5,
    prefs: { difficulty: -.2, scenery: .5, price: 0 },
  };
  const capabilities = createGolferCapabilities({ personality, seed });
  const snapshot = rainySnapshot(course, capabilities);
  const args = { course, hole: course.holes[0], holeId: "hole-3", from, lie: "rough",
    capabilities, personality, shotNumber: 2, snapshot };
  const intent = followUpIntent(args);
  expect(intent).toMatchObject({ club: "Chip", flightProfile: profile });
  const bump = { ...intent, flightProfile: "low" as const, style: "chip" as const, target: originalAim, power: .25 };
  const play = (plan: typeof intent, strike: number) =>
    resolveLiveShot({ ...args, shotNumber: 3, intent: plan, seed: strike });
  expect(play(intent, intent.previewSeed!).rest).toEqual(intent.previewRest);
  let holds = 0, bumps = 0;
  for (let i = 0; i < 256; i++) {
    const strike = (0x2e83f541 + Math.imul(i, 0x9e3779b9)) >>> 0;
    holds += Number(play(intent, strike).lieAfter === "green");
    bumps += Number(play(bump, strike).lieAfter === "green");
  }
  expect(holds).toBeGreaterThan(bumps);
  expect(holds).toBeLessThan(256);
});
