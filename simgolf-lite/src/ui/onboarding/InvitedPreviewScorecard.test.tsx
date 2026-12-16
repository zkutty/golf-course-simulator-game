import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { InvitedPreviewEvidence, InvitedPreviewGolferEvidence, InvitedPreviewShotEvidence } from "../../game/onboarding/invitedPreview";
import { I18nContext } from "../../i18n/context";
import { translate } from "../../i18n/core";
import { InvitedPreviewScorecard } from "./InvitedPreviewScorecard";

const swing = (shotNumber: number, lieAfter: string, penaltyStrokes: number): InvitedPreviewShotEvidence => ({
  shotNumber, lieAfter, penaltyStrokes, intent: "safe", club: "9I",
  from: { x: 0, y: 0 }, landing: { x: 1, y: 1 }, rest: { x: 1, y: 1 },
});

const par: InvitedPreviewGolferEvidence = {
  id: "par", name: "Jamie L.", archetype: "lowHandicap", par: 3, strokes: 3, expectedScore: 3,
  reaction: "pleased", satisfaction: 75, thought: "Good line to the flag.",
  shots: [swing(1, "green", 0)],
  scoreEvidence: { version: 1, finish: "automatic-putts", swings: [{ physicalRest: null, penaltyStrokes: 0, automaticPutts: 2, strokeCost: 3 }] },
};

const highScore: InvitedPreviewGolferEvidence = {
  ...par, id: "high", name: "Alex C.", archetype: "casual", strokes: 16,
  reaction: "frustrated", thought: "A long way to the green.",
  shots: Array.from({ length: 8 }, (_, index) => swing(index + 1, "fairway", 1)),
  scoreEvidence: {
    version: 1,
    finish: "attempt-limit",
    swings: Array.from({ length: 8 }, () => ({ physicalRest: null, penaltyStrokes: 1, automaticPutts: 0, strokeCost: 2 })),
  },
};

function markup(group: InvitedPreviewGolferEvidence[], showReactions = false) {
  const evidence: InvitedPreviewEvidence = { version: 1, id: "scorecard", runSeed: 2, holeFingerprint: "11223344", holeIndex: 0, holeId: "h1", courseName: "Test Links", group };
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: "en", setLocale: () => {}, t: (key, params) => translate("en", key, params) }}>
      <InvitedPreviewScorecard evidence={evidence} showReactions={showReactions} />
    </I18nContext.Provider>,
  );
}

describe("invited scorecard", () => {
  it("leads with both actual scores and explains the whole retained round", () => {
    const html = markup([highScore, par], true);
    expect(html).toContain("Alex C. · 16 on par 3");
    expect(html).toContain("Jamie L. · 3 on par 3");
    expect(html).toContain("8 swings · 8 penalty strokes · Attempt limit reached");
    expect(html).toContain("1 swing · 2 automatic putts");
    expect(html).toContain("A long way to the green.");
    expect(html).toContain("Swing 8 · 9I");
    expect(html).toContain("Next lie on fairway · 1 penalty stroke");
    expect(html).toContain("Holed with automatic putting");
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
    expect(html.match(/role="region"[^>]* hidden=""/g)).toHaveLength(2);
  });

  it("attributes a shared thought to both guests only once", () => {
    const html = markup([par, { ...highScore, thought: par.thought }], true);
    expect(html).toContain("Both golfers said");
    expect(html.split(par.thought)).toHaveLength(2);
  });

  it("preserves historical totals and identifies details the old receipt did not keep", () => {
    const { scoreEvidence: _scoreEvidence, ...legacy } = par;
    const html = markup([legacy]);
    expect(html).toContain("Jamie L. · 3 on par 3");
    expect(html).toContain("Some score details unavailable");
    expect(html).toContain("Automatic putt count unavailable.");
    expect(html).toContain("Finish status unavailable.");
    expect(html).toContain("2 strokes have no retained explanation.");
  });
});
