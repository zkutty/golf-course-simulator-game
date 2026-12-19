import { buildingEntrance, buildingFootprintSet, buildingSpec } from "../models/buildings";
import type { Building, Course, Point, Terrain } from "../models/types";
import { decorationTiles } from "../models/siteOccupancy";
import { decodeTerrainBaseline, isOwnedTile } from "../estate/estate";
import type { PropertyAsset, PropertyCourseState } from "./types";

const ROAD_WIDTH = 8;
const ROAD_HEIGHT = 2;
const PARKING_WIDTH = 6;
const PARKING_HEIGHT = 5;
const MAX_GRADE_STEP = 2;
// An extra stretch up to one car park width plus a turn is preferable
// to steering through a stall at the end of the driveway.
const OFFSET_COST = PARKING_WIDTH + 3;

export interface StarterArrivalPlan {
  gateway: Point;
  roadFootprint: { x: number; y: number; width: number; height: number };
  driveway: Point[];
  parking: { x: number; y: number; width: number; height: number };
  pedestrianRoute: Point[];
  clubhouseEntrance: Point;
}

export interface StarterArrivalValidation {
  ok: boolean;
  reason?: string;
  plan?: StarterArrivalPlan;
}

interface ParkingCandidate {
  x: number;
  y: number;
  pedestrianRoute: Point[];
}

interface GatewayCandidate {
  footprint: { x: number; y: number };
  publicPoint: Point;
}

function pointKey(point: Point): string {
  return `${point.x},${point.y}`;
}

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

function manhattan(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function routeIsAdjacent(points: readonly Point[]): boolean {
  return points.length > 0 && points.every((point, index) => index === 0 || manhattan(points[index - 1], point) === 1);
}

function isHazard(terrain: Terrain): boolean {
  return terrain === "water" || terrain === "wetland";
}

function pointInRect(point: Point, rect: { x: number; y: number; width: number; height: number }): boolean {
  return point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
}

/** Replanning may reuse the two access sites. Everything else stays in place. */
function blockedSites(course: Course, planning = false): Set<number> {
  const blocked = buildingFootprintSet(course);
  const mark = ({ x, y }: Point) => blocked.add(y * course.width + x);
  for (const obstacle of course.obstacles ?? []) mark(obstacle);
  for (const item of course.decorations ?? []) decorationTiles(item).forEach(mark);
  // Old tutorial courses may already have a pin on the forecourt. A
  // marker alone must not shut down a working entrance on load. Keep all
  // new routes and replacement footprints clear of every tee and pin.
  if (planning) for (const hole of course.holes) {
    for (const point of [hole.tee, hole.green, ...Object.values(hole.teeBoxes ?? {}), ...Object.values(hole.pinPositions ?? {})]) {
      if (point) mark(point);
    }
  }
  for (const asset of course.property?.assets ?? []) {
    if ((asset.kind === "road" || asset.kind === "parking") && (!planning || asset.id === `property-${asset.kind}-starter`)) continue;
    if (planning) {
      asset.route?.points.forEach(mark);
      asset.pedestrianRoute?.points.forEach(mark);
      asset.stations?.forEach(mark);
    }
    for (let y = asset.y; y < Math.min(course.height, asset.y + asset.height); y++) {
      for (let x = asset.x; x < Math.min(course.width, asset.x + asset.width); x++) blocked.add(y * course.width + x);
    }
  }
  return blocked;
}

function clearPoint(course: Course, point: Point, blocked: ReadonlySet<number>): boolean {
  if (point.x < 0 || point.y < 0 || point.x >= course.width || point.y >= course.height) return false;
  if (!isOwnedTile(course, point.x, point.y)) return false;
  if (isHazard(course.tiles[point.y * course.width + point.x])) return false;
  return !blocked.has(point.y * course.width + point.x);
}

function clearRect(course: Course, rect: { x: number; y: number; width: number; height: number }, blocked: ReadonlySet<number>): boolean {
  let minElevation = Infinity;
  let maxElevation = -Infinity;
  for (let y = rect.y; y < rect.y + rect.height; y++) for (let x = rect.x; x < rect.x + rect.width; x++) {
    if (!clearPoint(course, { x, y }, blocked)) return false;
    const elevation = course.elevations[y * course.width + x] ?? 0;
    minElevation = Math.min(minElevation, elevation);
    maxElevation = Math.max(maxElevation, elevation);
  }
  return maxElevation - minElevation <= 3;
}

function straightRoute(from: Point, to: Point): Point[] {
  const route: Point[] = [{ ...from }];
  let cursor = { ...from };
  while (cursor.x !== to.x) {
    cursor = { x: cursor.x + Math.sign(to.x - cursor.x), y: cursor.y };
    route.push(cursor);
  }
  while (cursor.y !== to.y) {
    cursor = { x: cursor.x, y: cursor.y + Math.sign(to.y - cursor.y) };
    route.push(cursor);
  }
  return route;
}

function reversedStraightRoute(from: Point, to: Point): Point[] {
  return straightRoute(to, from).reverse();
}

function routeHasSafeGrade(course: Course, points: readonly Point[]): boolean {
  return points.every((point, index) => {
    if (index === 0) return true;
    const previous = points[index - 1];
    const previousElevation = course.elevations[previous.y * course.width + previous.x] ?? 0;
    const elevation = course.elevations[point.y * course.width + point.x] ?? 0;
    return Math.abs(elevation - previousElevation) <= MAX_GRADE_STEP;
  });
}

function candidateParkingRects(clubhouse: Building): Array<{ x: number; y: number }> {
  const candidates: Array<{ x: number; y: number }> = [];
  const seen = new Set<string>();
  const lateralOffsets = [-1, 0, -2, 1, -3, 2, -4, 3, -5, 4, -6, 5, -7, 6];
  const add = (x: number, y: number) => {
    const key = `${x},${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ x, y });
  };
  for (let gap = 2; gap <= 12; gap++) {
    for (const offset of lateralOffsets) {
      add(clubhouse.x + offset, clubhouse.y + 3 + gap);
      add(clubhouse.x + offset, clubhouse.y - PARKING_HEIGHT - gap);
      add(clubhouse.x + 3 + gap, clubhouse.y + offset);
      add(clubhouse.x - PARKING_WIDTH - gap, clubhouse.y + offset);
    }
  }
  return candidates;
}

// Distance from the central cell (or central pair) of this lot edge.
// A perpendicular approach there opens into an aisle rather than a stall.
function edgeOffset(p: Point, lot: Point) {
  const x = p.x - lot.x, y = p.y - lot.y;
  return x === 0 || x === PARKING_WIDTH - 1
    ? Math.abs(y - Math.floor(PARKING_HEIGHT / 2))
    : Math.floor(Math.abs(x - (PARKING_WIDTH - 1) / 2));
}

function outsideDoor(club: Building, door: Point) {
  const { w, d } = buildingSpec(club);
  return {
    x: door.x + (door.x < club.x ? -1 : door.x >= club.x + w ? 1 : 0),
    y: door.y + (door.y < club.y ? -1 : door.y >= club.y + d ? 1 : 0),
  };
}

function parkingCandidates(course: Course, clubhouse: Building, entrance: Point, blocked: ReadonlySet<number>, keep?: Point): ParkingCandidate[] {
  const raw = keep ? [keep] : candidateParkingRects(clubhouse);
  const candidates: ParkingCandidate[] = [];
  const landing = outsideDoor(clubhouse, entrance);
  const square = clearPoint(course, landing, blocked) && routeHasSafeGrade(course, [entrance, landing]);
  for (const rect of raw) {
    const parking = { ...rect, width: PARKING_WIDTH, height: PARKING_HEIGHT };
    if (!clearRect(course, parking, blocked) || pointInRect(entrance, parking)) continue;
    const boundary: Point[] = [];
    for (let x = parking.x; x < parking.x + parking.width; x++) {
      boundary.push({ x, y: parking.y }, { x, y: parking.y + parking.height - 1 });
    }
    for (let y = parking.y + 1; y < parking.y + parking.height - 1; y++) {
      boundary.push({ x: parking.x, y }, { x: parking.x + parking.width - 1, y });
    }
    let pedestrianRoute: Point[] | null = null;
    for (const end of square ? [landing, entrance] : [entrance]) {
      const cost = (p: Point) => manhattan(p, end) + edgeOffset(p, parking) * 2;
      boundary.sort((a, b) => cost(a) - cost(b) || a.y - b.y || a.x - b.x);
      for (const target of boundary) {
        const routes = [straightRoute(target, end), reversedStraightRoute(target, end)];
        pedestrianRoute = routes.find((route) => route.every((step, i) =>
          !i || (!pointInRect(step, parking) && (end === entrance || !samePoint(step, entrance)) && clearPoint(course, step, blocked)))
          && routeHasSafeGrade(course, route)) ?? null;
        if (pedestrianRoute) break;
      }
      // Some lots are behind the clubhouse. Go around the foundation,
      // still approaching the steps squarely when the landing is reachable.
      if (!pedestrianRoute && end === landing) {
        const path = routeToParking(course, [landing], parking, blocked)?.reverse();
        if (path && !path.some(p => samePoint(p, entrance))) pedestrianRoute = path;
      }
      if (pedestrianRoute) {
        if (end === landing) pedestrianRoute.push(entrance);
        break;
      }
    }
    if (!pedestrianRoute) {
      pedestrianRoute = routeToParking(course, [entrance], parking, blocked)?.reverse() ?? null;
    }
    if (pedestrianRoute && routeIsAdjacent(pedestrianRoute)) candidates.push({ x: rect.x, y: rect.y, pedestrianRoute });
    if (candidates.length >= 12) break;
  }
  return candidates;
}

function gatewayCandidates(course: Course, blocked: ReadonlySet<number>): GatewayCandidate[] {
  const parcel = course.estate?.parcels.find((candidate) => candidate.id === course.estate?.starterParcelId);
  if (!parcel) return [];
  const { minX, minY, maxX, maxY } = parcel.bounds;
  const raw: GatewayCandidate[] = [];
  for (let y = minY; y <= maxY - ROAD_HEIGHT + 1; y += 4) {
    raw.push({ footprint: { x: minX, y }, publicPoint: { x: minX, y: y + 1 } });
    raw.push({ footprint: { x: maxX - ROAD_WIDTH + 1, y }, publicPoint: { x: maxX, y: y + 1 } });
  }
  for (let x = minX; x <= maxX - ROAD_WIDTH + 1; x += 4) {
    raw.push({ footprint: { x, y: minY }, publicPoint: { x: x + Math.floor(ROAD_WIDTH / 2), y: minY } });
    raw.push({ footprint: { x, y: maxY - ROAD_HEIGHT + 1 }, publicPoint: { x: x + Math.floor(ROAD_WIDTH / 2), y: maxY } });
  }
  return raw.filter(({ footprint }) => clearRect(course, { ...footprint, width: ROAD_WIDTH, height: ROAD_HEIGHT }, blocked));
}

function routeToParking(
  course: Course,
  starts: readonly Point[],
  parking: { x: number; y: number; width: number; height: number },
  blocked: ReadonlySet<number>,
  walk?: readonly Point[],
): Point[] | null {
  // A* with a sorted frontier. Scanning every open cell and every boundary
  // target on each step is expensive when fairways force a long detour.
  const index = (p: Point) => p.y * course.width + p.x;
  const excluded = new Set(walk?.map(index));
  const right = parking.x + parking.width - 1, bottom = parking.y + parking.height - 1;
  const estimate = (p: Point) => Math.max(0, parking.x - p.x, p.x - right) + Math.max(0, parking.y - p.y, p.y - bottom);
  // Two arrivals at the same cell can have different remaining turning
  // costs. Keep the cheapest approach along each axis for the driveway.
  const dist = new Map<number, number>();
  const gateBounds = course.estate?.parcels.find(p => p.id === course.estate?.starterParcelId)?.bounds;
  type Step = { point: Point; parent?: Step; cost: number; score: number; horizontal: boolean };
  const open: Step[] = [];
  const push = (point: Point, cost: number, horizontal: boolean, parent?: Step) => {
    const score = cost + estimate(point);
    let lo = 0, hi = open.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (open[mid].score < score) hi = mid;
      else lo = mid + 1;
    }
    open.splice(lo, 0, { point, cost, score, parent, horizontal });
    dist.set(index(point) * 2 + Number(horizontal), cost);
  };
  for (const p of starts) {
    const side = p.x === gateBounds?.minX || p.x === gateBounds?.maxX;
    push(p, 0, Boolean(walk && side));
  }
  while (open.length) {
    const current = open.pop()!;
    const at = current.point;
    if (current.cost !== dist.get(index(at) * 2 + Number(current.horizontal))) continue;
    if (pointInRect(at, parking)) {
      const route: Point[] = [];
      for (let step: Step | undefined = current; step; step = step.parent) route.push(step.point);
      return route.reverse();
    }
    const elevation = course.elevations[index(at)] ?? 0;
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const next = { x: at.x + dx, y: at.y + dy };
      const cell = index(next);
      const horizontal = Boolean(walk && dx);
      const previous = dist.get(cell * 2 + Number(horizontal)) ?? Infinity;
      if (current.cost + 1 >= previous || excluded.has(cell) || !clearPoint(course, next, blocked)) continue;
      const grade = Math.abs((course.elevations[cell] ?? 0) - elevation);
      if (grade > MAX_GRADE_STEP) continue;
      const terrain = course.tiles[cell];
      const terrainCost = terrain === "sand" || terrain === "waste_area" ? 4 : terrain === "deep_rough" ? 2 : 0;
      let cost = current.cost + 1 + grade * 3 + terrainCost;
      const joining = pointInRect(next, parking);
      if (horizontal !== current.horizontal) cost += joining || !current.parent ? 4 : 2;
      if (joining) {
        cost += edgeOffset(next, parking) * OFFSET_COST;
        if (walk) {
          if (!dx) cost += 2;
          if (dx ? next.x === walk[0].x : next.y === walk[0].y) cost += 8;
        }
      }
      if (cost < previous) push(next, cost, horizontal, current);
    }
  }
  return null;
}

export function planStarterArrival(course: Course, retainSites = false): StarterArrivalPlan | null {
  const clubhouse = course.buildings.find((building) => building.type === "clubhouse");
  if (!clubhouse || !course.estate) return null;
  const entrance = buildingEntrance(course, clubhouse);
  const keep = (kind: "road" | "parking") => retainSites
    ? course.property?.assets.find((asset) => asset.id === `property-${kind}-starter` && asset.kind === kind)
    : undefined;
  const road = keep("road"), lot = keep("parking");
  const blocked = blockedSites(course, true);
  // Apply only to new work. Never invalidate a saved entrance because a
  // hole was subsequently painted across it, or move a retained facility.
  const natural: number[] = [];
  const authored = new Set(course.surfaceIntent?.features.flatMap(f => f.coverage));
  for (let i = 0; i < course.tiles.length; i++) {
    const terrain = course.tiles[i];
    if (terrain === "rough" || terrain === "deep_rough" || isHazard(terrain) || blocked.has(i)) continue;
    const p = { x: i % course.width, y: Math.floor(i / course.width) };
    if ((road && pointInRect(p, road)) || (lot && pointInRect(p, lot)) || samePoint(p, entrance)) continue;
    blocked.add(i);
    if ((terrain === "waste_area" || terrain === "sand") && !authored.has(i)) natural.push(i);
  }
  if (!clearPoint(course, entrance, blocked)) return null;
  const preferred = findArrival(course, clubhouse, entrance, blocked, road, lot);
  if (preferred || !natural.length) return preferred;
  // Desert courses can be surrounded by natural sand. A second pass may
  // use it only if the survey confirms it predates course construction.
  const baseline = decodeTerrainBaseline(course.estate.naturalBaseline?.terrainRle ?? "", course.tiles.length);
  if (!baseline) return null;
  for (const i of natural) if (baseline[i] === course.tiles[i]) blocked.delete(i);
  return findArrival(course, clubhouse, entrance, blocked, road, lot);
}

function findArrival(course: Course, clubhouse: Building, entrance: Point, blocked: ReadonlySet<number>, road?: Point, keepLot?: Point) {
  const gateways = gatewayCandidates(course, blocked).filter(({ footprint }) => !road || samePoint(footprint, road));
  if (!gateways.length) return null;
  const parking = parkingCandidates(course, clubhouse, entrance, blocked, keepLot);
  let best: { plan: StarterArrivalPlan; score: number } | null = null;
  for (const lot of parking) {
    const candidates = gateways.filter(({ footprint }) =>
      (footprint.x + ROAD_WIDTH <= lot.x || lot.x + PARKING_WIDTH <= footprint.x
        || footprint.y + ROAD_HEIGHT <= lot.y || lot.y + PARKING_HEIGHT <= footprint.y)
      && !lot.pedestrianRoute.some(p => pointInRect(p, { ...footprint, width: ROAD_WIDTH, height: ROAD_HEIGHT })));
    const driveway = routeToParking(course, candidates.map((gateway) => gateway.publicPoint), { ...lot, width: PARKING_WIDTH, height: PARKING_HEIGHT }, blocked, lot.pedestrianRoute);
    if (!driveway) continue;
    const gateway = gateways.find((candidate) => samePoint(candidate.publicPoint, driveway[0]));
    if (!gateway) continue;
    const elevationWork = driveway.slice(1).reduce((sum, point, index) => {
      const previous = driveway[index];
      return sum + Math.abs((course.elevations[point.y * course.width + point.x] ?? 0) - (course.elevations[previous.y * course.width + previous.x] ?? 0));
    }, 0);
    const entry = driveway.at(-1)!;
    const centerCost = edgeOffset(entry, lot) * OFFSET_COST;
    const score = driveway.length + elevationWork * 4 + lot.pedestrianRoute.length * 2 + centerCost;
    const plan: StarterArrivalPlan = {
      gateway: gateway.publicPoint,
      roadFootprint: { ...gateway.footprint, width: ROAD_WIDTH, height: ROAD_HEIGHT },
      driveway,
      parking: { x: lot.x, y: lot.y, width: PARKING_WIDTH, height: PARKING_HEIGHT },
      pedestrianRoute: lot.pedestrianRoute,
      clubhouseEntrance: entrance,
    };
    if (!best || score < best.score || score === best.score && pointKey(plan.gateway) < pointKey(best.plan.gateway)) best = { plan, score };
  }
  return best?.plan ?? null;
}

function starterAssets(plan: StarterArrivalPlan): PropertyAsset[] {
  return [
    {
      id: "property-road-starter",
      kind: "road",
      name: "Starter driveway",
      category: "access",
      tier: 3,
      ...plan.roadFootprint,
      capacity: 64,
      condition: 1,
      price: 0,
      surface: "gravel",
      route: { id: "starter-arrival-driveway", points: plan.driveway },
      upkeepPolicy: "standard",
      openHour: 7,
      closeHour: 20,
      constructionDaysRemaining: 0,
      enabled: true,
    },
    {
      id: "property-parking-starter",
      kind: "parking",
      name: "Clubhouse parking",
      category: "access",
      tier: 3,
      ...plan.parking,
      capacity: 72,
      condition: 1,
      price: 0,
      surface: "gravel",
      pedestrianRoute: { id: "starter-arrival-pedestrian", points: plan.pedestrianRoute },
      upkeepPolicy: "standard",
      openHour: 7,
      closeHour: 20,
      constructionDaysRemaining: 0,
      enabled: true,
    },
  ];
}

export function installStarterArrival(course: Course): Course {
  const plan = planStarterArrival(course);
  if (!plan) return course;
  const property: PropertyCourseState = course.property ?? {
    version: 2,
    assets: [],
    developments: [],
    units: [],
    easements: [],
    safetyPolicy: { restrictedTeeSets: [], closedHoleIds: [], exposureLimit: 70 },
  };
  const retained = property.assets.filter((asset) => asset.id !== "property-road-starter" && asset.id !== "property-parking-starter");
  return { ...course, property: { ...property, version: 2, arrivalVersion: 1, assets: [...starterAssets(plan), ...retained] } };
}

function routeBlocker(course: Course, points: readonly Point[], blocked: ReadonlySet<number>, label: string): string | null {
  for (const [index, point] of points.entries()) {
    const previous = points[index - 1];
    const location = `(${point.x}, ${point.y})`;
    if (!clearPoint(course, point, blocked)) return `${label} is obstructed at ${location}.`;
    if (!previous) continue;
    if (manhattan(previous, point) !== 1) return `${label} has a gap at ${location}.`;
    const grade = Math.abs((course.elevations[point.y * course.width + point.x] ?? 0)
      - (course.elevations[previous.y * course.width + previous.x] ?? 0));
    if (grade > MAX_GRADE_STEP) return `${label} is too steep at ${location}.`;
  }
  return null;
}

export function validateStarterArrival(course: Course): StarterArrivalValidation {
  const road = course.property?.assets.find((asset) => asset.id === "property-road-starter" && asset.kind === "road");
  const parking = course.property?.assets.find((asset) => asset.id === "property-parking-starter" && asset.kind === "parking");
  const clubhouse = course.buildings.find((building) => building.type === "clubhouse");
  if (!clubhouse) return { ok: false, reason: "The clubhouse is unavailable." };
  if (!road?.enabled) return { ok: false, reason: "The road needs a connection to the public gate." };
  if (!parking?.enabled) return { ok: false, reason: "Parking needs a connection to the clubhouse." };
  const driveway = road.route?.points ?? [];
  const pedestrianRoute = parking.pedestrianRoute?.points ?? [];
  const parcel = course.estate?.parcels.find((candidate) => candidate.id === course.estate?.starterParcelId);
  if (!parcel || ![driveway, pedestrianRoute].every((points) => Array.isArray(points) && points.length
    && points.every((point) => Number.isInteger(point?.x) && Number.isInteger(point?.y)))) {
    return { ok: false, reason: "The saved entrance route is incomplete." };
  }
  const gateway = driveway[0];
  const onBoundary = gateway.x === parcel.bounds.minX || gateway.x === parcel.bounds.maxX || gateway.y === parcel.bounds.minY || gateway.y === parcel.bounds.maxY;
  if (!onBoundary || !pointInRect(gateway, road)) return { ok: false, reason: "driveway does not reach the public-road gateway" };
  const blocked = blockedSites(course);
  if (!clearRect(course, road, blocked) || !clearRect(course, parking, blocked)) {
    return { ok: false, reason: "road or parking footprint crosses blocked, hazardous, unowned, or excessive-grade land" };
  }
  const problem = routeBlocker(course, driveway, blocked, "Driveway") ?? routeBlocker(course, pedestrianRoute, blocked, "Clubhouse walk");
  if (problem) return { ok: false, reason: problem };
  if (!pointInRect(driveway[driveway.length - 1], parking)) return { ok: false, reason: "driveway does not join clubhouse parking" };
  const entrance = buildingEntrance(course, clubhouse);
  if (!pointInRect(pedestrianRoute[0], parking) || !samePoint(pedestrianRoute[pedestrianRoute.length - 1], entrance)) return { ok: false, reason: "pedestrian path does not join parking to the clubhouse entrance" };
  return {
    ok: true,
    plan: { gateway, roadFootprint: { x: road.x, y: road.y, width: road.width, height: road.height }, driveway: [...driveway], parking: { x: parking.x, y: parking.y, width: parking.width, height: parking.height }, pedestrianRoute: [...pedestrianRoute], clubhouseEntrance: entrance },
  };
}
