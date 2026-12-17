import { GAP, MAX_VISITS, validNeighbor } from "./neighborCursor";
import { stableGolferSeed } from "../live/capabilities";
import type { Course, Point } from "../models/types";
import type { NeighborCursor, PlayerPlayableRound } from "../models/playerProTypes";
import { resolveCourseSetup } from "../models/courseSetup";
import { planSelectedPair } from "../onboarding/invitedPreview";
import { localHoleEligibility } from "../onboarding/localHole";
import { advanceOpeningPlaybackPhase, openingShots, projectOpeningTurn } from "../onboarding/openingDemo";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function plan(course: Course, index: number, par: number, seed: number, visit: number) {
  const pair = planSelectedPair(course, { runSeed: seed }, index, true, { par, visits: visit, golferNamespace: "neighbor-" + index });
  if (!pair) return;
  const shots = openingShots(pair.evidence);
  if (!shots.length || shots.some(row => !row.shot.motion)) return;
  return { evidence: pair.evidence, shots };
}

export interface NeighborGroup {
  course: Course;
  index: number;
  par: number;
  seed: number;
  cursor: NeighborCursor;
  exhausted?: boolean;
  plan: NonNullable<ReturnType<typeof plan>>;
}

/** The public simulation still owns its own tee sheet. Only draw private
 * practice on other open holes of this layout, never a second copy of ours. */
export function startNeighbors(course: Course, round: PlayerPlayableRound, runSeed: number) {
  const home = round.course.holes[round.currentHoleIndex];
  const groups: NeighborGroup[] = [];
  if (!home?.tee || !home.pin || !round.opponent || !round.practicePartner || round.kind !== "exhibition"
    || course.holes.length < 2) return groups;
  const layout = course.layouts?.find(row => row.id === round.course.courseId);
  if (course.layouts?.length && layout?.state !== "open") return groups;
  const occupied = [home.tee, home.pin];
  const candidates = course.holes.flatMap((hole, index) => {
    const id = hole.id ?? `hole-${index + 1}`;
    if (!hole.tee || !hole.green || id === home.id || (layout && !layout.publishedHoleIds.includes(id))) return [];
    const { tee, pin } = resolveCourseSetup(hole, "member", course.activePinRotation ?? "A");
    if (!tee || !pin) return [];
    const near = Math.min(...occupied.flatMap(p => [distance(tee, p), distance(pin, p)]));
    return near <= 36 ? [{ index, id, tee, pin, near }] : [];
  }).sort((a, b) => a.near - b.near);
  for (const { index, id, tee, pin } of candidates) {
    if (groups.length >= 2) break;
    if (occupied.some(p => distance(tee, p) < 4 || distance(pin, p) < 4)) continue;
    const safety = localHoleEligibility(course, index);
    if (!safety.canOpen) continue;
    const seed = stableGolferSeed(`${runSeed}:${round.id}:${id}`, runSeed);
    const saved = Array.isArray(round.neighbors) && round.neighbors.find(row => validNeighbor(row) && row.holeId === id);
    const cursor = saved ? { ...saved } : { holeId: id, visit: 1, turn: 0, phase: 0, waitMs: groups.length * 2700 };
    const first = plan(course, index, safety.par, seed, cursor.visit);
    if (!first) continue;
    if (cursor.turn > first.shots.length) { cursor.turn = 0; cursor.phase = 0; cursor.waitMs = 0; }
    occupied.push(tee, pin);
    groups.push({ course, index, seed, par: safety.par, cursor, plan: first });
  }
  return groups;
}

/** Each group owns its own clock. A rest is shown before a handoff, and
 * a new visit never inherits an old player's strokes or ball. */
export function advanceNeighbor(group: NeighborGroup, dtMs: number) {
  if (group.exhausted) return;
  const c = group.cursor;
  const dt = Number.isFinite(dtMs) ? Math.max(0, Math.min(100, dtMs)) : 0;
  if (dt && c.waitMs > 0) c.waitMs = Math.max(0, c.waitMs - dt);
  else if (dt && c.turn === group.plan.shots.length) {
    const next = c.visit < MAX_VISITS && plan(group.course, group.index, group.par, group.seed, c.visit + 1);
    // A missing retained shot cannot be repaired by re-solving the same
    // deterministic visit on every render frame.
    if (!next) { group.exhausted = true; return; }
    group.plan = next;
    c.visit++; c.turn = 0; c.phase = 0;
  } else if (dt && c.phase >= 1) {
    c.turn++; c.phase = 0;
    if (c.turn === group.plan.shots.length) c.waitMs = GAP;
  } else if (dt) {
    c.phase = advanceOpeningPlaybackPhase(group.plan.shots, c.turn, c.phase, dt, 1.22);
  }
  if (!c.turn && c.waitMs) return;
  const { evidence, shots } = group.plan;
  const marker = projectOpeningTurn(evidence, shots, c.turn, c.phase);
  if (!marker) return;
  const scores = marker.complete ? evidence.group.map(player => ({
    name: player.name, strokes: player.strokes,
    holed: shots.filter(s => s.golferId === player.id).at(-1)?.shot.motion?.events.at(-1)?.kind === "hole_out",
  })) : undefined;
  return { marker, scores, alpha: marker.complete ? Math.min(1, c.waitMs / 800) : 1 };
}
