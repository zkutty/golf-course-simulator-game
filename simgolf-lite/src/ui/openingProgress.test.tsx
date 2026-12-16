import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { applyAction } from "../core/reducer";
import { DEFAULT_STATE } from "../game/gameState";
import { createNewGame } from "../game/gen/newGame";
import { createPlayerProReferenceCourse } from "../game/testing/referenceCourse";
import { currentObjectiveFigures } from "../game/objectives/liveProgress";
import { I18nContext } from "../i18n/context";
import { translate } from "../i18n/core";
import { formatCurrency } from "../i18n/format";
import { CURRENT_SAVE_SCHEMA_VERSION, normalizeLoadedSave } from "../utils/save";
import { ClubFavoriteEntry } from "./LivingClubPanel";
import { LandOfficePanel } from "./LandOfficePanel";
import { ObjectivesPanel } from "./ObjectivesPanel";

function markup(content: ReactElement) {
  return renderToStaticMarkup(<I18nContext.Provider value={{
    locale: "en", setLocale: () => undefined, t: (key, args) => translate("en", key, args),
  }}>{content}</I18nContext.Provider>);
}

const game = createNewGame({ mode: "challenge", seed: 995458, theme: "parkland", courseName: "Oak Bend", experienceProfile: "relaxed" });
const noOp = () => undefined;

describe("opening decisions", () => {
  it("labels live and settled progress before any day close", () => {
    const { world, course } = game;
    const html = markup(<ObjectivesPanel open onClose={noOp} objectives={world.objectives} week={world.week}
      figures={currentObjectiveFigures(course, world, true)} />);
    expect(html).toContain("Closed to public play");
    expect(html).toContain("Public play needs 3 playable holes");
    expect(html).toContain("Expand to nine holes");
    expect(html).toContain("Starting cash counts");
    expect(html).toContain(formatCurrency(world.cash));
    expect(html).toContain("Last close");
    expect(html).toContain("Awaiting a complete route");
    expect(html).toContain("— / 68.0");
  });

  it("quotes one real debit, blocks insufficient cash and preserves ownership on reload", () => {
    const { world, course } = game;
    const parcel = course.estate!.parcels.find((p) => p.id === "parcel-2")!;
    const render = (cash: number) => markup(<LandOfficePanel course={course} world={{ ...world, cash }}
      selectedParcelId={parcel.id} onSelect={noOp} onCenter={noOp} onPurchase={noOp} onClose={noOp} />);
    expect(render(parcel.appraisal.total - 1)).toContain("Not enough cash");
    const state = { ...DEFAULT_STATE, course, world };
    const action = { type: "PURCHASE_PARCEL" as const, parcelId: parcel.id };
    const purchased = applyAction(state, action);
    expect(render(world.cash)).toContain(formatCurrency(purchased.world.cash));
    expect(applyAction(purchased, action).world.cash).toBe(purchased.world.cash);
    const loaded = normalizeLoadedSave({ ...purchased, schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 100 });
    expect(loaded?.course.estate?.ownedParcelIds).toContain(parcel.id);
    expect(loaded?.world.cash).toBe(purchased.world.cash);
  });

  it("shows the favorite’s route number once and keeps a custom hole name", () => {
    const course = createPlayerProReferenceCourse();
    const hole = course.holes[1];
    const render = (name: string) => markup(<ClubFavoriteEntry onInspect={noOp}
      course={{ ...course, holes: course.holes.map(h => h === hole ? { ...h, name } : h) }}
      favorite={{ holeId: hole.id!, courseId: course.activeCourseId!, courseName: course.name,
        holeNumber: 2, week: 1, day: 0, nickname: "The Clearing", pleased: 9, acknowledged: true }} />);
    expect(render("Hole 2")).toContain(" · Hole 2</button>");
    expect(render("Hole 2")).not.toContain("Hole 2 · Hole 2");
    expect(render("Old Orchard")).toContain(" · Hole 2 · Old Orchard</button>");
  });

  it("keeps the historical journal readable after the hole is removed", () => {
    const html = markup(<ClubFavoriteEntry course={game.course} onAcknowledge={noOp} onInspect={noOp}
      favorite={{ holeId: "retired", courseId: "course-primary", courseName: "Oak Bend", holeNumber: 3,
        week: 2, day: 4, nickname: "Bluebell Hollow", pleased: 9, acknowledged: true }} />);
    expect(html).toContain("Bluebell Hollow");
    expect(html).toContain("9 of the first 12");
    expect(html).toContain("Week 2, day 5");
    expect(html).toContain("no longer on a route");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<input");
  });
});
