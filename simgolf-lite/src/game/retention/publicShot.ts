import type { Course, Point, Terrain } from "../models/types";
import { courseForLayout } from "../models/courseLayouts";
import { courseGeometryVersion } from "../livingClub/livingClub";
import { isValidRetainedShotMotionV1, type RetainedShotMotionV1 } from "../rules/shotMotion";
import type { CompletedRound } from "./types";

/** One snapshot for the whole save. Summary and playback are independently
 * readable, so an expired or unverifiable trace never gets reconstructed. */
export interface PublicShot {
  week: number;
  day: number;
  courseId: string;
  courseName: string;
  geometry: string;
  golferId: number;
  golfer: string;
  witness?: string;
  scoreToPar: number;
  holeId: string;
  hole: number;
  shotId: string;
  shot: number;
  seed: number;
  club: string;
  lie: Terrain;
  finish: Terrain | "cup";
  from: Point;
  rest: Point;
  yards: number;
  motion?: RetainedShotMotionV1;
}

const lies = new Set<string>(["tee", "green", "fairway", "rough", "deep_rough", "sand", "waste_area", "water", "wetland", "path"]);
const text = (s: unknown) => typeof s === "string" && !!s.trim() && s.length <= 512;
const point = (p: Point) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
const same = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < .000002;
const distance = (a: Point, b: Point, scale: number) => Math.round(Math.hypot(a.x - b.x, a.y - b.y) * scale);

export function normalizePublicShot(raw?: PublicShot): PublicShot | undefined {
  if (!raw) return;
  const { week, day, courseId, courseName, geometry, golferId, golfer, scoreToPar, holeId, hole, shotId,
    shot, seed, club, lie, finish, from, rest, yards, motion } = raw;
  if (![week, day, golferId, scoreToPar, hole, shot, seed, yards].every(Number.isSafeInteger)
    || week < 1 || day < 0 || day > 6 || golferId < 0 || hole < 1 || hole > 36 || shot < 1 || seed < 0 || yards < 1
    || ![courseId, courseName, geometry, golfer, holeId, shotId, club].every(text) || !point(from) || !point(rest)
    || !lies.has(lie) || !(finish === "cup" || lies.has(finish))) return;
  const matched = isValidRetainedShotMotionV1(motion) && !motion.reliefPosition && motion.identity.shotId === shotId
    && motion.identity.holeId === holeId && motion.identity.shotNumber === shot && motion.identity.club === club
    && motion.identity.seed === seed && same(motion.from.point, from) && same(motion.physicalRest.point, rest)
    && (motion.events.at(-1)?.kind === "hole_out") === (finish === "cup")
    && distance(from, rest, motion.units.yardsPerTile) === yards;
  return { week, day, courseId, courseName, geometry, golferId, golfer, scoreToPar, holeId, hole, shotId, shot, seed, club,
    witness: text(raw.witness) ? raw.witness : undefined,
    lie, finish, from: { x: from.x, y: from.y }, rest: { x: rest.x, y: rest.y }, yards, motion: matched ? motion : undefined };
}

/** Prefer a hole-out or a long shot onto the green. This is a shot *from*
 * the record round, never a claim that a specific stroke won the record. */
export function capturePublicShot(course: Course, round: CompletedRound, week: number, day: number): PublicShot | undefined {
  const { courseId, holeIds } = round;
  if (!courseId || round.tournamentId || !holeIds?.length || !round.shotOutcomes?.length) return;
  const route = courseForLayout(course, courseId);
  if (route.activeCourseId !== courseId || holeIds.some((id, i) => route.holes[i]?.id !== id)) return;
  const geometry = courseGeometryVersion(route);
  let best: PublicShot | undefined, rank = 0;
  for (const s of round.shotOutcomes) {
    const motion = s.sharedOutcome?.motion;
    if (!motion || s.penaltyStrokes || s.club === "Putter" || !lies.has(s.lieBefore) || motion.reliefPosition) continue;
    const hole = holeIds.indexOf(s.holeId) + 1;
    const yards = distance(s.from, s.rest, motion.units.yardsPerTile);
    const value = (s.holed ? 3 : s.lieAfter === "green" ? 2 : s.lieAfter === "fairway" ? 1 : 0) * 10000 + yards;
    if (!hole || value <= rank) continue;
    const shared = round.sharedShot;
    const witness = s.shotNumber === 1 && shared?.shotId === s.id && shared.hitterId === round.personId
      && shared.partnerId !== round.personId && shared.courseId === courseId && shared.holeId === s.holeId
      ? shared.partner : undefined;
    const candidate = normalizePublicShot({ week, day, courseId, courseName: round.courseName ?? route.name,
      geometry, witness, golferId: round.golferId, golfer: round.golferName, scoreToPar: round.scoreToPar,
      hole, holeId: s.holeId, shotId: s.id, shot: s.shotNumber, seed: s.seed, club: s.club,
      lie: s.lieBefore as Terrain, finish: s.holed ? "cup" : s.lieAfter as Terrain, from: s.from, rest: s.rest, yards, motion });
    if (candidate?.motion) { best = candidate; rank = value; }
  }
  return best;
}

export function publicShotStatus(course: Course, shot: PublicShot) {
  const route = courseForLayout(course, shot.courseId);
  if (route.activeCourseId !== shot.courseId || route.holes[shot.hole - 1]?.id !== shot.holeId
    || courseGeometryVersion(route) !== shot.geometry) return "changed";
  return shot.motion ? "ready" : "expired";
}
