import { describe, expect, it } from "vitest";
import { buildGrassInks, GRASS_CUTS, GRASS_SIZE, grassInk } from "./parklandGrass";
import { buildLandscapeComponents } from "./landscapeGeometry";
import { parklandGreenCollar } from "./parklandGreenCollar";
import { createWasteAreaFieldCache } from "./wasteAreaField";
import type { Terrain } from "../models/types";

describe("Parkland grass finishes", () => {
  it("rebuilds the same wrapped ink after an edit, with quieter maintained surfaces", () => {
    const inks = buildGrassInks();
    const means = new Map<string, number>();
    for (const cut of GRASS_CUTS) {
      const pixels = inks[cut];
      expect(pixels.length).toBe(GRASS_SIZE ** 2 * 4);
      expect(Buffer.compare(Buffer.from(pixels), Buffer.from(grassInk(cut)))).toBe(0);
      const alpha = pixels.filter((_, i) => i % 4 === 3);
      const average = alpha.reduce((a, b) => a + b) / alpha.length;
      means.set(cut, average);
      // Wrapped seams should have the same coverage as the interior.
      const sides = alpha.filter((_, i) => i % GRASS_SIZE === 0 || i < GRASS_SIZE);
      expect(Math.abs(sides.reduce((a, b) => a + b) / sides.length - average)).toBeLessThan(4);
    }
    expect(means.get("rough")).toBeGreaterThan(2 * means.get("tee")!);
    expect(means.get("deep_rough")).toBeGreaterThan(means.get("rough")!);
    expect(means.get("fairway")).toBeLessThan(means.get("tee")!);
    expect(inks).not.toHaveProperty("green");
  });

  it("follows the joined apron without internal seams, edge overflow or a path crossing", () => {
    const tiles = Array<Terrain>(81).fill("rough");
    for (let y = 3; y <= 5; y++) for (let x = 3; x <= 5; x++) tiles[y * 9 + x] = "green";
    const components = buildLandscapeComponents(tiles, 9, 9);
    const visible = [...tiles];
    visible[4 * 9 + 6] = "path";
    const apron = parklandGreenCollar(components, visible, 9, 9, p => p, true);
    expect(apron.indices.length).toBeGreaterThan(300);
    for (let i = 0; i < apron.positions.length; i += 2) {
      const x = apron.positions[i], y = apron.positions[i + 1];
      expect(Math.max(Math.abs(x - 4.5), Math.abs(y - 4.5))).toBeGreaterThan(1);
      if (y > 4 && y < 5) expect(x).toBeLessThanOrEqual(6);
    }
    expect(parklandGreenCollar(components, visible, 9, 9, p => p, false).indices.length).toBe(0);
    visible[40] = "sand";
    expect(parklandGreenCollar(components, visible, 9, 9, p => p, true).indices.length).toBe(0);
  });

  it("drops the gravel variant on a palette change without changing its coverage", () => {
    const read = createWasteAreaFieldCache();
    const cells = ["waste_area", "waste_area"] as const;
    const field = (standard: boolean, stripes = false) => read(cells, 2, "high", 0x9f8153, stripes, standard)!.pixels;
    const normal = field(true);
    const alternate = field(false);
    expect(alternate).not.toEqual(normal);
    expect(alternate.filter((_, i) => i % 4 === 3)).toEqual(normal.filter((_, i) => i % 4 === 3));
    expect(field(true, true)).toEqual(field(false, true));
  });
});
