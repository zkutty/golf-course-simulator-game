import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createSystemControlState } from "../game/experience/systemControl";
import { previewNextSheet } from "../game/live/teeSheetPreview";
import { activeCourseLayout, updateLayout } from "../game/models/courseLayouts";
import { DEFAULT_WORLD } from "../game/models/defaults";
import { releaseBalanceProperty } from "../game/testing/releaseBalanceFixtures";
import { I18nContext } from "../i18n/context";
import { translate } from "../i18n/core";
import { TeeSheetPreview } from "./TeeSheetPreview";

describe("the public tee sheet in Pace", () => {
  it.each([9, 18] as const)("withholds an unreliable finish on a crowded fixed %i and restores the adaptive estimate", holes => {
    const course = releaseBalanceProperty("parkland", holes);
    const layout = activeCourseLayout(course);
    const world = { ...DEFAULT_WORLD, runSeed: 995463, experienceProfile: "relaxed" as const,
      economicPressure: "friendly" as const, systemControl: createSystemControlState("relaxed") };
    const manual = updateLayout(course, layout.id, { operations: {
      ...layout.operations!, starterSpacing: "manual", teeIntervalMinutes: 10,
    } });
    const render = (target: typeof course) => renderToStaticMarkup(
      <I18nContext.Provider value={{ locale: "en", setLocale() {}, t: (key, params) => translate("en", key, params) }}>
        <TeeSheetPreview course={target} world={world} dayIndex={0} publicThreeHoleOperation={false} full={false} />
      </I18nContext.Provider>,
    );
    const before = previewNextSheet(manual, world, 0, false);
    expect(before.backlog).toBe(true);
    const warning = render(manual);
    expect(warning).toContain("Finish uncertain");
    expect(warning).toContain("refund");
    expect(warning).not.toContain("Estimated finish");
    expect(previewNextSheet(manual, world, 0, false)).toEqual(before);
    const adaptive = render(course);
    expect(adaptive).toContain("Estimated finish");
    expect(adaptive).not.toContain("Finish uncertain");
  });
});
