import type { Course, Point } from "../models/types";
import type { Golfer, GolferRenderData, Segment } from "./types";
import { companyGround } from "./companyGround";

const slots = new WeakMap<Segment, { course: Course; point?: Point }>();
const putt = (s: Segment) => s.kind === "flight" && s.motion?.identity.club === "Putter";

// For both pairs of isometric views, allow a bag behind a player only
// when their feet are far enough apart vertically to clear the silhouette.
function clear(a: Point, b: Point, width: number) {
  const u = Math.abs(a.x - b.x + a.y - b.y), v = Math.abs(a.x - b.x - a.y + b.y);
  return (u * 32 > width || v * 16 > 31) && (v * 32 > width || u * 16 > 31);
}

function findSpot(course: Course, stroke: Segment, obstacles: Point[], reserved: Point[]) {
  const from = stroke.from, dx = stroke.to.x - from.x, dy = stroke.to.y - from.y;
  const back = Math.atan2(-dy, -dx);
  const radii = putt(stroke) ? [.95, 1.45, 2, 2.6, 3.3, 4.1] : [.52, .8, 1.15, 1.6];
  for (const radius of radii) {
    for (const offset of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
      const angle = back + offset * Math.PI / 8;
      const p = { x: from.x + radius * Math.cos(angle), y: from.y + radius * Math.sin(angle) };
      if (obstacles.every(q => clear(p, q, 13)) && reserved.every(q => clear(p, q, 10))
        && companyGround(course, p)) return p;
    }
  }
}

function parkAtGreen(course: Course, players: readonly Golfer[], owner: Golfer, stroke: Segment) {
  const reserved: Point[] = [];
  // Reserve in roster order before anyone reaches the green, including
  // the next putts. A partner finishing first must not move another bag.
  const parties = players.filter(g => g === owner || owner.groupId && g.groupId === owner.groupId
    && g.courseId === owner.courseId).sort((a, b) => a.id - b.id)
    .map(g => g.segments.filter(s => s.holeIndex === stroke.holeIndex && putt(s)));
  const obstacles = parties.flatMap(shots => shots.flatMap(s => [s.from, s.to]));
  const pin = course.holes[stroke.holeIndex]?.green;
  if (pin) obstacles.push(pin);
  for (const shots of parties) {
    if (!shots.length) continue;
    const point = findSpot(course, shots[0], obstacles, reserved);
    if (point) reserved.push(point);
    for (const shot of shots) slots.set(shot, { course, point });
  }
}

export function standingBag(course: Course, players: readonly Golfer[], g: Golfer, row: GolferRenderData) {
  if (g.finished || g.detour || g.vendorOffer || row.greenExit || row.teeCompany?.moving ||
    row.mobilityUnitMode && row.mobilityUnitMode !== "walk") return;
  const { segments, segIndex: i } = g;
  const current = segments[i];
  if (!current || current.concession || current.holeIndex < 0) return;
  let stroke = current;
  if (current.greenTask === "collect" && g.lastMotionSegmentIndex != null) {
    stroke = segments[g.lastMotionSegmentIndex];
    if (!stroke || !putt(stroke)) return;
  } else if (current.kind === "pause") {
    const next = segments[i + 1];
    // Include a staged putting wait, but leave the shared tee to the striker.
    stroke = next?.kind === "flight" ? next : next?.kind === "pause" && segments[i + 2] && putt(segments[i + 2])
      ? segments[i + 2] : segments[i - 1];
  } else if (current.kind === "walk") {
    if (!row.shortWalk || g.lastMotionSegmentIndex == null) return;
    stroke = segments[g.lastMotionSegmentIndex];
    if (!stroke || !putt(stroke)) return;
  }
  if (stroke?.kind !== "flight" || !stroke.motion || stroke.holeIndex !== current.holeIndex) return;
  if (slots.get(stroke)?.course !== course) {
    if (putt(stroke)) parkAtGreen(course, players, g, stroke);
    else slots.set(stroke, { course, point: findSpot(course, stroke, [stroke.from], []) });
  }
  return slots.get(stroke)?.point;
}
