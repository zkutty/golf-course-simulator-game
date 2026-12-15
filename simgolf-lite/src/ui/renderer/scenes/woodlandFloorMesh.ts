import * as PIXI from "pixi.js";
import { worldToIso } from "../../../game/render/iso";
import type { WoodlandFloor } from "../../../game/render/woodlandFloor";
import type { RenderSnapshot } from "../RenderSnapshot";

/** One draped mesh for every stand. All pixel data and geometry are owned
 * by this scene, independent of the resident biome atlas. */
export function woodlandFloorMesh(floor: WoodlandFloor, snapshot: RenderSnapshot) {
  const { cells, stride, width, height, pixels } = floor;
  const positions = new Float32Array(cells.length * 8);
  const uvs = new Float32Array(positions.length);
  const indices = new Uint32Array(cells.length * 6);
  const columns = width / stride;
  for (const [i, cell] of cells.entries()) {
    const x = cell % snapshot.course.width, y = Math.floor(cell / snapshot.course.width);
    const ox = (i % columns) * stride, oy = Math.floor(i / columns) * stride;
    for (let corner = 0; corner < 4; corner++) {
      const dx = corner & 1, dy = corner >> 1;
      const at = i * 8 + corner * 2;
      const p = worldToIso(x + dx, y + dy, snapshot.surfaceHeightAt(x + dx, y + dy), snapshot.rotation);
      positions[at] = p.x;
      positions[at + 1] = p.y;
      uvs[at] = (ox + 0.5 + dx * (stride - 1)) / width;
      uvs[at + 1] = (oy + 0.5 + dy * (stride - 1)) / height;
    }
    const v = i * 4;
    indices.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
  }
  const source = new PIXI.BufferImageSource({
    resource: pixels, width, height, format: "rgba8unorm", alphaMode: "premultiplied-alpha",
  });
  source.style.scaleMode = "linear";
  const mesh = new PIXI.Mesh({
    geometry: new PIXI.MeshGeometry({ positions, uvs, indices }), texture: new PIXI.Texture({ source }),
  });
  mesh.label = "parkland-woodland-floor";
  mesh.eventMode = "none";
  return mesh;
}
