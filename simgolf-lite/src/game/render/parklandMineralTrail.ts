import type { Point } from "../models/types";

/** Render-only, world-space chips. They never enter the obstacle model. */
export interface MineralFleck extends Point {
  readonly radius: number;
  readonly aspect: number;
  readonly angle: number;
  readonly shade: number;
}

/** A few broken pockets along one bent seam, rather than a radial scatter.
 * The far end loses both stones and size, with grass between each pocket. */
export function parklandMineralTrail(source: Point, seed: number, open: (x: number, y: number) => boolean): MineralFleck[] {
  if (seed % 3 === 0) return [];
  const clear = (x: number, y: number, radius = 0) => {
    for (let ty = Math.floor(y - radius); ty <= Math.floor(y + radius); ty++) {
      for (let tx = Math.floor(x - radius); tx <= Math.floor(x + radius); tx++) if (!open(tx, ty)) return false;
    }
    return true;
  };
  let best: MineralFleck[] = [];
  for (let turn = 0; turn < 4; turn++) {
    let state = seed >>> 0;
    const random = () => {
      state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d);
      state = Math.imul(state ^ (state >>> 12), 0x297a2d39);
      return ((state ^= state >>> 15) >>> 0) / 0x100000000;
    };
    const angle = (seed & 255) / 256 * Math.PI * 2 + turn * Math.PI / 2;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const bend = (random() - .5) * .12;
    const flecks: MineralFleck[] = [];
    let previous = { x: source.x + .5, y: source.y + .5 };
    for (let pocket = 0; pocket < 4; pocket++) {
      const distance = [1.02, 2.3, 3.72, 5.08][pocket] + random() * .25;
      // Alternating broad shoulders and gaps prevent a row of footprints.
      const side = bend * distance * distance + (pocket % 2 ? -1 : 1) * (.5 + random() * .7);
      const cx = source.x + .5 + distance * cos - side * sin;
      const cy = source.y + .5 + distance * sin + side * cos;
      let connected = true;
      for (let step = 1; step <= 6; step++) {
        if (!clear(previous.x + (cx - previous.x) * step / 6, previous.y + (cy - previous.y) * step / 6)) connected = false;
      }
      if (!connected) break;
      previous = { x: cx, y: cy };
      const count = [6, 4, 3, 2][pocket];
      let placed = 0;
      for (let attempt = 0; attempt < count * 5 && placed < count; attempt++) {
        const along = (random() - .5) * 1.12;
        const across = (random() - .5) * (2.1 - pocket * .18);
        const x = cx + along * cos - across * sin;
        const y = cy + along * sin + across * cos;
        const radius = (.2 + random() * .1) * (1 - pocket * .13);
        const aspect = .6 + random() * .28;
        const chipAngle = random() * Math.PI;
        const shade = random();
        if (!clear(x, y, radius)) continue;
        if (flecks.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < ((p.radius + radius) * .86) ** 2)) continue;
        flecks.push({ x, y, radius, aspect, angle: chipAngle, shade });
        placed++;
      }
    }
    if (flecks.length > best.length) best = flecks;
    if (flecks.length === 15) break;
  }
  return best;
}

/** Angular, unequal faces read as mineral fragments even at the floor LOD. */
export function sampleMineralFleck(fleck: MineralFleck, x: number, y: number): number {
  const dx = x - fleck.x, dy = y - fleck.y;
  const u = (dx * Math.cos(fleck.angle) + dy * Math.sin(fleck.angle)) / fleck.radius;
  const v = (-dx * Math.sin(fleck.angle) + dy * Math.cos(fleck.angle)) / (fleck.radius * fleck.aspect);
  return Math.min(1 - Math.abs(u), 1 - Math.abs(v), 1.3 - Math.abs(u + .58 * v));
}
