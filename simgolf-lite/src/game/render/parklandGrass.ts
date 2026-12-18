/** Seamless, straight-alpha ink for the existing eight-tile material cues.
 * Keep the seed independent of the course, camera and order of terrain edits. */
export const GRASS_SIZE = 256;
export const GRASS_CUTS = ["rough", "deep_rough", "fairway", "tee"] as const;
export type GrassCut = typeof GRASS_CUTS[number];

export function grassInk(cut: GrassCut): Uint8ClampedArray {
  const n = GRASS_SIZE;
  const deep = cut === "deep_rough";
  const short = cut === "fairway" || cut === "tee";
  const tones = new Float32Array(n * n);
  let state = 0x42733 + GRASS_CUTS.indexOf(cut);
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  function mark(x: number, y: number, ink: number) {
    const i = (Math.round(y) & (n - 1)) * n + (Math.round(x) & (n - 1));
    tones[i] = tones[i] * .43 + ink;
  }
  for (let i = 0; i < (short ? 8300 : 6500); i++) {
    const x = rand() * n, y = rand() * n;
    const u = x * 2 * Math.PI / n, v = y * 2 * Math.PI / n;
    const wind = .36 * Math.sin(4 * u + 3 * v) + .24 * Math.cos(v * 7 - 2 * u);
    const clump = .85 + .14 * Math.sin(u * 5 - v * 3) + .11 * Math.sin(u * 3 + v * 4);
    const stems = short ? 1 : 1 + Number(rand() < .46) + Number(rand() < (deep ? .55 : .18));
    for (let j = 0; j < stems; j++) {
      const rx = x + j * 1.3, ry = y - j * 1.3;
      const lean = short ? .14 * wind : wind + (rand() - .5) * .69;
      const length = short ? .6 + rand() * .7 : (deep ? 1.4 : .9) + rand() * (deep ? 2.6 : 1.9);
      const strength = clump * (.44 + rand() * .55);
      mark(rx + .75, ry + .75, -strength * .97);
      mark(rx, ry, -strength * .67);
      const samples = Math.ceil(length);
      for (let k = 1; k <= samples; k++) {
        const t = k / samples;
        mark(rx - t * length * (1 + lean), ry - t * length * (1 - lean), strength * (.24 + .65 * t));
      }
    }
  }
  // Taller fans break up the fine undergrowth. In the isometric projection
  // equal steps along both texture axes rise vertically, opposite steps spread
  // the tips sideways. Wrap each stroke through mark just like the base ink.
  if (!short) {
    for (let i = 0; i < (deep ? 870 : 610); i++) {
      const x = rand() * n, y = rand() * n;
      const wind = .85 * Math.sin((x + 2 * y) * 2 * Math.PI / n) + (rand() - .5) * 2;
      const stride = rand() < .32 ? -1 : 1;
      const height = (deep ? 5.5 : 4) + rand() * (deep ? 4.2 : 3.2);
      const stems = 2 + Math.floor(rand() * 3);
      for (let j = 0; j < stems; j++) {
        const spread = (j + rand() * .64) / stems - .5;
        const root = rand() * 2.5;
        const length = height * (.5 + .5 * rand() - .22 * Math.abs(spread));
        const strength = .38 + .82 * rand();
        const samples = Math.ceil(length * 1.6);
        for (let k = 0; k <= samples; k++) {
          const t = k / samples;
          const side = spread * (2.5 + t * length * .52) + wind * t * t;
          const rise = root + length * t;
          const px = x + side - rise, py = y - stride * (side + rise);
          mark(px - .8, py + stride * .8, -strength * (.82 - .52 * t));
          mark(px, py, strength * (t < .22 ? -.85 : .42 + .9 * t));
        }
      }
    }
  }
  const pixels = new Uint8ClampedArray(n * n * 4);
  const opacity = cut === "tee" ? .32 : short ? .24 : deep ? .90 : .82;
  for (let i = 0; i < tones.length; i++) {
    const ink = tones[i] + (rand() - .5) * .48;
    const light = ink > 0;
    // The mesh tint and the broad meadow wash both sit over the grass ink.
    pixels[i * 4] = light ? (deep ? 178 : 185) : 22;
    pixels[i * 4 + 1] = light ? (deep ? 194 : 204) : 59;
    pixels[i * 4 + 2] = light ? 105 : 36;
    pixels[i * 4 + 3] = opacity * Math.min(short ? 134 : 161, Math.abs(ink) * (light ? 110 : 118));
  }
  return pixels;
}

export function buildGrassInks() {
  return { rough: grassInk("rough"), deep_rough: grassInk("deep_rough"), fairway: grassInk("fairway"), tee: grassInk("tee") };
}
