import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

function fixture(rise = 1, broad = false) {
  const width = 35, height = 25, pin = { x: 16, y: 10 };
  const course: Course = { name: "Uphill carry", width, height,
    tiles: Array(width * height).fill("rough"),
    elevations: Array.from({ length: width * height }, (_, index) => Math.floor(index / width) >= 9 ? rise : 0),
    holes: [{ id: "carry", tee: { x: 3, y: 10 }, green: pin, parMode: "MANUAL", parManual: 3 }],
    obstacles: [], buildings: [], yardsPerTile: 10, baseGreenFee: 60, condition: .8 };
  for (let y = 10 - Number(broad); y <= 10 + Number(broad); y++) {
    for (let x = 16 - Number(broad); x <= 16 + Number(broad); x++) course.tiles[y * width + x] = "green";
  }
  const personality = { skill: .6, consistency: .6, patience: .5, spendPropensity: .5,
    prefs: { difficulty: 0, scenery: 0, price: 0 } };
  const capabilities = createGolferCapabilities({ personality, seed: 551 });
  const snapshot = liveCourseSnapshot({ course, capabilities, modernShotModel: true, teeSet: "member", pinRotation: "A",
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12,
      carryMultiplier: .9603, dispersionMultiplier: 1.1004, paceMultiplier: 1.08 } });
  return { course, hole: course.holes[0], snapshot, capabilities, personality,
    from: { x: 13.713671, y: 7.239945 }, lie: "rough", shotNumber: 3, holeId: "carry" };
}

it("uses physical wedge carry to reduce actual uphill returns under independent strikes", () => {
  const args = fixture();
  const selected = followUpIntent(args);
  expect(selected.club).toBe("Sand Wedge");
  expect(selected.power).toBeLessThan(1);
  const fullChip = { ...selected, club: "Chip", style: "chip" as const, flightProfile: "low" as const,
    target: { x: 16.5, y: 10.5 }, power: 1.15 };
  let arrivals = 0, chipArrivals = 0, leave = 0;
  for (let index = 0; index < 160; index++) {
    const seed = 31001 + Math.imul(index, 7919);
    const wedge = resolveLiveShot({ ...args, intent: selected, seed });
    const chip = resolveLiveShot({ ...args, intent: fullChip, seed });
    arrivals += Number(wedge.holed || wedge.lieAfter === "green");
    chipArrivals += Number(chip.holed || chip.lieAfter === "green");
    leave += Math.hypot(wedge.rest.x - 16, wedge.rest.y - 10) * 10;
    expect(wedge.penaltyStrokes).toBe(0);
    expect(wedge.sharedOutcome?.collision.kind).toBe("none");
  }
  // This counts actual green arrivals, including wedges that miss and need
  // another recovery, rather than treating a club-name change as success.
  expect(arrivals).toBeGreaterThan(chipArrivals + 20);
  expect(leave / 160).toBeLessThan(10);
  expect(resolveLiveShot({ ...args, intent: selected, seed: selected.previewSeed! }).rest).toEqual(selected.previewRest);
  expect(followUpIntent(args)).toEqual(selected);
});

it.each([0, 1, -1])("keeps the ordinary broad-green approach on a %i-level rise", (rise) => {
  const args = fixture(rise, true);
  const selected = followUpIntent(args);
  expect(selected.facts.some(fact => fact.detail.includes("long-green-carry"))).toBe(false);
  for (let index = 0; index < 24; index++) {
    const shot = resolveLiveShot({ ...args, intent: selected, seed: 51001 + Math.imul(index, 7919) });
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.sharedOutcome?.collision.kind).toBe("none");
    expect(shot.holed || shot.lieAfter === "green").toBe(true);
  }
});
