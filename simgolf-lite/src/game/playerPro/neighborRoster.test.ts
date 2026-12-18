import { describe, expect, it } from "vitest";
import { applyAction } from "../../core/reducer";
import { DEFAULT_STATE } from "../gameState";
import { createGolferCapabilities } from "../live/capabilities";
import { normalizeLivingClub } from "../livingClub/livingClub";
import type { World } from "../models/types";
import { planSelectedPair } from "../onboarding/invitedPreview";
import { legacyNeighborRoster, neighborRoster, practiceRegulars } from "./neighborRoster";

function testCourse() {
  const state = structuredClone(DEFAULT_STATE);
  state.course.tiles.fill("rough");
  state.course.elevations.fill(0);
  state.course.obstacles = [];
  state.course.buildings = [];
  return applyAction(state, {
    type: "PLACE_HOLE", holeIndex: 0, tee: { x: 12, y: 20 }, green: { x: 31, y: 20 },
  }).course;
}

describe("practice visitors", () => {
  it("uses current account membership by ID only, without changing the saved club", () => {
    const livingClub = normalizeLivingClub({ regulars: [
      { id: "a", name: "Taylor", archetype: "casual", customerId: "renewed" },
      { id: "b", name: "Taylor", archetype: "junior", customerId: "lapsed", member: true },
      { id: "c", name: "Pat", archetype: "pro", member: true },
    ] });
    const enterprise = { customers: [{ id: "lapsed", member: false }, { id: "renewed", member: true }] } as World["enterprise"];
    const people = practiceRegulars({ livingClub, enterprise });
    expect(people.map(p => p.member)).toEqual([true, false, true]);
    expect(livingClub.regulars.map(p => p.member)).toEqual([false, true, true]);
    const pair = neighborRoster(people, "c", 56, 0, 1);
    expect(pair.find(p => p.id === "a")?.status).toBe("member");
    expect(pair.find(p => p.id === "b")?.status).toBe("regular");
  });

  it("keeps returning players distinct across staggered visits and never borrows the opponent", () => {
    const people = normalizeLivingClub({ regulars: Array.from({ length: 8 }, (_, i) =>
      ({ id: "r" + i, name: "Golfer " + i, skill: i / 10, archetype: "senior" })) }).regulars;
    const fill = (slot: number, visit: number) => neighborRoster([...people, people[1]], "r0", 100, slot, visit);
    const pairs = [fill(0, 1), fill(0, 2), fill(1, 1), fill(1, 2)].flat();
    expect(new Set(pairs.map(p => p.id)).size).toBe(8);
    expect(pairs.filter(p => p.status === "regular")).toHaveLength(7);
    expect(pairs.some(p => p.id === "r0")).toBe(false);
    expect(fill(0, 1)).toEqual(neighborRoster([...people].reverse(), "r0", 100, 0, 1));
    expect(fill(0, 3).every(p => p.status === "visitor" && !p.regular)).toBe(true);
    expect(new Set([...fill(0, 4), ...fill(1, 3)].map(p => p.name)).size).toBe(4);
  });

  it("passes real people and their shot-making abilities to the resolver without awarding public visits", () => {
    const guestPersonality = { skill: .81, consistency: .7, patience: .65, spendPropensity: .4,
      prefs: { difficulty: .5, scenery: .2, price: .3 } };
    const regulars = normalizeLivingClub({ regulars: [
      { id: "s", name: "Jo", skill: .42, archetype: "casual", guestPersonality, guestSeed: 123 },
      { id: "p", name: "Casey", skill: .59, archetype: "lowHandicap", visits: 4, bestToPar: 1 },
    ] }).regulars;
    const prior = structuredClone(regulars);
    const players = neighborRoster(regulars, "other", 77, 0, 1);
    expect(players.find(p => p.id === "s")?.capabilities).toEqual(createGolferCapabilities({ personality: guestPersonality, seed: 123 }));
    expect(players.find(p => p.id === "p")?.skill).toBe(.59);
    const course = testCourse();
    const plan = planSelectedPair(course, { runSeed: 234 }, 0, true, { par: 3, visits: 1, players })!;
    expect(plan.evidence.group.map(({ id, name, archetype }) => ({ id, name, archetype })))
      .toEqual(players.map(({ id, name, archetype }) => ({ id, name, archetype })));
    const changed = neighborRoster(regulars.map(p => ({ ...p, skill: .1, guestPersonality: undefined })), "other", 77, 0, 1);
    const other = planSelectedPair(course, { runSeed: 234 }, 0, true, { par: 3, visits: 1, players: changed })!;
    expect(plan.outcomes.map(g => g[0]?.rest)).not.toEqual(other.outcomes.map(g => g[0]?.rest));
    expect(regulars).toEqual(prior);
  });

  it("preserves the original shots and names of a saved pre-roster group", () => {
    const course = testCourse(), world = { runSeed: 989 };
    const practice = { par: 3, visits: 2, golferNamespace: "neighbor-0" };
    const original = planSelectedPair(course, world, 0, true, practice)!;
    const players = legacyNeighborRoster(original.evidence, practice.visits);
    expect(players.every(p => p.status === "visitor")).toBe(true);
    expect(planSelectedPair(course, world, 0, true, { ...practice, players })).toEqual(original);
  });
});
