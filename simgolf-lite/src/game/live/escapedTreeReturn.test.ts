import { expect, it } from "vitest";
import type { GolferCapabilities, ShotIntent } from "./m47Types";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// Frozen championship tee escape, with its original golfer and crosswind.
const capabilities: GolferCapabilities = {"version": 1, "seed": 2486382328, "power": 75.02678927830209, "accuracy": 73.2109459758403, "irons": 72.68788085401393, "shortGame": 62.540749896530336, "recovery": 71.7755265111891, "consistency": 53.50264446076533, "riskTolerance": 0.4183787810970453, "challengeSeeking": 0.366114368354865, "sceneryAffinity": 0.6919910827465355, "valueSensitivity": 0.6349965525744483, "riskStyle": "balanced", "strengths": ["power", "accuracy"], "weaknesses": ["consistency", "shortGame"]};
const personality = {"skill": 0.8450572847900912, "consistency": 0.62, "patience": 0.38474910940974955, "spendPropensity": 0.7697892431542277, "prefs": {"difficulty": -0.22745598656125365, "scenery": 0.3839821654930711, "price": -0.2699931051488966}, "pacePreference": 0.536605741409585};

it.each(["recorded", "planned"])("opens a third-shot lane after the %s tee escape beside another crown", route => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = { ...course.holes[6], tee: { x: 6, y: 23 } };
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: {"kind": "cloudy", "temperatureF": 59, "windMph": 16, "rainInches": 0, "carryMultiplier": 0.9775, "dispersionMultiplier": 1.108, "paceMultiplier": 1, "environment": {"version": 1, "mode": "directional", "speedMph": 16, "bearingDegrees": 162}} });
  const initial = { course, hole, holeId: hole.id!, snapshot, capabilities, personality, from: hole.tee!, lie: "tee" };
  const drive: ShotIntent = { id: "drive", from: hole.tee!, target: { x: 60, y: 27 }, kind: "positional",
    club: "5 Iron", power: .98, technique: "normal", flightProfile: "standard", style: "straight_run",
    expectedStrokes: 1, variance: 0, hazardRisk: 0, nextShotQuality: 0, facts: [] };
  const first = resolveLiveShot({ ...initial, shotNumber: 1, seed: 2012442290, intent: drive });
  expect(first.sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
  const recovery = { ...initial, from: first.rest, lie: first.lieAfter, shotNumber: 1,
    recentOutcomes: [first], obstacleRecoveryContext: true };
  // Replay the original wedge to keep exercising the exact third-shot lie,
  // even when the live planner chooses another gap beside the first tree.
  const recorded: ShotIntent = { ...drive, id: "recorded-escape", kind: "recovery", from: first.rest,
    target: { x: 6.888163553590007, y: 25.094654975725504 },
    club: "Pitching Wedge", power: .25, flightProfile: "low" };
  const second = resolveLiveShot({ ...recovery, shotNumber: 2, seed: 711194269,
    intent: route === "recorded" ? recorded : followUpIntent(recovery) });
  if (route === "recorded") expect(second.rest).toEqual({ x: 6.753299, y: 26.115884 });
  expect(second.penaltyStrokes).toBe(0);
  expect(second.rest).toEqual(second.sharedOutcome?.physicalRest);
  expect(second.sharedOutcome?.collision.kind).toBe("none");
  const returned = { ...initial, from: second.rest, lie: second.lieAfter, shotNumber: 2,
    recentOutcomes: [first, second], obstacleRecoveryContext: false };
  const intent = followUpIntent(returned);
  if (route === "recorded") expect(intent.facts).toContainEqual({ code: "context", detail: "escape:tree-return-clearance" });
  const third = resolveLiveShot({ ...returned, shotNumber: 3, seed: 3813443722, intent });
  expect(third.sharedOutcome?.collision.kind).toBe("none");
  expect(third.penaltyStrokes).toBe(0);
  expect(third.rest).toEqual(third.sharedOutcome?.physicalRest);
  expect(Math.hypot(third.rest.x - second.rest.x, third.rest.y - second.rest.y)).toBeGreaterThan(2);
  const next = { ...returned, from: third.rest, lie: third.lieAfter, shotNumber: 3, recentOutcomes: [second, third] };
  const fourth = resolveLiveShot({ ...next, shotNumber: 4, seed: 229633117, intent: followUpIntent(next) });
  expect(fourth.sharedOutcome?.collision.kind).toBe("none");
  expect(fourth.penaltyStrokes).toBe(0);
  expect(fourth.rest.x).toBeGreaterThan(third.rest.x + 10);
  expect(snapshot.obstacles).toEqual(course.obstacles);
  // A clean shot without preceding tee contact retains its normal selection.
  const ordinary = followUpIntent({ ...returned, recentOutcomes: [second] });
  expect(ordinary.facts).not.toContainEqual({ code: "context", detail: "escape:tree-return-clearance" });
});
