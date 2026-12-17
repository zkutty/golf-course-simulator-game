import type { Refreshment, SharedShot } from "../live/courseEncounters";
import type { SnackStop } from "../live/golferNeeds";
import type { Arrival } from "../live/types";
import type { RegularGolfer } from "./types";

export interface GolferMemories {
  partner?: SharedShot;
  together: number;
  service?: Refreshment;
  snack?: SnackStop;
}

/** Recall distinct witnessed visits in the club's rolling journal. A different
 * partner, a quiet round or a declined second pass does not erase an outing. */
export function golferMemories(regular?: RegularGolfer, partnerId?: string): GolferMemories {
  const memories: GolferMemories = { together: 0 };
  if (!regular) return memories;
  const encounters = new Set<string>();
  for (const visit of regular.history.slice().reverse()) {
    memories.snack ??= visit.snack;
    if (visit.refreshment?.result !== "satisfied") memories.service ??= visit.refreshment;
    const shot = visit.sharedShot;
    const selected = partnerId ?? memories.partner?.partnerId;
    if (!shot || shot.partnerId === regular.id || (selected && shot.partnerId !== selected)) continue;
    memories.partner ??= shot;
    encounters.add(shot.encounterId);
  }
  memories.together = encounters.size;
  return memories;
}

/** Both sides must remember the very same settled drive. Never match two
 * visitors by first name or assume an invitation means they actually played. */
export function sameEncounter(aId?: string, a?: SharedShot, bId?: string, b?: SharedShot): boolean {
  return !!aId && !!bId && aId !== bId && !!a && !!b && a.partnerId === bId && b.partnerId === aId
    && a.encounterId === b.encounterId && a.courseId === b.courseId && a.holeId === b.holeId
    && a.hitterId === b.hitterId && (a.hitterId === aId || a.hitterId === bId)
    && a.x === b.x && a.y === b.y && a.surface === b.surface;
}

function sharedOutings(a: RegularGolfer, b: RegularGolfer, courseId?: string) {
  const encounters = new Set<string>();
  return a.history.slice().reverse().flatMap(({ sharedShot: shot }) => {
    if (!shot || shot.partnerId !== b.id || (courseId && shot.courseId !== courseId) || encounters.has(shot.encounterId)) return [];
    const reply = b.history.find(v => sameEncounter(a.id, shot, b.id, v.sharedShot))?.sharedShot;
    if (!reply) return [];
    encounters.add(shot.encounterId);
    return [{ shot, reply }];
  });
}

export function sharedRound(a?: RegularGolfer, b?: RegularGolfer, courseId?: string): SharedShot | undefined {
  if (a && b) return sharedOutings(a, b, courseId)[0]?.shot;
}

/** Look beyond the last visit for a familiar partner already on the sheet.
 * Prefer the pair with more outings. Only the existing invitation system may
 * trade their seats, and only with an anonymous slot in the same layout. */
export function recallBookedPair(arrivals: Arrival[], regulars: readonly RegularGolfer[]) {
  const booked = arrivals.flatMap(seat => {
    if (!seat.personId || !seat.name || !seat.groupId || !seat.courseId || seat.tournament) return [];
    const person = regulars.find(r => r.id === seat.personId);
    return person ? [{ seat, person }] : [];
  });
  let best: { host: Arrival; guest: Arrival; shot: SharedShot; reply: SharedShot; count: number } | undefined;
  for (const { seat: host, person: a } of booked) {
    const space = arrivals.some(s => !s.personId && !s.tournament && s.groupId === host.groupId && s.courseId === host.courseId);
    for (const { seat: guest, person: b } of booked) {
      if (a.id === b.id || host.courseId !== guest.courseId || (!space && host.groupId !== guest.groupId)) continue;
      const outings = sharedOutings(a, b, host.courseId);
      if (outings.length > (best?.count ?? 0)) best = { host, guest, ...outings[0]!, count: outings.length };
    }
  }
  if (!best) return;
  best.host.lastSharedShot = best.shot;
  best.guest.lastSharedShot = best.reply;
  return best.host;
}
