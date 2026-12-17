import type { Point, TeeSet, PinRotation } from "../models/types";
import type { MobilityMode } from "../m51/types";
import type { AppliedShotWindV1 } from "../rules/shotEnvironment";

export type GreenStrategyOverlayKind =
  | "green-preferred"
  | "green-putts"
  | "green-leaves"
  | "green-misses"
  | "green-rollout"
  | "green-risk";

export type ArchitectureOverlayKind =
  | "routing"
  | "reference"
  | "traces"
  | "dispersion"
  | "heatmap"
  | "recovery"
  | "scoring"
  | "hazards"
  | "walking"
  | "congestion"
  | "options"
  | "advantage"
  | "bailouts"
  | "carries"
  | "misses"
  | "mobility"
  | GreenStrategyOverlayKind;

export type ArchitectureOverlaySource = "predicted" | "observed" | "reference";
export type ArchitectureOverlayPattern = "solid" | "dots" | "cross" | "diagonal";

export interface ArchitectureOverlayTrace {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  current: boolean;
  emphasized?: boolean;
  /** Read-only automation/review explanation, absent on historical traces. */
  label?: string;
  source?: ArchitectureOverlaySource;
  pattern?: ArchitectureOverlayPattern;
}

export interface ArchitectureOverlayCell {
  id: string;
  x: number;
  y: number;
  value: number;
  current: boolean;
  label?: string;
  source?: ArchitectureOverlaySource;
  pattern?: ArchitectureOverlayPattern;
}

export interface ArchitectureOverlayPoint {
  id: string;
  x: number;
  y: number;
  value: number;
  current: boolean;
  label?: string;
  source?: ArchitectureOverlaySource;
  pattern?: ArchitectureOverlayPattern;
}

export interface ArchitectureOverlayRender {
  kind: ArchitectureOverlayKind;
  /** Visual identity only: these spines never supply shot destinations. */
  routing?: ArchitectureRoutingHole[];
  selectedRoutingHoleId?: string;
  traces: ArchitectureOverlayTrace[];
  cells: ArchitectureOverlayCell[];
  points: ArchitectureOverlayPoint[];
}

/** Read-only route forecast metadata for the Architecture Review overlay. */
export interface ArchitectureMobilityOverlay {
  evidence: "predicted";
  modes: MobilityMode[];
  weather: "dry" | "wet" | "cart_path_only";
  transfers: number;
  inaccessibleDestinations: Array<{ id: string; mode: MobilityMode; reason: "prohibited" | "unreachable" }>;
  missingLinkWarnings: string[];
  pathUtilization: number;
}

export type ArchitectureRulesEvidenceStatus = "retained" | "reconstructed" | "historical" | "unavailable";

/**
 * Rules feedback is intentionally separate from the retained shot record.
 * Current geometry may be reconstructed from the controlled-round contract;
 * historical geometry is never replayed against a newer course.
 */
export interface ArchitectureRulesEvidence {
  evidenceId: string;
  holeId: string;
  geometry: "current" | "historical";
  status: ArchitectureRulesEvidenceStatus;
  penalty: {
    strokes: number;
    kind: "none" | "out_of_bounds" | "penalty_area" | "unknown";
    classification: "red" | "yellow" | null;
  } | null;
  obstacle: {
    collision: "none" | "terrain" | "obstacle" | "not-retained";
    type: "tree" | "bush" | "rock" | null;
  };
  recovery: {
    attempted: boolean;
    troubleLie: boolean;
  };
  relief: {
    required: boolean;
    status: "not_required" | "resolved" | "unavailable" | "unknown";
    type: "none" | "wrong_green_drop" | "path_drop" | "play_as_it_lies" | "stroke_and_distance" | "back_on_line" | "lateral" | "unknown";
    legalCandidates: number;
  };
  /** Immutable copy of committed wind evidence; never reconstructed. */
  appliedWind: Readonly<AppliedShotWindV1> | null;
}

export interface ArchitectureRulesFeedback {
  id: string;
  level: "warning" | "advice";
  holeId?: string;
  message: string;
}

export interface ArchitectureRulesReview {
  evidence: ArchitectureRulesEvidence[];
  currentEvidence: number;
  historicalEvidence: number;
  penaltyCount: number;
  obstacleCollisionCount: number;
  recoveryAttemptCount: number;
  reliefResolvedCount: number;
  feedback: ArchitectureRulesFeedback[];
}

export interface ArchitectureRoutingHole {
  holeId: string;
  number: number;
  name: string;
  tee: Point | null;
  pin: Point | null;
  teeSet: TeeSet;
  pinRotation: PinRotation;
  usedTeeFallback: boolean;
  usedPinFallback: boolean;
  spine: Point[];
  anchor: Point;
  status: "complete" | "missing-tee" | "missing-green" | "missing-both";
}
