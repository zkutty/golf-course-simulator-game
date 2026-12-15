import * as PIXI from "pixi.js";
import type { SurfacePoint, Terrain } from "../../../game/models/types";
import type { LandscapeComponent } from "../../../game/render/landscapeGeometry";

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
  shallows.addColorStop(0, "rgba(255,255,255,.42)");
  shallows.addColorStop(0.55, "rgba(255,255,255,.12)");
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
      const span = width * (0.72 + 0.28 * Math.sin(point.x * 2.1 + point.y * 1.7));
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

/** Small groups of floating leaves mark the original wetland cells within
 * the shared floor mask. Sample every footprint in world space so the beds
 * turn with the lake. The separate habitat scene owns upright shore reeds. */
export function withMarshPatches(
  floor: PIXI.Container,
  component: LandscapeComponent,
  tiles: readonly Terrain[],
  width: number,
  project: (point: SurfacePoint) => SurfacePoint,
): PIXI.Container {
  if (component.terrain !== "water") return floor;
  const cells = component.cells.filter(cell => tiles[cell] === "wetland");
  if (!cells.length) return floor;
  const beds = new PIXI.Graphics();
  beds.eventMode = "none";
  beds.label = "pond-marsh";
  for (const cell of cells) {
    let seed = Math.imul(cell + 1, 0x9e3779b1);
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const x = cell % width + 0.5;
    const y = Math.floor(cell / width) + 0.5;
    const phase = random() * Math.PI * 2;
    // Offset patches of submerged foliage, broken up along the margins.
    for (let j = 0; j < 5; j++) {
      const cx = x + (random() - 0.5) * 0.48;
      const cy = y + (random() - 0.5) * 0.48;
      const radius = 0.26 + random() * 0.26;
      const points = Array.from({ length: 16 }, (_, i) => {
        const angle = i * Math.PI / 8;
        const r = radius * (1 + 0.18 * Math.sin(3 * angle + phase + j) + 0.08 * Math.sin(5 * angle + phase));
        return project({ x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
      });
      beds.poly(points).fill({ color: j % 2 ? 0x659c68 : 0x235f4a, alpha: 0.26 });
    }
    const count = 5 + Math.floor(random() * 5);
    for (let j = 0; j < count; j++) {
      const theta = phase + j * 2.4;
      const distance = 0.11 * Math.sqrt(j);
      const cx = x + Math.cos(theta) * distance;
      const cy = y + Math.sin(theta) * distance;
      const radius = 0.045 + 0.065 * random();
      const pad = Array.from({ length: 10 }, (_, i) => {
        const angle = theta + i * Math.PI / 5;
        const r = i === 0 ? radius * 0.22 : radius;
        return project({ x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
      });
      beds.poly(pad.map(p => ({ x: p.x, y: p.y + 0.85 }))).fill({ color: 0x173e39, alpha: 0.78 });
      beds.poly(pad).fill({ color: [0x809c47, 0xa8b855, 0x608344][j % 3], alpha: 0.94 });
    }
  }
  const surface = new PIXI.Container();
  surface.eventMode = "none";
  surface.addChild(floor, beds);
  return surface;
}
