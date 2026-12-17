import type { Golfer, Segment } from "./types";

// A short leave keeps the same player at the cup. Measure it from the
// retained pin and scale, independent of the result of the following putt.
function finishOuts(golfer: Golfer) {
  const ids = new Set<string>();
  if (golfer.tournamentId) return ids;
  for (const { greenPutting } of golfer.shotOutcomes ?? []) {
    const { cup, strokes } = greenPutting ?? {};
    if (!cup || !strokes) continue;
    for (let i = 1; i < strokes.length; i++) {
      const next = strokes[i], lie = next.from.point;
      if (strokes[i - 1].groundRestTerrain === "green"
        && Math.hypot(lie.x - cup.x, lie.y - cup.y) * next.units.yardsPerTile * 3 <= 4) {
        ids.add(next.identity.shotId);
      }
    }
  }
  return ids;
}

/** Reserve the shared tee, then play ready golf. Only add waits to a fresh
 * itinerary. Each member keeps their walks, shot timings and scored history. */
export function stageGroupTurns(group: Golfer[]) {
  if (group.length < 2) return;
  const players = group.map(golfer => {
    let elapsed = 0;
    const turns = [];
    const close = finishOuts(golfer);
    const waits = new Map<number, number>();
    for (let i = golfer.segIndex; i < golfer.segments.length; i++) {
      const flight = golfer.segments[i], address = golfer.segments[i - 1];
      if (flight.motion && address?.kind === "pause" && !address.concession && i > golfer.segIndex) {
        turns.push({ i, start: elapsed - address.dur, end: elapsed + flight.dur, hole: flight.holeIndex,
          finish: close.has(flight.motion.identity.shotId), tee: flight.motion.identity.shotNumber === 1 });
      }
      elapsed += flight.dur;
    }
    return { golfer, turns, waits, delay: 0, cursor: 0 };
  });
  // No global lock across groups. Ready times include each player's actual
  // travel and earlier waits, including different tees and mobility modes.
  const holes = new Set(players.flatMap(p => p.turns.map(t => t.hole)));
  // A short transfer can put the first player on the next tee while the
  // last partner is still putting. Keep the same reservation across holes.
  let free = 0;
  for (const hole of [...holes].sort((a, b) => a - b)) {
    const cohort = players.filter(p => p.turns[p.cursor]?.hole === hole && p.cursor < p.turns.length);
    let vacating: { golfer: Golfer; stroke: Segment; minutes: number } | undefined;
    const play = (p: typeof players[number]) => {
      const turn = p.turns[p.cursor++];
      const stroke = p.golfer.segments[turn.i];
      // Allow the previous player to collect the ball or step aside after
      // a short miss. Travel time already spent walking counts toward this.
      if (vacating && vacating.golfer !== p.golfer
        && Math.hypot(vacating.stroke.to.x - stroke.from.x, vacating.stroke.to.y - stroke.from.y) < .83) {
        free += vacating.minutes;
      }
      const holed = stroke.motion?.events.at(-1)?.kind === "hole_out";
      const club = stroke.motion?.identity.club;
      const short = (club === "Putter" || club === "Chip")
        && Math.hypot(stroke.to.x - stroke.from.x, stroke.to.y - stroke.from.y) < 1.6;
      vacating = holed || short ? { golfer: p.golfer, stroke, minutes: holed ? .35 : .15 } : undefined;
      const delay = Math.max(0, free - turn.start - p.delay);
      if (delay > 1e-8) {
        p.waits.set(turn.i - 1, delay);
        p.delay += delay;
      }
      free = turn.end + p.delay;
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
      // Keep the normal walk and address, including after a second miss.
      // A long detour or service stop gives the floor back to ready golf.
      const firstFollow = next.cursor;
      while (next.turns[next.cursor]?.finish && next.turns[next.cursor].hole === hole
        && ready(next) - free <= .65) {
        const last = next.turns[next.cursor - 1], follow = next.turns[next.cursor];
        const legs = next.golfer.segments.slice(last.i + 1, follow.i - 1);
        if (last.hole !== hole || legs.some(leg => leg.kind !== "walk")) break;
        free += .2; // A brief reset at the ball, too short for a sideline wait.
        play(next);
      }
      // Let the finisher step clear before a partner takes their stance.
      if (!vacating && next.cursor > firstFollow) free += .18;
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
