import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import type { CompletedRound } from "../retention/types";
import { createPlayerProReferenceCourse } from "../testing/referenceCourse";
import { acknowledgeClubFavorite, emptyLivingClubState, normalizeLivingClub, recordLivingClubRound } from "./livingClub";
import { favoriteLocation, observeClubFavorite } from "./clubFavorite";
import { normalizeLoadedSaveResult } from "../../utils/save";

const course = createPlayerProReferenceCourse();
const holeIds = course.holes.map((h) => h.id!);
const round = (n: number, pleased = true): CompletedRound => ({
  golferId: n, golferName: `Visitor ${n}`, archetype: "casual", score: 12, scoreToPar: 0,
  courseId: course.activeCourseId, holeIds, holePar: [4, 4, 4], holeStrokes: [4, 4, 4], mood: .8,
  holeReactions: [{ holeId: holeIds[1], version: 1, actualScore: 4, expectedScore: 4, satisfaction: pleased ? 83 : 22,
    outcome: pleased ? "delighted" : "frustrated", facts: [], thought: "" }],
});
function sample(n: number, positive = n) {
  let state = emptyLivingClubState();
  for (let i = 0; i < n; i++) state = observeClubFavorite(state, course, round(i, i < positive), 2, 1, "layout");
  return state;
}
describe("public guest favorite", () => {
  it("rejects private, sparse, duplicate, stale and minority samples", () => {
    const initial = sample(11);
    expect(initial.clubFavorite).toBeUndefined();
    expect(sample(12, 8).clubFavorite).toBeUndefined();
    for (const invalid of [round(1), { ...round(12), golferName: round(1).golferName },
      { ...round(12), tournamentId: "cup" }, { ...round(12), holeIds: [holeIds[1]] },
      { ...round(12), courseId: "old" }, { ...round(12), holeReactions: undefined }]) {
      expect(observeClubFavorite(initial, course, invalid, 2, 1, "layout")).toBe(initial);
    }
    expect(observeClubFavorite(initial, course, round(12), 2, 1, "edited").favoriteSample?.ballots.length).toBe(1);
    expect(observeClubFavorite(initial, course, round(12), 3, 0, "layout").favoriteSample?.ballots.length).toBe(1);
    expect(normalizeLivingClub({ favoriteSample: { ...initial.favoriteSample, ballots: [null] } }).favoriteSample).toBeUndefined();
    expect(normalizeLivingClub({ clubFavorite: { pleased: 9 } }).clubFavorite).toBeUndefined();
  });
  it("records once and keeps the date and stable identity after rerouting and renaming", () => {
    const state = sample(12, 9);
    const favorite = state.clubFavorite!;
    expect(favorite).toMatchObject({ pleased: 9, week: 2, day: 1, holeId: holeIds[1], holeNumber: 2, acknowledged: false });
    expect(observeClubFavorite(state, course, round(40), 3, 1, "layout")).toBe(state);
    const changed = { ...course, layouts: course.layouts!.map((layout) => ({ ...layout,
      publishedHoleIds: [holeIds[1], holeIds[0], holeIds[2]] })), holes: course.holes.map((h) => ({ ...h, name: "A new name" })) };
    expect(favoriteLocation(changed, favorite)).toMatchObject({ holeNumber: 1, holeId: holeIds[1], holeName: "A new name" });
    expect(favoriteLocation({ ...changed, holes: changed.holes.slice(2) }, favorite)).toBeNull();
    const kept = acknowledgeClubFavorite({ ...DEFAULT_WORLD, livingClub: state });
    expect(kept.livingClub?.clubFavorite).toMatchObject({ acknowledged: true, nickname: undefined });
    expect(acknowledgeClubFavorite(kept, "Too late")).toBe(kept);
  });
  it("survives normalization and actual reload, without money or name changes", () => {
    let world = DEFAULT_WORLD;
    const originalName = course.holes[1].name;
    for (let i = 1; i <= 12; i++) {
      world = recordLivingClubRound(world, course, round(i), 0);
      if (i === 8) world = { ...world, livingClub: normalizeLivingClub(JSON.parse(JSON.stringify(world.livingClub))) };
    }
    const saved = acknowledgeClubFavorite(world, "  Bluebell Hollow  ");
    expect(saved.livingClub?.clubFavorite?.nickname).toBe("Bluebell Hollow");
    expect(saved.cash).toBe(DEFAULT_WORLD.cash);
    expect(course.holes[1].name).toBe(originalName);
    const loaded = normalizeLoadedSaveResult({ schemaVersion: 6, course, savedAt: 1, world: saved });
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.payload.world.livingClub?.clubFavorite).toEqual(saved.livingClub?.clubFavorite);
  });
});
