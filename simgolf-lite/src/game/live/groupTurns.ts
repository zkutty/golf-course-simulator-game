import type { World } from "../models/types";
import type { Golfer, Segment } from "./types";

/** Reserve the shared tee, then play ready golf. Only add waits to a fresh
 * itinerary. Each member keeps their walks, shot timings and scored history. */
export function stageGroupTurns(group: Golfer[], profile?: World["experienceProfile"]) {
  if (group.length < 2) return;
  const together = profile === "relaxed" && group.every(g => g.holePar.length === 18 && !g.tournamentId && !g.tournamentEntrantId);
  const players = group.map(golfer => {
    let elapsed = 0;
    const turns = [];
    const waits = new Map<number, number>();
    for (let i = golfer.segIndex; i < golfer.segments.length; i++) {
      const flight = golfer.segments[i], address = golfer.segments[i - 1];
      if (flight.motion && address?.kind === "pause" && !address.concession && i > golfer.segIndex) {
        turns.push({ i, start: elapsed - address.dur, end: elapsed + flight.dur, hole: flight.holeIndex,
          tee: flight.motion.identity.shotNumber === 1 });
      }
      elapsed += flight.dur;
    }
    return { golfer, turns, waits, delay: 0, cursor: 0 };
  });
  // No global lock across groups. Ready times include each player's actual
  // travel and earlier waits, including different tees and mobility modes.
  const holes = new Set(players.flatMap(p => p.turns.map(t => t.hole)));
  for (const hole of [...holes].sort((a, b) => a - b)) {
    const cohort = players.filter(p => p.turns[p.cursor]?.hole === hole && p.cursor < p.turns.length);
    let free = 0;
    const play = (p: typeof players[number]) => {
      const turn = p.turns[p.cursor++];
      const delay = Math.max(0, free - turn.start - p.delay);
      if (delay > 1e-8) {
        p.waits.set(turn.i - 1, delay);
        p.delay += delay;
      }
      free = turn.end + p.delay;
    };
    const ready = (p: typeof players[number]) => p.turns[p.cursor].start + p.delay;
    const tees = cohort.filter(p => p.turns[p.cursor].tee).sort((a,b) => ready(a) - ready(b));
    // Keep the original departure, but spend gaps before the first drive
    // instead of sending an early player ahead while partners still putt.
    // Each player needs to be ready by the end of all preceding tee slots.
    if (together && hole > 0) {
      let preceding = 0;
      for (const p of tees) {
        const turn = p.turns[p.cursor];
        free = Math.max(free, ready(p) - preceding);
        preceding += turn.end - turn.start;
      }
    }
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
  for (const { golfer, waits } of players) {
    if (!waits.size) continue;
    const staged: Segment[] = [];
    for (const [i, segment] of golfer.segments.entries()) {
      const wait = waits.get(i);
      if (wait) staged.push({ kind: "pause", from: segment.from, to: segment.from, dur: wait,
        holeId: segment.holeId, holeIndex: segment.holeIndex });
      staged.push(segment);
    }
    golfer.segments = staged;
  }
}
