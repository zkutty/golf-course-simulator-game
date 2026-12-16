import type { LandTheme, Terrain } from "../models/types";
import { getBiomeDefinition } from "../models/biomes";
import type { VisualHeightfield } from "./landscapeGeometry";

export interface MacroLandformRaster {
  width: number;
  height: number;
  /** Black RGBA veil used with multiply blending. */
  shadow: Uint8ClampedArray<ArrayBuffer>;
  /** White RGBA veil used with screen blending. */
  highlight: Uint8ClampedArray<ArrayBuffer>;
  maximumGrade: number;
  shadedSamples: number;
}

const SHADE_PROFILES: Record<LandTheme, {
  shadow: number;
  highlight: number;
  ambientGrade: number;
}> = {
  parkland: { shadow: 118, highlight: 66, ambientGrade: 38 },
  links: { shadow: 126, highlight: 74, ambientGrade: 42 },
  desert: { shadow: 104, highlight: 58, ambientGrade: 34 },
};

const isShadedLand = (terrain: Terrain) => (
  terrain !== "sand" && terrain !== "waste_area" &&
  terrain !== "water" && terrain !== "wetland" && terrain !== "path"
);

function sampleTerrain(
  tiles: readonly Terrain[],
  width: number,
  height: number,
  x: number,
  y: number,
): Terrain {
  const cx = Math.max(0, Math.min(width - 1, Math.floor(x)));
  const cy = Math.max(0, Math.min(height - 1, Math.floor(y)));
  return tiles[cy * width + cx];
}

const TENT_RADIUS = 1.2;
const SURROUND_RADIUS = 2.4;
const AXIS_SAMPLES_PER_PIXEL = 5 * 3;
const AXIS_VALUES_PER_PIXEL = AXIS_SAMPLES_PER_PIXEL * 3;
// The furthest vertical taps are center +/- (2.4 + 1.2). Include the
// upper vertex of each bilinear interval when sizing the row window.
const HORIZONTAL_CACHE_ROWS = Math.ceil(2 * (SURROUND_RADIUS + TENT_RADIUS)) + 2;

interface HeightSamples {
  columns: Float64Array;
  rows: Float64Array;
  horizontal: Float64Array;
  horizontalStride: number;
}

function prepareAxisCoordinate(table: Float64Array, offset: number, coordinate: number, maximum: number): void {
  const clamped = Math.max(0, Math.min(maximum, coordinate));
  const first = Math.min(maximum - 1, Math.max(0, Math.floor(clamped)));
  table[offset] = first;
  table[offset + 1] = Math.min(maximum, first + 1);
  table[offset + 2] = clamped - first;
}

function prepareFilteredAxis(table: Float64Array, offset: number, center: number, maximum: number): void {
  prepareAxisCoordinate(table, offset, center, maximum);
  prepareAxisCoordinate(table, offset + 3, center - TENT_RADIUS, maximum);
  prepareAxisCoordinate(table, offset + 6, center + TENT_RADIUS, maximum);
}

function prepareAxis(table: Float64Array, offset: number, coordinate: number, maximum: number): void {
  prepareFilteredAxis(table, offset, coordinate, maximum);
  prepareFilteredAxis(table, offset + 9, coordinate + 1.6, maximum);
  prepareFilteredAxis(table, offset + 18, coordinate - 1.6, maximum);
  prepareFilteredAxis(table, offset + 27, coordinate - SURROUND_RADIUS, maximum);
  prepareFilteredAxis(table, offset + 36, coordinate + SURROUND_RADIUS, maximum);
}

function prepareHorizontalColumn(
  field: VisualHeightfield,
  samples: HeightSamples,
  xOffset: number,
  firstRow: number,
  lastRow: number,
): void {
  const { columns, horizontal, horizontalStride } = samples;
  const { vertices } = field;
  const vertexStride = field.width + 1;
  const column = xOffset / 3;
  for (let row = firstRow; row <= lastRow; row++) {
    const vertex = row * vertexStride;
    let into = (row % HORIZONTAL_CACHE_ROWS) * horizontalStride + column;
    for (let axis = xOffset; axis < xOffset + AXIS_VALUES_PER_PIXEL; axis += 3) {
      const tx = columns[axis + 2];
      horizontal[into++] = vertices[vertex + columns[axis]] * (1 - tx) + vertices[vertex + columns[axis + 1]] * tx;
    }
  }
}

function samplePreparedHeight(samples: HeightSamples, column: number, yOffset: number): number {
  const { rows, horizontal } = samples;
  const ty = rows[yOffset + 2];
  const top = horizontal[rows[yOffset] + column];
  const bottom = horizontal[rows[yOffset + 1] + column];
  return top * (1 - ty) + bottom * ty;
}

/** Three taps share one row pair. Keep the original tent-filter sum order. */
function filteredHeight(samples: HeightSamples, column: number, yOffset: number): number {
  const { rows, horizontal } = samples;
  const top = rows[yOffset] + column;
  const bottom = rows[yOffset + 1] + column;
  const yFraction = rows[yOffset + 2];
  const topWeight = 1 - yFraction;
  const center = (horizontal[top] * topWeight + horizontal[bottom] * yFraction) * 4;
  const left = horizontal[top + 1] * topWeight + horizontal[bottom + 1] * yFraction;
  const right = horizontal[top + 2] * topWeight + horizontal[bottom + 2] * yFraction;
  const cardinal = left + right
    + samplePreparedHeight(samples, column, yOffset + 3)
    + samplePreparedHeight(samples, column, yOffset + 6);
  return (center + cardinal) / 8;
}

function filteredGradient(samples: HeightSamples, column: number, yOffset: number): { dx: number; dy: number } {
  const derivativeRadius = 1.6;
  return {
    dx: (filteredHeight(samples, column + 3, yOffset) -
      filteredHeight(samples, column + 6, yOffset)) / (derivativeRadius * 2),
    dy: (filteredHeight(samples, column, yOffset + 9) -
      filteredHeight(samples, column, yOffset + 18)) / (derivativeRadius * 2),
  };
}

/** One previous lighting pass per mounted stage. No renderer resources or
 * course references are retained. The two pixel buffers are read-only once
 * published, even when an edit arrives before the next frame. */
export interface LightingPass {
  theme: LandTheme | undefined;
  style: string;
  density: number;
  vertices: Float32Array;
  shaded: Uint8Array;
  grades: Float64Array;
  counts: Uint32Array;
  raster: MacroLandformRaster;
}

export function createLandformLightingCache(cache: { previous?: LightingPass } = {}) {
  return (field: VisualHeightfield, tiles: readonly Terrain[], theme: LandTheme | undefined,
    samplesPerTile: number, style: "default" | "parkland-daylight") =>
    buildMacroLandformRaster(field, tiles, theme, samplesPerTile, style, cache);
}

export function macroLandformTiles(tiles: readonly Terrain[], grassBacksWaste: boolean): Terrain[] {
  return tiles.map(terrain => terrain === "water" || terrain === "wetland" || (grassBacksWaste && terrain === "waste_area")
    ? "rough" : terrain);
}

/**
 * Builds a world-anchored, continuous slope-light raster from the shared
 * presentation heightfield. The derivative is sampled across tile borders;
 * no tile edge or adjacency is emitted into the image. Organic hazards and
 * paths are transparent so their purpose-built planes remain visually level.
 */
export function buildMacroLandformRaster(
  field: VisualHeightfield,
  tiles: readonly Terrain[],
  theme: LandTheme | undefined,
  samplesPerTile = 4,
  style: "default" | "parkland-daylight" = "default",
  cache?: { previous?: LightingPass },
): MacroLandformRaster {
  const density = Math.max(2, Math.min(8, Math.round(samplesPerTile)));
  const width = field.width * density;
  const height = field.height * density;
  const prior = cache?.previous;
  const previous = prior && prior.raster.width === width && prior.raster.height === height
    && prior.density === density && prior.theme === theme && prior.style === style ? prior : undefined;
  const shaded = cache ? Uint8Array.from(tiles, t => Number(isShadedLand(t))) : undefined;
  let first = 0, end = height;
  if (previous && shaded) {
    first = height;
    end = 0;
    // Every changed vertex influences the tent filter up to 3.6 tiles
    // away, plus one bilinear interval. Include both sides of that halo.
    const radius = Math.ceil(SURROUND_RADIUS + TENT_RADIUS + 1);
    for (let i = 0; i < field.vertices.length; i++) {
      if (field.vertices[i] === previous.vertices[i]) continue;
      const y = Math.floor(i / (field.width + 1));
      first = Math.min(first, (y - radius) * density);
      end = Math.max(end, (y + radius) * density);
    }
    for (let i = 0; i < shaded.length; i++) {
      if (shaded[i] === previous.shaded[i]) continue;
      const y = Math.floor(i / field.width);
      first = Math.min(first, y * density);
      end = Math.max(end, (y + 1) * density);
    }
    if (first >= end) return previous.raster;
    first = Math.max(0, first);
    end = Math.min(height, end);
  }
  const shadow = previous ? previous.raster.shadow.slice() : new Uint8ClampedArray(width * height * 4);
  const highlight = previous ? previous.raster.highlight.slice() : new Uint8ClampedArray(width * height * 4);
  if (previous) {
    shadow.fill(0, first * width * 4, end * width * 4);
    highlight.fill(0, first * width * 4, end * width * 4);
  }
  const grades = previous ? previous.grades.slice() : new Float64Array(height);
  const counts = previous ? previous.counts.slice() : new Uint32Array(height);
  const owner = getBiomeDefinition(theme).content.materials.terrain;
  const profile = SHADE_PROFILES[owner];
  // Softer sky light preserves the grade gradient without covering the turf
  // material in a dark pool. One exposure level across adjoining grasses
  // avoids painting an extra height outline at a fairway boundary.
  const shadowGain = style === "parkland-daylight" && owner === "parkland" ? 0.50 : 1;
  const columns = new Float64Array(width * AXIS_VALUES_PER_PIXEL);
  // Only the current output row needs these vertical interpolation weights.
  const rows = new Float64Array(AXIS_VALUES_PER_PIXEL);
  const yOffset = 0;
  const horizontalStride = width * AXIS_SAMPLES_PER_PIXEL;
  const samples = { columns, rows, horizontalStride, horizontal: new Float64Array(horizontalStride * HORIZONTAL_CACHE_ROWS) };
  const preparedUntil = new Int32Array(width).fill(-1);
  let maximumGrade = 0;
  let shadedSamples = 0;

  for (let py = first; py < end; py++) {
    let rowGrade = 0, rowCount = 0;
    const y = (py + 0.5) / density;
    let firstRow = Infinity;
    let lastRow = -1;
    for (let px = 0; px < width; px++) {
      const x = (px + 0.5) / density;
      const terrain = sampleTerrain(tiles, field.width, field.height, x, y);
      if (!isShadedLand(terrain)) continue;
      const offset = (py * width + px) * 4;

      const xOffset = px * AXIS_VALUES_PER_PIXEL;
      if (preparedUntil[px] === -1) prepareAxis(columns, xOffset, x, field.width);
      if (lastRow === -1) {
        prepareAxis(rows, yOffset, y, field.height);
        for (let axis = yOffset; axis < yOffset + AXIS_VALUES_PER_PIXEL; axis += 3) {
          const lower = rows[axis];
          const upper = rows[axis + 1];
          firstRow = Math.min(firstRow, lower);
          lastRow = Math.max(lastRow, upper);
          rows[axis] = (lower % HORIZONTAL_CACHE_ROWS) * horizontalStride;
          rows[axis + 1] = (upper % HORIZONTAL_CACHE_ROWS) * horizontalStride;
        }
      }
      if (preparedUntil[px] < lastRow) {
        // Both ends advance monotonically with y. A column can skip entirely
        // unshaded intervals, so begin at the first row the new window needs.
        prepareHorizontalColumn(field, samples, xOffset, Math.max(firstRow, preparedUntil[px] + 1), lastRow);
        preparedUntil[px] = lastRow;
      }
      const column = px * AXIS_SAMPLES_PER_PIXEL;
      const { dx, dy } = filteredGradient(samples, column, yOffset);
      rowGrade = Math.max(rowGrade, Math.hypot(dx, dy));

      // Diffuse exposure is a two-dimensional surface property, not a stroke
      // following an elevation boundary. Broad normals carry the shoulder and
      // local sky occlusion carries its foot. Flat summits remain flat, with no
      // manufactured vertical face on the reverse bearing.
      const center = filteredHeight(samples, column, yOffset);
      const surround = (filteredHeight(samples, column + 9, yOffset) +
        filteredHeight(samples, column + 12, yOffset) +
        filteredHeight(samples, column, yOffset + 27) +
        filteredHeight(samples, column, yOffset + 36)) / 4;
      const exposure = (1 - 2.8 * (dx * .82 + dy * .57)) /
        Math.sqrt(1 + 7.84 * (dx * dx + dy * dy)) - 1;
      const shadowAlpha = Math.round(shadowGain * Math.min(100,
        Math.max(0, -exposure) * profile.shadow + Math.max(0, surround - center) * profile.ambientGrade,
      ));
      const highlightAlpha = Math.round(Math.min(22, Math.max(0, exposure) * profile.highlight * .45));
      if (shadowAlpha || highlightAlpha) rowCount++;
      shadow[offset + 3] = shadowAlpha;
      highlight[offset] = 255;
      highlight[offset + 1] = 255;
      highlight[offset + 2] = 255;
      highlight[offset + 3] = highlightAlpha;
    }
    grades[py] = rowGrade;
    counts[py] = rowCount;
  }
  for (let row = 0; row < height; row++) {
    maximumGrade = Math.max(maximumGrade, grades[row]);
    shadedSamples += counts[row];
  }
  const raster = { width, height, shadow, highlight, maximumGrade, shadedSamples };
  if (cache && shaded) {
    cache.previous = { theme, style, density, vertices: field.vertices.slice(), shaded, grades, counts, raster };
  }
  return raster;
}

export function rasterAlphaRange(
  raster: Uint8ClampedArray,
  width: number,
  predicate: (x: number, y: number) => boolean,
): { min: number; max: number } {
  let min = 255;
  let max = 0;
  let found = false;
  for (let offset = 3; offset < raster.length; offset += 4) {
    const pixel = (offset - 3) / 4;
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    if (!predicate(x, y)) continue;
    found = true;
    min = Math.min(min, raster[offset]);
    max = Math.max(max, raster[offset]);
  }
  return found ? { min, max } : { min: 0, max: 0 };
}
