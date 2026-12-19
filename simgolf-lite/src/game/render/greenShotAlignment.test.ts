import { describe, expect, it } from "vitest";
import type { Point, Terrain } from "../models/types";
import { ballTerrainAt } from "../geometry/bunkerContact";
import type { ShotMotionEventV1 } from "../rules/shotMotion";
import { greenAddressRenderPoint, greenMotionRenderPoint, greenRenderElevation, greenShotRenderPoint } from "./greenShotAlignment";
import { buildLandscapeComponents, pointInLandscapeRing } from "./landscapeGeometry";
import { isoToWorld, tileCenterIso } from "./iso";

function course(green: readonly Point[], width = 10, height = 10) {
  const tiles: Terrain[] = Array(width * height).fill("rough");
  for (const point of green) tiles[point.y * width + point.x] = "green";
  return { tiles, width, height, obstacles: [] };
}

function onGreen(value: ReturnType<typeof course>, point: Point, quality: "high" | "medium" | "low") {
  return buildLandscapeComponents(value.tiles, value.width, value.height, {
    cornerRadius: quality === "high" ? .4 : .32, cornerSegments: quality === "high" ? 4 : 2,
  }).filter(component => component.terrain === "green").some(component => {
    let inside = false;
    for (const ring of component.rings) if (pointInLandscapeRing(ring, point)) inside = !inside;
    return inside;
  });
}

const event = (kind: ShotMotionEventV1["kind"], point: Point, time: number): ShotMotionEventV1 => ({
  kind, point, time, heightYards: 5, source: "ground", sourceIndex: 0,
});

describe("green shot presentation alignment", () => {
  it.each(["high", "medium", "low"] as const)("aligns both lie directions against the actual %s rounded cut at every rotation", quality => {
    const value = course([{ x: 4, y: 4 }]);
    const before = structuredClone(value);
    for (const rotation of [0, 90, 180, 270] as const) {
      for (const point of [{ x: 4.941, y: 4.03 }, { x: 3.941, y: 4.03 }, { x: 4.8, y: 4.8 }, { x: 3.8, y: 3.8 }]) {
        const render = greenShotRenderPoint(value, point, quality);
        const screen = tileCenterIso(render.x, render.y, 0, rotation);
        const world = isoToWorld(screen.x, screen.y, rotation);
        expect(onGreen(value, world, quality)).toBe(ballTerrainAt(value, point) === "green");
        expect(Math.hypot(render.x - point.x, render.y - point.y)).toBeLessThan(1.2);
      }
    }
    expect(value).toEqual(before);
  });

  it("reproduces the (86,46) cup edge without moving the cup or an already correct ball", () => {
    const value = course([{ x: 86, y: 46 }], 96, 64);
    const rest = { x: 86.941, y: 46.03 };
    const adjusted = greenShotRenderPoint(value, rest);
    expect(adjusted.x).toBeLessThan(86.5);
    expect(onGreen(value, { x: adjusted.x + .5, y: adjusted.y + .5 }, "high")).toBe(true);
    const cup = { x: 86, y: 46 };
    expect(greenShotRenderPoint(value, cup)).toBe(cup);
    expect(greenShotRenderPoint(value, { x: 40.4, y: 32.3 })).toEqual({ x: 40.4, y: 32.3 });
  });

  it("does not treat shared internal green cells as edges, and handles holes and concave seams", () => {
    const value = course([
      { x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 },
      { x: 3, y: 4 }, { x: 5, y: 4 },
      { x: 3, y: 5 }, { x: 4, y: 5 }, { x: 5, y: 5 },
    ]);
    const internal = { x: 3.8, y: 3.01 };
    expect(greenShotRenderPoint(value, internal)).toBe(internal);
    for (const point of [{ x: 5.93, y: 4.1 }, { x: 4.93, y: 4.1 }, { x: 4.75, y: 3.9 }, { x: 3.9, y: 5.9 }]) {
      const adjusted = greenShotRenderPoint(value, point);
      expect(onGreen(value, { x: adjusted.x + .5, y: adjusted.y + .5 }, "high"))
        .toBe(ballTerrainAt(value, point) === "green");
    }
  });

  it("keeps motion continuous through launch, contact and rest, then starts the putt at that exact rest", () => {
    const value = course([{ x: 4, y: 4 }]);
    const from = { x: 1, y: 4 }, landing = { x: 4.7, y: 4.03 }, rest = { x: 4.941, y: 4.03 };
    const events = [event("launch", from, 0), event("first_contact", landing, .72), event("rest", rest, 1)];
    const copy = structuredClone(events);
    for (const anchor of events) {
      const at = greenMotionRenderPoint(value, events, anchor.point, anchor.time);
      expect(at).toEqual(greenShotRenderPoint(value, anchor.point));
      const near = greenMotionRenderPoint(value, events, anchor.point, anchor.time - .000001);
      expect(Math.hypot(at.x - near.x, at.y - near.y)).toBeLessThan(.00001);
    }
    const putt = [event("launch", rest, 0), event("first_contact", rest, 0), event("hole_out", { x: 4, y: 4 }, 1)];
    const end = greenMotionRenderPoint(value, events, rest, 1);
    expect(greenMotionRenderPoint(value, putt, rest, 0)).toEqual(end);
    expect(greenAddressRenderPoint(value, rest, rest)).toEqual(end);
    expect(greenMotionRenderPoint(value, putt, { x: 4, y: 4 }, 1)).toEqual({ x: 4, y: 4 });
    expect(events).toEqual(copy);
  });

  it("retains exact scenery collision and sand, path and water contacts", () => {
    const value = course([{ x: 4, y: 4 }]);
    const edge = { x: 4.941, y: 4.03 };
    const events = [event("launch", { x: 2, y: 4 }, 0), event("collision", edge, .4), event("first_contact", edge, .72), event("rest", edge, 1)];
    expect(greenMotionRenderPoint(value, events, edge, .4)).toEqual(edge);
    for (const terrain of ["water", "wetland", "path", "sand"] as const) {
      value.tiles[4 * value.width + 3] = terrain;
      const point = { x: 3.94, y: 4.03 };
      expect(greenShotRenderPoint(value, point)).toEqual(point);
    }
  });
  it.each([-4, 4])("rebases retained heights on slope %s while preserving lift and fixed anchors", slope => {
    const value = course([{ x: 4, y: 4 }]);
    const point = { x: 4.941, y: 4.03 };
    const adjusted = greenShotRenderPoint(value, point);
    const surface = (x: number, y: number) => 2 + slope * (x - 4.5) + slope / 2 * (y - 4.5);
    const physicalGround = surface(point.x + .5, point.y + .5);
    const adjustedGround = surface(adjusted.x + .5, adjusted.y + .5);
    expect(Math.abs(adjustedGround - physicalGround)).toBeGreaterThan(1);
    for (const lift of [0, .5, 12]) {
      const elevation = greenRenderElevation(point, adjusted, physicalGround + lift, surface);
      expect(elevation).toBeCloseTo(adjustedGround + lift);
      for (const rotation of [0, 90, 180, 270] as const) {
        const shadow = tileCenterIso(adjusted.x, adjusted.y, adjustedGround, rotation);
        const ball = tileCenterIso(adjusted.x, adjusted.y, elevation, rotation);
        expect(shadow.y - ball.y).toBeCloseTo(lift * 8);
      }
    }
    for (const kind of ["collision", "hole_out"] as const) {
      const events = [event("launch", { x: 2, y: 4 }, 0), event(kind, point, 1)];
      const fixed = greenMotionRenderPoint(value, events, point, 1);
      expect(greenRenderElevation(point, fixed, 17, () => { throw Error("fixed anchor sampled"); })).toBe(17);
    }
  });

});
