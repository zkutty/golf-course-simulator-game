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
  for (const radius of [.62, .88, 1.15, 1.38, 1.66]) {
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

// Reserve from the booked turns, independent of frame rate, camera and
// which player is inspected first. Rebuild after an itinerary or course edit.
const spots = new WeakMap<Segment, { course: Course; runs: Segment[][]; point?: Point }>();
function reserve(players: readonly Golfer[], owner: Golfer, wait: Segment, course: Course) {
  const party = players.filter(g => g.groupId === owner.groupId && g.courseId === owner.courseId)
    .sort((a, b) => a.id - b.id);
  const cached = spots.get(wait);
  if (cached?.course === course && cached.runs.length === party.length
    && party.every((g, i) => cached.runs[i] === g.segments)) return cached.point;
  const turns: Turn[] = [];
  const runs = party.map(g => g.segments);
  for (const g of party) {
    let time = g.groupStartedAt ?? 0;
    for (const [i, stroke] of g.segments.entries()) {
      const start = time;
      time += stroke.dur;
      if (stroke.holeIndex !== wait.holeIndex || stroke.kind !== "flight" || !stroke.motion) continue;
      const pose = g.segments[i - 1], hold = g.segments[i - 2];
      const address = start - (pose?.kind === "pause" ? pose.dur : 0);
      const staged = hold?.kind === "pause" && !hold.concession && hold.holeIndex === wait.holeIndex
        && pose?.kind === "pause" && !pose.concession && distance(hold.from, stroke.from) < .001 ? hold : undefined;
      turns.push({ player: g.id, stroke, wait: staged, arrived: address - (staged?.dur ?? 0), address, clear: time });
    }
  }
  // The last player waits longest. Reserve their spot first so an
  // earlier player always has room to return to the ball.
  turns.sort((a, b) => b.address - a.address || a.player - b.player);
  for (const turn of turns) {
    const shot = turn.stroke.motion!.identity;
    if (!turn.wait || turn.wait.dur < .8 || shot.club === "Putter" || shot.shotNumber === 1) continue;
    turn.spot = spotFor(turn, turns, course);
    spots.set(turn.wait, { course, runs, point: turn.spot });
  }
  return spots.get(wait)?.point;
}

export function spaceFairwayPartners(players: readonly Golfer[], rows: GolferRenderData[], course?: Course) {
  if (!course || players.length < 2) return;
  for (const [i, g] of players.entries()) {
    const r = rows[i], incoming = r?.segKind === "walk";
    const index = g.segIndex + Number(incoming);
    const wait = g.segments[index], approach = g.segments[index - 1];
    if (!g.groupId || g.finished || g.detour || g.vendorOffer || g.serviceWait || !r || r.shot || r.teeCompany
      || r.steppingAside || r.heldForGroup || (!incoming && r.segKind !== "pause") || wait?.kind !== "pause"
      || wait.concession || wait.greenTask || wait.holeIndex < 0 || wait.dur < .8
      || (r.mobilityTravelMode ?? r.mobilityUnitMode ?? g.mobilityMode ?? "walk") !== "walk") continue;
    const stroke = g.segments[index + 2], pose = g.segments[index + 1];
    if (pose?.kind !== "pause" || pose.concession || pose.holeIndex !== wait.holeIndex
      || stroke?.kind !== "flight" || stroke.holeIndex !== wait.holeIndex || !stroke.motion || stroke.motion.identity.shotNumber === 1
      || stroke.motion.identity.club === "Putter" || distance(wait.from, stroke.from) > .001
      || distance(pose.from, stroke.from) > .001) continue;
    const spot = reserve(players, g, wait, course);
    if (!spot) continue;
    // A short final routing leg ends at the tile centre. Guide it to
    // the reserved spot instead, without a detour through the actual lie.
    const join = approach?.kind === "walk" && approach.holeIndex === wait.holeIndex
      && approach.mobility?.resolvedMode !== "riding_cart" && approach.dur >= .12 && approach.dur <= .55
      && distance(approach.to, wait.from) <= .72 && companyGround(course, approach.from)
      && companyPath(course, approach.from, spot);
    if (incoming && !join) continue;
    const remaining = wait.dur - g.segElapsed;
    const step = Math.min(wait.dur * .34, .12 + distance(spot, wait.from) * .19);
    if (join) {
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
    const blend = ease((join ? remaining : Math.min(g.segElapsed, remaining)) / step);
    const dx = spot.x - wait.from.x, dy = spot.y - wait.from.y;
    r.x = wait.from.x + dx * blend;
    r.y = wait.from.y + dy * blend;
    if (blend > 0 && blend < 1) {
      const sign = remaining < step ? -1 : 1;
      r.steppingAside = true;
      r.dirX = dx * sign; r.dirY = dy * sign;
    }
  }
}
