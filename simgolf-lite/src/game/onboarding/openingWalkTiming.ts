import { openingPairRoutes, pairWalkingMs, pickupRetreat, reserveMark } from "../render/openingGolfers";
import { walkPathAuthority } from "../live/walkPath";
import type { Course } from "../models/types";
import type { InvitedPreviewEvidence } from "./invitedPreview";
import { openingShots, projectOpeningTurn, type OpeningPlaybackFrame, type OpeningShotMarker } from "./openingDemo";

export function routeTime(course: Course, marker: OpeningPlaybackFrame) {
  const routes = openingPairRoutes(marker, course, {
    walkable: walkPathAuthority(course).isWalkable, rotation: 0, surfaceHeightAt: () => 0,
  });
  return pairWalkingMs(routes);
}

// Cache the clocks, never the evidence or a camera-specific projection.
// A new layout, visit or playback rate gets a fresh set of routed timings.
const plans = new WeakMap<InvitedPreviewEvidence, { course: Course; rate: number; shots: OpeningShotMarker[] }>();

export function routedOpeningShots(evidence: InvitedPreviewEvidence | null, course?: Course, rate = 1) {
  if (!evidence || !course) return openingShots(evidence);
  const cached = plans.get(evidence);
  if (cached?.course === course && cached.rate === rate) return cached.shots;
  const shots = openingShots(evidence);
  const ground = { walkable: walkPathAuthority(course).isWalkable, rotation: 0 as const, surfaceHeightAt: () => 0 };
  let previous: ReturnType<typeof openingPairRoutes> | undefined;
  for (const [index, shot] of shots.entries()) {
    if (!shot.pair) continue;
    const frame = projectOpeningTurn(evidence, shots, index, 0)!;
    let routes = openingPairRoutes(frame, course, ground);
    const { start, end } = shot.pair;
    const seat = end.findIndex((p, i) => p.markedFor && !start[i].marked);
    const mark = end[seat];
    const wait = mark && routes.get(mark.golferId);
    if (mark?.markedFor && wait && !wait.route && wait.from.x === wait.to.x && wait.from.y === wait.to.y) {
      const frames = Array.from({ length: mark.markedFor.length + 1 }, (_, i) =>
        projectOpeningTurn(evidence, shots, index + i, 0)!);
      reserveMark(frames, seat, course, ground);
      if (mark.markWait) routes = openingPairRoutes(frame, course, ground);
    }
    shot.pairWalkMs = pairWalkingMs(routes) * rate;
    if (index === shots.length - 2) previous = routes;
    if (index !== shots.length - 1 || !previous) continue;
    const before = shots[index - 1];
    const out = previous.get(before.golferId), incoming = previous.get(shot.golferId), last = routes.get(shot.golferId);
    if (out && incoming && last && before.pair) {
      const point = pickupRetreat(out, incoming, last, course, ground);
      if (point) {
        // The next start shares the preceding end. Include the final station
        // so an excursion or the next walk starts where the golfer stood.
        for (const stations of [before.pair.end, shot.pair.end]) {
          const finished = stations.find(p => p.golferId === before.golferId && p.finished);
          if (finished) finished.retreat = point;
        }
      }
    }
  }
  plans.set(evidence, { course, rate, shots });
  return shots;
}
