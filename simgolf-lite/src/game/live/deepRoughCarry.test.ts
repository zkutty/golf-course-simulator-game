import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createGolferCapabilities } from "./capabilities";
import type { LiveShotOutcome, ShotIntent } from "./m47Types";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

function fixture() {
  const width = 40, height = 25, pin = { x: 20, y: 10 };
  const course: Course = { name: "Long heavy-lie return", width, height,
    tiles: Array(width * height).fill("deep_rough"), elevations: Array(width * height).fill(0),
    holes: [{ id: "return", tee: { x: 1, y: 10 }, green: pin, parMode: "MANUAL", parManual: 3 }],
    obstacles: [{ type: "tree", x: 24.5, y: 11 }], buildings: [], yardsPerTile: 10, baseGreenFee: 60, condition: .8 };
  course.tiles[pin.y * width + pin.x] = "green";
  const personality = { skill: .85, consistency: .85, patience: .5, spendPropensity: .5,
    prefs: { difficulty: 0, scenery: 0, price: 0 } };
  const capabilities = createGolferCapabilities({ personality, seed: 551 });
  const snapshot = liveCourseSnapshot({ course, capabilities, modernShotModel: true, teeSet: "member", pinRotation: "A" });
  return { course, hole: course.holes[0], snapshot, capabilities, personality,
    from: { x: 26.5, y: 10.5 }, lie: "deep_rough", shotNumber: 3, holeId: "return" };
}

it("takes a useful low carry when a long heavy-lie chip cannot reach the green", () => {
  const args = fixture(), pin = args.hole.green!;
  const selected = followUpIntent(args);
  expect(selected.club).toBe("Sand Wedge");
  expect(selected.flightProfile).toBe("low");
  expect(followUpIntent(args)).toEqual(selected);
  // The former reach-constrained option aims inside this small green at
  // maximum legal chip power. Both alternatives keep the same future strikes.
  const fullChip: ShotIntent = { ...selected, club: "Chip", technique: "normal", style: "chip",
    flightProfile: "low", power: 1.15, target: { x: 20.9, y: 10.5 } };
  const measure = (intent: ShotIntent) => {
    let leave = 0, furtherShots = 0, deep = 0, contacts = 0;
    for (let index = 0; index < 120; index++) {
      const first = resolveLiveShot({ ...args, intent, seed: 72001 + Math.imul(index, 7919) });
      expect(first.penaltyStrokes).toBe(0);
      contacts += Number(first.sharedOutcome?.collision.kind !== "none");
      leave += Math.hypot(first.rest.x - pin.x, first.rest.y - pin.y) * args.snapshot.yardsPerTile;
      deep += Number(first.lieAfter === "deep_rough");
      let shot = first;
      const recent: LiveShotOutcome[] = [first];
      for (let next = 1; next <= 4 && !shot.holed && shot.lieAfter !== "green"; next++) {
        furtherShots++;
        const input = { ...args, from: shot.rest, lie: shot.lieAfter, shotNumber: args.shotNumber + next,
          recentOutcomes: recent.slice(-2) };
        shot = resolveLiveShot({ ...input, intent: followUpIntent(input),
          seed: 172001 + Math.imul(index, 7919) + next * 104729 });
        expect(shot.penaltyStrokes).toBe(0);
        recent.push(shot);
      }
      expect(shot.holed || shot.lieAfter === "green").toBe(true);
    }
    return { leave: leave / 120, furtherShots, deep, contacts };
  };
  const current = measure(selected), former = measure(fullChip);
  expect(current.leave).toBeLessThan(former.leave - 6);
  expect(current.deep).toBeLessThanOrEqual(former.deep);
  expect(current.contacts).toBe(0);
  expect(current.furtherShots).toBeLessThan(former.furtherShots - 12);
  expect(resolveLiveShot({ ...args, intent: selected, seed: selected.previewSeed! }).rest).toEqual(selected.previewRest);
});
