import type { Point } from "../models/types";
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

// Use actual visits and the booked first leg. A pair splitting for the shop
// should still be able to call to each other before the walker is out of earshot.
export function clubhouseCompany(players: readonly Golfer[], rows: GolferRenderData[], gate: Point) {
  const nearby: number[] = [];
  for (const [i, r] of rows.entries()) {
    const g = players[i], entry = g.segments[0]?.from;
    if (!entry || !free(r) || g.finished || !r.leavingCourse && (g.scoredHoles || g.lastMotionSegmentIndex != null)) continue;
    if (!r.leavingCourse && (gate.x !== entry.x || gate.y !== entry.y)) continue;
    if (Math.hypot(r.x - gate.x, r.y - gate.y) <= 7) nearby.push(i);
  }
  nearby.sort((i, j) => players[i].id - players[j].id);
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
