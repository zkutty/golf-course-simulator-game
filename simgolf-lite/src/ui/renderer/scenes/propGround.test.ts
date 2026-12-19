import type { Graphics } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_STATE } from "../../../game/gameState";
import { placementFeedback } from "../../../game/render/placementFeedback";
import { DECORATION_KINDS, decorationTiles, decorationVisual } from "../../../game/models/decorations";
import type { Decoration, DecorationKind, Terrain } from "../../../game/models/types";
import { ISO_ROTATIONS, isoToWorld, worldToIso, type IsoRotation } from "../../../game/render/iso";
import { PROPERTY_ASSET_SPECS } from "../../../game/property/property";
import type { RenderSnapshot } from "../RenderSnapshot";
import { drawStoneContact } from "./fairwayTreeDetail";
import { drawCrossing } from "./timberCrossing";
import { drawPropertyGround } from "./propertyGround";
import { decorationLift, propGround } from "./propGround";

function recording() {
  const calls = {
    position: { set: vi.fn() }, ellipse: vi.fn(), circle: vi.fn(), moveTo: vi.fn(),
    lineTo: vi.fn(), fill: vi.fn(), stroke: vi.fn(), poly: vi.fn(), rect: vi.fn(),
  };
  return { calls, pen: calls as unknown as Graphics };
}
function item(kind: DecorationKind, x = 2, y = 2): Decoration {
  return { x, y, kind, rotation: 0, origin: "player" };
}
function plot(rotation: IsoRotation, decorations: Decoration[], terrain: Terrain = "fairway") {
  const tiles = Array<Terrain>(49).fill("fairway");
  tiles[16] = terrain;
  const course = { ...DEFAULT_STATE.course, width: 7, height: 7, tiles, decorations,
    elevations: Array<number>(49).fill(0), buildings: [], obstacles: [] };
  return { course, effectiveTiles: tiles, surfaceHeightAt: () => 0, rotation,
    graphicsQuality: "high" } as unknown as RenderSnapshot;
}

describe("object contact with the ground", () => {
  it.each(ISO_ROTATIONS)("clips planting and furniture to their side of protected ground at %i°", rotation => {
    const flower = item("flower_bed");
    const state = plot(rotation, [flower]);
    state.course.tiles[17] = "green";
    const ground = propGround(state);
    const art = recording();
    ground.furnish(art.pen, flower, { x: 0, y: 0 });
    expect(art.calls.fill).toHaveBeenCalledTimes(2);
    for (const [x,y] of art.calls.lineTo.mock.calls) expect(isoToWorld(x,y,rotation).x).toBeLessThan(3);
    const bench = item("bench");
    const benchArt = recording();
    ground.furnish(benchArt.pen, bench, { x: 0, y: 0 });
    expect(benchArt.calls.fill).toHaveBeenCalledTimes(2);
    const path = plot(rotation, [bench]);
    path.course.tiles[17] = "path";
    const joined = recording();
    propGround(path).furnish(joined.pen, bench, { x: 0, y: 0 });
    expect(joined.calls.fill).toHaveBeenCalledTimes(3);
    const edge = Math.max(...joined.calls.lineTo.mock.calls.map(([x,y]) => isoToWorld(x,y,rotation).x));
    expect(edge).toBeCloseTo(3.28);
    const chip = recording();
    drawStoneContact(chip.pen, state, 2, 2);
    const center = worldToIso(2.5, 2.5, 0, rotation);
    expect(chip.calls.position.set).toHaveBeenCalledWith(center.x, center.y);
    for (const [x, y] of chip.calls.ellipse.mock.calls) {
      const pt = isoToWorld(x, y, rotation);
      expect(Math.hypot(pt.x, pt.y)).toBeLessThan(.5);
    }
  });

  it("connects rails across shared midpoints and releases the joint after removal", () => {
    const left = item("fence"), right = item("fence", 3);
    for (const rot of ISO_ROTATIONS) {
      const ground = propGround(plot(rot, [left, right]));
      const seam = worldToIso(3, 2.5, 0, rot);
      for (const piece of [left, right]) {
        const rails = recording(), contact = recording();
        ground.fence(rails.pen, contact.pen, piece, ground.adjacent(piece, "fence"));
        expect(rails.calls.lineTo).toHaveBeenCalledWith(seam.x, seam.y - 13);
        expect(contact.calls.ellipse).toHaveBeenCalledTimes(1);
      }
    }
    expect(propGround(plot(0, [right])).adjacent(right, "fence")).toEqual([]);
  });

  it("keeps both dry approaches, skips flooded sites and bounds high-detail work", () => {
    for (const kind of DECORATION_KINDS) {
      const piece = item(kind);
      const state = plot(0, [piece]);
      const high = recording(), low = recording(), wet = recording();
      const paint = (g: Graphics, frame: RenderSnapshot) => {
        const ground = propGround(frame);
        if (kind === "bridge" || kind === "boardwalk") {
          ground.banks(g, decorationTiles(piece), kind === "boardwalk");
        } else ground.furnish(g, piece, { x: 0, y: 0 });
      };
      paint(high.pen, state);
      paint(low.pen, { ...state, graphicsQuality: "low" });
      const flooded = plot(0, [piece], "water");
      flooded.course.tiles.fill("water");
      paint(wet.pen, flooded);
      expect(high.calls.fill.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(high.calls.lineTo.mock.calls.length).toBeGreaterThan(low.calls.lineTo.mock.calls.length);
      expect(wet.calls.fill).not.toHaveBeenCalled();
    }
  });

  it("keeps small furniture in scale with the bench and uses the same width in the preview", () => {
    const { course } = plot(0, []);
    course.estate = undefined;
    const widths = new Map<DecorationKind, number>();
    for (const kind of DECORATION_KINDS) {
      const tool = item(kind);
      const preview = placementFeedback(course, tool, {
        tool: { kind: "decor", item: tool, free: false }, seed: 9, cash: 999999, reputation: 100, multiplier: 1,
      });
      const visual = decorationVisual(tool, "parkland");
      expect(preview?.width).toBe(visual.scale);
      expect(decorationLift(kind)).toBeLessThan(16);
      widths.set(kind, visual.scale);
    }
    expect(widths.get("bin")!).toBeLessThan(widths.get("bench")! / 3);
    expect(widths.get("lamp")!).toBeLessThan(widths.get("parked_cart")! / 2);
  });

  it("keeps ground details inside their property on every turn without changing the asset", () => {
    for (const spec of Object.values(PROPERTY_ASSET_SPECS)) {
      const asset = { id: spec.kind, name: spec.label, x: 3, y: 5, kind: spec.kind, category: spec.category,
        tier: 1 as const, width: spec.footprint[0], height: spec.footprint[1], capacity: 0, enabled: true,
        condition: 1, price: 0 };
      const frozen = Object.freeze(asset);
      for (const rotation of ISO_ROTATIONS) for (const theme of ["parkland","desert","links"]) {
        const art = recording();
        drawPropertyGround(art.pen, frozen, 0, rotation, theme === "desert", theme === "links", true);
        expect(art.calls.fill).toHaveBeenCalled();
        for (const [points] of art.calls.poly.mock.calls) {
          for (let i=0; i<points.length; i+=2) {
            const p = isoToWorld(points[i], points[i+1], rotation);
            expect(p.x).toBeGreaterThanOrEqual(asset.x - 1e-6);
            expect(p.y).toBeGreaterThanOrEqual(asset.y - 1e-6);
            expect(p.x).toBeLessThanOrEqual(asset.x + asset.width + 1e-6);
            expect(p.y).toBeLessThanOrEqual(asset.y + asset.height + 1e-6);
          }
        }
      }
    }
  });
});

it.each(["bridge","boardwalk"] as const)("keeps %s footings at both banks, with a theme-specific finish", kind => {
  const palettes = new Set<string>();
  for (const theme of ["parkland","links","desert"] as const) {
    const art = recording(), shadow = recording();
    drawCrossing(art.pen, kind, {x:2, y:2, w:5, d:1}, 0, () => 0, theme, shadow.pen);
    palettes.add(JSON.stringify(art.calls.fill.mock.calls));
    const cast = shadow.calls.poly.mock.calls[0][0] as number[];
    const last = cast.length / 2 - 2;
    for (const [x,k] of [[2.5,0],[6.5,last]]) {
      const p = worldToIso(x,2.5,0,0);
      const opposite = cast.length - k - 2;
      expect((cast[k]+cast[opposite])/2).toBeCloseTo(p.x+1);
      expect((cast[k+1]+cast[opposite+1])/2).toBeCloseTo(p.y+.56);
    }
  }
  expect(palettes.size).toBe(3);
});

it("grounds fixtures on waste ground without painting a pad on a path", () => {
  const fixture = item("bench");
  for (const terrain of ["waste_area","sand","path","green","tee","wetland","water"] as const) {
    const g = recording();
    propGround(plot(0,[fixture],terrain)).furnish(g.pen,fixture,{x:0,y:0});
    expect(g.calls.fill).toHaveBeenCalledTimes(terrain === "waste_area" || terrain === "sand" ? 2 : 0);
  }
});
