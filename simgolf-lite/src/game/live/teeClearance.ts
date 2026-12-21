import { pointToSegmentDistance } from "../geometry/componentRings";
import type { Golfer, TeeGroupState } from "./types";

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
// Normally overlap only the final minute. The last tee has no downstream queue.
function leavingWithin(g: Golfer, hole: number, minutes: number): boolean {
  let remaining = -g.segElapsed;
  for (let i = g.segIndex; i < g.segments.length; i++) {
    const leg = g.segments[i];
    if (leg.holeIndex !== hole) break;
    remaining += leg.dur;
    if (remaining > minutes) return false;
  }
  return true;
}

// A transfer can contain several path legs. Only credit time until the
// first partner reaches the tee, never the address or a service stop.
function walkRemaining(g: Golfer, hole: number): number {
  let minutes = -g.segElapsed;
  for (let i = g.segIndex; i < g.segments.length; i++) {
    const leg = g.segments[i];
    if (leg.holeIndex !== hole || leg.kind !== "walk" || leg.concession) break;
    minutes += leg.dur;
  }
  return minutes;
}

function walkReach(g: Golfer, minutes: number): number {
  let distance = 0;
  for (let i = g.segIndex; i < g.segments.length && minutes > 0; i++) {
    const leg = g.segments[i];
    const available = leg.dur - (i === g.segIndex ? g.segElapsed : 0);
    if (leg.kind === "walk" && leg.dur > 0) {
      distance += Math.hypot(leg.to.x - leg.from.x, leg.to.y - leg.from.y) * Math.min(available, minutes) / leg.dur;
    }
    minutes -= available;
  }
  return distance;
}

type Turn = NonNullable<ReturnType<typeof nextTurn>>;
function driveEnd(t: Turn): number {
  return t.untilContact + t.g.segments[t.addressIndex + 1].dur;
}

// Only use extra time on 17 when there is room to finish. On 18 the
// preceding group must be beyond every drive before first contact, then
// off the green with a minute to clear before the last drive lands.
// This is a conservative schedule check. Live shot clearance still runs.
function roomOnEighteen(following: Golfer[], preceding: Golfer[], yardsPerTile: number, dt: number): boolean {
  const drives: Turn[] = [];
  for (const g of following) {
    const t = nextTurn(g, 17);
    if (t?.motion.identity.shotNumber === 1) drives.push(t);
    else if (g.currentHole !== 17) return false;
  }
  if (!drives.length) return false;
  // A hold can begin as soon as the last partner joins the tee, even
  // when the first drive is still several minutes away.
  const assembled = Math.max(...drives.map(t => t.untilTee));
  const checkFrom = Math.min(assembled, ...drives.map(t => t.untilContact)) - dt;
  const clearBy = Math.max(...drives.map(driveEnd)) - 1 - dt;
  const lanes = drives.map(({ motion: { from, landing, physicalRest } }) => {
    const tee = from.point;
    const reach = Math.max(Math.hypot(landing.point.x - tee.x, landing.point.y - tee.y),
      Math.hypot(physicalRest.point.x - tee.x, physicalRest.point.y - tee.y));
    return { tee, radius: reach + DRIVE_MARGIN_YARDS / yardsPerTile };
  });
  let lastExit = 0;
  for (const g of preceding) {
    if (g.scoredHoles >= 18) continue;
    let time = -g.segElapsed, onLast = false;
    for (let i = g.segIndex; i < g.segments.length; i++) {
      const leg = g.segments[i];
      if (leg.holeIndex < 0) break;
      time += leg.dur;
      if (leg.concession || time > clearBy) return false;
      if (leg.holeIndex !== 17) continue;
      onLast = true;
      if (time > checkFrom && lanes.some(({ tee, radius }) =>
        pointToSegmentDistance(tee, leg.from, leg.to) <= radius)) return false;
    }
    if (!onLast) return false;
    lastExit = Math.max(lastExit, time);
  }
  // During the final minute of green clearance a returning golfer
  // can cross the lane. Avoid moving a tee arrival into that window.
  return assembled < lastExit || assembled >= lastExit + 1;
}

/** Reserve split parties' tee slots and decide whether to release the
 * group. Approaches and unknown plans still use the ordinary hole gate. */
export function resolveTeeClearance(
  current: Golfer[], ahead: Golfer[], hole: number, yardsPerTile: number, dt: number, group: TeeGroupState, twoAhead?: Golfer[],
): boolean {
  const turns = current.map(g => nextTurn(g, hole)).filter(t => t !== undefined);
  if (turns.length !== current.length) return false;
  // Even a replanned party must stop before a non-tee stroke. A long
  // step can otherwise consume the walk and the setup in one tick.
  if (turns.some(t => t.motion.identity.shotNumber !== 1 && t.untilContact <= dt)) return false;
  const drives = turns.filter(t => t.motion.identity.shotNumber === 1);
  if (!drives.length) return turns.every(({ g, motion }) =>
    motion.identity.shotNumber === 2 && g.segments[g.segIndex].kind === "walk");

  const occupied = drives.some(turn => {
    const { from, landing, physicalRest } = turn.motion;
    return ahead.some(g => {
      const distance = Math.min(
        pointToSegmentDistance(g.pos, from.point, landing.point),
        pointToSegmentDistance(g.pos, landing.point, physicalRest.point),
      ) * yardsPerTile;
      if (distance <= DRIVE_MARGIN_YARDS) return true;
      // Recheck at contact on nines. The party ahead can walk into the
      // lane during carry or rollout, even across several short path legs.
      if (turn.g.holePar.length !== 9) return false;
      // A walker crossing the final lane can immediately stop a party
      // that just resumed. Check a minute ahead before restarting it.
      const horizon = turn.untilContact <= dt ? driveEnd(turn)
        : hole === 8 && group.blocked ? Math.min(1, driveEnd(turn)) : 0;
      return horizon > 0 && distance <= DRIVE_MARGIN_YARDS + walkReach(g, horizon) * yardsPerTile;
    });
  });
  if (!occupied && (hole === current[0].holePar.length - 1 || ahead.every(g => leavingWithin(g, hole, 1)))) return true;

  // On 17 the first drive must land within the normal one-minute
  // overlap. A third group can still delay the players ahead on 18.
  if (!occupied && hole === 16 && drives.length === current.length && current.every(g => g.currentHole === hole)) {
    const clearBy = Math.min(...drives.map(driveEnd)) + 1;
    if (ahead.every(g => g.currentHole === 17 || (g.lastMotionSegmentIndex != null
      && g.segments[g.lastMotionSegmentIndex]?.holeIndex === hole && leavingWithin(g, hole, clearBy)))
      && roomOnEighteen(current, ahead, yardsPerTile, dt)
      && (!twoAhead?.length || roomOnEighteen(ahead, twoAhead, yardsPerTile, dt))) return true;
  }

  // Only relieve a queue that formed before the first drive ahead.
  // Advancing every transfer compresses the field at the closing holes.
  if (hole < 17 && drives.length === current.length && current.every(g => g.currentHole === hole)) {
    if (group.queuedTeeIndex !== hole && ahead.every(g => g.currentHole === hole
      && nextTurn(g, hole)?.motion.identity.shotNumber === 1)) group.queuedTeeIndex = hole;

    if (group.queuedTeeIndex === hole) {
      const walk = Math.min(...current.map(g => walkRemaining(g, hole)));
      // Distance alone could be an incoming player. Require a completed
      // stroke, a vacated tee and enough time to finish before arrival.
      // Permission ends with the walk. The ordinary lane gate owns contact.
      if (walk > 0 && drives.every(t => t.untilContact > dt) && ahead.every(g => g.currentHole > hole || (g.lastMotionSegmentIndex != null
        && g.segments[g.lastMotionSegmentIndex]?.holeIndex === hole && leavingWithin(g, hole, walk + 1e-8)
        && drives.every(({ motion: { from } }) =>
          Math.hypot(g.pos.x - from.point.x, g.pos.y - from.point.y) * yardsPerTile > DRIVE_MARGIN_YARDS)))) return true;
    }
  }
  if (!occupied) return false;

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
