import { describe, expect, it } from "vitest";
import type { GolferRenderData, Segment } from "./types";
import { DEFAULT_COURSE } from "../models/defaults";
import { easeCartTravel, giveCartRoom, cartPassengers, mobilityPresentation } from "./mixedCompany";

function leg(kind: Segment["kind"], x: number, to: number, resolvedMode?: "walk" | "riding_cart"): Segment {
  return { kind, from: { x, y: 4 }, to: { x: to, y: 4 }, dur: 1, holeIndex: 0,
    ...(resolvedMode ? { mobility: { requestedMode: "riding_cart", resolvedMode, minutesSaved: 0, offPathTiles: 0 } } : {}) };
}

describe("real mobility presentation", () => {
  it("accelerates from pickup and brakes for parking without stopping at every waypoint", () => {
    const segments = [leg("walk", 0, 10, "riding_cart"), leg("walk", 10, 20, "riding_cart"), leg("walk", 20, 30, "walk")];
    const before = JSON.stringify(segments);
    const sample = (segIndex: number, segT: number) => {
      const row = { x: (segIndex + segT) * 10, y: 4, segT } as GolferRenderData;
      easeCartTravel({ segments, segIndex }, row);
      return row.x;
    };
    expect(sample(0, 0)).toBe(0);
    expect(sample(0, .05)).toBeLessThan(.2);
    expect(sample(0, .98)).toBeCloseTo(9.8);
    expect(sample(1, .02)).toBeCloseTo(10.2);
    expect(sample(1, .95)).toBeGreaterThan(19.8);
    expect(sample(1, 1)).toBe(20);
    expect(sample(2, .1)).toBeCloseTo(21);
    for (let i = 1; i <= 100; i++) expect(sample(0, i / 100)).toBeGreaterThan(sample(0, (i - 1) / 100));
    expect(JSON.stringify(segments)).toBe(before);
  });

  it("parks a rental through walking connections and shots and resumes only proven riding", () => {
    const segments = [leg("walk", 2, 3, "walk"), leg("walk", 3, 12, "riding_cart"),
      leg("walk", 12, 15, "walk"), leg("pause", 15, 15), leg("flight", 15, 18), leg("walk", 15, 18, "riding_cart")];
    const before = JSON.stringify(segments);
    expect(mobilityPresentation({ segments, segIndex: 0 }, "riding_cart")).toEqual({ mobilityTravelMode: "walk", mobilityUnitX: 3, mobilityUnitY: 4, mobilityParkedDirection: { x: 9, y: 0 } });
    expect(mobilityPresentation({ segments, segIndex: 1 }, "riding_cart")).toEqual({ mobilityTravelMode: "riding_cart", mobilityUnitX: undefined, mobilityUnitY: undefined });
    for (const segIndex of [2, 3, 4]) expect(mobilityPresentation({ segments, segIndex }, "riding_cart"))
      .toEqual({ mobilityTravelMode: "walk", mobilityUnitX: 12, mobilityUnitY: 4, mobilityParkedDirection: { x: 9, y: 0 } });
    expect(mobilityPresentation({ segments, segIndex: 5 }, "riding_cart").mobilityTravelMode).toBe("riding_cart");
    expect(JSON.stringify(segments)).toBe(before);
  });

  it("does not infer a ride or a parking location from legacy or mismatched rental evidence", () => {
    expect(mobilityPresentation({ segments: [leg("walk", 2, 14)], segIndex: 0 }, "riding_cart"))
      .toEqual({ mobilityTravelMode: "walk", mobilityUnitX: undefined, mobilityUnitY: undefined });
    expect(mobilityPresentation({ segments: [leg("walk", 2, 14, "riding_cart")], segIndex: 0 }, "walk").mobilityTravelMode).toBe("walk");
  });

  it("gives passing carts space without stepping into water or moving a golfer at address", () => {
    const course = { ...DEFAULT_COURSE, obstacles: [], buildings: [], decorations: [],
      tiles: DEFAULT_COURSE.tiles.map(() => "fairway" as const), elevations: DEFAULT_COURSE.elevations.map(() => 0) };
    const walker = { x: 8, y: 8.35, dirX: 1, dirY: 0, segKind: "walk", segT: .5 } as GolferRenderData;
    const cart = { ...walker, y: 8, mobilityUnitId: "roadster", mobilityTravelMode: "riding_cart" as const };
    const rows = [cart, { ...walker }, { ...walker, y: 7.65 }, { ...walker, segKind: "pause" as const }];
    giveCartRoom(course, rows);
    [8, 9.12, 6.88, 8.35].forEach((y, i) => expect(rows[i].y).toBeCloseTo(y));
    const wet = { ...course, tiles: DEFAULT_COURSE.tiles.map(() => "water" as const) };
    giveCartRoom(wet, [cart, walker]);
    expect(walker.y).toBe(8.35);
  });

  it("seats only nearby travellers and excludes partners at a different ball or on foot", () => {
    const rider = (id: number, x: number, patch: Partial<GolferRenderData> = {}) => ({ id, x, y: 4, segKind: "walk", mobilityUnitMode: "riding_cart", mobilityTravelMode: "riding_cart", ...patch } as GolferRenderData);
    const riders = [rider(5, 20), rider(2, 4.3), rider(1, 4), rider(3, 4, { mobilityTravelMode: "walk" }), rider(4, 4, { segKind: "flight" })];
    expect(cartPassengers(riders).map(row => row.id)).toEqual([1, 2]);
    expect(riders.map(row => row.id)).toEqual([5, 2, 1, 3, 4]);
  });
});
