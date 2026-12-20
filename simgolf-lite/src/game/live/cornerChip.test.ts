import { expect, it } from "vitest";
import type { Course } from "../models/types";
import { createFlatGreenSurfaceV1, createGreenProgram, createHealthyGreenLocalState } from "../greens/greenSurface";
import { createGolferCapabilities } from "./capabilities";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

it("checks a softer chip across a flat corner without changing the physical lie", () => {
  const course: Course = { name: "Cross-green return", width: 220, height: 140, yardsPerTile: 10,
    tiles: new Array(220 * 140).fill("rough"), elevations: new Array(220 * 140).fill(1),
    holes: [{ id: "hole-7", tee: { x: 108, y: 60 }, green: { x: 86, y: 60 }, parMode: "MANUAL", parManual: 4 }],
    obstacles: [], buildings: [], baseGreenFee: 60, condition: .75 };
  course.tiles[60 * 220 + 86] = "green";
  course.tiles[60 * 220 + 88] = course.tiles[60 * 220 + 89] = "fairway";
  course.greenSurface = createFlatGreenSurfaceV1();
  course.greenProgram = createGreenProgram("balanced");
  course.greenLocalState = createHealthyGreenLocalState(course);
  const personality = {"skill": 0.44007083363831045, "consistency": 0.44205921021290123, "patience": 0.3662782005500049, "spendPropensity": 0.626639641886577, "prefs": {"difficulty": -0.32882752452045677, "scenery": 0.41250249993987387, "price": -0.24762988143600526}, "pacePreference": 0.6289281535148621};
  const capabilities = createGolferCapabilities({ personality, seed: 348343110 });
  const snapshot = liveCourseSnapshot({ course, capabilities, teeSet: "member", pinRotation: "A", modernShotModel: true,
    weather: { kind: "rain", temperatureF: 53, windMph: 11, rainInches: .12, carryMultiplier: .9603,
      dispersionMultiplier: 1.1004, paceMultiplier: 1.08,
      environment: { version: 1, mode: "directional", speedMph: 11, bearingDegrees: 36 } } });
  const from = { x: 85.054946, y: 58.98414 };
  const hole = course.holes[0];
  const args = { course, snapshot, capabilities, personality, from, hole: { ...hole, tee: from },
    holeId: "hole-7", shotNumber: 3, lie: "rough" as const };
  const selected = followUpIntent(args);
  expect(selected.club).toBe("Chip");
  expect(selected.flightProfile).toBe("high");
  const bump = { ...selected, target: { x: 85.9479999388229, y: 59.920952564585185 },
    style: "chip" as const, flightProfile: "low" as const, power: .603309 };
  const distance = (p: typeof from) => Math.hypot(p.x - 86, p.y - 60);
  let long = 0, oldLong = 0, greens = 0, oldGreens = 0;
  for (let i = 0; i < 128; i++) {
    const seed = (0x61709c45 + Math.imul(i, 0x9e3779b9)) >>> 0;
    const old = resolveLiveShot({ ...args, intent: bump, seed });
    const shot = resolveLiveShot({ ...args, intent: selected, seed });
    const green = shot.lieAfter === "green";
    greens += Number(green);
    oldGreens += Number(old.lieAfter === "green");
    oldLong += Number(old.lieAfter !== "green" && distance(old.rest) >= distance(from));
    long += Number(!green && distance(shot.rest) >= distance(from));
    expect(shot.sharedOutcome?.motion?.physicalRest.point).toEqual(shot.rest);
    expect(shot.finalPosition).toEqual(shot.rest);
    expect(shot.ruling?.status).toBe("in_play");
    expect(shot.relief?.status).toBe("not_required");
    expect(shot.lieAfter).toBe(course.tiles[Math.floor(shot.rest.y) * course.width + Math.floor(shot.rest.x)]);
  }
  expect(greens).toBeLessThan(128);
  expect(greens).toBeGreaterThanOrEqual(oldGreens);
  expect(long).toBeLessThan(oldLong);
});
