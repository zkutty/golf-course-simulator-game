import type { PlayerShotOutcomeBeat } from "../../game/playerPro/playerPuttReaction";
import type { MessageKey } from "../../i18n/catalog";

/** The observer takes a moment to notice the result. A routine tap-in stays quiet. */
export function practiceResponse(beat: PlayerShotOutcomeBeat | undefined, alsoInSand = false, observerSkill = 0) {
  if (!beat || !(beat.progress >= .16 && beat.progress < 1)) return;
  const positive = beat.kind === "approach" || (beat.kind === "holed" && beat.make === "long");
  if (beat.kind === "holed" && !positive) return;
  const tactical = observerSkill >= .65;
  const line: MessageKey = beat.kind === "approach" ? (tactical ? "practice.chat.leave" : "practice.chat.close")
    : beat.kind === "holed" ? "practice.chat.long"
    : beat.kind === "near_miss" ? (tactical ? "practice.chat.line" : "practice.chat.edge")
    : beat.kind === "bunker" ? (alsoInSand ? "practice.chat.sameSand" : tactical ? "practice.chat.splash" : "practice.chat.sand")
    : "practice.chat.recover";
  return {
    line,
    pose: positive ? { socialPose: "ack" as const, socialProgress: (beat.progress - .16) / .84 }
      : { preShotPose: "lean" as const },
  };
}
