import { isCartTravel } from "./mixedCompany";
import type { Golfer, GolferRenderData } from "./types";

// Use distance along the whole trip, including routed corners. Never infer
// progress from screen position or start a new exchange at each waypoint.
function walked(g: Golfer) {
  let end = g.segIndex;
  while (end >= 0 && g.segments[end]?.kind === "pause") end--;
  const current = g.segments[end];
  if (current?.kind !== "walk") return 0;
  let d = 0;
  for (let i = end; i >= 0 && d < 13; --i) {
    const leg = g.segments[i];
    if (leg.kind !== "walk" || leg.holeIndex !== current.holeIndex) break;
    d += Math.hypot(leg.to.x - leg.from.x, leg.to.y - leg.from.y)
      * (i === g.segIndex ? g.segElapsed / (leg.dur || 1) : 1);
  }
  return d;
}

function available(r: GolferRenderData) {
  return r.segKind === "walk" && !r.shot && !r.shortWalk && !r.steppingAside && !r.heldForGroup
    && !r.detour && !r.vendorOffer && !r.teeCompany?.moving && !r.bridgeWaiting && !r.greenAction
    && !isCartTravel(r) && (!r.greenExit || r.greenExit.phase === "leaving")
    && (!r.courseRemark || r.courseRemark === "drive" || r.courseRemark === "thanks");
}

/** One short exchange between nearby partners. Their legs keep moving.
 * No changes to the roster, positions, turn order or remembered events. */
export function walkingCompany(players: readonly Golfer[], rows: GolferRenderData[]) {
  const groups = new Map<string, number[]>();
  for (let i = 0; i < rows.length; ++i) {
    const g = players[i];
    rows[i].walkTalk = undefined;
    rows[i].walkPartnerId = undefined;
    // Let the drive exchange expire before a fresh conversation. Otherwise
    // the old result can reappear as soon as the second person stops talking.
    if (!rows[i].detour && g.sharedShot && g.lastMotionSegmentIndex != null
      && g.segments[g.lastMotionSegmentIndex]?.holeId === g.sharedShot.holeId
      && (rows[i].courseRemark === "drive" || rows[i].courseRemark === "thanks") && walked(g) >= 6) {
      rows[i].courseRemark = undefined;
    }
    if (!g.groupId) continue;
    const group = groups.get(g.groupId);
    if (group) group.push(i);
    else groups.set(g.groupId, [i]);
  }
  for (const group of groups.values()) {
    // Keep the actual exit lanes assigned by the green. Elsewhere use
    // stable pairs so walking past a third player cannot switch listeners.
    group.sort((i, j) => players[i].id - players[j].id);
    for (const [rank, i] of group.entries()) {
      const exit = rows[i].greenExit;
      const j = exit ? group.find(index => rows[index].id === exit.partnerId) : group[rank ^ 1];
      if (j == null || players[j].id <= players[i].id) continue;
      const a = players[i], b = players[j], left = rows[i], right = rows[j];
      if (a.courseId !== b.courseId || !available(left) || !available(right)) continue;
      const leg = a.segments[a.segIndex], other = b.segments[b.segIndex];
      if (!leg || !other || leg.holeIndex !== other.holeIndex || leg.holeId !== other.holeId) continue;
      const gap = Math.hypot(left.x - right.x, left.y - right.y);
      if (gap < .42 || gap > 2.8 || left.dirX * right.dirX + left.dirY * right.dirY < .45) continue;
      const transfer = left.greenExit?.phase === "leaving" && right.greenExit?.phase === "leaving";
      if ((left.greenExit || right.greenExit) && (!transfer || right.greenExit?.partnerId !== a.id)) continue;
      left.walkPartnerId = b.id;
      right.walkPartnerId = a.id;
      if (!transfer) {
        if (leg.holeIndex < 0 || leg.holeIndex % 3 !== 0) continue;
        const drive = (g: Golfer) => g.lastMotionSegmentIndex != null &&
          g.segments[g.lastMotionSegmentIndex]?.motion?.identity.shotNumber === 1 &&
          g.segments[g.lastMotionSegmentIndex]?.holeIndex === leg.holeIndex;
        if (!drive(a) || !drive(b)) continue;
      }
      const t = Math.min(left.greenExit?.departureTiles ?? walked(a), right.greenExit?.departureTiles ?? walked(b))
        - (transfer ? 1 : 7);
      if (t < 0 || t >= 4.8) continue;
      left.courseRemark = right.courseRemark = undefined;
      if (t >= 2 && t < 2.5) continue;
      const reply = t >= 2.5;
      const speaker = (a.id + leg.holeIndex) % 2 === Number(reply) ? left : right;
      const tired = Math.max(left.gait?.fatigue ?? 0, right.gait?.fatigue ?? 0) > .55;
      speaker.courseRemark = transfer && leg.holeIndex < 0 ? (reply ? "rematch" : "againSoon") :
        tired ? (reply ? "sit" : "bench") :
        transfer ? (reply ? "honors" : "nextTee") :
        leg.holeIndex % 2 ? (reply ? "keepUp" : "race") : (reply ? "findOut" : "roll");
      speaker.walkTalk = true;
    }
  }
}
