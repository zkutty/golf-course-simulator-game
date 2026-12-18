import { describe, expect, it } from "vitest";
import { DEFAULT_STATE } from "../../../game/gameState";
import type { RenderSnapshot } from "../RenderSnapshot";
import { greenExitSigns } from "./teeWayfinding";

function fixture() {
  const holes = [
    { id: "a", tee: { x: 2, y: 2 }, green: { x: 8, y: 8 }, parMode: "AUTO" as const },
    { id: "b", tee: { x: 18, y: 8 }, green: { x: 20, y: 20 }, parMode: "AUTO" as const },
  ];
  const course = { ...DEFAULT_STATE.course, width: 32, height: 32, tiles: Array(1024).fill("rough"), holes, buildings: [], obstacles: [], decorations: [], property: undefined, layouts: undefined };
  return { course, holes, effectiveTiles: course.tiles, obstacles: [], selectedTeeSet: "member", surfaceHeightAt: () => 0 } as unknown as RenderSnapshot;
}
describe("green exit wayfinding", () => {
  it("points to the successor tee and never invents a final-hole loop", () => {
    const s = fixture(), signs = greenExitSigns(s);
    expect(signs).toHaveLength(1);
    expect(signs[0].tee).toEqual(s.holes[1].tee);
    expect(signs[0].number).toBe(2);
    expect(Math.hypot(signs[0].point.x - 8, signs[0].point.y - 8)).toBeGreaterThanOrEqual(2.5);
  });
  it("omits furniture when the exit bank is green or hazardous", () => {
    const s = fixture();
    expect(greenExitSigns({ ...s, effectiveTiles: s.effectiveTiles.map(() => "green") })).toEqual([]);
    expect(greenExitSigns({ ...s, effectiveTiles: s.effectiveTiles.map(() => "water") })).toEqual([]);
  });
  it("leaves the far landing of a bridge free", () => {
    const s = fixture();
    const { x, y } = greenExitSigns(s)[0].point;
    const bridge = { kind: "bridge" as const, x: x - 3, y, rotation: 0 as const, span: 2 };
    const signs = greenExitSigns({ ...s, course: { ...s.course, decorations: [bridge] } });
    expect(signs).toHaveLength(1);
    expect(signs[0].point).not.toEqual({ x, y });
  });
  it("uses the frozen round order and its exact tee instead of array adjacency", () => {
    const s = fixture();
    const holes = [
      { id: "b", pin: { x: 20, y: 20 }, tee: { x: 18, y: 8 } },
      { id: "a", pin: { x: 8, y: 8 }, tee: { x: 2, y: 2 } },
    ];
    const signs = greenExitSigns({ ...s, playerRound: { course: { holes } } as RenderSnapshot["playerRound"] });
    expect(signs).toHaveLength(1);
    expect(signs[0].tee).toEqual({ x: 2, y: 2 });
  });
});
