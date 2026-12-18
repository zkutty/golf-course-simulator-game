import type { Terrain } from "../models/types";
import { worldToIso, type IsoRotation } from "./iso";
import { sampleVisualHeight, type VisualHeightfield } from "./landscapeGeometry";
import type { ParklandComposableMeshGeometry } from "./parklandComposable";
import type { FairwaySurface } from "./parklandFairwayCurve";

// Below 96 KiB of triangle indices, prefer rebuilding to retaining a stream.
export const MIN_GROUND_INDICES = 24 * 1024;

interface Stream {
  curved: boolean;
  cells: readonly number[];
  geometry: ParklandComposableMeshGeometry;
}
interface Ground {
  tiles: readonly Terrain[];
  presentation: readonly Terrain[];
  rotation: IsoRotation;
  subdivisions: number;
  field: VisualHeightfield;
  streams: Map<string, Stream>;
}

// One prior projection per renderer layer. Keep only CPU arrays, never Pixi
// resources. The renderer replaces both tile arrays on semantic edits.
const previous = new WeakMap<object, Ground>();

export function groundProjector(
  layer: object, tiles: readonly Terrain[], presentation: readonly Terrain[],
  field: VisualHeightfield, rotation: IsoRotation, subdivisions: number, surface?: FairwaySurface,
) {
  const prior = previous.get(layer);
  const streams = new Map<string, Stream>();
  previous.set(layer, { tiles, presentation, field, rotation, subdivisions, streams });
  const { width, height, vertices } = field;
  const sameGrid = prior && prior.tiles === tiles && prior.presentation === presentation
    && prior.rotation === rotation && prior.subdivisions === subdivisions
    && prior.field.width === width && prior.field.height === height;
  const changed = new Set<number>();
  if (sameGrid) {
    const stride = width + 1;
    for (let i = 0; i < vertices.length; i++) {
      if (vertices[i] === prior.field.vertices[i]) continue;
      const x = i % stride, y = Math.floor(i / stride);
      // Also update any fairway vertices displaced into the neighboring cell.
      for (let row = Math.max(0, y - 2); row <= Math.min(height - 1, y + 1); row++) {
        for (let col = Math.max(0, x - 2); col <= Math.min(width - 1, x + 1); col++) {
          const cell = row * width + col;
          changed.add(cell);
        }
      }
      if (changed.size > 512) return undefined;
    }
  }
  return (role: string, cells: readonly number[], build: () => ParklandComposableMeshGeometry, curved = true) => {
    if (cells.length * subdivisions ** 2 * 6 < MIN_GROUND_INDICES) return build();
    const old = sameGrid && prior.streams.get(role);
    let geometry: ParklandComposableMeshGeometry;
    if (!old || old.curved !== curved || old.cells.length !== cells.length || cells.some((c, i) => c !== old.cells[i])) {
      geometry = build();
    } else {
      geometry = old.geometry;
      let positions: Float32Array | undefined;
      const { indices } = geometry;
      // Each cell owns the same ordered triangle indices even when
      // neighboring quads share vertices. A common boundary samples the
      // same world point from either side, including fairway displacement.
      const corners = [[0, 0, 0], [1, 0, 1], [1, 1, 2], [0, 1, 5]];
      for (let i = 0; changed.size && i < cells.length; i++) {
        const cell = cells[i];
        if (!changed.has(cell)) continue;
        positions ??= geometry.positions.slice();
        for (let dy = 0; dy < subdivisions; dy++) for (let dx = 0; dx < subdivisions; dx++) {
          const quad = (i * subdivisions + dy) * subdivisions + dx;
          for (const [cx, cy, offset] of corners) {
            const index = indices[quad * 6 + offset];
            let x = cell % width + (dx + cx) / subdivisions;
            let y = Math.floor(cell / width) + (dy + cy) / subdivisions;
            const displaced = curved && surface?.cells[cell] ? surface(x, y) : undefined;
            if (displaced) { x = displaced.x; y = displaced.y; }
            const point = worldToIso(x, y, sampleVisualHeight(field, x, y), rotation);
            positions[index * 2] = point.x;
            positions[index * 2 + 1] = point.y;
          }
        }
      }
      if (positions) geometry = { ...geometry, positions };
    }
    streams.set(role, { cells, geometry, curved });
    return geometry;
  };
}
