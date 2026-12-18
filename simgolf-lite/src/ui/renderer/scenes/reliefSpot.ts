import type { Graphics } from "pixi.js";

/** A legal drop is separate from the physical ball. Keep the cue flat on
 * the turf with a dark edge that remains visible against sand and water. */
export function drawReliefSpot(graphic: Graphics, x: number, y: number) {
  graphic.moveTo(x - 4, y);
  graphic.lineTo(x + 4, y);
  graphic.stroke({ color: 0x172e30, width: 3.5, cap: "round" });
  graphic.moveTo(x - 4, y);
  graphic.lineTo(x + 4, y);
  graphic.stroke({ color: 0xffe6a3, width: 1.8, cap: "round" });
}
