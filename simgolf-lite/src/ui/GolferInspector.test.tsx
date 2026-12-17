import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { normalizeLivingClub } from "../game/livingClub/livingClub";
import type { RegularGolfer } from "../game/livingClub/types";
import type { SelectedGolferDetail } from "../hooks/useLiveSimulation";
import { I18nContext } from "../i18n/context";
import { translate } from "../i18n/core";
import { GolferInspector } from "./GolferInspector";

const regular = normalizeLivingClub({ regulars: [{ id: "guest-1-1-1-0", name: "Pat", member: true,
  archetype: "senior", visits: 6, rounds: 4, bestToPar: -2, favoriteHoleId: "pond" }] }).regulars[0];

function inspect(personId?: string, record?: RegularGolfer) {
  const selected: SelectedGolferDetail = {
    id: 42, personId, name: "Pat", archetype: "senior", color: "#eeeeee",
    currentHole: 0, strokes: 1, scoreToPar: 0, mood: .7, thought: null,
    holePar: [3], holeStrokes: [1], scoredHoles: 0, spent: 0, wallet: 75, teeSet: "member", pinRotation: "A",
  };
  return renderToStaticMarkup(<I18nContext.Provider value={{ locale: "en", setLocale: () => undefined, t: (key, params) => translate("en", key, params) }}>
    <GolferInspector selected={selected} regular={record} onClose={() => undefined}
      holes={[{ id: "pond", name: "Pond Bend", tee: null, green: null, parMode: "AUTO" }]} />
  </I18nContext.Provider>);
}

describe("public golfer identity", () => {
  it("shows current membership and recorded club history for the selected person", () => {
    const html = inspect(regular.id, regular);
    expect(html).toContain("Member ·");
    expect(html).toContain("6 visits · Best round -2 · Favorite hole Pond Bend");
    const first = inspect(regular.id, { ...regular, visits: 1, member: false, bestToPar: 99, favoriteHoleId: "gone" });
    expect(first).toContain("Regular ·");
    expect(first).toContain("1 visit<");
    expect(first).not.toMatch(/Best round|Favorite hole/);
  });

  it("does not borrow membership from the tee, a stale selection or a matching name", () => {
    const guest = inspect("guest-2-1-2-0", regular);
    expect(guest).toContain("Visitor ·");
    expect(guest).not.toContain("golfer-club-history");
    for (const id of [undefined, "unlinked-person"]) {
      expect(inspect(id, regular)).not.toMatch(/golfer-club-status|golfer-club-history/);
    }
  });
});
