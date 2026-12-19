import { walkDistance, walkProfile, type WalkProfile } from "../presentation/walking";
import type { PlayerRoundCourseSnapshot } from "../models/playerProTypes";
import type { Point } from "../models/types";
import { ELEVATION_STEP_YARDS } from "../rules/obstacleCollision";
import { decodeControlledRoundSnapshotV2 } from "../rules/roundSnapshot";

/** Presentation geometry only. Distances use the frozen course's tile units. */
export interface PlayerWalkRoute {
  profile?: WalkProfile;
  points: Point[];
  distance: number;
}

const WALKABLE = new Set(["green", "fairway", "tee", "rough", "deep_rough", "sand", "waste_area", "path"]);
const MAX_SEARCH_NODES = 512;
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** Bounded deterministic ground routing; failure intentionally keeps the camera cut. */
export function playerWalkRoute(course: PlayerRoundCourseSnapshot, from: Point, to: Point, maxYards: number, range: "short" | "fairway" = "short"): PlayerWalkRoute | undefined {
  const direct = distance(from, to), scale = course.yardsPerTile;
  if (!Number.isFinite(direct) || direct < .025 || !Number.isFinite(scale) || scale <= 0
    || direct * scale > maxYards || direct > (range === "fairway" ? 34 : 16) || !Number.isInteger(course.width) || !Number.isInteger(course.height)
    || course.width <= 0 || course.height <= 0 || !course.elevations || !Array.isArray(course.obstacles)
    || course.obstacles.length > 16_384) return undefined;
  const limit = Math.min(range === "fairway" ? 38 : 18, maxYards / scale, direct * 1.75 + 1);
  const minX = Math.max(0, Math.floor(Math.min(from.x, to.x)) - 3);
  const minY = Math.max(0, Math.floor(Math.min(from.y, to.y)) - 3);
  const maxX = Math.min(course.width - 1, Math.floor(Math.max(from.x, to.x)) + 3);
  const maxY = Math.min(course.height - 1, Math.floor(Math.max(from.y, to.y)) + 3);
  const decoded = course.rulesSnapshot ? decodeControlledRoundSnapshotV2(course.rulesSnapshot) : undefined;
  if (decoded && (!decoded.ok || decoded.value.snapshot.width !== course.width || decoded.value.snapshot.height !== course.height)) return undefined;
  const rules = decoded?.ok ? decoded.value : undefined;
  const obstacles = course.obstacles.filter(obstacle => !Number.isFinite(obstacle.x) || !Number.isFinite(obstacle.y)
    || (obstacle.x >= minX - 1 && obstacle.x <= maxX + 2 && obstacle.y >= minY - 1 && obstacle.y <= maxY + 2));
  if (obstacles.length > 512 || obstacles.some(obstacle => !Number.isFinite(obstacle.x) || !Number.isFinite(obstacle.y))) return undefined;
  const elevation = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= course.width || y >= course.height) return undefined;
    const index = y * course.width + x, value = course.elevations[index];
    if (!WALKABLE.has(course.tiles[index]!) || !Number.isFinite(value)
      || (rules && (!rules.inBounds[index] || rules.penaltyComponents[index] !== 0))) return undefined;
    return value!;
  };
  // At most one terrain step and a 60% grade; steeper edges keep the cut.
  const maxStep = Math.min(ELEVATION_STEP_YARDS, scale * .6) / ELEVATION_STEP_YARDS;
  const safe = (a: Point, b: Point) => {
    if (a.x < 0 || a.y < 0 || b.x < 0 || b.y < 0 || a.x >= course.width || b.x >= course.width
      || a.y >= course.height || b.y >= course.height) return false;
    const dx = b.x - a.x, dy = b.y - a.y, length = distance(a, b);
    for (const obstacle of obstacles) {
      const t = length ? Math.max(0, Math.min(1, ((obstacle.x - a.x) * dx + (obstacle.y - a.y) * dy) / (length * length))) : 0;
      const radius = obstacle.type === "tree" ? .45 : obstacle.type === "bush" ? .85 : obstacle.type === "rock" ? .75 : 1;
      if (Math.hypot(obstacle.x - a.x - dx * t, obstacle.y - a.y - dy * t) <= radius) return false;
    }
    // Exact crossings plus interval midpoints prevent skipping narrow hazard clips.
    const cuts = [0, 1];
    for (const axis of ["x", "y"] as const) {
      const delta = b[axis] - a[axis];
      if (!delta) continue;
      for (let edge = Math.floor(Math.min(a[axis], b[axis])) + 1; edge <= Math.max(a[axis], b[axis]); edge++) cuts.push((edge - a[axis]) / delta);
    }
    cuts.sort((left, right) => left - right);
    const samples = [...cuts, ...cuts.slice(1).map((cut, index) => (cuts[index]! + cut) / 2)].sort((left, right) => left - right);
    let prior: number | undefined;
    for (const t of samples) {
      const x = a.x + dx * t, y = a.y + dy * t;
      // At an exact edge/corner validate both sides, so diagonal corner cutting is forbidden.
      const xs = Math.abs(x - Math.round(x)) < 1e-9 ? [Math.round(x) - 1, Math.round(x)] : [Math.floor(x)];
      const ys = Math.abs(y - Math.round(y)) < 1e-9 ? [Math.round(y) - 1, Math.round(y)] : [Math.floor(y)];
      const heights = xs.flatMap(tx => ys.map(ty => elevation(tx, ty)));
      if (heights.some(height => height === undefined)) return false;
      const values = heights as number[];
      if (Math.max(...values) - Math.min(...values) > maxStep
        || (prior !== undefined && values.some(height => Math.abs(height - prior!) > maxStep))) return false;
      prior = values[0]!;
    }
    return true;
  };
  if (!safe(from, from) || !safe(to, to)) return undefined;
  const timed = (points: Point[], distance: number) => {
    const profile = walkProfile(course, points, .5);
    return profile ? { points, distance, profile } : { points, distance };
  };
  if (safe(from, to)) return timed([{ ...from }, { ...to }], direct);
  type Node = { point: Point; cost: number; estimate: number; parent?: Node };
  const open: Node[] = [], costs = new Map<string, number>();
  const key = (point: Point) => `${point.x},${point.y}`;
  // Connect the real origin to every visible legal center in the bounded window.
  // A forced origin-cell center can add backtracking that exhausts the yard budget
  // before an otherwise short detour is found or its path can be simplified.
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const point = { x: x + .5, y: y + .5 };
    const cost = distance(from, point), estimate = cost + distance(point, to);
    if (estimate > limit || !safe(from, point)) continue;
    costs.set(key(point), cost);
    open.push({ point, cost, estimate });
  }
  for (let visited = 0; open.length && visited < MAX_SEARCH_NODES; visited++) {
    let best = 0;
    for (let index = 1; index < open.length; index++) if (open[index]!.estimate < open[best]!.estimate) best = index;
    const node = open.splice(best, 1)[0]!;
    if (node.cost !== costs.get(key(node.point))) continue;
    if (node.estimate > limit) continue;
    if (safe(node.point, to)) {
      const points = [{ ...to }];
      for (let cursor: Node | undefined = node; cursor; cursor = cursor.parent) points.push(cursor.point);
      points.push({ ...from });
      points.reverse();
      // Remove grid zigzags only when the full replacement segment remains verified.
      const smooth = [points[0]!];
      for (let index = 0; index < points.length - 1;) {
        let end = points.length - 1;
        while (end > index + 1 && !safe(points[index]!, points[end]!)) end--;
        smooth.push(points[end]!);
        index = end;
      }
      const total = smooth.slice(1).reduce((sum, point, index) => sum + distance(smooth[index]!, point), 0);
      return total <= limit ? timed(smooth, total) : undefined;
    }
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      const point = { x: node.point.x + dx!, y: node.point.y + dy! };
      if (point.x < minX || point.x > maxX + 1 || point.y < minY || point.y > maxY + 1) continue;
      const cost = node.cost + distance(node.point, point), estimate = cost + distance(point, to);
      if (estimate > limit || cost >= (costs.get(key(point)) ?? Infinity) || !safe(node.point, point)) continue;
      costs.set(key(point), cost);
      open.push({ point, cost, estimate, parent: node });
    }
  }
  return undefined;
}

/** Travel by arc length, so a turn never shortcuts an obstacle or resets the feet. */
export function playerWalkSample(route: PlayerWalkRoute, progress: number) {
  const distance = walkDistance(route.distance, Math.max(0, Math.min(1, progress)), route.profile);
  let remaining = distance;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1]!, b = route.points[i]!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (remaining <= length || i === route.points.length - 1) {
      const t = length ? Math.min(1, remaining / length) : 0;
      return { point: progress >= 1 ? b : { x: a.x + dx * t, y: a.y + dy * t }, dx, dy, distance };
    }
    remaining -= length;
  }
  return null;
}
