import type { Course, Point } from "../models/types";
import type { Golfer, GolferRenderData, Segment } from "./types";
import { teePlaces } from "./teeCompany";
import { companyGround, companyPath } from "./companyGround";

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
  const green = putt(stroke);
  const onGreen = course.tiles[Math.round(from.y) * course.width + Math.round(from.x)] === "green";
  const radii = green || onGreen ? [.95, 1.45, 2, 2.6, 3.3, 4.1] : [.62, .8, 1.05, 1.3, 1.6];
  for (const radius of radii) {
    for (const offset of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
      const angle = back + offset * Math.PI / 8;
      const p = { x: from.x + radius * Math.cos(angle), y: from.y + radius * Math.sin(angle) };
      if (obstacles.every(q => clear(p, q, green ? 13 : 18)) && reserved.every(q => clear(p, q, 12))
        && companyGround(course, p) && (green || companyPath(course, from, p, onGreen))) return p;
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

// Reserve one place per stroke in stable order. A finished tee shot can
// leave a bag beside the next hitter for the whole of their turn.
function parkByLie(course: Course, players: readonly Golfer[], owner: Golfer, stroke: Segment) {
  const group = players.filter(g => g === owner || owner.groupId && g.groupId === owner.groupId
    && g.courseId === owner.courseId).sort((a, b) => a.id - b.id);
  const tee = stroke.motion?.identity.shotNumber === 1;
  const occupied: Point[] = [], reserved: Point[] = [];
  const shots: Segment[] = [];
  for (const g of group) {
    g.segments.forEach((s, i) => {
      if (s.holeIndex !== stroke.holeIndex || s.kind !== "flight" || !s.motion) return;
      occupied.push(s.from);
      if (putt(s) || (s.motion.identity.shotNumber === 1) !== tee) return;
      if (tee) occupied.push(...teePlaces(course, g.segments, i));
      shots.push(s);
    });
  }
  for (const s of shots) {
    const point = findSpot(course, s, occupied, reserved);
    if (point) reserved.push(point);
    slots.set(s, { course, point });
  }
}

export function standingBag(course: Course, players: readonly Golfer[], g: Golfer, row: GolferRenderData) {
  if (g.finished || g.detour || g.vendorOffer || row.greenExit || row.teeCompany?.moving ||
    row.mobilityUnitMode && row.mobilityUnitMode !== "walk") return;
  const { segments, segIndex: i } = g;
  const current = segments[i];
  if (row.steppingAside && !row.shot && segments[i + 1]?.kind === "flight" && !putt(segments[i + 1])) return;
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
    else parkByLie(course, players, g, stroke);
  }
  return slots.get(stroke)?.point;
}
