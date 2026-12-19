import { normalizeInvitedPreviewEvidence } from "./invitedPreview";
import type { LocalPractice } from "./localPractice";
import { openingShots } from "./openingDemo";

// Save validation reads recorded turns without loading the walking renderer.
/** A malformed practice supplement must not invalidate the public save. */
export function normalizeLocalPractice(input: unknown, validOutcome: (value: unknown) => boolean): LocalPractice | undefined {
  if (!input || typeof input !== "object") return;
  const s = input as LocalPractice;
  if (s.version !== 1 || !Number.isSafeInteger(s.holeIndex) || s.holeIndex < 0 || typeof s.holeId !== "string"
    || typeof s.open !== "boolean" || !Number.isSafeInteger(s.visits) || s.visits < 0
    || (s.reason != null && typeof s.reason !== "string")
    || !Number.isSafeInteger(s.cursor) || s.cursor < 0 || !Number.isFinite(s.phase) || s.phase < 0 || s.phase >= 1
    || !Array.isArray(s.lastScores) || s.lastScores.length > 2 || !s.lastScores.every(score => score && typeof score.name === "string"
      && Number.isSafeInteger(score.strokes) && score.strokes >= 1)) return;
  if (!s.pair) return !s.open && !s.cursor && !s.phase ? { ...s, pair: null } : undefined;
  const evidence = normalizeInvitedPreviewEvidence(s.pair.evidence);
  const outcomes = s.pair.outcomes;
  if (!evidence?.playback || evidence.group.length !== 2 || evidence.holeIndex !== s.holeIndex || evidence.holeId !== s.holeId
    || !Array.isArray(outcomes) || outcomes.length !== 2 || outcomes.some((rows, i) => !Array.isArray(rows) || rows.length === 0
      || rows.length !== evidence.group[i].shots.length || rows.some((row, j) => !validOutcome(row) || row.holeId !== s.holeId
        || row.id !== evidence.group[i].shots[j].id || row.shotNumber !== j + 1)) || s.cursor >= openingShots(evidence).length) return;
  return { ...s, pair: { evidence, outcomes } };
}
