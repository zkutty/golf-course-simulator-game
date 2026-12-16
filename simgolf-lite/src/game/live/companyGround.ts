import type { Course, Point } from "../models/types";
import { BUILDING_SPECS } from "../models/buildings";
import { isOwnedTile } from "../estate/estate";
import { walkPathAuthority } from "./walkPath";

// Course edits replace the changed collections. Index the live snapshot once
// instead of scanning a whole forest on every sample of each short step.
function indexGround(course: Course) {
  const cells = new Map<number, Point[]>();
  for (const obstacle of course.obstacles) {
    const key = Math.round(obstacle.y) * course.width + Math.round(obstacle.x);
    const bucket = cells.get(key);
    if (bucket) bucket.push(obstacle);
    else cells.set(key, [obstacle]);
  }
  return { cells, paths: walkPathAuthority(course), obstacles: course.obstacles, count: course.obstacles.length,
    buildings: course.buildings, decorations: course.decorations };
}
const grounds = new WeakMap<Course, ReturnType<typeof indexGround>>();

export function companyGround(course: Course, p: Point, allowGreen = false): boolean {
  const x = Math.round(p.x), y = Math.round(p.y);
  if (x < 0 || y < 0 || x >= course.width || y >= course.height || !isOwnedTile(course, x, y)) return false;
  const terrain = course.tiles[y * course.width + x];
  if (!(allowGreen && terrain === "green") && !["tee", "rough", "fairway", "path"].includes(terrain)) return false;
  let ground = grounds.get(course);
  if (!ground || ground.obstacles !== course.obstacles || ground.count !== course.obstacles.length
    || ground.buildings !== course.buildings || ground.decorations !== course.decorations) {
    grounds.set(course, ground = indexGround(course));
  }
  if (!ground.paths.isWalkable(x, y) || ground.paths.bridges.has(y * course.width + x)) return false;
  for (let j = y - 1; j <= y + 1; j++) for (let i = x - 1; i <= x + 1; i++) {
    if (ground.cells.get(j * course.width + i)?.some(o => Math.hypot(o.x - p.x, o.y - p.y) < .8)) return false;
  }
  if (course.buildings.some(building => {
    const spec = BUILDING_SPECS[building.type];
    return p.x > building.x - .75 && p.x < building.x + spec.w - .25
      && p.y > building.y - .75 && p.y < building.y + spec.d - .25;
  })) return false;
  const height = course.elevations[y * course.width + x] ?? 0;
  return [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].every(([nx, ny]) =>
    nx < 0 || ny < 0 || nx >= course.width || ny >= course.height
    || Math.abs((course.elevations[ny * course.width + nx] ?? height) - height) <= 1);
}

export function companyPath(course: Course, from: Point, to: Point, allowGreen = false): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) * 5));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (!companyGround(course, { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, allowGreen)) return false;
  }
  return true;
}
