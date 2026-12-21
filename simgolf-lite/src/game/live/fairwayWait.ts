import type { Course, Point } from "../models/types";
import type { Golfer, GolferRenderData, Segment } from "./types";
import { TILE_W, TILE_H } from "../render/iso";
import { GOLFER_DISPLAY_W, GOLFER_FRAME_H, GOLFER_FRAME_W } from "../render/golferSprites";
import { companyGround, companyPath } from "./companyGround";

interface Turn {
  player: number;
  stroke: Segment;
  wait?: Segment;
  arrived: number;
  address: number;
  clear: number;
  spot?: Point;
  departure?: Segment;
  handoff?: number;
  setup: number;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const ease = (v: number) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };

// Compare both isometric diagonals. A full body of vertical clearance also
// permits a pair to stand directly behind one another in one projection.
const height = GOLFER_DISPLAY_W * GOLFER_FRAME_H / GOLFER_FRAME_W;
function overlap(a: Point, b: Point) {
  const u = Math.abs(a.x - b.x + a.y - b.y), v = Math.abs(a.x - b.x - a.y + b.y);
  const area = (x: number, y: number) => Math.max(0, 1 - x * TILE_W / (2 * GOLFER_DISPLAY_W))
    * Math.max(0, 1 - y * TILE_H / (2 * height));
  return Math.max(area(u, v), area(v, u));
}

function spotFor(turn: Turn, peers: Turn[], course: Course) {
  const { from, to } = turn.stroke;
  const turf = (p: Point) => {
    const tile = course.tiles[Math.round(p.y) * course.width + Math.round(p.x)];
    return tile === "fairway" || tile === "rough";
  };
  if (!turf(from) || !companyGround(course, from)) return;
  // A passing partner who arrives just as address begins does not
  // justify an extra step out and back.
  const near = peers.filter(p => p.player !== turn.player
    && Math.min(turn.address, p.clear) - Math.max(turn.arrived, p.arrived) >= .18
    && distance(from, p.stroke.from) < 3.5);
  if (!near.length) return;
  const occupied = near.flatMap(p => p.spot ? [p.stroke.from, p.spot] : [p.stroke.from]);
  if (occupied.every(p => overlap(p, from) <= .12)) return;
  const back = Math.atan2(from.y - to.y, from.x - to.x);
  const side = turn.player % 2 ? 1 : -1;
  const angles = [2, -2, 3, -3, 1, -1, 4, -4, 0].map(offset => back + side * offset * Math.PI / 8);
  // Between close lies a narrow gap can run across the shot bearing.
  // Include both world axes so the group can also fit that gap.
  for (let i = 0; i < 8; i++) angles.push(i * Math.PI / 4);
  // Check the swing arc and the first few yards in front of each partner.
  const safe = (p: Point) => near.every(({ stroke }) => {
    const a = stroke.from, b = stroke.to, length = distance(a, b) || 1;
    const x = (b.x - a.x) / length, y = (b.y - a.y) / length;
    const along = Math.max(0, Math.min(length, 2, (p.x - a.x) * x + (p.y - a.y) * y));
    return Math.hypot(p.x - a.x - along * x, p.y - a.y - along * y) > .72;
  });
  // A bank or trunk can leave a narrow strip of playable turf between
  // the usual bearings. Try intermediate angles before giving up the lie.
  for (let i = -7; i <= 7; i += 2) angles.push(back + side * i * Math.PI / 16);
  for (const radius of [.62, .88, 1.15, 1.38, 1.66, 1.85]) {
    if (radius > (turn.address - turn.arrived) * 1.28) break;
    for (const angle of angles) {
      const point = { x: from.x + radius * Math.cos(angle), y: from.y + radius * Math.sin(angle) };
      if (Math.cos(angle - back) < -.01) continue;
      if (!turf(point) || !safe(point) || !occupied.every(p => overlap(p, point) < .1)) continue;
      // Never cut through another player's stance on the way out or back.
      if (occupied.some(p => {
        const u = point.x - from.x, v = point.y - from.y;
        const t = Math.min(1, Math.max(0, ((p.x - from.x) * u + (p.y - from.y) * v) / (radius * radius)));
        return t > 0 && Math.hypot(p.x - from.x - t * u, p.y - from.y - t * v) < Math.min(.6, distance(p, from) * .9);
      })) continue;
      if (companyPath(course, from, point)) return point;
    }
  }
}

interface ExitArc { start: number; span: number; bend: number; departing: boolean }
interface Stride { player: number; leg: Segment; start: number; departing: boolean }
function arcPoint(leg: Segment, arc: ExitArc, t: number) {
  const dx = leg.to.x - leg.from.x, dy = leg.to.y - leg.from.y;
  const u = (t - arc.start) / arc.span;
  // Peel away early from a close lie. A through walker instead follows
  // a symmetric bend tangent to the original route at both ends.
  const shape = arc.departing ? u * (1 - u) ** 2 * 6.75 : 16 * (u * (1 - u)) ** 2;
  const offset = arc.bend * shape / Math.hypot(dx, dy);
  const along = arc.departing ? t * (1 - .52 * (1 - u) ** 2) : t;
  return { x: leg.from.x + along * dx - offset * dy, y: leg.from.y + along * dy + offset * dx };
}

function exitArc(course: Course, walk: Stride, turns: Turn[]) {
  const { leg } = walk, length = distance(leg.from, leg.to);
  const dx = leg.to.x - leg.from.x, dy = leg.to.y - leg.from.y;
  const peers = turns.filter(p => p.player !== walk.player && p.clear > walk.start
    && p.address < walk.start + leg.dur && p.stroke.motion!.identity.shotNumber > 1
    && p.stroke.motion!.identity.club !== "Putter");
  let crossing = Infinity;
  for (const peer of peers) {
    const q = peer.stroke.from;
    const t = Math.max(0, Math.min(1, ((q.x - leg.from.x) * dx + (q.y - leg.from.y) * dy) / (length * length)));
    const time = walk.start + t * leg.dur;
    if (time < peer.address - .3 || time > peer.clear + .25
      || distance(q, { x: leg.from.x + dx * t, y: leg.from.y + dy * t }) > 1.55) continue;
    crossing = Math.min(crossing, t);
  }
  if (!Number.isFinite(crossing)) return;
  const departing = walk.departing && crossing * length < 1.65;
  const span = Math.min(1, (departing ? 3.8 : 5) / length);
  const start = departing ? 0 : Math.max(0, Math.min(1 - span, crossing - span / 2));
  const entry = { x: leg.from.x + dx * start, y: leg.from.y + dy * start };
  if (!companyGround(course, entry)) return;
  let best: ExitArc | undefined, lowest = Infinity;
  for (const bend of [0, .55, -.55, .91, -.91, 1.18, -1.18]) {
    if (Math.abs(bend) > span * length * .32) continue;
    const arc = { start, span, bend, departing };
    let cost = Math.abs(bend) * .42;
    let last = entry;
    for (let i = 1; i <= 24; i++) {
      const t = start + span * i / 24;
      const p = arcPoint(leg, arc, t);
      if (!companyPath(course, last, p) || !companyPath(course, { x: leg.from.x + t * dx, y: leg.from.y + t * dy }, p)) { cost = Infinity; break; }
      for (const peer of peers) {
        const origin = peer.stroke.from;
        const d = distance(p, origin);
        cost += overlap(p, origin) + 4 * Math.max(0, .88 - d);
        if (peer.spot) cost += overlap(p, peer.spot);
        // Keep the first two tiles of the intended shot clear.
        const aim = peer.stroke.to, len = distance(origin, aim) || 1;
        const x = (aim.x - origin.x) / len, y = (aim.y - origin.y) / len;
        const u = (p.x - origin.x) * x + (p.y - origin.y) * y;
        if (u > 0 && u < Math.min(2, len)) cost += Math.max(0, .78 - Math.abs((p.x - origin.x) * y - (p.y - origin.y) * x));
      }
      last = p;
    }
    if (cost < lowest) { lowest = cost; best = arc; }
    if (!cost) break;
  }
  return best?.bend ? best : undefined;
}

// Reserve from the booked turns, independent of frame rate, camera and
// which player is inspected first. Rebuild after an itinerary or course edit.
interface Reservation { course: Course; runs: Segment[][]; point?: Point; handoff?: number; arc?: ExitArc }
const spots = new WeakMap<Segment, Reservation>();
function reserve(players: readonly Golfer[], owner: Golfer, wait: Segment, course: Course) {
  const party = players.filter(g => g.groupId === owner.groupId && g.courseId === owner.courseId)
    .sort((a, b) => a.id - b.id);
  const cached = spots.get(wait);
  if (cached?.course === course && cached.runs.length === party.length
    && party.every((g, i) => cached.runs[i] === g.segments)) return cached;
  const turns: Turn[] = [], walks: Stride[] = [];
  const runs = party.map(g => g.segments);
  for (const g of party) {
    let time = g.groupStartedAt ?? 0;
    for (const [i, stroke] of g.segments.entries()) {
      const start = time;
      time += stroke.dur;
      if (stroke.holeIndex !== wait.holeIndex) continue;
      if (stroke.kind === "walk" && distance(stroke.from, stroke.to) >= 2.4) {
        walks.push({ player: g.id, leg: stroke, start, departing: g.segments[i - 1]?.kind === "flight" });
      }
      if (stroke.kind !== "flight" || !stroke.motion) continue;
      const pose = g.segments[i - 1], hold = g.segments[i - 2];
      const address = start - (pose?.kind === "pause" ? pose.dur : 0);
      const staged = hold?.kind === "pause" && !hold.concession && hold.holeIndex === wait.holeIndex
        && pose?.kind === "pause" && !pose.concession && distance(hold.from, stroke.from) < .001 ? hold : undefined;
      const next = g.segments[i + 1];
      const departure = next?.kind === "walk" && next.holeIndex === stroke.holeIndex && distance(next.from, stroke.from) < .001
        ? next : undefined;
      turns.push({ player: g.id, stroke, departure, setup: start - address, wait: staged, arrived: address - (staged?.dur ?? 0), address, clear: time });
    }
  }
  // The last player waits longest. Reserve their spot first so an
  // earlier player always has room to return to the ball.
  turns.sort((a, b) => b.address - a.address || a.player - b.player);
  for (const turn of turns) {
    const shot = turn.stroke.motion!.identity;
    if (!turn.wait || turn.wait.dur < .8 || shot.club === "Putter" || shot.shotNumber === 1) continue;
    turn.spot = spotFor(turn, turns, course);
    // Like the tee handoff, use the start of setup to let a close
    // neighbour leave. Never move contact or shorten a ball flight.
    const previous = turns.find(p => p.player !== turn.player && p.departure
      && Math.abs(p.clear - turn.address) < .06 && distance(p.stroke.from, turn.stroke.from) < 1.25);
    if (turn.spot && previous) turn.handoff = Math.min(.36, turn.setup * .48);
    spots.set(turn.wait, { course, runs, point: turn.spot, handoff: turn.handoff });
  }
  for (const walk of walks) spots.set(walk.leg, { course, runs, arc: exitArc(course, walk, turns) });
  return spots.get(wait);
}

export function spaceFairwayPartners(players: readonly Golfer[], rows: GolferRenderData[], course?: Course) {
  if (!course || players.length < 2) return;
  for (const [i, g] of players.entries()) {
    const r = rows[i], incoming = r?.segKind === "walk";
    const setup = r?.segKind === "pause" && r.shot === "swing";
    const index = g.segIndex + Number(incoming) - Number(setup);
    const wait = g.segments[index], approach = g.segments[index - 1];
    if (!g.groupId || g.finished || g.detour || g.vendorOffer || g.serviceWait || !r || (r.shot && !setup) || r.teeCompany
      || r.steppingAside || r.heldForGroup || (!incoming && r.segKind !== "pause")
      || (r.mobilityTravelMode ?? r.mobilityUnitMode ?? g.mobilityMode ?? "walk") !== "walk") continue;
    if (incoming && approach?.kind === "walk" && approach.holeIndex >= 0 && distance(approach.from, approach.to) >= 2.4) {
      const arc = reserve(players, g, approach, course)?.arc;
      if (!arc || r.segT < arc.start || r.segT >= arc.start + arc.span) continue;
      const p = arcPoint(approach, arc, r.segT);
      const ahead = arcPoint(approach, arc, Math.min(arc.start + arc.span, r.segT + .01));
      const u = (r.segT - arc.start) / arc.span;
      const weight = ease((1 - u) / .29) * (arc.departing ? 1 : ease(u / .29));
      const next = { x: r.x + (p.x - r.x) * weight, y: r.y + (p.y - r.y) * weight };
      if (!companyPath(course, r, next)) continue;
      r.x = next.x; r.y = next.y;
      const length = distance(p, ahead) || 1;
      r.dirX = (ahead.x - p.x) / length; r.dirY = (ahead.y - p.y) / length;
      continue;
    }
    if (wait?.kind !== "pause" || wait.concession || wait.greenTask || wait.holeIndex < 0 || wait.dur < .8) continue;
    const stroke = g.segments[index + 2], pose = g.segments[index + 1];
    if (pose?.kind !== "pause" || pose.concession || pose.holeIndex !== wait.holeIndex
      || stroke?.kind !== "flight" || stroke.holeIndex !== wait.holeIndex || !stroke.motion || stroke.motion.identity.shotNumber === 1
      || stroke.motion.identity.club === "Putter" || distance(wait.from, stroke.from) > .001
      || distance(pose.from, stroke.from) > .001) continue;
    const { point: spot, handoff = 0 } = reserve(players, g, wait, course) ?? {};
    if (!spot || (setup && !handoff)) continue;
    if (setup) {
      if (g.segElapsed >= handoff) {
        r.fairwayAddressT = (g.segElapsed - handoff) / (pose.dur - handoff);
        continue;
      }
      r.shot = null;
      r.readyClub = undefined;
      r.steppingAside = true;
    }
    // A short final routing leg ends at the tile centre. Guide it to
    // the reserved spot instead, without a detour through the actual lie.
    const join = approach?.kind === "walk" && approach.holeIndex === wait.holeIndex
      && approach.mobility?.resolvedMode !== "riding_cart" && approach.dur >= .12 && approach.dur <= .55
      && distance(approach.to, wait.from) <= .72 && companyGround(course, approach.from)
      && companyPath(course, approach.from, spot);
    if (incoming && !join) continue;
    const remaining = (setup ? 0 : wait.dur) + handoff - g.segElapsed;
    const step = Math.min(wait.dur * .34, .12 + distance(spot, wait.from) * .19);
    if (join && !setup) {
      const elapsed = g.segElapsed + (incoming ? 0 : approach.dur);
      const duration = Math.min(approach.dur + wait.dur - step, Math.max(approach.dur, distance(approach.from, spot) * .19));
      if (incoming || elapsed < duration) {
        const t = elapsed / duration;
        const blend = t * (1 + t - t * t);
        r.dirX = spot.x - approach.from.x;
        r.dirY = spot.y - approach.from.y;
        r.x = approach.from.x + r.dirX * blend;
        r.y = approach.from.y + r.dirY * blend;
        r.steppingAside = true;
        continue;
      }
    }
    const blend = ease((join || setup ? remaining : Math.min(g.segElapsed, remaining)) / step);
    const dx = spot.x - wait.from.x, dy = spot.y - wait.from.y;
    r.x = wait.from.x + dx * blend;
    r.y = wait.from.y + dy * blend;
    if (blend > 0 && blend < 1) {
      const sign = setup || remaining < step ? -1 : 1;
      r.steppingAside = true;
      r.dirX = dx * sign; r.dirY = dy * sign;
    }
  }
}
