/** Static world-space meadow detail. It never reads or changes playable surfaces. */
export const PARKLAND_MEADOW_PERIOD_TILES = 64;
export const PARKLAND_MEADOW_TEXTURE_SIZE = 768;

function random(x: number, y: number): number {
  let hash = Math.imul(x + 197, 374761393) ^ Math.imul(y + 911, 668265263);
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function noiseLattice(frequency: number) {
  const stride = frequency + 1;
  const values = new Float64Array(stride * stride);
  // Repeat the first row and column at the wrap so every sample can read
  // four adjacent lattice entries, including those on the seam.
  for (let y = 0; y <= frequency; y++) for (let x = 0; x <= frequency; x++) {
    values[y * stride + x] = random(x % frequency, y % frequency);
  }
  return { frequency, stride, values };
}

const warpLattice = noiseLattice(4);
const patchLattice = noiseLattice(5);
const edgeLattice = noiseLattice(11);
const grainLattice = noiseLattice(23);

function noise(x: number, y: number, { frequency, stride, values }: ReturnType<typeof noiseLattice>): number {
  const px = x * frequency / PARKLAND_MEADOW_PERIOD_TILES;
  const py = y * frequency / PARKLAND_MEADOW_PERIOD_TILES;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const col = ix >= 0 && ix < frequency ? ix : (ix % frequency + frequency) % frequency;
  const row = iy >= 0 && iy < frequency ? iy : (iy % frequency + frequency) % frequency;
  const offset = row * stride + col;
  const a = values[offset];
  const b = values[offset + 1];
  const c = values[offset + stride];
  const d = values[offset + stride + 1];
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Warped broad patches, with smaller broken edges instead of circular stamps. */
export function parklandMeadowField(x: number, y: number): number {
  const warpX = 3.6 * (noise(x + 9, y - 7, warpLattice) - 0.5);
  const warpY = 3.6 * (noise(x - 5, y + 11, warpLattice) - 0.5);
  // The larger swath survives the playing camera's reduction. Broken edges
  // stay subordinate to the grass mass instead of becoming little islands.
  return 0.52 * noise(x + warpX, y + warpY, patchLattice)
    + 0.34 * noise(x - warpY, y + warpX, edgeLattice)
    + 0.14 * noise(x + warpY, y - warpX, grainLattice);
}

export function parklandMeadowUv(x: number, y: number): readonly [number, number] {
  return [x / PARKLAND_MEADOW_PERIOD_TILES, y / PARKLAND_MEADOW_PERIOD_TILES];
}

/** Premultiplied, immutable pixel source; baked once, shared by all terrain rebuilds. */
export function buildParklandMeadowPixels(size = PARKLAND_MEADOW_TEXTURE_SIZE): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const field = parklandMeadowField(x * PARKLAND_MEADOW_PERIOD_TILES / size, y * PARKLAND_MEADOW_PERIOD_TILES / size);
    const light = field > 0.43;
    const strength = Math.min(1, Math.abs(field - 0.43) * 4.4);
    // Fine variation stays visible where the broad patch crosses neutral.
    const grain = (random(x, y) - 0.5) * 29;
    const alpha = Math.max(0, Math.round(strength * (light ? 106 : 65) + grain));
    // Warm, long grass catches light beside cooler, denser green pockets.
    // This is translucent pigment over the existing rough, so its material
    // detail and the contrast with the maintained fairway remain legible.
    const color = light ? [163, 161, 77] : [35, 74, 42];
    const offset = (y * size + x) * 4;
    pixels[offset] = Math.round(color[0] * alpha / 255);
    pixels[offset + 1] = Math.round(color[1] * alpha / 255);
    pixels[offset + 2] = Math.round(color[2] * alpha / 255);
    pixels[offset + 3] = alpha;
  }
  const scale = size / PARKLAND_MEADOW_PERIOD_TILES;
  const ink = (x: number, y: number, light: boolean, alpha: number) => {
    const ix = (Math.round(x) % size + size) % size;
    const iy = (Math.round(y) % size + size) % size;
    const offset = (iy * size + ix) * 4;
    const color = light ? [169, 174, 94] : [35, 77, 40];
    const remaining = 1 - alpha / 255;
    for (let channel = 0; channel < 3; channel++) {
      pixels[offset + channel] = Math.round(color[channel] * alpha / 255 + pixels[offset + channel] * remaining);
    }
    const combinedAlpha = Math.round(alpha + pixels[offset + 3] * remaining);
    // Overlapping blades keep the same restrained opacity at every resolution.
    if (combinedAlpha > 110) for (let channel = 0; channel < 3; channel++) {
      pixels[offset + channel] = Math.round(pixels[offset + channel] * 110 / combinedAlpha);
    }
    pixels[offset + 3] = Math.min(110, combinedAlpha);
  };
  // Short paired marks give cut stems a sunlit lip and a shaded base.
  // Scatter them in loose drifts across both the warm and cool patches.
  for (let seed = 0; seed < size * size / 56; seed++) {
    const x = random(seed, 541) * size, y = random(seed, 557) * size;
    const count = 2 + Math.floor(random(seed, 563) * 5);
    for (let i = 0; i < count; i++) {
      const u = x + (random(seed, 571 + i) - .5) * scale;
      const v = y + (random(seed, 587 + i) - .5) * scale * .65;
      const strength = 22 + Math.round(random(seed, 601 + i) * 32);
      ink(u, v + 1, false, strength);
      ink(u, v, true, strength);
    }
  }
  // Unevenly spaced clumps live preferentially in the meadow patches. Each
  // clump contains several leaning blades, never isolated stipple dots.
  for (let seed = 0; seed < 2900; seed++) {
    const worldX = random(seed, 31) * PARKLAND_MEADOW_PERIOD_TILES;
    const worldY = random(seed, 67) * PARKLAND_MEADOW_PERIOD_TILES;
    if (parklandMeadowField(worldX, worldY) < 0.49 || random(seed, 17) < 0.24) continue;
    const cx = worldX * scale;
    const cy = worldY * scale;
    for (let blade = 0; blade < 4; blade++) {
      const dx = (random(seed, 101 + blade) - 0.5) * 0.32 * scale;
      const dy = -(0.1 + random(seed, 201 + blade) * 0.15) * scale;
      const baseX = cx + (blade - 1.5) * 0.06 * scale;
      const steps = Math.max(2, Math.ceil(Math.hypot(dx, dy) * 2));
      for (let step = 0; step <= steps; step++) {
        const t = step / steps;
        ink(baseX + dx * t, cy + dy * t, blade % 2 === 0, Math.round(30 + 24 * (1 - t)));
      }
    }
  }
  // Tiny flowering drifts break up broad areas of summer grass. Each
  // blossom has a dark leaf below it. Staggered clusters and wrapped
  // coordinates avoid isolated speckles and seams at the atlas boundary.
  const dab = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    const offset = (((Math.round(y) % size + size) % size) * size + (Math.round(x) % size + size) % size) * 4;
    pixels[offset] = Math.round(r * a / 255);
    pixels[offset + 1] = Math.round(g * a / 255);
    pixels[offset + 2] = Math.round(b * a / 255);
    pixels[offset + 3] = a;
  };
  for (let seed = 0; seed < 36; seed++) {
    const x = random(seed, 353) * size, y = random(seed, 367) * size;
    if (parklandMeadowField(x / scale, y / scale) < .44) continue;
    const angle = random(seed, 379) * Math.PI * 2;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const count = 7 + Math.floor(15 * random(seed, 383));
    for (let i = 0; i < count; i++) {
      const u = (random(seed, i + 397) - .5) * 2.9 * scale;
      const v = (random(seed, i + 443) - .5) * 1.15 * scale;
      const px = x + u * dx - v * dy, py = y + u * dy + v * dx;
      dab(px, py + 1, 49, 75, 31, 118);
      dab(px - 1, py, 157, 179, 68, 92);
      if (i % 3 === 0) dab(px, py, 209, 202, 135, 112);
      else dab(px, py, 181, 177, 77, 96);
    }
  }
  return pixels;
}

/** Shared vertex weights across the two kinds of rough. A clipped,
 * player-authored surface always owns its whole cell. */
export function meadowEdgeWeight(tiles: readonly string[], width: number, x: number, y: number): number {
  const left = Math.floor(x - .5), top = Math.floor(y - .5);
  const u = x - .5 - left, v = y - .5 - top;
  const read = (a: number, b: number) =>
    a >= 0 && a < width && tiles[b * width + a] === "deep_rough" ? 1 : 0;
  return (1 - v) * (read(left, top) * (1 - u) + read(left + 1, top) * u)
    + v * (read(left, top + 1) * (1 - u) + read(left + 1, top + 1) * u);
}

export function meadowEdgePixel(coverage: number): [number, number, number, number] {
  // Both sides meet in the same middle value, and the base material
  // shows through completely at cell centers. The meadow grain runs above.
  const a = Math.min(1, Math.min(coverage, 1 - coverage) * 4);
  return [Math.round(55 - 14 * coverage), Math.round(121 - 32 * coverage),
    Math.round(60 - 18 * coverage), Math.round(226 * a * a * (3 - 2 * a))];
}

/** A second, sparse weave of leaning stems for the unmown cut only.
 * Groups of blades share a root and seed heads, not a tile-by-tile stamp. */
export const DEEP_WEAVE_SIZE = 256;
export const DEEP_WEAVE_TILES = 16;
export function buildDeepWeave(): Uint8Array {
  const n = DEEP_WEAVE_SIZE;
  const pixels = new Uint8Array(n * n * 4);
  const ink = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    const offset = (((Math.round(y) + n) % n) * n + (Math.round(x) + n) % n) * 4;
    pixels[offset] = Math.round(r * a / 255);
    pixels[offset + 1] = Math.round(g * a / 255);
    pixels[offset + 2] = Math.round(b * a / 255);
    pixels[offset + 3] = a;
  };
  for (let i = 0; i < 760; i++) {
    const x = random(i, 502) * n, y = random(i, 503) * n;
    const lean = .58 + .31 * Math.sin(x * 4 * Math.PI / n);
    const tall = random(i, 504);
    for (let shoot = -1; shoot <= 1; shoot++) {
      const height = 2.2 + tall * 2.4 - .85 * Math.abs(shoot);
      const angle = lean + .55 * shoot;
      for (let t = 0; t < height; t++) {
        const u = x + Math.sin(angle) * t, v = y - Math.cos(angle) * t;
        ink(u + 1, v + 1, 22, 51, 29, 97);
        if (t + 1 >= height && tall > .73 && shoot === 0) ink(u, v, 219, 197, 123, 138);
        else ink(u, v, 123, 158, 66, 68 + t * 11);
      }
    }
  }
  return pixels;
}
