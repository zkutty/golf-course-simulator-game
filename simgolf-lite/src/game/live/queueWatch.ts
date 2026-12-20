import type { LiveState, TeeGroupState } from "./types";

/** The inspector must follow exactly the same order as the pace gate. */
export function activeTeeGroups(groups: TeeGroupState[] | undefined, courseId: string) {
  return (groups ?? []).filter(g => g.courseId === courseId && g.startedAt != null && g.finishedAt == null)
    .sort((a, b) => a.startedAt! - b.startedAt!);
}

type Ahead = { kind: "ahead"; id: number; name: string; hole: number; groups: number };
export type QueueLink = Ahead | { kind: "return"; id: number; name: string; waiting: boolean; next?: Ahead };

type Field = Pick<LiveState, "groups" | "golfers">;

/** Follow consecutive blocked parties to the first group in play. */
function frontOfQueue(live: Field, courseId: string, groupId: string) {
  const order = activeTeeGroups(live.groups, courseId);
  const index = order.findIndex(g => g.id === groupId);
  let front = index;
  while (front > 0 && order[front].blocked) front--;
  if (front === index || order[front].blocked) return;
  // The last member still playing the occupied hole determines clearance.
  const leader = live.golfers.filter(g => g.groupId === order[front].id && g.courseId === courseId
    && !g.finished && g.currentHole >= 0).sort((a, b) => a.currentHole - b.currentHole)[0];
  if (leader) return { leader, groups: index - front };
}

/** A visit can move to the next party as the line clears. Keep the same
 * return guest throughout, using live positions rather than future scores. */
export function queueLink(live: Field, selectedId: number, returnId: number | null = null): QueueLink | undefined {
  const selected = live.golfers.find(g => g.id === selectedId && !g.finished);
  if (!selected?.courseId) return;
  const guest = returnId == null ? selected : live.golfers.find(g => g.id === returnId && !g.finished);
  if (!guest?.groupId || guest.courseId !== selected.courseId) return;
  const waiting = !!live.groups?.some(group => group.id === guest.groupId && group.blocked);
  const front = waiting && frontOfQueue(live, selected.courseId, guest.groupId);
  let next: Ahead | undefined;
  // Avoid flashing a new link for each partner who putts out.
  if (front && front.leader.groupId !== selected.groupId) {
    next = { kind: "ahead", id: front.leader.id, name: front.leader.name, hole: front.leader.currentHole + 1, groups: front.groups };
  }
  return guest === selected ? next : { kind: "return", id: guest.id, name: guest.name, waiting, next };
}

/** Only report a completed, stationary contact on the hole being watched.
 * Never inspect a pending shot, even when the itinerary already contains it. */
export function stoppedShot(g: Field["golfers"][number]) {
  if (g.finished || g.currentHole < 0) return;
  for (let i = g.segIndex - 1; i >= 0; i--) {
    const leg = g.segments[i];
    if (leg.holeIndex !== g.currentHole) return;
    if (leg.kind !== "flight") continue;
    const motion = leg.motion, flight = motion?.flight;
    if (!motion || !flight?.obstacle || flight.collision.kind !== "obstacle"
      || flight.collision.distanceFromStartYards !== 0 || motion.reliefPosition
      || motion.from.point.x !== motion.physicalRest.point.x
      || motion.from.point.y !== motion.physicalRest.point.y) return;
    return { name: g.name, hole: g.currentHole + 1, obstacle: flight.obstacle };
  }
}
