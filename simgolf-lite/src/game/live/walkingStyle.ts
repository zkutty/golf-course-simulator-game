import { stableGolferSeed } from "./capabilities";
import type { Golfer, Segment } from "./types";

type Walker = Pick<Golfer, "personId" | "name" | "archetype" | "pacePreference" | "personality" | "walkLoad" | "needs">;
const bounded = (x: number) => Math.max(0, Math.min(1, x));

// A separate, stable draw keeps repeat visitors recognizable without
// consuming shot, arrival or concession rolls. Age is a fictional cast trait.
function traits(g: Walker) {
  const key = g.personId ?? g.name ?? g.archetype;
  const seed = stableGolferSeed(key, 0);
  const age = g.archetype === "junior" ? 12 + (seed >>> 0) % 6 :
    g.archetype === "senior" ? 65 + (seed >>> 0) % 19 : 18 + (seed >>> 0) % 47;
  const pace = g.pacePreference ?? g.personality?.pacePreference ?? .5;
  const individual = ((seed >>> 16) / 65535 - .5);
  const ease = bounded((age - 55) / 30);
  const tempo = Math.max(.86, Math.min(1.15, 1 + (pace - .5) * .22 + individual * .16 - ease * .09));
  return { age, tempo, ease, individual };
}

// A 9,500 yard outing fills the distance budget. Only travel on
// foot contributes. A push cart takes the weight of the clubs.
export function walkExertion(seg: Segment, yardsPerTile = 10) {
  if (seg.kind !== "walk" || seg.mobility?.resolvedMode === "riding_cart") return 0;
  return Math.hypot(seg.to.x - seg.from.x, seg.to.y - seg.from.y) * (yardsPerTile / 10) / 950 *
    (seg.mobility?.resolvedMode === "pushcart" ? .72 : 1);
}

export function walkingStyle(g: Walker) {
  const { age, tempo, ease, individual } = traits(g);
  const needs = g.needs;
  const strain = needs ? Math.max(0, needs.hunger - 50) * .002 + Math.max(0, needs.thirst - 50) * .004 : 0;
  const fatigue = bounded((g.walkLoad ?? 0) * .75 + strain);
  const speed = tempo / (1 + fatigue * .16);
  const stride = 1 + individual * .16 - ease * .07 - fatigue * .12 - (age < 16 ? .08 : 0);
  return { age, fatigue, speed, stride, pace: tempo < .96 ? "easy" : tempo > 1.04 ? "brisk" : "steady" } as const;
}

// Bake each walker's own time into the itinerary once, before the group
// stages tee turns. Existing saves already have timed legs. Replans start
// from the effort actually expended, never from the old planned distance.
export function timeWalkingLegs(g: Golfer, yardsPerTile = 10) {
  if (g.walkLoad == null) return;
  const { tempo } = traits(g);
  let load = g.walkLoad;
  for (const seg of g.segments) {
    if (seg.kind !== "walk" || seg.mobility?.resolvedMode === "riding_cart") continue;
    const effort = walkExertion(seg, yardsPerTile);
    if (seg.holeIndex >= 0) seg.dur *= (1 + bounded(load + effort / 2) * .12) / tempo;
    load += effort;
  }
}
