import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TutorialProgress, TutorialStep } from "../../game/onboarding/tutorial";
import { AdvisorPresenter } from "./AdvisorPresenter";
import { InvitedPreviewScorecard } from "./InvitedPreviewScorecard";
import { presenterButtonStyle } from "./presenterStyles";
import { T } from "../../i18n/T";
import { useI18n } from "../../i18n/useI18n";
import type { OpeningPlaybackFrame } from "../../game/onboarding/openingDemo";
import { useFocusTrap } from "../accessibility/useFocusTrap";
import "./TutorialOverlay.css";

const OpeningDemoDetails = lazy(() => import("./OpeningDemoDetails").then(({ OpeningDemoDetails }) => ({ default: OpeningDemoDetails })));

type Rect = { top: number; left: number; right: number; bottom: number; width: number; height: number };
const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), details > summary:first-child, [href], [tabindex]:not([tabindex='-1'])";

function focusableItems(node: HTMLElement): HTMLElement[] {
  return Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((item) => item.getClientRects().length > 0);
}

export function TutorialOverlay(props: {
  step: TutorialStep;
  progress: TutorialProgress;
  canAdvance: boolean;
  onAdvance: () => void;
  onReinvitePreview?: () => void;
  designActions?: ReactNode;
  onClassicWatch?: () => void;
  onClassicKeep?: () => void;
  onSkip: () => void;
  onSkipModule: () => void;
  onRestart: () => void;
  saveStatus?: "saving" | "saved";
  courseWidth: number;
  openingFingerprint?: string | null;
  openingComparisonAction?: ReactNode;
  onOpeningWatchAgain?: () => void;
  onOpeningCursor: (cursor: number) => void;
  onOpeningRetry: () => void;
  onOpeningFocus: () => void;
  openingPlayback: OpeningPlaybackFrame | null;
  openingPlaying: boolean;
  openingPlaybackSpeed: 0.5 | 1 | 2;
  openingFollowing: boolean;
  reducedMotion: boolean;
  onOpeningTogglePlaying: () => void;
  onOpeningSpeed: (speed: 0.5 | 1 | 2) => void;
  onOpeningToggleFollow: () => void;
  openingPaintRecovery?: string | null;
  validateIssue?: string | null;
  canShowFixOverlay?: boolean;
  onShowFixOverlay?: () => void;
}) {
  const { t } = useI18n();
  const [rects, setRects] = useState<Rect[]>([]);
  const [launcherRect, setLauncherRect] = useState<Rect | null>(null);
  const [skipConfirmationOpen, setSkipConfirmationOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const skipConfirmedRef = useRef(false);
  const skipDialogRef = useFocusTrap<HTMLDivElement>(skipConfirmationOpen, () => setSkipConfirmationOpen(false));
  const evidence = props.progress.receipts.preview.evidence;
  const inviting = !!props.onClassicWatch;
  const watching = !!(props.progress.opening && evidence && (props.step.id === "observe-play" || props.step.id === "retest-play"));
  const showEvidence = evidence && (
    (props.step.id === "observe-play" && !inviting && !props.progress.opening?.returnTo)
    || props.step.id === "review-reaction" || props.step.id === "creative-reward"
  );

  useEffect(() => {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    returnFocusRef.current = active && active !== document.body ? active : null;
    return () => {
      const previous = returnFocusRef.current;
      window.requestAnimationFrame(() => {
        const fallback = document.querySelector<HTMLElement>('[data-testid="tutorial-launcher"]');
        const target = previous?.isConnected ? previous : fallback;
        target?.focus({ preventScroll: true });
      });
    };
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const card = cardRef.current;
      if (!card) return;
      // The player may already be adjusting the highlighted fee or budget.
      // Preserve that input between the step change and this deferred focus.
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && active.type === "range"
        && active.closest(`[data-tutorial-target="${props.step.target}"]`)) return;
      const primary = card.querySelector<HTMLButtonElement>('[data-testid="tutorial-primary-action"]');
      const target = primary && !primary.disabled ? primary : focusableItems(card)[0] ?? card;
      target.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [props.step.id, props.step.target, inviting, watching]);

  useEffect(() => {
    // The transport disappears when the last shot finishes. Keep keyboard
    // focus on the new action unless the player is reading the disclosure.
    if (watching && props.canAdvance && document.activeElement === document.body) {
      cardRef.current?.querySelector<HTMLButtonElement>('[data-testid="tutorial-primary-action"]')?.focus({ preventScroll: true });
    }
  }, [watching, props.canAdvance]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // The nested confirmation owns keyboard interaction while it is open.
      // In particular, do not let this guide-level capture handler swallow its
      // Escape cancel path or interfere with the dialog's focus trap.
      if (skipConfirmationOpen) return;
      const card = cardRef.current;
      if (!card) return;
      // Validation repair deliberately leaves the editor and its native
      // Escape/cancel path alone; this is a guide card, not a modal trap.
      if (props.step.id === "validate-hole") return;
      // A terrain gesture owns Escape while the private-preview repair is
      // active. The guide must not swallow the native cancel path.
      if (event.key === "Escape" && !(props.progress.opening && props.step.id === "improve-hole")) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        return;
      }
      if (event.key !== "Tab") return;
      const allowed = props.progress.opening
        ? (props.step.allowedTargets ?? []).flatMap((target) => Array.from(document.querySelectorAll<HTMLElement>(`[data-tutorial-target="${target}"]`))).flatMap(focusableItems)
        : [];
      const items = [...new Set([...focusableItems(card), ...allowed])];
      if (items.length === 0) {
        event.preventDefault();
        card.focus({ preventScroll: true });
        return;
      }
      const active = document.activeElement;
      const first = items[0];
      const last = items[items.length - 1];
      if (props.progress.opening) {
        // Guide card + allowed editor controls are not adjacent in DOM order.
        // Explicit traversal prevents Tab escaping through blocked controls.
        event.preventDefault();
        const index = items.indexOf(active as HTMLElement);
        const next = index < 0 ? (event.shiftKey ? items.length - 1 : 0)
          : (index + (event.shiftKey ? -1 : 1) + items.length) % items.length;
        items[next].focus({ preventScroll: !card.contains(items[next]) });
        return;
      }
      if (!items.includes(active as HTMLElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [props.progress.opening, props.step.allowedTargets, props.step.id, skipConfirmationOpen]);

  const openSkipConfirmation = () => {
    skipConfirmedRef.current = false;
    setSkipConfirmationOpen(true);
  };

  const confirmSkip = () => {
    if (skipConfirmedRef.current) return;
    skipConfirmedRef.current = true;
    setSkipConfirmationOpen(false);
    props.onSkip();
  };

  useEffect(() => {
    if (watching) return;
    const update = () => {
      const targets = props.step.allowedTargets ?? [props.step.target];
      const elements = targets.flatMap((target) => Array.from(document.querySelectorAll(`[data-tutorial-target="${target}"]`)));
      setRects(elements.map((element) => {
        const next = element.getBoundingClientRect();
        return { top: next.top, left: next.left, right: next.right, bottom: next.bottom, width: next.width, height: next.height };
      }).filter((rect) => rect.width > 0 && rect.height > 0));
      const launcher = document.querySelector('[data-testid="bug-report-launcher"]');
      const nextLauncher = launcher?.getBoundingClientRect();
      setLauncherRect(nextLauncher && nextLauncher.width > 0 && nextLauncher.height > 0
        ? { top: nextLauncher.top, left: nextLauncher.left, right: nextLauncher.right, bottom: nextLauncher.bottom, width: nextLauncher.width, height: nextLauncher.height }
        : null);
    };
    const id = window.setTimeout(update, 20);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      observer.disconnect();
    };
  }, [props.step, watching]);

  const cardPosition = useMemo(() => {
    const bottom = launcherRect ? Math.max(20, window.innerHeight - launcherRect.top + 12) : 20;
    const rect = rects[0];
    if (!rect) return { left: 20, bottom };
    if (rect.left > window.innerWidth * 0.48) return { left: 20, bottom };
    return { right: 20, bottom };
  }, [launcherRect, rects]);

  const paddedRects = rects.map((rect) => ({
    top: Math.max(0, rect.top - 7),
    left: Math.max(0, rect.left - 7),
    right: Math.min(window.innerWidth, rect.right + 7),
    bottom: Math.min(window.innerHeight, rect.bottom + 7),
  }));
  const blockers = useMemo(() => {
    if (props.step.id === "validate-hole") return [];
    if (paddedRects.length === 0) return [{ inset: 0 }];
    const xs = [...new Set([0, window.innerWidth, ...paddedRects.flatMap((rect) => [rect.left, rect.right])])].sort((a, b) => a - b);
    const ys = [...new Set([0, window.innerHeight, ...paddedRects.flatMap((rect) => [rect.top, rect.bottom])])].sort((a, b) => a - b);
    const cells: Array<{ top: number; left: number; width: number; height: number }> = [];
    for (let yi = 0; yi < ys.length - 1; yi++) {
      for (let xi = 0; xi < xs.length - 1; xi++) {
        const left = xs[xi];
        const right = xs[xi + 1];
        const top = ys[yi];
        const bottom = ys[yi + 1];
        const middleX = (left + right) / 2;
        const middleY = (top + bottom) / 2;
        if (paddedRects.some((rect) => middleX >= rect.left && middleX <= rect.right && middleY >= rect.top && middleY <= rect.bottom)) continue;
        cells.push({ top, left, width: right - left, height: bottom - top });
      }
    }
    return cells;
  }, [paddedRects, props.step.id]);
  const body = props.step.id === "validate-hole"
    ? props.canShowFixOverlay
      ? t("tutorial.preview.validate.continuity")
      : props.validateIssue
        ? t("tutorial.preview.validate.blocking", { issue: props.validateIssue })
        : t(props.step.bodyKey)
    : t(props.step.bodyKey);

  const restart = (
    <button onClick={props.onRestart} style={{ ...presenterButtonStyle, background: "transparent", color: "#465349", borderColor: "rgba(39,54,43,.35)" }}>
      {t("tutorial.preview.restart")}
    </button>
  );
  const skip = (
    <button
      type="button"
      data-testid="tutorial-skip-trigger"
      onClick={openSkipConfirmation}
      style={{ ...presenterButtonStyle, background: "transparent", color: "#465349", borderColor: "rgba(39,54,43,.35)" }}
    >
      <T id="auto.ui.onboarding.tutorialoverlay.skip.tutorial" /></button>
  );
  const scorecard = (
    showEvidence ? (
      <div data-testid="invited-preview-evidence">
        <InvitedPreviewScorecard key={`${evidence.id}:${props.step.id}`} evidence={evidence} showReactions={props.step.id === "review-reaction"}
          showShot={!props.progress.opening && props.openingFingerprint === evidence.holeFingerprint} />
        {props.progress.receipts.preview.rewardReceipt && <b data-testid="invited-preview-reward-receipt">{t("tutorial.preview.rewardReceipt")}</b>}
      </div>
    ) : null
  );
  const openingDetails = (
    props.progress.opening && <Suspense fallback={<span role="status" aria-live="polite">{t("deferredSurface.loading", { surface: t(props.step.titleKey) })}</span>}>
      <OpeningDemoDetails
        progress={props.progress}
        width={props.courseWidth}
        currentFingerprint={props.openingFingerprint}
        comparisonAction={props.openingComparisonAction}
        onWatchAgain={props.onOpeningWatchAgain}
        playback={props.openingPlayback}
        playing={props.openingPlaying}
        playbackSpeed={props.openingPlaybackSpeed}
        following={props.openingFollowing}
        reducedMotion={props.reducedMotion}
        onCursor={props.onOpeningCursor}
        onRetry={props.onOpeningRetry}
        onFocus={props.onOpeningFocus}
        onTogglePlaying={props.onOpeningTogglePlaying}
        onSpeed={props.onOpeningSpeed}
        onToggleFollow={props.onOpeningToggleFollow}
        watchStatus={t(props.saveStatus === "saved" ? "tutorial.preview.progressSaved" : "tutorial.preview.progressSaving")}
        watchDetails={watching && <>
          <p>{body}</p>
          {scorecard}
          <div className="cc-opening-actions">{restart}{skip}</div>
        </>}
        watchNext={watching && props.canAdvance && (
          <button type="button" data-testid="tutorial-primary-action" onClick={props.onAdvance}>
            {t(props.step.actionLabelKey ?? "tutorial.continue")}
          </button>
        )}
      />
    </Suspense>
  );

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 99990, pointerEvents: "none" }} data-rich-tooltip data-testid="tutorial-overlay" data-step-id={props.step.id}>
      {!watching && blockers.map((style, index) => (
        <div key={index} style={{ position: "fixed", background: "rgba(18, 25, 18, .62)", pointerEvents: "auto", ...style }} />
      ))}
      {!watching && paddedRects.map((rect, index) => (
        <div
          key={index}
          aria-hidden
          style={{
            position: "fixed",
            top: rect.top,
            left: rect.left,
            width: rect.right - rect.left,
            height: rect.bottom - rect.top,
            border: "3px solid #f7cf62",
            borderRadius: 12,
            boxShadow: "0 0 0 4px rgba(247, 207, 98, .25), 0 0 26px rgba(247, 207, 98, .7)",
            pointerEvents: "none",
          }}
        />
      ))}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal={props.progress.opening || props.step.id === "validate-hole" ? undefined : true}
        aria-label={t(props.step.titleKey)}
        aria-hidden={skipConfirmationOpen ? true : undefined}
        tabIndex={-1}
        data-testid="tutorial-card"
        data-opening-treatment={props.progress.opening ? "true" : undefined}
        className={watching ? "cc-watch" : undefined}
        style={watching ? undefined : {
          position: "fixed",
          // During redesign the transparent space above the caddie can
          // overlap a highlighted tile. Only the visible children own input.
          pointerEvents: props.step.id === "improve-hole" ? "none" : "auto",
          maxHeight: props.step.id === "place-hole" ? "40vh" : `calc(100vh - ${cardPosition.bottom + 12}px)`,
          maxWidth: "calc(100vw - 40px)",
          overflowY: "auto",
          ...cardPosition,
          ...(props.step.id === "place-hole" ? {
            right: 12, left: "auto",
            ...(window.innerWidth < 760 ? { bottom: 12, top: "auto" } : { bottom: "auto", top: 12 }),
          } : {}),
        }}
      >
        {watching ? openingDetails : <AdvisorPresenter
          eyebrow={t(props.step.eyebrowKey)}
          title={t(props.step.titleKey)}
          body={inviting && evidence
            ? t("opening.classic.invitation", { first: evidence.group[0].name, second: evidence.group[1].name })
            : body}
          expression={props.step.expression}
          details={<>
            {openingDetails}
            {props.onReinvitePreview && <p role="status">{t("opening.reinvite.notice")}</p>}
            {props.progress.opening && props.step.id === "improve-hole" && props.openingPaintRecovery && (
              <div role="status" data-testid="opening-paint-recovery" style={{ padding: 8, borderRadius: 8, background: "#fff1ed", color: "#8c2f1f", fontWeight: 700 }}>
                {props.openingPaintRecovery}
              </div>
            )}
            {scorecard}</>}
          actions={
            <>
              <span role="status" style={{ alignSelf: "center", marginRight: "auto", fontSize: 11, color: "#647067" }}>
                {t(props.saveStatus === "saved" ? "tutorial.preview.progressSaved" : "tutorial.preview.progressSaving")}
              </span>
              {restart}
              {props.progress.profile === "classic" && props.step.id === "public-three" && (
                <button onClick={props.onSkipModule} style={{ ...presenterButtonStyle, background: "transparent", color: "#465349", borderColor: "rgba(39,54,43,.35)" }}>
                  {t("tutorial.preview.skipModule")}
                </button>
              )}
              {skip}
              {props.step.id === "validate-hole" && props.canShowFixOverlay && props.onShowFixOverlay && (
                <button data-testid="tutorial-show-fix-overlay" onClick={props.onShowFixOverlay} style={presenterButtonStyle}>
                  {t("tutorial.preview.validate.showFix")}
                </button>
              )}
              {props.designActions}
              {inviting && (
                <button data-testid="classic-skip-preview" onClick={props.onAdvance} style={presenterButtonStyle}>
                  {t("opening.classic.skip")}
                </button>
              )}
              {props.onClassicKeep && (
                <button data-testid="classic-keep-design" onClick={props.onClassicKeep} style={presenterButtonStyle}>
                  {t("opening.keepDesign")}
                </button>
              )}
              <button data-testid="tutorial-primary-action" onClick={props.onReinvitePreview ?? props.onClassicWatch ?? props.onAdvance} disabled={!props.canAdvance} style={{ ...presenterButtonStyle, opacity: props.canAdvance ? 1 : .45 }}>
                {props.onReinvitePreview ? t("opening.reinvite.action") : inviting ? t("opening.classic.watch") : props.canAdvance ? t(props.step.actionLabelKey ?? "tutorial.continue") : t("tutorial.completeTask")}
              </button>
            </>
          }
          />}
      </div>
      {skipConfirmationOpen && (
        <div
          role="presentation"
          data-testid="tutorial-skip-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSkipConfirmationOpen(false);
          }}
          style={{ position: "fixed", inset: 0, zIndex: 100000, pointerEvents: "auto", display: "grid", placeItems: "center", padding: 16, background: "rgba(18, 25, 18, .72)" }}
        >
          <div
            ref={skipDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tutorial-skip-title"
            aria-describedby="tutorial-skip-description"
            data-testid="tutorial-skip-dialog"
            style={{ boxSizing: "border-box", width: "min(440px, calc(100vw - 32px))", maxWidth: "calc(100vw - 32px)", minWidth: 0, maxHeight: "min(500px, calc(100vh - 32px))", overflowY: "auto", padding: 20, border: "2px solid #3d4a3e", borderRadius: 16, background: "linear-gradient(180deg, #fffdf5, #f4ead3)", color: "#263329", boxShadow: "0 24px 64px rgba(22, 31, 22, .42)" }}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="tutorial-skip-title" style={{ margin: 0, fontFamily: "var(--font-heading)", fontSize: "1.35rem", lineHeight: 1.15 }}>{t("tutorial.skipDialog.title")}</h2>
            <p id="tutorial-skip-description" style={{ margin: "12px 0 18px", color: "#465349", lineHeight: 1.5 }}>{t("tutorial.skipDialog.body")}</p>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" data-testid="tutorial-skip-cancel" onClick={() => setSkipConfirmationOpen(false)} style={{ ...presenterButtonStyle, font: "inherit", fontSize: "1rem", background: "transparent", color: "#465349", borderColor: "rgba(39,54,43,.35)" }}>{t("tutorial.skipDialog.keepLearning")}</button>
              <button type="button" data-testid="tutorial-skip-confirm" onClick={confirmSkip} style={{ ...presenterButtonStyle, font: "inherit", fontSize: "1rem", background: "#8c2f1f", borderColor: "#692517" }}>{t("tutorial.skipDialog.confirm")}</button>
              <button type="button" data-testid="tutorial-skip-close" aria-label={t("tutorial.skipDialog.close")} onClick={() => setSkipConfirmationOpen(false)} style={{ ...presenterButtonStyle, font: "inherit", fontSize: "1rem", background: "transparent", color: "#465349", borderColor: "rgba(39,54,43,.35)" }}>×</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
