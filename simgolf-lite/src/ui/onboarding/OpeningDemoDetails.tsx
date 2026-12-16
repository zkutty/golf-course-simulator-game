import type { ReactNode } from "react";
import type { TutorialProgress } from "../../game/onboarding/tutorial";
import { openingShots, type OpeningPlaybackFrame } from "../../game/onboarding/openingDemo";
import { openingLies } from "../../game/onboarding/openingObservation";
import { useI18n } from "../../i18n/useI18n";
import { OpeningObservation, OpeningTechnicalDetails } from "./OpeningObservation";
import { presenterButtonStyle } from "./presenterStyles";
import { openingGolferKit } from "../openingGolferKit";
import "./OpeningWatch.css";

const transportIcons = {
  play: "M6 3v18l15-9z",
  pause: "M5 4h5v16H5zM14 4h5v16h-5z",
  step: "M4 4v16l12-8zM17 4h3v16h-3z",
  replay: "M4 4v7h7L8 8a6 6 0 1 1-1.6 6H3.3A9 9 0 1 0 6 6z",
  skip: "M2 5v14l9-7zm9 0v14l9-7zm9 0h2v14h-2z",
  focus: "M2 2h7v2H4v5H2zm13 0h7v7h-2V4h-5zM2 15h2v5h5v2H2zm18 0h2v7h-7v-2h5zM8 12a4 4 0 1 1 8 0 4 4 0 1 1-8 0",
};

function PlayerShirt({ golferId }: { golferId: string }) {
  const kit = openingGolferKit(golferId);
  return <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" className="cc-watch-shirt">
    <path d="M8 3 2 6 1 12l4 1 1-2v10h12V11l1 2 4-1-1-6-6-3Z" fill={`#${kit.shirt.toString(16)}`} stroke={`#${kit.light.toString(16)}`} strokeWidth="1.5" strokeLinejoin="round"/>
    <path d="M8 3 12 8 16 3M12 8v3" stroke="#fff6db" strokeWidth="1.6" fill="none"/>
  </svg>;
}

function TransportIcon({ icon }: { icon: keyof typeof transportIcons }) {
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">
    <path d={transportIcons[icon]} />
  </svg>;
}

export function OpeningDemoDetails({
  progress, currentFingerprint, playback, playing, playbackSpeed, following, reducedMotion,
  onCursor, onRetry, onFocus, onTogglePlaying, onSpeed, onToggleFollow, onWatchAgain, onKeepDesign, comparisonAction, watchStatus, watchDetails, watchNext,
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
  watchStatus?: string;
  watchDetails?: ReactNode;
  watchNext?: ReactNode;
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
  if (playbackVisible) {
    const finished = opening.cursor >= shots.length;
    const count = Math.min(opening.cursor + Number(reducedMotion), shots.length);
    const playLabel = t(playing ? "opening.pause" : "opening.resume");
    return <div data-testid="opening-demo-details" className="cc-opening-summary cc-watch-strip">
      <div className="cc-watch-readout">
        <div className="cc-watch-meta">
          <span>{t("opening.watchCount", { cursor: Math.min(opening.cursor + 1, shots.length), total: shots.length })}</span>
          <span>{watchStatus}</span>
        </div>
        {marker && <PlayerShirt golferId={marker.golferId} />}
        <p role="status" aria-live="polite" data-testid="opening-current-shot" data-preview-id={playback?.previewId} data-shot-id={playback?.shotId}>{marker && (inFlight
        ? t("opening.address", { name: marker.golferName, shot: marker.shot.shotNumber, club: marker.shot.club })
        : markerLie
        ? t(marker.shot.penaltyStrokes ? "opening.observedAfterPenalty" : "opening.observedFinish", { name: marker.golferName, shot: marker.shot.shotNumber, lie: t(`opening.lie.${markerLie}`) })
        : t("opening.shotUnavailable", { name: marker.golferName }))}</p>
        <span className="sr-only">{t("opening.shotCount", { cursor: count, total: shots.length })}</span>
      </div>
      <div className="cc-watch-controls">
        {!finished && !reducedMotion && <button type="button" data-testid="opening-play-pause" title={playLabel} aria-label={playLabel} onClick={onTogglePlaying}>
          <TransportIcon icon={playing ? "pause" : "play"} />
        </button>}
        {!finished && <button type="button" data-testid="opening-step" title={t("opening.next")} aria-label={t("opening.next")} onClick={() => onCursor(opening.cursor + 1)}>
          <TransportIcon icon="step" />{reducedMotion && t("opening.nextShort")}
        </button>}
        {watchNext}
        <button type="button" data-testid="opening-replay" title={t("opening.restart")} aria-label={t("opening.restart")} onClick={() => onCursor(0)}><TransportIcon icon="replay" /></button>
        {!finished && <button type="button" data-testid="opening-skip" title={t("opening.skip")} aria-label={t("opening.skip")} onClick={() => onCursor(shots.length)}><TransportIcon icon="skip" /></button>}
        {!finished && <button type="button" data-testid="opening-follow" aria-pressed={following} onClick={onToggleFollow}>{t(following ? "opening.unfollow" : "opening.follow")}</button>}
      </div>
      <button className="cc-watch-focus" type="button" aria-label={t("opening.focus")} title={t("opening.focus")} onClick={onFocus}><TransportIcon icon="focus" /></button>
      {!finished && !reducedMotion && <div className="cc-watch-rates">
        {([0.5, 1, 2] as const).map((speed) => <button type="button" key={speed} data-testid={`opening-speed-${speed}`} aria-pressed={playbackSpeed === speed} onClick={() => onSpeed(speed)}>{speed}×</button>)}
      </div>}
      <OpeningTechnicalDetails>
        <p>{t(reducedMotion ? "opening.markerLegendReduced" : marker?.shot.motion ? "opening.motionLegend" : "opening.markerLegend")}</p>
        {playback && <div data-testid="opening-playback-frame">{t("opening.frame", { id: playback.shotId, fromX: playback.shot.from.x, fromY: playback.shot.from.y, landingX: playback.landing.x, landingY: playback.landing.y, restX: playback.rest.x, restY: playback.rest.y })}</div>}
        <div data-testid="opening-shot-penalty">{marker && t("opening.shotPenalty", { penalties: marker.shot.penaltyStrokes })}</div>
        <div data-testid="opening-evidence-context">{t("opening.evidenceContext", { preview: evidenceContext.id, seed: evidenceContext.runSeed, hole: evidenceContext.holeId, index: evidenceContext.holeIndex, course: evidenceContext.courseName })}</div>
        {watchDetails}
      </OpeningTechnicalDetails>
    </div>;
  }
  return <div data-testid="opening-demo-details" className="cc-opening-summary">
    {!comparing && <div className="cc-opening-actions">
      <button type="button" style={presenterButtonStyle} onClick={onFocus}>{t(progress.stage === "improve-hole" ? "opening.focusForPaint" : "opening.focus")}</button>
    </div>}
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
