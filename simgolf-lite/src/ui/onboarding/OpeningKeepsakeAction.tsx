import { useMemo, useState } from "react";
import type { Course, World } from "../../game/models/types";
import type { InvitedPreviewEvidence } from "../../game/onboarding/invitedPreview";
import type { OpeningDemo } from "../../game/onboarding/openingDemo";
import {
  createOpeningKeepsake, isSameOpeningKeepsake, loadOpeningKeepsake, recallsOpeningKeepsake, saveOpeningKeepsake,
} from "../../game/livingClub/openingKeepsake";
import { useI18n } from "../../i18n/useI18n";
import { presenterButtonStyle } from "./presenterStyles";

export function OpeningKeepsakeAction({ course, world, baseline, opening }: {
  course: Course;
  world: World;
  baseline: InvitedPreviewEvidence;
  opening: OpeningDemo;
}) {
  const { t } = useI18n();
  const [kept, setKept] = useState(loadOpeningKeepsake);
  const [failed, setFailed] = useState(false);
  const current = useMemo(() => createOpeningKeepsake(course, world, baseline, opening, 0), [course, world, baseline, opening]);
  if (!current) return null;
  if (kept && isSameOpeningKeepsake(kept, current)) return <p role="status" data-testid="opening-keepsake-saved">{t("opening.keepsake.saved")}</p>;
  const recalled = kept && recallsOpeningKeepsake(kept, current, baseline);
  return <div className="cc-opening-summary">
    {recalled && <p data-testid="opening-keepsake-recall">{t("opening.keepsake.recall", {
      name: kept.golferName, hole: kept.holeNumber, before: kept.strokesBefore, after: kept.strokesAfter,
    })}</p>}
    <button type="button" style={presenterButtonStyle} data-testid="opening-keep-visit" onClick={() => {
      const visit = { ...current, savedAt: Date.now() };
      if (saveOpeningKeepsake(visit)) {
        setKept(visit);
        setFailed(false);
      } else {
        setFailed(true);
      }
    }}>{t(kept ? "opening.keepsake.replace" : "opening.keepsake.keep")}</button>
    {failed && <p role="status">{t("opening.keepsake.saveFailed")}</p>}
  </div>;
}
