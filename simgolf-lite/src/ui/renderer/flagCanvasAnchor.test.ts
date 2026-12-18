import { describe, expect, it, vi } from "vitest";
import { tileCenterIso } from "../../game/render/iso";
import { createFlagAnchorReporter, projectCanvasAnchor } from "./flagCanvasAnchor";

describe("flag canvas anchor", () => {
  it("projects the terrain contact with pan, zoom and an animated screen rotation", () => {
    const iso = tileCenterIso(4, 7, 3, 90);
    const camera = { x: 180, y: 240, pivotX: iso.x - 10, pivotY: iso.y - 20,
      scaleX: 2, scaleY: 3, rotation: Math.PI / 2 };
    const actual = projectCanvasAnchor(iso, camera);
    expect(actual.x).toBeCloseTo(120);
    expect(actual.y).toBeCloseTo(260);
  });

  it("raises the anchor with the rendered terrain at every cardinal rotation", () => {
    for (const rotation of [0, 90, 180, 270] as const) {
      const camera = { x: 200, y: 200, pivotX: 0, pivotY: 0,
        scaleX: 0.5, scaleY: 0.5, rotation: 0 };
      const flat = projectCanvasAnchor(tileCenterIso(2, 3, 0, rotation), camera);
      const raised = projectCanvasAnchor(tileCenterIso(2, 3, 5, rotation), camera);
      expect(raised.x).toBe(flat.x);
      expect(raised.y).toBe(flat.y - 20);
    }
  });

  it("keeps offscreen coordinates for the parent to position or hide its control", () => {
    expect(projectCanvasAnchor({ x: -300, y: 200 }, {
      x: 0, y: 0, pivotX: 0, pivotY: 0, scaleX: 1, scaleY: 1, rotation: 0,
    })).toEqual({ x: -300, y: 200 });
  });

  it("skips idle projections and publishes only changed pin or tee positions", () => {
    const notify = vi.fn();
    const project = vi.fn(() => ({ x: 10, y: 20, tee: { x: 50, y: 60 } }));
    const report = createFlagAnchorReporter(notify);
    report([1, NaN], project);
    report([1, NaN], project);
    expect(project).toHaveBeenCalledTimes(1);
    report([2, NaN], project);
    expect(project).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledTimes(1);
    report([3], () => ({ x: 10, y: 20, tee: { x: 51, y: 60 } }));
    expect(notify).toHaveBeenCalledTimes(2);
    report([4], () => null);
    report([5], () => null);
    expect(notify).toHaveBeenCalledTimes(3);
    expect(notify).toHaveBeenLastCalledWith(null);
  });
});
