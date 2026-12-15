import * as PIXI from "pixi.js";
import type { SurfacePoint } from "../../../game/models/types";

/** Each column is sampled down its center. The first shades the existing
 * grade-to-floor bank strip, the second fades the shallows into open water. */
export function createBankRamp(): PIXI.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 32;
  const context = canvas.getContext("2d")!;
  const bank = context.createLinearGradient(0, 0, 0, canvas.height);
  bank.addColorStop(0, "#e4ffc4");
  bank.addColorStop(0.33, "#bccb9e");
  bank.addColorStop(0.73, "#879b91");
  bank.addColorStop(1, "#445e60");
  context.fillStyle = bank;
  context.fillRect(0, 0, 1, canvas.height);
  const shallows = context.createLinearGradient(0, 0, 0, canvas.height);
  shallows.addColorStop(0, "rgba(255,255,255,.56)");
  shallows.addColorStop(0.55, "rgba(255,255,255,.16)");
  shallows.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = shallows;
  context.fillRect(1, 0, 1, canvas.height);
  const source = new PIXI.CanvasSource({ resource: canvas });
  source.style.scaleMode = "linear";
  return new PIXI.Texture({ source });
}

/** Share the exact floor mask, including dry islands. The water mesh alone
 * receives animated tint, leaving the shallow edge anchored to the bank. */
export function pondSurface(
  mesh: PIXI.Mesh,
  rings: readonly (readonly SurfacePoint[])[],
  project: (point: SurfacePoint) => SurfacePoint,
  cells: number,
  wetland: boolean,
  ramp: PIXI.Texture,
): PIXI.Container {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const width = Math.min(0.32, 0.12 + Math.sqrt(cells) * 0.045);
  for (const ring of rings) {
    const start = positions.length / 2;
    for (const [i, point] of ring.entries()) {
      const previous = ring[(i + ring.length - 1) % ring.length];
      const next = ring[(i + 1) % ring.length];
      const dx = next.x - previous.x;
      const dy = next.y - previous.y;
      // Vary the depth of the shelf in world space and taper at tight turns.
      const span = width * (0.84 + 0.16 * Math.sin(point.x * 2.1 + point.y * 1.7));
      const offset = Math.min(1.2, span / Math.max(1e-6, Math.hypot(dx, dy)));
      const shore = project(point);
      const deep = project({ x: point.x - dy * offset, y: point.y + dx * offset });
      positions.push(shore.x, shore.y, deep.x, deep.y);
      uvs.push(0.75, 0, 0.75, 1);
      const a = start + 2 * i;
      const b = start + 2 * ((i + 1) % ring.length);
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const surface = new PIXI.Container();
  surface.eventMode = "none";
  surface.label = "pond-surface";
  const wash = new PIXI.Mesh({
    geometry: new PIXI.MeshGeometry({
      positions: new Float32Array(positions),
      uvs: new Float32Array(uvs),
      indices: new Uint32Array(indices),
    }),
    texture: ramp,
  });
  wash.tint = wetland ? 0x9fca8c : 0x83ddc6;
  wash.eventMode = "none";
  surface.addChild(mesh, wash);
  return surface;
}
