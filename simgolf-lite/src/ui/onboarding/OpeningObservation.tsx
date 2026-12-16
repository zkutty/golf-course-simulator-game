import type { ReactNode } from "react";
import type { InvitedPreviewEvidence } from "../../game/onboarding/invitedPreview";
import { openingPenaltyTotal, type OpeningComparison, type OpeningDemo } from "../../game/onboarding/openingDemo";
import {
  diagnosedOpeningShot, matchingOpeningRetest, observeOpening, observeOpeningRetest,
  openingComparisonCounts, type OpeningLieObservation,
} from "../../game/onboarding/openingObservation";
import { formatCurrency } from "../../i18n/format";
import { useI18n } from "../../i18n/useI18n";
import "./OpeningObservation.css";
import { presenterButtonStyle } from "./presenterStyles";

export function OpeningTechnicalDetails({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return <details className="cc-opening-disclosure" data-testid="opening-technical-details">
    <summary>{t("opening.details")}</summary>
    <div>{children}</div>
  </details>;
}

function ComparisonTable({ baseline, candidate, comparison }: {
  baseline: InvitedPreviewEvidence;
  candidate: InvitedPreviewEvidence;
  comparison: OpeningComparison;
}) {
  const { t, locale } = useI18n();
  const { improved, worsened, riskAvailable } = openingComparisonCounts(comparison);
  return <>
    <div data-testid="opening-comparison-summary">{t(riskAvailable ? "opening.comparisonSummary" : "opening.comparisonSummaryLegacy", { improved, worsened })}</div>
    <table data-testid="opening-comparison" aria-label={t("opening.comparisonTable")}>
      <thead><tr>{(["opening.golfer", "opening.before", "opening.after"] as const).map((key) => <th scope="col" key={key}>{t(key)}</th>)}</tr></thead>
      <tbody>{baseline.group.map((golfer, index) => {
        const row = comparison.measures[index];
        return <tr key={golfer.id} data-testid="opening-comparison-row" data-golfer-id={golfer.id}>
          <th scope="row">{golfer.name}</th>
          {[golfer, candidate.group[index]].map((visit, i) => <td key={i}>
            <div>{t("opening.score", { strokes: visit.strokes, satisfaction: visit.satisfaction.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}</div>
            <div>{t("opening.penaltyTotal", { penalties: i ? row.penaltiesAfter : row.penaltiesBefore })}</div>
            {riskAvailable && <div data-testid="opening-comparison-risk">{t("opening.comparisonRisk", i
              ? { risk: row.riskAfter!, riskyLeaves: row.riskyLeavesAfter! }
              : { risk: row.riskBefore!, riskyLeaves: row.riskyLeavesBefore! })}</div>}
          </td>)}
        </tr>;
      })}</tbody>
    </table>
    {riskAvailable && <p data-testid="opening-comparison-risk-note">{t("opening.comparisonRiskNote")}</p>}
    <div>{t("opening.revision", { before: baseline.holeFingerprint, after: candidate.holeFingerprint })}</div>
    <div data-testid="opening-comparison-penalties">{t("opening.comparisonPenalties", { before: openingPenaltyTotal(baseline), after: openingPenaltyTotal(candidate) })}</div>
    <p>{t("opening.scoreNote")}</p>
  </>;
}

export function OpeningObservation({ baseline, opening, mode, currentFingerprint, onWatchAgain, onTryEdit, onKeepDesign, children }: {
  baseline: InvitedPreviewEvidence;
  opening: OpeningDemo;
  mode: "observation" | "comparison";
  /** Omit for a deliberately historical first visit. Null means the hole is absent. */
  currentFingerprint?: string | null;
  onWatchAgain?: () => void;
  onTryEdit?: () => void;
  onKeepDesign?: () => void;
  children?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const lie = (finish: OpeningLieObservation) => t(`opening.lie.${finish.lie}`);
  const comparisonMode = mode === "comparison";
  const matched = comparisonMode ? matchingOpeningRetest(baseline, opening, currentFingerprint) : null;
  const baselineCurrent = currentFingerprint === undefined || baseline.holeFingerprint === currentFingerprint;
  const visits = !comparisonMode && baselineCurrent ? observeOpening(baseline, opening) : [];
  const primary = visits[0];
  const secondary = visits[1];
  const commonFinish = visits.length === 2 && primary.finish && secondary.finish
    && !primary.finish.penaltyStrokes && !secondary.finish.penaltyStrokes
    && primary.finish.shotNumber === secondary.finish.shotNumber && primary.finish.lie === secondary.finish.lie
    ? primary.finish : undefined;
  const diagnosis = baselineCurrent ? diagnosedOpeningShot(baseline, opening) : undefined;
  const retest = matched ? observeOpeningRetest(baseline, matched.candidate, opening) : [];
  const counts = matched ? openingComparisonCounts(matched.comparison) : null;
  const tinyOnly = counts && !counts.improved && !counts.worsened
    && matched?.comparison.measures.some(row => row.satisfactionBefore !== row.satisfactionAfter);
  const summary = !counts ? "opening.retestUnavailable"
    : counts.improved && counts.worsened ? "opening.retestSplit"
    : counts.improved ? "opening.retestBetter"
    : counts.worsened ? "opening.retestWorse"
    : tinyOnly ? "opening.retestNearlyUnchanged" : "opening.retestUnchanged";
  // This is a saved receipt. For older saves a missing debit remains unknown.
  const retainedCost = matched?.comparison.terrainCost;
  const terrainCost = typeof retainedCost === "number" && Number.isFinite(retainedCost) && retainedCost >= 0
    ? formatCurrency(retainedCost, locale, { minimumFractionDigits: 0, maximumFractionDigits: 2 }) : null;
  const comparisonState = tinyOnly ? "neutral" : matched?.comparison.status ?? "unsupported";

  return <div className="cc-opening-summary" data-testid="opening-observation">
    {comparisonMode ? <>
      <p data-testid="opening-comparison-cost">{terrainCost === null ? t("opening.costUnavailable") : t("opening.cost", { cost: terrainCost })}</p>
      {retest.length > 0 && <ul>
        {retest.map((visit) => <li key={visit.golfer.id} data-testid="opening-retest-golfer">
          <strong>{visit.finish && visit.retestFinish
            ? t(visit.finish.penaltyStrokes || visit.retestFinish.penaltyStrokes ? "opening.retestPenaltyFinish"
              : visit.changed ? "opening.retestFinish" : "opening.sameFinish", {
              name: visit.golfer.name, shot: visit.finish.shotNumber, before: lie(visit.finish), after: lie(visit.retestFinish),
            })
            : t("opening.retestShotUnavailable", { name: visit.golfer.name })}</strong>
          {visit.finish && visit.retestFinish && (visit.finish.penaltyStrokes > 0 || visit.retestFinish.penaltyStrokes > 0)
            && <> {t("opening.retestShotPenalties", { before: visit.finish.penaltyStrokes, after: visit.retestFinish.penaltyStrokes })}</>}
          {" "}{t(visit.golfer.strokes === visit.after.strokes ? "opening.sameStrokes" : "opening.retestStrokes", { before: visit.golfer.strokes, after: visit.after.strokes })}
        </li>)}
      </ul>}
      <p data-testid="opening-comparison-state" data-state={comparisonState}>{t(summary)}</p>
    </> : <>
      {commonFinish ? <p data-testid="opening-observed-golfer">{t("opening.sharedFinish", {
        first: primary.golfer.name, second: secondary.golfer.name, shot: commonFinish.shotNumber, lie: lie(commonFinish),
      })}</p> : visits.length > 0 && <ul>
        {visits.map(({ golfer, finish }) => <li key={golfer.id} data-testid="opening-observed-golfer">{finish
          ? t(finish.penaltyStrokes ? "opening.observedAfterPenalty" : "opening.observedFinish", { name: golfer.name, shot: finish.shotNumber, lie: lie(finish) })
          : t("opening.shotUnavailable", { name: golfer.name })}</li>)}
      </ul>}
      <p data-testid="opening-named-observation">{!baselineCurrent ? t("opening.observationUnavailable")
        : diagnosis ? t("opening.tryWiden")
        : opening.targetCells.length === 0 ? t("opening.noTarget")
        : t("opening.observationUnavailable")}</p>
    </>}
    {(onWatchAgain || onTryEdit || onKeepDesign || (matched && children)) && <div className="cc-opening-actions">
      {onWatchAgain && (comparisonMode ? !!matched : baselineCurrent) && <button type="button" style={presenterButtonStyle} onClick={onWatchAgain}>{t("opening.watchAgain")}</button>}
      {onTryEdit && opening.targetCells.length > 0 && <button type="button" style={presenterButtonStyle} onClick={onTryEdit}>{t("opening.tryEdit")}</button>}
      {onKeepDesign && <button type="button" style={presenterButtonStyle} onClick={onKeepDesign}>{t("opening.keepDesign")}</button>}
      {matched && children}
    </div>}
    <OpeningTechnicalDetails>
      <p data-testid="opening-evidence-context">{t("opening.evidenceContext", { preview: baseline.id, seed: baseline.runSeed, hole: baseline.holeId, index: baseline.holeIndex, course: baseline.courseName })}</p>
      {!comparisonMode && opening.diagnosis?.kind === "supported" && diagnosis &&
        <p data-testid="opening-diagnosis">{t("opening.diagnosis", {
          name: diagnosis.golfer.name, shot: opening.diagnosis.shotId, region: opening.diagnosis.regionId,
          x: opening.diagnosis.anchor?.x ?? "—", y: opening.diagnosis.anchor?.y ?? "—",
        })}</p>}
      {comparisonMode && !tinyOnly && <p>{t(`opening.comparison.${comparisonState}`)}</p>}
      {matched && <ComparisonTable baseline={baseline} candidate={matched.candidate} comparison={matched.comparison} />}
    </OpeningTechnicalDetails>
  </div>;
}
