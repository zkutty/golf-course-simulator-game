import { mulberry32 } from "../../utils/rng";
import type { RegularGolfer } from "../livingClub/types";
import { ARCHETYPES, golferName } from "../live/archetypes";
import { createGolferCapabilities, stableGolferSeed } from "../live/capabilities";
import type { GolferCapabilities } from "../live/m47Types";
import { rollPersonality, type Personality } from "../live/personality";
import type { GolferArchetypeName } from "../live/types";
import type { World } from "../models/types";
import type { InvitedPreviewEvidence } from "../onboarding/invitedPreview";

export interface NeighborIdentity {
  id: string;
  name: string;
  archetype: GolferArchetypeName;
  status: "member" | "regular" | "visitor";
  regular?: RegularGolfer;
  skill: number;
  personality: Personality;
  capabilities: GolferCapabilities;
}

/** The customer account can change between public rounds. Never infer paid
 * membership from loyalty, number of visits, a name match or the tee set. */
export function practiceRegulars(world: Pick<World, "livingClub" | "enterprise">): readonly RegularGolfer[] {
  const people = world.livingClub?.regulars ?? [];
  const customers = world.enterprise?.customers;
  if (!people.length || !customers?.length) return people;
  const members = new Map(customers.map(c => [c.id, c.member]));
  return people.map(person => {
    const member = person.customerId ? members.get(person.customerId) : undefined;
    return member === undefined || member === person.member ? person : { ...person, member };
  });
}

function returning(person: RegularGolfer): NeighborIdentity {
  const seed = person.guestSeed ?? stableGolferSeed(person.id, 0);
  // Match public return visits. Older records have only a player-pro rating.
  const personality = person.guestPersonality ?? {
    ...rollPersonality(ARCHETYPES[person.archetype].personality, mulberry32(seed)), skill: person.skill,
  };
  return {
    id: person.id, name: person.name, archetype: person.archetype, regular: person,
    status: person.member ? "member" : "regular", skill: personality.skill, personality,
    capabilities: createGolferCapabilities({ personality, seed }),
  };
}

function visitor(id: string, name: string, archetype: GolferArchetypeName, personality: Personality, seed: number): NeighborIdentity {
  return { id, name, archetype, status: "visitor", skill: personality.skill, personality,
    capabilities: createGolferCapabilities({ personality, seed }) };
}

/** A slot owns its two seats for an entire circuit. Neither its current hole
 * nor the other group's progress participates in the draw. */
export function neighborRoster(regulars: readonly RegularGolfer[], opponentId: string, seed: number, slot: number, visit: number): [NeighborIdentity, NeighborIdentity] {
  const people = new Map<string, RegularGolfer>();
  for (const person of regulars) {
    if (person.id && person.id !== opponentId && Object.hasOwn(ARCHETYPES, person.archetype)) people.set(person.id, person);
  }
  const ranked = [...people.values()].map(person => ({ person, rank: stableGolferSeed(seed + ":" + person.id, seed) }))
    .sort((a, b) => a.rank - b.rank || (a.person.id < b.person.id ? -1 : 1));
  const names = new Set(regulars.map(person => person.name));
  function seat(index: number) {
    const position = 2 * slot + index;
    const regular = ranked[(visit - 1) * 4 + position];
    if (regular) return returning(regular.person);
    const id = `practice-guest:${seed}:${visit}:${position}`;
    const identitySeed = stableGolferSeed(id, seed);
    const rng = mulberry32(identitySeed);
    const archetype = index ? "lowHandicap" : "casual";
    const personality = rollPersonality(ARCHETYPES[archetype].personality, rng);
    // Separate the four seats' first-name ranges so even asynchronous repeat
    // visits cannot display the same generated name alongside one another.
    const first = (position + rng()) / 4;
    let name = golferName(first, rng());
    for (let n = 0; n < 16 && names.has(name); n++) name = golferName((position + rng()) / 4, rng());
    return visitor(id, name, archetype, personality, identitySeed);
  }
  return [seat(0), seat(1)];
}

/** Reconstruct the exact seeded visitors of a pre-roster save. Their original
 * resolver seed came from the first hole, and travels with them thereafter. */
export function legacyNeighborRoster(evidence: InvitedPreviewEvidence, visit: number): [NeighborIdentity, NeighborIdentity] {
  function seat(index: number) {
    const { id, name, archetype } = evidence.group[index]!;
    const salt = index + 1 + 2 * visit;
    const seed = ((evidence.runSeed >>> 0) ^ Math.imul(salt, 0x45d9f3b)) >>> 0;
    const personality = rollPersonality(ARCHETYPES[archetype].personality, mulberry32(seed));
    return visitor(id, name, archetype, personality, stableGolferSeed(`${evidence.holeId}:${archetype}:${salt}`, seed));
  }
  return [seat(0), seat(1)];
}
