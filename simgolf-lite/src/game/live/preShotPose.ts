import type { Course, Point } from "../models/types";
import type { Golfer, GolferRenderData, Segment } from "./types";
import { companyGround, companyPath } from "./companyGround";

const ease = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const readSpots = new WeakMap<Segment, { course: Course; point: Point | null; sideline: boolean }>();

function stagedStroke(g: Golfer) {
  const wait = g.segments[g.segIndex], address = g.segments[g.segIndex + 1], stroke = g.segments[g.segIndex + 2];
  if (wait?.kind !== "pause" || wait.concession || address?.kind !== "pause" || address.concession
    || stroke?.kind !== "flight" || !stroke.motion || wait.holeIndex < 0 || wait.holeIndex !== stroke.holeIndex
    || distance(wait.from, address.from) > .001 || distance(address.from, stroke.motion.from.point) > .001) return null;
  return { wait, stroke, remaining: wait.dur - g.segElapsed };
}

function clearPath(from: Point, to: Point, point: Point, radius: number): boolean {
  const dx = to.x - from.x, dy = to.y - from.y;
  const length = dx * dx + dy * dy;
  const t = length > 0 ? Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / length)) : 0;
  return distance({ x: from.x + dx * t, y: from.y + dy * t }, point) >= radius;
}

/** Quiet display facts only. A normal 1x preparation hold lasts at least
 * .7 game-minutes (~.25 s) when the already-staged wait has enough room. */
export function applyPreShotPoses(golfers: readonly Golfer[], display: GolferRenderData[], course?: Course): void {
  const renders = new Map(display.map(r => [r.id, r]));
  for (const r of display) r.preShotPose = undefined;
  const candidates = golfers.flatMap(g => {
    const r = renders.get(g.id);
    if (!r || !g.groupId || g.finished || r.shot || r.segKind !== "pause" || r.heldForGroup
      || r.teeCompany?.moving || r.steppingAside) return [];
    const staged = stagedStroke(g);
    return staged ? [{ g, r, ...staged }] : [];
  });
  for (const { g, r, wait, stroke, remaining } of candidates) {
    if (!course) continue;
    const from = stroke.motion!.from.point;
    const dx = stroke.to.x - from.x, dy = stroke.to.y - from.y, length = Math.hypot(dx, dy);
    if (length < .001) continue;
    const forward = { x: dx / length, y: dy / length };
    if (stroke.motion!.identity.club === "Putter" && length > .650001) {
      // Finish before the existing putting sideline return (.24 min), with
      // a standing beat before address. Reuse a safe sideline when possible.
      let cached = readSpots.get(wait);
      const sideline = cached?.course === course ? cached.sideline : distance(r, g.pos) > .1;
      if (wait.dur < (sideline ? 1.75 : 1.35)) continue;
      const start = sideline ? .3 : .07, travel = sideline ? .2 : .17, stand = sideline ? .35 : .24;
      const amount = Math.min(ease((g.segElapsed - start) / travel), ease((remaining - stand) / travel));
      if (amount <= 0) continue;
      if (cached?.course !== course) {
        const current = { x: r.x, y: r.y };
        const choices = distance(current, from) >= .6 ? [current] : [.2, -.2, .4, -.4].map(side => ({
          x: from.x - forward.x * .75 - forward.y * side,
          y: from.y - forward.y * .75 + forward.x * side,
        }));
        const point = choices.find(p => companyGround(course, p, true) && companyPath(course, current, p, true)
          && golfers.every(other => {
            if (other.id === g.id) return true;
            const peer = renders.get(other.id);
            const next = stagedStroke(other)?.stroke;
            return (!peer || clearPath(current, p, peer, .6))
              && (!next || clearPath(current, p, next.motion!.from.point, .45));
          })) ?? null;
        readSpots.set(wait, cached = { course, point, sideline });
      }
      if (!cached.point) continue;
      const base = { x: r.x, y: r.y };
      r.x += (cached.point.x - r.x) * amount;
      r.y += (cached.point.y - r.y) * amount;
      const moving = distance(base, cached.point) > .01 && amount < .999;
      r.steppingAside = moving;
      if (moving) {
        const sign = remaining < stand + travel ? -1 : 1;
        r.dirX = (cached.point.x - base.x) * sign; r.dirY = (cached.point.y - base.y) * sign;
      } else if (amount >= .999) {
        r.preShotPose = "read"; r.dirX = forward.x; r.dirY = forward.y;
      }
      continue;
    }
    if (stroke.motion!.identity.shotNumber !== 1 || r.teeCompany?.role !== "waiting") continue;
    const cohort = candidates.filter(other => other.g.groupId === g.groupId && other.g.courseId === g.courseId
      && other.stroke.holeIndex === stroke.holeIndex && other.stroke.motion!.identity.shotNumber === 1);
    if (cohort.some(other => other.remaining < remaining - .001 || Math.abs(other.remaining - remaining) <= .001 && other.g.id < g.id)) continue;
    let turnDuration = 0;
    for (const partner of golfers) {
      if (partner.id === g.id || partner.groupId !== g.groupId || partner.courseId !== g.courseId) continue;
      const segment = partner.segments[partner.segIndex];
      const flight = segment?.kind === "pause" ? partner.segments[partner.segIndex + 1] : segment;
      if (flight?.kind === "flight" && flight.holeIndex === stroke.holeIndex && flight.motion?.identity.shotNumber === 1) {
        turnDuration = flight.dur + (segment?.kind === "pause" ? segment.dur : partner.segments[partner.segIndex - 1]?.dur ?? 0);
        break;
      }
    }
    const back = (from.x - r.x) * forward.x + (from.y - r.y) * forward.y;
    const lateral = Math.abs((r.x - from.x) * -forward.y + (r.y - from.y) * forward.x);
    if (back >= .5 && lateral <= .4 && remaining >= .45 && remaining <= Math.min(wait.dur - .15, turnDuration - .15)
      && companyGround(course, r)) {
      r.preShotPose = "sight"; r.dirX = forward.x; r.dirY = forward.y;
    }
  }
  // One relaxed observer per group, rather than a synchronized row of leans.
  const observers = new Map<string, number>();
  for (const g of golfers) {
    const key = JSON.stringify([g.groupId, g.courseId]);
    observers.set(key, Math.max(observers.get(key) ?? -Infinity, g.id));
  }
  for (const g of golfers) {
    const r = renders.get(g.id), wait = g.segments[g.segIndex];
    const key = JSON.stringify([g.groupId, g.courseId]);
    const preparing = stagedStroke(g)?.stroke;
    if (!r || !g.groupId || g.finished || r.preShotPose || !r.groupAttention || r.shot || r.segKind !== "pause"
      || r.teeCompany?.moving || r.steppingAside || wait?.concession || wait?.kind !== "pause"
      || preparing?.motion?.identity.club === "Putter" && distance(preparing.from, preparing.to) > .650001
      || g.segElapsed < .3 || wait.dur - g.segElapsed < .85 || wait.dur < 1.85 || observers.get(key) !== g.id) continue;
    r.preShotPose = "lean";
  }
}
