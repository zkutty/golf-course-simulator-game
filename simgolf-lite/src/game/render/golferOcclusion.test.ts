import { describe, expect, it } from "vitest";
import { indexGolferOcclusion, type CanopyOccluder } from "./golferOcclusion";
import { ISO_ROTATIONS, isoToWorld, worldToIso } from "./iso";
import { placeObject } from "./objectPlacement";

function golferAt(x: number, y: number, rotation: typeof ISO_ROTATIONS[number], elevation = 0) {
  const center = isoToWorld(x, y + elevation * 8, rotation);
  return { x: center.x - .5, y: center.y - .5 };
}

const tree: CanopyOccluder = {
  x: 0, y: 80, width: 80, height: 120, anchorX: .5, anchorY: 1, depth: 10,
};

describe("localized live golfer canopy occlusion", () => {
  it("reveals the body and club even when the feet have cleared the crown", () => {
    const covers = indexGolferOcclusion([golferAt(28, 84, 0)], 0, () => 0);
    expect(covers(tree)).toBe(true);
    expect(covers({ ...tree, x: 300 })).toBe(false);
    expect(covers({ ...tree, depth: 0 })).toBe(false);
  });

  it("retains empty crown corners and clears the tree when golfers leave", () => {
    expect(indexGolferOcclusion([golferAt(53, 0, 0)], 0, () => 0)(tree)).toBe(false);
    expect(indexGolferOcclusion([], 0, () => 0)(tree)).toBe(false);
    expect(indexGolferOcclusion([golferAt(0, 180, 0)], 0, () => 0)(tree)).toBe(false);
  });

  it("keeps a tree opaque beside a walker at its narrow treetop", () => {
    const besideTop = golferAt(32, -17, 0);
    expect(indexGolferOcclusion([besideTop], 0, () => 0)(tree)).toBe(false);
    expect(indexGolferOcclusion([{ ...besideTop, shot: "swing" }], 0, () => 0)(tree)).toBe(false);
    // The club gets the full frame width at hand level, never at the head.
    const clubBeside = golferAt(42, 35, 0);
    expect(indexGolferOcclusion([clubBeside], 0, () => 0)(tree)).toBe(false);
    expect(indexGolferOcclusion([{ ...clubBeside, shot: "swing" }], 0, () => 0)(tree)).toBe(true);
    const pine = { ...tree, x: 0, y: 60, width: 44, height: 60 };
    const wedgeBesideTip = { ...golferAt(-25, 9, 0), shot: "swing" as const };
    expect(indexGolferOcclusion([wedgeBesideTip], 0, () => 0)(pine)).toBe(false);
    expect(indexGolferOcclusion([golferAt(45, -10, 0)], 0, () => 0)(tree)).toBe(false);
  });

  it("matches tree and golfer depth under all rotations on elevated ground", () => {
    for (const rotation of ISO_ROTATIONS) {
      const placement = placeObject({ x: 8, y: 9, w: 1, d: 1 }, 3, rotation);
      const prop = { ...tree, ...placement.position, depth: placement.zIndex };
      const behind = golferAt(prop.x, prop.y - 60, rotation, 3);
      const front = golferAt(prop.x, prop.y, rotation, 3);
      expect(indexGolferOcclusion([behind], rotation, () => 3)(prop)).toBe(true);
      expect(indexGolferOcclusion([front], rotation, () => 3)(prop)).toBe(false);
    }
  });

  it("reveals solid building corners and lamps only when their real depth hides a body", () => {
    for (const rotation of ISO_ROTATIONS) {
      const prop = { ...tree, solid: true };
      const golfer = golferAt(39, -22, rotation, 3);
      const covers = indexGolferOcclusion([golfer], rotation, () => 3);
      expect(covers(prop)).toBe(true);
      expect(covers({ ...prop, solid: false })).toBe(false);
      expect(covers({ ...prop, depth: -100 })).toBe(false);
      expect(covers({ ...prop, x: 100 })).toBe(false);
      const lamp = { ...prop, x: 39, y: 0, width: 5, height: 60 };
      expect(covers(lamp)).toBe(true);
      expect(covers({ ...lamp, x: 80 })).toBe(false);
    }
  });

  it("finds nearby golfers across negative cell boundaries without sampling per tree", () => {
    let samples = 0;
    const golfers = Array.from({ length: 300 }, (_, i) => golferAt(-130 + i * 200, -140, 0));
    const covers = indexGolferOcclusion(golfers, 0, () => { samples++; return 0; });
    const prop = { ...tree, ...worldToIso(-1, -1), depth: 10 };
    prop.x = -130; prop.y = -100;
    for (let i = 0; i < 1000; i++) expect(covers(prop)).toBe(true);
    expect(samples).toBe(golfers.length);
  });
});
