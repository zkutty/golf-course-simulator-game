import { pointToSegmentDistance } from "../geometry/componentRings";
import type { Golfer } from "./types";

// Allow room for movement and shot shape around both carry and rollout.
// This is a pacing margin, not a collision test.
const DRIVE_MARGIN_YARDS = 35;

function nextTurn(g: Golfer, hole: number) {
  let remaining = -g.segElapsed, untilTee = 0;
  for (let i = g.segIndex; i < g.segments.length; i++) {
    const leg = g.segments[i];
    if (leg.holeIndex === hole && leg.kind === "flight") {
      const address = g.segments[i - 1];
      if (!leg.motion || i === g.segIndex || address.kind !== "pause" || address.concession) return;
      return { g, untilTee, untilContact: remaining, addressIndex: i - 1, motion: leg.motion };
    }
    remaining += leg.dur;
    if (leg.holeIndex !== hole) untilTee = remaining;
  }
}

// A clear lane far in advance can just move the queue to the next tee.
// On through holes overlap at most the last minute of the prior party's
// scheduled play. The closing hole has no downstream tee to congest.
function leavingSoon(g: Golfer, hole: number): boolean {
  let remaining = -g.segElapsed;
  for (let i = g.segIndex; i < g.segments.length; i++) {
    const leg = g.segments[i];
    if (leg.holeIndex !== hole) break;
    remaining += leg.dur;
    if (remaining > 1) return false;
  }
  return true;
}

/** Reserve split parties' tee slots and decide whether to release the
 * group. Approaches and unknown plans still use the ordinary hole gate. */
export function resolveTeeClearance(
  current: Golfer[], ahead: Golfer[], hole: number, yardsPerTile: number, dt: number,
): boolean {
  const turns = current.map(g => nextTurn(g, hole)).filter(t => t !== undefined);
  if (turns.length !== current.length) return false;
  // Even a replanned party must stop before a non-tee stroke. A long
  // step can otherwise consume the walk and the setup in one tick.
  if (turns.some(t => t.motion.identity.shotNumber !== 1 && t.untilContact <= dt)) return false;
  const drives = turns.filter(t => t.motion.identity.shotNumber === 1);
  if (!drives.length) return turns.every(({ g, motion }) =>
    motion.identity.shotNumber === 2 && g.segments[g.segIndex].kind === "walk");

  const occupied = drives.some(({ motion: { from, landing, physicalRest } }) =>
    ahead.some(({ pos }) => Math.min(
      pointToSegmentDistance(pos, from.point, landing.point),
      pointToSegmentDistance(pos, landing.point, physicalRest.point),
    ) * yardsPerTile <= DRIVE_MARGIN_YARDS));
  if (!occupied) return hole === 17 || ahead.every(g => leavingSoon(g, hole));

  // The party hold starts when the last partner leaves the prior hole.
  // Reserve only the missing gap so tee slots stay in sync without
  // stopping a partner's putt. Remaining time includes any earlier reserve.
  const regroup = Math.max(...turns.map(t => t.untilTee));
  // Recheck on arrival. A golfer can cross the lane and
  // be long gone by the time the following party actually reaches the tee.
  const ready = drives.some(t => t.g.segIndex === t.addressIndex || t.untilContact <= dt);
  if (ready && regroup > 0 && drives.length === current.length) {
    const delay = regroup + dt - Math.min(...drives.map(t => t.untilContact));
    if (delay > 1e-8) {
      for (const { g, addressIndex } of drives) {
        const segments = g.segments.slice();
        const pause = segments[addressIndex];
        segments[addressIndex] = { ...pause, dur: pause.dur + delay };
        g.segments = segments;
      }
    }
  }
  return false;
}
