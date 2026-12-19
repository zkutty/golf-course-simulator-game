import type { BankPatch, ShoreCover } from "../../../game/render/pondFringe";
import { hashString, random01 } from "../../../game/geometry/bunkerContours";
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
  shallows.addColorStop(0, "rgba(255,255,255,.65)");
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
  const width = Math.min(0.48, 0.14 + Math.sqrt(cells) * 0.08);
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
  addPondReflections(surface, rings, project, cells);
  return surface;
}

export function addPondReflections(surface: PIXI.Container, rings: readonly (readonly SurfacePoint[])[],
  project: (p: SurfacePoint) => SurfacePoint, cells: number) {
  // Short, discontinuous reflections inside the existing floor mask.
  // Ripples stay horizontal in screen space, but their roots turn with the lake.
  const reflections = new PIXI.Graphics();
  reflections.eventMode = "none";
  let remaining = Math.min(100, cells * 5);
  for (const ring of rings) {
    const seed = Math.floor((ring[0]?.x ?? 0) * 311 + (ring[0]?.y ?? 0) * 571);
    for (let i = 0; i < ring.length && remaining > 0; i += 2) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const d = (.06 + random01(seed, i) ** 2 * .74) / Math.max(.001, Math.hypot(b.x - a.x, b.y - a.y));
      const at = project({ x: a.x - (b.y - a.y) * d, y: a.y + (b.x - a.x) * d });
      const length = 1 + random01(seed, i + 1) * 5;
      reflections.ellipse(at.x, at.y, length, .35 + .1 * length)
        .fill({ color: i % 6 ? 0xb5ebcf : 0x173448, alpha: i % 6 ? .24 : .32 });
      remaining--;
    }
  }
  surface.addChild(reflections);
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

/** Draw into a shared static layer after the bank mesh. The roots and
 * partial reflections meet at its actual waterline, even on a raised bank. */
export function paintBankPatch(g: PIXI.Graphics, p: SurfacePoint, patch: BankPatch, dormancy: number) {
  const { x, y } = p;
  const s = patch.scale;
  const r = (n: number) => random01(patch.seed, n);
  const dry = dormancy > .55 || patch.tuft === "saltgrass";
  // Low leaves spread out from the taller stems at the waterline.
  if (patch.tuft) {
    for (let i = 0; i < 8; i++) {
      const a = x + (r(60 + i) - .5) * 17 * s;
      const b = y - r(70 + i) * 3.5 * s;
      const w = (1 + 2.6 * r(80 + i)) * s;
      g.ellipse(a, b, w, w * .66).fill(dry ? 0x726332 : 0x345630);
      g.ellipse(a - w * .22, b - w * .39, w * .81, w * .47).fill(dry ? 0xb29a52 : 0x829c45);
    }
  }
  g.ellipse(x + s, y + 1.2 * s, 8 * s, 2.7 * s).fill({ color: 0x203e38, alpha: .5 });
  if (patch.rock) {
    const warm = patch.tuft === "saltgrass" || r(0) > .72;
    for (let i = 0; i < 1 + Math.floor(3 * r(9)); i++) {
      const w = s * (i === 0 ? 4 + 3 * r(8) : 1.8 + 2.4 * r(i));
      const h = w * (.72 + .5 * r(i + 4));
      const a = x + (i === 0 ? -2 : i === 1 ? -7 : 3) * s, b = y + (i + r(20 + i)) * s;
      g.poly([a-w,b, a-w*.8,b-h*.62, a-w*.24,b-h, a+w*.7,b-h*.82, a+w,b, a,b+w*.26])
        .fill(warm ? 0x75624e : 0x515a58);
      g.poly([a-w,b, a-w*.8,b-h*.62, a-w*.24,b-h, a+w*.7,b-h*.82, a+w*.18,b-h*.46, a-w*.12,b])
        .fill(warm ? 0xb39773 : 0x939889);
      g.poly([a-w*.8,b-h*.62, a-w*.24,b-h, a+w*.7,b-h*.82, a,b-h*.64]).fill(warm ? 0xe1cca1 : 0xd3d0b1);
    }
  }
  if (patch.tuft) {
    const a = x + (patch.rock ? 5 : 0) * s;
    const height = s * (.55 + .6 * r(45)) * (patch.tuft === "saltgrass" ? 6 : patch.tuft === "sea-rush" ? 10 : 12);
    for (let i = 0; i < 11; i++) {
      const spread = (r(10 + i) - .5) * 2, root = a + spread * 3.6 * s;
      const tip = root + spread * 4 * s, top = y - height * (.44 + .56 * r(30 + i));
      const color = (dry ? [0x66552d, 0xa48a44, 0xe5c26c] : [0x27492c, 0x617d2f, 0xb4c953])[i % 3];
      g.poly([root - s, y, tip, top, root + .8 * s, y + .4 * s]).fill(color);
      if (i % 4 === 0) g.moveTo(root, y + 1).lineTo(tip, y + (y - top) * .35)
        .stroke({ width: s, color: 0x264f49, alpha: .46 });
    }
    if (patch.tuft === "broadleaf-cattail" && height >= 8) for (const side of [-1, 1]) {
      const tip = a + side * 2 * s, top = y - height * (side < 0 ? .87 : 1.14);
      g.moveTo(a, y).lineTo(tip, top).stroke({ width: s, color: 0x576025 });
      g.ellipse(tip, top, 1.05 * s, 2.6 * s).fill(0x76431f);
    }
  }
  g.moveTo(x - 4 * s, y + 2 * s).lineTo(x + 3 * s, y + 2 * s)
    .stroke({ color: 0xb1e1c6, width: .9 * s, alpha: .7 });
}

// Weather the visible bank between the same two projected contours used
// by the skirt. No separate silhouette or changes to the playable shore.
export function bankWeathering(g: PIXI.Graphics, key: string, grade: readonly SurfacePoint[],
  floor: readonly SurfacePoint[], limit: number) {
  const seed = hashString(key);
  let count = 0;
  for (let i = 0; i < grade.length && count < limit; i++) {
    const a = grade[i], b = floor[i], j = (i + 1) % grade.length;
    if (b.y - a.y < 3 || random01(seed, Math.floor(i / 5)) < .35) continue;
    const edge = (k: number, fraction: number) => ({
      x: grade[k].x + (floor[k].x - grade[k].x) * fraction,
      y: grade[k].y + (floor[k].y - grade[k].y) * fraction,
    });
    const cut = (k: number) => edge(k, .19 + random01(seed, k + 100) * .42);
    const c = cut(i), d = cut(j);
    g.poly([c.x,c.y, d.x,d.y, floor[j].x,floor[j].y, b.x,b.y])
      .fill({ color: random01(seed, i + 200) < .5 ? 0x9b7b54 : 0x6f6047, alpha: .59 });
    // Scatter chips of exposed rock in pockets, leaving bare earth
    // between them. Spacing and size follow the bank in world order.
    if (random01(seed, i + 510) < .5) {
      const stone = edge(i, .5 + .44 * random01(seed, i + 530));
      const w = .8 + random01(seed, i + 300) * 2.2;
      g.ellipse(stone.x, stone.y, w, .65 * w).fill({color: 0x474c42, alpha: .88});
      g.ellipse(stone.x - .25 * w, stone.y - .35 * w, .76 * w, .4 * w).fill(0xaca689);
    }
    if (random01(seed, i + 400) < .58) {
      g.poly([a.x-2,a.y+1, a.x-3,a.y-3, a.x,a.y-1, a.x+2,a.y-5, a.x+1,a.y+1])
        .fill({color: 0x839542, alpha: .9});
    }
    count++;
  }
  return count;
}

// Soft ground shadows and broken, low tufts carry the bank into the rough.
// Keep the existing tree, bush and seasonal litter renderers above this layer.
export function paintShoreCover(g: PIXI.Graphics, at: SurfacePoint, patch: ShoreCover, dry: boolean) {
  const r = (n: number) => random01(patch.seed, n);
  const s = patch.scale;
  const { x, y } = at;
  const shade = dry ? 0x795736 : patch.wooded ? 0x253c25 : 0x34532e;
  const middle = dry ? 0xa78b4d : patch.wooded ? 0x576831 : 0x688338;
  const tip = dry ? 0xd9bc76 : patch.wooded ? 0x84973c : 0x93ad4c;
  g.ellipse(x, y, s * 14, s * 6.5).fill({ color: shade, alpha: .12 });
  g.ellipse(x - s * 2, y, s * 10, s * 4).fill({ color: shade, alpha: .14 });
  for (let i = 0; i < 4; i++) {
    const a = x + (r(10 + i) - .5) * 18 * s, b = y + (r(20 + i) - .5) * 7 * s;
    const w = (.8 + r(i) * 2.8) * s;
    g.ellipse(a, b, w, .55 * w).fill({ color: i % 2 ? middle : shade, alpha: .68 });
    if (i === 0 || patch.wooded && i === 1) {
      for (const k of [-1, 0, 1]) {
        const h = s * (2 + r(40 + k + i * 3) * (patch.deep || patch.wooded ? 6 : 3));
        g.poly([a - s, b, a + k * h * .76, b - h, a + s, b]).fill(k === 0 ? middle : k < 0 ? shade : tip);
      }
    } else g.ellipse(a - .3 * w, b - .32 * w, .63 * w, .25 * w).fill({ color: tip, alpha: .43 });
  }
}
