import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { SelectedGolferDetail } from "../hooks/useLiveSimulation";
import { I18nContext } from "../i18n/context";
import { translate } from "../i18n/core";
import { GolferInspector } from "./GolferInspector";

const player: SelectedGolferDetail = {
  id: 4, name: "Sid", archetype: "casual", color: "#336644", currentHole: 0,
  strokes: 0, scoreToPar: 0, mood: .65, thought: null, holePar: [3, 4], holeStrokes: [3, 5],
  scoredHoles: 0, spent: 10, wallet: 20, teeSet: "member", pinRotation: "A",
  holeReactions: [{
    holeId: "h1", version: 1, expectedScore: 3, actualScore: 3, satisfaction: .7,
    facts: [], outcome: "neutral", thought: "", gimme: true,
  }],
};

function render(selected: SelectedGolferDetail) {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: "en", setLocale() {}, t: (key, params) => translate("en", key, params) }}>
      <GolferInspector selected={selected} following onClose={() => {}} />
    </I18nContext.Provider>,
  );
}

it("keeps a precomputed concession private until scored and includes it in the original hole total", () => {
  expect(render(player)).not.toContain("conceded");
  const restored = render({ ...player, scoredHoles: 2, strokes: 8, scoreToPar: 1 });
  expect(restored).toContain("Hole 1 · Par 3 · 3 strokes · Even");
  expect(restored).toContain("Hole 2 · Par 4 · 5 strokes · +1");
  expect(restored.match(/Includes 1 conceded putt/g)).toHaveLength(1);
  expect(render({ ...player, scoredHoles: 1, holeReactions: undefined })).not.toContain("conceded");
  expect(render({ ...player, scoredHoles: 1 })).not.toContain("Gimme · 1 stroke");
});
