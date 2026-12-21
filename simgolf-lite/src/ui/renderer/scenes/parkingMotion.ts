import { LIVE } from "../../../game/live/liveConfig";
import type { Point } from "../../../game/models/types";
import { arrivalSections, center, type Section } from "./arrivalPaving";
import type { ParkingBay, ParkingLayout } from "./parkingLayout";

export interface ParkingPose extends Point {
  angle: number;
  steer: number;
  braking: boolean;
  signaling: boolean;
  travel: number;
  opacity: number;
  onDrive: boolean;
}

export function parkedPose(bay: ParkingBay): ParkingPose {
  return { x: bay.x, y: bay.y, angle: bay.angle, steer: 0,
    braking: false, signaling: false, travel: 0, opacity: 1, onDrive: false };
}

// Ease steering in and out of a quarter turn. Integrate the rear axle once,
// keeping tyre direction tangent even while backing out of the bay.
const arcLength = 1.46;
const steps = 64;
function heading(t: number) {
  const k = .12;
  return Math.PI / 2 * (t < k ? t*t/(2*k) : t > 1-k ? 1-k-(1-t)**2/(2*k) : t-k/2) / (1-k);
}
const turn = [{ x: 0, y: 0 }];
for (let i = 1; i <= steps; i++) {
  const a = heading((i-.5)/steps);
  turn.push({ x: turn[i-1].x + Math.cos(a)*arcLength/steps, y: turn[i-1].y + Math.sin(a)*arcLength/steps });
}
const radius = turn[steps].x;

export function parkingApproach(plan: ParkingLayout) {
  if (!plan.drive || plan.route.length < 2) return [];
  const points = plan.route.slice(0, -1).map(center);
  const edge = plan.drive;
  points.push({ x: edge.x, y: edge.y });
  const mid = plan.point(0, 0);
  const offset = Math.hypot(mid.x-edge.x, mid.y-edge.y);
  if (offset > .01 && offset <= .5) {
    // Even-width lots have two central tiles. Ease the half-tile offset
    // across the opening, with tangents parallel to the road and aisle.
    const path = arrivalSections(points);
    const start = path.at(-2);
    if (start && Math.hypot(start.x-edge.x, start.y-edge.y) >= .49
      && start.dx === -edge.dx && start.dy === -edge.dy) {
      path.pop();
      for (let i = 1; i <= 16; i++) {
        const t = i/16, mix = t*t*(3-2*t), slope = 6*t*(1-t);
        const x = start.x - edge.dx*1.1*t + (mid.x-edge.x)*mix;
        const y = start.y - edge.dy*1.1*t + (mid.y-edge.y)*mix;
        const dx = -edge.dx*1.1 + (mid.x-edge.x)*slope;
        const dy = -edge.dy*1.1 + (mid.y-edge.y)*slope;
        const length = Math.hypot(dx,dy), prev = path.at(-1)!;
        path.push({x, y, dx: dx/length, dy: dy/length, distance: prev.distance + Math.hypot(x-prev.x,y-prev.y)});
      }
      return path;
    }
  }
  if (offset > .01) {
    // A corner entrance needs space to reach the aisle before starting a turn.
    points.push({ x: edge.x - edge.dx * .58, y: edge.y - edge.dy * .58 }, plan.point(1.35, 0), plan.point(1.5, 0));
  }
  return arrivalSections(points);
}

function onRoute(path: Section[], distance: number) {
  let low = 0, high = path.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (path[mid].distance < distance) low = mid;
    else high = mid;
  }
  const a = path[low], b = path[high];
  const t = Math.min(1, Math.max(0, (distance-a.distance) / (b.distance-a.distance)));
  return {
    x: a.x+(b.x-a.x)*t, y: a.y+(b.y-a.y)*t,
    angle: Math.atan2(a.dy+(b.dy-a.dy)*t, a.dx+(b.dx-a.dx)*t),
  };
}

// The road is clear of pedestrians. Enter the shared aisle at a brisk
// walking pace and crawl through the turn, including when backing out.
const walk = LIVE.relaxedMinuteRate / LIVE.pace.walkPerTile;
export const relaxedTraffic = { road: walk * 2.2, aisle: walk * 1.2, turn: walk * .45 };
export const classicTraffic = { road: 2.1, aisle: 2.1, turn: .54 };

export function parkingManeuver(layout: ParkingLayout, path: Section[], bay: ParkingBay, length: number, leaving: boolean, pace = classicTraffic) {
  const end = path.at(-1);
  if (!end || !layout.drive) return;
  const start = (layout.drive.x-end.x)*layout.drive.dx + (layout.drive.y-end.y)*layout.drive.dy;
  const half = length * .308;
  const sign = leaving ? -1 : 1;
  const join = bay.along - sign * radius;
  if (join < start || join + length / 2 - half > layout.depth) return;
  const driveLength = end.distance;
  // The road tracks the centre, while the turn tracks the rear axle.
  const run = driveLength + join - start + sign*half;
  const roll = layout.width / 2 - 1.1 - radius - half;
  if (roll < 0) return;
  const { road, aisle, turn: slow } = pace;
  const easing = Math.min(run, 2.5);
  const entry = Math.max(0, Math.min(driveLength, run - easing));
  const braking = road === aisle ? 0 : Math.min(entry, 4);
  const cruise = (entry - braking) / road;
  const gate = cruise + 2 * braking / (road + aisle);
  const crawl = gate + (run - easing - entry) / aisle;
  const approach = crawl + 2 * easing / (aisle + slow);
  const stop = Math.min(.29, roll + .1);
  const final = approach + (arcLength + roll - stop) / slow;
  const driving = final + 2 * stop / slow;
  // Decelerate to a stop, change gear, then pull away facing the gate.
  const ramp = Math.min(.38, approach / 2);
  const hold = .45;
  const duration = driving + (leaving ? ramp + hold : 0);
  function reverseTime(elapsed: number) {
    const delta = elapsed - (driving - approach);
    if (delta < -ramp/2) return driving - elapsed;
    if (delta < ramp/2) return approach + (ramp/2-delta)**2 / (2*ramp);
    if (delta < ramp/2 + hold) return approach;
    if (delta < ramp*1.5 + hold) return approach - (delta-ramp/2-hold)**2 / (2*ramp);
    return duration - elapsed;
  }
  const total = run + arcLength + roll;
  function sample(elapsed: number): ParkingPose {
    const t = Math.max(0, Math.min(driving, leaving ? reverseTime(elapsed) : elapsed));
    const s = t < cruise ? t*road
      : t < gate ? road*t + (aisle-road)*(t-cruise)**2/(2*(gate-cruise))
      : t < crawl ? entry + aisle*(t-gate)
      : t < approach ? entry + aisle*(t-gate) + (slow-aisle)*(t-crawl)**2/(2*(approach-crawl))
      : t < final ? run + (t-approach)*slow : total - stop*((driving-t)/(driving-final))**2;
    const moving = {
      travel: leaving && s < run ? 2 * run - s : s,
      opacity: Math.min(1, s/.74),
      braking: leaving ? Math.abs(t-approach) < .27 : (t > cruise && t < gate) || (t > crawl && t < approach) || t >= final,
      signaling: t > approach - 1.45 && t < final && (t-approach+1.45) % .76 < .38,
    };
    if (s < Math.min(driveLength, run)) {
      const p = onRoute(path, s);
      return { ...moving, ...p, angle: p.angle + (leaving ? Math.PI : 0), onDrive: true, steer: 0 };
    }
    const f = Math.min(1, Math.max(0, (s-run)/arcLength));
    const i = Math.min(steps-1, Math.floor(f*steps));
    const a = turn[i], b = turn[i+1], mix = f * steps - i;
    const theta = heading(f);
    const u = join + Math.min(0,s-run) + sign * (a.x+(b.x-a.x)*mix + half*Math.cos(theta));
    const v = bay.side * (a.y+(b.y-a.y)*mix + Math.max(0,s-run-arcLength) + half*Math.sin(theta));
    const curvature = f === 0 || f === 1 ? 0 : (heading((i+1)/steps)-heading(i/steps))*steps/arcLength;
    return { ...moving, ...layout.point(u,v), angle: layout.angle + (leaving ? Math.PI : 0) + sign*bay.side*theta,
      steer: sign*bay.side*Math.atan(2*half*curvature), onDrive: false };
  }
  return { duration, sample };
}
