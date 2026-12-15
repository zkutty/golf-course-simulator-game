import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { Rectangle, Texture, TextureSource } from "pixi.js";
import { describe, expect, it } from "vitest";
import { NATURAL_PROP_FRAMES } from "../../../game/render/naturalProps";
import { firstFairwayPropTexture } from "./firstFairwayProps";

describe("First Fairway prop sample windows", () => {
  it("cuts only through transparent gutters and borrows the packed texture lifetime", () => {
    const source = new TextureSource({ width: 1024, height: 1024 });
    const clipped: string[] = [];
    for (const name of NATURAL_PROP_FRAMES.filter((name) => name.startsWith("parkland_"))) {
      const png = PNG.sync.read(readFileSync(new URL(`../../../assets/props/natural/${name}.png`, import.meta.url)));
      const original = new Texture({ source, frame: new Rectangle(33, 12, png.width, png.height) });
      const clean = firstFairwayPropTexture(original, name);
      if (clean !== original) {
        clipped.push(name);
        expect(firstFairwayPropTexture(original, name)).toBe(clean);
        expect(clean.source).toBe(source);
        expect(clean.orig).toEqual(original.orig);
        const { x, y } = clean.trim;
        expect(clean.frame).toEqual(new Rectangle(33 + x, 12 + y, png.width - x, png.height - y));
        const rgba = (u: number, v: number) => png.data[4 * (v * png.width + u) + 3];
        const gutter = x > 0 ? Array.from({ length: png.height }, (_, v) => rgba(x, v))
          : Array.from({ length: png.width }, (_, u) => rgba(u, y));
        expect(Math.max(...gutter), name).toBe(0);
      }
      original.destroy(false);
      expect(clean.destroyed).toBe(true);
      expect(source.destroyed).toBe(false);
    }
    expect(clipped).toHaveLength(9);
    source.destroy();
  });
});
