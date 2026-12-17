import { isOwnedTile } from "../estate/estate";
import type { Course, Point } from "../models/types";
import { validateStarterArrival } from "../property/starterArrival";
import type { Golfer, GolferRenderData, LiveState, Segment } from "./types";
import { findWalkPathCells } from "./walkPath";

export interface PaidArrival {
  stage: "approach" | "paid" | "tee" | "direct";
  lead: string;
  leader: boolean;
  partySize: number;
  total: number;
  entrance?: Point;
  tee: Point;
}

const paths = new WeakMap<Course, Map<string, ReturnType<typeof trace>>>();
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function trace(course: Course, tee: Point) {
  const { plan } = validateStarterArrival(course);
  if (!plan || plan.pedestrianRoute.length < 2) return;
  const trees = new Set(course.obstacles.map(o => Math.round(o.y) * course.width + Math.round(o.x)));
  const assets = course.property!.assets.filter(a => a.kind !== "road");
  const cells = findWalkPathCells(course, plan.clubhouseEntrance, tee, 12000, (x, y) =>
    !trees.has(y * course.width + x) && isOwnedTile(course, x, y)
    && !assets.some(a => x >= a.x && y >= a.y && x < a.x + a.width && y < a.y + a.height));
  if (!cells || cells.length < 2) return;
  const points = [...plan.pedestrianRoute, ...cells.slice(1, -1), tee];
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + distance(points[i - 1], points[i]));
  return { points, lengths, entrance: plan.clubhouseEntrance, door: plan.pedestrianRoute.length - 1, end: lengths.at(-1)! };
}

function path(course: Course, tee: Point) {
  let cache = paths.get(course);
  if (!cache) paths.set(course, cache = new Map());
  const key = tee.x + "/" + tee.y;
  if (!cache.has(key)) cache.set(key, trace(course, tee));
  return cache.get(key);
}

const starts = new WeakMap<Segment[], ReturnType<typeof firstWalk>>();
function firstWalk(segments: Segment[]) {
  let duration = 0;
  const times = [0];
  for (const s of segments) {
    if (s.kind !== "walk") break;
    duration += s.dur;
    times.push(duration);
  }
  const last = segments[times.length - 2];
  if (!last || duration <= 0 || last.holeIndex !== 0 || segments[times.length - 1]?.concession) return;
  return { times, duration, tee: last.to, holeId: last.holeId };
}
function walk(g: Golfer) {
  if (!starts.has(g.segments)) starts.set(g.segments, firstWalk(g.segments));
  return starts.get(g.segments);
}

/** Project the paid party's uninterrupted opening walk onto the real forecourt.
 * The entire display, including the brief stop at the entrance, fits inside
 * the saved walk cursor. No extra stop, receipt or queue enters the simulation. */
export function applyPaidArrival(state: LiveState, rows: GolferRenderData[], course?: Course) {
  for (const row of rows) row.arrival = undefined;
  const fee = state.receipts?.find(r => r.kind === "fee");
  if (!course || !fee || fee.week !== state.bookingWeek || fee.day !== state.dayIndex) return;
  const lead = state.golfers.find(g => g.id === fee.golferId && g.courseId === fee.courseId && g.name === fee.golferName);
  if (!lead?.groupId || lead.finished || lead.tournamentId || lead.scoredHoles) return;
  const group = state.groups?.find(g => g.id === lead.groupId && g.courseId === fee.courseId);
  if (!group || group.startedAt == null || group.golferIds[0] !== lead.id || group.golferIds.length !== fee.partySize) return;
  for (const row of rows) {
    const rank = group.golferIds.indexOf(row.id);
    if (rank < 0 || row.segKind !== "walk" || row.shot || row.scoredHoles) continue;
    const g = state.golfers.find(member => member.id === row.id && member.groupId === lead.groupId && member.courseId === fee.courseId);
    if (!g) continue;
    const run = walk(g);
    if (!run || run.holeId !== fee.holeId || g.segIndex >= run.times.length - 1) continue;
    const route = g.mobilityMode === "riding_cart" || run.duration < 3 ? undefined : path(course, run.tee);
    const t = Math.min(1, (run.times[g.segIndex] + g.segElapsed) / run.duration);
    const stage = !route ? "direct" : t < .14 ? "approach" : t < .28 ? "paid" : "tee";
    row.arrival = { stage, lead: lead.name, leader: rank === 0, partySize: fee.partySize,
      total: fee.amount * fee.partySize, tee: run.tee, entrance: route?.entrance };
    if (!route) continue;
    const { lengths, points, door, end } = route;
    // Stay in booking order on the narrow walk. Release each offset over
    // the final few strides so tee staging can take over at its exact origin.
    const spacing = Math.min(.9, door / fee.partySize);
    const approach = Math.min(1, t / .14);
    const departure = Math.max(0, (t - .28) / .72);
    const leadPosition = door * approach + (end - door) * departure;
    const gap = rank * spacing * Math.min(1, (end - leadPosition) / 4);
    const position = Math.max(0, leadPosition - gap);
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < position) i++;
    const a = points[i - 1], b = points[i], length = lengths[i] - lengths[i - 1];
    const fraction = (position - lengths[i - 1]) / length;
    row.x = a.x + (b.x - a.x) * fraction;
    row.y = a.y + (b.y - a.y) * fraction;
    row.dirX = (b.x - a.x) / length;
    row.dirY = (b.y - a.y) / length;
    if (stage === "paid" || position === 0) row.segKind = "pause";
  }
}
