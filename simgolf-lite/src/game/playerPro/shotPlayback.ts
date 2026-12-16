import type { PlayerShotTrace } from "../models/playerProTypes";
/** Presentation-only cursor. Scores, shot outcomes and RNG never depend on it. */
export interface PlayerShotPresentationV1 {
  version: 1;
  shotId: string;
  progress: number;
}
export interface PlayerShotPlaybackFrame {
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

/** One normalized save cursor, with independent stroke clocks and contacts. */
export function playerStrokeTimeline(shot: PlayerShotTrace) {
  const strokes = [shot.sharedOutcome?.motion, ...(shot.greenPutting?.strokes ?? [])];
  const durations = strokes.map((motion, index) => index === 0 ? playerShotDurationMs(shot.club, shot.carryYards)
    : puttPresentationMs(motion?.groundTiming?.steps.at(-1)));
  const totalMs = durations.reduce((sum, duration) => sum + duration, 0);
  let offset = 0;
  const spans = durations.map((ms) => {
    const start = offset / totalMs;
    offset += ms;
    return { start, end: offset / totalMs };
  });
  const indexAt = (progress: number) => progress >= 1 ? spans.length - 1 : spans.findIndex(span => span.end > progress);
  return { strokes, spans, totalMs, indexAt };
}
