import type { Point } from "../../game/models/types";
import type { PlayerPlayableRound } from "../../game/models/playerProTypes";
import type { PlayerShotPreview } from "../../game/playerPro/playerPro";

export interface LandingReadoutGeometry {
  landing: Point;
  from: Point;
  rollEnd: Point | null;
  flight: readonly Point[];
  groundFlight?: readonly Point[];
  groundPath: readonly Point[];
}

export interface ReadoutRect { left: number; top: number; width: number; height: number }

/** Uses only the displayed, unseeded planning preview; never the committed outcome. */
export function landingReadoutMetrics(round: PlayerPlayableRound | null | undefined, preview: PlayerShotPreview | null | undefined) {
  const path = preview?.expectedFlight;
  if (round?.phase !== "awaiting_shot" || !preview?.available || preview.blocker || !path
    || path.groundOnly || preview.impact?.clubId === "putter" || path.blockedAt != null
    || path.from.x !== round.ball.x || path.from.y !== round.ball.y
    || !Number.isFinite(path.estimatedRollYards) || path.estimatedRollYards! < 0) return null;
  const carry = Math.hypot(path.landing.x - path.from.x, path.landing.y - path.from.y) * round.course.yardsPerTile;
  if (!Number.isFinite(carry) || carry <= 0) return null;
  return { carry: Math.round(carry), roll: path.estimatedRollYards!.toFixed(1) };
}

function overlaps(a: ReadoutRect, b: ReadoutRect, gap = 6) {
  return a.left < b.left + b.width + gap && a.left + a.width + gap > b.left
    && a.top < b.top + b.height + gap && a.top + a.height + gap > b.top;
}

/** Slab intersection includes segments crossing the box with both endpoints outside. */
function crosses(a: Point, b: Point, rect: ReadoutRect) {
  let near = 0, far = 1;
  for (const [start, delta, min, max] of [
    [a.x, b.x - a.x, rect.left - 6, rect.left + rect.width + 6],
    [a.y, b.y - a.y, rect.top - 6, rect.top + rect.height + 6],
  ]) {
    if (Math.abs(delta) < 1e-9) { if (start < min || start > max) return false; }
    else {
      const first = (min - start) / delta, last = (max - start) / delta;
      near = Math.max(near, Math.min(first, last));
      far = Math.min(far, Math.max(first, last));
      if (near > far) return false;
    }
  }
  return true;
}

/** A small, bounded search keeps the readout near its marker and clear of all guides. */
export function placeLandingReadout({ geometry, viewport, label, obstacles = [] }: {
  geometry: LandingReadoutGeometry;
  viewport: { width: number; height: number };
  label: { width: number; height: number };
  obstacles?: readonly ReadoutRect[];
}): ReadoutRect | null {
  const { landing, from, rollEnd } = geometry;
  const margin = 8;
  if (![landing.x, landing.y, viewport.width, viewport.height, label.width, label.height].every(Number.isFinite)
    || landing.x < margin || landing.y < margin || landing.x > viewport.width - margin || landing.y > viewport.height - margin
    || label.width <= 0 || label.height <= 0) return null;
  const markers = [
    { left: landing.x - 12, top: landing.y - 12, width: 24, height: 24 },
    { left: from.x - 20, top: from.y - 24, width: 40, height: 44 },
    ...(rollEnd ? [{ left: rollEnd.x - 12, top: rollEnd.y - 12, width: 24, height: 24 }] : []),
  ];
  const paths = [geometry.flight, geometry.groundFlight ?? [from, landing], geometry.groundPath];
  // Start on the side perpendicular to the incoming shot, then try both sides
  // and the remaining compass directions at increasing distance.
  const normal = Math.atan2(landing.y - from.y, landing.x - from.x) - Math.PI / 2;
  for (const gap of [24, 40, 64, 96]) {
    for (const offset of [0, Math.PI, Math.PI / 2, -Math.PI / 2, Math.PI / 4, -Math.PI / 4, 3 * Math.PI / 4, -3 * Math.PI / 4]) {
      const angle = normal + offset, dx = Math.cos(angle), dy = Math.sin(angle);
      const rect = {
        left: Math.round(landing.x + dx * (gap + label.width / 2) - label.width / 2),
        top: Math.round(landing.y + dy * (gap + label.height / 2) - label.height / 2),
        ...label,
      };
      if (rect.left < margin || rect.top < margin || rect.left + rect.width > viewport.width - margin
        || rect.top + rect.height > viewport.height - margin) continue;
      if ([...markers, ...obstacles].some(obstacle => overlaps(rect, obstacle))) continue;
      if (paths.some(points => points.some((point, index) => index > 0 && crosses(points[index - 1], point, rect)))) continue;
      return rect;
    }
  }
  return null;
}
