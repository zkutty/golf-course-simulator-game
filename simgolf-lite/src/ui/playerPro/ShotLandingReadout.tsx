import type { Ref } from "react";
import { useI18n } from "../../i18n/useI18n";
import "./ShotLandingReadout.css";

export function ShotLandingReadout({ metrics, elementRef }: {
  metrics: { carry: number; roll: string } | null;
  elementRef: Ref<HTMLDivElement>;
}) {
  const { t } = useI18n();
  if (!metrics) return null;
  return <div ref={elementRef} className="cc-shot-landing-readout" data-testid="player-shot-landing-readout"
    role="note" aria-label={t("playerPro.shot.landingReadout.label", metrics)}>
    <span>{t("playerPro.shot.landingReadout.carry")} <strong data-testid="landing-readout-carry">{t("playerPro.shot.metric.yards", { yards: metrics.carry })}</strong></span>
    <span>{t("playerPro.shot.landingReadout.roll")} <strong data-testid="landing-readout-roll">{t("playerPro.shot.metric.yards", { yards: metrics.roll })}</strong></span>
  </div>;
}
