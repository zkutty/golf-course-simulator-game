import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nContext } from "../../i18n/context";
import { translate, type Locale } from "../../i18n/core";
import { PracticeGolferInspector, type PracticeGolferDetail } from "./PracticeGolferInspector";

const guest: PracticeGolferDetail = {
  id: "guest-1", name: "Lee J.", status: "visitor", partner: "Alex R.", hole: 3,
  par: 4, shot: 2, strokes: 1, club: "7 Iron", lie: "Fairway", completed: [], color: "#456479",
};

function render(golfers: PracticeGolferDetail[], selectedId: string | null = guest.id, following = false, locale: Locale = "en") {
  return renderToStaticMarkup(<I18nContext.Provider value={{
    locale, setLocale: () => undefined, t: (key, params) => translate(locale, key, params),
  }}>
    <PracticeGolferInspector golfers={golfers} selectedId={selectedId} following={following}
      onSelect={() => undefined} onFollow={() => undefined} />
  </I18nContext.Provider>);
}

describe("practice golfer inspector", () => {
  it("offers a keyboard picker only when there are real players available", () => {
    expect(render([])).toBe("");
    for (const id of [null, "absent"]) {
      const html = render([guest], id);
      expect(html).toContain('data-testid="practice-golfers-toggle"');
      expect(html).toContain('aria-expanded="false"');
      expect(html).not.toContain('data-testid="practice-golfer-inspector"');
    }
  });

  it("shows only the selected player's current evidence and no projected result", () => {
    const html = render([guest, { ...guest, id: "member", name: "Jules P.", status: "member" }]);
    for (const text of ["Lee J.", "Visitor", "Playing with Alex R.", "1 stroke", "Shot 2 · 7 Iron · Fairway", 'fill="#456479"', 'aria-pressed="false"']) {
      expect(html).toContain(text);
    }
    for (const text of ["Jules P.", "Member", "visits", "Skill", "Handicap", "Best round", "Scorecard", "Last visit", "Back to my shot"]) {
      expect(html).not.toContain(text);
    }
  });

  it("shows real history and earned totals once, including the just-finished hole", () => {
    const html = render([{ ...guest, status: "member", finished: true, strokes: 4, mood: .86, visits: 9, best: -2,
      skill: .764, archetype: "lowHandicap", favoriteHole: 2, thought: "Nice course & kind faces.",
      completed: [{ hole: 2, par: 3, strokes: 4 }],
      events: [1, 2, 3, 4].map(shot => ({ hole: 3, shot, text: "Shot event " + shot })),
    }], guest.id, true);
    for (const text of ["Member", "Holed out", "Skill 76/100", "Low handicap golfer", "9 visits", "Last visit · Delighted",
      "Best round -2", "Favorite hole 2", "Nice course &amp; kind faces.", "Scorecard · 2 holes · +1", "4 strokes · Even",
      "Shot event 4", "Shot event 2", 'aria-pressed="true"', 'aria-label="Stop following golfer"']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('data-following="true"');
    expect(html).toContain('data-testid="practice-back-to-shot"');
    expect(html).toContain("Back to my shot");
    expect(html).not.toContain("7 Iron");
    expect(html).not.toContain("Shot event 1");
    expect(html.indexOf("Shot event 4")).toBeLessThan(html.indexOf("Shot event 2"));
  });

  it("keeps live needs and remarks visible while following and preserves the supplied memory order", () => {
    const g = { ...guest, needs: { hunger: 0, thirst: 99.8 }, activity: "A drink for Lee & Alex",
      memories: ["Met Alex on the fifth.", "Lunch on the turn."] };
    const html = render([g], g.id, true);
    expect(html).toContain('aria-label="Hunger" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"');
    expect(html).toContain('aria-label="Thirst" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"');
    expect(html).toContain("A drink for Lee &amp; Alex");
    expect(html).toContain("<summary>Memories</summary><ol><li>Met Alex on the fifth.</li><li>Lunch on the turn.</li>");
    expect(render([g], g.id, true, "pseudo")).not.toMatch(/golfer\.needs\.|undefined|NaN/);
    expect(render([guest])).not.toMatch(/golfer-needs|golfer-activity|golfer-memories/);
  });

  it("shows a pickup without inventing another shot or counting it toward the score", () => {
    const html = render([{ ...guest, pickedUp: true, strokes: 12, shot: 13,
      completed: [{ hole: 2, par: 4, strokes: 4 }] }]);
    expect(html).toContain("Picked up · No score");
    expect(html).toContain("Scorecard · 1 hole · Even");
    expect(html).not.toMatch(/Shot 13|7 Iron|Holed out/);
  });

  it("keeps a walking regular's completed score and retires the last club", () => {
    const regular = { ...guest, status: "regular" as const, finished: true, walkingToTee: true,
      completed: [{ hole: 3, par: 4, strokes: 4 }], best: 0, visits: 1 };
    const html = render([regular]);
    expect(html).toContain("Regular");
    expect(html).toContain("Walking to the next tee");
    expect(html).toContain("Best round Even");
    expect(html).toContain("Scorecard · 1 hole · Even");
    expect(html).not.toContain("7 Iron");
    expect(render([regular], guest.id, false, "pseudo")).not.toMatch(/practice\.people\.|undefined|NaN/);
  });
});
