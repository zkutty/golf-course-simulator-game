import { useMemo, useState } from "react";
import type { EditorEditSnapshot } from "../game/editor/editorHistory";
import { compareTerrainEdit, terrainReceipt } from "../game/editor/terrainReceipt";
import { formatCurrency } from "../i18n/format";
import { registerFirstFairwayReportCatalog } from "../i18n/firstFairwayReportCatalog";
import { useI18n } from "../i18n/useI18n";
import "./TerrainReceipt.css";

registerFirstFairwayReportCatalog();

export default function TerrainReceipt({ edit, onInspect, onUndo }: {
  edit: EditorEditSnapshot;
  onInspect: (index: number) => void;
  onUndo: () => void;
}) {
  const { t } = useI18n();
  const receipt = useMemo(() => edit.afterPaint && terrainReceipt(edit.course, edit.afterPaint), [edit]);
  const [preview, setPreview] = useState<{ edit: EditorEditSnapshot; rows: ReturnType<typeof compareTerrainEdit> }>();
  if (!receipt || edit.editCash == null) return null;
  const index = receipt.holes.length === 1 ? receipt.holes[0] : null;
  return <section className="cc-terrain-receipt" data-testid="terrain-receipt">
    <div role="status">
      <strong>{t(index != null ? "edit.near" : receipt.holes.length ? "edit.shared" : "edit.away",
        { holes: receipt.holes.map(i => i + 1).join(", ") })}</strong>
      <span>{t(edit.editCash < 0 ? "edit.credit" : "edit.cost",
        { count: receipt.count, cost: formatCurrency(Math.abs(edit.editCash)) })}</span>
    </div>
    <div className="cc-terrain-actions">
      {index != null && <>
        <button type="button" data-testid="edit-inspect" onClick={() => onInspect(index)}>{t("edit.inspect", { hole: index + 1 })}</button>
        <button type="button" data-testid="edit-compare" aria-expanded={preview?.edit === edit}
          onClick={() => setPreview(preview?.edit === edit ? undefined : { edit, rows: compareTerrainEdit(edit, index) })}>{t("edit.compare")}</button>
      </>}
      <button type="button" data-testid="edit-undo" onClick={onUndo}>{t("holeInspector.undo")}</button>
    </div>
    {preview?.edit === edit && <div role="status" data-testid="edit-results">
      {preview.rows ? <>
        <b>{t("edit.test")}</b>
        {preview.rows.map(row => <div key={row.golferId}>{t("edit.result", {
          golfer: row.golferName, before: row.strokesBefore, after: row.strokesAfter,
          from: Math.round(row.satisfactionBefore), to: Math.round(row.satisfactionAfter),
        })}</div>)}
      </> : t("edit.noTest")}
    </div>}
  </section>;
}
