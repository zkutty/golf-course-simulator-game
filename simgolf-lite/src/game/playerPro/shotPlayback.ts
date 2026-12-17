import type { PlayerRoundCourseSnapshot, PlayerShotTrace } from "../models/playerProTypes";
import { isValidRetainedShotMotionV1, type RetainedShotMotionV1 } from "../rules/shotMotion";
/** Presentation-only cursor. Scores, shot outcomes and RNG never depend on it. */
export interface PlayerShotPresentationV1 {
  version: 1;
  shotId: string;
  progress: number;
}
export interface PlayerPuttTransition {
  phase: "walk" | "turn" | "settle";
  progress: number;
  fromStrokeIndex: number;
  walkProgress: number;
  turnProgress: number;
}
export interface PlayerShotPlaybackFrame {
  /** Locomotion before the indexed putt; the ball remains at that putt's from. */
  transition?: PlayerPuttTransition;
  /** Index zero is the parent swing. Saved progress always spans the whole sequence. */
  strokeIndex?: number;
  strokeProgress?: number;
  shotId: string;
  progress: number;
  motionProgress: number;
  addressing: boolean;
  complete: boolean;
}
export const PLAYER_SHOT_CONTACT_FRACTION = .18;
export function isPlayerShotPresentation(value: unknown, shotId: string): value is PlayerShotPresentationV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Partial<PlayerShotPresentationV1>;
  return Object.keys(v).length === 3 && v.version === 1 && v.shotId === shotId
    && typeof v.progress === "number" && Number.isFinite(v.progress) && v.progress >= 0 && v.progress <= 1;
}
/** Preserve the relative pace of lags and tap-ins at watchable game speed. */
export function puttPresentationMs(steps: number | undefined): number {
  return steps == null ? 1800 : Math.round(1250 + Math.min(2200, steps * 32));
}
export function playerShotDurationMs(club: string, carryYards: number): number {
  return club === "Putter" ? 1800 : Math.max(2200, Math.min(5000, 2000 + Math.max(0, carryYards) * 7));
}
export function playerShotPlaybackFrame(shotId: string, progress: number): PlayerShotPlaybackFrame {
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  return { shotId, progress: p, motionProgress: Math.max(0, (p - PLAYER_SHOT_CONTACT_FRACTION) / (1 - PLAYER_SHOT_CONTACT_FRACTION)),
    addressing: p < PLAYER_SHOT_CONTACT_FRACTION, complete: p === 1 };
}
export function advancePlayerShotPresentation(cursor: PlayerShotPresentationV1, elapsedMs: number, durationMs: number, paused = false): PlayerShotPresentationV1 {
  if (paused || !Number.isFinite(elapsedMs) || elapsedMs <= 0 || !Number.isFinite(durationMs) || durationMs <= 0) return cursor;
  return { ...cursor, progress: Math.min(1, cursor.progress + Math.min(elapsedMs, 100) / durationMs) };
}

/** Only short, continuous retained putts on verified green/fringe get locomotion. */
function puttWalkMs(previous: RetainedShotMotionV1 | undefined, next: RetainedShotMotionV1 | undefined,
  course?: PlayerRoundCourseSnapshot): number {
  if (!course || !isValidRetainedShotMotionV1(previous) || !isValidRetainedShotMotionV1(next)
    || previous.identity.club !== "Putter" || next.identity.club !== "Putter"
    || previous.identity.holeId !== next.identity.holeId || previous.flight || next.flight
    || previous.reliefPosition || next.reliefPosition || previous.events.some(event => event.kind === "hole_out")
    || Math.hypot(previous.physicalRest.point.x - next.from.point.x, previous.physicalRest.point.y - next.from.point.y) > 1e-6
    || Math.abs(previous.physicalRest.heightYards - next.from.heightYards) > 1e-6) return 0;
  const from = previous.from.point, to = next.from.point;
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const yards = distance * course.yardsPerTile;
  if (distance < .025 || distance > 4 || !Number.isFinite(yards) || yards > 24) return 0;
  // Check every crossed tile, including a short diagonal clip at a corner.
  const cuts = [0, 1];
  for (const axis of ["x", "y"] as const) {
    const delta = to[axis] - from[axis];
    if (!delta) continue;
    for (let boundary = Math.floor(Math.min(from[axis], to[axis])) + 1;
      boundary <= Math.max(from[axis], to[axis]); boundary++) cuts.push((boundary - from[axis]) / delta);
  }
  cuts.sort((a, b) => a - b);
  const samples = [...cuts, ...cuts.slice(1).map((cut, index) => (cuts[index]! + cut) / 2)];
  for (const t of samples) {
    const tx = Math.floor(from.x + (to.x - from.x) * t), ty = Math.floor(from.y + (to.y - from.y) * t);
    if (tx < 0 || ty < 0 || tx >= course.width || ty >= course.height
      || !["green", "fairway"].includes(course.tiles[ty * course.width + tx]!)) return 0;
  }
  for (const obstacle of course.obstacles) {
    const t = Math.max(0, Math.min(1, ((obstacle.x - from.x) * (to.x - from.x)
      + (obstacle.y - from.y) * (to.y - from.y)) / (distance * distance)));
    if (Math.hypot(obstacle.x - from.x - (to.x - from.x) * t, obstacle.y - from.y - (to.y - from.y) * t) < .45) return 0;
  }
  return Math.round(Math.max(650, Math.min(1900, yards * 85)));
}

/** One normalized save cursor, with independent stroke clocks and contacts. */
export function playerStrokeTimeline(shot: PlayerShotTrace, course?: PlayerRoundCourseSnapshot) {
  const strokes = [shot.sharedOutcome?.motion, ...(shot.greenPutting?.strokes ?? [])];
  const durations = strokes.map((motion, index) => index === 0 ? playerShotDurationMs(shot.club, shot.carryYards)
    : puttPresentationMs(motion?.groundTiming?.steps.at(-1)));
  const walks = strokes.map((motion, index) => index ? puttWalkMs(strokes[index - 1], motion, course) : 0);
  const transitionDurations = walks.map(walk => walk ? walk + 220 + 180 : 0);
  // V1 progress keeps its original stroke boundaries and event positions. Only
  // elapsed time through the first part of the next address is stretched.
  const normalizedMs = durations.reduce((sum, duration) => sum + duration, 0);
  const prefix = .12;
  const elapsedDurations = durations.map((duration, index) => transitionDurations[index]
    ? duration * (1 - prefix) + transitionDurations[index]! : duration);
  const totalMs = elapsedDurations.reduce((sum, duration) => sum + duration, 0);
  let offset = 0, elapsedOffset = 0;
  const spans = durations.map((ms, index) => {
    const start = offset / normalizedMs, elapsedStart = elapsedOffset;
    offset += ms;
    elapsedOffset += elapsedDurations[index]!;
    const end = offset / normalizedMs;
    return { start, contact: start + (end - start) * PLAYER_SHOT_CONTACT_FRACTION, strokeStart: start + (transitionDurations[index] ? prefix * (end - start) : 0), end, elapsedStart, elapsedEnd: elapsedOffset };
  });
  const indexAt = (progress: number) => progress >= 1 ? spans.length - 1 : Math.max(0, spans.findIndex(span => span.end > progress));
  const elapsedAt = (progress: number) => {
    const index = indexAt(progress), span = spans[index]!;
    const local = Math.max(0, Math.min(1, (progress - span.start) / (span.end - span.start)));
    const duration = transitionDurations[index]!;
    return span.elapsedStart + (!duration ? local * durations[index]!
      : local < prefix ? local / prefix * duration : duration + (local - prefix) * durations[index]!);
  };
  const progressAt = (elapsedMs: number) => {
    if (elapsedMs >= totalMs) return 1;
    const index = Math.max(0, spans.findIndex(span => span.elapsedEnd > elapsedMs)), span = spans[index]!;
    const elapsed = Math.max(0, elapsedMs - span.elapsedStart), duration = transitionDurations[index]!;
    const local = !duration ? elapsed / durations[index]!
      : elapsed < duration ? elapsed / duration * prefix : prefix + (elapsed - duration) / durations[index]!;
    return span.start + local * (span.end - span.start);
  };
  const transitionAt = (progress: number): PlayerPuttTransition | undefined => {
    const index = indexAt(progress), span = spans[index]!;
    const duration = transitionDurations[index]!;
    if (!duration || progress < span.start || progress >= span.strokeStart) return undefined;
    const elapsed = elapsedAt(progress) - span.elapsedStart, walk = walks[index]!;
    const phase = elapsed < walk ? "walk" : elapsed < walk + 220 ? "turn" : "settle";
    const t = Math.max(0, Math.min(1, elapsed / walk));
    return { phase, progress: elapsed / duration, fromStrokeIndex: index - 1,
      walkProgress: t * t * (3 - 2 * t), turnProgress: Math.max(0, Math.min(1, (elapsed - walk) / 220)) };
  };
  return { strokes, spans, totalMs, indexAt, transitionAt, elapsedAt, progressAt };
}
