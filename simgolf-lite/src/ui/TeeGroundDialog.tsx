import { useEffect, useId, useRef } from "react";
import type { Action } from "../core/actions";
import type { TeeGroundQuote, TeeSurface } from "../game/editor/teeGround";
import type { MessageKey } from "../i18n/catalog";
import { formatCurrency } from "../i18n/format";
import { useI18n } from "../i18n/useI18n";
import "./BuildingSiteDialog.css";

const SURFACES: Record<TeeSurface, MessageKey> = {
  fairway: "designDock.terrain.fairway", deep_rough: "designDock.terrain.deepRough",
  sand: "designDock.terrain.sand", waste_area: "designDock.terrain.wasteArea",
  path: "designDock.terrain.path", green: "designDock.terrain.green", tee: "designDock.terrain.tee",
};

export interface TeeGroundReview {
  action: Extract<Action, { type: "MOVE_TEE" | "SET_TEE_BOX" | "REMOVE_TEE_BOX" }>;
  quote: TeeGroundQuote;
  finalTee?: boolean;
}

export function TeeGroundDialog({ review, cash, onChoose, onCancel }: {
  review: TeeGroundReview;
  cash: number;
  onChoose: (action: TeeGroundReview["action"]) => void;
  onCancel: () => void;
}) {
  const { action, quote, finalTee } = review;
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { t, locale } = useI18n();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const choice = (net: number, terrain?: TeeSurface) => (
    <button type="button" disabled={net > 0 && net > cash}
      onClick={() => onChoose({ ...action, quotedNet: net, restoreTeeGround: terrain })}>
      <strong>{terrain ? t("teeGround.prior", { surface: t(SURFACES[terrain]) })
        : t(quote.retired === undefined ? "courseSetup.confirm" : "teeGround.rough")}</strong>
      {t(net < 0 ? "buildingSite.receive" : "buildingSite.pay", { amount: formatCurrency(Math.abs(net), locale) })}
      {net > 0 && net > cash && <div>{t("courseSetup.shortfall", { amount: formatCurrency(net - cash, locale) })}</div>}
    </button>
  );
  return (
    <dialog ref={ref} className="cc-site-review" aria-labelledby={title} onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <header>
        <h2 id={title}>{t(action.type === "REMOVE_TEE_BOX" ? "teeGround.remove" : "teeGround.move")}</h2>
        <button type="button" onClick={onCancel}>{t("courseSetup.cancel")}</button>
      </header>
      {finalTee && <p>{t("teeGround.last")}</p>}
      {quote.restore && <p>{t("teeGround.choice")}</p>}
      <div className="cc-site-review__actions">
        {choice(quote.net)}
        {quote.restore && choice(quote.restore.net, quote.restore.terrain)}
      </div>
    </dialog>
  );
}
