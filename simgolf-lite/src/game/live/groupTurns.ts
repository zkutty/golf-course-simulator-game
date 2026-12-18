import { crossesPuttingLine } from "../greens/ballMarker";
import type { Golfer, Segment } from "./types";
import { LIVE } from "./liveConfig";

// A normal tap-in walk can be shorter than a single display tick. Schedule
// the pickup once, before reserving shared turns, only on fresh itineraries.
// A loaded round continues using its existing segments and cursor.
function stagePickups(g: Golfer) {
  const segments = g.segments;
  const staged: Segment[] = [];
  for (let i = 0; i < segments.length; i++) {
    const flight = segments[i];
    staged.push(flight);
    if (i < g.segIndex || flight.kind !== "flight" || !flight.motion || flight.motion.reliefPosition ||
        flight.motion.events.at(-1)?.kind !== "hole_out") continue;
    const target = flight.motion.physicalRest.point;
    while (segments[i + 1]?.kind === "walk" && segments[i + 1].holeIndex === flight.holeIndex) {
      staged.push(segments[++i]);
      if (Math.hypot(segments[i].to.x - target.x, segments[i].to.y - target.y) < .01) break;
    }
    if (segments[i + 1]?.greenTask === "collect" || Math.hypot(segments[i].to.x - target.x, segments[i].to.y - target.y) > .01) continue;
    staged.push({ kind: "pause", greenTask: "collect", from: target, to: target, holeIndex: flight.holeIndex,
      holeId: flight.holeId, dur: LIVE.pace.pickup });
  }
  if (staged.length !== segments.length) g.segments = staged;
}

/** Reserve the shared tee, then play ready golf. Only add waits to a fresh
 * itinerary. Each member keeps their walks, shot timings and scored history. */
export function stageGroupTurns(group: Golfer[]) {
  for (const golfer of group) stagePickups(golfer);
  if (group.length < 2) return;
  const players = group.map(golfer => {
    let elapsed = 0;
    const turns = [];
    const waits = new Map<number, number>();
    const markers = new Set<number>();
    for (let i = golfer.segIndex; i < golfer.segments.length; i++) {
      const flight = golfer.segments[i], address = golfer.segments[i - 1];
      if (flight.motion && address?.kind === "pause" && !address.concession && i > golfer.segIndex) {
        let clear = 0;
        if (flight.motion.events.at(-1)?.kind === "hole_out") {
          let next = i + 1;
          while (golfer.segments[next]?.kind === "walk" && golfer.segments[next].holeIndex === flight.holeIndex) {
            clear += golfer.segments[next++].dur;
          }
          if (golfer.segments[next]?.greenTask === "collect") clear += golfer.segments[next].dur;
          else clear = 0;
        }
        turns.push({ i, start: elapsed - address.dur, end: elapsed + flight.dur + clear, hole: flight.holeIndex,
          tee: flight.motion.identity.shotNumber === 1 });
      }
      elapsed += flight.dur;
    }
    return { golfer, turns, waits, markers, delay: 0, cursor: 0 };
  });
  // No global lock across groups. Ready times include each player's actual
  // travel and earlier waits, including different tees and mobility modes.
  const holes = new Set(players.flatMap(p => p.turns.map(t => t.hole)));
  for (const hole of [...holes].sort((a, b) => a - b)) {
    const cohort = players.filter(p => p.turns[p.cursor]?.hole === hole && p.cursor < p.turns.length);
    let free = 0;
    const putts: { player: Golfer; roll: Segment; end: number }[] = [];
    const play = (p: typeof players[number]) => {
      const turn = p.turns[p.cursor++];
      const arrival = turn.start + p.delay, roll = p.golfer.segments[turn.i];
      let delay = Math.max(0, free - arrival);
      // Keep the coin down for the whole turn, even after the other ball
      // falls and its owner goes to the cup. Leave time for the return.
      if (delay > 0 && roll.motion?.identity.club === "Putter" && putts.some(other =>
        other.player !== p.golfer && other.end > arrival && crossesPuttingLine(roll.from, other.roll.motion))) {
        p.markers.add(turn.i - 1);
        delay += .82;
      }
      if (delay > 1e-8) {
        p.waits.set(turn.i - 1, delay);
        p.delay += delay;
      }
      free = turn.end + p.delay;
      if (roll.motion?.identity.club === "Putter") putts.push({ player: p.golfer, roll, end: free });
    };
    const ready = (p: typeof players[number]) => p.turns[p.cursor].start + p.delay;
    const tees = cohort.filter(p => p.turns[p.cursor].tee).sort((a,b) => ready(a) - ready(b));
    for (const p of tees) play(p);
    for (const p of tees) {
      const turn = p.turns[p.cursor - 1];
      const wait = free - turn.end - p.delay;
      if (wait > 1e-8) {
        p.waits.set(turn.i + 1, wait);
        p.delay += wait;
      }
    }
    for (;;) {
      const next = cohort.filter(p => p.cursor < p.turns.length && p.turns[p.cursor].hole === hole)
        .sort((a,b) => ready(a) - ready(b))[0];
      if (!next) break;
      play(next);
    }
  }
  for (const { golfer, waits, markers } of players) {
    if (!waits.size) continue;
    const staged: Segment[] = [];
    for (const [i, segment] of golfer.segments.entries()) {
      const wait = waits.get(i);
      if (wait) staged.push({ ...(markers.has(i) ? { greenTask: "mark" as const } : {}), kind: "pause", from: segment.from, to: segment.from, dur: wait,
        holeId: segment.holeId, holeIndex: segment.holeIndex });
      staged.push(segment);
    }
    golfer.segments = staged;
  }
}
