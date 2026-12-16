import { courseLayouts } from "../models/courseLayouts";
import type { Course } from "../models/types";
import type { CompletedRound } from "../retention/types";
import type { LivingClubState } from "./types";

// One bounded public cohort per week and design. No points, cash or fees.
const SAMPLE = 12;
export const MIN_PLEASED = 9;
interface Ballot {
  guest: string;
  round: string;
  reactions: { holeId: string; pleased: boolean }[];
}

export interface ClubFavoriteSample {
  week: number;
  courseId: string;
  geometryVersion: string;
  ballots: Ballot[];
}

export interface ClubFavorite {
  courseId: string;
  holeId: string;
  courseName: string;
  holeNumber: number;
  holeName?: string;
  nickname?: string;
  week: number;
  day: number;
  pleased: number;
  acknowledged: boolean;
}

function validText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 256;
}

export function normalizeFavorite(value?: ClubFavorite): ClubFavorite | undefined {
  if (!value || !validText(value.courseId) || !validText(value.holeId) || !validText(value.courseName)
    || !Number.isInteger(value.holeNumber) || value.holeNumber < 1 || value.holeNumber > 36
    || !Number.isInteger(value.week) || value.week < 1 || !Number.isInteger(value.day) || value.day < 0 || value.day > 6
    || !Number.isInteger(value.pleased) || value.pleased < MIN_PLEASED || value.pleased > SAMPLE
    || typeof value.acknowledged !== "boolean") return undefined;
  const { courseId, holeId, courseName, holeNumber, week, day, pleased, acknowledged } = value;
  return {
    courseId, holeId, courseName, holeNumber, week, day, pleased, acknowledged,
    holeName: validText(value.holeName) ? value.holeName : undefined,
    nickname: acknowledged && validText(value.nickname) ? value.nickname.trim().slice(0, 36) : undefined,
  };
}

export function normalizeFavoriteSample(value?: ClubFavoriteSample): ClubFavoriteSample | undefined {
  if (!value || !validText(value.courseId) || !validText(value.geometryVersion)
    || !Number.isInteger(value.week) || value.week < 1 || !Array.isArray(value.ballots)
    || value.ballots.length > SAMPLE) return undefined;
  const { week, courseId, geometryVersion, ballots } = value;
  if (!ballots.every((b) => b && validText(b.guest) && validText(b.round)
    && Array.isArray(b.reactions) && b.reactions.length <= 36
    && b.reactions.every((r) => r && validText(r.holeId) && typeof r.pleased === "boolean")
    && new Set(b.reactions.map((r) => r.holeId)).size === b.reactions.length)
    || new Set(ballots.map((b) => b.guest)).size !== ballots.length
    || new Set(ballots.map((b) => b.round)).size !== ballots.length) return undefined;
  return { week, courseId, geometryVersion, ballots };
}

/** Called only from completed public rounds. The route must still match the booking.
 * Count the first twelve different guests, once each, including negative reactions. */
export function observeClubFavorite(
  living: LivingClubState, route: Course, round: CompletedRound, week: number, day: number, geometryVersion: string,
): LivingClubState {
  if (living.clubFavorite || round.tournamentId || !round.courseId || round.courseId !== route.activeCourseId
    || !round.holeReactions?.length || !round.holeIds || round.holeIds.length !== route.holes.length
    || !round.holeIds.every((id, index) => id === route.holes[index].id)) return living;
  const guest = round.golferName.trim().toLowerCase();
  const roundKey = `${day}:${round.golferId}`;
  const prior = living.favoriteSample;
  const ballots = prior && prior.week === week && prior.courseId === round.courseId && prior.geometryVersion === geometryVersion
    ? prior.ballots : [];
  if (!guest || ballots.length >= SAMPLE || ballots.some((b) => b.guest === guest || b.round === roundKey)) return living;
  const known = new Set(route.holes.filter((h) => h.tee && h.green).map((h) => h.id));
  const reactions = round.holeReactions.flatMap(({ holeId, outcome, actualScore }) => {
    if (!known.delete(holeId) || !Number.isFinite(actualScore) || actualScore < 1) return [];
    return [{ holeId, pleased: outcome === "pleased" || outcome === "delighted" }];
  });
  if (!reactions.length) return living;
  const next = [...ballots, { guest, round: roundKey, reactions }];
  const favoriteSample = { week, courseId: round.courseId, geometryVersion, ballots: next };
  if (next.length < SAMPLE) return { ...living, favoriteSample };
  const winner = route.holes.flatMap((hole, index) => {
    const holeId = hole.id;
    if (!holeId) return [];
    const votes = next.flatMap((b) => b.reactions.filter((r) => r.holeId === holeId));
    const pleased = votes.filter((vote) => vote.pleased).length;
    return votes.length === SAMPLE && pleased >= MIN_PLEASED
      ? [{ holeId, holeName: hole.name, holeNumber: index + 1, pleased }] : [];
  }).sort((a, b) => b.pleased - a.pleased || a.holeNumber - b.holeNumber)[0];
  if (!winner) return { ...living, favoriteSample };
  return { ...living, favoriteSample: undefined, clubFavorite: {
    ...winner, week, day, courseId: round.courseId, courseName: route.name, acknowledged: false,
  } };
}

export function favoriteLocation(course: Course, record: ClubFavorite) {
  const hole = course.holes.find((h) => h.id === record.holeId);
  if (!hole?.tee || !hole.green) return null;
  const layouts = courseLayouts(course);
  const route = layouts.find((layout) => layout.publishedHoleIds.includes(record.holeId))
    ?? layouts.find((layout) => layout.id === record.courseId && layout.draftHoleIds.includes(record.holeId));
  if (!route) return null;
  const order = route.publishedHoleIds.includes(record.holeId) ? route.publishedHoleIds : route.draftHoleIds;
  return { courseId: route.id, courseName: route.name, holeId: record.holeId, holeName: hole.name, holeNumber: order.indexOf(record.holeId) + 1 };
}

export const CLUB_FAVORITE_SAMPLE_SIZE = SAMPLE;
