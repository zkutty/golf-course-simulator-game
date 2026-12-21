import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { normalizeLivingClub } from "../game/livingClub/livingClub";
import type { RegularGolfer } from "../game/livingClub/types";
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

const regular = normalizeLivingClub({ regulars: [{ id: "guest-1-1-1-0", name: "Pat", member: true,
  archetype: "senior", visits: 6, rounds: 4, bestToPar: -2, favoriteHoleId: "pond" }] }).regulars[0];

function inspect(personId?: string, record?: RegularGolfer, observed?: Partial<SelectedGolferDetail>) {
  const selected: SelectedGolferDetail = {
    id: 42, personId, name: "Pat", archetype: "senior", color: "#eeeeee",
    currentHole: 0, strokes: 1, scoreToPar: 0, mood: .7, thought: null,
    holePar: [3], holeStrokes: [1], scoredHoles: 0, spent: 0, wallet: 75, teeSet: "member", pinRotation: "A",
    ...observed,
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

  it("separates current food, drink and speech from the selected regular's memories", () => {
    const snack = { hole: 3, holeId: "pond", courseId: "club", minute: 45, amount: 9 };
    const sharedShot = { ...snack, hitterId: regular.id, partnerId: "pat-2", partner: "Lee",
      surface: "fairway" as const, x: 6, y: 9, encounterId: "drive" };
    const history = [1, 2].map(week => ({
      week, id: String(week), courseId: "club", courseName: "Home", day: 1, scoreToPar: 1, mood: .7,
      sharedShot: { ...sharedShot, encounterId: "drive-" + week }, snack,
      refreshment: { ...snack, id: "drink-" + week, guestId: 2, guest: regular.name,
        item: "refreshment" as const, result: "served" as const, amount: 7 },
    }));
    const person = { ...regular, history };
    const html = inspect(regular.id, person, { needs: { hunger: 16, thirst: 38.7 }, remark: "served", sharedShot,
      snack: { ...snack, amount: 11 } });
    expect(html).toContain('aria-label="Thirst" aria-valuemin="0" aria-valuemax="100" aria-valuenow="39"');
    expect(html).toContain("Cart · Here you go, Pat!");
    expect(html).toContain("Snack bar · Hole 3 · $11");
    const memories = html.split('data-testid="golfer-memories"')[1].split("</details>")[0];
    expect(memories).toContain("2 recorded rounds with Lee · Hole 3 · Fairway");
    expect(memories).toContain("Earlier visit · Snack bar · Hole 3 · $9");
    expect(memories).toContain("refreshment · $7");
    expect(memories).not.toContain("$11");
    expect(inspect("another-id", person)).not.toMatch(/golfer-memories|Snack bar|golfer-needs|golfer-activity/);
  });

  it("keeps the paid drink visible when the next pass was declined, without duplicating it", () => {
    const lastDrink = { id: "cart-1", courseId: "club", guestId: 42, guest: "Pat", holeId: "pond",
      hole: 1, minute: 23, amount: 8, item: "refreshment" as const, result: "served" as const };
    const next = { ...lastDrink, id: "cart-2", hole: 2, amount: 0, result: "satisfied" as const };
    const html = inspect(regular.id, regular, { lastDrink, refreshment: next });
    expect(html).toContain("refreshment · $8");
    expect(html).toContain("passed on Hole 2");
    expect(inspect(regular.id, regular, { lastDrink, refreshment: lastDrink }).match(/refreshment · \$8/g)).toHaveLength(1);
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
  const snackPurchase = { amount: 9, atMinute: 180.85 };
  const snack = { amount: 9, minute: 180.85, hole: 5, holeId: "five", courseId: "a" };
  const lastDrink = { ...refreshment, id: "paid-cart", result: "served" as const, amount: 7 };
  const receipt = render({ ...player, refreshment, lastDrink, snackPurchase, snack });
  expect(receipt.match(/9:01 AM · Paid \$9 at the Snack Bar\./g)).toHaveLength(1);
  expect(receipt).not.toContain("Snack bar · Hole 5 · $9");
  expect(receipt.match(/refreshment · \$7/g)).toHaveLength(1);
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
