import { greenHand, type GreenAction } from "../greens/ballMarker";
import type { Course, Point } from "../models/types";
import type { Golfer, GolferRenderData } from "./types";
import { companyPath } from "./companyGround";
import { stagedCupPutt } from "./cupSpacing";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const ease = (u: number) => { const t = Math.max(0, Math.min(1, u)); return t * t * (3 - 2 * t); };

function cupArrival(g: Golfer) {
  const stop = g.segments[g.segIndex];
  const i = g.lastMotionSegmentIndex;
  if (stop?.greenTask !== "collect" || i == null || i >= g.segIndex) return;
  const shot = g.segments[i], motion = shot?.motion;
  if (shot.kind !== "flight" || shot.holeIndex !== stop.holeIndex || !motion || motion.reliefPosition ||
      motion.events.at(-1)?.kind !== "hole_out" || distance(stop.from, motion.physicalRest.point) > .01) return;
  return { target: stop.from, time: g.segElapsed, duration: stop.dur, approach: shot.from };
}

/** Project into the current walker/standby slot only. No new itinerary,
 * clock, score or remembered gesture is needed when resuming a round. */
export function applyGreenHands(golfers: readonly Golfer[], rows: GolferRenderData[], course?: Course) {
  for (const [index, g] of golfers.entries()) {
    const r = rows[index];
    r.greenAction = undefined;
    if (!course || g.finished || r.shot || r.detour || r.vendorOffer || r.heldForGroup || r.bridgeWaiting ||
        r.teeCompany || r.greenExit?.phase === "waiting" || (r.mobilityTravelMode ?? r.mobilityUnitMode) === "riding_cart") continue;
    const arrival = cupArrival(g);
    let kind: GreenAction["kind"] = "pickup";
    let window = arrival;
    const wait = g.segments[g.segIndex];
    const putt = wait?.greenTask === "mark" && stagedCupPutt(g, g.segIndex);
    if (putt && !r.ballMotion?.active && r.ballMotion?.groundRestTerrain === "green") r.ballMarked = true;
    if (!window && putt && r.ballMarked && r.ballX != null && r.ballY != null) {
      const duration = Math.min(.82, wait.dur * .4);
      const remaining = wait.dur - g.segElapsed;
      kind = g.segElapsed < wait.dur / 2 ? "mark" : "replace";
      r.ballMarked = g.segElapsed >= duration / 2 && remaining > duration / 2;
      window = { target: { x: r.ballX, y: r.ballY }, approach: { x: 2 * r.ballX - putt.to.x, y: 2 * r.ballY - putt.to.y },
        time: kind === "mark" ? g.segElapsed : duration - remaining, duration };
    }
    if (!window || window.time < 0 || window.time > window.duration) continue;
    const { target, approach } = window;
    const t = window.time / window.duration;
    const length = distance(approach, target);
    const foot = length > .001 ? { x: target.x + (approach.x - target.x) * .3 / length,
      y: target.y + (approach.y - target.y) * .3 / length } : { x: target.x - .3, y: target.y };
    if (distance(r, target) > 2.4 || !companyPath(course, r, foot, true) || !companyPath(course, foot, target, true)) continue;
    const weight = ease(t / .23) * ease((1 - t) / .24);
    r.x += (foot.x - r.x) * weight;
    r.y += (foot.y - r.y) * weight;
    r.dirX = target.x - r.x; r.dirY = target.y - r.y;
    if (distance(r, target) > .48) continue;
    r.greenAction = { kind, target, progress: t };
    if (kind !== "pickup") r.ballMarked = greenHand(r.greenAction).marked;
  }
}
