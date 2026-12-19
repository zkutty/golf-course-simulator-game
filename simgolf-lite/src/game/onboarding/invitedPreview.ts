import type { Course, ExperienceProfile, Point, World } from "../models/types";
import { resolveCourseSetup } from "../models/courseSetup";
import { getExperienceProfile } from "../balance/experience";
import { ARCHETYPES, golferName } from "../live/archetypes";
import { createGolferCapabilities, stableGolferSeed } from "../live/capabilities";
import { buildStrategicGolferRound } from "../live/m47Round";
import type { NeighborIdentity } from "../playerPro/neighborRoster";
import type { GolferArchetypeName } from "../live/types";
import { rollPersonality } from "../live/personality";
import { localHoleEligibility } from "./localHole";
import type { LiveShotOutcome } from "../live/m47Types";
import { scoreCourseHoles } from "../sim/holes";
import { mulberry32 } from "../../utils/rng";
import { hashCanonicalValue } from "../../utils/canonical";
import { normalizedBuilding } from "../models/buildings";
import { invitedPreviewShot } from "./invitedPreviewShot";
import {
  captureInvitedPreviewScore,
  normalizeInvitedPreviewScore,
  type InvitedPreviewScoreEvidence,
} from "./invitedPreviewScore";

export const INVITED_PREVIEW_VERSION = 1 as const;
export const INVITED_PREVIEW_REWARD_ID = "founders-preview-pennant" as const;
export const INVITED_PREVIEW_REWARD_CASH = 750 as const;
export const INVITED_PREVIEW_REWARD_REPUTATION = 1 as const;
export const PUBLIC_OPERATION_MILESTONES = [3, 6, 9] as const;

const PREVIEW_SHOT_LIMIT = 12;

export interface InvitedPreviewShotEvidence {
  /** Exact retained resolver identity. Absent only on v1 saves created before playback. */
  id?: string;
  shotNumber: number;
  intent: "safe" | "hero" | "positional" | "recovery" | "approach";
  club: string;
  from: Point;
  landing: Point;
  /** v1 retained the position of the next lie, which can follow relief. */
  rest: Point;
  lieAfter: string;
  penaltyStrokes: number;
}

export interface InvitedPreviewGolferEvidence {
  id: string;
  name: string;
  archetype: GolferArchetypeName;
  par: number;
  strokes: number;
  expectedScore: number;
  satisfaction: number;
  reaction: "delighted" | "pleased" | "neutral" | "frustrated" | "unfair";
  thought: string;
  shots: InvitedPreviewShotEvidence[];
  /** Independently versioned explanation. Historical v1 receipts omit it. */
  scoreEvidence?: InvitedPreviewScoreEvidence;
}

/**
 * A compact result from a deliberately private one-hole preview. It contains
 * only authoritative shot/reaction evidence; it has no tee-sheet, cash,
 * ledger, objective, record, or tournament carrier to mutate.
 */
export interface InvitedPreviewEvidence {
  version: typeof INVITED_PREVIEW_VERSION;
  id: string;
  runSeed: number;
  holeFingerprint: string;
  holeId: string;
  holeIndex: number;
  courseName: string;
  playback?: { version: 1; pin: Point };
  group: InvitedPreviewGolferEvidence[];
}

export interface PreviewRewardReceipt {
  id: typeof INVITED_PREVIEW_REWARD_ID;
  previewId: string;
  cash: typeof INVITED_PREVIEW_REWARD_CASH;
  reputation: typeof INVITED_PREVIEW_REWARD_REPUTATION;
}

export interface PublicMilestoneReceipt {
  id: string;
  holes: (typeof PUBLIC_OPERATION_MILESTONES)[number];
  previewId: string;
}

export interface InvitedPreviewState {
  status: "not-invited" | "observed" | "rewarded";
  evidence: InvitedPreviewEvidence | null;
  rewardReceipt: PreviewRewardReceipt | null;
}

export interface OnboardingReceipts {
  preview: InvitedPreviewState;
  milestones: PublicMilestoneReceipt[];
}

export function validHoleCount(course: Course): number {
  return scoreCourseHoles(course).holes.filter((hole) => hole.isComplete && hole.isValid).length;
}

function firstValidHoleIndex(course: Course): number {
  return scoreCourseHoles(course).holes.findIndex((hole) => hole.isComplete && hole.isValid);
}

/** Project the original v1 receipt used to authorize the world reward. */
function invitedPreviewReceipt<T extends Omit<InvitedPreviewEvidence, "id">>(evidence: T) {
  const { playback: _playback, ...receipt } = evidence;
  return { ...receipt, group: evidence.group.map(({ scoreEvidence: _scoreEvidence, ...golfer }) => golfer) };
}

export function canonicalInvitedPreviewEvidenceId(evidence: Omit<InvitedPreviewEvidence, "id">): string {
  return `invited-preview:${evidence.runSeed >>> 0}:${hashCanonicalValue(invitedPreviewReceipt(evidence))}`;
}

function invitedHoleFingerprint(course: Course, holeIndex: number): string {
  return hashCanonicalValue({
    theme: course.theme,
    width: course.width,
    height: course.height,
    yardsPerTile: course.yardsPerTile,
    tiles: course.tiles,
    elevations: course.elevations,
    obstacles: course.obstacles,
    buildings: course.buildings.map(normalizedBuilding),
    greenSurface: course.greenSurface,
    holeIndex,
    hole: course.holes[holeIndex],
  });
}

/** Current geometry identity for a saved preview, without simulating another visit. */
export function currentOpeningFingerprint(course: Course, evidence: InvitedPreviewEvidence): string | null {
  const hole = course.holes[evidence.holeIndex];
  if (!hole?.tee || !hole.green || (hole.id ?? `hole-${evidence.holeIndex + 1}`) !== evidence.holeId
    || course.name !== evidence.courseName) return null;
  return invitedHoleFingerprint(course, evidence.holeIndex);
}

function buildPreviewGolfer(
  course: Course,
  world: Pick<World, "runSeed">,
  holeId: string,
  archetype: GolferArchetypeName,
  salt: number,
  individualPlayback: boolean,
  practice?: { par: number; committed: readonly LiveShotOutcome[] },
  player?: NeighborIdentity,
) {
  const seed = ((world.runSeed >>> 0) ^ Math.imul(salt, 0x45d9f3b)) >>> 0;
  const rng = mulberry32(seed);
  const definition = ARCHETYPES[archetype];
  // Advance the same random stream even with a persisted golfer. This keeps
  // pre-roster practice cursors on their original shot after a reload.
  const rolled = rollPersonality(definition.personality, rng);
  const personality = player?.personality ?? rolled;
  const capabilities = player?.capabilities ?? createGolferCapabilities({
    personality,
    seed: stableGolferSeed(`${holeId}:${archetype}:${salt}`, seed),
  });
  const entry = { ...course.holes[0].tee! };
  const round = buildStrategicGolferRound({
    course,
    entry,
    exit: entry,
    rng,
    personality,
    capabilities,
    skipPreRoundPurchases: true,
    // Replaying an invitation must reproduce its signed-off shot and reward history.
    preservePreviewStrategy: true,
    individualPlayback,
    practice,
  });
  const reaction = round.holeReactions?.[0];
  if (!reaction) throw new Error("Invited preview did not produce authoritative reaction evidence");
  const outcomes = (round.shotOutcomes ?? []).filter((shot) => shot.holeId === holeId);
  const retainedOutcomes = outcomes.slice(0, PREVIEW_SHOT_LIMIT);
  const golfer: InvitedPreviewGolferEvidence = {
    id: player?.id ?? `preview-golfer:${salt}`,
    name: player?.name ?? golferName(rng(), rng()),
    archetype,
    par: round.holePar[0] ?? 4,
    strokes: round.holeStrokes[0] ?? reaction.actualScore,
    expectedScore: reaction.expectedScore,
    satisfaction: reaction.satisfaction,
    reaction: reaction.outcome,
    thought: reaction.thought,
    shots: retainedOutcomes.map(invitedPreviewShot),
    scoreEvidence: captureInvitedPreviewScore(retainedOutcomes, retainedOutcomes.length === outcomes.length, course),
  };
  return { golfer, outcomes: retainedOutcomes };
}

/** Run the private group through the shared strategic shot/reaction authority. */
export function createInvitedPreviewEvidence(course: Course, world: World, individualPlayback = true, selectedIndex?: number): InvitedPreviewEvidence | null {
  const holeIndex = selectedIndex ?? firstValidHoleIndex(course);
  const safety = selectedIndex == null ? null : localHoleEligibility(course, holeIndex);
  if (safety && !safety.canOpen) return null;
  return planSelectedPair(course, world, holeIndex, individualPlayback,
    safety?.advice.length ? { par: safety.par, visits: 0 } : undefined)?.evidence ?? null;
}

/** Private invitations and recurring local groups share the same physics.
 * Practice retains the resolver outcomes so edited holes can re-plan only
 * unplayed strokes. A nonzero visit counter separates its RNG and identity. */
export function planSelectedPair(
  course: Course, world: Pick<World, "runSeed">, holeIndex: number, individualPlayback: boolean,
  practice?: { par: number; visits: number; players?: readonly [NeighborIdentity, NeighborIdentity]; golferNamespace?: string; committed?: readonly LiveShotOutcome[][] },
) {
  const sourceHole = course.holes[holeIndex];
  if (holeIndex < 0 || !sourceHole?.tee || !sourceHole.green) return null;
  const holeId = sourceHole.id ?? `hole-${holeIndex + 1}`;
  const previewCourse: Course = {
    ...course,
    activeCourseId: undefined,
    layouts: undefined,
    holes: [{ ...sourceHole, id: holeId, tee: { ...sourceHole.tee }, green: { ...sourceHole.green } }],
  };
  const plans = (["casual", "lowHandicap"] as const).map((archetype, index) =>
    buildPreviewGolfer(previewCourse, world, holeId, practice?.players?.[index]?.archetype ?? archetype, index + 1 + 2 * (practice?.visits ?? 0), individualPlayback,
      practice ? { par: practice.par, committed: practice.committed?.[index] ?? [] } : undefined, practice?.players?.[index]));
  const evidence: Omit<InvitedPreviewEvidence, "id"> = {
    version: INVITED_PREVIEW_VERSION,
    runSeed: world.runSeed >>> 0,
    holeFingerprint: invitedHoleFingerprint(course, holeIndex),
    holeId,
    holeIndex,
    courseName: course.name,
    ...(individualPlayback ? { playback: { version: 1 as const, pin: { ...(resolveCourseSetup(sourceHole, "member", course.activePinRotation ?? "A").pin ?? sourceHole.green) } } } : {}),
    group: plans.map(({ golfer }) => !practice?.players && practice?.golferNamespace
      ? { ...golfer, id: practice.golferNamespace + ":" + golfer.id } : golfer),
  };
  const id = canonicalInvitedPreviewEvidenceId(evidence);
  return { evidence: { ...evidence, id }, outcomes: plans.map(plan => plan.outcomes) };
}

/** Prove a carrier is the exact deterministic preview for this course/world. */
export function invitedPreviewEvidenceMatchesAuthority(evidence: InvitedPreviewEvidence, course: Course, world: World): boolean {
  // Retain v1 eligibility for historical receipts on the original first
  // valid hole. An explicitly selected practice route must pass local safety.
  const authoritative = createInvitedPreviewEvidence(course, world, !!evidence.playback,
    evidence.holeIndex === firstValidHoleIndex(course) ? undefined : evidence.holeIndex);
  return authoritative != null
    && hashCanonicalValue(invitedPreviewReceipt(authoritative)) === hashCanonicalValue(invitedPreviewReceipt(evidence));
}

export function grantInvitedPreviewReward(state: InvitedPreviewState): InvitedPreviewState {
  if (!state.evidence) return state;
  if (state.rewardReceipt) return state.status === "rewarded" ? state : { ...state, status: "rewarded" };
  return {
    ...state,
    status: "rewarded",
    rewardReceipt: { id: INVITED_PREVIEW_REWARD_ID, previewId: state.evidence.id, cash: INVITED_PREVIEW_REWARD_CASH, reputation: INVITED_PREVIEW_REWARD_REPUTATION },
  };
}

/**
 * The single post-preview transaction. Preview execution is carrier-pure; this
 * bounded benefit is the only permitted world delta and is guarded by the
 * world-owned receipt as well as the tutorial receipt.
 */
export function applyInvitedPreviewReward(
  world: World,
  preview: InvitedPreviewState,
  course: Course,
): { world: World; preview: InvitedPreviewState; applied: boolean } {
  if (!preview.evidence) return { world, preview, applied: false };
  const rewardedPreview = grantInvitedPreviewReward(preview);
  const receipt = rewardedPreview.rewardReceipt!;
  const ledger = world.onboardingRewards?.version === 1 ? world.onboardingRewards : { version: 1 as const, receipts: [] };
  if (ledger.receipts.some((known) => known.id === receipt.id)) {
    return { world, preview: rewardedPreview, applied: false };
  }
  if (!invitedPreviewEvidenceMatchesAuthority(preview.evidence, course, world)) return { world, preview, applied: false };
  return {
    world: {
      ...world,
      cash: world.cash + receipt.cash,
      reputation: Math.min(100, world.reputation + receipt.reputation),
      onboardingRewards: { version: 1, receipts: [...ledger.receipts, receipt].slice(-16) },
    },
    preview: rewardedPreview,
    applied: true,
  };
}

export function reconcilePublicMilestones(
  receipts: OnboardingReceipts,
  course: Course,
): OnboardingReceipts {
  const previewIdValue = receipts.preview.rewardReceipt?.previewId;
  if (!previewIdValue) return receipts;
  const count = validHoleCount(course);
  const milestones = receipts.milestones.slice();
  for (const holes of PUBLIC_OPERATION_MILESTONES) {
    if (count < holes || milestones.some((receipt) => receipt.holes === holes)) continue;
    milestones.push({ id: `public-operation:${previewIdValue}:${holes}`, holes, previewId: previewIdValue });
  }
  if (milestones.length === receipts.milestones.length) return receipts;
  return { ...receipts, milestones };
}

export function worldHasInvitedPreviewReward(world: World | null | undefined): boolean {
  return Boolean(world?.onboardingRewards?.version === 1 && world.onboardingRewards.receipts.some((receipt) => (
    receipt.id === INVITED_PREVIEW_REWARD_ID
    && receipt.cash === INVITED_PREVIEW_REWARD_CASH
    && receipt.reputation === INVITED_PREVIEW_REWARD_REPUTATION
    && new RegExp(`^invited-preview:${world.runSeed >>> 0}:[0-9a-f]{8}$`).test(receipt.previewId)
  )));
}

export function publicThreeHoleOperationUnlocked(world: World | null | undefined): boolean {
  return worldHasInvitedPreviewReward(world);
}

function record(value: unknown): Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function point(value: unknown): Point | null {
  const candidate = record(value);
  return finite(candidate.x) && finite(candidate.y) ? { x: candidate.x, y: candidate.y } : null;
}

export function normalizeInvitedPreviewEvidence(value: unknown): InvitedPreviewEvidence | null {
  const candidate = record(value);
  if (candidate.version !== INVITED_PREVIEW_VERSION || typeof candidate.id !== "string" || !Number.isInteger(candidate.runSeed) || typeof candidate.holeFingerprint !== "string" || !/^[0-9a-f]{8}$/.test(candidate.holeFingerprint) || typeof candidate.holeId !== "string" || !Number.isInteger(candidate.holeIndex) || typeof candidate.courseName !== "string" || !Array.isArray(candidate.group) || candidate.group.length < 1 || candidate.group.length > 4) return null;
  const playback = record(candidate.playback);
  const pin = playback.version === 1 ? point(playback.pin) : null;
  const group: InvitedPreviewGolferEvidence[] = [];
  for (const item of candidate.group) {
    const golfer = record(item);
    if (typeof golfer.id !== "string" || typeof golfer.name !== "string" || !["casual", "lowHandicap", "senior", "junior", "tourist", "pro"].includes(String(golfer.archetype)) || !finite(golfer.par) || !finite(golfer.strokes) || !finite(golfer.expectedScore) || !finite(golfer.satisfaction) || !["delighted", "pleased", "neutral", "frustrated", "unfair"].includes(String(golfer.reaction)) || typeof golfer.thought !== "string" || !Array.isArray(golfer.shots) || golfer.shots.length > PREVIEW_SHOT_LIMIT) return null;
    const shots: InvitedPreviewShotEvidence[] = [];
    for (const itemShot of golfer.shots) {
      const shot = record(itemShot);
      const from = point(shot.from); const landing = point(shot.landing); const rest = point(shot.rest);
      if ((shot.id != null && (typeof shot.id !== "string" || !shot.id)) || !Number.isInteger(shot.shotNumber) || !["safe", "hero", "positional", "recovery", "approach"].includes(String(shot.intent)) || typeof shot.club !== "string" || !from || !landing || !rest || typeof shot.lieAfter !== "string" || !finite(shot.penaltyStrokes)) return null;
      shots.push({ ...(shot.id ? { id: shot.id } : {}), shotNumber: shot.shotNumber as number, intent: shot.intent as InvitedPreviewShotEvidence["intent"], club: shot.club, from, landing, rest, lieAfter: shot.lieAfter, penaltyStrokes: shot.penaltyStrokes });
    }
    const scoreEvidence = normalizeInvitedPreviewScore(golfer.scoreEvidence, shots, candidate.holeId, pin);
    group.push({ ...(scoreEvidence ? { scoreEvidence } : {}), id: golfer.id, name: golfer.name, archetype: golfer.archetype as GolferArchetypeName, par: golfer.par, strokes: golfer.strokes, expectedScore: golfer.expectedScore, satisfaction: Math.max(0, Math.min(100, golfer.satisfaction)), reaction: golfer.reaction as InvitedPreviewGolferEvidence["reaction"], thought: golfer.thought, shots });
  }
  const evidence: Omit<InvitedPreviewEvidence, "id"> = { version: INVITED_PREVIEW_VERSION, runSeed: (candidate.runSeed as number) >>> 0, holeFingerprint: candidate.holeFingerprint, holeId: candidate.holeId, holeIndex: Math.max(0, candidate.holeIndex as number), courseName: candidate.courseName, group, ...(pin ? { playback: { version: 1, pin } } : {}) };
  if (candidate.id !== canonicalInvitedPreviewEvidenceId(evidence)) return null;
  return { ...evidence, id: candidate.id };
}

export function normalizeOnboardingReceipts(value: unknown): OnboardingReceipts {
  const candidate = record(value);
  const previewCandidate = record(candidate.preview);
  const evidence = normalizeInvitedPreviewEvidence(previewCandidate.evidence);
  const rewardCandidate = record(previewCandidate.rewardReceipt);
  const rewardReceipt = evidence && rewardCandidate.id === INVITED_PREVIEW_REWARD_ID && rewardCandidate.previewId === evidence.id
    ? { id: INVITED_PREVIEW_REWARD_ID, previewId: evidence.id, cash: INVITED_PREVIEW_REWARD_CASH, reputation: INVITED_PREVIEW_REWARD_REPUTATION }
    : null;
  const milestones: PublicMilestoneReceipt[] = [];
  if (Array.isArray(candidate.milestones) && rewardReceipt) {
    for (const item of candidate.milestones.slice(0, PUBLIC_OPERATION_MILESTONES.length)) {
      const receipt = record(item);
      const holes = receipt.holes as PublicMilestoneReceipt["holes"];
      const expectedId = `public-operation:${rewardReceipt.previewId}:${holes}`;
      if (receipt.id !== expectedId || !PUBLIC_OPERATION_MILESTONES.includes(holes) || receipt.previewId !== rewardReceipt.previewId || milestones.some((known) => known.holes === holes)) continue;
      milestones.push({ id: expectedId, holes, previewId: rewardReceipt.previewId });
    }
  }
  return {
    preview: {
      status: rewardReceipt ? "rewarded" : evidence ? "observed" : "not-invited",
      evidence,
      rewardReceipt,
    },
    milestones: milestones.sort((a, b) => a.holes - b.holes),
  };
}

export function advancedJitLessons(profile: ExperienceProfile): string[] {
  if (profile !== "simulation") return [];
  const modules = getExperienceProfile(profile).tutorialModules;
  return modules.filter((module) => module === "advanced-design" || module === "enterprise" || module === "legacy");
}
