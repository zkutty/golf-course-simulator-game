import { crossesPuttingLine } from "../greens/ballMarker";
import type { World } from "../models/types";
import type { Golfer, Segment } from "./types";
import { LIVE } from "./liveConfig";

// A normal tap-in walk can be shorter than a single display tick. Schedule
// the pickup once, before reserving shared turns, only on fresh itineraries.
// A loaded round continues using its existing segments and cursor.
function stageStrokes(g: Golfer, relaxed: boolean, pace: number) {
  const segments = g.segments;
  const staged: Segment[] = [];
  for (let i = 0; i < segments.length; i++) {
    const flight = segments[i];
    staged.push(flight);
    // The slower Relaxed clock already gives the normal address over a
    // second. Cap only the added full-swing windup before reserving turns.
    // Keep the launch-to-rest duration, walks and past segments intact.
    if (relaxed && i > g.segIndex && flight.kind === "flight" && flight.shot === "swing"
        && flight.motion && flight.motion.identity.club !== "Chip") {
      const address = segments[i - 1];
      // Admission has already applied the weather multiplier to pauses,
      // but never to the flight. Compare both in fair-weather minutes.
      const windup = address.dur / pace;
      if (address.kind === "pause" && !address.concession && !address.greenTask
          && address.holeIndex === flight.holeIndex && windup > LIVE.pace.swingPause
          && Math.abs(windup - (windup + flight.dur) * LIVE.pace.fullSwingWindupFraction) < 1e-8) {
        address.dur = LIVE.pace.swingPause * pace;
      }
    }
    if (i < g.segIndex || flight.kind !== "flight" || !flight.motion || flight.motion.reliefPosition ||
        flight.motion.events.at(-1)?.kind !== "hole_out") continue;
    const target = flight.motion.physicalRest.point;
    while (segments[i + 1]?.kind === "walk" && segments[i + 1].holeIndex === flight.holeIndex) {
      staged.push(segments[++i]);
      if (Math.hypot(segments[i].to.x - target.x, segments[i].to.y - target.y) < .01) break;
    }
    const arrived = segments[i] === flight ? flight.from : segments[i].to;
    if (segments[i + 1]?.greenTask === "collect" || Math.hypot(arrived.x - target.x, arrived.y - target.y) > .01) continue;
    staged.push({ kind: "pause", greenTask: "collect", from: target, to: target, holeIndex: flight.holeIndex,
      holeId: flight.holeId, dur: LIVE.pace.pickup });
  }
  if (staged.length !== segments.length) g.segments = staged;
}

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
 * itinerary. Each member keeps their walks, flights and scored history. */
export function stageGroupTurns(group: Golfer[], profile?: World["experienceProfile"], pace = 1) {
  for (const golfer of group) {
    stageStrokes(golfer, profile === "relaxed" && !golfer.tournamentId && !golfer.tournamentEntrantId, pace);
  }
  if (group.length < 2) return;
  const together = profile === "relaxed" && group.every(g => g.holePar.length === 18 && !g.tournamentId && !g.tournamentEntrantId);
  const players = group.map(golfer => {
    let elapsed = 0;
    const turns = [];
    const close = finishOuts(golfer);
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
        turns.push({ i, start: elapsed - address.dur, end: elapsed + flight.dur, hole: flight.holeIndex, clear,
          finish: close.has(flight.motion.identity.shotId), tee: flight.motion.identity.shotNumber === 1 });
      }
      elapsed += flight.dur;
    }
    return { golfer, turns, waits, markers, delay: 0, cursor: 0 };
  });
  // No global lock across groups. Ready times include each player's actual
  // travel and earlier waits, including different tees and mobility modes.
  const holes = new Set(players.flatMap(p => p.turns.map(t => t.hole)));
  // A short transfer can put the first player on the next tee while the
  // last partner is still putting. Keep the same reservation across holes.
  let free = 0;
  for (const hole of [...holes].sort((a, b) => a - b)) {
    const cohort = players.filter(p => p.turns[p.cursor]?.hole === hole && p.cursor < p.turns.length);
    let cupReady = free;
    let lastVacating = false;
    const vacating: { player: Golfer; roll: Segment; end: number }[] = [];
    const putts: { player: Golfer; roll: Segment; strokeEnd: number; pickupEnd: number }[] = [];
    const play = (p: typeof players[number]) => {
      const turn = p.turns[p.cursor++];
      const arrival = turn.start + p.delay, roll = p.golfer.segments[turn.i];
      // An occupied spot near the address delays the next turn. Leave
      // distant balls on the ready-golf schedule as the finisher collects.
      let readyAt = free;
      for (const other of vacating) {
        if (other.player !== p.golfer
          && Math.hypot(other.roll.to.x - roll.from.x, other.roll.to.y - roll.from.y) < .83) {
          readyAt = Math.max(readyAt, other.end);
        }
      }
      const club = roll.motion?.identity.club;
      let delay = Math.max(0, readyAt - arrival);
      // A ball marked because it lies on an upcoming putt line stays marked
      // through that stroke and pickup. Leave time for the replacement.
      if (club === "Putter") {
        let replaceAfter = arrival;
        for (const other of putts) {
          if (other.player !== p.golfer && other.strokeEnd > arrival && crossesPuttingLine(roll.from, other.roll.motion)) {
            replaceAfter = Math.max(replaceAfter, other.pickupEnd);
          }
        }
        if (replaceAfter > arrival) {
          p.markers.add(turn.i - 1);
          delay = Math.max(readyAt, replaceAfter) - arrival + .82;
        }
      }
      if (delay > 1e-8) {
        p.waits.set(turn.i - 1, delay);
        p.delay += delay;
      }
      free = turn.end + p.delay;
      const holed = roll.motion?.events.at(-1)?.kind === "hole_out";
      const short = (club === "Putter" || club === "Chip")
        && Math.hypot(roll.to.x - roll.from.x, roll.to.y - roll.from.y) < 1.6;
      const clearance = holed ? Math.max(.35, turn.clear) : short ? .15 : 0;
      lastVacating = clearance > 0;
      if (lastVacating) vacating.push({ player: p.golfer, roll, end: free + clearance });
      if (club === "Putter") putts.push({ player: p.golfer, roll, strokeEnd: free, pickupEnd: free + turn.clear });
      if (turn.clear > 0) cupReady = Math.max(cupReady, free + turn.clear);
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
      if (!lastVacating && next.cursor > firstFollow) free += .18;
    }
    free = Math.max(free, cupReady);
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
