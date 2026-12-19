import type { Course } from "../models/types";
import type { Golfer, GolferRenderData } from "./types";
import { companyGround, companyPath } from "./companyGround";
import { bridgeLaneRoom, companyWalkRun, sampleCompanyWalker, sharesCompanyWalk, companyWalkDeparture, needsCompanyQueue } from "./pathCompany";
import { cupApproach, cupApproachBlend, cupWaitingSlot, stagedCupPutt } from "./cupSpacing";

/** Keep a party's booked order across the whole walk, including real turns.
 * Positions here are presentation only; shots and the itinerary keep their clock. */
export function separateSharedWalkers(
  golfers: readonly Golfer[], display: GolferRenderData[], course?: Course,
): void {
  if (!course || golfers.length < 2) return;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < golfers.length; i++) {
    const g = golfers[i], r = display[i];
    if (!r || !g.groupId || g.finished || (r.mobilityTravelMode ?? r.mobilityUnitMode) === "riding_cart") continue;
    const key = `${g.courseId}:${g.groupId}`;
    const members = groups.get(key);
    if (members) members.push(i);
    else groups.set(key, [i]);
  }
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const parties = new Map<string, number[]>();
    for (const i of members) {
      const g = golfers[i], r = display[i], run = companyWalkRun(g);
      if (!run) continue;
      let companions = parties.get(run.key);
      if (!companions) {
        // Earlier departures lead on narrow decks. Include partners who have
        // not joined yet or already arrived, so a handoff cannot change lanes.
        companions = members.filter(j => sharesCompanyWalk(golfers[j], run.key));
        companions.sort((a, b) => companyWalkDeparture(golfers[a], run.key) - companyWalkDeparture(golfers[b], run.key)
          || golfers[a].id - golfers[b].id);
        parties.set(run.key, companions);
      }
      if (companions.length < 2 || !needsCompanyQueue(course, g, companions.length)) {
        separateNearbyWalker(golfers, display, course, members, i);
        continue;
      }
      const sample = sampleCompanyWalker(course, g, companions.indexOf(i), companions.length);
      if (!sample) continue;
      r.x = sample.point.x; r.y = sample.point.y;
      r.dirX = sample.direction.x; r.dirY = sample.direction.y;
    }
    spreadFairwayLanes(course, golfers, display, members);
  }
}

const easeLane = (value: number) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

// Separate adjacent lanes in both isometric projections. Route queues and
// independently routed partners sometimes reserve the same screen space.
// Decide from the walking side, never the current camera or render order.
function spreadFairwayLanes(course: Course, players: readonly Golfer[], rows: GolferRenderData[], members: number[]) {
  const turf = (p: { x: number; y: number }) => {
    const tile = course.tiles[Math.round(p.y) * course.width + Math.round(p.x)];
    return tile === "fairway" || tile === "rough";
  };
  const walkers = members.flatMap(i => {
    const g = players[i], r = rows[i], leg = g.segments[g.segIndex];
    if (leg?.kind !== "walk" || leg.holeIndex < 0 || r.shot || g.detour || g.vendorOffer
      || r.heldForGroup || r.shortWalk || !turf(g.pos) || !turf(r)) return [];
    const span = Math.hypot(leg.to.x - leg.from.x, leg.to.y - leg.from.y);
    const departure = easeLane((span * r.segT - .15) / 2.6);
    const remaining = span * (1 - r.segT);
    const arrival = easeLane((remaining - .15) / (g.segIndex > 0 && span > 4 ? 1.75 : 2.6));
    const weight = Math.min(departure, arrival) * bridgeLaneRoom(course, g.pos);
    return weight ? [{ row: r, hole: leg.holeIndex, weight, x: r.x, y: r.y }] : [];
  }).sort((a, b) => a.row.id - b.row.id);
  if (walkers.length < 2) return;
  // Two sweeps allow the middle walker of a three-ball to make space on
  // both sides. Ease back into the booked lane before corners and address.
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < walkers.length; i++) {
    const a = walkers[i], left = a.row;
    for (let j = i + 1; j < walkers.length; j++) {
      const b = walkers[j], right = b.row;
      if (a.hole !== b.hole) continue;
      const alignment = left.dirX * right.dirX + left.dirY * right.dirY;
      const dx = right.x - left.x, dy = right.y - left.y;
      const across = dy * left.dirX - dx * left.dirY;
      const along = dx * left.dirX + dy * left.dirY;
      const strength = Math.min(a.weight, b.weight) * easeLane((alignment - .83) / .15)
        * easeLane((Math.abs(across) - .08) / .32) * easeLane((1.65 - Math.abs(along)) / .8);
      if (!strength) continue;
      for (const sign of [-1, 1]) {
        const side = (sign * left.dirX - left.dirY) * Math.sign(across);
        // On a diagonal, side-by-side lanes project onto one line.
        // Preserve the existing lead instead of swapping walkers as
        // they overtake. Fade through a tie to avoid snapping forward.
        const diagonal = Math.abs(side) < .001;
        const order = diagonal ? Math.sign(dx + sign * dy) : Math.sign(side);
        const gap = order * (b.x - a.x + sign * (b.y - a.y));
        if (gap >= .735) continue;
        const room = diagonal ? easeLane(Math.abs(along) / .24) : easeLane(Math.abs(side) / .65);
        const shift = order * (.735 - gap) * .25 * strength * room;
        a.x -= shift; a.y -= sign * shift;
        b.x += shift; b.y += sign * shift;
      }
    }
  }
  for (const { row, x, y } of walkers) {
    const dx = x - row.x, dy = y - row.y, distance = Math.hypot(dx, dy);
    if (distance < .001) continue;
    const scale = Math.min(1, .52 / distance);
    // Look ahead and behind so a bank narrows the lane gradually in both
    // directions, even when a frame advances across a tile boundary.
    let room = scale;
    for (const along of [0, -.4, .4, -.8, .8, -1.2, 1.2]) {
      const base = { x: row.x + along * row.dirX, y: row.y + along * row.dirY };
      const fits = (t: number) => {
        const target = { x: base.x + dx * t, y: base.y + dy * t };
        return turf(target) && companyPath(course, base, target);
      };
      if (fits(scale)) continue;
      let low = 0, high = scale;
      for (let step = 0; step < 5; step++) {
        const mid = (low + high) / 2;
        if (fits(mid)) low = mid;
        else high = mid;
      }
      room = Math.min(room, low + (scale - low) * Math.abs(along) / 1.6);
    }
    const point = { x: row.x + dx * room, y: row.y + dy * room };
    if (turf(point) && companyPath(course, row, point)) { row.x = point.x; row.y = point.y; }
  }
}

// Individual shot endpoints can produce slightly different routes through the
// same open fairway. Preserve the established proximity lanes for those walks.
function separateNearbyWalker(golfers: readonly Golfer[], display: GolferRenderData[], course: Course, members: number[], i: number) {
  const g = golfers[i], r = display[i], s = g.segments[g.segIndex];
  if (s?.kind !== "walk" || s.holeIndex < 0 || !companyGround(course, g.pos, true)) return;
  const length = Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y);
  if (length < 2) return;
  const ease = (d: number, width = 1.35) => { const t = Math.max(0, Math.min(1, d / width)); return t * t * (3 - 2 * t); };
  let proximity = 0;
  for (const j of members) {
    const peer = golfers[j], other = display[j];
    if (i === j || peer.currentHole !== g.currentHole) continue;
    let dx = other.dirX, dy = other.dirY;
    if (other.segKind !== "walk") {
      // A partner arriving at the shared ball must not erase the follower's
      // lane in one frame. Keep their incoming heading during address.
      let previous = peer.segIndex - 1;
      while (previous >= 0 && peer.segments[previous].kind !== "walk") previous--;
      const incoming = peer.segments[previous];
      if (!incoming || incoming.holeIndex !== s.holeIndex) continue;
      const length = Math.hypot(incoming.to.x - incoming.from.x, incoming.to.y - incoming.from.y) || 1;
      dx = (incoming.to.x - incoming.from.x) / length; dy = (incoming.to.y - incoming.from.y) / length;
    }
    // Partners taking a diagonal fork are still beside us. Fade their
    // influence across the turn instead of dropping the whole lane at once.
    const follow = ease(r.dirX * dx + r.dirY * dy - .4, .4);
    if (!follow) continue;
    proximity = Math.max(proximity, follow * ease(2.2 - Math.hypot(peer.pos.x - g.pos.x, peer.pos.y - g.pos.y)));
  }
  const edge = g.segIndex === 0 ? 1 - r.segT : Math.min(r.segT, 1 - r.segT);
  const approach = r.segT >= .5 && g.segments[g.segIndex + 1]?.kind === "pause"
    && g.segments[g.segIndex + 2]?.motion?.identity.shotNumber !== 1;
  const scale = proximity * ease(length * edge, approach && length >= 3 ? 1.19 : 1.35);
  if (!scale) return;
  const rank = [...members].sort((a, b) => golfers[a].id - golfers[b].id).indexOf(i);
  const lateral = (rank - (members.length - 1) / 2) * .92, stagger = rank % 2 === 0 ? -.12 : .12;
  const dx = (r.dirX * stagger - r.dirY * lateral) * scale;
  const dy = (r.dirY * stagger + r.dirX * lateral) * scale;
  // A full outside lane can open or close in one tick beside a hazard.
  // Check a stride in both directions before fanning out near the cup.
  const green = course.holes[s.holeIndex]?.green;
  let room = 1;
  if (Math.abs(lateral) > 1 && green && Math.hypot(g.pos.x - green.x, g.pos.y - green.y) < 3.5) {
    for (const step of [-.34, .34]) {
      const p = { x: g.pos.x + r.dirX * step, y: g.pos.y + r.dirY * step };
      if (!companyPath(course, p, { x: p.x + dx, y: p.y + dy }, true)) room = .7;
    }
  }
  for (const span of [room, .6, .3]) {
    const point = { x: g.pos.x + dx * span, y: g.pos.y + dy * span };
    if (companyPath(course, g.pos, point, true)) { r.x = point.x; r.y = point.y; break; }
  }
}

// Join the reserved waiting slot on the incoming walk. The real address and
// retained contact point remain authoritative after the staged wait.
export function spacePuttingPartners(
  golfers: readonly Golfer[], display: GolferRenderData[], course?: Course,
): void {
  for (let i = 0; i < golfers.length; i++) {
    const g = golfers[i], r = display[i];
    r.steppingAside = false;
    if (!course || !g.groupId || g.finished || r.shot || r.teeCompany
      || (r.mobilityTravelMode ?? r.mobilityUnitMode) === "riding_cart") continue;
    const incoming = r.segKind === "walk";
    const index = g.segIndex + Number(incoming), wait = g.segments[index], putt = stagedCupPutt(g, index);
    if (!putt || !incoming && r.segKind !== "pause") continue;
    const point = cupWaitingSlot(golfers, g, course, index);
    if (!point) continue;
    const approach = g.segments[index - 1];
    const arrived = approach?.kind === "walk";
    // Give a longer detour more of the staged wait while reserving enough
    // time to return for address. Only take a direct walk over clear turf.
    const carry = arrived ? Math.min(wait.dur + approach.dur - .21,
      Math.max(.24, Math.hypot(point.x - approach.from.x, point.y - approach.from.y) * .1)) : 0;
    const spill = arrived && carry > approach.dur && companyPath(course, approach.from, point, true)
      ? carry - approach.dur : 0;
    if (spill && (incoming || g.segElapsed < spill)) {
      const t = (g.segElapsed + (incoming ? 0 : approach.dur)) / carry;
      r.dirX = point.x - approach.from.x; r.dirY = point.y - approach.from.y;
      r.x = approach.from.x + r.dirX * t * t * (3 - 2 * t);
      r.y = approach.from.y + r.dirY * t * t * (3 - 2 * t);
      r.steppingAside = true;
      continue;
    }
    if (incoming) {
      const segment = g.segments[g.segIndex];
      const target = cupApproach(segment, point, r.segT);
      const blend = cupApproachBlend(segment, r.segT);
      target.x += (r.x - g.pos.x) * (1 - blend);
      target.y += (r.y - g.pos.y) * (1 - blend);
      if (!companyPath(course, g.pos, target, true)) continue;
      if (blend > 0) {
        const nextT = Math.min(1, r.segT + .001), dt = nextT - r.segT;
        const dx = segment.to.x - segment.from.x, dy = segment.to.y - segment.from.y;
        const along = Math.hypot(dx, dy), retain = 1 - cupApproachBlend(segment, nextT);
        const ahead = cupApproach(segment, point, nextT);
        // Carry the existing lane and its forward heading into the same blend.
        // Comparing the offset body with a centerline sample points sideways.
        ahead.x += (r.x - g.pos.x + (r.dirX * along - dx) * dt) * retain;
        ahead.y += (r.y - g.pos.y + (r.dirY * along - dy) * dt) * retain;
        const vx = dt ? ahead.x - target.x : dx, vy = dt ? ahead.y - target.y : dy;
        const length = Math.hypot(vx, vy) || 1;
        r.dirX = vx / length; r.dirY = vy / length;
      }
      r.x = target.x; r.y = target.y;
      r.steppingAside = true;
      continue;
    }
    if (Math.hypot(putt.from.x - g.pos.x, putt.from.y - g.pos.y) > .01
      || !companyPath(course, g.pos, point, true)) continue;
    // Shorter returns need less lead time. Leave the slot gently while the
    // last ball rolls and settle at the retained address with zero speed.
    const remaining = wait.dur - g.segElapsed;
    const step = arrived ? Math.min(wait.dur - spill, Math.max(.17, Math.hypot(point.x - g.pos.x, point.y - g.pos.y) * .13))
      : Math.min(.24, wait.dur / 2);
    const t = Math.max(0, Math.min(1, arrived ? 1 : g.segElapsed / step, remaining / step));
    const amount = arrived ? t * (2 - t - 2 * (1 - t) ** 6) : t * t * (3 - 2 * t), dir = remaining < step ? -1 : 1;
    r.x += (point.x - g.pos.x) * amount;
    r.y += (point.y - g.pos.y) * amount;
    r.steppingAside = t > 0 && t < 1;
    if (r.steppingAside) {
      r.dirX = dir * (point.x - g.pos.x);
      r.dirY = dir * (point.y - g.pos.y);
    }
  }
}
