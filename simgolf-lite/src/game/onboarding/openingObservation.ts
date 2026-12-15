import type { InvitedPreviewEvidence, InvitedPreviewGolferEvidence, InvitedPreviewShotEvidence } from "./invitedPreview";
import { freezeOpeningContext, openingRiskLeave, openingShotId, type OpeningComparison, type OpeningDemo } from "./openingDemo";

export const openingLies = ["tee", "fairway", "green", "cup", "rough", "deep_rough", "sand", "waste_area", "water", "wetland", "path", "out_of_bounds"] as const;
type OpeningLie = (typeof openingLies)[number];

function knownLie(shot: InvitedPreviewShotEvidence | undefined): shot is InvitedPreviewShotEvidence & { lieAfter: OpeningLie } {
  return !!shot && openingLies.some((lie) => lie === shot.lieAfter);
}

export type OpeningLieObservation = { shotNumber: number; lie: OpeningLie; penaltyStrokes: number };
type Visit = { golfer: InvitedPreviewGolferEvidence; finish: OpeningLieObservation | undefined };
type Retest = Visit & { after: InvitedPreviewGolferEvidence; retestFinish: OpeningLieObservation | undefined; changed: boolean };

function finish(shot: InvitedPreviewShotEvidence | undefined): OpeningLieObservation | undefined {
  return knownLie(shot) ? { shotNumber: shot.shotNumber, lie: shot.lieAfter, penaltyStrokes: shot.penaltyStrokes } : undefined;
}

function representativeShot(golfer: InvitedPreviewGolferEvidence) {
  return golfer.shots.find((shot) => ["rough", "deep_rough", "sand", "water", "out_of_bounds"].includes(shot.lieAfter))
    ?? golfer.shots.find(knownLie);
}

/** Resolve the saved diagnosis back to its actual shot. Its stored display name is advisory. */
export function diagnosedOpeningShot(baseline: InvitedPreviewEvidence, opening: OpeningDemo) {
  const diagnosis = opening.diagnosis;
  if (diagnosis?.kind !== "supported" || diagnosis.previewId !== baseline.id || !diagnosis.cells.length
    || !diagnosis.cells.every((cell) => opening.targetCells.includes(cell))) return undefined;
  const golfer = baseline.group.find(({ id }) => id === diagnosis.golferId);
  const shot = golfer?.shots.find((item) => openingShotId(baseline.id, golfer.id, item) === diagnosis.shotId);
  return shot && golfer ? { golfer, shot } : undefined;
}

export function observeOpening(baseline: InvitedPreviewEvidence, opening: OpeningDemo): Visit[] {
  const primary = diagnosedOpeningShot(baseline, opening);
  const visits = baseline.group.map((golfer) => ({
    golfer, finish: finish(primary?.golfer.id === golfer.id ? primary.shot : representativeShot(golfer)),
  }));
  return primary ? visits.sort((a, b) => Number(b.golfer.id === primary.golfer.id) - Number(a.golfer.id === primary.golfer.id)) : visits;
}

export function matchingOpeningRetest(baseline: InvitedPreviewEvidence, opening: OpeningDemo, currentFingerprint?: string | null) {
  const { candidate, comparison } = opening;
  if (!candidate || !comparison || comparison.status === "unsupported") return null;
  if (currentFingerprint !== undefined && currentFingerprint !== candidate.holeFingerprint) return null;
  const context = freezeOpeningContext(baseline);
  if (comparison.contextHash !== context.hash || (opening.context && opening.context.hash !== context.hash)
    || freezeOpeningContext({ ...candidate, id: baseline.id }).hash !== context.hash
    || comparison.baselinePreviewId !== baseline.id || comparison.candidatePreviewId !== candidate.id
    || comparison.beforeFingerprint !== baseline.holeFingerprint || comparison.afterFingerprint !== candidate.holeFingerprint
    || baseline.group.length !== 2 || new Set(baseline.group.map(({ id }) => id)).size !== 2
    || comparison.measures.length !== baseline.group.length) return null;
  const measuresMatch = baseline.group.every((golfer, index) => {
    const row = comparison.measures[index];
    const after = candidate.group[index];
    if (row?.golferId !== golfer.id || after?.id !== golfer.id) return false;
    const beforeRisk = openingRiskLeave(golfer);
    const afterRisk = openingRiskLeave(after);
    return row.strokesBefore === golfer.strokes && row.strokesAfter === after.strokes
      && row.satisfactionBefore === golfer.satisfaction && row.satisfactionAfter === after.satisfaction
      && row.penaltiesBefore === golfer.shots.reduce((total, shot) => total + shot.penaltyStrokes, 0)
      && row.penaltiesAfter === after.shots.reduce((total, shot) => total + shot.penaltyStrokes, 0)
      && (row.riskBefore === undefined || row.riskBefore === beforeRisk.risk)
      && (row.riskAfter === undefined || row.riskAfter === afterRisk.risk)
      && (row.riskyLeavesBefore === undefined || row.riskyLeavesBefore === beforeRisk.riskyLeaves)
      && (row.riskyLeavesAfter === undefined || row.riskyLeavesAfter === afterRisk.riskyLeaves);
  });
  return measuresMatch ? { candidate, comparison } : null;
}

export function observeOpeningRetest(baseline: InvitedPreviewEvidence, candidate: InvitedPreviewEvidence, opening: OpeningDemo): Retest[] {
  const visits = observeOpening(baseline, opening).flatMap((visit) => {
    const after = candidate.group.find(({ id }) => id === visit.golfer.id);
    if (!after) return [];
    // Prefer the observed shot when its next lie changed. A shot number labels
    // each visit's result even if the golfer chose a different club or plan.
    const pairs = visit.golfer.shots.filter(knownLie).flatMap((before) => {
      const match = after.shots.find((shot) => shot.shotNumber === before.shotNumber && knownLie(shot));
      return match ? [{ before, after: match }] : [];
    });
    const observed = pairs.find(({ before }) => before.shotNumber === visit.finish?.shotNumber);
    const changedLie = observed && observed.before.lieAfter !== observed.after.lieAfter ? observed
      : pairs.find(({ before, after }) => before.lieAfter !== after.lieAfter);
    const changedPenalty = pairs.find(({ before, after }) => before.penaltyStrokes !== after.penaltyStrokes);
    const pair = changedLie ?? changedPenalty ?? observed ?? pairs[0];
    return [{
      ...visit, after, finish: pair ? finish(pair.before) : visit.finish,
      retestFinish: finish(pair?.after), changed: !!(changedLie || changedPenalty),
    }];
  });
  return visits.sort((a, b) => Number(b.changed) - Number(a.changed));
}

export function openingComparisonCounts(comparison: OpeningComparison) {
  const riskAvailable = comparison.measures.every((row) =>
    [row.riskBefore, row.riskAfter, row.riskyLeavesBefore, row.riskyLeavesAfter].every(Number.isFinite));
  const counts = { improved: 0, worsened: 0 };
  for (const row of comparison.measures) {
    const deltas = [row.strokesBefore - row.strokesAfter, row.satisfactionAfter - row.satisfactionBefore, row.penaltiesBefore - row.penaltiesAfter];
    if (riskAvailable) deltas.push(row.riskBefore! - row.riskAfter!, row.riskyLeavesBefore! - row.riskyLeavesAfter!);
    for (const delta of deltas) {
      if (delta > 0) counts.improved++;
      else if (delta < 0) counts.worsened++;
    }
  }
  return { ...counts, riskAvailable };
}
