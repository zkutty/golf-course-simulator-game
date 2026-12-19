import type { Graphics } from "pixi.js";
import { bag, canvas } from "../../../game/render/golferInk.mjs";
import { GOLFER_DISPLAY_W, GOLFER_FRAME_W } from "../../../game/render/golferSprites";

// Reuse the clubs, pocket and trim from the carry and club-selection frames.
const width = 24, paint = canvas(width, 42);
bag(paint, [10, 36], [14, 15]);

export function paintStandingBag(ink: Graphics) {
  ink.label = "standing-golf-bag";
  ink.scale.set(GOLFER_DISPLAY_W / GOLFER_FRAME_W);
  ink.ellipse(1, 0, 9, 3).fill({ color: 0x142027, alpha: .26 });
  const { pixels } = paint;
  for (let i = 0; i < pixels.length;) {
    const color = pixels[i], x = i % width, y = Math.floor(i / width);
    const start = i++;
    while (i % width && pixels[i] === color) i++;
    if (color) ink.rect(x - 10, y - 36, i - start, 1).fill(color);
  }
}
