import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE } from "../../../game/models/defaults";
import { ISO_ROTATIONS, tileCenterIso } from "../../../game/render/iso";
import { stationFeet } from "../../../game/render/openingGolfers";
import { flagBounds, greenLabel, practicePennant, silhouette, type Box } from "./greenLayout";

const view = { width: 800, height: 460 };
const holes = [9, 13].map(x => ({ ...DEFAULT_COURSE.holes[0], green: { x, y: 10 } }));
const course = { ...DEFAULT_COURSE, activePinRotation: "A" as const, holes };

describe("neighboring greens", () => {
  it.each(ISO_ROTATIONS)("keeps the same supported feet and separates both bags, putters and replies at %i°", rotation => {
    const occupied: Box[] = [];
    const center = tileCenterIso(11, 10, 0, rotation);
    const project = (p: { x: number; y: number }) => {
      const iso = tileCenterIso(p.x, p.y, 0, rotation);
      return { x: 400 + (iso.x - center.x) * 2, y: 281 + (iso.y - center.y) * 2 };
    };
    const speakers = holes.map(({ green: pin }, i) => {
      const lie = { x: pin.x + (i ? .74 : -.92), y: pin.y + (i ? -.48 : -.74) };
      const ball = { x: pin.x + (i ? -.94 : .76), y: pin.y + (i ? -.16 : .35) };
      const stations = [{ golferId: "a", lie, aim: pin, finished: false }, { golferId: "b", lie: ball, ball, finished: false }];
      const ground = { rotation, surfaceHeightAt: () => 0, walkable: () => true };
      const feet = stationFeet(stations, pin, ground, course);
      expect(feet).toEqual(stationFeet(stations, pin, { ...ground, rotation: 0 }, course));
      for (const point of feet) {
        const body = silhouette(project(point), 2);
        for (const other of occupied) {
          if (other.width !== body.width) continue;
          expect(Math.abs(other.x - body.x) >= body.width || Math.abs(other.y - body.y) >= body.height).toBe(true);
        }
        occupied.push(body);
      }
      occupied.push(flagBounds(project(pin), 2));
      for (const p of [ball, lie]) {
        const at = project(p);
        occupied.push({ x: at.x - 8, y: at.y - 16, width: 16, height: 16 });
      }
      return project(feet[1]);
    });
    for (const [i, foot] of speakers.entries()) {
      const box = greenLabel({ x: foot.x, y: foot.y - 83 }, { width: i ? 165 : 233, height: 24 },
        view, occupied, undefined, foot.y + 14);
      expect(box).toBeDefined();
      for (const b of occupied) expect(box!.x >= b.x + b.width || box!.x + box!.width <= b.x
        || box!.y >= b.y + b.height || box!.y + box!.height <= b.y).toBe(true);
      occupied.push(box!);
    }
  });

  it("leaves an unsafe bank alone even if stepping onto it would give a better view", () => {
    const lie = holes[0].green;
    const feet = stationFeet([{ golferId: "b", lie, finished: true }], lie,
      { rotation: 90, surfaceHeightAt: () => 0, walkable: (x, y) => x === lie.x && y === lie.y }, course);
    expect(feet).toEqual([lie]);
  });

  it("shortens only an obstructed pennant, tends a covered pole and restores the full flag", () => {
    const pin = { x: 100, y: 100 };
    const bag = { x: 116, y: 52, width: 10, height: 18 };
    expect(practicePennant(pin, [bag])).toBeCloseTo(15 / 24);
    expect(practicePennant(pin, [{ ...bag, x: 99 }])).toBe(0);
    expect(practicePennant(pin, [{ ...bag, y: 100 }])).toBe(1);
    expect(practicePennant(pin, [])).toBe(1);
  });

  it("fans three reactions inward at the screen edge and keeps replies off the inspector", () => {
    const placed: Box[] = [];
    for (let i = 0; i < 3; i++) {
      const box = greenLabel({ x: 796, y: 340 }, { width: 40, height: 51 }, view, placed)!;
      expect(box.x + box.width).toBeLessThanOrEqual(792);
      expect(placed.some(b => Math.abs(b.y - box.y) < 51 && Math.abs(b.x - box.x) < 40)).toBe(false);
      placed.push(box);
    }
    const label = { width: 190, height: 22 }, panel = { right: 320, bottom: 460 };
    expect(greenLabel({ x: 351, y: 200 }, label, view, [], panel)?.x).toBeGreaterThan(320);
    expect(greenLabel({ x: 351, y: 200 }, label, { ...view, width: 390 }, [], panel)).toBeUndefined();
  });

  it("keeps a reply beside the speaker when a crossing partner blocks the lower edge", () => {
    const speaker = { x: 534, y: 166 }, head = { x: 534, y: 78 };
    const occupied = [silhouette(speaker, 2.12), silhouette({ x: 570, y: 225 }, 2.12),
      { x: 523, y: 200, width: 26, height: 26 }];
    const size = { width: 138, height: 24 };
    const box = greenLabel(head, size, view, occupied, undefined, 179)!;
    expect(box).toMatchObject({ side: true });
    expect(box.x + box.width).toBeLessThan(occupied[0].x - 5);
    expect(greenLabel(head, size, view, occupied, { right: 600, bottom: 240 }, 179)).toBeUndefined();
  });
});
