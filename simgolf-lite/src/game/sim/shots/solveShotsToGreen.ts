import { isOwnedTile } from "../../estate/estate";
import type { Course, Point, Terrain } from "../../models/types";
import { calculateLieEffect, isPlayableShotLie, shotClub } from "../../rules/shotEffects";
import { LEGACY_SOLVER_CLUB_PROFILES } from "../../rules/dispersionRegistry";
import type { GolferProfile } from "../golferProfiles";
import { evalShotExpectedCost } from "./evalShotExpectedCost";
import { BALANCE } from "../../balance/balanceConfig";
import { courseWithEffectiveSurfaces } from "../../conditions/surfaceCare";
import { elevationAtFrozenPoint, type ShotSlopeContext } from "../../models/shotSlope";
import { scoringSlopeReads, scoringShotFloor, scoringUsesHeuristic } from "./shotSearchDomain";

export interface ShotPlanStep {
  from: Point;
  to: Point;
  club: string;
  expectedShotCost: number;
  utilization: number;
  debug: string[];
  /** Optional frozen slope facts for consumers that retain a plan step. */
  shotSlope?: ShotSlopeContext;
}

export interface ShotSolveResult {
  reachable: boolean;
  expectedShotsToGreen: number; // expected strokes to reach green (excludes putting)
  plan: ShotPlanStep[];
}

function clamp(x: number, a: number, b: number) {
  return Math.max(a, Math.min(b, x));
}

function key(p: Point) {
  return p.y * 10_000 + p.x;
}

function tileAt(course: Course, p: Point): Terrain {
  if (p.x < 0 || p.y < 0 || p.x >= course.width || p.y >= course.height) return "rough";
  return course.tiles[p.y * course.width + p.x];
}

function inBounds(course: Course, p: Point) {
  // Only the endpoints of a flight must be playable. A legal carry can
  // cross another parcel without touching it.
  return isOwnedTile(course, Math.floor(p.x), Math.floor(p.y));
}

class MinHeap<T> {
  private a: Array<{ k: number; v: T }> = [];
  push(k: number, v: T) {
    const a = this.a;
    a.push({ k, v });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].k <= a[i].k) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): { k: number; v: T } | null {
    const a = this.a;
    if (a.length === 0) return null;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].k < a[m].k) m = l;
        if (r < a.length && a[r].k < a[m].k) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
  get size() {
    return this.a.length;
  }
  get minKey(): number | null {
    return this.a[0]?.k ?? null;
  }
}

function candidateOK(t: Terrain) {
  return t !== "water";
}

const ANGLES_8: Array<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export function solveShotsToGreen(args: {
  course: Course;
  tee: Point;
  green: Point;
  golfer: GolferProfile;
}): ShotSolveResult {
  const course = courseWithEffectiveSurfaces(args.course);
  const { tee, green, golfer } = args;

  if (!inBounds(course, tee) || !inBounds(course, green)) {
    return { reachable: false, expectedShotsToGreen: Infinity, plan: [] };
  }
  if (!candidateOK(tileAt(course, tee)) || !candidateOK(tileAt(course, green))) {
    return { reachable: false, expectedShotsToGreen: Infinity, plan: [] };
  }
  const strokeFloor = scoringShotFloor(course, tee, green, golfer);

  // Resolve each lie once per solve. Tee markers may stand on ordinary rough
  // before painting. Only the first stroke gets the tee's full club selection.
  const lieClubs = new Map<Terrain, GolferProfile["clubs"]>();
  const clubsFor = (lie: Terrain) => {
    if (lie === "tee" || lie === "fairway") return golfer.clubs;
    const known = lieClubs.get(lie);
    if (known) return known;
    if (!isPlayableShotLie(lie)) return [];
    const effect = calculateLieEffect(lie, golfer.name === "SCRATCH" ? 100 : 0);
    const options = golfer.clubs.flatMap(club => {
      const profile = LEGACY_SOLVER_CLUB_PROFILES[golfer.name]?.find(entry => entry.name === club.name);
      if (profile && !shotClub(profile.baseClubId)?.allowedLies.includes(lie)) return [];
      return [{ ...club, carryYards: club.carryYards * effect.carryMultiplier }];
    });
    lieClubs.set(lie, options);
    return options;
  };
  const startK = key(tee);
  const goalK = key(green);

  // Every valid shot costs at least one stroke. A best direct shot below two
  // strokes therefore proves the global optimum without constructing the
  // search frontier: every indirect route needs at least two shots. Strict
  // comparison retains the same club-order tie break as Dijkstra below.
  let bestDirect: {
    club: (typeof golfer.clubs)[number];
    evaluation: ReturnType<typeof evalShotExpectedCost>;
  } | null = null;
  for (const club of golfer.clubs) {
    const direct = evalShotExpectedCost({ requireReach: true, course, from: tee, to: green, golfer, club });
    if (!direct.isValid || !Number.isFinite(direct.expectedShotCost)) continue;
    if (bestDirect == null || direct.expectedShotCost < bestDirect.evaluation.expectedShotCost) {
      bestDirect = { club, evaluation: direct };
    }
    if (direct.expectedShotCost === 1) break;
  }
  if (bestDirect && bestDirect.evaluation.expectedShotCost < 2) {
    return {
      reachable: true,
      expectedShotsToGreen: bestDirect.evaluation.expectedShotCost,
      plan: [{
        from: tee,
        to: green,
        club: bestDirect.club.name,
        expectedShotCost: bestDirect.evaluation.expectedShotCost,
        utilization: bestDirect.evaluation.utilization,
        debug: bestDirect.evaluation.debug,
        shotSlope: bestDirect.evaluation.shotSlope,
      }],
    };
  }

  const dist = new Map<number, number>();
  const prev = new Map<number, { fromK: number; step: ShotPlanStep }>();
  const pq = new MinHeap<{ key: number; cost: number }>();
  // On stable grids use a lower bound on the remaining strokes. Elevation
  // differences telescope and route length cannot beat the straight line.
  // No lie can carry farther than the golfer's longest full shot.
  // Custom bags have no stable registry order. Keep their existing heap tie breaks.
  const reach = scoringUsesHeuristic(course) && golfer.clubs.every(c => LEGACY_SOLVER_CLUB_PROFILES[golfer.name]?.some(entry => entry.name === c.name))
    ? Math.max(...golfer.clubs.map(c => c.carryYards)) * 1.05 : 0;
  const readHeight = scoringSlopeReads(course)?.elevation;
  const estimate = (p: Point) => {
    if (strokeFloor !== 1 || !(reach > 0)) return 0;
    if (p.x === green.x && p.y === green.y) return 0;
    const yards = Math.hypot(p.x - green.x, p.y - green.y) * golfer.yardsPerTile;
    const rise = elevationAtFrozenPoint(course, green, readHeight) - elevationAtFrozenPoint(course, p, readHeight);
    return Math.max(1, Math.ceil((yards + rise * BALANCE.elevation.shotYardsPerStep) / reach - 1e-9));
  };

  dist.set(startK, 0);
  pq.push(0, { key: startK, cost: 0 });

  // Sampled landing distances (fractions of carry) to keep branching under control.
  const fracs = [0.55, 0.75, 0.92, 1.0];

  // Hard cap to prevent runaway compute (holes are small; this is mostly a safety net).
  let expansions = 0;
  const maxExpansions = 12_000;

  while (pq.size && expansions++ < maxExpansions) {
    const cur = pq.pop()!;
    const curK = cur.v.key;
    const curD = cur.v.cost;
    const best = dist.get(curK);
    if (best == null || curD !== best) continue;
    if (curK === goalK) break;

    const cx = curK % 10_000;
    const cy = Math.floor(curK / 10_000);
    const from: Point = { x: cx, y: cy };
    // A scored route replaces an existing one only when strictly cheaper.
    // Stable internal inputs prove the edge floor, so a landing already at
    // or below that bound cannot change its score or selected predecessor.
    const minimumDistance = curD + 1;

    for (const club of curK === startK ? golfer.clubs : clubsFor(tileAt(course, from))) {
      const maxTiles = Math.max(1, Math.floor((club.carryYards / golfer.yardsPerTile) * 1.05));
      // Any intermediate landing needs at least one more stroke. The
      // direct-to-green branch below still runs for this club.
      const goalCost = dist.get(goalK);
      if (strokeFloor !== 1 || goalCost == null || minimumDistance + 1 < goalCost) {
        for (const frac of fracs) {
          const dTiles = clamp(Math.round(maxTiles * frac), 1, maxTiles);
          for (const [ax, ay] of ANGLES_8) {
            const step = ax && ay ? Math.max(1, Math.round(dTiles * Math.SQRT1_2)) : dTiles;
            const to: Point = { x: from.x + ax * step, y: from.y + ay * step };
            if (!inBounds(course, to)) continue;
            if (!candidateOK(tileAt(course, to))) continue;
            const toK = key(to);
            const old = dist.get(toK);
            if (strokeFloor === 1 && old !== undefined && minimumDistance >= old) continue;
            const ev = evalShotExpectedCost({ requireReach: true, course, from, to, golfer, club });
            if (!ev.isValid || !Number.isFinite(ev.expectedShotCost)) continue;
            const nd = curD + ev.expectedShotCost;
            if (old == null || nd < old) {
              dist.set(toK, nd);
              prev.set(toK, {
                fromK: curK,
                step: {
                  from,
                  to,
                  club: club.name,
                  expectedShotCost: ev.expectedShotCost,
                  utilization: ev.utilization,
                  debug: ev.debug,
                  shotSlope: ev.shotSlope,
                },
              });
              pq.push(nd + estimate(to), { key: toK, cost: nd });
            }
          }
        }
      }

      // Direct-to-green uses the same distance bound as sampled landings.
      const old = dist.get(goalK);
      if (strokeFloor === 1 && old !== undefined && minimumDistance >= old) continue;
      const evG = evalShotExpectedCost({ requireReach: true, course, from, to: green, golfer, club });
      if (evG.isValid && Number.isFinite(evG.expectedShotCost)) {
        const nd = curD + evG.expectedShotCost;
        if (old == null || nd < old) {
          dist.set(goalK, nd);
          prev.set(goalK, {
            fromK: curK,
            step: {
              from,
              to: green,
              club: club.name,
              expectedShotCost: evG.expectedShotCost,
              utilization: evG.utilization,
              debug: evG.debug,
              shotSlope: evG.shotSlope,
            },
          });
          pq.push(nd, { key: goalK, cost: nd });
        }
      }
    }

    // A pending key already includes its admissible suffix. Equal-cost
    // alternatives cannot replace the first retained predecessor.
    const goalDistance = dist.get(goalK);
    if (goalDistance != null && (pq.minKey == null || goalDistance <= pq.minKey)) break;
  }
  const best = dist.get(goalK);
  if (best == null || !Number.isFinite(best) || best > BALANCE.shots.water.maxExpectedShotsToGreen) {
    return { reachable: false, expectedShotsToGreen: best ?? Infinity, plan: [] };
  }

  // Reconstruct plan
  const plan: ShotPlanStep[] = [];
  let k0 = goalK;
  while (k0 !== startK) {
    const p = prev.get(k0);
    if (!p) break;
    plan.push(p.step);
    k0 = p.fromK;
  }
  plan.reverse();

  return { reachable: true, expectedShotsToGreen: best, plan };
}
