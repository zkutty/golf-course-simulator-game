import type { GolferArchetypeName, SegmentKind } from "../live/types";
import { FIXED_GAME_STEP_MINUTES } from "../live/clock";
import { rotateWorld, type IsoRotation } from "./iso";

/**
 * Golfer character animation state (ZKU-153) — pure math, no PIXI.
 *
 * Locomotion uses five facing rows plus mirrors. Strokes have eight
 * right-handed target rows in screen order S, SW, W, NW, N, NE, E, SE.
 * The upper hand is always the left glove. Reflecting the sprite would
 * reverse the stance, so only locomotion is allowed to mirror.
 *
 * Clip timing contract: the pause segment before a flight is the
 * address/windup, so swing frames 0..CONTACT are driven by pause progress —
 * the CONTACT frame lands exactly when the sim launches the ball (flight
 * start). Early flight shows the follow-through, then idle/watching.
 */

export const GOLFER_FRAME_W = 48;
export const GOLFER_FRAME_H = 72;
/** Feet line inside the frame (ground anchor pairs with anchor 0.5, this/H). */
export const GOLFER_FEET_Y = 69;
/** On-screen sprite width at zoom 1 (~0.55 tiles, including club clearance). */
export const GOLFER_DISPLAY_W = 26;

export const GOLFER_VARIANTS = 3;

export type GolferAnim = "choose" | "stroll" | "chat" | "patrol" | "serve" | "drink" | "walk" | "step" | "idle" | "swing" | "putt" | "cheer" | "mad" | "lean" | "read" | "sight" | "ack" | "miss";

export const GOLFER_ANIM_COLS: Record<GolferAnim, number> = {
  choose: 6,
  stroll: 8,
  chat: 8,
  patrol: 8,
  serve: 9,
  drink: 19,
  walk: 8,
  step: 6,
  idle: 2,
  swing: 10,
  putt: 4,
  cheer: 4,
  mad: 4,
  lean: 1,
  read: 1,
  sight: 1,
  ack: 4,
  miss: 4,
};

/** Swing frame indices: 0..CONTACT windup (pause-driven), then follow/finish. */
export const SWING_CONTACT_FRAME = 5;
export const SWING_FOLLOW_FRAME = 6;
export const SWING_FINISH_FRAME = 7;
export const SWING_EXTENSION_FRAME = 8;
export const SWING_WRAP_FRAME = 9;
/** Putt frame indices: 0..CONTACT stroke (pause-driven), then hold. */
export const PUTT_CONTACT_FRAME = 2;
export const PUTT_HOLD_FRAME = 3;

/** Walk stride cycles per tile of ground covered. */
export const WALK_STRIDES_PER_TILE = 1.35;
export const MAX_WALK_CYCLES_PER_SECOND = 1.8;
export const IDLE_FPS = 1.6;
/** How long a hole-out reaction plays, in real seconds. */
export const REACTION_SEC = .6;

export type GolferReaction = "cheer" | "mad";

/**
 * Screen-space octant of a world-space direction under a camera rotation.
 * 0=e, 1=se, 2=s, 3=sw, 4=w, 5=nw, 6=n, 7=ne (screen y grows downward).
 */
export function facingOctant(dirX: number, dirY: number, rotation: IsoRotation): number {
  const r = rotateWorld(dirX, dirY, rotation);
  // 2:1 dimetric projection of the direction vector.
  const sx = r.x - r.y;
  const sy = (r.x + r.y) / 2;
  const angle = Math.atan2(sy, sx); // -PI..PI, 0 = screen east
  return ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
}

/** Atlas row + mirror flag for a screen octant (see module header). */
export function octantRow(oct: number): { row: number; mirror: boolean } {
  const o = ((oct % 8) + 8) % 8;
  if (o >= 2 && o <= 6) return { row: o - 2, mirror: false };
  if (o === 1) return { row: 1, mirror: true }; // se ← sw
  if (o === 0) return { row: 2, mirror: true }; // e  ← w
  return { row: 3, mirror: true }; // ne ← nw
}

/** Which body/outfit variant a golfer wears — stable per identity. */
export function golferVariant(archetype: GolferArchetypeName, id: number): number {
  switch (archetype) {
    case "pro":
      return 0;
    case "lowHandicap":
      return id % 2 === 0 ? 0 : 1;
    case "senior":
      return 2;
    case "junior":
      return 1;
    case "tourist":
      return id % 2 === 0 ? 2 : 1;
    default:
      return id % GOLFER_VARIANTS;
  }
}

/**
 * Per-golfer clothing tint: the archetype color nudged light/dark by a hash
 * of the id, so a crowd of one archetype isn't a row of clones. Returns a
 * 0xRRGGBB number for the Pixi sprite tint.
 */
export function golferTint(color: string, id: number): number {
  let r = 255;
  let g = 255;
  let b = 255;
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (m) {
    const v = parseInt(m[1], 16);
    r = (v >> 16) & 0xff;
    g = (v >> 8) & 0xff;
    b = v & 0xff;
  }
  const h = (id * 2654435761) >>> 0;
  const f = 0.86 + ((h >> 8) % 29) / 100; // 0.86 .. 1.14
  const c = (x: number) => Math.max(0, Math.min(255, Math.round(x * f)));
  return (c(r) << 16) | (c(g) << 8) | c(b);
}

/** Hole-out reaction for a scored hole's strokes-over-par (null = none). */
export function reactionFor(lastHoleDelta: number): GolferReaction | null {
  if (lastHoleDelta <= -1) return "cheer";
  if (lastHoleDelta >= 1) return "mad";
  return null;
}

export interface GolferPoseInput {
  segKind: SegmentKind | null;
  /** Progress through the current segment, 0..1. */
  segT: number;
  /** Live segment duration; guarantees contact survives a launch-crossing tick. */
  segDurationMinutes?: number;
  shot: "swing" | "putt" | null;
  compactSwing?: boolean;
  easyStride?: boolean;
  talking?: boolean;
  clubProgress?: number;
  shortWalk?: boolean;
  /** Watching a real playing partner: mostly still, with a small weight shift. */
  watchingPartner?: boolean;
  patience?: number;
  resting?: boolean;
  /** Authored stationary pose; never interrupts a real stroke or walk. */
  preShotPose?: "lean" | "read" | "sight";
  /** Brief directional partner acknowledgement or rueful missed-putt response. */
  socialPose?: "ack" | "miss";
  /** Elapsed fraction of the social gesture, with a held expressive key. */
  socialProgress?: number;
  /** Elapsed fraction of a newly witnessed score cue. */
  reactionProgress?: number;
  /** Screen octant the golfer faces (walk dir / shot target, pre-resolved). */
  facingOct: number;
  /** Accumulated stride phase in cycles (renderer integrates distance). */
  walkPhase: number;
  /** Real time in seconds (idle/reaction cycling). */
  timeSec: number;
  /** Static scored-hole cue, never allowed to interrupt a stroke. */
  reaction: GolferReaction | null;
}

export interface GolferPose {
  anim: GolferAnim;
  row: number;
  col: number;
  mirror: boolean;
}

/** Map live-entity state to a concrete atlas frame. One place, unit-tested. */
export function golferPose(input: GolferPoseInput): GolferPose {
  const { segKind, segT, shot, facingOct, walkPhase, timeSec, reaction } = input;

  if (input.clubProgress != null && segKind === "pause" && shot === "swing") {
    const col = Math.min(5, Math.floor(Math.max(0, input.clubProgress) * 6));
    return { anim: "choose", col, ...octantRow(facingOct) };
  }

  if (input.socialPose && !shot && segKind !== "walk") {
    const progress = input.socialProgress ?? 0;
    const t = Math.max(0, Number.isFinite(progress) ? progress : 0);
    // Ease into the brim lift / slump, hold its clearest silhouette for most
    // of the available pause, then lower naturally before play resumes.
    const col = t < .12 ? 0 : t < .28 ? 1 : t < .84 ? 2 : 3;
    return { anim: input.socialPose, col, ...octantRow(facingOct) };
  }

  if (reaction && !shot) {
    // A single, grounded fist lift or sigh. Never loop on the idle clock.
    const progress = input.reactionProgress;
    const col = progress == null ? (reaction === "cheer" ? 0 : 3)
      : Math.min(3, Math.floor(Math.max(0, progress) * 4));
    return { anim: reaction, row: 0, col, mirror: false };
  }

  if (shot) {
    // swing/putt rows are keyed by TARGET octant; facingOct carries it here.
    const row = (facingOct + 6) % 8;
    const mirror = false;
    if (segKind === "pause") {
      // Hold the address, build up to the top, then accelerate down. The
      // final pose is reserved for the shared pause/launch boundary.
      const col = shot === "putt"
        ? segT < .61 ? 0 : segT < 1 ? 1 : PUTT_CONTACT_FRAME
        : input.compactSwing
          ? segT < .43 ? 0 : segT < .65 ? 1 : segT < .88 ? 2 : segT < 1 ? 1 : SWING_CONTACT_FRAME
          : segT < .14 ? 0 : segT < .32 ? 1 : segT < .52 ? 2 : segT < .78 ? 3 : segT < 1 ? 4 : SWING_CONTACT_FRAME;
      return { anim: shot, row, col, mirror };
    }
    if (segKind === "flight") {
      const compact = shot === "putt" || input.compactSwing;
      const contactEnd = compact ? .08 : Math.max(.06,
        input.segDurationMinutes && input.segDurationMinutes > 0 ? FIXED_GAME_STEP_MINUTES / input.segDurationMinutes + 1e-9 : 0);
      if (segT <= contactEnd) return { anim: shot, row, col: shot === "putt" ? PUTT_CONTACT_FRAME : SWING_CONTACT_FRAME, mirror };
      if (segT >= (compact ? .83 : .94)) return { anim: "idle", col: 0, ...octantRow(facingOct) };
      if (shot === "putt") return { anim: "putt", row, col: PUTT_HOLD_FRAME, mirror };
      const col = input.compactSwing || segT < .2 ? SWING_FOLLOW_FRAME
        : segT < .36 ? SWING_EXTENSION_FRAME : segT < .47 ? SWING_WRAP_FRAME : SWING_FINISH_FRAME;
      return { anim: "swing", row, col, mirror };
    }
  }

  if (segKind === "walk") {
    const { row, mirror } = octantRow(facingOct);
    const anim = input.shortWalk ? "step" : input.talking ? "chat" : input.easyStride ? "stroll" : "walk";
    const cols = GOLFER_ANIM_COLS[anim];
    const col = Math.floor(walkPhase * cols) % cols;
    return { anim, row, col, mirror };
  }

  const { row, mirror } = octantRow(facingOct);
  if (input.preShotPose) return { anim: input.preShotPose, row, mirror, col: 0 };
  // A quiet wait gets one weight shift or a rest on the club. Keep
  // these on segment time so pausing and resuming cannot replay a gesture.
  if (segKind === "pause" && input.patience != null && !input.watchingPartner
    && (input.segDurationMinutes ?? 0) >= 1.8 && segT > .16 && segT < .78) {
    if (input.resting || input.patience >= .64) return { anim: "lean", row, mirror, col: 0 };
    if (input.patience <= .4) return { anim: "idle", row, mirror, col: segT < .38 || segT > .57 ? 1 : 0 };
  }
  // Waiting company should read as attentive, rather than constantly bobbing.
  const col = input.watchingPartner
    ? (((timeSec % 8) + 8) % 8 >= 6.6 ? 1 : 0)
    : Math.floor(timeSec * IDLE_FPS) % GOLFER_ANIM_COLS.idle;
  return { anim: "idle", row, col, mirror };
}

/** Atlas frame name for a pose. `tint` selects the grayscale clothing twin. */
export function golferFrameName(
  variant: number,
  pose: GolferPose,
  tint: boolean
): `golfer${number}_${GolferAnim}${"" | "_t"}_${number}_${number}` {
  return `golfer${variant}_${pose.anim}${tint ? "_t" : ""}_${pose.row}_${pose.col}`;
}
