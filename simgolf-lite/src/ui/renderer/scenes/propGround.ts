import type { Graphics } from "pixi.js";
import type { Building, Decoration, DecorationKind, Point, Terrain } from "../../../game/models/types";
import { buildingEntrance, buildingSpec } from "../../../game/models/buildings";
import { isoDepth, worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";

/** Billboards are bottom anchored. These smaller props have a narrower
 * foot than a whole diamond, so rest them nearer the center of the tile. */
export function decorationLift(kind: DecorationKind) {
  switch (kind) {
    case "bin": case "lamp": return 11;
    case "tee_sign": case "fence": return 7;
    case "planter": return 4;
    default: return 0;
  }
}

export const naturalFootLip = (width: number) => width * .145;

const path = 0xb69f7e, shade = 0x4e4634, sun = 0xe2cf9e;
const directions = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
const turf = (t?: Terrain) => t === "fairway" || t === "rough" || t === "deep_rough";
const walk = (t?: Terrain) => t === "path" || turf(t);

function segment(g: Graphics, a: Point, b: Point, color: number, width: number, alpha: number, rise = 0) {
  g.moveTo(a.x, a.y - rise);
  g.lineTo(b.x, b.y - rise);
  g.stroke({ color, width, alpha, cap: "round" });
}

function face(g: Graphics, points: Point[], color: number, alpha: number) {
  g.moveTo(points[0].x, points[0].y);
  for (const p of points.slice(1)) g.lineTo(p.x, p.y);
  g.fill({ color, alpha });
}

/** A single adjacency index for the entire static scene. The host retains the
 * drawing until an edit, quality change or camera turn invalidates the scene. */
export function propGround(snapshot: RenderSnapshot) {
  const { course, effectiveTiles, surfaceHeightAt, rotation, graphicsQuality } = snapshot;
  const { width, height } = course;
  const index = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height ? y * width + x : -1;
  const occupied = new Map<number, DecorationKind>();
  for (const d of course.decorations ?? []) occupied.set(index(d.x, d.y), d.kind);
  const surface = (x: number, y: number) => effectiveTiles[index(x, y)];
  const at = (x: number, y: number) => worldToIso(x, y, surfaceHeightAt(x, y), rotation);
  const low = graphicsQuality === "low";
  const high = graphicsQuality === "high";
  const gravel = course.theme === "desert" ? 0xcaab79 : course.theme === "links" ? 0xaba68c : path;
  const adjacent = (p: Point, kind: DecorationKind) => directions.filter(
    d => occupied.get(index(p.x + d.x, p.y + d.y)) === kind && turf(surface(p.x + d.x, p.y + d.y)),
  );

  /** Keep contacts in world axes even when the billboard is mirrored. A landing
   * stops at the edge of a neighboring path instead of painting over its center. */
  function furnish(g: Graphics, item: Decoration, origin: Point) {
    if (!turf(surface(item.x, item.y))) return;
    const center = { x: item.x + .5, y: item.y + .5 };
    const project = (u: number, v: number) => {
      const p = at(center.x + u, center.y + v);
      return { x: p.x - origin.x, y: p.y - origin.y };
    };
    const neighbors = (kind: DecorationKind) => adjacent(item, kind);
    const directPath = directions.find(d => surface(item.x + d.x, item.y + d.y) === "path");
    const seed = item.x * 83 + item.y * 43;
    if (item.kind === "flower_bed") {
      // Push a narrow tongue of mulch into the next bed. The soil lip ends
      // inside that tongue, leaving the exposed sides scalloped.
      const near = neighbors("flower_bed");
      const ring = (scale: number) => Array.from({ length: low ? 16 : 36 }, (_, i) => {
        const t = Math.PI * 2 * i / (low ? 16 : 36);
        const x = Math.cos(t), y = Math.sin(t);
        const r = (.555 + .032 * Math.sin(5 * t + seed) + .014 * Math.sin(9 * t)) * scale;
        const clamp = (v: number, dx: number, dy: number) => {
          const dir = Math.sign(v);
          if (near.some(d => d.x === dx * dir && d.y === dy * dir)) return Math.max(-.5, Math.min(.5, v * 1.4));
          return turf(surface(item.x + dx * dir, item.y + dy * dir)) ? v : Math.max(-.48, Math.min(.48, v));
        };
        return project(clamp(x * r, 1, 0), clamp(y * r, 0, 1));
      });
      face(g, ring(1.07), 0x374721, .6);
      face(g, ring(1), course.theme === "desert" ? 0xb88b55 : 0x745235, .95);
      if (!low) ring(.9).forEach((p, i, points) => {
        const next = points[(i+1) % points.length];
        if (i % 3 === 0) segment(g, p, { x: (p.x + next.x)/2, y: (p.y + next.y)/2 },
          i % 2 ? 0xc69f68 : 0x402c20, .92, .75);
      });
      return;
    }
    const bay = item.kind === "bench" || item.kind === "parked_cart" || item.kind === "bin";
    const contacts = bay ? [...neighbors("bench"), ...neighbors("bin"), ...neighbors("parked_cart")] : [];
    const extent = {
      bench: [.59, .52], parked_cart: [.59, .56], lamp: [.2, .2], bin: [.24, .24],
      tee_sign: [.35, .17], planter: [.39, .39], ornamental_feature: [.47, .47], fence: [.47, .13],
      bridge: [0, 0], boardwalk: [0, 0],
    }[item.kind];
    const [w, d] = item.rotation % 2 ? [extent[1], extent[0]] : extent;
    const side = (dx: number, dy: number) => {
      if (contacts.some(n => n.x === dx && n.y === dy)) return .5;
      const x = item.x + dx, y = item.y + dy;
      const free = turf(surface(x,y)) && !occupied.has(index(x,y));
      return Math.min(dx ? w : d, free ? .62 : .48);
    };
    const u0 = -side(-1, 0), u1 = side(1, 0), v0 = -side(0, -1), v1 = side(0, 1);
    const slab = (inset: number) => {
      const a = u0 + inset, b = u1 - inset, c = v0 + inset, f = v1 - inset;
      // A wider bay may use the grass shoulder, never a diagonal hazard.
      const k = Math.max(.065, Math.max(-a,b) + Math.max(-c,f) - .99);
      return [project(a+k,c), project(b-k,c), project(b,c+k), project(b,f-k),
        project(b-k,f), project(a+k,f), project(a,f-k), project(a,c+k)];
    };
    face(g, slab(0), shade, .82);
    face(g, slab(.026), bay ? gravel : 0xa1997c, .94);
    if (directPath && bay) {
      const { x, y } = directPath;
      const join = (r: number, s: number) => project(r*x - s*y, r*y + s*x);
      const span = item.kind === "bin" ? .2 : .31;
      face(g, [join(.17,-span), join(.78,-span*.86), join(.78,span*.86), join(.17,span)], gravel, .95);
      for (const sign of [-1, 1]) segment(g, join(.4, span*sign), join(.74,span*.86*sign), shade, .85, .85);
    }
    if (low) return;
    if (bay) {
      for (let i = 0; i < (high ? 16 : 7); i++) {
        const h = Math.imul(seed + (i + 17) * (i + 29), 0x45d9f3b) >>> 0;
        const p = project(u0*.78 + (h & 255) / 255 * (u1-u0)*.78,
          v0*.78 + ((h >>> 16) & 255) / 255 * (v1-v0)*.78);
        segment(g, p, { x: p.x + 1.2, y: p.y + .2 }, i % 2 ? shade : sun, .8, .58);
      }
    } else {
      segment(g, project(u0+.065,v0+.03), project(u1-.065,v0+.03), sun, 1, .73);
      segment(g, project(u0+.03,v0+.065), project(u0+.03,v1-.065), sun, 1, .73);
    }
  }

  function entrance(g: Graphics, building: Building, support: number) {
    const p = buildingEntrance(course, building);
    if (!walk(surface(p.x, p.y)) || occupied.has(index(p.x, p.y))) return;
    const { w, d } = buildingSpec(building);
    const dx = p.x < building.x ? -1 : p.x >= building.x + w ? 1 : 0;
    const dy = p.y < building.y ? -1 : p.y >= building.y + d ? 1 : 0;
    if (!dx && !dy) return;
    const point = (r: number, s: number) => {
      const x = p.x + .5 + dx*r - dy*s, y = p.y + .5 + dy*r + dx*s;
      return r <= -.5 ? worldToIso(x, y, support, rotation) : at(x, y);
    };
    const reach = surface(p.x,p.y) === "path" ? -.23 : surface(p.x+dx,p.y+dy) === "path" ? .74 : .37;
    const width = building.type === "cart_rental" ? .48 : .43;
    face(g, [point(-.5,-width),point(reach,-width),point(reach,width),point(-.5,width)], gravel, .98);
    for (const side of [-width, width]) {
      segment(g, point(-.5,side),point(reach,side),shade, 2.3, .82);
      segment(g, point(-.5,side),point(reach,side),sun, .8, .87, .6);
    }
    if (!low) for (let r = -.39; r < reach; r += .24) {
      segment(g, point(r,-width),point(r,width),shade,.75,.5);
      segment(g, point(r,-width),point(r,width),sun,.66,.65,.65);
    }
  }

  function banks(g: Graphics, tiles: Point[], timber: boolean) {
    for (const i of [0, tiles.length - 1]) {
      const p = tiles[i], next = tiles[i ? i - 1 : 1];
      if (!next || !walk(surface(p.x, p.y))) continue;
      const dx = p.x - next.x, dy = p.y - next.y;
      const pt = (r: number, s: number) => at(p.x+.5+r*dx-s*dy, p.y+.5+r*dy+s*dx);
      const end = surface(p.x,p.y) === "path" ? .08 : surface(p.x+dx,p.y+dy) === "path" ? .76 : .45;
      face(g, [pt(-.15,-.42),pt(end,-.29),pt(end,.29),pt(-.15,.42)], gravel, .95);
      for (const sign of [-1,1]) {
        const a = pt(-.39,.42*sign), b = pt(.09,.37*sign);
        segment(g, a,b,shade,5,.97);
        segment(g, a,b,timber ? 0xad7f47 : 0xaa9e82,3.8,.98,1.1);
        segment(g, a,b,timber ? 0xe9bc7e : 0xede2ba,1,.85,2.6);
        if (!low && timber) for (let j=0; j<4; j++) {
          const base = pt(-.32+.07*j,.46*sign);
          segment(g, base, {x: base.x + (j-1.5)*1.4, y: base.y - 3 - j%2*2}, j%2 ? 0x788944 : 0x52632c, 1.3,.94);
        }
      }
      if (!low) for (let r=.05; r<end; r+=.13) segment(g,pt(r,-.3),pt(r,.3),timber ? 0x684d30 : shade,.95,.7);
    }
  }
  function fence(g: Graphics, shadow: Graphics, post: Point, links: Point[]) {
    const cx = post.x + .5, cy = post.y + .5;
    const base = at(cx, cy);
    g.zIndex = isoDepth(cx, cy, surfaceHeightAt(cx, cy), rotation) + .05;
    const timber = course.theme === "links" ? 0x897660 : 0x985d2e;
    function upright(p: Point) {
      shadow.ellipse(p.x, p.y, 5, 2.5);
      shadow.fill({ color: 0x51432c, alpha: .72 });
      const cap = { x: p.x, y: p.y - 17 };
      segment(g, p, cap, 0x49311f, 5, 1);
      segment(g, p, cap, timber, 3.6, 1);
      segment(g, { x: p.x-1, y: p.y }, { x: cap.x-1, y: cap.y }, 0xd7a76c, .9, .9);
      g.ellipse(cap.x, cap.y, 2.3, 1.2);
      g.fill({ color: 0xffda98, alpha: 1 });
    }
    for (const d of links) {
      const end = at(cx + d.x/2, cy + d.y/2);
      for (const h of [5, 13]) {
        segment(g, base, end, 0x4b351f, 4, 1, h);
        segment(g, base, end, timber, 2.8, 1, h);
        if (!low) segment(g, base, end, 0xe8b982, .8, 1, h + 1);
      }
      segment(shadow, base, end, 0x302514, 3, .24);
    }
    upright(base);
    g.eventMode = shadow.eventMode = "none";
  }
  return { furnish, banks, entrance, adjacent, fence };
}
