import type { GolferArchetypeName } from "../live/types";
import type { GolferCapabilities, HoleReaction, LiveShotOutcome, StrategicHolePlan } from "../live/m47Types";
import type { GreenRolloutV1 } from "../greens/greenRollout";
import type { GreenPuttingV1 } from "../greens/greenPutting";
import type { ShotSlopeContext } from "../models/shotSlope";
import type { ReliefResolution, SharedShotOutcome, ShotRuling } from "../rules/contracts";

export type RetentionEventCategory = "play" | "economy" | "milestone";
export type RetentionEventSeverity = "routine" | "notable" | "major";

export interface RetentionEvent {
  id: string;
  receiptId?: string;
  type: string;
  category: RetentionEventCategory;
  severity: RetentionEventSeverity;
  message: string;
  week: number;
  day: number;
  createdAt: number;
  golferId?: number;
  golferName?: string;
  holeIndex?: number;
  holeId?: string;
  courseId?: string;
  point?: { x: number; y: number };
  count?: number;
}

export interface CompletedRound {
  personId?: string;
  guestPersonality?: import("../live/personality").Personality;
  sharedShot?: import("../live/courseEncounters").SharedShot;
  refreshment?: import("../live/courseEncounters").Refreshment;
  needs?: import("../live/golferNeeds").GolferNeeds;
  snack?: import("../live/golferNeeds").SnackStop;
  golferId: number;
  golferName: string;
  archetype: GolferArchetypeName;
  score: number;
  scoreToPar: number;
  holePar: number[];
  holeStrokes: number[];
  mood: number;
  courseId?: string;
  courseName?: string;
  holeIds?: string[];
  tournamentId?: string;
  tournamentEntrantId?: string;
  teeSet?: "forward" | "member" | "championship";
  /** Uniform frozen requested setup; absent on historical or mixed rounds. */
  pinRotation?: "A" | "B" | "C";
  /** Requested setup retained by stable hole ID, including mixed daily rotations. */
  pinRotationsByHole?: Record<string, "A" | "B" | "C">;
  waitMinutes?: number;
  /** M47 evidence is retained with completed rounds for later review and club history. */
  capabilities?: GolferCapabilities;
  holePlans?: StrategicHolePlan[];
  shotOutcomes?: LiveShotOutcome[];
  holeReactions?: HoleReaction[];
  shots?: Array<{
    id: string;
    holeId: string;
    shotNumber: number;
    shotType: "drive" | "approach" | "recovery" | "putt";
    from: { x: number; y: number };
    aim?: { x: number; y: number };
    landing: { x: number; y: number };
    rest: { x: number; y: number };
    lieBefore?: string;
    lieAfter?: string;
    /** Frozen physical/evidence payloads; all optional for historical rounds. */
    shotSlope?: ShotSlopeContext;
    slopeExplanation?: string;
    sharedOutcome?: SharedShotOutcome;
    ruling?: ShotRuling;
    relief?: ReliefResolution;
    finalPosition?: { x: number; y: number };
    greenRollout?: GreenRolloutV1;
    greenPutting?: GreenPuttingV1;
  }>;
}

/** Compact numeric rows keep long-running saves bounded: [week,cash,rating,reputation,profit,attendance]. */
export type HistoryPoint = [number, number, number, number, number, number];

export interface AceRecord {
  golferName: string;
  golferId: number;
  holeIndex: number;
  holeId?: string;
  courseId?: string;
  week: number;
  archetype: GolferArchetypeName;
}

export interface GolferHallEntry {
  golferName: string;
  golferId: number;
  archetype: GolferArchetypeName;
  rounds: number;
  bestToPar: number;
  aces: number;
}

export interface CourseRecords {
  publicShot?: import("./publicShot").PublicShot;
  version: 1;
  history: HistoryPoint[];
  bestRound: { scoreToPar: number; score: number; golferName: string; golferId: number; week: number } | null;
  aces: AceRecord[];
  recordRevenue: { amount: number; week: number } | null;
  attendanceRecord: { rounds: number; week: number } | null;
  longestProfitStreak: number;
  currentProfitStreak: number;
  totalRounds: number;
  holes: Array<{ rounds: number; strokes: number; par: number }>;
  hall: GolferHallEntry[];
  byCourse?: Record<string, {
    courseName: string;
    totalRounds: number;
    bestRound: { scoreToPar: number; score: number; golferName: string; golferId: number; week: number } | null;
    holes: Record<string, { rounds: number; strokes: number; par: number }>;
  }>;
}
