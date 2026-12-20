import { describe, expect, it } from "vitest";
import { parklandMineralTrail, sampleMineralFleck } from "./parklandMineralTrail";

describe("Parkland mineral seams", () => {
  it("places bounded, broken, tapering pockets several tiles along one direction", () => {
    const source = { x: 20, y: 20 };
    const trail = parklandMineralTrail(source, 424243, () => true);
    expect(trail).toEqual(parklandMineralTrail(source, 424243, () => true));
    expect(trail.length).toBeGreaterThan(15);
    expect(trail.length).toBeLessThanOrEqual(20);
    const seam = trail.slice(0, 15);
    for (const chip of trail.slice(15)) {
      expect(seam.some(p => p.radius > chip.radius &&
        Math.hypot(p.x - chip.x, p.y - chip.y) < p.radius + chip.radius + .05)).toBe(true);
    }
    const distance = (p: { x: number; y: number }) => Math.hypot(p.x - 20.5, p.y - 20.5);
    expect(Math.max(...trail.map(distance))).toBeGreaterThan(5);
    expect(Math.max(...trail.map(distance))).toBeLessThan(6.5);
    const near = seam.slice(0, 6), far = seam.slice(-2);
    expect(far.reduce((sum, p) => sum + p.radius, 0) / far.length)
      .toBeLessThan(near.reduce((sum, p) => sum + p.radius, 0) / near.length);
    const direction = { x: trail[0].x - 20.5, y: trail[0].y - 20.5 };
    expect(trail.every(p => (p.x - 20.5) * direction.x + (p.y - 20.5) * direction.y > 0)).toBe(true);
    for (const p of trail) {
      expect(sampleMineralFleck(p, p.x, p.y)).toBeGreaterThan(0);
      expect(sampleMineralFleck(p, p.x + 1, p.y + 1)).toBeLessThan(0);
    }
  });

  it("never jumps a protected barrier or spends detail at every outcrop", () => {
    const source = { x: 20, y: 20 };
    const open = (x: number, y: number) => x >= 19 && x <= 21 && y >= 19 && y <= 21;
    const trail = parklandMineralTrail(source, 424243, open);
    expect(trail.length).toBeLessThan(15);
    for (const p of trail) {
      for (let y = Math.floor(p.y - p.radius); y <= Math.floor(p.y + p.radius); y++) {
        for (let x = Math.floor(p.x - p.radius); x <= Math.floor(p.x + p.radius); x++) expect(open(x, y)).toBe(true);
      }
    }
    expect(parklandMineralTrail(source, 424242, () => true)).toEqual([]);
    expect(parklandMineralTrail(source, 424243, () => false)).toEqual([]);
  });
});
