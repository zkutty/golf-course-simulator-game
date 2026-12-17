import type { Point } from '../models/types';
import type { ContinuousPathLayer, PathRibbonRole } from './continuousPathPlan';
import type { PathChain } from './continuousPathTopology';

const EPS = 1e-8;
const POINT_SCALE = 1e7;
const TILE_POINT_STRIDE = POINT_SCALE + 3;
type Polygon = Point[];
interface Line { a: Point; dx: number; dy: number; left: number; right: number; top: number; bottom: number; order: number; }
interface SweepPolygon { left: number; right: number; lines: Line[]; interval: Interval | undefined; }
interface IntervalBounds { low: Line; high: Line; }
interface Interval extends IntervalBounds { lowY: number; highY: number; }
interface CellShapes { levels: [Polygon[], Polygon[], Polygon[]]; }
const yAt = (line: Line, x: number) => line.a.y + line.dy * (x - line.a.x) / line.dx;
const pointKey = (p: Point) => `${Math.round(p.x * 1e7)},${Math.round(p.y * 1e7)}`;
function area(points: readonly Point[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index++) {
    const a = points[index]; const b = points[(index + 1) % points.length];
    sum = sum + a.x * b.y - a.y * b.x;
  }
  return sum / 2;
}

function clipPlane(points: Polygon, horizontal: boolean, boundary: number, direction: number): Polygon {
  const clipped: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i]; const b = points[(i + 1) % points.length];
    const start = horizontal ? a.x : a.y;
    const end = horizontal ? b.x : b.y;
    const da = (start - boundary) * direction; const db = (end - boundary) * direction;
    if (da >= -EPS) clipped.push(a);
    if ((da > EPS && db < -EPS) || (da < -EPS && db > EPS)) {
      const t = (boundary - start) / (end - start);
      clipped.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return clipped;
}

/** Convex clipping only shrinks the original bounds. Skip planes that
 * already contain the entire primitive, retaining the original clip order. */
function clipToTile(points: Polygon, x: number, y: number, left: number, right: number, top: number, bottom: number): Polygon {
  if (left < x) points = clipPlane(points, true, x, 1);
  if (right > x + 1 && points.length >= 3) points = clipPlane(points, true, x + 1, -1);
  if (top < y && points.length >= 3) points = clipPlane(points, false, y, 1);
  if (bottom > y + 1 && points.length >= 3) points = clipPlane(points, false, y + 1, -1);
  return points.length >= 3 && Math.abs(area(points)) > 1e-12 ? points : [];
}

function circle(center: Point, radius: number): Polygon {
  return Array.from({ length: 24 }, (_, i) => ({ x: center.x + Math.cos(i * Math.PI / 12) * radius, y: center.y + Math.sin(i * Math.PI / 12) * radius }));
}

/** Quads plus exterior circular sectors form a joined round-capped stroke. */
function strokePrimitives(chain: PathChain, radius: number): Polygon[] {
  const points = chain.points; if (!points.length) return [];
  if (points.length === 1) return [circle(points[0], radius)];
  const primitives: Polygon[] = []; const directions: Point[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]; const b = points[i]; const length = Math.hypot(b.x - a.x, b.y - a.y); if (length < EPS) { directions.push({ x: 0, y: 0 }); continue; }
    const d = { x: (b.x - a.x) / length, y: (b.y - a.y) / length }; directions.push(d); const n = { x: -d.y * radius, y: d.x * radius };
    primitives.push([{ x: a.x + n.x, y: a.y + n.y }, { x: b.x + n.x, y: b.y + n.y }, { x: b.x - n.x, y: b.y - n.y }, { x: a.x - n.x, y: a.y - n.y }]);
  }
  const closed = chain.closed || pointKey(points[0]) === pointKey(points.at(-1)!);
  for (let i = closed ? 0 : 1; i < points.length - 1; i++) {
    const before = directions[(i - 1 + directions.length) % directions.length]; const after = directions[i];
    const turn = Math.atan2(before.x * after.y - before.y * after.x, before.x * after.x + before.y * after.y);
    if (Math.abs(turn) < 1e-9) continue;
    if (Math.abs(turn) > Math.PI - .01) { primitives.push(circle(points[i], radius)); continue; }
    const side = turn > 0 ? -1 : 1; const start = Math.atan2(before.x * side, -before.y * side);
    const divisions = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 12))); const sector: Polygon = [{ ...points[i] }];
    for (let part = 0; part <= divisions; part++) { const angle = start + turn * part / divisions; sector.push({ x: points[i].x + Math.cos(angle) * radius, y: points[i].y + Math.sin(angle) * radius }); }
    primitives.push(sector);
  }
  if (!closed) primitives.push(circle(points[0], radius), circle(points.at(-1)!, radius));
  return primitives;
}

function intervalsAt(polygons: readonly SweepPolygon[], x: number, intervals: Interval[]): void {
  intervals.length = 0;
  for (const polygon of polygons) {
    if (x <= polygon.left || x >= polygon.right) continue;
    let low: Line | undefined;
    let high: Line | undefined;
    let lowY = Infinity;
    let highY = -Infinity;
    let crossings = 0;
    for (const line of polygon.lines) {
      if (x <= line.left || x >= line.right) continue;
      const y = yAt(line, x);
      // Preserve the old stable sort's first low and last high on ties.
      if (y < lowY) { low = line; lowY = y; }
      if (y >= highY) { high = line; highY = y; }
      crossings++;
    }
    if (crossings >= 2 && low && high) {
      // The next slab recomputes all four fields before union mutates them.
      // One private interval per primitive avoids allocating at every cut.
      const interval = polygon.interval ??= { low, high, lowY, highY };
      interval.low = low; interval.high = high;
      interval.lowY = lowY; interval.highY = highY;
      intervals.push(interval);
    }
  }
  if (intervals.length < 2) return;
  intervals.sort((a, b) => a.lowY - b.lowY || a.highY - b.highY);
  let count = 0;
  for (const interval of intervals) {
    const last = intervals[count - 1];
    if (last && interval.lowY <= last.highY + EPS) {
      if (interval.highY > last.highY) { last.high = interval.high; last.highY = interval.highY; }
    } else intervals[count++] = interval;
  }
  intervals.length = count;
}

function appendDifference(buffer: RibbonBuffer, outer: readonly Interval[], inner: readonly Interval[], left: number, right: number): void {
  for (const interval of outer) {
    let low = interval.low;
    let lowY = interval.lowY;
    for (const hole of inner) {
      if (hole.highY <= lowY + EPS || hole.lowY >= interval.highY - EPS) continue;
      if (hole.lowY > lowY + EPS) appendTrapezoid(buffer, low, hole.low, left, right);
      if (hole.highY > lowY) { low = hole.high; lowY = hole.highY; }
      if (lowY >= interval.highY - EPS) break;
    }
    if (lowY < interval.highY - EPS) appendTrapezoid(buffer, low, interval.high, left, right);
  }
}

/** Every boundary-order change is a sweep cut; interval union is then exact. */
function prepareSweep(levels: CellShapes['levels'], x: number, y: number): { levels: SweepPolygon[][]; cuts: number[] } {
  const lines: Line[] = [];
  const cuts: number[] = [];
  const edgeEnds: number[][] = [];
  const pointIds = new Map<number | string, number>();
  const originX = x * POINT_SCALE;
  const originY = y * POINT_SCALE;
  const vertexId = (point: Point): number => {
    const roundedX = Math.round(point.x * POINT_SCALE);
    const roundedY = Math.round(point.y * POINT_SCALE);
    const localX = roundedX - originX;
    const localY = roundedY - originY;
    // Vertices are already clipped to this cell. Pack the same rounded
    // coordinates into a safe integer, allowing one unit of rounding slack.
    const key = localX >= -1 && localX <= POINT_SCALE + 1 && localY >= -1 && localY <= POINT_SCALE + 1
      ? localX * TILE_POINT_STRIDE + localY
      : `${roundedX},${roundedY}`;
    let id = pointIds.get(key);
    if (id === undefined) { id = pointIds.size; pointIds.set(key, id); }
    return id;
  };
  const prepared = levels.map(polygons => polygons.map(polygon => {
    const sweep: SweepPolygon = { left: Infinity, right: -Infinity, lines: [], interval: undefined };
    const startId = vertexId(polygon[0]);
    let id = startId;
    for (let i = 0; i < polygon.length; i++) {
      const next = (i + 1) % polygon.length;
      const a = polygon[i]; const b = polygon[next];
      const nextId = next === 0 ? startId : vertexId(b);
      const first = Math.min(id, nextId);
      const second = Math.max(id, nextId);
      id = nextId;
      const ends = (edgeEnds[first] ??= []);
      const unique = !ends.includes(second);
      const dx = b.x - a.x;
      cuts.push(a.x);
      sweep.left = Math.min(sweep.left, a.x);
      sweep.right = Math.max(sweep.right, a.x);
      if (Math.abs(dx) >= EPS || unique) {
        const line: Line = { a, dx, dy: b.y - a.y, left: Math.min(a.x, b.x), right: Math.max(a.x, b.x),
          top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y), order: lines.length };
        if (Math.abs(dx) >= EPS) sweep.lines.push(line);
        if (unique) {
          ends.push(second);
          lines.push(line);
        }
      }
    }
    return sweep;
  }));
  lines.sort((a, b) => a.left - b.left);
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const left = lines[i], right = lines[j];
    if (right.left > left.right + EPS) break;
    if (left.top > right.bottom + EPS || right.top > left.bottom + EPS) continue;
    // Keep the original pair orientation for intersection arithmetic and
    // its asymmetric endpoint tolerance.
    const originalOrder = left.order < right.order;
    const a = originalOrder ? left : right;
    const b = originalOrder ? right : left;
    const determinant = a.dx * b.dy - a.dy * b.dx;
    if (Math.abs(determinant) < 1e-12) continue;
    const qx = b.a.x - a.a.x; const qy = b.a.y - a.a.y;
    const t = (qx * b.dy - qy * b.dx) / determinant; const u = (qx * a.dy - qy * a.dx) / determinant;
    if (t > EPS && t < 1 - EPS && u > -EPS && u < 1 + EPS) cuts.push(a.a.x + a.dx * t);
  }
  cuts.sort((a, b) => a - b);
  return { levels: prepared, cuts: cuts.filter((x, i) => !i || x - cuts[i - 1] > EPS) };
}

function cutBound(cuts: readonly number[], value: number, inclusive: boolean): number {
  let lo = 0; let hi = cuts.length;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    if (cuts[middle] < value || inclusive && cuts[middle] === value) lo = middle + 1;
    else hi = middle;
  }
  return lo;
}

function unionBoundary(polygons: readonly Polygon[]): Point[][] {
  interface Directed { a: Point; b: Point; lo: number; hi: number; forward: boolean; }
  const groups = new Map<string, { dx: number; dy: number; segments: Directed[]; cuts: number[] }>();
  for (const polygon of polygons) {
    const keys = polygon.map(pointKey);
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i]; const b = polygon[(i + 1) % polygon.length]; const length = Math.hypot(b.x - a.x, b.y - a.y); if (length < EPS) continue;
      const forward = b.x > a.x + EPS || Math.abs(b.x - a.x) <= EPS && b.y > a.y;
      const dx = (b.x - a.x) / length * (forward ? 1 : -1); const dy = (b.y - a.y) / length * (forward ? 1 : -1); const normal = -dy * a.x + dx * a.y;
      // Sweep slabs share vertical edges; tile bins additionally share
      // horizontal edges. Other edges are genuine stroke boundaries. Grouping
      // approximately collinear curved boundaries can accidentally cancel a
      // narrow wedge, so only axis-aligned partitions receive split points.
      const ka = keys[i]; const kb = keys[(i + 1) % polygon.length];
      const groupKey = Math.abs(b.x - a.x) < EPS
        ? `vertical:${Math.round(a.x * 1e7)}`
        : Math.abs(b.y - a.y) < EPS
          ? `horizontal:${Math.round(a.y * 1e7)}`
          : `boundary:${ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`}`;
      void normal;
      let group = groups.get(groupKey); if (!group) { group = { dx, dy, segments: [], cuts: [] }; groups.set(groupKey, group); }
      const pa = a.x * group.dx + a.y * group.dy; const pb = b.x * group.dx + b.y * group.dy;
      group.segments.push({ a, b, lo: Math.min(pa, pb), hi: Math.max(pa, pb), forward }); group.cuts.push(pa, pb);
    }
  }
  interface Endpoint { id: number; key: string; point?: Point; }
  interface Pair { id: number; a: Endpoint; b: Endpoint; }
  interface EdgeCounts { values: number[]; order: Pair[]; }
  const endpointCoordinates = new Map<number, Map<number, Endpoint>>(); let endpointCount = 0;
  const endpointFor = (point: Point): Endpoint => {
    const x = Math.round(point.x * 1e7); const y = Math.round(point.y * 1e7);
    let row = endpointCoordinates.get(x); if (!row) { row = new Map(); endpointCoordinates.set(x, row); }
    let endpoint = row.get(y);
    // SameValueZero coalesces 0/-0 exactly as their existing string keys do.
    // Construct the unchanged lexical key only once per rounded coordinate.
    if (!endpoint) { endpoint = { id: endpointCount++, key: `${x},${y}` }; row.set(y, endpoint); }
    return endpoint;
  };
  const pairs = new Map<number, Map<number, Pair>>(); let pairCount = 0;
  const boundary = new Map<number, { a: Endpoint; b: Endpoint }>();
  const counts: EdgeCounts = { values: [], order: [] };
  // Numeric identity removes repeated long pair-key construction. Raw key
  // order still owns orientation, and order retains first insertion exactly.
  const countEdge = (target: EdgeCounts, a: Endpoint, b: Endpoint) => {
    if (a === b) return;
    const forward = a.key < b.key; const lo = forward ? a : b; const hi = forward ? b : a;
    let row = pairs.get(lo.id); if (!row) { row = new Map(); pairs.set(lo.id, row); }
    let pair = row.get(hi.id); if (!pair) { pair = { id: pairCount++, a: lo, b: hi }; row.set(hi.id, pair); }
    const previous = target.values[pair.id]; if (previous === undefined) target.order.push(pair);
    target.values[pair.id] = (previous ?? 0) + (forward ? 1 : -1);
  };
  for (const group of groups.values()) {
    group.cuts.sort((a, b) => a - b); const cuts = group.cuts.filter((p, i) => !i || p - group.cuts[i - 1] > EPS);
    for (const segment of group.segments) {
      const first = cutBound(cuts, segment.lo - EPS, false); const end = cutBound(cuts, segment.hi + EPS, true);
      const startProjection = segment.a.x * group.dx + segment.a.y * group.dy; const endProjection = segment.b.x * group.dx + segment.b.y * group.dy;
      const at = (v: number): Point => { const t = (v - startProjection) / (endProjection - startProjection); return { x: segment.a.x + (segment.b.x - segment.a.x) * t, y: segment.a.y + (segment.b.y - segment.a.y) * t }; };
      let previous: Endpoint | undefined;
      for (let i = first + 1; i < end; i++) {
        let a: Endpoint; let b: Endpoint;
        if (segment.forward) { a = previous ?? endpointFor(at(cuts[i - 1])); b = endpointFor(at(cuts[i])); previous = b; }
        else { a = endpointFor(at(cuts[i])); b = previous ?? endpointFor(at(cuts[i - 1])); previous = a; }
        if (a === b) continue;
        countEdge(counts, a, b);
      }
    }
  }
  // Use signed multiplicity, not a boolean edge set: several extremely
  // narrow sweep slabs can quantize to the same endpoints before their
  // opposing partition edges arrive. A set loses those multiplicities and
  // leaves dangling vertical edges in otherwise closed curved boundaries.
  for (const edge of counts.order) {
    const count = counts.values[edge.id]; if (!count) continue;
    const a = count > 0 ? edge.a : edge.b; const b = count > 0 ? edge.b : edge.a; boundary.set(edge.id, { a, b });
  }
  // Intersections computed from two primitive pairs can differ by a few
  // floating ulps. Weld only sub-micropixel boundary endpoints before tracing;
  // this does not modify or expand any final clipped mesh triangle.
  const aliases: Endpoint[] = [];
  const anchors = new Map<number, Map<number, Endpoint>>();
  // Decode once before the sort and reuse exact coordinates during welding
  // and tracing; string keys still own lexical edge/tie-break ordering.
  const endpoints = [...new Set([...boundary.values()].flatMap((edge) => [edge.a, edge.b]))].map((endpoint) => {
    const [x, y] = endpoint.key.split(',').map(Number); endpoint.point = { x: x / 1e7, y: y / 1e7 }; return { endpoint, x, y };
  }).sort((a, b) => a.endpoint.point!.y - b.endpoint.point!.y || a.endpoint.point!.x - b.endpoint.point!.x);
  for (const { endpoint, x, y } of endpoints) {
    let anchor: Endpoint | undefined;
    for (let dy = -2; dy <= 2 && !anchor; dy++) {
      const row = anchors.get(y + dy);
      for (let dx = -2; dx <= 2 && !anchor; dx++) anchor = row?.get(x + dx);
    }
    aliases[endpoint.id] = anchor ?? endpoint;
    if (!anchor) { let row = anchors.get(y); if (!row) { row = new Map(); anchors.set(y, row); } row.set(x, endpoint); }
  }
  const weldedCounts: EdgeCounts = { values: [], order: [] };
  for (const edge of boundary.values()) {
    const a = aliases[edge.a.id]; const b = aliases[edge.b.id]; if (a === b) continue;
    countEdge(weldedCounts, a, b);
  }
  boundary.clear();
  for (const edge of weldedCounts.order) {
    const count = weldedCounts.values[edge.id]; if (!count) continue;
    const a = count > 0 ? edge.a : edge.b; const b = count > 0 ? edge.b : edge.a; boundary.set(edge.id, { a, b });
  }
  const outgoing: number[][] = [];
  for (const [id, segment] of boundary) { const list = outgoing[segment.a.id] ?? []; list.push(id); outgoing[segment.a.id] = list; }
  const rings: Point[][] = [];
  for (const [firstId, first] of boundary) {
    if (!boundary.has(firstId)) continue; const ring: Point[] = []; let id = firstId;
    while (boundary.has(id)) {
      const segment = boundary.get(id)!; boundary.delete(id); ring.push({ ...segment.a.point! }); if (segment.b === first.a) break;
      const choices = (outgoing[segment.b.id] ?? []).filter((candidate) => boundary.has(candidate)); if (!choices.length) { ring.length = 0; break; }
      if (choices.length === 1) { id = choices[0]; continue; }
      const a = segment.a.point!; const b = segment.b.point!; const angle = Math.atan2(b.y - a.y, b.x - a.x);
      choices.sort((one, two) => {
        const turn = (candidate: number) => { const end = boundary.get(candidate)!.b.point!; return (Math.atan2(end.y - b.y, end.x - b.x) - angle + Math.PI * 2) % (Math.PI * 2); };
        const oneEdge = boundary.get(one)!; const twoEdge = boundary.get(two)!;
        return turn(one) - turn(two) || `${oneEdge.a.key}|${oneEdge.b.key}`.localeCompare(`${twoEdge.a.key}|${twoEdge.b.key}`);
      }); id = choices[0];
    }
    if (ring.length >= 3 && Math.abs(area(ring)) > 1e-10) rings.push(ring.filter((p, i) => {
      const before = ring[(i - 1 + ring.length) % ring.length]; const after = ring[(i + 1) % ring.length]; return Math.abs((p.x - before.x) * (after.y - p.y) - (p.y - before.y) * (after.x - p.x)) > 1e-10;
    }));
  }
  return rings.filter((ring) => ring.length >= 3).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)) || pointKey(a[0]).localeCompare(pointKey(b[0])));
}

/**
 * Rings are demanded only by explicit readers/serialization. The mesh buffers
 * remain readonly; mutating them before the first rings read is unsupported.
 * This top-level owner retains no builder inputs or original polygons.
 */
export function createDeferredPathLayer(role: PathRibbonRole, positions: readonly number[], indices: readonly number[]): ContinuousPathLayer {
  if (positions.length % 8 !== 0) throw new Error('Continuous path layers require complete eight-number quad blocks');
  let cachedRings: Point[][] | undefined;
  return {
    role,
    get rings() {
      if (cachedRings === undefined) {
        const polygons: Polygon[] = [];
        for (let i = 0; i < positions.length; i += 8) polygons.push([
          { x: positions[i], y: positions[i + 1] }, { x: positions[i + 2], y: positions[i + 3] },
          { x: positions[i + 4], y: positions[i + 5] }, { x: positions[i + 6], y: positions[i + 7] },
        ]);
        const complete = unionBoundary(polygons);
        cachedRings = complete;
      }
      return cachedRings;
    },
    positions,
    indices,
  };
}

interface RibbonBuffer { positions: number[]; indices: number[]; }
type RibbonBuffers = Record<PathRibbonRole, RibbonBuffer>;
const RIBBON_ROLES = ['shoulder', 'edge', 'core'] as const;

function emptyRibbonBuffers(): RibbonBuffers {
  return {
    core: { positions: [], indices: [] },
    edge: { positions: [], indices: [] },
    shoulder: { positions: [], indices: [] },
  };
}

function appendTrapezoid(buffer: RibbonBuffer, low: Line, high: Line, left: number, right: number): void {
  const ay = yAt(low, left);
  const by = yAt(low, right);
  const cy = yAt(high, right);
  const dy = yAt(high, left);
  // Keep the same shoelace operation order and diagonal as the polygon path.
  const ab = 0 + left * by - ay * right;
  const abc = ab + right * cy - by * right;
  const abcd = abc + right * dy - cy * left + left * ay - dy * left;
  if (!(abcd / 2 > 1e-12)) return;

  const base = buffer.positions.length / 2;
  buffer.positions.push(left, ay, right, by, right, cy, left, dy);
  if ((abc + right * ay - cy * left) / 2 > 1e-12) buffer.indices.push(base, base + 1, base + 2);
  if ((0 + left * cy - ay * right + right * dy - cy * left + left * ay - dy * left) / 2 > 1e-12) {
    buffer.indices.push(base, base + 2, base + 3);
  }
}

function tessellateCell(cell: CellShapes, x: number, y: number, buffers: RibbonBuffers): void {
  const { cuts, levels: [core, edge, shoulder] } = prepareSweep(cell.levels, x, y);
  const coreUnion: Interval[] = []; const edgeUnion: Interval[] = []; const shoulderUnion: Interval[] = [];
  for (let i = 1; i < cuts.length; i++) {
    const x0 = cuts[i - 1]; const x1 = cuts[i]; if (x1 - x0 < EPS) continue; const middle = (x0 + x1) / 2;
    intervalsAt(core, middle, coreUnion);
    intervalsAt(edge, middle, edgeUnion);
    intervalsAt(shoulder, middle, shoulderUnion);
    for (const interval of coreUnion) appendTrapezoid(buffers.core, interval.low, interval.high, x0, x1);
    appendDifference(buffers.edge, edgeUnion, coreUnion, x0, x1);
    appendDifference(buffers.shoulder, shoulderUnion, edgeUnion, x0, x1);
  }
}

type PreviewRibbonCell = (index: number, cell: CellShapes, x: number, y: number, buffers: RibbonBuffers) => void;

/**
 * Exact vector interval unions, decomposed at primitive intersections. Tiles
 * are clipping bins only: there is no tile inset, tile cap or texture reset.
 * The nested unions make every junction one uninterrupted core.
 */
export function buildPathRibbon(chains: readonly PathChain[], coverage: readonly number[], width: number, height: number): ContinuousPathLayer[] {
  return buildRibbon(chains, coverage, width, height, (_index, cell, x, y, buffers) => tessellateCell(cell, x, y, buffers));
}

function buildRibbon(
  chains: readonly PathChain[], coverage: readonly number[], width: number, height: number, buildCell: PreviewRibbonCell,
): ContinuousPathLayer[] {
  const active = new Set(coverage); const cells = new Map<number, CellShapes>();
  for (const chain of chains) {
    const allowed = new Set(chain.coverage); const radii = [.36, .44, .5];
    for (let level = 0; level < 3; level++) for (const primitive of strokePrimitives(chain, chain.width * radii[level])) {
      let left = Infinity; let right = -Infinity; let top = Infinity; let bottom = -Infinity;
      for (const { x, y } of primitive) {
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      const minX = Math.max(0, Math.floor(left)); const maxX = Math.min(width - 1, Math.floor(right));
      const minY = Math.max(0, Math.floor(top)); const maxY = Math.min(height - 1, Math.floor(bottom));
      for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
        const cell = y * width + x;
        if (!active.has(cell) || !allowed.has(cell)) continue;
        const contained = left >= x && right <= x + 1 && top >= y && bottom <= y + 1;
        const clipped = contained ? primitive : clipToTile(primitive, x, y, left, right, top, bottom);
        if (!clipped.length || contained && !(Math.abs(area(primitive)) > 1e-12)) continue;
        let shapes = cells.get(cell); if (!shapes) { shapes = { levels: [[], [], []] }; cells.set(cell, shapes); } shapes.levels[level].push(clipped);
      }
    }
  }
  const buffers = emptyRibbonBuffers();
  for (const [index, cell] of [...cells].sort(([a], [b]) => a - b)) {
    buildCell(index, cell, index % width, Math.floor(index / width), buffers);
  }
  return RIBBON_ROLES.map((role) => createDeferredPathLayer(role, buffers[role].positions, buffers[role].indices));
}

interface CachedRibbonCell {
  source: CellShapes;
  layers: { role: PathRibbonRole; positions: number[]; indices: number[]; firstVertex: number }[];
  size: number;
}

const MAX_PREVIEW_RIBBON_VALUES = 96_000;

function equalCellShapes(a: CellShapes, b: CellShapes): boolean {
  return a.levels.every((level, index) => {
    const other = b.levels[index];
    return level.length === other.length && level.every((polygon, i) => {
      const previous = other[i];
      return polygon.length === previous.length && polygon.every((point, j) =>
        Object.is(point.x, previous[j].x) && Object.is(point.y, previous[j].y));
    });
  });
}

/** Each tile is an independent sweep once its ordered, clipped primitives
 * are known. Reuse only exactly matching work between nearby edit previews. */
export function createPreviewPathRibbonBuilder() {
  let latest = new Map<number, CachedRibbonCell>();
  let previous = new Map<number, CachedRibbonCell>();
  let dimensions = '';
  const build: typeof buildPathRibbon = (chains, coverage, width, height) => {
    const sizeKey = `${width}:${height}`;
    if (dimensions !== sizeKey) { latest.clear(); previous.clear(); dimensions = sizeKey; }
    let remaining = MAX_PREVIEW_RIBBON_VALUES;
    const next = new Map<number, CachedRibbonCell>();
    const layers = buildRibbon(chains, coverage, width, height, (index, cell, x, y, buffers) => {
      if (remaining <= 0) { tessellateCell(cell, x, y, buffers); return; }
      let entry = latest.get(index);
      if (!entry || !equalCellShapes(cell, entry.source)) {
        entry = previous.get(index);
        if (entry && !equalCellShapes(cell, entry.source)) entry = undefined;
      }
      if (!entry) {
        const starts = RIBBON_ROLES.map(role => ({
          role, positions: buffers[role].positions.length, indices: buffers[role].indices.length,
        }));
        tessellateCell(cell, x, y, buffers);
        let size = 0;
        for (const level of cell.levels) for (const polygon of level) size += polygon.length * 2;
        for (const start of starts) {
          const { positions, indices } = buffers[start.role];
          size += positions.length - start.positions + indices.length - start.indices;
        }
        // A miss appends directly to the new plan. Only copy the finished
        // range when it fits the preview cache.
        if (size <= remaining) {
          const layers = starts.map((start) => ({
            role: start.role,
            positions: buffers[start.role].positions.slice(start.positions),
            indices: buffers[start.role].indices.slice(start.indices),
            firstVertex: start.positions / 2,
          }));
          next.set(index, { source: cell, layers, size });
          remaining -= size;
        }
        return;
      }
      if (entry.size <= remaining) { next.set(index, entry); remaining -= entry.size; }
      for (const source of entry.layers) {
        const target = buffers[source.role];
        const vertexOffset = target.positions.length / 2 - source.firstVertex;
        for (const value of source.positions) target.positions.push(value);
        for (const index of source.indices) target.indices.push(vertexOffset + index);
      }
    });
    previous = latest;
    latest = next;
    return layers;
  };
  return build;
}
