import { useEffect, useId, useRef } from "react";
import type { BuildingMutationAction } from "../core/actions";
import type { Course, Point } from "../game/models/types";
import {
  buildingAtTile, buildingSiteNeedsRepair, buildingSpec, quoteBuildingRemoval, quoteBuildingSiteRepair,
} from "../game/models/buildings";
import { formatCurrency } from "../i18n/format";
import { useI18n } from "../i18n/useI18n";
import "./BuildingSiteDialog.css";

interface BuildingSiteDialogProps {
  course: Course;
  point: Point;
  cash: number;
  costMult: number;
  onAction: (action: BuildingMutationAction) => void;
  onClose: () => void;
}

export function BuildingSiteDialog({ course, point, cash, costMult, onAction, onClose }: BuildingSiteDialogProps) {
  const { locale, t } = useI18n();
  const title = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const building = buildingAtTile(course, point.x, point.y);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  if (!building || building.type === "clubhouse") return null;
  const { x, y } = building;
  const { name, w, d } = buildingSpec(building);
  const quote = quoteBuildingRemoval(course, building, costMult);
  const repair = buildingSiteNeedsRepair(course, building) ? quoteBuildingSiteRepair(course, building, costMult) : null;
  const money = (value: number) => formatCurrency(value, locale);
  const net = quote.salvage - quote.earthwork;
  const skipped = quote.cells.length - quote.changes.length;
  const remove = (site: "restore" | "blend" | "keep") => {
    onAction({ type: "REMOVE_BUILDING", x, y, site, quoteKey: quote.quoteKey });
    onClose();
  };
  return (
    <dialog ref={ref} className="cc-site-review" aria-labelledby={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => event.stopPropagation()}>
      <header>
        <h2 id={title}>{t("buildingSite.title", { building: name })}</h2>
        <button type="button" onClick={onClose}>{t("courseSetup.cancel")}</button>
      </header>
      {!quote.allowed ? <p>{t("buildingSite.unowned")}</p> : <>
        {repair && (repair.ok ? <>
          <button type="button" disabled={cash < repair.totalCost} onClick={() => {
            onAction({ type: "REPAIR_BUILDING_SITE", x, y, quotedTotal: repair.totalCost });
            onClose();
          }}>{t("buildingSite.repair", { cost: money(repair.totalCost) })}</button>
          {cash < repair.totalCost && <p>{t("buildingSite.funds")}</p>}
        </> : <p>{t("buildingSite.repairBlocked", { reason: repair.reason ?? "" })}</p>)}
        <h3>{t("buildingSite.remove")}</h3>
        <p>{t("buildingSite.salvage", { amount: money(quote.salvage) })}</p>
        {quote.mode === "blend" && <p>{t("buildingSite.estimate")}</p>}
        {quote.cells.length ? <div className="cc-site-review__plan">
          <div className="cc-site-review__tiles" style={{ gridTemplateColumns: `repeat(${w + 2}, 1fr)` }}>
            {Array.from({ length: (w + 2) * (d + 2) }, (_, i) => {
              const tx = x + i % (w + 2) - 1, ty = y + Math.floor(i / (w + 2)) - 1;
              const cell = quote.cells.find((row) => row.x === tx && row.y === ty);
              const delta = cell ? cell.target - cell.current : 0;
              const label = cell?.blocked ? t("buildingSite.skip", { x: tx, y: ty })
                : cell ? t("buildingSite.cell", { x: tx, y: ty, before: cell.current, after: cell.target }) : undefined;
              return <span key={i} title={label} aria-label={label} role={label ? "img" : undefined}
                data-wall={tx >= x && tx < x + w && ty >= y && ty < y + d}
                data-step={cell?.blocked ? "hold" : delta > 0 ? "fill" : delta < 0 ? "cut" : ""}>
                {cell?.blocked ? "×" : delta > 0 ? `+${delta}` : delta || "·"}
              </span>;
            })}
          </div>
          <div>
            <p>{t("buildingSite.map")}</p>
            {skipped > 0 && <p>{t("buildingSite.skipped", { count: skipped })}</p>}
            {quote.changes.length > 0 && <strong>{t("buildingSite.quote", { count: quote.changes.length, cost: money(quote.earthwork) })}</strong>}
          </div>
        </div> : <p>{t(quote.mode === "blend" ? "buildingSite.unchanged" : "buildingSite.flat")}</p>}
        <div className="cc-site-review__actions">
          <button type="button" onClick={() => remove("keep")}>
            <strong>{t("buildingSite.keep")}</strong>
            {t("buildingSite.receive", { amount: money(quote.salvage) })}
          </button>
          {quote.changes.length > 0 && <button type="button" disabled={net + cash < 0} onClick={() => remove(quote.mode)}>
            <strong>{t(quote.mode === "blend" ? "buildingSite.blend" : "buildingSite.restore")}</strong>
            {t(net < 0 ? "buildingSite.pay" : "buildingSite.receive", { amount: money(Math.abs(net)) })}
          </button>}
        </div>
        {net + cash < 0 && <p>{t("buildingSite.funds")}</p>}
      </>}
    </dialog>
  );
}
