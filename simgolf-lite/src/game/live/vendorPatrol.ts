import { operatingCourseViews } from "../models/courseLayouts";
import type { Course, Point, World } from "../models/types";
import { LIVE } from "./liveConfig";
import { isStaffOnDuty, normalizedStaff } from "./pace";
import type { Golfer, LiveState } from "./types";
import { findWalkPath, walkPathAuthority } from "./walkPath";

export interface VendorFrame extends Point {
  id: string;
  name?: string;
  courseId: string;
  dx: number;
  dy: number;
  distance: number;
  guestId?: number;
}

/** Save the small motion cursor, never a terrain grid or a walking path. */
export interface VendorPatrol extends Omit<VendorFrame, "x" | "y"> {
  pos: Point;
  minute: number;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const MAX_VENDORS = 128;
const VENDOR_SPEED = 1.6; // Tiles per game minute, independent of the golfer speed and camera.
const SERVICE_RADIUS = 10;
const routeLengths = new WeakMap<readonly Point[], number[]>();

function cumulative(route: readonly Point[]) {
  let lengths = routeLengths.get(route);
  if (!lengths) {
    lengths = [0];
    for (let i = 1; i < route.length; i++) lengths.push(lengths[i - 1] + distance(route[i - 1], route[i]));
    routeLengths.set(route, lengths);
  }
  return lengths;
}

export function patrolLength(route: readonly Point[]) {
  return cumulative(route).at(-1)!;
}

export function samplePatrol(route: readonly Point[], traveled: number) {
  const lengths = cumulative(route);
  const lap = lengths.at(-1)!;
  if (!(lap > 0) || !Number.isFinite(traveled)) return;
  const d = traveled < 0 ? ((traveled % lap) + lap) % lap : traveled % lap;
  let i = 1;
  while (lengths[i] <= d) i++;
  const a = route[i - 1], b = route[i];
  const length = lengths[i] - lengths[i - 1];
  const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length;
  return { x: a.x + dx * (d - lengths[i - 1]), y: a.y + dy * (d - lengths[i - 1]), dx, dy };
}

/** A concession route stays off tees, putting surfaces and bunkers. Reuse the
 * golfer router's bridge, diagonal clearance, building and scenery rules. */
function vendorGround(course: Course) {
  const tiles = course.tiles.map(t => t === "green" || t === "tee" || t === "sand" || t === "waste_area" ? "water" : t);
  for (const { x, y } of course.obstacles) tiles[y * course.width + x] = "water";
  return { ...course, tiles };
}

export function patrolRoute(course: Course, greens: readonly Point[]): Point[] {
  if (!greens.length) return [];
  const ground = vendorGround(course);
  const { isWalkable } = walkPathAuthority(ground);
  const stops: Point[] = [];
  const candidates = (pin: Point) => {
    const points: Array<Point & { rank: number }> = [];
    for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) {
      const x = Math.round(pin.x) + dx, y = Math.round(pin.y) + dy;
      const r = Math.hypot(dx, dy);
      if (r < 1.5 || r > 4 || !isWalkable(x, y)) continue;
      const path = course.tiles[y * course.width + x] === "path";
      points.push({ x, y, rank: (path ? 0 : 10) + Math.abs(4 - r) - dx * .03 });
    }
    return points.sort((a, b) => a.rank - b.rank);
  };
  for (const pin of greens) {
    const near = candidates(pin)[0];
    if (near && !stops.some(s => distance(s, near) < 1)) stops.push({ x: near.x, y: near.y });
  }
  if (!stops.length) return [];
  const route = [stops[0]];
  function append(to: Point) {
    const path = findWalkPath(ground, route.at(-1)!, to);
    if (path) route.push(...path);
  }
  for (const stop of stops.slice(1)) append(stop);
  // A lone open hole or an island still has a local patrol around its fringe.
  if (route.length === 1) {
    const near = greens.find(pin => distance(pin, route[0]) < 5);
    if (near) {
      const other = candidates(near).find(p => distance(p, route[0]) >= 4);
      if (other) append({ x: other.x, y: other.y });
    }
  }
  if (route.length === 1) return [];
  if (distance(route.at(-1)!, route[0])) append(route[0]);
  // If the closing leg would exceed the path budget, retrace proven legs.
  if (distance(route.at(-1)!, route[0])) route.push(...route.slice(0, -1).reverse());
  return route;
}

const routeCache = new WeakMap<Course, Map<string, Point[]>>();
function layoutRoute(course: Course, id: string, view: Course) {
  let byLayout = routeCache.get(course);
  if (!byLayout) {
    byLayout = new Map();
    routeCache.set(course, byLayout);
  }
  let route = byLayout.get(id);
  if (!route) {
    route = patrolRoute(course, view.holes.flatMap(h => h.tee && h.green ? [h.green] : []));
    byLayout.set(id, route);
  }
  return route;
}

export function tickVendors(state: LiveState, course: Course, world?: World) {
  const previous = state.vendors ?? [];
  const coverage = state.beverageCoverageByCourse;
  const now = state.dayMinute;
  const active: VendorPatrol[] = [];
  if (!state.dayOver && !state.localPractice && now <= LIVE.day.closeMinute && coverage
    && Object.values(coverage).some(n => n > 0)) {
    const views = operatingCourseViews(course);
    const staff = world && normalizedStaff(world, course);
    for (const { layout, course: view } of views) {
      const courseId = layout.id;
      const count = coverage[courseId] ?? 0;
      const cart = (state.operationsByCourse?.[courseId] ?? layout.operations)?.beverage;
      if (!cart || !cart.passes || cart.menu === "off" || !Number.isInteger(count) || count <= 0) continue;
      const route = layoutRoute(course, courseId, view);
      if (!route.length) continue;
      const roster = staff?.filter(s => s.role === "cart_attendant" && isStaffOnDuty(s, now)
        && (s.courseId ?? views[0].layout.id) === courseId);
      const staffed = roster ? Math.min(count, roster.length) : count;
      const saved = previous.filter(v => v.courseId === courseId);
      for (let i = 0; i < staffed && active.length < MAX_VENDORS; i++) {
        const member = roster?.[i];
        const id = member ? courseId + "/" + member.id : saved[i]?.id ?? courseId + "/cart/" + i;
        const prior = saved.find(v => v.id === id);
        const guestId = prior?.guestId !== undefined && state.golfers.some(g =>
          g.id === prior.guestId && !g.finished && g.courseId === courseId) ? prior.guestId : undefined;
        const elapsed = prior ? Math.max(0, now - prior.minute) : Math.max(0, now - (member?.shiftStart ?? 0));
        const traveled = (prior?.distance ?? i * patrolLength(route) / staffed) + (guestId === undefined ? elapsed * VENDOR_SPEED : 0);
        const point = samplePatrol(route, traveled);
        if (!point) continue;
        active.push({ id, name: member?.name ?? prior?.name, courseId, minute: now, distance: traveled, guestId,
          pos: { x: point.x, y: point.y }, dx: point.dx, dy: point.dy });
      }
    }
  }
  if (active.length || previous.length) state.vendors = active;
}

export function vendorFrames(state: LiveState): VendorFrame[] {
  if (state.dayOver) return [];
  return (state.vendors ?? []).map(({ id, name, courseId, guestId, distance, dx, dy, pos }) =>
    ({ id, name, courseId, guestId, distance, dx, dy, ...pos }));
}

export function vendorWaiting(state: Pick<LiveState, "vendors">, guestId: number) {
  return state.vendors?.some(v => v.guestId === guestId) ?? false;
}

export function releaseVendor(state: LiveState, guestId: number) {
  for (const vendor of state.vendors ?? []) if (vendor.guestId === guestId) delete vendor.guestId;
}

export function reserveVendor(state: LiveState, course: Course, g: Golfer, radius = SERVICE_RADIUS) {
  if (g.finished || g.tournamentId || vendorWaiting(state, g.id)) return;
  const nearby = state.vendors?.filter(v => v.courseId === g.courseId && v.guestId === undefined
    && distance(v.pos, g.pos) <= Math.min(SERVICE_RADIUS, radius)).sort((a, b) => distance(a.pos, g.pos) - distance(b.pos, g.pos));
  if (!nearby?.length) return;
  const { isWalkable } = walkPathAuthority(course);
  for (const v of nearby) {
    const cx = Math.round(v.pos.x), cy = Math.round(v.pos.y);
    const points = [{ x: cx - 1, y: cy }, { x: cx + 1, y: cy }, { x: cx, y: cy - 1 }, { x: cx, y: cy + 1 }];
    const rendezvous = points.filter(p => isWalkable(p.x, p.y) && distance(p, v.pos) >= .7 && distance(p, v.pos) <= 1.5
      && !course.obstacles.some(o => o.x === p.x && o.y === p.y))
      .sort((a, b) => distance(a, g.pos) - distance(b, g.pos))[0];
    if (!rendezvous) continue;
    v.guestId = g.id;
    return { id: v.id, pos: { ...v.pos }, rendezvous };
  }
}

export function validVendors(state: Omit<LiveState, "walkCache">) {
  const vendors = state.vendors;
  if (vendors === undefined) return true;
  if (!Array.isArray(vendors) || vendors.length > MAX_VENDORS) return false;
  const ids = new Set<string>();
  const guests = new Set<number>();
  const text = (v: string) => typeof v === "string" && v.length > 0 && v.length <= 1024;
  for (const v of vendors) {
    if (!v || !text(v.id) || ids.has(v.id) || !text(v.courseId) || (v.name !== undefined && !text(v.name))
      || ![v.pos?.x, v.pos?.y, v.minute, v.distance].every(n => Number.isFinite(n) && n >= 0)
      || v.minute > state.dayMinute || !Number.isFinite(v.dx) || !Number.isFinite(v.dy)
      || Math.abs(Math.hypot(v.dx, v.dy) - 1) > 1e-6) return false;
    ids.add(v.id);
    if (v.guestId !== undefined) {
      if (!Number.isSafeInteger(v.guestId) || guests.has(v.guestId)
        || !state.golfers.some(g => g.id === v.guestId && !g.finished && g.courseId === v.courseId
          && (g.detour?.kind === "cart" && g.detour.phase !== "return" && g.detour.vendorId === v.id
            || g.vendorOffer?.vendorId === v.id))) return false;
      guests.add(v.guestId);
    }
  }
  return true;
}
