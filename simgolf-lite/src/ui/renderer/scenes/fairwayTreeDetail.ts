import type * as PIXI from "pixi.js";
import { pointInLandscapeRing } from "../../../game/geometry/componentRings";
import type { TreeBed } from "../../../game/geometry/treeFootprint";
import { isoToWorld, worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";

/** Use the tree's existing contact graphic. The shared floor owns all turf
 * shading, while the small upright blades and roots project at local height. */
export function drawFairwayTreeDetail(
  graphic: PIXI.Graphics, snapshot: RenderSnapshot, beds: ReadonlyMap<number, TreeBed>,
  bed: TreeBed, pine: boolean,
) {
  const cx = bed.x + .5, cy = bed.y + .5;
  const project = (x: number, y: number) => worldToIso(x, y, snapshot.surfaceHeightAt(x, y), snapshot.rotation);
  const foot = project(cx, cy);
  const seed = (bed.x * 79 + bed.y * 67) % 89;
  let n = seed;
  const random = () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
  const high = snapshot.graphicsQuality === "high";
  const low = snapshot.graphicsQuality === "low";
  // Keep the small-study density for ordinary plantings, then share a
  // fixed detail budget across larger stands. Each trunk retains contact.
  const density = Math.min(1, 48 / beds.size);
  const soilCount = Math.floor((low ? 7 : high ? 78 : 36) * density);
  const tufts = Math.floor((low ? 0 : high ? 23 : 11) * density);
  const roots = bed.shrub ? 0 : Math.floor((low ? 3 : 6) * density);
  const shadows = Math.max(1, Math.floor((low ? 1 : 9) * density));
  const soil = pine ? [0x946137, 0x75512c, 0x6e5329] : [0x725431, 0x846035, 0x846838];
  graphic.position.set(foot.x, foot.y);
  graphic.eventMode = "none";
  if (soilCount < 20) {
    graphic.ellipse(0, 0, bed.shrub ? 8 : pine ? 13 : 11, bed.shrub ? 3 : pine ? 6 : 5);
    graphic.fill({ color: soil[1], alpha: .52 });
  }
  for (let i = 0; i < soilCount; i++) {
    const t = random() * Math.PI * 2, r = Math.sqrt(random()) * (bed.shrub ? .243 : pine ? .382 : .348);
    const p = project(cx + r * Math.cos(t), cy + r * Math.sin(t));
    graphic.ellipse(p.x - foot.x, p.y - foot.y, 2.1 + random() * 2.6, 1.5 + random() * .57);
    graphic.fill({ color: soil[i % 3], alpha: Math.min(.64, (high ? .29 : .47) / density) });
  }
  for (let i = 0; i < roots; i++) {
    const t = seed + Math.PI * 2 * i / roots, r = .13 + random() * .156;
    const p = project(cx + r * Math.cos(t), cy + r * Math.sin(t));
    const x = p.x - foot.x, y = p.y - foot.y;
    for (const light of [false, true]) {
      const dy = light ? -.52 : 0;
      graphic.moveTo(0, dy - .4);
      graphic.lineTo(x * .45 + 1, y * .45 + .4 + dy);
      graphic.lineTo(x, y + dy);
      graphic.stroke({ width: light ? .53 : 1.32, color: light ? 0xc69256 : 0x49321c,
        alpha: light ? .82 : .74, cap: "round" });
    }
  }
  for (let i = 0; i < tufts; i++) {
    const edge = bed.ring[Math.floor(random() * bed.ring.length)];
    if (bed.neighbors.some(id => {
      const neighbor = beds.get(id);
      return neighbor && pointInLandscapeRing(neighbor.ring, edge);
    })) continue;
    const f = .68 + .16 * random();
    const wx = cx + f * (edge.x - cx), wy = cy + f * (edge.y - cy);
    const p = project(wx, wy);
    const x = p.x - foot.x, y = p.y - foot.y;
    graphic.ellipse(x, y, 1.8, .56);
    graphic.fill({ color: 0x2b401b, alpha: .49 });
    for (let j = -1; j <= 1; j++) {
      const dx = j * (.85 + random()) + random() * .65, dy = -.5 - random() * 2.25;
      const alpha = .51 + random() * .34;
      // A screen-upright blade can otherwise hang over a path after a turn.
      const tip = isoToWorld(dx, dy, snapshot.rotation);
      if (!pointInLandscapeRing(bed.ring, { x: wx + tip.x, y: wy + tip.y })) continue;
      graphic.moveTo(x + j * .48, y);
      graphic.lineTo(x + dx, y + dy);
      graphic.stroke({ width: .59, color: j ? 0x8ba248 : 0xb5b95a, alpha, cap: "round" });
    }
  }
  for (let i = 0; i < shadows; i++) {
    const a = i * 2.4;
    const k = bed.shrub ? .62 : 1;
    graphic.ellipse((-6 + 6 * Math.cos(a)) * k, 1 + 3 * k * Math.sin(a), 10 * k, 4.5 * k);
    graphic.fill({ color: 0x1d3014, alpha: Math.min(.29, .873 / shadows) });
  }
  graphic.ellipse(0, 0, 6.4, 2);
  graphic.fill({ color: 0x161e10, alpha: .63 });
}


/** Keep grit and chips below a placed rock, on its own grass cell. The
 * billboard cannot drag its stones to the opposite bank when the camera turns. */
export function drawStoneContact(graphic: PIXI.Graphics, snapshot: RenderSnapshot, x: number, y: number) {
  const project = (u: number, v: number) => worldToIso(u, v, snapshot.surfaceHeightAt(u,v), snapshot.rotation);
  const foot = project(x+.5, y+.5);
  const count = snapshot.graphicsQuality === "low" ? 4 : snapshot.graphicsQuality === "high" ? 22 : 12;
  const sandy = snapshot.course.theme === "desert";
  let seed = x*37 + y*91;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const phase = random() * Math.PI * 2;
  graphic.position.set(foot.x, foot.y);
  // A broken soil lip with a few clusters of chips instead of a necklace of
  // equally spaced pebbles. Each tangent stays fixed across camera turns.
  for (let i = 0; i < (count === 4 ? 3 : 10); i++) {
    const a = phase + i*2.4, r = .15 + random()*.13;
    const p = project(x+.5+r*Math.cos(a), y+.5+r*Math.sin(a));
    graphic.ellipse(p.x-foot.x, p.y-foot.y, 6 + random()*2, 2.4 + random()*1.1);
    graphic.fill({color: sandy ? 0x90714c : i%3 ? 0x625231 : 0x67652d, alpha: .48});
  }
  for (let i = 0; i < count; i++) {
    const a = phase + (i%3)*2.28 + random()*.94, r = .275 + random()*.155;
    const p = project(x+.5+r*Math.cos(a), y+.5+r*Math.sin(a));
    const u = p.x-foot.x, v = p.y-foot.y, size = i < 3 ? 1.9 + .48*random() : .49+random()*.92;
    graphic.ellipse(u, v, size*1.23, size*.71);
    graphic.fill({color: 0x372f25, alpha: .72});
    graphic.ellipse(u-.35, v-.58, size, size*.61);
    graphic.fill({color: sandy ? 0xc19a6e : i%3 === 0 ? 0x978463 : 0xa3a091, alpha: .97});
    if (i < 3 && count > 4) {
      graphic.moveTo(u-1, v-.95);
      graphic.lineTo(u+.42, v-1.32);
      graphic.stroke({ color: 0xe5d6af, width: .75, alpha: .9 });
    }
  }
}
