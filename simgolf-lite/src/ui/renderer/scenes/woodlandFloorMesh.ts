import * as PIXI from "pixi.js";
import { worldToIso } from "../../../game/render/iso";
import type { WoodlandFloor } from "../../../game/render/woodlandFloor";
import type { RenderSnapshot } from "../RenderSnapshot";

function woodlandFloorTexture({ pixels, width, height }: WoodlandFloor) {
  const source = new PIXI.BufferImageSource({
    resource: pixels, width, height, format: "rgba8unorm", alphaMode: "premultiplied-alpha",
  });
  source.style.scaleMode = "linear";
  return new PIXI.Texture({ source });
}

function projectPositions(positions: Float32Array, floor: WoodlandFloor, snapshot: RenderSnapshot, divisions: number) {
  const { cells } = floor;
  const width = snapshot.course.width;
  const { surfaceHeightAt, rotation } = snapshot;
  let index = 0;
  for (const cell of cells) {
    const x = cell % width, y = Math.floor(cell / width);
    for (let row = 0; row <= divisions; row++) for (let col = 0; col <= divisions; col++) {
      const px = x + col / divisions, py = y + row / divisions;
      const p = worldToIso(px, py, surfaceHeightAt(px, py), rotation);
      positions[index++] = p.x;
      positions[index++] = p.y;
    }
  }
}

export function reprojectWoodlandFloor(mesh: PIXI.Mesh, floor: WoodlandFloor, snapshot: RenderSnapshot, divisions: number) {
  const buffer = mesh.geometry.getBuffer("aPosition");
  projectPositions(buffer.data as Float32Array, floor, snapshot, divisions);
  buffer.update();
}

/** One draped mesh for every stand. All pixel data and geometry are owned
 * by this scene, independent of the resident biome atlas. */
export function woodlandFloorMesh(
  floor: WoodlandFloor, snapshot: RenderSnapshot, label = "parkland-woodland-floor", divisions = 1,
) {
  const { cells, stride, width, height } = floor;
  const side = divisions + 1;
  const positions = new Float32Array(cells.length * side * side * 2);
  projectPositions(positions, floor, snapshot, divisions);
  const uvs = new Float32Array(positions.length);
  const indices = new Uint32Array(cells.length * divisions * divisions * 6);
  const columns = width / stride;
  let index = 0;
  for (let i = 0; i < cells.length; i++) {
    const ox = (i % columns) * stride, oy = Math.floor(i / columns) * stride;
    // A denser grid puts a vertex at the trunk's actual contact height.
    for (let row = 0; row < side; row++) for (let col = 0; col < side; col++) {
      const dx = col / divisions, dy = row / divisions;
      const v = i * side * side + row * side + col;
      uvs[2 * v] = (ox + 0.5 + dx * (stride - 1)) / width;
      uvs[2 * v + 1] = (oy + 0.5 + dy * (stride - 1)) / height;
      if (row < divisions && col < divisions) {
        indices[index++] = v;
        indices[index++] = v + 1;
        indices[index++] = v + side;
        indices[index++] = v + side;
        indices[index++] = v + 1;
        indices[index++] = v + side + 1;
      }
    }
  }
  const mesh = new PIXI.Mesh({
    geometry: new PIXI.MeshGeometry({ positions, uvs, indices }), texture: woodlandFloorTexture(floor),
  });
  mesh.label = label;
  mesh.eventMode = "none";
  return mesh;
}
