import { overlapsPlay, onPlayingSurface } from "../../../game/property/arrivalOverlap";
import type { Course, Point } from "../../../game/models/types";
import type { PropertyAsset } from "../../../game/property/types";

export interface ParkingOpening extends Point {
  /** Unit normal pointing out of the lot. */
  dx: number;
  dy: number;
}

export interface ParkingBay extends Point {
  angle: number;
  /** Distance along the aisle from its entrance. */
  along: number;
  side: number;
}

export interface ParkingLayout {
  drive?: ParkingOpening;
  walk?: ParkingOpening;
  /** Local axes run into the lot from the drive and across the central aisle. */
  point: (along: number, across: number) => Point;
  depth: number;
  width: number;
  angle: number;
  bays: ParkingBay[];
  /** Pedestrian-only strip from the boundary to the aisle. */
  footway?: { from: Point; to: Point; normal: Point };
  route: Point[];
}

function crossing(lot: PropertyAsset, points: readonly Point[]) {
  const inside = (p: Point) => p.x >= lot.x && p.y >= lot.y && p.x < lot.x + lot.width && p.y < lot.y + lot.height;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (inside(a) === inside(b)) continue;
    const [p, q] = inside(a) ? [a, b] : [b, a];
    const dx = q.x - p.x, dy = q.y - p.y;
    if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
    return { x: p.x + .5 + dx / 2, y: p.y + .5 + dy / 2, dx, dy };
  }
}

export function parkingLayout(course: Course, lot: PropertyAsset): ParkingLayout {
  const road = lot.kind === "parking" ? course.property?.assets.find(a =>
    a.kind === "road" && a.route && crossing(lot,a.route.points)) : undefined;
  const route = road?.route?.points ?? [];
  const drive = crossing(lot, route);
  const walk = crossing(lot, lot.pedestrianRoute?.points ?? []);
  const dx = drive ? -drive.dx : 1, dy = drive ? -drive.dy : 0;
  const depth = dx ? lot.width : lot.height, width = dx ? lot.height : lot.width;
  const cx = lot.x + lot.width / 2, cy = lot.y + lot.height / 2;
  const angle = Math.atan2(dy, dx);
  const point = (u: number, v: number): Point => ({
    x: cx + (u - depth / 2) * dx - v * dy,
    y: cy + (u - depth / 2) * dy + v * dx,
  });
  const across = (p: Point) => (p.y - cy) * dx - (p.x - cx) * dy;
  const along = (p: Point) => (p.x - cx) * dx + (p.y - cy) * dy + depth / 2;
  const offset = drive ? across(drive) : 0;
  const blocked = Boolean(course.tiles && overlapsPlay(course, lot));
  const connected = road?.enabled && !road.constructionDaysRemaining && !blocked
    && (!course.tiles || !overlapsPlay(course,road))
    && route.every((p,i) => i === 0 || Math.abs(p.x-route[i-1].x)+Math.abs(p.y-route[i-1].y) === 1);
  const layout: ParkingLayout = { drive, walk, point, depth, width, angle, bays: [], route: connected ? route : [] };
  // A walk arriving at the end of an aisle turns inside the lot, in the
  // reserved end bay. A side entrance crosses only its own row of stalls.
  if (walk) {
    const fromEnd = !!(walk.dx * dx + walk.dy * dy);
    const u = fromEnd ? Math.max(.5, Math.min(depth - .5, along(walk))) : along(walk);
    const v = across(walk);
    if (Math.abs(v) > .72) {
      layout.footway = { from: point(u, v), to: point(u, Math.sign(v) * .72), normal: { x: dx, y: dy } };
    }
  }
  const spacing = (depth - .32) / Math.floor(depth);
  for (const side of [-1, 1]) {
    for (let i = 0; i < Math.floor(depth); i++) {
      const u = .16 + spacing * (i + .5);
      if (width < 4 || spacing < .85) continue;
      // Older drives can enter off-centre, including the corner of the lot.
      // Keep their turning apron free instead of parking across the drive.
      if (drive && u < 2.12 && side * offset > .5) continue;
      if (walk && Math.abs(along(walk) - u) < 1.2 && side * across(walk) > .3) continue;
      if (blocked && [-.43,0,.43].some(s => [.3,.9,1.6].some(d => onPlayingSurface(course,point(u+s,side*(width/2-d)))))) continue;
      layout.bays.push({ ...point(u, side * (width / 2 - 1.1)), angle: angle + side * Math.PI / 2, along: u, side });
    }
  }
  return layout;
}
