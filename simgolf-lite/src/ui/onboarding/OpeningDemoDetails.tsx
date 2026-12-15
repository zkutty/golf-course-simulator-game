import type { ReactNode } from "react";
import type { TutorialProgress } from "../../game/onboarding/tutorial";
import { openingShots, type OpeningPlaybackFrame } from "../../game/onboarding/openingDemo";
import { openingLies } from "../../game/onboarding/openingObservation";
import { useI18n } from "../../i18n/useI18n";
import { OpeningObservation, OpeningTechnicalDetails } from "./OpeningObservation";
import { presenterButtonStyle } from "./presenterStyles";

export function OpeningDemoDetails({
  progress, currentFingerprint, playback, playing, playbackSpeed, following, reducedMotion,
  onCursor, onRetry, onFocus, onTogglePlaying, onSpeed, onToggleFollow, onWatchAgain, onKeepDesign, comparisonAction,
}: {
  progress: TutorialProgress;
  width: number;
  currentFingerprint?: string | null;
  playback: OpeningPlaybackFrame | null;
  playing: boolean;
  playbackSpeed: 0.5 | 1 | 2;
  following: boolean;
  reducedMotion: boolean;
  onCursor: (cursor: number) => void;
  onRetry: () => void;
  onFocus: () => void;
  onTogglePlaying: () => void;
  onSpeed: (speed: 0.5 | 1 | 2) => void;
  onToggleFollow: () => void;
  onWatchAgain?: () => void;
  onKeepDesign?: () => void;
  comparisonAction?: ReactNode;
}) {
  const { t } = useI18n();
  const opening = progress.opening;
  const baseline = progress.receipts.preview.evidence;
  if (!opening) return null;
  if (!baseline) return progress.stage === "compare-preview" ? <p>{t("opening.retestUnavailable")}</p> : null;
  const playbackVisible = progress.stage === "observe-play" || progress.stage === "retest-play";
  const evidence = progress.stage === "retest-play" ? opening.candidate : baseline;
  const shots = openingShots(evidence);
  const marker = shots[Math.min(opening.cursor, shots.length - 1)];
  const markerLie = openingLies.find((lie) => lie === marker?.shot.lieAfter);
  const inFlight = playback && !reducedMotion && !playback.complete
    && playback.progress < 1;
  const evidenceContext = evidence ?? baseline;
  const showObservation = ["review-reaction", "creative-reward", "improve-hole"].includes(progress.stage);
  const comparing = progress.stage === "compare-preview";
  if (!playbackVisible && !showObservation && !comparing) return null;
  return <div data-testid="opening-demo-details" className="cc-opening-summary">
    {!comparing && <div className="cc-opening-actions">
      <button type="button" style={presenterButtonStyle} onClick={onFocus}>{t(progress.stage === "improve-hole" ? "opening.focusForPaint" : "opening.focus")}</button>
    </div>}
    {playbackVisible && <>
      <p role="status" aria-live="polite" data-testid="opening-current-shot" data-preview-id={playback?.previewId} data-shot-id={playback?.shotId}>{marker && (inFlight
        ? t("opening.address", { name: marker.golferName, shot: marker.shot.shotNumber, club: marker.shot.club })
        : markerLie
        ? t(marker.shot.penaltyStrokes ? "opening.observedAfterPenalty" : "opening.observedFinish", { name: marker.golferName, shot: marker.shot.shotNumber, lie: t(`opening.lie.${markerLie}`) })
        : t("opening.shotUnavailable", { name: marker.golferName }))}</p>
      <p>{t("opening.shotCount", { cursor: Math.min(opening.cursor + Number(reducedMotion), shots.length), total: shots.length })}</p>
      <div className="cc-opening-actions">
        {!reducedMotion && <button type="button" data-testid="opening-play-pause" style={presenterButtonStyle} onClick={onTogglePlaying} disabled={opening.cursor >= shots.length}>{t(playing ? "opening.pause" : "opening.resume")}</button>}
        <button type="button" data-testid="opening-step" style={presenterButtonStyle} onClick={() => onCursor(opening.cursor + 1)} disabled={opening.cursor >= shots.length}>{t("opening.next")}</button>
        <button type="button" data-testid="opening-replay" style={presenterButtonStyle} onClick={() => onCursor(0)}>{t("opening.restart")}</button>
        <button type="button" data-testid="opening-skip" style={presenterButtonStyle} onClick={() => onCursor(shots.length)}>{t("opening.skip")}</button>
        <button type="button" data-testid="opening-follow" aria-pressed={following} style={presenterButtonStyle} onClick={onToggleFollow}>{t(following ? "opening.unfollow" : "opening.follow")}</button>
        {!reducedMotion && ([0.5, 1, 2] as const).map((speed) => <button type="button" key={speed} data-testid={`opening-speed-${speed}`} aria-pressed={playbackSpeed === speed} style={presenterButtonStyle} onClick={() => onSpeed(speed)}>{speed}×</button>)}
      </div>
      <p>{t(reducedMotion ? "opening.markerLegendReduced" : marker?.shot.motion ? "opening.motionLegend" : "opening.markerLegend")}</p>
      <OpeningTechnicalDetails>
        {playback && <div data-testid="opening-playback-frame">{t("opening.frame", { id: playback.shotId, fromX: playback.shot.from.x, fromY: playback.shot.from.y, landingX: playback.landing.x, landingY: playback.landing.y, restX: playback.rest.x, restY: playback.rest.y })}</div>}
        <div data-testid="opening-shot-penalty">{marker && t("opening.shotPenalty", { penalties: marker.shot.penaltyStrokes })}</div>
        <div data-testid="opening-evidence-context">{t("opening.evidenceContext", { preview: evidenceContext.id, seed: evidenceContext.runSeed, hole: evidenceContext.holeId, index: evidenceContext.holeIndex, course: evidenceContext.courseName })}</div>
      </OpeningTechnicalDetails>
    </>}
    {(showObservation || comparing) && <OpeningObservation
      baseline={baseline}
      opening={opening}
      mode={comparing ? "comparison" : "observation"}
      currentFingerprint={progress.stage === "improve-hole" ? undefined : currentFingerprint}
      onWatchAgain={progress.stage !== "improve-hole" ? onWatchAgain : undefined}
      onTryEdit={comparing && !opening.returnTo ? onRetry : undefined}
      onKeepDesign={comparing ? onKeepDesign : undefined}
    >{comparisonAction}</OpeningObservation>}
    {comparing && <div className="cc-opening-actions"><button type="button" style={presenterButtonStyle} onClick={onFocus}>{t("opening.focus")}</button></div>}
  </div>;
}
