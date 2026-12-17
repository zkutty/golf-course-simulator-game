import type { Course, World } from "../game/models/types";
import { activeCourseLayout } from "../game/models/courseLayouts";
import { GREEN_FEE_MAX } from "../game/models/greenFee";
import { greenFeePolicy } from "../game/seasons/seasons";
import { formatCurrency } from "../i18n/format";
import { useI18n } from "../i18n/useI18n";

export function GreenFeePolicy({ course, world, bookedFee, quick, onKeep }: {
  course: Course; world: World; bookedFee?: number; quick?: boolean; onKeep?: () => void;
}) {
  const { t } = useI18n();
  const layout = activeCourseLayout(course);
  const policy = greenFeePolicy(course, world, layout);
  const next = formatCurrency(policy.next);
  return <div data-testid="green-fee-policy" style={{ display: "grid", gap: 4, fontSize: "0.75rem", lineHeight: 1.4 }}>
    <strong>{t("fee.posted", { fee: formatCurrency(layout.greenFee), next })}</strong>
    {bookedFee != null && <span>{t("fee.booked", { fee: formatCurrency(bookedFee) })}</span>}
    {policy.fixed != null ? <span>{t("fee.fixed")}</span>
      : policy.automatic ? <>
        <span>{t("fee.auto", { baseline: formatCurrency(policy.baseline), percent: Math.round(policy.multiplier * 100) })}</span>
        <span>{t(quick ? "fee.takeover" : "fee.temporary")}</span>
        {onKeep && <button type="button" data-testid="keep-green-fee" onClick={onKeep}>
          {t("fee.keep", { fee: formatCurrency(layout.greenFee) })}
        </button>}
      </> : <span>{t("fee.manual")}</span>}
    <span>{t("fee.range", { max: formatCurrency(GREEN_FEE_MAX) })}</span>
  </div>;
}
