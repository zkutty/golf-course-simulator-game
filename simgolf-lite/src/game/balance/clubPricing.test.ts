import { describe, expect, it } from "vitest";
import { applyAction } from "../../core/reducer";
import { CURRENT_SAVE_SCHEMA_VERSION, normalizeLoadedSaveResult, payloadForPersistence } from "../../utils/save";
import { DEFAULT_STATE, type GameState } from "../gameState";
import { createNewGame } from "../gen/newGame";
import { canPurchaseParcel, isOwnedTile } from "../estate/estate";
import { emptyEditorEditHistory, recordEditorEdit, undoEditorEdit, redoEditorEdit } from "../editor/editorHistory";
import { quoteBuildingPlacement, quoteBuildingRemoval } from "../models/buildings";
import { computeTerrainBatch } from "../models/terrainStroke";
import { placementFeedback } from "../render/placementFeedback";
import { evaluateObjectives } from "../objectives/evaluate";
import { scoreCourseHoles } from "../sim/holes";
import { createLiveState, roundReactions, stepLive } from "../live/simulation";
import { addEstateHole, publishLayout } from "../models/courseLayouts";
import type { Terrain } from "../models/types";
import { isCoursePlayable } from "../sim/isCoursePlayable";
import { livePropertyShotTraces } from "../live/safetyEvidence";
import { commitDay } from "../live/commitDay";
import { releaseBalanceProperty } from "../testing/releaseBalanceFixtures";
import { constructionRate, terrainCostMult } from "./experience";
import { newGamePrices, permitPrice, type PriceBook } from "./clubPricing";

function game(priceBook?: PriceBook): GameState {
  return { ...DEFAULT_STATE, ...createNewGame({
    mode: "challenge", courseName: "Local club", theme: "parkland", seed: 995463,
    experienceProfile: "relaxed", economicPressure: "friendly", priceBook,
  }) };
}

function reload(state: GameState): GameState {
  const saved = JSON.parse(JSON.stringify(payloadForPersistence({ course: state.course, world: state.world })));
  const result = normalizeLoadedSaveResult({ schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: 1, ...saved });
  if (!result.ok) throw Error("Could not restore club pricing fixture");
  return { ...state, course: result.payload.course, world: result.payload.world };
}

describe("Friendly club prices", () => {
  it("keeps original runs, authored goals, independent pressure and sandbox cash intact", () => {
    const club = reload(game(newGamePrices("friendly")));
    expect(club.world.cash).toBe(7_250);
    expect(constructionRate(club.world)).toBeCloseTo(.85 / 40);
    expect(club.world.objectives?.goals.at(-1)?.id).toBe("profitable-nine-day");
    for (const prices of [undefined, newGamePrices("friendly", true)]) {
      const original = reload(game(prices));
      expect(original.world.cash).toBe(200_000);
      expect(constructionRate(original.world)).toBe(.85);
      expect(original.world.objectives?.goals.at(-1)?.conditions[0].metric).toBe("profitStreak");
    }
    expect(newGamePrices("balanced")).toBe("original");
    expect(newGamePrices("tight")).toBe("original");
    const setup = { seed: 17, courseName: "Sandbox", theme: "links" as const, priceBook: "club-v1" as const,
      economicPressure: "friendly" as const, experienceProfile: "classic" as const };
    const custom = createNewGame({ ...setup, mode: "sandbox", sandboxOverrides: { startingCash: 12_000 } });
    expect(custom.world.cash).toBe(12_000);
    expect(custom.world.priceBook).toBe("club-v1");
    expect(createNewGame({ ...setup, mode: "career" }, []).world.cash).toBe(200_000);
  });

  it.each([
    ["parkland", [64, 71, 69], 5785.39],
    ["links", [64, 72, 71], 5806.11],
    ["desert", [64, 70, 64], 5617.34],
  ] as const)("funds the first parcel and three valid holes on fresh %s land", (theme, starts, expected) => {
    let s: GameState = { ...DEFAULT_STATE, ...createNewGame({
      mode: "challenge", courseName: "Fresh start", theme, seed: 995463, starterWoodland: theme === "parkland",
      experienceProfile: "relaxed", economicPressure: "friendly", priceBook: newGamePrices("friendly"),
    }) };
    s = applyAction(s, { type: "PURCHASE_PARCEL", parcelId: "parcel-2" });
    for (const [holeIndex, x] of starts.entries()) {
      const y = 45 + 6 * holeIndex;
      const length = 16 + 4 * holeIndex;
      s = applyAction(s, { type: "PLACE_HOLE", holeIndex, tee: { x, y }, green: { x: x + length, y } });
      const tiles = Array.from({ length: length - 1 }, (_, j) =>
        [-1, 0, 1].map(dy => ({ x: x + j + 1, y: y + dy, terrain: "fairway" as const }))).flat();
      s = applyAction(s, { type: "PAINT_TILES", tiles });
      expect(tiles.every(t => s.course.tiles[t.y * s.course.width + t.x] === "fairway")).toBe(true);
    }
    expect(scoreCourseHoles(s.course).holes.filter(h => h.isComplete && h.isValid)).toHaveLength(3);
    expect(s.world.cash).toBeCloseTo(expected);
    expect(s.world.loans).toHaveLength(0);
  });

  it("charges the first adjacent parcel once and keeps actual appraisals after reload", () => {
    const s = game("club-v1");
    const parcels = s.course.estate!.parcels;
    const [first, second] = parcels.filter(p => p.adjacentParcelIds.includes("parcel-5"));
    const purchase = { type: "PURCHASE_PARCEL", parcelId: first.id } as const;
    expect(canPurchaseParcel(s.course, 999, first.id, s.world.priceBook).ok).toBe(false);
    expect(canPurchaseParcel(s.course, 1_000, first.id, s.world.priceBook)).toMatchObject({ ok: true, price: 1000 });
    expect(canPurchaseParcel(s.course, 1_000, first.id).ok).toBe(false);
    const next = reload(applyAction(s, purchase));
    expect(next.world.cash).toBe(6_250);
    expect(applyAction(next, purchase).world.cash).toBe(6_250);
    expect(canPurchaseParcel(next.course, 200_000, second.id, next.world.priceBook)).toMatchObject({ price: second.appraisal.total });
    expect(applyAction(next, { ...purchase, parcelId: second.id }).world.cash).toBe(6_250);
  });

  it("scales paint and salvage together, keeping irrigation and care at the operating rate", () => {
    const s = game("club-v1");
    const { course, world } = s;
    const tiles = course.tiles.flatMap((t, i) => t === "rough"
      ? [{ x: i % course.width, y: Math.floor(i / course.width), terrain: "fairway" as const }] : [])
      .filter(p => isOwnedTile(course, p.x, p.y) && !course.obstacles.some(o => o.x === p.x && o.y === p.y)).slice(0, 24);
    const input = { course, cash: world.cash, reputation: world.reputation, tiles };
    const operatingCostMult = terrainCostMult("friendly");
    const original = computeTerrainBatch({ ...input, costMult: operatingCostMult });
    const quote = computeTerrainBatch({ ...input, costMult: constructionRate(world), operatingCostMult });
    expect(quote.changedCount).toBe(24);
    expect(quote.net).toBeCloseTo(original.net / 40);
    expect(quote.weeklyIrrigationCostDelta).toBe(original.weeklyIrrigationCostDelta);
    const built = applyAction(s, { type: "PAINT_TILES", tiles });
    expect(built.world.cash).toBeCloseTo(world.cash - quote.net);
    const cleared = applyAction(built, { type: "PAINT_TILES", tiles: tiles.map(p => ({ ...p, terrain: "rough" })) });
    expect(cleared.world.cash).toBeCloseTo(world.cash - .7 * quote.net);
  });

  it.each([["snack_bar", 50, 4500], ["pro_shop", 125, 8000]] as const)(
    "quotes one %s permit and prevents full-price resale through undo, tiers and reload", (type, price, regular) => {
      const start = game("club-v1");
      const s = { ...start, world: { ...start.world, reputation: 90 } };
      const { course, world } = s;
      const multiplier = constructionRate(world);
      const p = { x: 0, y: 0 };
      outer: for (let y = 40; y < 100; y++) for (let x = 65; x < 155; x++) {
        const q = quoteBuildingPlacement(course, type, x, y, multiplier, world.priceBook);
        if (q.ok && q.totalCost === price) { p.x = x; p.y = y; break outer; }
      }
      expect(placementFeedback(course, p, { tool: { kind: "building", type }, cash: world.cash,
        multiplier, priceBook: world.priceBook, seed: world.runSeed, reputation: 90 })).toMatchObject({ valid: true, cost: price });
      expect(quoteBuildingPlacement(course, type, p.x, p.y, .85).buildingCost).toBe(regular);
      const action = { type: "PLACE_BUILDING" as const, buildingType: type, ...p, quotedTotal: price };
      if (type === "pro_shop") {
        const locked = { ...s, world: { ...world, reputation: 44 } };
        expect(applyAction(locked, action).world.cash).toBe(world.cash);
      }
      const refused = applyAction(s, { ...action, quotedTotal: regular });
      expect(refused.world.cash).toBe(world.cash);
      expect(refused.course.buildings).toBe(course.buildings);
      const built = applyAction(s, action);
      expect(built.world.cash).toBe(world.cash - price);
      expect(permitPrice(built.course, type, world.priceBook)).toBeUndefined();
      const capital = { spent: 0, refunded: 0, byTerrainSpent: {}, byTerrainTiles: {} };
      const edits = recordEditorEdit(emptyEditorEditHistory(), s, built, capital, action);
      const undone = undoEditorEdit(edits, built, capital)!;
      expect(undone.snapshot.world.cash).toBe(world.cash);
      const redone = redoEditorEdit(undone.history, { ...s, ...undone.snapshot }, capital)!;
      const loaded = reload(applyAction({ ...s, ...redone.snapshot }, { type: "CONFIGURE_BUILDING", ...p, tier: 2 }));
      const building = loaded.course.buildings.find(b => b.type === type)!;
      expect(building).toMatchObject({ starterPermit: true, tier: 2 });
      expect(quoteBuildingRemoval(loaded.course, building, multiplier).salvage).toBe(0);
      const cleared = applyAction(loaded, { type: "REMOVE_BUILDING", ...p });
      expect(cleared.world.cash).toBe(world.cash - price);
      expect(permitPrice(cleared.course, type, world.priceBook)).toBe(price);
      const repurchased = applyAction(cleared, action);
      expect(repurchased.world.cash).toBe(world.cash - 2 * price);
      expect(applyAction(repurchased, { type: "REMOVE_BUILDING", ...p }).world.cash).toBe(repurchased.world.cash);
    });

  function playOneDay(s: GameState): GameState {
    const { course } = s;
    const live = createLiveState(course, s.world, 0);
    let revenue = 0;
    for (let i = 0; i < 20_000 && !live.dayOver; i++) {
      revenue += stepLive(live, course, .05, s.world).cashDelta;
    }
    expect(live.dayOver).toBe(true);
    expect(live.roundsFinished).toBeGreaterThan(0);
    expect(live.roundsFinished).toBe(live.paidStarts);
    const close = commitDay({
      course, world: { ...s.world, cash: s.world.cash + revenue }, dayIndex: 0, revenue,
      greenFees: live.greenFeeCollected, concessionRevenue: live.concessionCollected,
      concessionByType: live.concessionByType, transactions: live.concessionTransactions,
      shotTraces: livePropertyShotTraces(live, course),
      perCourse: live.perCourse, reactions: roundReactions(live), pace: live.pace, mobility: live.m51,
    });
    expect(close.result.profit).toBeGreaterThan(0);
    expect(close.world.cash - s.world.cash).toBeCloseTo(close.result.profit);
    return { ...s, world: close.world, course: close.course };
  }

  // Stone Meadows from docs/relaxed-expansion.json, rebuilt without the old save or cash injections.
  it.each([3, 5])("publishes all 18 with %i-tile fairways and at most one live day", (width) => {
    let s: GameState = { ...DEFAULT_STATE, ...createNewGame({
      mode: "challenge", courseName: "Stone Meadows", theme: "parkland", seed: 995463, starterWoodland: true,
      experienceProfile: "relaxed", economicPressure: "friendly", priceBook: newGamePrices("friendly"),
    }) };
    s = applyAction(s, { type: "PURCHASE_PARCEL", parcelId: "parcel-2" });
    const route = [
      [105,88,105,75], [102,73,102,56], [95,56,95,85],
      [89,86,89,53], [83,53,83,86], [77,87,77,52], [70,51,70,68], [64,67,64,48], [62,44,94,44],
      [98,29,69,29], [67,22,85,22], [89,22,117,22], [122,22,156,22], [155,14,125,14],
      [121,14,82,14], [78,14,61,14], [61,6,95,6], [99,6,138,6],
    ];
    for (const [holeIndex, [x, y, gx, gy]] of route.entries()) {
      const id = s.course.activeCourseId!;
      if (holeIndex === 9 && width === 5) {
        s = playOneDay(s);
        expect(reload(s).world.objectives?.progress.at(-1)?.met).toBe(true);
      }
      if (holeIndex >= 9) s = applyAction(s, { type: "SET_COURSE_LAYOUTS", course: addEstateHole(s.course, id) });
      s = applyAction(s, { type: "PLACE_HOLE", holeIndex, tee: { x, y }, green: { x: gx, y: gy } });
      expect(s.course.holes[holeIndex].green).toEqual({ x: gx, y: gy });
      const dx = Math.sign(gx - x), dy = Math.sign(gy - y);
      const length = Math.abs(gy - y) + Math.abs(gx - x);
      const starter = holeIndex < 3;
      const radius = starter ? 1 : Math.floor(width / 2);
      const tiles: { x: number; y: number; terrain: Terrain }[] = [];
      for (let j = 1; j < length - (starter ? 0 : 1); j++) {
        for (let k = -radius; k <= radius; k++) tiles.push({ x: x + dx*j + k*dy, y: y + dy*j + k*dx, terrain: "fairway" });
      }
      if (!starter) {
        for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
          if (u || v) tiles.push({ x: gx + u, y: gy + v, terrain: "green" });
        }
        for (let j = 2; j <= 4; j++) tiles.push({ x: gx - dx*j + dy*3, y: gy - dy*j + dx*3, terrain: "sand" });
      }
      const quote = computeTerrainBatch({ course: s.course, tiles, cash: s.world.cash,
        reputation: s.world.reputation, costMult: constructionRate(s.world) });
      expect(quote.affordable).toBe(true);
      expect(quote.excludedCount).toBe(0);
      const before = s.world.cash;
      s = applyAction(s, { type: "PAINT_TILES", tiles });
      expect(before - s.world.cash).toBeCloseTo(quote.net);
      if (holeIndex === 8 || holeIndex === 17) {
        const published = publishLayout(s.course, id);
        expect(published.reasons).toEqual([]);
        expect(isCoursePlayable(published.course)).toBe(true);
        s = applyAction(s, { type: "SET_COURSE_LAYOUTS", course: published.course });
      }
    }
    expect(s.course.layouts![0].publishedHoleIds).toHaveLength(18);
    expect(s.world.cash).toBeGreaterThan(width === 3 ? 1_500 : 0);
    expect(s.world.loans).toHaveLength(0);
  }, 20_000);

  it("requires a profitable live close with a completed round on an open playable route", () => {
    const { world } = game("club-v1");
    const course = releaseBalanceProperty("parkland", 9);
    const finishedByCourse = { [course.activeCourseId!]: { roundsFinished: 2 } };
    const commit = { profit: 180, rounds: 2, finishedByCourse };
    const goal = (c: typeof course, event: Parameters<typeof evaluateObjectives>[3]) =>
      evaluateObjectives(world.objectives!, c, world, event).progress.at(-1)?.met;
    expect(goal(course, commit)).toBe(true);
    expect(goal(course, { ...commit, weekCompleted: 1 })).toBe(true);
    expect(goal(course, { ...commit, profit: 0 })).toBe(false);
    expect(goal(course, { ...commit, finishedByCourse: {} })).toBe(false);
    expect(goal(course, { profit: 350, rounds: 70, weekCompleted: 1 })).toBe(false);
    expect(goal({ ...course, condition: 0 }, commit)).toBe(false);
    expect(goal({ ...course, layouts: course.layouts!.map(l => ({ ...l, state: "closed" })) }, commit)).toBe(false);
  });
});
