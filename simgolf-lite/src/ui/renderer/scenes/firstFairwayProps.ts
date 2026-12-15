import { Rectangle, Texture } from "pixi.js";
import type { Obstacle } from "../../../game/models/types";

/**
 * A few packed source frames contain an isolated fragment of the adjacent
 * plant. Inset the sampling window through transparent gutters, retaining
 * the original sprite size, bottom anchor and atlas ownership. These values
 * are specific to the 128 px Parkland frames in natural-props 5f53ac5c0850.
 */
const GUTTERS: Readonly<Record<string, readonly [height: number, left: number, top: number]>> = {
  parkland_bush_hedge: [177, 0, 48],
  parkland_bush_reeds: [177, 0, 34],
  parkland_bush_wild_shrub: [159, 0, 32],
  parkland_bush_wildflowers: [154, 0, 15],
  parkland_rock_angular: [174, 0, 22],
  parkland_rock_granite: [157, 0, 22],
  parkland_rock_stump: [174, 0, 22],
  parkland_tree_birch: [150, 23, 0],
  parkland_tree_dogwood: [165, 0, 30],
};

const windows = new WeakMap<Texture, Texture>();

/** The atlas owns the returned view, including when reused by a placement ghost. */
export function firstFairwayPropTexture(texture: Texture, frame: string): Texture {
  const gutter = GUTTERS[frame];
  if (!gutter || texture.width !== 128 || texture.height !== gutter[0]
    || texture.rotate || texture.trim || texture.destroyed || !texture.frame) return texture;
  const existing = windows.get(texture);
  if (existing) return existing;
  const [, left, top] = gutter;
  const { x, y, width, height } = texture.frame;
  const view = new Texture({
    source: texture.source,
    frame: new Rectangle(x + left, y + top, width - left, height - top),
    orig: texture.orig,
    trim: new Rectangle(left, top, width - left, height - top),
  });
  windows.set(texture, view);
  texture.once("destroy", () => view.destroy(false));
  return view;
}

/** A planted tree keeps its size when a neighbour is added to the grove. */
export function firstFairwayPropScale(type: Obstacle["type"]): number {
  return type === "tree" ? 1.75 : type === "bush" ? 1.22 : 1.18;
}
