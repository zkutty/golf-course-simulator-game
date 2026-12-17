import { expect, it } from "vitest";
import type { GolferCapabilities, LiveShotOutcome } from "./m47Types";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// Frozen rough escapes with the original golfer, strike seed and crosswind.
const cases = [
  {
    strikes: 24, minAdvance: .4,
    hole: 2,
    capabilities: {"version": 1,"seed": 2486382328,"power": 74.99172542179723,"accuracy": 73.2109459758403,"irons": 72.68788085401393,"shortGame": 62.540749896530336,"recovery": 71.70539879817937,"consistency": 53.50264446076533,"riskTolerance": 0.4152230340116082,"challengeSeeking": 0.3617313862917578,"sceneryAffinity": 0.6876478247437626,"valueSensitivity": 0.6326764863403513,"riskStyle": "balanced","strengths": ["power","accuracy"],"weaknesses": ["consistency","shortGame"]},
    personality: {"skill": 0.8450572847900912,"consistency": 0.62,"patience": 0.4817639043647796,"spendPropensity": 0.6102650945913046,"prefs": {"difficulty": -0.23622195068746804,"scenery": 0.37529564948752525,"price": -0.2653529726807028},"pacePreference": 0.5959805590566248},
    weather: {"kind": "cloudy","temperatureF": 57,"windMph": 16,"rainInches": 0,"carryMultiplier": 0.9775,"dispersionMultiplier": 1.108,"paceMultiplier": 1,"environment": {"version": 1,"mode": "directional","speedMph": 16,"bearingDegrees": 210}},
    previous: [{"holeId": "hole-2","shotNumber": 1,"lieBefore": "tee","from": {"x": 103,"y": 8},"rest": {"x": 100.212181,"y": 7.898179},"lieAfter": "rough","penaltyStrokes": 0,"sharedOutcome": {"collision": {"kind": "obstacle","point": {"x": 100.212181,"y": 7.898179},"obstacleType": "tree"}}},{"holeId": "hole-2","shotNumber": 2,"lieBefore": "rough","from": {"x": 100.212181,"y": 7.898179},"rest": {"x": 102.92027,"y": 2.186487},"lieAfter": "rough","penaltyStrokes": 0,"sharedOutcome": {"collision": {"kind": "none"}}}],
    seed: 3354143652,
  },
  {
    strikes: 24, minAdvance: .4,
    hole: 18,
    capabilities: {"version": 1,"seed": 1251430426,"power": 59.97226437316826,"accuracy": 61.03313107217862,"irons": 66.14487586951388,"shortGame": 65.32150006177109,"recovery": 68.7226016864168,"consistency": 64.09186595265857,"riskTolerance": 0.6189880409622789,"challengeSeeking": 0.6220525782823809,"sceneryAffinity": 0.6321550951059908,"valueSensitivity": 0.44043851529248057,"riskStyle": "balanced","strengths": ["recovery","irons"],"weaknesses": ["power","accuracy"]},
    personality: {"skill": 0.6557468361360952,"consistency": 0.708074453305453,"patience": 0.6612489362247288,"spendPropensity": 0.5111261336319148,"prefs": {"difficulty": 0.4134937565587461,"scenery": 0.26431019021198154,"price": 0.11912296941503882},"pacePreference": 0.7046749518625438},
    weather: {"kind": "clear","temperatureF": 59,"windMph": 19,"rainInches": 0,"carryMultiplier": 0.97,"dispersionMultiplier": 1.1440000000000001,"paceMultiplier": 1,"environment": {"version": 1,"mode": "directional","speedMph": 19,"bearingDegrees": 186}},
    previous: [{"holeId": "hole-18","shotNumber": 1,"lieBefore": "tee","from": {"x": 103,"y": 56},"rest": {"x": 100.200626,"y": 56.032693},"lieAfter": "rough","penaltyStrokes": 0,"sharedOutcome": {"collision": {"kind": "obstacle","point": {"x": 100.200626,"y": 56.032693},"obstacleType": "tree"}}},{"holeId": "hole-18","shotNumber": 2,"lieBefore": "rough","from": {"x": 100.200626,"y": 56.032693},"rest": {"x": 101.319925,"y": 54.574943},"lieAfter": "rough","penaltyStrokes": 0,"sharedOutcome": {"collision": {"kind": "none"}}}],
    seed: 1322221087,
  },
  {
    hole: 2,
    strikes: 1,
    minAdvance: 40,
    capabilities: {"version": 1,"seed": 1234652807,"power": 57.487039667617736,"accuracy": 61.55696108182186,"irons": 68.02951269028398,"shortGame": 64.79564097870248,"recovery": 68.04059179323512,"consistency": 69.96603592461724,"riskTolerance": 0.6388026857484402,"challengeSeeking": 0.6001911658277427,"sceneryAffinity": 0.6387814782187342,"valueSensitivity": 0.4771544593013823,"riskStyle": "balanced","strengths": ["consistency","recovery"],"weaknesses": ["power","accuracy"]},
    personality: {"skill": 0.6227877616882325,"consistency": 0.7797382130287588,"patience": 0.6085962472297252,"spendPropensity": 0.4374351266026497,"prefs": {"difficulty": 0.4038471150957048,"scenery": 0.27756295643746853,"price": 0.045691081397235406},"pacePreference": 0.7248714894987642},
    weather: {"kind": "clear","temperatureF": 60,"windMph": 19,"rainInches": 0,"carryMultiplier": 0.97,"dispersionMultiplier": 1.1440000000000001,"paceMultiplier": 1,"environment": {"version": 1,"mode": "directional","speedMph": 19,"bearingDegrees": 273}},
    previous: [{"holeId": "hole-2","shotNumber": 1,"lieBefore": "tee","from": {"x": 103,"y": 8},"rest": {"x": 100.070008,"y": 7.777912},"lieAfter": "rough","penaltyStrokes": 0,"sharedOutcome": {"collision": {"kind": "obstacle","point": {"x": 100.070008,"y": 7.777912},"obstacleType": "tree"}}},{"holeId": "hole-2","shotNumber": 2,"lieBefore": "rough","from": {"x": 100.070008,"y": 7.777912},"rest": {"x": 103.514136,"y": 7.472341},"lieAfter": "rough","penaltyStrokes": 0,"sharedOutcome": {"collision": {"kind": "none"}}}],
    seed: 1207989815,
  },
] as const;

it.each(cases)("keeps useful clearance after a clean rough escape on hole $hole", (fixture) => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const hole = course.holes[fixture.hole - 1];
  const capabilities = fixture.capabilities as unknown as GolferCapabilities;
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "championship", pinRotation: "A",
    modernShotModel: true, weather: fixture.weather });
  const recentOutcomes = fixture.previous as unknown as LiveShotOutcome[];
  const from = recentOutcomes[1].rest;
  const args = { course, hole, snapshot, capabilities, personality: fixture.personality, from,
    lie: "rough", shotNumber: 2, recentOutcomes, obstacleRecoveryContext: false };
  const intent = followUpIntent(args);
  expect(intent.facts).toContainEqual({ code: "context", detail: "escape:tree-return-clearance" });
  for (let index = 0; index < fixture.strikes; index++) {
    const shot = resolveLiveShot({ ...args, holeId: hole.id!, shotNumber: 3, intent,
      seed: (fixture.seed + Math.imul(index, 0x9e3779b9)) >>> 0 });
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    expect(Math.hypot(shot.rest.x - from.x, shot.rest.y - from.y)).toBeGreaterThan(.6);
    expect(Math.hypot(shot.rest.x - hole.green!.x, shot.rest.y - hole.green!.y))
      .toBeLessThan(Math.hypot(from.x - hole.green!.x, from.y - hole.green!.y) - fixture.minAdvance);
  }
});
