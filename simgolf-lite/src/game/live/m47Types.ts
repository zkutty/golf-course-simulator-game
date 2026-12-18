import type { Point } from "../models/types";
import type { ReliefResolution, SharedShotOutcome, ShotFlightProfile, ShotRuling } from "../rules/contracts";
import type { ShotSlopeContext } from "../models/shotSlope";
import type { GreenRolloutV1 } from "../greens/greenRollout";
import type { GreenPuttingV1 } from "../greens/greenPutting";

import type { ShotStyleId } from "../rules/shotStyles";

export const M47_CAPABILITY_VERSION = 1 as const;
export const M47_MAX_PLANS = 36 as const;
export const M47_MAX_OUTCOMES = 240 as const;
export const M47_MAX_REACTIONS = 36 as const;

export type RiskStyle = "aggressive" | "conservative" | "balanced";
export type StrategicIntentKind = "safe" | "hero" | "positional" | "recovery" | "approach";

export interface GolferCapabilities {
  version: typeof M47_CAPABILITY_VERSION;
  seed: number;
  power: number;
  accuracy: number;
  irons: number;
  shortGame: number;
  recovery: number;
  consistency: number;
  riskTolerance: number;
  challengeSeeking: number;
  sceneryAffinity: number;
  valueSensitivity: number;
  riskStyle: RiskStyle;
  strengths: string[];
  weaknesses: string[];
}

export interface StrategyFact {
  code: "capability-fit" | "risk" | "terrain" | "next-shot" | "context" | "outcome";
  detail: string;
}

export interface ShotIntent {
  id: string;
  kind: StrategicIntentKind;
  from: Point;
  target: Point;
  club: string;
  power: number;
  technique: "normal" | "draw" | "fade" | "punch" | "flop" | "backspin";
  /** Explicit modern style; absent historical intents keep their technique projection. */
  style?: ShotStyleId;
  flightProfile?: ShotFlightProfile;
  expectedStrokes: number;
  variance: number;
  hazardRisk: number;
  nextShotQuality: number;
  facts: StrategyFact[];
  /** Frozen preview facts; optional for historical plans. */
  shotSlope?: ShotSlopeContext;
  /** Physical fixed-seed preview positions, never a second physics result. */
  previewLanding?: Point;
  previewRest?: Point;
  previewSeed?: number;
}

export interface RejectedAlternative {
  /** Stable candidate identity retained for green-zone inspection. */
  intentId?: string;
  kind: StrategicIntentKind;
  /** Exact aim point considered; absent only on legacy plans. */
  target?: Point;
  /** Deterministic option score used for ordering, when available. */
  score?: number;
  expectedStrokes: number;
  reason: string;
  facts: StrategyFact[];
}

export interface StrategicHolePlan {
  version: typeof M47_CAPABILITY_VERSION;
  holeId: string;
  par: number;
  expectedScore: number;
  chosen: ShotIntent;
  rejected: RejectedAlternative[];
}

export interface LiveShotOutcome {
  version: typeof M47_CAPABILITY_VERSION;
  id: string;
  holeId: string;
  shotNumber: number;
  intentId: string;
  intent: StrategicIntentKind;
  club: string;
  technique: ShotIntent["technique"];
  shotStyle?: ShotStyleId;
  flightProfile?: ShotFlightProfile;
  from: Point;
  aim: Point;
  landing: Point;
  rest: Point;
  lieBefore: string;
  lieAfter: string;
  carryYards: number;
  rollYards: number;
  penaltyStrokes: number;
  holed: boolean;
  seed: number;
  facts: StrategyFact[];
  /** Optional M50 payload; absent on older live saves. */
  sharedOutcome?: SharedShotOutcome;
  /** Optional direct M50 fields retained for legacy live outcomes. */
  ruling?: ShotRuling;
  relief?: ReliefResolution;
  finalPosition?: Point;
  /** Immutable ZK-631/ZK-632 target-elevation facts for this outcome. */
  shotSlope?: ShotSlopeContext;
  /** Human-readable explanation derived only from the frozen slope context. */
  slopeExplanation?: string;
  /** Optional authoritative M62 ground path; absent on legacy outcomes. */
  greenRollout?: GreenRolloutV1;
  /** Resolved, save-safe automatic putting for a ball that reached green. */
  greenPutting?: GreenPuttingV1;
}

export interface HoleReaction {
  version: typeof M47_CAPABILITY_VERSION;
  holeId: string;
  expectedScore: number;
  actualScore: number;
  /** The last stroke was conceded in ordinary public play. */
  gimme?: true;
  satisfaction: number;
  outcome: "delighted" | "pleased" | "neutral" | "frustrated" | "unfair";
  facts: StrategyFact[];
  thought: string;
  memory?: string;
}
