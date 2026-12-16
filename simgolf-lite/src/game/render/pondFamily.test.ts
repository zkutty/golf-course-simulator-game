import { describe, expect, it } from "vitest";
import type { Course, Terrain } from "../models/types";
import { disturbPool, findMallardPool, mallardPosition } from "./pondFamily";

function pond() {
  const tiles: Terrain[] = new Array(20 * 20).fill("rough");
  for (let y = 4; y <= 8; y++) for (let x = 4; x <= 8; x++) tiles[20 * y + x] = "water";
  return { width: 20, height: 20, tiles, theme: "parkland",
    holes: [{ green: { x: 4, y: 1 }, tee: { x: 17, y: 14 } }] } as unknown as Course;
}
describe("pond family", () => {
  it("selects a quiet shore pocket, avoiding dry ground, other biomes and crossings", () => {
    const course = pond();
    expect(findMallardPool(course, course.tiles)).toEqual({ x: 6, y: 6 });
    expect(findMallardPool({ ...course, theme: "desert" }, course.tiles)).toBeNull();
    expect(findMallardPool({ ...course, decorations: [{ kind: "bridge", x: 5, y: 6, rotation: 0, span: 3 }] }, course.tiles)).toBeNull();
    expect(findMallardPool(course, course.tiles.map(() => "rough"))).toBeNull();
  });
  it("alerts the leader before followers, stays in water and resumes the original circuit", () => {
    const center = { x: 6, y: 6 };
    expect(disturbPool(center, { x: 13, y: 7 }, 2)).toBeNull();
    const alert = disturbPool(center, { x: 2, y: 6 }, 2);
    expect(mallardPosition(center, 0, 2.2, alert).x).toBeGreaterThan(mallardPosition(center, 0, 2.2, null).x);
    expect(mallardPosition(center, 2, 2.2, alert)).toEqual(mallardPosition(center, 2, 2.2, null));
    for (let i = 0; i < 3; i++) {
      for (let ms = 0; ms < 40_000; ms += 50) {
        const p = mallardPosition(center, i, ms / 1_000, alert);
        expect(Math.hypot(p.x - 6, p.y - 6)).toBeLessThan(1.7);
      }
      expect(mallardPosition(center, i, 11, alert)).toEqual(mallardPosition(center, i, 11, null));
    }
  });
});
