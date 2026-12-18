import { grassInk, GRASS_SIZE } from "./parklandGrass";

export const LOW_TURF_SIZE = 128;
type Cut = "rough" | "deep_rough" | "fairway" | "tee" | "green";

/** Opaque grain for the existing Low field meshes. Its eight-tile phase is
 * shared with the authored cues, and all broad waves wrap at the texture edge.
 * No standing blades, meadow overlay, atlas promotion or extra geometry. */
export function buildLowTurfPixels(cut: Cut): Uint8Array {
  const ink = grassInk(cut === "green" ? "tee" : cut);
  const natural = cut === "rough" || cut === "deep_rough";
  const pixels = new Uint8Array(LOW_TURF_SIZE ** 2 * 4);
  for (let y = 0; y < LOW_TURF_SIZE; y++) for (let x = 0; x < LOW_TURF_SIZE; x++) {
    const u = x * 2 * Math.PI / LOW_TURF_SIZE;
    const v = y * 2 * Math.PI / LOW_TURF_SIZE;
    const patch = .66 * Math.sin(u + .45 * Math.sin(v * 2)) * Math.cos(v - .3 * Math.sin(u * 3))
      + .34 * Math.sin(u * 3 + v * 2 + .65 * Math.cos(v * 5)) * Math.cos(u * 4 - v * 3);
    const source = ((y * 2 % GRASS_SIZE) * GRASS_SIZE + x * 2 % GRASS_SIZE) * 4;
    const alpha = Math.min(1, ink[source + 3] / 255 * (natural ? 1.85 : 1));
    const offset = (y * LOW_TURF_SIZE + x) * 4;
    for (let channel = 0; channel < 3; channel++) {
      const base = (natural ? 222 : 247) + patch * (natural ? 19 : 5);
      // Convert the original blade ink to neutral relief so semantic tint
      // remains authoritative and meadow grain cannot repaint a fairway.
      const blade = ink[source] > 100 ? 255 : 115;
      pixels[offset + channel] = Math.round(base * (1 - alpha) + blade * alpha);
    }
    pixels[offset + 3] = 255;
  }
  return pixels;
}
