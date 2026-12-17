import type { Course, Point } from "../game/models/types";
import { treeBeds } from "../game/geometry/treeFootprint";
import { translateCurrent as t } from "../i18n/core";
import { formatCurrency } from "../i18n/format";
import { GREEN_TREE_REVIEW_RADIUS, greenTreeRemovalReview, nearbyGreenTrees } from "./greenTreeReviewModel";

export interface GreenTreeReviewProps {
  course: Course;
  pin: Point | null;
  cash?: number;
  costMult?: number;
  protectedTrees?: boolean;
  editingLocked?: boolean;
  onRemoveTree?: (point: Point) => void;
  onMovePin?: () => void;
  highlightedTree?: Point | null;
  onPreviewTree?: (point: Point | null) => void;
  onFocusTree?: (point: Point | null) => void;
  onLocateTree?: (point: Point) => void;
  onClearTree?: () => void;
}

export function GreenTreeReview({ course, pin, cash = 0, costMult = 1, protectedTrees = false, editingLocked = false, onRemoveTree, onMovePin, highlightedTree, onPreviewTree, onFocusTree, onLocateTree, onClearTree }: GreenTreeReviewProps) {
  const trees = nearbyGreenTrees(course, pin);
  if (!pin || trees.length === 0) return null;
  const beds = treeBeds(course);
  const scale = 16;
  const matches = (tree: Point) => tree.x === highlightedTree?.x && tree.y === highlightedTree.y;
  return <section data-testid="green-tree-review" aria-label={t("greenTrees.title")} style={{ marginTop: 10, padding: 10, border: "1px solid #b8bd9c", borderRadius: 7, background: "#f3f5e9", fontSize: "0.6875rem" }}>
    <strong>{t("greenTrees.title")}</strong>
    <p style={{ margin: "5px 0", lineHeight: 1.4 }}>{t("greenTrees.help", { yards: Math.round(GREEN_TREE_REVIEW_RADIUS * course.yardsPerTile) })}</p>
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <svg role={onLocateTree ? "group" : "img"} aria-label={t("greenTrees.mapAria")} viewBox="0 0 144 144" width="120" height="120" style={{ flexShrink: 0, borderRadius: 6, background: "#e5ebd6" }}>
        <circle cx="72" cy="72" r={GREEN_TREE_REVIEW_RADIUS * scale} fill="none" stroke="#8a9571" strokeDasharray="3 3" />
        <path d="M72 14V130M14 72H130" stroke="#d0d8bd" />
        <text x="72" y="11" textAnchor="middle" fontSize="10" fill="#47543a">{t("greenTrees.north")}</text>
        <circle cx="72" cy="72" r="5" fill="#fff" stroke="#4a5e31" />
        <path d="M72 72V56L84 60L72 64" fill="#a13b28" stroke="#a13b28" />
        {trees.map((tree, index) => <g key={`${tree.x},${tree.y}`}
          role={onLocateTree ? "button" : undefined} tabIndex={onLocateTree ? 0 : undefined}
          aria-label={t("greenTrees.locateAria", { number: index + 1 })}
          onPointerEnter={() => onPreviewTree?.(tree)} onPointerLeave={() => onPreviewTree?.(null)}
          onFocus={() => (onFocusTree ?? onPreviewTree)?.(tree)} onBlur={() => (onFocusTree ?? onPreviewTree)?.(null)}
          onClick={() => onLocateTree?.(tree)} onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onLocateTree?.(tree); }
          }}
          style={{ cursor: onLocateTree ? "pointer" : undefined }} transform={`translate(${72 + (tree.x - pin.x) * scale},${72 + (tree.y - pin.y) * scale})`}>
          <title>{t("greenTrees.tree", { number: index + 1, x: tree.x, y: tree.y })}</title>
          <circle r={matches(tree) ? "10" : "8"} fill={matches(tree) ? "#8c5415" : "#3c642f"} stroke={matches(tree) ? "#ffe49a" : "#fff"} strokeWidth={matches(tree) ? 3 : 1} />
          <text textAnchor="middle" y="3" fontSize="9" fill="#fff">{index + 1}</text>
        </g>)}
      </svg>
      <div style={{ minWidth: 0, flex: 1, display: "grid", gap: 7 }}>
        {trees.map((tree, index) => {
          const { quote, blocked } = greenTreeRemovalReview(course, tree, cash, costMult, protectedTrees);
          return <div key={`${tree.x},${tree.y}`} data-testid={`review-green-tree-${tree.x}-${tree.y}`}
            data-highlighted={matches(tree) ? "true" : "false"}
            onPointerEnter={() => onPreviewTree?.(tree)} onPointerLeave={() => onPreviewTree?.(null)}
            onFocus={() => (onFocusTree ?? onPreviewTree)?.(tree)} onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) (onFocusTree ?? onPreviewTree)?.(null);
            }}
            style={{ padding: 5, borderRadius: 5, border: `1px solid ${matches(tree) ? "#a16b22" : "transparent"}`, background: matches(tree) ? "#fff0c7" : "transparent" }}>
            {onLocateTree && <button type="button" data-testid={`locate-green-tree-${tree.x}-${tree.y}`}
              aria-label={t("greenTrees.locateAria", { number: index + 1 })} aria-pressed={matches(tree)}
              onClick={() => onLocateTree(tree)} style={{ display: "block", minHeight: 32, marginBottom: 3, fontSize: "0.6875rem", fontWeight: 700 }}>
              {t("greenTrees.locate", { number: index + 1 })}
            </button>}
            <div>{t("greenTrees.tree", { number: index + 1, x: tree.x, y: tree.y })}</div>
            <small>{t(tree.origin === "player" ? "greenTrees.planted" : tree.origin === "natural" ? "greenTrees.natural" : "greenTrees.existing")}</small>
            {beds.has(tree.y * course.width + tree.x) && <div>{t("treeSiting.roughLie")}</div>}
            {onRemoveTree && !editingLocked && <button type="button" data-testid={`remove-green-tree-${tree.x}-${tree.y}`} disabled={blocked !== null} onClick={() => onRemoveTree({ x: tree.x, y: tree.y })} style={{ display: "block", marginTop: 3, fontSize: "0.625rem" }}>
              {blocked ? t(`greenTrees.${blocked}`) : t(quote.net < 0 ? "greenTrees.removeRefund" : "greenTrees.removeCost", { amount: formatCurrency(Math.abs(quote.net)) })}
            </button>}
          </div>;
        })}
      </div>
    </div>
    {highlightedTree && onClearTree && <button type="button" data-testid="clear-green-tree-highlight" onClick={onClearTree} style={{ marginTop: 6, minHeight: 32, fontSize: "0.6875rem" }}>{t("greenTrees.clearHighlight")}</button>}
    {onMovePin && !editingLocked && <button type="button" onClick={() => { onClearTree?.(); onMovePin(); }} style={{ marginTop: 6, fontSize: "0.6875rem" }}>{t("greenTrees.movePin")}</button>}
  </section>;
}
