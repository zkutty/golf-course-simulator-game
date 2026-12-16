import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../models/defaults";
import { crossingSurface } from "./crossingSurface";
import { decorationTiles } from "../models/decorations";
import type { Decoration } from "../models/types";

describe("crossing surface", () => {
  it.each(["bridge", "boardwalk"] as const)("grounds %s users on both banks across water in each direction", kind => {
    for (const rotation of [0, 1, 2, 3] as const) {
      const crossing: Decoration = { x: 10, y: 10, rotation, span: 3, kind, origin: "player" };
      const marks = decorationTiles(crossing);
      const ground = (x: number, y: number) => x === 10.5 && y === 10.5 ? 1
        : x === marks[4].x + .5 && y === marks[4].y + .5 ? 3 : -2;
      const sample = crossingSurface({ ...DEFAULT_COURSE, decorations: [crossing] }, ground);
      const elevations = marks.map(p => sample(p.x + .5, p.y + .5));
      expect(elevations[0]).toBe(1);
      expect(elevations[4]).toBe(3);
      expect(elevations[2]).toBeCloseTo(kind === "bridge" ? 2.825 : 2);
      expect(sample(2.5, 2.5)).toBe(-2);
    }
  });
});
