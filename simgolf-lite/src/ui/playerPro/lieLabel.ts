import type { Translator } from "../../i18n/context";
import type { MessageKey } from "../../i18n/catalog";

const LIE_LABELS: Readonly<Partial<Record<string, MessageKey>>> = {
  tee: "designDock.terrain.tee", fairway: "designDock.terrain.fairway",
  rough: "designDock.terrain.rough", deep_rough: "designDock.terrain.deepRough",
  sand: "designDock.terrain.sand", waste_area: "designDock.terrain.wasteArea",
  green: "designDock.terrain.green", path: "designDock.terrain.path",
  water: "designDock.terrain.water", wetland: "designDock.terrain.wetland",
  cup: "playerPro.shot.lie.cup", out_of_bounds: "playerPro.shot.lie.out_of_bounds",
};

export function lieLabel(lie: string, t: Translator): string {
  const key = LIE_LABELS[lie];
  return key ? t(key) : lie;
}
