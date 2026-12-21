import { useEffect, useId, useMemo, useRef } from "react";
import type { Action } from "../core/actions";
import { crossingDetour, type GroundMove } from "../game/editor/groundEdits";
import { decorationAtTile, decorationRemovalQuote, decorationTiles } from "../game/models/decorations";
import { naturalFeatureRemovalQuote } from "../game/models/plantRegistry";
import { isOwnedTile } from "../game/estate/estate";
import type { Course, ObstacleType, Point } from "../game/models/types";
import { formatQuote } from "../i18n/format";
import { useI18n } from "../i18n/useI18n";
import { DECOR_LABEL_KEYS, PLANT_LABEL_KEYS, TERRAIN_LABEL_KEYS } from "./designCatalog";

export type GroundSelection = { phase: "pick" } | { phase: "review"; point: Point }
  | { phase: "move"; kind: GroundMove["kind"]; from: Point };

export function GroundObjectDialog({ course, point, cash, costMult, protectedTrees, onAction, select, review }: {
  review?: { hole: number; type: ObstacleType };
  course: Course; point: Point; cash: number; costMult: number; protectedTrees?: boolean;
  onAction: (action: Action) => void; select: (selection: GroundSelection | null) => void;
}) {
  const { t, locale } = useI18n();
  const title = useId(), ref = useRef<HTMLDialogElement>(null);
  const { x, y } = point;
  const item = review ? undefined : decorationAtTile(course, x, y);
  const plant = course.obstacles.find(o => o.x === x && o.y === y);
  const route = useMemo(() => item && crossingDetour(course, item), [course, item]);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const actions = (kind: GroundMove["kind"], net: number, canMove: boolean, locked: boolean) => {
    const amount = formatQuote(Math.abs(net), locale);
    return <div className="cc-site-review__actions">
      {canMove && !locked && <button type="button" onClick={() => select({ phase: "move", kind, from: point })}>
        {t("grounds.move")}
      </button>}
      <button type="button" disabled={locked || net > cash} onClick={() => {
        onAction({ type: kind === "nature" ? "REMOVE_OBSTACLE" : "REMOVE_DECORATION", x, y });
        select(null);
      }}>{locked ? t("grounds.protected") : t(net > 0 ? "grounds.clear" : "grounds.remove", { amount })}</button>
    </div>;
  };
  return <dialog className="cc-site-review" aria-labelledby={title} ref={ref}
    onCancel={e => { e.preventDefault(); select(null); }} onKeyDown={e => e.stopPropagation()}>
    <header><h2 id={title}>{review ? t("live.reviewTitle", {
      hole: review.hole, obstacle: t(`playerPro.shot.obstacle.${review.type}`),
    }) : t("grounds.manage")}</h2>
      <button type="button" onClick={() => select(null)}>{t("courseSetup.cancel")}</button>
    </header>
    {!route && <p>{t("grounds.stays", { terrain: t(TERRAIN_LABEL_KEYS[course.tiles[y * course.width + x]]) })}</p>}
    {plant && <section>
      <h3>{plant.plantId ? t(PLANT_LABEL_KEYS[plant.plantId]) : t(`playerPro.shot.obstacle.${plant.type}`)}</h3>
      {actions("nature", naturalFeatureRemovalQuote({ theme: course.theme, obstacle: plant, costMult }).net,
        plant.origin === "player", !!protectedTrees && plant.type === "tree")}
    </section>}
    {item && <section>
      <h3>{t(DECOR_LABEL_KEYS[item.kind])}</h3>
      {route && <p role="status">{t("grounds.banks")} {route.newSteps == null
        ? t("grounds.disconnected")
        : t("grounds.detour", { before: route.oldSteps, after: route.newSteps })}</p>}
      {actions("decor", decorationRemovalQuote(item, course.theme, costMult).net, true,
        decorationTiles(item).some(p => !isOwnedTile(course, p.x, p.y)))}
    </section>}
  </dialog>;
}
