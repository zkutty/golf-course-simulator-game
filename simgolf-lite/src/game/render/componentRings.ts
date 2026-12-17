import type { SurfacePoint } from "../models/types";

interface DirectedEdge {
  start: SurfacePoint;
  end: SurfacePoint;
  direction: 0 | 1 | 2 | 3;
}

const pointKey = (point: SurfacePoint) => `${point.x},${point.y}`;

export function fnv1a(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function ringSignedArea(ring: readonly SurfacePoint[]): number {
  let area = 0;
  for (let index = 0; index < ring.length; index++) {
    const point = ring[index];
    const next = ring[(index + 1) % ring.length];
    area += point.x * next.y - next.x * point.y;
  }
  return area / 2;
}

export function pointInLandscapeRing(
  ring: readonly SurfacePoint[],
  point: SurfacePoint,
): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const a = ring[index];
    const b = ring[previous];
    if (
      (a.y > point.y) !== (b.y > point.y) &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y || Number.EPSILON) + a.x
    ) inside = !inside;
  }
  return inside;
}

export function pointToSegmentDistance(
  point: SurfacePoint,
  start: SurfacePoint,
  end: SurfacePoint,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= 1e-12) return Math.hypot(point.x - start.x, point.y - start.y);
  const t = Math.max(0, Math.min(1, (
    (point.x - start.x) * dx + (point.y - start.y) * dy
  ) / lengthSquared));
  return Math.hypot(
    point.x - (start.x + dx * t),
    point.y - (start.y + dy * t),
  );
}

/**
 * Replaces orthogonal corners with bounded quadratic arcs. Every tangent
 * remains on the original edge and the radius is capped below half of the
 * adjacent edges, preserving one-cell corridors and hole topology.
 */
export function roundLandscapeRing(
  ring: readonly SurfacePoint[],
  radius = 0.36,
  cornerSegments = 3,
): SurfacePoint[] {
  if (ring.length < 3 || radius <= 0) return ring.map((point) => ({ ...point }));
  const requestedRadius = Math.min(0.49, Math.max(0, radius));
  const samples = Math.max(1, Math.min(8, Math.round(cornerSegments)));
  const rounded: SurfacePoint[] = [];
  for (let index = 0; index < ring.length; index++) {
    const previous = ring[(index - 1 + ring.length) % ring.length];
    const current = ring[index];
    const next = ring[(index + 1) % ring.length];
    const incomingLength = Math.hypot(current.x - previous.x, current.y - previous.y);
    const outgoingLength = Math.hypot(next.x - current.x, next.y - current.y);
    if (incomingLength <= 1e-6 || outgoingLength <= 1e-6) continue;
    const localRadius = Math.min(
      requestedRadius,
      incomingLength * 0.49,
      outgoingLength * 0.49,
    );
    const incoming = {
      x: current.x + (previous.x - current.x) / incomingLength * localRadius,
      y: current.y + (previous.y - current.y) / incomingLength * localRadius,
    };
    const outgoing = {
      x: current.x + (next.x - current.x) / outgoingLength * localRadius,
      y: current.y + (next.y - current.y) / outgoingLength * localRadius,
    };
    rounded.push(incoming);
    for (let sample = 1; sample <= samples; sample++) {
      const t = sample / samples;
      const inverse = 1 - t;
      rounded.push({
        x: inverse * inverse * incoming.x + 2 * inverse * t * current.x + t * t * outgoing.x,
        y: inverse * inverse * incoming.y + 2 * inverse * t * current.y + t * t * outgoing.y,
      });
    }
  }
  return rounded;
}

export function traceComponentRings(
  cells: readonly number[],
  width: number,
  height: number,
): SurfacePoint[][] {
  const inComponent = new Set(cells);
  const edges: DirectedEdge[] = [];
  const contains = (x: number, y: number) => (
    x >= 0 && y >= 0 && x < width && y < height &&
    inComponent.has(y * width + x)
  );
  for (const index of cells) {
    const x = index % width;
    const y = Math.floor(index / width);
    if (!contains(x, y - 1)) {
      edges.push({ start: { x, y }, end: { x: x + 1, y }, direction: 0 });
    }
    if (!contains(x + 1, y)) {
      edges.push({ start: { x: x + 1, y }, end: { x: x + 1, y: y + 1 }, direction: 1 });
    }
    if (!contains(x, y + 1)) {
      edges.push({ start: { x: x + 1, y: y + 1 }, end: { x, y: y + 1 }, direction: 2 });
    }
    if (!contains(x - 1, y)) {
      edges.push({ start: { x, y: y + 1 }, end: { x, y }, direction: 3 });
    }
  }

  const byStart = new Map<string, number[]>();
  edges.forEach((edge, index) => {
    const candidates = byStart.get(pointKey(edge.start)) ?? [];
    candidates.push(index);
    byStart.set(pointKey(edge.start), candidates);
  });
  const unused = new Set(edges.map((_, index) => index));
  const rings: SurfacePoint[][] = [];
  while (unused.size > 0) {
    const firstIndex = unused.values().next().value as number;
    const first = edges[firstIndex];
    const ring: SurfacePoint[] = [{ ...first.start }];
    let currentIndex = firstIndex;
    while (unused.delete(currentIndex)) {
      const current = edges[currentIndex];
      if (pointKey(current.end) === pointKey(first.start)) break;
      ring.push({ ...current.end });
      const candidates = (byStart.get(pointKey(current.end)) ?? [])
        .filter((candidate) => unused.has(candidate));
      if (candidates.length === 0) break;
      // Directed cell edges keep filled space on their right. At a kissing
      // vertex, the right-most continuation prevents unrelated rings from
      // being stitched together.
      const turnPriority = [1, 0, 3, 2];
      candidates.sort((a, b) => {
        const turnA = (edges[a].direction - current.direction + 4) % 4;
        const turnB = (edges[b].direction - current.direction + 4) % 4;
        return turnPriority.indexOf(turnA) - turnPriority.indexOf(turnB);
      });
      currentIndex = candidates[0];
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}
