import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";
import type { GolferCapabilities, LiveShotOutcome } from "./m47Types";
import type { Personality } from "./personality";

it("finds a clear approach after a greenside penalty drop", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  const capabilities: GolferCapabilities = {"version": 1, "seed": 2486382328, "power": 74.77045246979941, "accuracy": 73.2109459758403, "irons": 72.68788085401393, "shortGame": 62.540749896530336, "recovery": 71.26285289418374, "consistency": 53.50264446076533, "riskTolerance": 0.39530846833180466, "challengeSeeking": 0.3340722672920307, "sceneryAffinity": 0.6672859357157722, "valueSensitivity": 0.6402708820067347, "riskStyle": "balanced", "strengths": ["power", "accuracy"], "weaknesses": ["consistency", "shortGame"]};
  const personality: Personality = {"skill": 0.8450572847900912, "consistency": 0.62, "patience": 0.44470360794104635, "spendPropensity": 0.7103531185071915, "prefs": {"difficulty": -0.29154018868692216, "scenery": 0.33457187143154443, "price": -0.2805417640134692}, "pacePreference": 0.4492451485432685};
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A", modernShotModel: true, weather: {"kind": "clear", "temperatureF": 59, "windMph": 19, "rainInches": 0, "carryMultiplier": 0.97, "dispersionMultiplier": 1.1440000000000001, "paceMultiplier": 1, "environment": {"version": 1, "mode": "directional", "speedMph": 19, "bearingDegrees": 186}} });
  const recentOutcomes = [{"from": {"x": 102.405774, "y": 4.133822}, "rest": {"x": 81.923046, "y": 8.065861}, "sharedOutcome": {"collision": {"kind": "none"}, "ruling": {"status": "in_play", "penaltyKind": "none", "penaltyStrokes": 0, "penaltyComponentId": null, "penaltyAreaClassification": null, "referencePoint": null, "crossingPoint": null}}, "club": "Pitching Wedge", "penaltyStrokes": 0, "aim": {"x": 85, "y": 7}, "lieBefore": "rough", "lieAfter": "fairway"}, {"from": {"x": 81.923046, "y": 8.065861}, "rest": {"x": 6, "y": 11.736768}, "sharedOutcome": {"collision": {"kind": "none"}, "ruling": {"status": "penalty", "penaltyKind": "penalty_area", "penaltyStrokes": 1, "penaltyComponentId": 4, "penaltyAreaClassification": "red", "referencePoint": {"x": 10, "y": 11.736767637540128}, "crossingPoint": {"x": 10, "y": 11.736767637540128}}}, "club": "Driver", "penaltyStrokes": 1, "aim": {"x": 12, "y": 9}, "lieBefore": "fairway", "lieAfter": "tee"}] as LiveShotOutcome[];
  const from = {"x": 6, "y": 11.736768}, lie = "tee";
  const hole = course.holes[1];
  const intent = followUpIntent({ course, hole, capabilities, personality, snapshot, from, lie, shotNumber: 5, recentOutcomes });
  const samples = Array.from({ length: 32 }, (_, i) => resolveLiveShot({ snapshot, capabilities, holeId: "hole-2", from, lie, intent, shotNumber: 6, seed: (3714463116 + Math.imul(i, 0x9e3779b9)) >>> 0 }));
  expect(intent.facts.some(fact => fact.detail.includes("short-game:post-relief"))).toBe(true);
  expect(samples.filter(shot => shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none").length).toBeLessThanOrEqual(3);
  expect(samples[0].penaltyStrokes).toBe(0);
  expect(samples[0].sharedOutcome?.collision.kind).toBe("none");
});

it("returns to fairway before another short rough chip", () => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  const capabilities: GolferCapabilities = {"version": 1, "seed": 2536715185, "power": 62.90819566648128, "accuracy": 66.53880209552054, "irons": 60.485320377630885, "shortGame": 62.65788670398634, "recovery": 63.66299471845467, "consistency": 59.27629670881907, "riskTolerance": 0.6080231275141161, "challengeSeeking": 0.5453555423120462, "sceneryAffinity": 0.6563827629573643, "valueSensitivity": 0.45829712247475984, "riskStyle": "balanced", "strengths": ["accuracy", "recovery"], "weaknesses": ["consistency", "irons"]};
  const personality: Personality = {"skill": 0.7070000059530139, "consistency": 0.6790595688298344, "patience": 0.6056177794001997, "spendPropensity": 0.525778402723372, "prefs": {"difficulty": 0.40554595461115245, "scenery": 0.3127655259147286, "price": 0.08340575505048037}, "pacePreference": 0.7792081543430686};
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A", modernShotModel: true, weather: {"kind": "cloudy", "temperatureF": 57, "windMph": 16, "rainInches": 0, "carryMultiplier": 0.9775, "dispersionMultiplier": 1.108, "paceMultiplier": 1, "environment": {"version": 1, "mode": "directional", "speedMph": 16, "bearingDegrees": 210}} });
  const recentOutcomes = [{"from": {"x": 100.156036, "y": 55.84737}, "rest": {"x": 102.264462, "y": 56.120273}, "sharedOutcome": {"collision": {"kind": "none"}, "ruling": {"status": "in_play", "penaltyKind": "none", "penaltyStrokes": 0, "penaltyComponentId": null, "penaltyAreaClassification": null, "referencePoint": null, "crossingPoint": null}}, "club": "Chip", "penaltyStrokes": 0, "aim": {"x": 100.956, "y": 55.856}, "lieBefore": "rough", "lieAfter": "rough"}, {"from": {"x": 102.264462, "y": 56.120273}, "rest": {"x": 97.347804, "y": 58.205895}, "sharedOutcome": {"collision": {"kind": "none"}, "ruling": {"status": "in_play", "penaltyKind": "none", "penaltyStrokes": 0, "penaltyComponentId": null, "penaltyAreaClassification": null, "referencePoint": null, "crossingPoint": null}}, "club": "Chip", "penaltyStrokes": 0, "aim": {"x": 98.569, "y": 57.651}, "lieBefore": "rough", "lieAfter": "rough"}] as LiveShotOutcome[];
  const from = {"x": 97.347804, "y": 58.205895}, lie = "rough";
  const hole = course.holes[17];
  const intent = followUpIntent({ course, hole, capabilities, personality, snapshot, from, lie, shotNumber: 3, recentOutcomes });
  const samples = Array.from({ length: 32 }, (_, i) => resolveLiveShot({ snapshot, capabilities, holeId: "hole-18", from, lie, intent, shotNumber: 4, seed: (501650306 + Math.imul(i, 0x9e3779b9)) >>> 0 }));
  expect(intent.club).toBe("Pitching Wedge");
  expect(samples.filter(shot => shot.lieAfter === "fairway").length).toBeGreaterThanOrEqual(30);
  expect(samples.filter(shot => shot.penaltyStrokes || shot.sharedOutcome?.collision.kind !== "none").length).toBeLessThanOrEqual(2);
  expect(Math.hypot(samples[0].rest.x - hole.green!.x, samples[0].rest.y - hole.green!.y)).toBeLessThan(Math.hypot(from.x - hole.green!.x, from.y - hole.green!.y) - 4);
});
