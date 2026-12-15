/** Static world-space meadow detail. It never reads or changes playable surfaces. */
export const PARKLAND_MEADOW_PERIOD_TILES = 64;
export const PARKLAND_MEADOW_TEXTURE_SIZE = 768;

function random(x: number, y: number): number {
  let hash = Math.imul(x + 197, 374761393) ^ Math.imul(y + 911, 668265263);
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function noise(x: number, y: number, frequency: number): number {
  const px = x * frequency / PARKLAND_MEADOW_PERIOD_TILES;
  const py = y * frequency / PARKLAND_MEADOW_PERIOD_TILES;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const wrap = (value: number) => (value % frequency + frequency) % frequency;
  const fx = px - ix;
  const fy = py - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = random(wrap(ix), wrap(iy));
  const b = random(wrap(ix + 1), wrap(iy));
  const c = random(wrap(ix), wrap(iy + 1));
  const d = random(wrap(ix + 1), wrap(iy + 1));
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Warped broad patches, with smaller broken edges instead of circular stamps. */
export function parklandMeadowField(x: number, y: number): number {
  const warpX = 3.6 * (noise(x + 9, y - 7, 4) - 0.5);
  const warpY = 3.6 * (noise(x - 5, y + 11, 4) - 0.5);
  return 0.7 * noise(x + warpX, y + warpY, 9)
    + 0.3 * noise(x - warpY, y + warpX, 23);
}

export function parklandMeadowUv(x: number, y: number): readonly [number, number] {
  return [x / PARKLAND_MEADOW_PERIOD_TILES, y / PARKLAND_MEADOW_PERIOD_TILES];
}

/** Premultiplied, immutable pixel source; baked once, shared by all terrain rebuilds. */
export function buildParklandMeadowPixels(size = PARKLAND_MEADOW_TEXTURE_SIZE): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const field = parklandMeadowField(x * PARKLAND_MEADOW_PERIOD_TILES / size, y * PARKLAND_MEADOW_PERIOD_TILES / size);
    const light = field > 0.5;
    const strength = Math.min(1, Math.abs(field - 0.5) * 3.8);
    const alpha = Math.round(strength * (light ? 65 : 48));
    const color = light ? [155, 163, 86] : [30, 75, 39];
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
  // Unevenly spaced clumps live preferentially in the meadow patches. Each
  // clump contains several leaning blades, never isolated stipple dots.
  for (let seed = 0; seed < 1900; seed++) {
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
  return pixels;
}
