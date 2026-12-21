import type { Point, Terrain } from "../models/types";
import type { ShotMotionEventV1 } from "../rules/shotMotion";
import { ballTerrainAt, type BallCourse } from "../geometry/bunkerContact";
import { pointToSegmentDistance } from "../geometry/componentRings";
import { buildLandscapeComponents, pointInLandscapeRing, type LandscapeComponent } from "./landscapeGeometry";

type Quality = "high" | "medium" | "low";
// Leave room for the white ball and the softened fringe at isometric depth.
const GREEN_CLEARANCE = .24;
const TURF_CLEARANCE = .12;
const contours = new WeakMap<readonly string[], Map<string, readonly LandscapeComponent[]>>();
const motionOffsets = new WeakMap<readonly ShotMotionEventV1[], WeakMap<readonly string[], Map<string, readonly Point[]>>>();
const endpointOffsets = new WeakMap<readonly string[], Map<string, Point>>();

function greens(course: BallCourse, quality: Quality): readonly LandscapeComponent[] {
  let cache = contours.get(course.tiles);
  if (!cache) { cache = new Map(); contours.set(course.tiles, cache); }
  const key = `${course.width}:${course.height}:${quality === "high"}`;
  let result = cache.get(key);
  if (!result) {
    result = buildLandscapeComponents(course.tiles as readonly Terrain[], course.width, course.height, {
      cornerRadius: quality === "high" ? .4 : .32, cornerSegments: quality === "high" ? 4 : 2,
    }).filter(component => component.terrain === "green");
    cache.set(key, result);
  }
  return result;
}

function greenDistance(components: readonly LandscapeComponent[], point: Point): number {
  let distance = Infinity, inside = false;
  for (const component of components) {
    let contains = false;
    for (const ring of component.rings) {
      if (pointInLandscapeRing(ring, point)) contains = !contains;
      for (let index = 0; index < ring.length; index++) {
        distance = Math.min(distance, pointToSegmentDistance(point, ring[index], ring[(index + 1) % ring.length]));
      }
    }
    inside ||= contains;
  }
  return inside ? distance : -distance;
}

/**
 * Saved shots use floor(point) for turf lies but are displayed at point + .5.
 * At a green edge those conventions can disagree. Keep the physical endpoint
 * untouched and move only its presentation toward its own cell's centre,
 * stopping as soon as the ball clears the existing rounded cut. Integer cup
 * and tee anchors already sit at cell centres and therefore remain exact.
 * The returned point is still in shot coordinates (the projector adds .5).
 */
function resolveGreenShotRenderPoint(course: BallCourse, point: Point, quality: Quality): Point {
  const col = Math.floor(point.x), row = Math.floor(point.y);
  if (col < 0 || row < 0 || col >= course.width || row >= course.height) return point;
  const lie = ballTerrainAt(course, point);
  // Bunker banks, water entries and paths retain their established contacts.
  if (!["green", "rough", "deep_rough", "fairway", "tee"].includes(lie)) return point;
  // Avoid contour work for shots which cannot possibly overlap a green.
  let nearby = false;
  for (let y = Math.max(0, row - 1); y <= Math.min(course.height - 1, row + 2); y++) {
    for (let x = Math.max(0, col - 1); x <= Math.min(course.width - 1, col + 2); x++) {
      if (course.tiles[y * course.width + x] === "green") nearby = true;
    }
  }
  if (!nearby) return point;
  const components = greens(course, quality).filter(component => {
    const bounds = component.bounds;
    return point.x + .5 >= bounds.minX - 1 && point.x + .5 <= bounds.maxX + 1
      && point.y + .5 >= bounds.minY - 1 && point.y + .5 <= bounds.maxY + 1;
  });
  const direction = lie === "green" ? 1 : -1;
  const clearance = lie === "green" ? GREEN_CLEARANCE : TURF_CLEARANCE;
  const world = { x: point.x + .5, y: point.y + .5 };
  if (greenDistance(components, world) * direction >= clearance) return point;
  const center = { x: col + .5, y: row + .5 };
  if (greenDistance(components, center) * direction < clearance) return point;
  let low = 0, high = 1;
  for (let iteration = 0; iteration < 14; iteration++) {
    const t = (low + high) / 2;
    const at = { x: world.x + (center.x - world.x) * t, y: world.y + (center.y - world.y) * t };
    if (greenDistance(components, at) * direction >= clearance) high = t;
    else low = t;
  }
  return { x: point.x + (col - point.x) * high, y: point.y + (row - point.y) * high };
}

export function greenShotRenderPoint(course: BallCourse, point: Point, quality: Quality = "high"): Point {
  let cache = endpointOffsets.get(course.tiles);
  if (!cache) { cache = new Map(); endpointOffsets.set(course.tiles, cache); }
  const key = `${course.width}:${course.height}:${quality === "high"}:${point.x}:${point.y}`;
  let offset = cache.get(key);
  if (!offset) {
    const adjusted = resolveGreenShotRenderPoint(course, point, quality);
    offset = { x: adjusted.x - point.x, y: adjusted.y - point.y };
    // Compatibility shots can supply moving points. Bound that cache rather
    // than retaining a render entry for every animation sample indefinitely.
    if (cache.size >= 512) cache.delete(cache.keys().next().value!);
    cache.set(key, offset);
  }
  return offset.x || offset.y ? { x: point.x + offset.x, y: point.y + offset.y } : point;
}

/** Blend render offsets, never the saved path, across committed event times.
 * Contacts with scenery and the cup are fixed anchors. This also makes a
 * corrected rest exactly match the following stroke's corrected launch.
 */
export function greenMotionRenderPoint(
  course: BallCourse, events: readonly ShotMotionEventV1[], point: Point, time: number, quality: Quality = "high",
): Point {
  if (!events.length) return greenShotRenderPoint(course, point, quality);
  let byTiles = motionOffsets.get(events);
  if (!byTiles) { byTiles = new WeakMap(); motionOffsets.set(events, byTiles); }
  let cache = byTiles.get(course.tiles);
  if (!cache) { cache = new Map(); byTiles.set(course.tiles, cache); }
  const key = `${course.width}:${course.height}:${quality === "high"}`;
  let offsets = cache.get(key);
  if (!offsets) {
    offsets = events.map(event => {
      const fixed = event.kind === "collision" || event.kind === "hole_out"
        || events.some(other => other.kind === "collision" && other.time === event.time);
      const at = fixed ? event.point : greenShotRenderPoint(course, event.point, quality);
      return { x: at.x - event.point.x, y: at.y - event.point.y };
    });
    cache.set(key, offsets);
  }
  let beforeIndex = 0, afterIndex = events.length - 1;
  for (let index = 0; index < events.length; index++) {
    if (events[index].time <= time) beforeIndex = index;
    if (events[index].time > time) { afterIndex = index; break; }
  }
  const before = events[beforeIndex], after = events[afterIndex];
  const a = offsets[beforeIndex], b = offsets[afterIndex];
  const t = after.time > before.time ? Math.max(0, Math.min(1, (time - before.time) / (after.time - before.time))) : 0;
  const blend = t * t * (3 - 2 * t);
  return { x: point.x + a.x + (b.x - a.x) * blend, y: point.y + a.y + (b.y - a.y) * blend };
}

/** Approach the adjusted address without changing a walk route or its clock. */
export function greenAddressRenderPoint(course: BallCourse, point: Point, address: Point, quality: Quality = "high"): Point {
  const adjusted = greenShotRenderPoint(course, address, quality);
  const t = Math.max(0, 1 - Math.hypot(point.x - address.x, point.y - address.y) / 1.5);
  const blend = t * t * (3 - 2 * t);
  return { x: point.x + (adjusted.x - address.x) * blend, y: point.y + (adjusted.y - address.y) * blend };
}

/** Rebase presentation onto its adjusted ground while retaining the saved
 * height above that ground. Heights and surface samples use elevation steps;
 * the sampler takes world coordinates (shot coordinates plus half a tile).
 * A supplied physical datum handles discrete saved ground heights which
 * differ from the interpolated presentation surface.
 * Fixed scenery/cup anchors return the exact retained height without sampling.
 */
export function greenRenderElevation(
  point: Point, rendered: Point, elevation: number, surfaceHeightAt: (x: number, y: number) => number,
  physicalGround?: number,
): number {
  if (rendered.x === point.x && rendered.y === point.y) return elevation;
  return elevation + surfaceHeightAt(rendered.x + .5, rendered.y + .5)
    - (physicalGround ?? surfaceHeightAt(point.x + .5, point.y + .5));
}
