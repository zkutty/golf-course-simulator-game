import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NATURAL_PROP_FRAMES } from "../../../game/render/naturalProps";
import { drawLowFoliage } from "./lowFoliage";
import { trunkAnchor } from "./plantingArt";

function paint(frame: string) {
  let pixels = new Uint8ClampedArray(0);
  const canvas = {
    getContext: () => ({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: (image: ImageData) => { pixels = image.data; },
    }),
  } as unknown as HTMLCanvasElement;
  expect(drawLowFoliage(canvas, frame)).toBe(true);
  const { width, height } = canvas;
  const rgb = new Uint32Array(pixels.buffer);
  return { width, height, rgb };
}

describe("cold Low foliage", () => {
  const frames = NATURAL_PROP_FRAMES.filter(frame => !frame.includes("_rock_"));
  const source = JSON.parse(readFileSync("public/atlases/natural-props.json", "utf8")).frames;

  it.each(frames)("keeps %s aligned with its full-detail root and surrounding ground", frame => {
    const { width, height, rgb } = paint(frame);
    const { w, h } = source[frame].sourceSize;
    expect(Math.abs(height - width * h / w)).toBeLessThanOrEqual(.5);
    expect(width * height).toBeLessThanOrEqual(64 * 128);
    const [u, v] = trunkAnchor(frame) ?? [.5, 1];
    const foot = rgb.some((color, i) => color !== 0 && Math.abs(i % width - u * width) < 4
      && Math.abs(Math.floor(i / width) - v * height) < 4);
    expect(foot).toBe(true);
    expect(rgb[0]).toBe(0);
    expect(new Set(rgb).size).toBeGreaterThan(4);
  });

  it("keeps all silhouettes distinct and stable on subsequent renders", () => {
    const silhouettes = new Set<string>();
    for (const frame of frames) {
      const { rgb } = paint(frame);
      const repeated = paint(frame).rgb;
      expect(rgb.every((color, i) => color === repeated[i])).toBe(true);
      silhouettes.add(rgb.map(color => Number(color !== 0)).join(""));
    }
    expect(silhouettes.size).toBe(frames.length);
  });

  it("leaves rocks, unknown frames and a missing canvas context to the existing fallback", () => {
    const canvas = { getContext: () => null, width: 9, height: 7 } as unknown as HTMLCanvasElement;
    for (const frame of ["links_rock_slate", "unknown_tree", "desert_tree_palm"]) {
      expect(drawLowFoliage(canvas, frame)).toBe(false);
    }
    expect([canvas.width, canvas.height]).toEqual([9, 7]);
  });
});
