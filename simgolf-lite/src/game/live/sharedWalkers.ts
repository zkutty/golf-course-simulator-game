import { smooth, distance as separation } from "./companyGeometry";
import type { Course } from "../models/types";
import type { Golfer, GolferRenderData } from "./types";
import { companyGround, companyPath } from "./companyGround";
import { bridgeLaneRoom, companyWalkRun, sampleCompanyWalker, sharesCompanyWalk, companyWalkDeparture, needsCompanyQueue } from "./pathCompany";
import { cupTurnBlend, cupReturnTime, cupReturnBlend, cupApproach, cupApproachBlend, cupWaitingSlot, stagedCupPutt } from "./cupSpacing";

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
    members.sort((a, b) => golfers[a].id - golfers[b].id);
    const parties = new Map<string, number[]>();
    const nearbyWalkers: number[] = [];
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
        nearbyWalkers.push(i);
        continue;
      }
      // Different ball endpoints can split one walking party into exact-route
      // subsets. Reserve their booked side across those subsets; otherwise a
      // middle walker changes sides when only one partner shares the bend.
      // Transfers retain departure order, including partners finishing early.
      const slots = companions.length < members.length && g.segments[g.segIndex].holeIndex >= 0
        ? members : companions;
      const sample = sampleCompanyWalker(course, g, slots.indexOf(i), slots.length);
      if (!sample) continue;
      r.x = sample.point.x; r.y = sample.point.y;
      r.dirX = sample.direction.x; r.dirY = sample.direction.y;
    }
    spreadFairwayLanes(course, golfers, display, nearbyWalkers);
  }
}

// Separate open fairway lanes in both isometric projections. The routed
// queues already reserve their own spacing through corners and hazards.
// Decide from the walking side, never the current camera or render order.
function spreadFairwayLanes(course: Course, players: readonly Golfer[], rows: GolferRenderData[], members: number[]) {
  if (members.length < 2) return;
  const turf = (p: { x: number; y: number }) => {
    const tile = course.tiles[Math.round(p.y) * course.width + Math.round(p.x)];
    return tile === "fairway" || tile === "rough";
  };
  const walkers = members.flatMap(i => {
    const g = players[i], r = rows[i], leg = g.segments[g.segIndex];
    if (leg?.kind !== "walk" || leg.holeIndex < 0 || r.shot || g.detour || g.vendorOffer
      || r.heldForGroup || r.shortWalk || !turf(g.pos) || !turf(r)) return [];
    const span = Math.hypot(leg.to.x - leg.from.x, leg.to.y - leg.from.y);
    const departure = smooth((span * r.segT - .15) / 2.6);
    const remaining = span * (1 - r.segT);
    const arrival = smooth((remaining - .15) / (g.segIndex > 0 && span > 4 ? 1.75 : 2.6));
    const weight = Math.min(departure, arrival) * bridgeLaneRoom(course, g.pos);
    return weight ? [{ row: r, hole: leg.holeIndex, weight, origin: g.pos, x: r.x, y: r.y }] : [];
  }).sort((a, b) => a.row.id - b.row.id);
  if (walkers.length < 2) return;
  // Let the middle walker of a three-ball make space on both sides.
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i < walkers.length; i++) {
    const a = walkers[i], left = a.row;
    for (let j = i + 1; j < walkers.length; j++) {
      const b = walkers[j], right = b.row;
      if (a.hole !== b.hole) continue;
      const alignment = left.dirX * right.dirX + left.dirY * right.dirY;
      const dx = right.x - left.x, dy = right.y - left.y;
      const across = dy * left.dirX - dx * left.dirY;
      const along = dx * left.dirX + dy * left.dirY;
      const strength = Math.min(a.weight, b.weight) * smooth((alignment - .83) / .15)
        * smooth((Math.abs(across) - .08) / .32) * smooth((1.65 - Math.abs(along)) / .8);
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
        const room = diagonal ? smooth(Math.abs(along) / .24) : smooth(Math.abs(side) / .65);
        const shift = order * (.735 - gap) * .25 * strength * room;
        a.x -= shift; a.y -= sign * shift;
        b.x += shift; b.y += sign * shift;
      }
    }
  }
  for (const { row, origin, x, y } of walkers) {
    const dx = x - row.x, dy = y - row.y, distance = Math.hypot(dx, dy);
    if (distance < .001) continue;
    const scale = Math.min(1, .52 / distance);
    let room = scale;
    // Ease back into the lane as the booked feet leave a bank or deep rough.
    // The displayed feet can be on clear turf before the walk clears it.
    const stride = 1.2;
    for (const sign of [-1, 1]) {
      const clear = (reach: number) => companyPath(course, origin, {
        x: origin.x + sign * reach * row.dirX, y: origin.y + sign * reach * row.dirY,
      });
      if (clear(stride)) continue;
      let low = 0, high = stride;
      for (let step = 0; step < 5; step++) {
        const mid = (low + high) / 2;
        if (clear(mid)) low = mid;
        else high = mid;
      }
      room = Math.min(room, scale * smooth(low / stride));
    }
    // The adjusted lane needs clearance ahead and behind as well.
    for (const along of [0, -.4, .4, -.8, .8, -1.2, 1.2]) {
      const base = { x: row.x + along * row.dirX, y: row.y + along * row.dirY };
      const fits = (t: number) => {
        const target = { x: base.x + dx * t, y: base.y + dy * t };
        return turf(base) && turf(target) && companyPath(course, base, target);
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
  const length = separation(s.to, s.from);
  if (length < 2) return;
  const ease = (d: number, width = 1.35) => smooth(d / width);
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
      const length = separation(incoming.to, incoming.from) || 1;
      dx = (incoming.to.x - incoming.from.x) / length; dy = (incoming.to.y - incoming.from.y) / length;
    }
    // Partners taking a diagonal fork are still beside us. Fade their
    // influence across the turn instead of dropping the whole lane at once.
    const follow = ease(r.dirX * dx + r.dirY * dy - .4, .4);
    if (!follow) continue;
    proximity = Math.max(proximity, follow * ease(2.2 - separation(peer.pos, g.pos)));
  }
  const edge = g.segIndex === 0 ? 1 - r.segT : Math.min(r.segT, 1 - r.segT);
  const approach = r.segT >= .5 && g.segments[g.segIndex + 1]?.kind === "pause"
    && g.segments[g.segIndex + 2]?.motion?.identity.shotNumber !== 1;
  const scale = proximity * ease(length * edge, approach && length >= 3 ? 1.19 : 1.35);
  if (!scale) return;
  const rank = members.indexOf(i);
  const lateral = (rank - (members.length - 1) / 2) * .92, stagger = rank % 2 === 0 ? -.12 : .12;
  const dx = (r.dirX * stagger - r.dirY * lateral) * scale;
  const dy = (r.dirY * stagger + r.dirX * lateral) * scale;
  // A full outside lane can open or close in one tick beside a hazard.
  // Check a stride ahead and behind along the whole approach. Otherwise
  // the outside walker snaps back when their lane reaches the next tree.
  const green = course.holes[s.holeIndex]?.green;
  let room = 1;
  if (Math.abs(lateral) > 1 && green) {
    for (const step of [-.4, .4]) {
      const p = { x: g.pos.x + r.dirX * step, y: g.pos.y + r.dirY * step };
      if (!companyGround(course, p, true)) room = .5;
      else if (!companyPath(course, p, { x: p.x + dx, y: p.y + dy }, true)) room = Math.min(room, .7);
    }
  }
  for (const span of room > .6 ? [room, .6, .3] : [room, .3]) {
    // Retain stride separation as the outside lane folds beside its partner.
    const fold = stagger * (1 - span) * 4.25 * scale;
    const point = { x: g.pos.x + dx * span + r.dirX * fold, y: g.pos.y + dy * span + r.dirY * fold };
    if (companyPath(course, g.pos, point, true)) {
      // Keep alternate strides apart when a side lane folds. Retain the
      // booked footprint at hazards and ease the extra stride at both ends.
      // Preserve the gentle first stride, then open enough room for partners
      // who draw level before the full six-tile approach has unfolded.
      const edgeDistance = length * edge;
      // Keep the tee's backward stagger compact on straight releases, then
      // join the established mid-walk stride after the clearing fan fades.
      const straight = green?.x === s.from.x || green?.y === s.from.y;
      const release = straight ? 1 - 1.5 * smooth((5 - length * r.segT) / 1.5) : 1;
      // Diagonal lanes project onto the short screen axis. Add a little
      // stride room once the compact tee release has cleared, retaining the
      // same booked side and the existing fade at arrivals and hazards.
      const diagonal = 2 * Math.abs(r.dirX * r.dirY);
      const stride = .38 + .22 * diagonal * smooth((edgeDistance - 4) / 2);
      const lead = (rank % 2 === 0 ? -stride : stride) * release * smooth((room - .5) / .2)
        * span * scale * ease(edgeDistance + 3 * smooth((edgeDistance - 1.5) / 2.5), 6);
      const spaced = { x: point.x + r.dirX * lead, y: point.y + r.dirY * lead };
      if (companyPath(course, g.pos, spaced, true)) { r.x = spaced.x; r.y = spaced.y; }
      else { r.x = point.x; r.y = point.y; }
      break;
    }
    // A bunker behind the walker can block the stagger while leaving the
    // side step clear. Keep that width before trying a tighter lane.
    const narrow = { x: g.pos.x + dx * span, y: g.pos.y + dy * span };
    if (fold && companyPath(course, g.pos, narrow, true)) { r.x = narrow.x; r.y = narrow.y; break; }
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
    if (incoming && wait?.kind === "walk" && wait.dur < .6 && stagedCupPutt(g, index + 1)) {
      const slot = cupWaitingSlot(golfers, g, course, index + 1);
      if (slot?.lead) {
        const leg = g.segments[g.segIndex];
        const weight = slot.lead * cupTurnBlend(leg.dur - g.segElapsed);
        const to = { x: r.x + (slot.x - r.x) * weight, y: r.y + (slot.y - r.y) * weight };
        if (weight > 0 && companyPath(course, g.pos, to, true)) {
          r.x = to.x; r.y = to.y; r.steppingAside = true;
        }
      }
      continue;
    }
    if (!putt || !incoming && r.segKind !== "pause") continue;
    const point = cupWaitingSlot(golfers, g, course, index);
    if (!point) continue;
    const approach = g.segments[index - 1];
    if (incoming && point.afterArrival) continue;
    if (point.bookedJoin) {
      // Start where the booked walk ended, then retrace that safe extra
      // trip before taking precisely the original short gap to address.
      const join = point.bookedJoin, remaining = wait.dur - g.segElapsed;
      const tail = Math.min(.12, wait.dur / 4);
      const step = Math.min(Math.max(.24, separation(point, join) * .14), (wait.dur - tail) / 2);
      let from = join, to = point, t = Math.min(1, g.segElapsed / step);
      if (remaining < tail) { from = join; to = g.pos; t = 1 - remaining / tail; }
      else if (remaining < tail + step) { from = point; to = join; t = 1 - (remaining - tail) / step; }
      const amount = smooth(Math.max(0, Math.min(1, t)));
      r.x = from.x + (to.x - from.x) * amount;
      r.y = from.y + (to.y - from.y) * amount;
      r.steppingAside = t > 0 && t < 1;
      if (r.steppingAside) { r.dirX = to.x - from.x; r.dirY = to.y - from.y; }
      continue;
    }
    const lead = point.lead ?? 0;
    const arrived = approach?.kind === "walk" && !point.afterArrival;
    // Give a longer detour more of the staged wait while reserving enough
    // time to return for address. Only take a direct walk over clear turf.
    const carry = arrived ? Math.min(wait.dur + approach.dur - .21,
      Math.max(.24, separation(point, approach.from) * .1)) : 0;
    const spill = arrived && carry > approach.dur && companyPath(course, approach.from, point, true)
      ? carry - approach.dur : 0;
    if (spill && (incoming || g.segElapsed < spill)) {
      const t = (g.segElapsed + (incoming ? 0 : approach.dur)) / carry;
      r.dirX = point.x - approach.from.x; r.dirY = point.y - approach.from.y;
      // The booked retrieval already has a walking stride. Keep its first
      // pace, then settle at the shoulder without lingering beside the putter.
      const stride = lead + (1 - lead) * t * (1.5 - .5 * t * t);
      r.x = approach.from.x + r.dirX * stride;
      r.y = approach.from.y + r.dirY * stride;
      r.steppingAside = true;
      continue;
    }
    if (incoming) {
      const segment = g.segments[g.segIndex];
      const curve = cupApproach(segment, point, r.segT);
      const blend = cupApproachBlend(segment, r.segT);
      // A wide lane can clip a tree even when the reserved approach is
      // clear. Fold in small steps so a tree cannot close half a lane at once.
      const target = { ...curve };
      const width = [1, .875, .75, .625, .5, .375, .25, .125, 0].find(scale => {
        target.x = curve.x + (r.x - g.pos.x) * (1 - blend) * scale;
        target.y = curve.y + (r.y - g.pos.y) * (1 - blend) * scale;
        // The planner validates the full-length curve itself. The cross-cut
        // from the booked route can still cross rough the curve goes around.
        return !scale && segment.dur >= .24 ? companyGround(course, target, true)
          : companyPath(course, g.pos, target, true);
      });
      if (width === undefined) continue;
      if (blend > 0) {
        const nextT = Math.min(1, r.segT + .001), dt = nextT - r.segT;
        const dx = segment.to.x - segment.from.x, dy = segment.to.y - segment.from.y;
        const along = Math.hypot(dx, dy), retain = (1 - cupApproachBlend(segment, nextT)) * width;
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
    if (separation(putt.from, g.pos) > .01
      || !companyPath(course, g.pos, point, true)) continue;
    // Shorter returns need less lead time. Leave the slot gently while the
    // last ball rolls, keeping a local return moving until its address.
    const remaining = wait.dur - g.segElapsed;
    const distance = separation(point, g.pos);
    const step = arrived ? Math.min(wait.dur - spill, cupReturnTime(distance))
      : Math.min(point.afterArrival ? Math.max(.24, distance * .14) : .24, wait.dur / 2);
    const t = Math.max(0, Math.min(1, arrived ? 1 : g.segElapsed / step, remaining / step));
    const amount = arrived ? cupReturnBlend(t, distance) : t * t * (3 - 2 * t), dir = remaining < step ? -1 : 1;
    r.x += (point.x - g.pos.x) * amount;
    r.y += (point.y - g.pos.y) * amount;
    r.steppingAside = t > 0 && t < 1;
    if (r.steppingAside) {
      r.dirX = dir * (point.x - g.pos.x);
      r.dirY = dir * (point.y - g.pos.y);
    }
  }
}
