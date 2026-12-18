import { companyPath } from "./companyGround";
import type { Course, Point } from "../models/types";
import { isCartTravel } from "./mixedCompany";
import type { Golfer, GolferRenderData } from "./types";

function free(r: GolferRenderData) {
  return !r.shot && !r.detour && !r.vendorOffer && !r.greenAction && !r.teeCompany && !r.steppingAside
    && !r.heldForGroup && !r.bridgeWaiting && !r.socialPose && !r.courseRemark && !r.walkTalk && !isCartTravel(r);
}

function speak(row: GolferRenderData, listener: GolferRenderData, line: GolferRenderData["courseRemark"]) {
  row.courseRemark = line;
  row.walkTalk = row.segKind === "walk";
  row.walkPartnerId = listener.id;
}

// Share a real pro-shop stop. Spread the queue out only on passable
// ground, leaving time to walk back to the exit before service ends.
function atCounter(players: readonly Golfer[], rows: GolferRenderData[], nearby: number[], course: Course) {
  const queues = new Map<string, number[]>();
  for (const i of nearby) {
    const g = players[i], stop = g.segments[g.segIndex];
    const sale = stop?.concession;
    if (rows[i].segKind !== "pause" || sale?.buildingType !== "pro_shop" || !sale.buildingId) continue;
    const key = JSON.stringify([g.courseId, sale.buildingId]);
    const queue = queues.get(key) ?? [];
    queue.push(i);
    queues.set(key, queue);
  }
  for (const queue of queues.values()) {
    if (queue.length < 2) continue;
    const [first, second] = queue;
    const a = rows[first], b = rows[second];
    const elapsed = Math.min(players[first].segElapsed, players[second].segElapsed);
    const remaining = Math.min(...[first, second].map(i => players[i].segments[players[i].segIndex].dur - players[i].segElapsed));
    const phase = Math.max(0, Math.min(1, elapsed / .32, remaining / .32));
    if (Math.hypot(a.x - b.x, a.y - b.y) < .65) {
      const start = players[second].pos;
      const space = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: start.x + dx, y: start.y + dy }))
        .find(p => companyPath(course, start, p) && rows.every(peer => peer === b || Math.hypot(peer.x - p.x, peer.y - p.y) >= .7));
      if (space) {
        b.x += (space.x - b.x) * phase;
        b.y += (space.y - b.y) * phase;
        b.steppingAside = phase > 0 && phase < 1;
      }
    }
    const gap = Math.hypot(a.x - b.x, a.y - b.y);
    if (gap < .65 || gap > 2.5 || elapsed < .35 || remaining < .35 || elapsed > 3.6) continue;
    a.dirX = b.x - a.x; a.dirY = b.y - a.y;
    b.dirX = -a.dirX; b.dirY = -a.dirY;
    if (elapsed < 1.8) speak(a, b, "spareBall");
    else if (elapsed >= 2.05) {
      speak(b, a, "spareSleeve");
      b.socialPose = "ack";
      b.socialProgress = (elapsed - 2.05) / 1.55;
    }
    return true;
  }
  return false;
}

// Use actual visits and the booked first leg. A pair splitting for the shop
// should still be able to call to each other before the walker is out of earshot.
export function clubhouseCompany(players: readonly Golfer[], rows: GolferRenderData[], gate: Point, course?: Course) {
  const nearby: number[] = [];
  for (const [i, r] of rows.entries()) {
    const g = players[i], entry = g.segments[0]?.from;
    if (!entry || !free(r) || g.finished || !r.leavingCourse && (g.scoredHoles || g.lastMotionSegmentIndex != null)) continue;
    if (!r.leavingCourse && (gate.x !== entry.x || gate.y !== entry.y)) continue;
    if (Math.hypot(r.x - gate.x, r.y - gate.y) <= 7) nearby.push(i);
  }
  nearby.sort((i, j) => players[i].id - players[j].id);
  if (course && atCounter(players, rows, nearby, course)) return;
  for (const i of nearby) {
    const a = rows[i], g = players[i], s = g.segments[g.segIndex];
    if (!s || a.segKind !== "walk" || a.shortWalk) continue;
    for (const j of nearby) {
      const b = rows[j], other = players[j];
      if (i === j || g.courseId !== other.courseId) continue;
      const gap = Math.hypot(a.x - b.x, a.y - b.y);
      if (gap < .5 || gap > 6.25) continue;
      if (a.leavingCourse && !b.leavingCourse && g.groupId !== other.groupId && gap < 3.5) {
        speak(a, b, "enjoyRound");
        return;
      }
      if (a.leavingCourse || b.leavingCourse || !g.groupId || other.groupId !== g.groupId) continue;
      const stop = other.segments[other.segIndex];
      const counter = b.segKind === "pause" ? stop : other.segments[other.segIndex + 1];
      const shop = counter?.concession?.buildingType === "pro_shop";
      if (!shop && (b.segKind !== "walk" || b.shortWalk || g.id > other.id || gap > 3.2)) continue;
      const start = g.segments[0].from;
      const d = Math.hypot(a.x - start.x, a.y - start.y);
      if (d < 1 || d > 6) continue;
      if (d < 3.25) speak(a, b, shop ? "meetOnFirst" : "warmUp");
      else if (d >= 3.7) {
        speak(b, a, shop ? "getTees" : "firstSwing");
        if (shop && b.segKind === "pause") {
          b.socialPose = "ack";
          b.socialProgress = (d - 3.7) / 2.3;
          b.dirX = a.x - b.x;
          b.dirY = a.y - b.y;
        }
      }
      return;
    }
  }
}
