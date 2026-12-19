import type { Point } from "../models/types";
import { worldToIso, type IsoRotation } from "./iso";
import { sampleVisualHeight, type VisualHeightfield } from "./landscapeGeometry";

const subdivisions = 2;

/** World-anchored macro grid; data is read-only after construction. */
export function buildMacroLandformMeshData(width: number, height: number, project: (point: Point) => Point) {
  const columns = width * subdivisions + 1;
  // Match the original inclusive vertex / exclusive cell loops, including
  // finite fractional or empty dimensions; normalized courses are integral.
  const vertexColumns = Math.max(0, Math.floor(width * subdivisions) + 1);
  const vertexRows = Math.max(0, Math.floor(height * subdivisions) + 1);
  const cellColumns = Math.max(0, Math.ceil(width * subdivisions));
  const cellRows = Math.max(0, Math.ceil(height * subdivisions));
  const positions = new Float32Array(vertexColumns * vertexRows * 2);
  const uvs = new Float32Array(positions.length);
  const indices = new Uint32Array(cellColumns * cellRows * 6);
  let vertexOffset = 0;
  for (let sy = 0; sy <= height * subdivisions; sy++) {
    for (let sx = 0; sx <= width * subdivisions; sx++) {
      const x = sx / subdivisions;
      const y = sy / subdivisions;
      const point = project({ x, y });
      positions[vertexOffset] = point.x;
      positions[vertexOffset + 1] = point.y;
      uvs[vertexOffset] = x / width;
      uvs[vertexOffset + 1] = y / height;
      vertexOffset += 2;
    }
  }
  let indexOffset = 0;
  for (let sy = 0; sy < height * subdivisions; sy++) {
    for (let sx = 0; sx < width * subdivisions; sx++) {
      const topLeft = sy * columns + sx;
      const topRight = topLeft + 1;
      const bottomLeft = topLeft + columns;
      const bottomRight = bottomLeft + 1;
      indices[indexOffset++] = topLeft;
      indices[indexOffset++] = topRight;
      indices[indexOffset++] = bottomRight;
      indices[indexOffset++] = topLeft;
      indices[indexOffset++] = bottomRight;
      indices[indexOffset++] = bottomLeft;
    }
  }
  return { positions, uvs, indices };
}

/** One relief grid per stage. Reproject the half-tile samples touched by
 * changed height vertices. Both relief passes may still read the old array
 * until the previous scene has been retired. */
export function createMacroLandformMeshCache() {
  let previous: {
    field: VisualHeightfield;
    rotation: IsoRotation;
    data: ReturnType<typeof buildMacroLandformMeshData>;
  } | undefined;
  return (field: VisualHeightfield, rotation: IsoRotation) => {
    const { width, height, vertices } = field;
    const project = ({ x, y }: Point) => worldToIso(x, y, sampleVisualHeight(field, x, y), rotation);
    const rebuild = () => {
      const data = buildMacroLandformMeshData(width, height, project);
      previous = { field: { width, height, vertices: vertices.slice() }, rotation, data };
      return data;
    };
    if (!previous || previous.rotation !== rotation || previous.field.width !== width || previous.field.height !== height) {
      return rebuild();
    }
    const prior = previous.field.vertices;
    const changed: number[] = [];
    for (let i = 0; i < vertices.length; i++) {
      if (Object.is(prior[i], vertices[i])) continue;
      changed.push(i);
      // Beyond this point the overlapping neighborhoods can cost as much
      // as a full grid pass. Bulk grading need not allocate a long worklist.
      if (changed.length * 9 > vertices.length * 4) return rebuild();
    }
    if (!changed.length) return previous.data;
    const positions = previous.data.positions.slice();
    const columns = width * subdivisions + 1;
    for (const i of changed) {
      const x = (i % (width + 1)) * subdivisions;
      const y = Math.floor(i / (width + 1)) * subdivisions;
      // Only the vertex itself and adjacent midpoints have nonzero
      // interpolation weight on this vertex.
      for (let sy = Math.max(0, y - 1); sy <= Math.min(height * subdivisions, y + 1); sy++) {
        for (let sx = Math.max(0, x - 1); sx <= Math.min(width * subdivisions, x + 1); sx++) {
          const point = project({ x: sx / subdivisions, y: sy / subdivisions });
          const offset = (sy * columns + sx) * 2;
          positions[offset] = point.x;
          positions[offset + 1] = point.y;
        }
      }
      prior[i] = vertices[i];
    }
    previous.data = { ...previous.data, positions };
    return previous.data;
  };
}
