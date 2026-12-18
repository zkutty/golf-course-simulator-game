import type { Course, World } from "../models/types";
import { resolveCourseSetup, samePoint } from "../models/courseSetup";
import { canonicalInvitedPreviewEvidenceId, normalizeInvitedPreviewEvidence, planSelectedPair } from "./invitedPreview";
import { advanceOpeningPlaybackPhase, projectOpeningTurn, openingShots } from "./openingDemo";
import { routedOpeningShots } from "./openingWalkTiming";
import { localHoleEligibility } from "./localHole";

type Pair = NonNullable<ReturnType<typeof planSelectedPair>>;
type LocalScore = { name: string; strokes: number };

/** Separate from the public tee sheet, ledger and one-time invitation. A
 * practice pair has no financial authority and never settles a public day. */
export interface LocalPractice {
  version: 1;
  holeIndex: number;
  holeId: string;
  open: boolean;
  visits: number;
  lastScores: LocalScore[];
  pair: Pair | null;
  cursor: number;
  phase: number;
  reason?: string;
}

export function localPracticeView(session?: LocalPractice, course?: Course) {
  if (!session) return null;
  const { holeIndex, open, visits, lastScores, reason, pair, cursor, phase } = session;
  return {
    status: { holeIndex, open, visits, lastScores, reason, playing: !!pair,
      playingNames: pair?.evidence.group.map(golfer => golfer.name) },
    marker: pair ? projectOpeningTurn(pair.evidence, routedOpeningShots(pair.evidence, course), cursor, phase) : null,
  };
}

export function startLocalPractice(course: Course, world: World, holeIndex: number, previous?: LocalPractice): LocalPractice | undefined {
  const safety = localHoleEligibility(course, holeIndex);
  if (!safety.canOpen) return;
  const holeId = course.holes[holeIndex].id ?? `hole-${holeIndex + 1}`;
  const same = previous?.holeId === holeId && previous.holeIndex === holeIndex;
  if (previous?.pair) {
    if (!same || previous.reason) return;
    return { ...previous, open: true };
  }
  const visits = same ? previous.visits : 0;
  const pair = planSelectedPair(course, world, holeIndex, true, { par: safety.par, visits: visits + 1 });
  if (!pair) return;
  return { version: 1, holeIndex, holeId, open: true, pair, visits, lastScores: same ? previous.lastScores : [], cursor: 0, phase: 0 };
}

export function closeLocalPractice(session: LocalPractice, reason?: string) {
  session.open = false;
  session.reason = reason;
}

/** Lock the current swing and all previous outcomes, including relief and
 * any committed putting sequence. Only future swings can read the new lie.
 * If a marker moved or the route closed, finish the pair on its saved plan. */
export function reconcileLocalPractice(session: LocalPractice, course: Course, world: World) {
  const { holeIndex, pair } = session;
  if (!pair || session.reason) return;
  const safety = localHoleEligibility(course, holeIndex);
  if (!safety.canOpen) return closeLocalPractice(session, safety.blockers[0]);
  const hole = course.holes[holeIndex];
  const setup = resolveCourseSetup(hole, "member", course.activePinRotation ?? "A");
  const { evidence, outcomes } = pair;
  if ((hole.id ?? `hole-${holeIndex + 1}`) !== session.holeId
    || !samePoint(setup.tee, evidence.group[0].shots[0].from)
    || !samePoint(setup.pin, evidence.playback?.pin)) {
    return closeLocalPractice(session, "The markers moved. Reopen after this pair finishes.");
  }
  const played = openingShots(evidence).slice(0, session.cursor + 1);
  const committed = outcomes.map((rows, index) => {
    const ids = new Set(played.filter(row => row.golferId === evidence.group[index].id).map(row => row.shotId));
    return rows.filter(row => ids.has(row.id));
  });
  const next = planSelectedPair(course, world, holeIndex, true, { par: evidence.group[0].par, visits: session.visits + 1, committed });
  if (!next) return closeLocalPractice(session, "Check the route before reopening.");
  const turns = openingShots(next.evidence);
  if (played.some((row, i) => row.shotId !== turns[i]?.shotId || row.golferId !== turns[i]?.golferId)) {
    return closeLocalPractice(session, "The route changed. Reopen after this pair finishes.");
  }
  // A different number of future strokes must not reroll a golfer's name.
  next.evidence.group.forEach((golfer, i) => { golfer.name = evidence.group[i].name; });
  const { id: _id, ...receipt } = next.evidence;
  next.evidence.id = canonicalInvitedPreviewEvidenceId(receipt);
  session.pair = next;
}

export function advanceLocalPractice(session: LocalPractice, course: Course, world: World, elapsedMs: number, speed: number) {
  if (!session.pair || elapsedMs <= 0 || speed <= 0) return;
  const shots = routedOpeningShots(session.pair.evidence, course);
  session.phase = advanceOpeningPlaybackPhase(shots, session.cursor, session.phase, elapsedMs, speed);
  if (session.phase < 1) return;
  session.phase = 0;
  if (++session.cursor < shots.length) return;
  session.visits++;
  session.lastScores = session.pair.evidence.group.map(({ name, strokes }) => ({ name, strokes }));
  session.pair = null;
  session.cursor = 0;
  if (session.open) {
    const next = startLocalPractice(course, world, session.holeIndex, session);
    if (next && next.holeId === session.holeId) session.pair = next.pair;
    else closeLocalPractice(session, "Check the route before reopening.");
  }
}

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
