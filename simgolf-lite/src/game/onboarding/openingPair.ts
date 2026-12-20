import { crossesPuttingLine } from "../greens/ballMarker";
import type { Point } from "../models/types";
import type { InvitedPreviewEvidence } from "./invitedPreview";
import type { OpeningShotMarker } from "./openingDemo";

/** World-space anchors. The renderer chooses supported feet beside the lies.
 * A waiting player's ball can be down the fairway while both are on the tee. */
export interface OpeningStation {
  golferId: string;
  lie: Point;
  aim?: Point;
  ball?: Point;
  marked?: boolean;
  /** Consecutive putts played while this one coin stays on the green. */
  markedFor?: { lie: Point; aim: Point }[];
  /** One supported wait from the reach through the last protected putt. */
  markWait?: Point;
  finished: boolean;
  /** First finisher's waiting spot through the last pickup and next departure. */
  retreat?: Point;
  /** The first finisher steps clear of every remaining address just once. */
  remaining?: { lie: Point; aim: Point }[];
}

export interface OpeningPair {
  /** The previous green when the next address is on another hole. */
  startPin?: Point;
  pin: Point;
  start: OpeningStation[];
  end: OpeningStation[];
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Preserve each player's recorded order. Both tee first, then the player
 * away plays, with invitation order breaking ties. No new simulation. */
export function pairPlay(evidence: InvitedPreviewEvidence, receipts: OpeningShotMarker[], pin: Point) {
  const queues = evidence.group.map(golfer => receipts.filter(row => row.golferId === golfer.id).flatMap((row, i) => {
    const putts = golfer.scoreEvidence?.swings[i]?.putts ?? [];
    const strokes: OpeningShotMarker[] = [row];
    for (const motion of putts) {
      const { shotId, shotNumber, club } = motion.identity;
      strokes.push({
        ...row, shotId,
        shot: {
          id: shotId, shotNumber, club, intent: "approach", penaltyStrokes: 0,
          from: motion.from.point, landing: motion.landing.point, rest: motion.physicalRest.point,
          lieAfter: motion.events.at(-1)?.kind === "hole_out" ? "cup" : motion.groundRestTerrain ?? "green",
          motion, contact: "green",
        },
      });
    }
    return strokes;
  })).filter(queue => queue.length);
  const order: OpeningShotMarker[] = [];
  const cursors = queues.map(() => 0);
  const stations: OpeningStation[][] = [];
  while (true) {
    let active = cursors.indexOf(0);
    const teeing = active !== -1;
    if (!teeing) {
      let farthest = -1;
      for (const [i, queue] of queues.entries()) {
        const next = queue[cursors[i]];
        if (!next) continue;
        const away = distance(next.shot.from, pin);
        if (away > farthest) { active = i; farthest = away; }
      }
    }
    const putt = queues[active]?.[cursors[active]]?.shot;
    stations.push(queues.map((queue, i) => {
      const next = queue[cursors[i]]?.shot;
      const last = queue[cursors[i] - 1]?.shot;
      const holed = last?.motion ? last.motion.events.at(-1)?.kind === "hole_out" : last?.lieAfter === "cup";
      return {
        golferId: queue[0].golferId,
        lie: teeing ? queue[0].shot.from : next?.from ?? last.rest,
        aim: active === i && next ? next.club === "Putter" ? next.rest : next.landing : undefined,
        ball: last && !holed && !["water", "wetland", "out_of_bounds", "out_of_play"].includes(last.lieAfter) ? last.rest : undefined,
        marked: i !== active && !!next && last?.lieAfter === "green" && !last.penaltyStrokes &&
          !putt?.penaltyStrokes && crossesPuttingLine(last.rest, putt?.motion),
        finished: !next,
      };
    }));
    if (active === -1) break;
    order.push(queues[active][cursors[active]++]);
  }
  // Annotate only uninterrupted marks. A seek into the second putt must
  // recover the same presentation as watching the first one through.
  for (let start = 0; start < stations.length; start++) {
    const seat = stations[start].findIndex(p => p.marked);
    if (seat < 0 || !stations[start + 1]?.[seat].marked) continue;
    let end = start + 2;
    while (stations[end]?.[seat].marked) end++;
    const turns = stations.slice(start, end);
    const putts = turns.flatMap(turn => turn.flatMap(p => p.aim ? [{ lie: p.lie, aim: p.aim }] : []));
    for (const turn of turns) turn[seat].markedFor = putts;
    start = end - 1;
  }
  const firstOut = stations.findIndex(stage => stage.some(p => p.finished));
  if (firstOut >= 0) {
    const player = stations[firstOut].findIndex(p => p.finished);
    const after = stations.slice(firstOut);
    const remaining = after.flatMap(stage => stage.flatMap(p => p.aim ? [{ lie: p.lie, aim: p.aim }] : []));
    for (const stage of after) stage[player].remaining = remaining;
  }
  return order.map((marker, i) => ({
    ...marker, pair: { pin, start: stations[i], end: stations[i + 1] },
  }));
}

export function pairTravel(pair: OpeningPair) {
  return Math.max(...pair.start.map(({ lie }, i) => distance(lie, pair.end[i].lie)));
}
