import { walkingFraction, WALK_MS_PER_TILE } from "../presentation/walking";
import { buildingEntranceCandidates } from "../models/buildings";
import type { Building, Point } from "../models/types";
import { cartPassDue } from "../live/golferNeeds";
import { isStaffOnDuty } from "../live/pace";
import { patrolLength, patrolRoute, samplePatrol } from "../live/vendorPatrol";
import { findWalkPath, findWalkPathCells, walkPathAuthority } from "../live/walkPath";
import type { NeighborScore, NeighborServiceWalk } from "../models/playerProTypes";
import { openingStrokeTiming, projectOpeningTurn } from "../onboarding/openingDemo";
import { stationFeet } from "../render/openingGolfers";
import { drinkStroke, neighborChoice, neighborDrinkChoice, neighborNeeds, midHoleDrinkEligible, type NeighborService } from "./neighborLife";
import type { NeighborGroup } from "./practiceNeighbors";

export interface PracticeVendor {
  id: string;
  courseId: string;
  name?: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  distance: number;
  moving: boolean;
  guestId?: string;
  handoffProgress?: number;
}
export interface PracticeDetour {
  id: string;
  point: Point;
  forward: Point;
  distance: number;
  moving: boolean;
  phase: "outbound" | "waiting" | "service" | "return";
  item: "snack" | "refreshment" | "beer";
  sip?: number;
}

type Walk = NeighborServiceWalk;
export interface PracticeExcursion {
  walks: Walk[];
  vendorId?: string;
  duration: number;
}

const patrols = new WeakMap<NeighborService, Point[]>();
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (a: Point, b: Point) => {
  const length = distance(a, b) || 1;
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
};
const VENDOR_SPEED = .00125; // tiles per presentation millisecond
const STAFF_MINUTE = 3000;
const HANDOFF = 1300;
const SIP = 2200;

/** The service clock belongs to the course, not either pair. A saved patrol
 * always uses slot zero's original circuit, even when the pair changes holes. */
export function initializeVendors(groups: NeighborGroup[]) {
  const first = groups[0];
  if (!first) return true;
  const { service, cursor, course, route } = first;
  const cart = service.operations.beverage;
  if (service.attendants.length && cart.menu !== "off" && cart.passes > 0) {
    const path = patrolRoute(course, route.map(s => s.pin));
    const lap = patrolLength(path);
    if (lap > 0) {
      patrols.set(service, path);
      // At opening, dispatch the first shift to pass the first green around
      // time par. After that the patrol runs freely between real stops.
      const shots = first.plan.shots;
      const eta = shots.reduce((ms, _, i) => ms + openingStrokeTiming(shots, i).totalMs / 1.22 + 30, 0);
      const start = (lap - eta * VENDOR_SPEED % lap) % lap;
      const old = cursor.patrol;
      cursor.patrol = { elapsed: old?.elapsed ?? 0, walkers: service.attendants.slice(0, 128).map((staff, i) => ({
        id: staff.id, distance: old?.walkers.find(w => w.id === staff.id)?.distance ?? start + i * lap / service.attendants.length,
      })) };
    }
  }
  if (!patrols.has(service)) delete cursor.patrol;
  for (const group of groups) {
    if (group.cursor.detour) {
      // Restore a reservation at its original time, even if the shift ended
      // while the guests were already walking back.
      if (cursor.patrol) service.patrolMinute = (cursor.patrol.elapsed - group.cursor.detour.elapsed) / STAFF_MINUTE;
      if (group.cursor.detour.walks && group.cursor.detour.duration) {
        const saved = group.cursor.detour;
        if (!validSavedExcursion(group, groups)) return false;
        group.excursion = { walks: saved.walks!, duration: saved.duration!, vendorId: saved.vendorId };
      } else if (!beginExcursion(group, groups)) return false;
    }
  }
  if (cursor.patrol) service.patrolMinute = cursor.patrol.elapsed / STAFF_MINUTE;
  for (const group of groups) {
    const invite = group.cursor.invitation;
    if (!invite) continue;
    const row = group.cursor.card!.at(-1)!;
    const vendor = practiceVendors(groups).find(v => v.id === invite.vendorId);
    if (!vendor || groups.some(g => g.excursion?.vendorId === invite.vendorId
      || g !== group && g.cursor.invitation?.vendorId === invite.vendorId)
      || !row.stops || declineAtGreen(group, vendor, row.stops, invite.seat) !== invite.result) return false;
  }
  return true;
}

/** A retained route is authoritative only while its original course access and
 * attendant still exist. An ended shift may finish an already reserved order. */
function validSavedExcursion(group: NeighborGroup, groups: NeighborGroup[]) {
  const saved = group.cursor.detour!;
  const pair = (saved.midHole ? group.plan.shots[group.cursor.turn] : group.plan.shots.at(-1))?.pair;
  if (!pair || !saved.walks || !saved.duration) return false;
  const { isWalkable } = walkPathAuthority(group.course);
  const origins = stationFeet(pair.end, pair.pin, { rotation: 0, surfaceHeightAt: () => 0, walkable: isWalkable }, group.course);
  const cart = group.service.operations.beverage;
  const patrol = groups[0]?.cursor.patrol;
  const path = patrols.get(group.service);
  const walker = patrol?.walkers.find(w => w.id === saved.vendorId);
  const vendor = walker && path && samplePatrol(path, walker.distance);
  if (saved.vendorId && (!vendor || !group.service.attendants.some(a => a.id === saved.vendorId)
    || cart.menu === "off" || cart.passes <= 0
    || groups.some(g => g !== group && g.excursion?.vendorId === saved.vendorId))) return false;
  let available = 0;
  return saved.walks.every((w, index) => {
    // Honor trips already in progress in older saves, including their exact
    // appointment and return time. New trips always use the normal stride.
    const length = patrolLength(w.path);
    const legacy = length * (520 + 25 * w.seat);
    const duration = Math.abs(w.arrive - w.start - legacy) < 1e-7 ? legacy : length * (WALK_MS_PER_TILE + 25 * w.seat);
    const start = 180 + index * 660;
    const arrive = start + duration;
    const servedAt = Math.max(available, arrive + HANDOFF / 2);
    available = servedAt + 2250;
    if (Math.abs(w.start - start) > 1e-7 || Math.abs(w.arrive - arrive) > 1e-7 || Math.abs(w.servedAt - servedAt) > 1e-7
      || Math.abs(w.back - (servedAt + SIP)) > 1e-7 || Math.abs(w.done - (servedAt + SIP + duration)) > 1e-7) return false;
    if (distance(w.path[0]!, origins[w.seat]!) > 1e-7 || patrolLength(w.path) > 11
      || w.path.some((p, i) => {
        const prior = w.path[Math.max(0, i - 1)]!;
        const steps = Math.max(1, Math.ceil(distance(prior, p) * 5));
        for (let t = 0; t <= steps; t++) {
          const x = Math.round(prior.x + (p.x - prior.x) * t / steps), y = Math.round(prior.y + (p.y - prior.y) * t / steps);
          if (!isWalkable(x, y) || saved.midHole && (group.course.tiles[y * group.course.width + x] === "green"
            || group.course.tiles[y * group.course.width + x] === "tee")
            && (x !== Math.round(w.path[0]!.x) || y !== Math.round(w.path[0]!.y))) return true;
        }
        return false;
      })) return false;
    if (saved.midHole) {
      const receipt = group.cursor.drinks?.find(r => r.leg === group.cursor.card!.length && r.turn === group.cursor.turn && r.seat === w.seat);
      if (!midHoleDrinkEligible(group, w.seat) || !!receipt !== (saved.elapsed >= w.servedAt) || receipt && receipt.item !== w.item) return false;
    }
    if (w.item === "snack") return group.course.buildings.some(b => b.type === "snack_bar"
      && buildingEntranceCandidates(group.course, b).some(p => distance(p, w.path.at(-1)!) < 1e-7));
    return !!vendor && distance(vendor, w.path.at(-1)!) <= 1.5
      && (w.item !== "beer" || (cart.menu === "beer_wine" && group.roster[w.seat]!.archetype !== "junior"));
  });
}

export function advanceVendors(groups: NeighborGroup[], dt: number) {
  const first = groups[0];
  const old = first?.cursor.patrol;
  if (!old || !first) return;
  // Immutable updates are required because a quicksave snapshots each cursor
  // with a shallow copy. A customer reserves only their own attendant.
  const elapsed = old.elapsed + dt;
  first.service.patrolMinute = elapsed / STAFF_MINUTE;
  first.cursor.patrol = { elapsed, walkers: old.walkers.map((w, i) => {
    if (!isStaffOnDuty(first.service.attendants[i]!, elapsed / STAFF_MINUTE)
      || groups.some(g => g.excursion?.vendorId === w.id || g.cursor.invitation?.vendorId === w.id)) return w;
    return { id: w.id, distance: w.distance + dt * VENDOR_SPEED };
  }) };
}

export function practiceVendors(groups: NeighborGroup[]): PracticeVendor[] {
  const first = groups[0];
  const state = first?.cursor.patrol;
  const path = first && patrols.get(first.service);
  if (!first || !state || !path) return [];
  return state.walkers.flatMap((w, i) => {
    const staff = first.service.attendants[i]!;
    const order = groups.find(g => g.excursion?.vendorId === w.id || g.cursor.invitation?.vendorId === w.id);
    if (!order && !isStaffOnDuty(staff, first.service.patrolMinute ?? state.elapsed / STAFF_MINUTE)) return [];
    const pos = samplePatrol(path, w.distance);
    if (!pos) return [];
    const elapsed = order?.cursor.detour?.elapsed ?? 0;
    const active = order?.excursion?.walks.find(l => l.item !== "snack"
      && elapsed >= l.servedAt - HANDOFF / 2 && elapsed < l.servedAt + HANDOFF / 2);
    const facing = active && unit(pos, active.path.at(-1)!);
    return [{ id: w.id, name: staff.name, courseId: first.service.courseId, x: pos.x, y: pos.y,
      dx: facing?.x ?? pos.dx, dy: facing?.y ?? pos.dy, distance: w.distance, moving: !order,
      guestId: active && order?.roster[active.seat]?.id,
      handoffProgress: active && (elapsed - active.servedAt) / HANDOFF + .5 }];
  });
}

type Seats = NonNullable<NeighborScore["stops"]>;
function record(group: NeighborGroup, stops: Seats) {
  const card = group.cursor.card!;
  group.cursor.card = [...card.slice(0, -1), { ...card.at(-1)!, stops }];
}

function routeTo(group: NeighborGroup, from: Point, target: Point, counter: Building | undefined, occupied: Point[], side: number, midHole = false) {
  // At the opening camera angle x-y is horizontal. Approach opposite shoulders
  // of the vendor, so the second guest doesn't walk through the first sip.
  const across = (p: Point) => p.x - p.y - (target.x - target.y);
  // Approach the awning first. Other legal entrances are fallbacks when
  // the front is obstructed or a partner already occupies it.
  const choices = counter ? buildingEntranceCandidates(group.course, counter).filter(p =>
    distance(p, from) > .75 && occupied.every(q => Math.abs(across(q) - across(p)) >= 1)) : [];
  if (!counter) for (let x = Math.ceil(target.x - 1.5); x <= target.x + 1.5; x++) {
    for (let y = Math.ceil(target.y - 1.5); y <= target.y + 1.5; y++) {
      const p = { x, y };
      if (distance(p, target) < .72 || distance(p, from) <= .75 || distance(p, target) > 1.5) continue;
      if (Math.abs(across(p)) < .7 || occupied.some(q => Math.abs(across(q) - across(p)) < 1)) continue;
      choices.push(p);
    }
  }
  const cost = (p: Point) => distance(p, from) + (across(p) * side < 0 ? 6 : 0);
  if (!counter) choices.sort((a, b) => cost(a) - cost(b));
  const ground = { ...group.course, tiles: group.course.tiles.slice() };
  const start = { x: Math.round(from.x), y: Math.round(from.y) };
  if (midHole) ground.tiles = ground.tiles.map((tile, i) => (tile === "green" || tile === "tee")
    && i !== start.y * ground.width + start.x ? "water" : tile);
  for (const p of [...group.course.obstacles, ...occupied, target]) {
    const x = Math.round(p.x), y = Math.round(p.y);
    if (x !== start.x || y !== start.y) ground.tiles[y * ground.width + x] = "water";
  }
  for (const to of choices) {
    const cells = findWalkPath(ground, from, to, 750);
    if (!cells) continue;
    const path = [from, start, ...cells];
    if (patrolLength(path) <= 11) return path;
  }
}

/** No extra pause or invented receipt. The employee must be close enough to
 * speak to this particular golfer and have an unobstructed short approach. */
function declineAtGreen(group: NeighborGroup, vendor: PracticeVendor, stops: Seats, seat: number) {
  const c = group.cursor, pair = group.plan.shots.at(-1)?.pair;
  const menu = group.service.operations.beverage;
  if (!pair || c.turn !== group.plan.shots.length || menu.menu === "off"
    || !cartPassDue(c.card!.length, group.route.length, menu.passes)
    || stops.some(stop => stop === "snack" || stop === "beer" || stop === "refreshment")
    || c.drinks?.some(r => r.holeId === c.holeId && r.seat === seat)) return;
  const feet = stationFeet(pair.end, pair.pin, { rotation: 0, surfaceHeightAt: () => 0,
    walkable: walkPathAuthority(group.course).isWalkable }, group.course);
  const from = feet[seat]!;
  if (distance(vendor, from) > 3) return;
  const path = findWalkPathCells(group.course, from, vendor, 32);
  if (!path || path.length > 5) return;
  const stop = stops[seat];
  // A price complaint about the nearby snack bar is not a cart refusal.
  if (stop === "expensive" && group.course.buildings?.some(b => b.type === "snack_bar"
    && distance({ x: b.x + .5, y: b.y + .5 }, pair.pin) <= 5)) return;
  if (stop === "thirsty" || stop === "hungry") return;
  return stop === "expensive" ? "cost" : stop === "limit" ? "limit" : "satisfied";
}

/** Commit the walk only at a settled break. A guest can skip a visit
 * independently, and a missed or blocked patrol gives neither a sip nor relief. */
export function beginExcursion(group: NeighborGroup, groups: NeighborGroup[], midHole = false) {
  const c = group.cursor;
  const saved = c.detour;
  const marker = midHole && projectOpeningTurn(group.plan.evidence, group.plan.shots, c.turn, c.phase);
  const options: Seats = midHole && marker
    ? [neighborDrinkChoice(group, 0, marker) ?? null, neighborDrinkChoice(group, 1, marker) ?? null]
    : [neighborChoice(group, 0) ?? null, neighborChoice(group, 1) ?? null];
  if (!options.some(m => m === "snack" || m === "refreshment" || m === "beer")) {
    if (!midHole && !saved && group.service.patrolMinute !== undefined) {
      record(group, options);
      for (const vendor of practiceVendors(groups).filter(v => v.moving)) {
        for (const seat of [0, 1]) {
          const result = declineAtGreen(group, vendor, options, seat);
          if (result) {
            c.invitation = { vendorId: vendor.id, seat, result };
            return false;
          }
        }
      }
    }
    return false;
  }
  const pair = (midHole ? group.plan.shots[c.turn] : group.plan.shots.at(-1))?.pair;
  if (!pair) return false;
  const { isWalkable } = walkPathAuthority(group.course);
  const origins = stationFeet(pair.end, pair.pin, { rotation: 0, surfaceHeightAt: () => 0, walkable: isWalkable }, group.course);
  const center = midHole ? { x: (origins[0]!.x + origins[1]!.x) / 2, y: (origins[0]!.y + origins[1]!.y) / 2 } : pair.pin;
  const vendor = practiceVendors(groups).filter(v => v.moving && (!saved || v.id === saved.vendorId)
    && distance(v, center) <= 8).sort((a, b) => distance(a, center) - distance(b, center))[0];
  const counter = group.course.buildings?.find(b => b.type === "snack_bar"
    && distance({ x: b.x + .5, y: b.y + .5 }, pair.pin) <= 5);
  const walks: Walk[] = [];
  let vendorId: string | undefined;
  let available = 0;
  for (const [seat, item] of options.entries()) {
    if (item !== "snack" && item !== "refreshment" && item !== "beer") continue;
    const target = item === "snack" ? counter && { x: counter.x + .5, y: counter.y + .5 } : vendor;
    const from = origins[seat]!, partner = origins[1 - seat]!;
    const side = from.x - from.y >= partner.x - partner.y ? 1 : -1;
    const path = target && routeTo(group, from, target, item === "snack" ? counter : undefined, [partner, ...walks.map(w => w.path.at(-1)!)], side, midHole);
    if (!path || !target) {
      options[seat] = item === "snack" ? "hungry" : "thirsty";
      continue;
    }

    const start = 180 + walks.length * 660;
    const duration = patrolLength(path) * (WALK_MS_PER_TILE + 25 * seat);
    const arrive = start + duration;
    const servedAt = Math.max(available, arrive + HANDOFF / 2);
    if (item !== "snack") {
      const attendant = group.service.attendants.find(a => a.id === vendor!.id);
      const elapsed = groups[0]!.cursor.patrol!.elapsed - (saved?.elapsed ?? 0);
      if (!attendant || !isStaffOnDuty(attendant, (elapsed + servedAt) / STAFF_MINUTE)) {
        options[seat] = "thirsty";
        continue;
      }
      vendorId = vendor!.id;
    }
    options[seat] = null;
    available = servedAt + 2250;
    const back = servedAt + SIP;
    walks.push({ seat, path, item, start, arrive, servedAt, back, done: back + duration, face: unit(path.at(-1)!, target) });
  }
  if (!midHole && !saved) record(group, options);
  if (!walks.length) return false;
  const duration = Math.max(...walks.map(w => w.done));
  if (saved && (saved.elapsed >= duration || vendorId !== saved.vendorId)) return false;
  group.excursion = { walks, vendorId, duration };
  c.detour = { elapsed: saved?.elapsed ?? 0, vendorId, vendorName: vendor?.name,
    ...(midHole ? { midHole: true as const } : {}), walks, duration };
  // Restore actual service from the rebuilt route and the saved time only.
  if (saved) {
    for (const walk of walks) if (saved.elapsed >= walk.servedAt) options[walk.seat] = walk.item;
    record(group, options);
  }
  return true;
}

export function advanceExcursion(group: NeighborGroup, dt: number) {
  const leg = group.excursion!;
  const c = group.cursor;
  const previous = c.detour!.elapsed;
  const elapsed = previous + dt;
  for (const walk of leg.walks) {
    if (previous < walk.servedAt && elapsed >= walk.servedAt) {
      if (c.detour!.midHole) {
        const marker = projectOpeningTurn(group.plan.evidence, group.plan.shots, c.turn, c.phase)!;
        c.drinks = [...(c.drinks ?? []), { holeId: c.holeId, leg: c.card!.length, turn: c.turn,
          shot: drinkStroke(group.plan.shots, c.turn, group.roster[walk.seat]!.id),
          seat: walk.seat, minute: neighborNeeds(group, walk.seat, marker).minute,
          item: walk.item as "refreshment" | "beer", vendorName: c.detour!.vendorName }];
      } else {
        const stops: Seats = [...c.card!.at(-1)!.stops!];
        stops[walk.seat] = walk.item;
        record(group, stops);
      }
    }
  }
  if (elapsed >= leg.duration) {
    const midHole = c.detour!.midHole;
    delete group.excursion;
    delete c.detour;
    if (!midHole) c.waitMs = 800;
  } else c.detour = { ...c.detour, elapsed };
}

export function practiceDetours(group: NeighborGroup): PracticeDetour[] {
  if (!group.excursion || !group.cursor.detour) return [];
  const elapsed = group.cursor.detour.elapsed;
  return group.excursion.walks.flatMap(w => {
    if (elapsed >= w.done) return [];
    const length = patrolLength(w.path);
    const t = Math.max(0, Math.min(1, (elapsed - w.start) / (w.arrive - w.start), (w.done - elapsed) / (w.done - w.back)));
    const fraction = w.arrive - w.start < length * 600 ? t : walkingFraction(t, length);
    const returning = elapsed >= w.back;
    const movement = elapsed >= w.start && (elapsed < w.arrive || returning);
    const position = samplePatrol(w.path, Math.min(length - 1e-8, length * fraction))!;
    const point = fraction >= 1 ? w.path.at(-1)! : { x: position.x, y: position.y };
    const sign = returning ? -1 : 1;
    const forward = movement ? { x: position.dx * sign, y: position.dy * sign } : w.face;
    return [{ id: group.roster[w.seat]!.id, item: w.item, point, forward, moving: movement,
      distance: (returning ? 2 - fraction : fraction) * length,
      phase: returning ? "return" : elapsed < w.arrive ? "outbound" : elapsed < w.servedAt - HANDOFF / 2 ? "waiting" : "service",
      sip: elapsed >= w.servedAt && !returning ? (elapsed - w.servedAt) / SIP : undefined }];
  });
}
