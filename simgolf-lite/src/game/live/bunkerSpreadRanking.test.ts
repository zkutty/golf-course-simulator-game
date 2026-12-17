import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// Frozen bunker starts from championship hole nine, with independent
// strike seeds. A narrow green should not favor the first lucky sample.
it("ranks the whole bunker exit spread for field 10085 golfer 3", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = course.holes[8];
  const personality = { skill: 0.6591760421404615, consistency: 0.7790382889844477,
    patience: 0.6350464952550828, spendPropensity: 0.49045987805351615,
    prefs: { difficulty: 0.378638002704829, scenery: 0.24960095653310418, price: 0.13380663100630047 },
    pacePreference: 0.7683737573958933 };
  const capabilities = createGolferCapabilities({ personality, seed: 1217875188 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true,
    weather: {kind: "clear", temperatureF: 62, windMph: 19, rainInches: 0,
      carryMultiplier: 0.97, dispersionMultiplier: 1.1440000000000001, paceMultiplier: 1,
      environment: {version: 1, mode: "directional", speedMph: 19, bearingDegrees: 318}} });
  const from = {x: 100.339551, y: 28.975094}, lie = "sand";
  const intent = followUpIntent({ course, hole, from, lie, capabilities, personality, snapshot, shotNumber: 4 });
  const results = Array.from({ length: 32 }, (_, i) => resolveLiveShot({
    snapshot, capabilities, from, lie, intent, holeId: hole.id!, shotNumber: 5, seed: (3514745477 + Math.imul(i, 0x9e3779b9)) >>> 0 }));
  expect(results.filter(shot => shot.holed || shot.lieAfter === "green").length).toBeGreaterThanOrEqual(24);
  expect(results.filter(shot => shot.lieAfter === "sand").length).toBeLessThanOrEqual(5);
  expect(results.every(shot => !shot.penaltyStrokes)).toBe(true);
});

it("ranks the whole bunker exit spread for field 10093 golfer 12", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = course.holes[8];
  const personality = { skill: 0.8450572847900912, consistency: 0.62,
    patience: 0.27276034001260996, spendPropensity: 0.6842383355926722,
    prefs: { difficulty: -0.3541341023147106, scenery: 0.3870421199221164, price: -0.24737563537433743 },
    pacePreference: 0.5266050571762027 };
  const capabilities = createGolferCapabilities({ personality, seed: 2486382328 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true,
    weather: {kind: "clear", temperatureF: 60, windMph: 17, rainInches: 0,
      carryMultiplier: 0.975, dispersionMultiplier: 1.12, paceMultiplier: 1,
      environment: {version: 1, mode: "directional", speedMph: 17, bearingDegrees: 296}} });
  const from = {x: 100.014905, y: 28.921492}, lie = "sand";
  const intent = followUpIntent({ course, hole, from, lie, capabilities, personality, snapshot, shotNumber: 5 });
  const results = Array.from({ length: 32 }, (_, i) => resolveLiveShot({
    snapshot, capabilities, from, lie, intent, holeId: hole.id!, shotNumber: 6, seed: (3084329043 + Math.imul(i, 0x9e3779b9)) >>> 0 }));
  expect(results.filter(shot => shot.holed || shot.lieAfter === "green").length).toBeGreaterThanOrEqual(24);
  expect(results.filter(shot => shot.lieAfter === "sand").length).toBeLessThanOrEqual(5);
  expect(results.every(shot => !shot.penaltyStrokes)).toBe(true);
});

it("checks a fairway landing when sand wraps a neighboring green cell", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = course.holes[8];
  const personality = { skill: 0.713990274197422, consistency: 0.8823074133942524,
    patience: 0.677855676189065, spendPropensity: 0.49295365873724223,
    prefs: { difficulty: 0.5727878199890256, scenery: 0.18381409682333472, price: 0.335219196031491 },
    pacePreference: 0.7926648251960674 };
  const capabilities = createGolferCapabilities({ personality, seed: 1184319950 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true,
    weather: {kind: "clear", temperatureF: 60, windMph: 17, rainInches: 0,
      carryMultiplier: 0.975, dispersionMultiplier: 1.12, paceMultiplier: 1,
      environment: {version: 1, mode: "directional", speedMph: 17, bearingDegrees: 296}} });
  const from = {x: 96.898846, y: 29.548083}, lie = "fairway";
  const intent = followUpIntent({ course, hole, from, lie, capabilities, personality, snapshot, shotNumber: 3 });
  const results = Array.from({ length: 32 }, (_, i) => resolveLiveShot({
    snapshot, capabilities, from, lie, intent, holeId: hole.id!, shotNumber: 4, seed: (2824016954 + Math.imul(i, 0x9e3779b9)) >>> 0 }));
  expect(results.filter(shot => shot.holed || shot.lieAfter === "green").length).toBeGreaterThanOrEqual(28);
  expect(results.filter(shot => shot.lieAfter === "sand").length).toBeLessThanOrEqual(2);
  expect(results.every(shot => !shot.penaltyStrokes)).toBe(true);
});
