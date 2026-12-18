import type { Point } from "../models/types";
import type { RetainedShotMotionV1 } from "../rules/shotMotion";

/** Use the whole retained break, so the marker stays put as the ball passes.
 * This is a visual courtesy only. Neither lie nor roll is changed. */
export function crossesPuttingLine(ball: Point, motion?: RetainedShotMotionV1) {
  if (motion?.identity.club !== "Putter") return false;
  const path = motion.groundPath;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1].point, b = path[i].point;
    const dx = b.x - a.x, dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    if (!length2) continue;
    const t = Math.max(0, Math.min(1, ((ball.x - a.x) * dx + (ball.y - a.y) * dy) / length2));
    if (Math.hypot(ball.x - a.x - t * dx, ball.y - a.y - t * dy) < .16) return true;
  }
  return false;
}

export type GreenAction = { kind: "pickup" | "mark" | "replace"; target: Point; progress: number };
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const ease = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));

/** The free hand owns the ball on precisely one side of ground contact. */
export function greenHand(action: GreenAction) {
  const u = action.progress;
  return {
    reach: ease(u / .43) * ease((1 - u) / .44),
    ball: action.kind === "replace" ? u > .04 && u < .5 : u >= .5 && u < .96,
    marked: action.kind === "mark" ? u >= .5 : action.kind === "replace" && u < .5,
  };
}
