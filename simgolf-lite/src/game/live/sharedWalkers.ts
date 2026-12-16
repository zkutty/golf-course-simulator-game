import type { Course } from "../models/types";
import type { Golfer, GolferRenderData } from "./types";
import { companyGround, companyPath } from "./companyGround";

const ease = (distance: number) => {
  const t = Math.max(0, Math.min(1, distance / 1.35));
  return t * t * (3 - 2 * t);
};

/** A booked party often shares every point on its route for several seconds.
 * Give walkers room on open stretches. The path, time and ball stay authoritative.
 * Use the book order throughout a leg so a faster partner cannot swap sides. */
export function separateSharedWalkers(
  golfers: readonly Golfer[], display: GolferRenderData[], course?: Course,
): void {
  if (!course || golfers.length < 2) return;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < golfers.length; i++) {
    const g = golfers[i];
    if (!g.groupId || g.finished || display[i].mobilityUnitMode === "riding_cart") continue;
    const members = groups.get(g.groupId);
    if (members) members.push(i);
    else groups.set(g.groupId, [i]);
  }
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => golfers[a].id - golfers[b].id);
    for (const [rank, i] of members.entries()) {
      const g = golfers[i], r = display[i];
      const s = g.segments[g.segIndex];
      if (s?.kind !== "walk" || s.holeIndex < 0 || !companyGround(course, g.pos, true)) continue;
      const along = Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y);
      if (along < 2) continue;
      let proximity = 0;
      for (const j of members) {
        const peer = golfers[j], other = display[j];
        if (i === j || peer.courseId !== g.courseId || peer.currentHole !== g.currentHole
          || other.segKind !== "walk" || r.dirX * other.dirX + r.dirY * other.dirY < .83) continue;
        proximity = Math.max(proximity, ease(2.2 - Math.hypot(peer.pos.x - g.pos.x, peer.pos.y - g.pos.y)));
      }
      // Taper back onto the shared centerline before a corner, a narrow path
      // or the next shot. Tee staging can blend its own endpoints over this.
      // New groups can be held at the entry for minutes. Give them their
      // lanes from the first frame so nobody walks in place inside a partner.
      const edge = g.segIndex === 0 ? 1 - r.segT : Math.min(r.segT, 1 - r.segT);
      const scale = proximity * ease(along * edge);
      if (!scale) continue;
      const lateral = (rank - (members.length - 1) / 2) * .77;
      const stagger = (rank % 2 === 0 ? -.12 : .12);
      const dx = (r.dirX * stagger - r.dirY * lateral) * scale;
      const dy = (r.dirY * stagger + r.dirX * lateral) * scale;
      for (const span of [1, .6, .3]) {
        const point = { x: g.pos.x + dx * span, y: g.pos.y + dy * span };
        if (!companyPath(course, g.pos, point, true)) continue;
        r.x = point.x;
        r.y = point.y;
        break;
      }
    }
  }
}

// A miss can leave several balls within inches of the same cup. Step back
// only during the extra pause inserted by stageGroupTurns, never during
// address. Stable lanes survive earlier finishers retiring from the group.
const sidelines = [[-.18, 1.28], [1.24, .25], [-1.26, -.14], [.18, -1.28]];
export function spacePuttingPartners(
  golfers: readonly Golfer[], display: GolferRenderData[], course?: Course,
): void {
  for (let i = 0; i < golfers.length; i++) {
    const g = golfers[i], r = display[i];
    r.steppingAside = false;
    if (!course || !g.groupId || g.finished || r.segKind !== "pause" || r.shot || r.teeCompany) continue;
    const wait = g.segments[g.segIndex], address = g.segments[g.segIndex + 1], putt = g.segments[g.segIndex + 2];
    if (wait.concession || wait.dur < .45 || address?.kind !== "pause" || address.concession
      || putt?.kind !== "flight" || putt.motion?.identity.club !== "Putter" || putt.holeIndex !== wait.holeIndex
      || Math.hypot(putt.from.x - g.pos.x, putt.from.y - g.pos.y) > .01
      || Math.hypot(putt.to.x - g.pos.x, putt.to.y - g.pos.y) > .85) continue;
    const [dx, dy] = sidelines[g.id % sidelines.length];
    const step = Math.min(.24, wait.dur / 2);
    const remaining = wait.dur - g.segElapsed;
    const t = Math.min(1, g.segElapsed / step, remaining / step);
    if (t <= 0) continue;
    for (const span of [1, .65]) {
      const point = { x: putt.to.x + dx * span, y: putt.to.y + dy * span };
      if (!companyPath(course, g.pos, point, true)) continue;
      const amount = t * t * (3 - 2 * t);
      const dir = remaining < step ? -1 : 1;
      r.x += (point.x - g.pos.x) * amount;
      r.y += (point.y - g.pos.y) * amount;
      r.steppingAside = t < 1;
      if (r.steppingAside) {
        r.dirX = dir * (point.x - g.pos.x);
        r.dirY = dir * (point.y - g.pos.y);
      }
      break;
    }
  }
}
