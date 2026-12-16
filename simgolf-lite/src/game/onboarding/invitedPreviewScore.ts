import { validPuttSequence, type PuttFallback } from "../greens/puttSequence";
import type { LiveShotOutcome } from "../live/m47Types";
import { isValidRetainedShotMotionV1, type RetainedShotMotionV1 } from "../rules/shotMotion";
import { terrainAt } from "../live/livePhysics";
import type { Course, Point, Terrain } from "../models/types";
import { projectCommittedShot } from "../rules/shotTruth";
import type { InvitedPreviewGolferEvidence, InvitedPreviewShotEvidence } from "./invitedPreview";

export type InvitedPreviewFinish = "holed" | "automatic-putts" | "attempt-limit";

export type ContactSurface = "sand" | "water" | "green" | "other";

export function contactSurface(terrain: Terrain | null): ContactSurface {
  if (terrain === "water" || terrain === "wetland") return "water";
  if (terrain === "sand" || terrain === "waste_area") return "sand";
  return terrain === "green" ? "green" : "other";
}

interface InvitedPreviewSwingEvidence {
  /** Optional display data, excluded from the v1 reward identity. */
  readonly pickup?: PuttFallback;
  readonly putts?: readonly RetainedShotMotionV1[];
  readonly motion?: RetainedShotMotionV1;
  readonly contact?: ContactSurface;
  readonly physicalRest: Readonly<Point> | null;
  readonly penaltyStrokes: number;
  readonly automaticPutts: number;
  readonly strokeCost: number;
}

export interface InvitedPreviewScoreEvidence {
  readonly version: 1;
  /** The same order as the bounded v1 shots array. */
  readonly swings: readonly InvitedPreviewSwingEvidence[];
  readonly finish: InvitedPreviewFinish | null;
}

/** Capture scoring inputs and cost from the committed round before discarding its outcomes. */
export function captureInvitedPreviewScore(
  outcomes: readonly LiveShotOutcome[],
  retainedAll: boolean,
  course: Course,
): InvitedPreviewScoreEvidence {
  const last = retainedAll ? outcomes.at(-1) : undefined;
  // M47 exits its one-hole loop on a holed swing, greenPutting, or its attempt cap.
  const finish = last ? last.greenPutting ? "automatic-putts" : last.holed ? "holed" : "attempt-limit" : null;
  return {
    version: 1,
    finish,
    swings: outcomes.map((shot) => {
      const { physicalRest, penaltyStrokes, automaticPutts, strokeCost } = projectCommittedShot(shot);
      const motion = shot.sharedOutcome?.motion;
      return { physicalRest, penaltyStrokes, automaticPutts, strokeCost,
        ...(shot.greenPutting?.fallback ? { pickup: shot.greenPutting.fallback } : {}),
        ...(shot.greenPutting?.strokes ? { putts: shot.greenPutting.strokes } : {}),
        ...(motion ? { motion, contact: contactSurface(terrainAt(course, motion.landing.point)) } : {}) };
    }),
  };
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isPoint(value: unknown): value is Point {
  if (!value || typeof value !== "object") return false;
  const { x, y } = value as Partial<Point>;
  return Number.isFinite(x) && Number.isFinite(y);
}

/** Unknown or malformed score evidence can be dropped while keeping the original receipt. */
export function normalizeInvitedPreviewScore(value: unknown, shots: InvitedPreviewShotEvidence[], holeId: string, pin?: Point | null): InvitedPreviewScoreEvidence | undefined {
  const swingCount = shots.length;
  if (!value || typeof value !== "object") return;
  const { version, finish, swings } = value as Partial<InvitedPreviewScoreEvidence>;
  if (version !== 1 || !Array.isArray(swings) || swings.length !== swingCount) return;
  if (finish !== null && finish !== "holed" && finish !== "automatic-putts" && finish !== "attempt-limit") return;
  if (finish !== null && swingCount === 0) return;
  const normalizedSwings: InvitedPreviewSwingEvidence[] = [];
  for (const swing of swings) {
    if (!swing || typeof swing !== "object") return;
    const { physicalRest, penaltyStrokes, automaticPutts, strokeCost } = swing as Partial<InvitedPreviewSwingEvidence>;
    if (physicalRest !== null && !isPoint(physicalRest)) return;
    if (!isCount(penaltyStrokes) || !isCount(automaticPutts) || !isCount(strokeCost)
      || strokeCost !== 1 + penaltyStrokes + automaticPutts) return;
    const shot = shots[normalizedSwings.length];
    const { motion, contact } = swing;
    const same = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < .000002;
    // Discard a corrupt or transplanted animation independently of the score.
    const matched = isValidRetainedShotMotionV1(motion) && motion.identity.shotId === shot.id
      && motion.identity.holeId === holeId && motion.identity.shotNumber === shot.shotNumber
      && motion.identity.club === shot.club && same(motion.from.point, shot.from)
      && same(motion.landing.point, shot.landing) && physicalRest && same(motion.physicalRest.point, physicalRest)
      && same(motion.reliefPosition ?? motion.physicalRest.point, shot.rest);
    const putts: unknown = swing.putts;
    const pickup = swing.pickup as PuttFallback | undefined;
    const validPutts = matched && pin && (shot.lieAfter === "green" || shot.lieAfter === "fairway")
      && validPuttSequence(putts, pin, (motion.identity.seed ^ 0x640a77) >>> 0, automaticPutts, pickup)
      && putts[0].identity.shotId === `${shot.id}-putt-1` && putts[0].identity.holeId === holeId
      && putts[0].identity.shotNumber === shot.shotNumber + 1 && same(putts[0].from.point, shot.rest)
      && putts[0].units.yardsPerTile === motion.units.yardsPerTile;
    normalizedSwings.push({
      ...(validPutts ? { putts, ...(pickup ? { pickup } : {}) } : {}),
      ...(matched ? { motion, ...(["sand", "water", "green", "other"].includes(contact) ? { contact } : {}) } : {}),
      physicalRest: physicalRest && { x: physicalRest.x, y: physicalRest.y }, penaltyStrokes, automaticPutts, strokeCost });
  }
  if ((finish === "automatic-putts") !== ((normalizedSwings.at(-1)?.automaticPutts ?? 0) > 0)
    || normalizedSwings.slice(0, -1).some((swing) => swing.automaticPutts > 0)) return;
  return { version, finish, swings: normalizedSwings };
}

interface InvitedPreviewScoreRow {
  readonly shotNumber: number;
  readonly intent: InvitedPreviewShotEvidence["intent"];
  readonly club: string;
  readonly nextLie: Readonly<{ position: Readonly<Point>; terrain: string }>;
  readonly physicalRest: Readonly<Point> | null;
  readonly penaltyStrokes: number;
  readonly automaticPutts: number | null;
  readonly accountedStrokes: number;
}

export interface InvitedPreviewScoreBreakdown {
  readonly rows: readonly InvitedPreviewScoreRow[];
  readonly recordedTotal: number;
  readonly swingCount: number;
  readonly penaltyStrokes: number;
  readonly automaticPutts: number | null;
  readonly finish: InvitedPreviewFinish | null;
  /** Signed difference. A discrepancy does not add strokes to any row. */
  readonly unexplainedStrokes: number;
  readonly complete: boolean;
}

export function invitedPreviewScoreBreakdown(golfer: InvitedPreviewGolferEvidence): InvitedPreviewScoreBreakdown {
  const retained = golfer.scoreEvidence;
  const rows = golfer.shots.map((shot, index): InvitedPreviewScoreRow => {
    const swing = retained?.swings[index];
    return {
      shotNumber: shot.shotNumber,
      intent: shot.intent,
      club: shot.club,
      nextLie: { position: { ...shot.rest }, terrain: shot.lieAfter },
      physicalRest: swing?.physicalRest ? { ...swing.physicalRest } : null,
      penaltyStrokes: swing?.penaltyStrokes ?? shot.penaltyStrokes,
      automaticPutts: swing?.automaticPutts ?? null,
      accountedStrokes: swing?.strokeCost ?? 1 + shot.penaltyStrokes,
    };
  });
  const finish = retained?.finish ?? null;
  const unexplainedStrokes = golfer.strokes - rows.reduce((sum, row) => sum + row.accountedStrokes, 0);
  return {
    rows,
    recordedTotal: golfer.strokes,
    swingCount: rows.length,
    penaltyStrokes: rows.reduce((sum, row) => sum + row.penaltyStrokes, 0),
    automaticPutts: retained ? rows.reduce((sum, row) => sum + (row.automaticPutts ?? 0), 0) : null,
    finish,
    unexplainedStrokes,
    complete: finish !== null && unexplainedStrokes === 0,
  };
}
