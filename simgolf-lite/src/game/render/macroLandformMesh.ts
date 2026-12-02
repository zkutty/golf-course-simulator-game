import type { Point } from "../models/types";

/** World-anchored macro grid; data is read-only after construction. */
export function buildMacroLandformMeshData(width: number, height: number, project: (point: Point) => Point) {
  const subdivisions = 2;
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
