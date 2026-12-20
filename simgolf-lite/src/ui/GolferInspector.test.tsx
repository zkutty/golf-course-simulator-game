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

function render(selected: SelectedGolferDetail, review?: { hole: number; same: boolean }) {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: "en", setLocale() {}, t: (key, params) => translate("en", key, params) }}>
      <GolferInspector selected={selected} review={review} onReviewObstacle={() => {}} following onFollowQueue={() => {}} onClose={() => {}} />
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

it("shows the queue depth, the return guest and a new handoff only when available", () => {
  const ahead = { kind: "ahead" as const, id: 11, name: "Drew T.", groups: 2, hole: 15 };
  const waiting = render({ ...player, waitingForGroup: true, queueLink: ahead });
  expect(waiting).toContain("Waiting for 2 groups to clear.");
  expect(waiting).toContain("Watch Drew T. on hole 15");
  const guest = { kind: "return" as const, id: 7, name: "Riley F.", waiting: true };
  const visiting = render({ ...player, queueLink: { ...guest, next: ahead } });
  expect(visiting).toContain("Riley F. is still waiting.");
  expect(visiting).toContain("Back to Riley F.");
  expect(visiting).toContain("data-tooltip-skip");
  expect(visiting).toContain("Watch Drew T. on hole 15");
  const ready = render({ ...player, queueLink: { ...guest, waiting: false } });
  expect(ready).toContain("Riley F. is clear to play.");
  expect(ready).not.toContain("next-queue");
  expect(render(player)).not.toContain("follow-queue");
});

it("shows the actual snack purchase instead of an earlier missed drink after leaving the stand", () => {
  const refreshment = { id: "cart", guestId: 4, guest: "Sid", courseId: "a", holeId: "five",
    hole: 5, minute: 85, result: "unavailable" as const, item: "refreshment" as const, amount: 0 };
  expect(render({ ...player, refreshment })).toContain("No attendant was on duty");
  const receipt = render({ ...player, refreshment, snackPurchase: { amount: 9, atMinute: 180.85 } });
  expect(receipt).toContain("9:01 AM · Paid $9 at the Snack Bar.");
  expect(render({ ...player, snackPurchase: { amount: 8.75, atMinute: 180.85 } })).toContain("Paid $8.75");
  expect(receipt).not.toContain("No attendant was on duty");
});

it("distinguishes a review at close from paying now without displacing the return link", () => {
  const selected = {
    ...player, stoppedShot: { name: "Alex J.", hole: 18, obstacle: { x: 115, y: 2, type: "rock" as const } },
    queueLink: { kind: "return" as const, id: 39, name: "Sam K.", waiting: true },
  };
  const offer = render(selected);
  expect(offer).toContain("Back to Sam K.");
  expect(offer).toContain("Alex J. hit the rock on hole 18. The ball stayed put.");
  expect(offer).toContain("Review rock at close");
  expect(render(selected, { same: true, hole: 18 })).toContain("Review set for close · Cancel");
  expect(render(selected, { same: false, hole: 8 })).toContain("Replace hole 8 review");
  expect(render(player)).not.toContain("stopped-shot");
});
