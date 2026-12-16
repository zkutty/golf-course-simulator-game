import { useId, useState } from "react";
import type { InvitedPreviewEvidence } from "../../game/onboarding/invitedPreview";
import { openingLies } from "../../game/onboarding/openingObservation";
import { invitedPreviewScoreBreakdown } from "../../game/onboarding/invitedPreviewScore";
import { registerInvitedPreviewScoreCatalog } from "../../i18n/invitedPreviewScoreCatalog";
import { useI18n } from "../../i18n/useI18n";
import "./InvitedPreviewScorecard.css";

registerInvitedPreviewScoreCatalog();

export function InvitedPreviewScorecard({ evidence, showReactions, showShot = false }: {
  evidence: InvitedPreviewEvidence;
  showReactions: boolean;
  showShot?: boolean;
}) {
  const { t } = useI18n();
  const cardId = useId();
  const [expandedGolfer, setExpandedGolfer] = useState<string | null>(null);

  const sharedThought = showReactions && evidence.group.length === 2
    && evidence.group[0].thought === evidence.group[1].thought ? evidence.group[0].thought : null;
  return (
    <div className="cc-invited-scorecard" role="group" aria-label={t("invitedPreview.score.title")} data-testid="invited-preview-scorecard">
      {evidence.group.map((golfer, index) => {
        const score = invitedPreviewScoreBreakdown(golfer);
        const observed = showShot && showReactions && golfer.shots.find(shot =>
          ["rough", "deep_rough", "water", "sand", "out_of_bounds"].includes(shot.lieAfter));
        const lie = observed && openingLies.find(terrain => terrain === observed.lieAfter);
        const expanded = expandedGolfer === golfer.id;
        const detailsId = `${cardId}-details-${index}`;
        const buttonId = `${cardId}-button-${index}`;
        const lastSwing = golfer.scoreEvidence?.swings.at(-1);
        const finish = lastSwing?.pickup ? t("invitedPreview.score.pickup") : score.finish ? t(`invitedPreview.score.${score.finish}`) : null;
        const summary = [
          t("invitedPreview.score.swingCount", { count: score.swingCount }),
          score.penaltyStrokes > 0 ? t("invitedPreview.score.penaltyCount", { count: score.penaltyStrokes }) : null,
          score.automaticPutts ? t("invitedPreview.score.puttCount", { count: score.automaticPutts }) : null,
          score.finish === "attempt-limit" ? finish : null,
          score.complete ? null : t("invitedPreview.score.incomplete"),
        ].filter(Boolean).join(" · ");

        return (
          <div className="cc-invited-scorecard__golfer" data-testid="invited-preview-score-golfer" key={golfer.id}>
            <div className="cc-invited-scorecard__header">
              <strong>{t("invitedPreview.score.result", { name: golfer.name, strokes: score.recordedTotal, par: golfer.par })}</strong>
              <button
                id={buttonId}
                className="cc-invited-scorecard__toggle"
                type="button"
                aria-label={t("invitedPreview.score.detailControl", { name: golfer.name, number: index + 1 })}
                aria-expanded={expanded}
                aria-controls={detailsId}
                onClick={() => setExpandedGolfer(expanded ? null : golfer.id)}
              >
                {t("invitedPreview.score.details")} <span aria-hidden="true">{expanded ? "▴" : "▾"}</span>
              </button>
            </div>
            <div>{summary}</div>
            {observed && lie && <div data-testid="opening-observed-golfer">
              {t(observed.penaltyStrokes ? "opening.observedAfterPenalty" : "opening.observedFinish",
                { name: golfer.name, shot: observed.shotNumber, lie: t(`opening.lie.${lie}`) })}
            </div>}
            {showReactions && !sharedThought && <div className="cc-invited-scorecard__reaction">{t("invitedPreview.score.reaction", { thought: golfer.thought })}</div>}
            <div
              id={detailsId}
              className="cc-invited-scorecard__details"
              role="region"
              aria-labelledby={buttonId}
              hidden={!expanded}
              tabIndex={expanded ? 0 : undefined}
              data-testid="invited-preview-score-details"
            >
              {score.rows.length ? (
                <ol className="cc-invited-scorecard__swings" role="list">
                  {score.rows.map((row, rowIndex) => (
                    <li key={row.shotNumber}>
                      <strong>{t("invitedPreview.score.swing", { number: row.shotNumber, club: row.club })}</strong>
                      <div>{[
                        t("invitedPreview.score.nextLie", { terrain: row.nextLie.terrain }),
                        row.penaltyStrokes > 0 ? t("invitedPreview.score.penaltyCount", { count: row.penaltyStrokes }) : null,
                        row.automaticPutts ? t("invitedPreview.score.puttCount", { count: row.automaticPutts }) : null,
                      ].filter(Boolean).join(" · ")}</div>
                      {golfer.scoreEvidence?.swings[rowIndex]?.putts?.map((putt, index) => {
                        const pin = evidence.playback?.pin;
                        if (!pin) return null;
                        const distance = (p: typeof pin) => (Math.hypot(p.x - pin.x, p.y - pin.y) * putt.units.yardsPerTile * 3).toFixed(1);
                        return <div key={putt.identity.shotId}>{t(putt.events.at(-1)?.kind === "hole_out"
                          ? "invitedPreview.score.puttMade" : "invitedPreview.score.puttMiss",
                        { number: index + 1, feet: distance(putt.from.point), left: distance(putt.physicalRest.point) })}</div>;
                      })}
                    </li>
                  ))}
                </ol>
              ) : <div>{t("invitedPreview.score.noSwings")}</div>}
              <div>{finish ?? t("invitedPreview.score.finishUnavailable")}</div>
              {score.automaticPutts === null && <div>{t("invitedPreview.score.puttsUnavailable")}</div>}
              {score.unexplainedStrokes > 0 && (
                <div>{t("invitedPreview.score.shortfall", { count: score.unexplainedStrokes })}</div>
              )}
              {score.unexplainedStrokes < 0 && (
                <div>{t("invitedPreview.score.excess", { count: -score.unexplainedStrokes })}</div>
              )}
              {!showReactions && <div className="cc-invited-scorecard__reaction">{t("invitedPreview.score.reaction", { thought: golfer.thought })}</div>}
            </div>
          </div>
        );
      })}
      {sharedThought && <div className="cc-invited-scorecard__reaction">
        {t("invitedPreview.score.sharedReaction", { thought: sharedThought })}
      </div>}
    </div>
  );
}
