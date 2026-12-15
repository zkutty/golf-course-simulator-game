import type { Course, World } from "../models/types";
import { activeCourseLayout, normalizeCourseLayouts } from "../models/courseLayouts";
import { currentOpeningFingerprint, type InvitedPreviewEvidence } from "../onboarding/invitedPreview";
import type { OpeningDemo } from "../onboarding/openingDemo";
import {
  matchingOpeningRetest, observeOpeningRetest, openingComparisonCounts, openingLies, type OpeningLieObservation,
} from "../onboarding/openingObservation";

export interface OpeningKeepsake {
  version: 1;
  runSeed: number;
  courseId: string;
  courseName: string;
  holeId: string;
  holeNumber: number;
  golferId: string;
  golferName: string;
  baselinePreviewId: string;
  retestPreviewId: string;
  savedAt: number;
  strokesBefore: number;
  strokesAfter: number;
  finishBefore?: OpeningLieObservation;
  finishAfter?: OpeningLieObservation;
  outcome: "better" | "worse" | "split" | "unchanged";
}

export function createOpeningKeepsake(
  course: Course, world: World, baseline: InvitedPreviewEvidence, opening: OpeningDemo, savedAt: number,
): OpeningKeepsake | null {
  if (!opening.candidate || baseline.runSeed !== (world.runSeed >>> 0)) return null;
  const currentFingerprint = currentOpeningFingerprint(course, opening.candidate);
  const matched = matchingOpeningRetest(baseline, opening, currentFingerprint);
  if (!matched) return null;
  const normalized = normalizeCourseLayouts(course);
  const layout = activeCourseLayout(normalized);
  if (!layout.draftHoleIds.includes(baseline.holeId) && !layout.publishedHoleIds.includes(baseline.holeId)) return null;
  const visits = observeOpeningRetest(baseline, matched.candidate, opening);
  const visit = visits.find((visit) => visit.changed)
    ?? visits.find((visit) => visit.golfer.strokes !== visit.after.strokes)
    ?? visits[0];
  if (!visit) return null;
  const { improved, worsened } = openingComparisonCounts(matched.comparison);
  return {
    version: 1,
    runSeed: baseline.runSeed,
    courseId: layout.id,
    courseName: baseline.courseName,
    holeId: baseline.holeId,
    holeNumber: baseline.holeIndex + 1,
    golferId: visit.golfer.id,
    golferName: visit.golfer.name,
    baselinePreviewId: baseline.id,
    retestPreviewId: matched.candidate.id,
    savedAt,
    strokesBefore: visit.golfer.strokes,
    strokesAfter: visit.after.strokes,
    finishBefore: visit.finish,
    finishAfter: visit.retestFinish,
    outcome: improved && worsened ? "split" : improved ? "better" : worsened ? "worse" : "unchanged",
  };
}

function sameOpeningHole(kept: OpeningKeepsake, current: OpeningKeepsake) {
  return kept.runSeed === current.runSeed && kept.courseId === current.courseId
    && kept.holeId === current.holeId && kept.baselinePreviewId === current.baselinePreviewId;
}

export function isSameOpeningKeepsake(kept: OpeningKeepsake, current: OpeningKeepsake) {
  return sameOpeningHole(kept, current) && kept.golferId === current.golferId && kept.retestPreviewId === current.retestPreviewId;
}

/** Recognition is limited to the same private cohort, course and person. */
export function recallsOpeningKeepsake(kept: OpeningKeepsake, current: OpeningKeepsake, baseline: InvitedPreviewEvidence) {
  return kept.retestPreviewId !== current.retestPreviewId
    && baseline.id === kept.baselinePreviewId
    && baseline.group.some(({ id }) => id === kept.golferId)
    && sameOpeningHole(kept, current);
}

export function openingKeepsakeLocation(kept: OpeningKeepsake, course: Course, world: World, previewEvidenceId?: string) {
  if (kept.runSeed !== (world.runSeed >>> 0)
    || !(kept.baselinePreviewId === previewEvidenceId || world.onboardingRewards?.receipts.some(({ previewId }) => previewId === kept.baselinePreviewId))) return null;
  const normalized = normalizeCourseLayouts(course);
  const layout = normalized.layouts?.find(({ id }) => id === kept.courseId);
  if (!layout || (!layout.draftHoleIds.includes(kept.holeId) && !layout.publishedHoleIds.includes(kept.holeId))) return null;
  const hole = normalized.holes.find(({ id }) => id === kept.holeId);
  return hole?.tee && hole.green ? { courseId: layout.id, holeId: kept.holeId } : null;
}

type KeepsakeStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const STORAGE_KEY = "coursecraft_opening_keepsake_v1";
// One private text entry. The entire serialized value, including UTF-8 JSON
// metadata and display strings, must fit in 4 KiB. Images are never captured.
export const OPENING_KEEPSAKE_BYTE_CAP = 4096;

function browserStorage(): KeepsakeStorage | undefined {
  try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; }
}

function withinLimit(value: string): boolean {
  return value.length <= OPENING_KEEPSAKE_BYTE_CAP && new TextEncoder().encode(value).byteLength <= OPENING_KEEPSAKE_BYTE_CAP;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function normalizeFinish(value: unknown): OpeningLieObservation | undefined {
  const { shotNumber, lie, penaltyStrokes } = record(value);
  const knownLie = openingLies.find((terrain) => lie === terrain);
  return typeof shotNumber === "number" && Number.isInteger(shotNumber) && shotNumber > 0 && knownLie
    ? {
      shotNumber, lie: knownLie,
      penaltyStrokes: typeof penaltyStrokes === "number" && Number.isInteger(penaltyStrokes) && penaltyStrokes > 0 ? penaltyStrokes : 0,
    }
    : undefined;
}

function normalizeKeepsake(value: unknown): OpeningKeepsake | null {
  const entry = record(value);
  const {
    runSeed, courseId, courseName, holeId, holeNumber, golferId, golferName, baselinePreviewId, retestPreviewId,
    savedAt, strokesBefore, strokesAfter, outcome,
  } = entry;
  if (entry.version !== 1 || typeof runSeed !== "number" || runSeed !== (runSeed >>> 0)
    || typeof courseId !== "string" || typeof courseName !== "string" || typeof holeId !== "string"
    || typeof golferId !== "string" || typeof golferName !== "string" || typeof baselinePreviewId !== "string" || typeof retestPreviewId !== "string"
    || typeof holeNumber !== "number" || !Number.isInteger(holeNumber) || holeNumber < 1
    || typeof strokesBefore !== "number" || !Number.isInteger(strokesBefore) || strokesBefore < 1
    || typeof strokesAfter !== "number" || !Number.isInteger(strokesAfter) || strokesAfter < 1
    || typeof savedAt !== "number" || !Number.isFinite(new Date(savedAt).getTime())
    || (outcome !== "better" && outcome !== "worse" && outcome !== "split" && outcome !== "unchanged")) return null;
  return {
    version: 1, runSeed, courseId, courseName, holeId, holeNumber, golferId, golferName, baselinePreviewId, retestPreviewId, savedAt,
    strokesBefore, strokesAfter, outcome, finishBefore: normalizeFinish(entry.finishBefore), finishAfter: normalizeFinish(entry.finishAfter),
  };
}

export function loadOpeningKeepsake(storage = browserStorage()): OpeningKeepsake | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    return raw && withinLimit(raw) ? normalizeKeepsake(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveOpeningKeepsake(entry: OpeningKeepsake, storage = browserStorage()): boolean {
  if (!storage) return false;
  try {
    const next = normalizeKeepsake(entry);
    if (!next) return false;
    const raw = JSON.stringify(next);
    if (!withinLimit(raw)) return false;
    const kept = loadOpeningKeepsake(storage);
    if (!kept || !isSameOpeningKeepsake(kept, next)) storage.setItem(STORAGE_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

export function removeOpeningKeepsake(storage = browserStorage()): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
