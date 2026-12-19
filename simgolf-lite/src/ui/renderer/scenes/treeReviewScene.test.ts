import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_COURSE } from "../../../game/models/defaults";
import { ISO_ROTATIONS } from "../../../game/render/iso";
import { frontCorner } from "../../../game/render/objectPlacement";
import type { OverlayTickInput } from "./overlaysDiagnosticsScene";
import { createTreeReviewScene } from "./treeReviewScene";

class TextStub extends PIXI.Container {
  text = "";
  anchor = new PIXI.Point();
}

function fixture() {
  const screenOverlay = new PIXI.Container();
  const text = new TextStub();
  const scene = createTreeReviewScene({ screenOverlay, terrainDecals: new PIXI.Container(), fx: new PIXI.Container() }, {
    createText: () => text as unknown as PIXI.Text,
  });
  const root = screenOverlay.children[0];
  let zoom = 1;
  const worldPointToScreen = vi.fn((x: number, y: number, z = 0) => ({ x: (x - y) * 16 * zoom + 300, y: ((x + y) * 8 - z * 4) * zoom + 200 }));
  const input = { course: { ...DEFAULT_COURSE, obstacles: [{ x: 5, y: 8, type: "tree", origin: "natural" }] },
    effectiveTiles: DEFAULT_COURSE.tiles, reviewedTree: { x: 5, y: 8, number: 2 }, rotation: 0,
    worldPointToScreen, surfaceHeightAt: vi.fn(() => 3) } as unknown as OverlayTickInput;
  return { scene, root, text, input, screenOverlay, worldPointToScreen, setZoom: (value: number) => { zoom = value; } };
}

describe("green tree course locator", () => {
  it.each(ISO_ROTATIONS)("tracks the same tree's elevated trunk at rotation %s", (rotation) => {
    const { scene, root, text, input, worldPointToScreen } = fixture();
    const anchor = frontCorner({ x: 5, y: 8, w: 1, d: 1 }, rotation);
    scene.tick({ ...input, rotation });
    expect(worldPointToScreen).toHaveBeenLastCalledWith(anchor.x, anchor.y, 3);
    expect(root.visible).toBe(true);
    expect(text.text).toBe("2");
    expect(root.eventMode).toBe("none");
  });

  it("keeps a readable fixed size while following camera zoom and pan each frame", () => {
    const { scene, root, text, input, setZoom } = fixture();
    scene.tick(input);
    const first = root.position.clone();
    setZoom(.24);
    scene.tick(input);
    expect(root.position.equals(first)).toBe(false);
    expect(root.scale.x).toBe(1);
    expect(root.scale.y).toBe(1);
    expect(text.position.y).toBe(-43);
    expect(text.anchor.x).toBe(.5);
  });

  it("matches the dry root for shoreline woodland and hides immediately on removal or exit", () => {
    const { scene, root, input } = fixture();
    const tiles = [...input.effectiveTiles];
    tiles[8 * input.course.width + 6] = "water";
    scene.tick({ ...input, firstFairway: true, course: { ...input.course, theme: "parkland" }, effectiveTiles: tiles });
    expect(input.worldPointToScreen).toHaveBeenLastCalledWith(5.5, 8.5, 3);
    scene.tick({ ...input, reviewedTree: null });
    expect(root.visible).toBe(false);
    scene.tick(input);
    expect(root.visible).toBe(true);
    scene.tick({ ...input, course: { ...input.course, obstacles: [] } });
    expect(root.visible).toBe(false);
  });

  it("owns and releases only its locator and never mutates the course", () => {
    const { scene, root, input, screenOverlay } = fixture();
    const before = JSON.stringify(input.course);
    scene.tick(input);
    expect(JSON.stringify(input.course)).toBe(before);
    scene.destroy();
    expect(root.destroyed).toBe(true);
    expect(screenOverlay.children).toHaveLength(0);
  });
});

it.each(ISO_ROTATIONS)("follows the trunk of a placed and a legacy tree at %i°", rotation => {
  const { scene, input, worldPointToScreen } = fixture();
  for (const origin of ["player",undefined] as const) {
    scene.tick({...input, rotation, course:{...input.course, obstacles:[{type:"tree", x:5, y:8, origin}]}});
    expect(worldPointToScreen).toHaveBeenLastCalledWith(5.5,8.5,3);
  }
  scene.destroy();
});

it.each(["links","desert"] as const)("follows the actual wild %s trunk on a slope", theme => {
  const { scene, input, worldPointToScreen } = fixture();
  for (const rotation of ISO_ROTATIONS) {
    scene.tick({ ...input, rotation, course: { ...input.course, theme } });
    expect(worldPointToScreen).toHaveBeenLastCalledWith(5.5,8.5,3);
  }
  scene.destroy();
});
