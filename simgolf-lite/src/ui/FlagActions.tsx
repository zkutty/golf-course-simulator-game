import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { placeFlagActions, type FlagAnchor, type FlagActionPlacement } from "./flagActionsPlacement";
import "./FlagActions.css";

const CONTROL_SELECTOR = [
  ".cc-workspace-nav", ".cc-live-controls", ".cc-live-totals",
  ".cc-minimap", ".cc-minimap-toggle", ".cc-design-dock", ".cc-practice",
  ".cc-golfer-inspector", ".cc-hole-inspector", ".cc-opening-watch",
  ".cc-course-pane > [role='dialog']",
].join(",");

export function FlagActions({ anchor, courseWide, practiceFallback, onPlacementUnavailable, label, hint, onAction, onDismiss, dismissLabel }: {
  anchor: FlagAnchor | null;
  courseWide?: boolean;
  practiceFallback?: boolean;
  onPlacementUnavailable?: (unavailable: boolean) => void;
  label: string;
  hint: string;
  onAction: () => void;
  onDismiss: () => void;
  dismissLabel: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const hintId = useId();
  const [position, setPosition] = useState<FlagActionPlacement | null>(null);
  const latestAnchor = useRef(anchor);
  const update = useRef<(() => void) | null>(null);
  useEffect(() => {
    onPlacementUnavailable?.(Boolean(practiceFallback && anchor && !position));
  }, [anchor, position, practiceFallback, onPlacementUnavailable]);
  useLayoutEffect(() => {
    latestAnchor.current = anchor;
    update.current?.();
  }, [anchor]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const card = cardRef.current;
    const pane = root?.closest<HTMLElement>(".cc-course-pane");
    if (!root || !card || !pane) return;
    let frame = 0;
    let stopped = false;
    const observed = new Set<Element>();
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => schedule()) : null;
    function measure() {
      frame = 0;
      if (stopped || !pane || !card) return;
      const bounds = pane.getBoundingClientRect();
      const controls = Array.from(pane.querySelectorAll<HTMLElement>(CONTROL_SELECTOR));
      const obstacles = controls.flatMap(control => {
        if (!observed.has(control)) { resize?.observe(control); observed.add(control); }
        const rect = control.getBoundingClientRect();
        const style = window.getComputedStyle(control);
        if (!rect.width || !rect.height || style.visibility === "hidden" || style.display === "none") return [];
        return [{ left: rect.left - bounds.left, top: rect.top - bounds.top, width: rect.width, height: rect.height }];
      });
      const next = placeFlagActions({
        anchor: latestAnchor.current, courseWide, practiceFallback,
        pane: { width: pane.clientWidth, height: pane.clientHeight },
        card: { width: card.offsetWidth, height: card.offsetHeight },
        obstacles,
      });
      setPosition(current => current?.detached === next?.detached && current?.left === next?.left && current?.top === next?.top
        && current?.tipX === next?.tipX && current?.tipY === next?.tipY ? current : next);
    }
    function schedule() { if (!frame && !stopped) frame = window.requestAnimationFrame(measure); }
    resize?.observe(pane);
    resize?.observe(card);
    // Navigation menus and dock changes can alter the available map area
    // without resizing the pane itself. Ignore our own measured positioning.
    const mutations = typeof MutationObserver !== "undefined" ? new MutationObserver(records => {
      if (records.some(record => record.target instanceof Element && !root.contains(record.target)
        && (record.type === "childList" || record.target.matches(CONTROL_SELECTOR)))) schedule();
    }) : null;
    mutations?.observe(pane, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    pane.addEventListener("transitionend", schedule);
    window.addEventListener("resize", schedule);
    update.current = schedule;
    measure();
    return () => {
      update.current = null;
      stopped = true;
      if (frame) window.cancelAnimationFrame(frame);
      resize?.disconnect();
      mutations?.disconnect();
      pane.removeEventListener("transitionend", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [label, hint, courseWide, practiceFallback]);

  return <div ref={rootRef} className="cc-flag-actions-layer"
    onPointerDown={event => event.stopPropagation()}
    onClick={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key === "Escape") { event.preventDefault(); onDismiss(); }
    }}>
    {position && !position.detached && anchor && <svg className="cc-flag-actions-leader" aria-hidden="true">
      <line x1={anchor.x + (position.tipX - anchor.x) * 0.52}
        y1={anchor.y + (position.tipY - anchor.y) * 0.52}
        x2={position.tipX} y2={position.tipY} />
    </svg>}
    <aside ref={cardRef} className="cc-flag-actions" data-testid="flag-actions"
      data-course-wide={courseWide} data-practice-fallback={practiceFallback} data-detached={position?.detached} aria-label={label} aria-hidden={!position} inert={!position}
      style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? "visible" : "hidden" }}>
      <button type="button" className="cc-flag-actions-primary" data-testid="flag-action"
        aria-describedby={hintId} onClick={onAction}>
        <span className="cc-flag-actions-label">{label}<span aria-hidden="true">›</span></span>
        <span className="cc-flag-actions-hint" id={hintId}>{hint}</span>
      </button>
      <button type="button" className="cc-flag-actions-dismiss" data-testid="flag-dismiss"
        aria-label={dismissLabel} title={dismissLabel} onClick={onDismiss}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" /></svg>
      </button>
    </aside>
  </div>;
}
