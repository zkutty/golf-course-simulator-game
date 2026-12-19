import { openingPairRoutes, pairWalkingMs } from "../render/openingGolfers";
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
  for (const [index, shot] of shots.entries()) {
    if (shot.pair) shot.pairWalkMs = routeTime(course, projectOpeningTurn(evidence, shots, index, 0)!) * rate;
  }
  plans.set(evidence, { course, rate, shots });
  return shots;
}
