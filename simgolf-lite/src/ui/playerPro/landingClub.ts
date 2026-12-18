import type { PlayerPlayableRound, PlayerProPoint, PlayerProSkills } from "../../game/models/playerProTypes";
import { availablePlayerClubs, previewPlayableShot, shotClubIdForLabel } from "../../game/playerPro/playerPro";
import { defaultShotStyle } from "../../game/rules/shotStyles";

/** A tap asks for carry to that spot. Use normal full-shot previews for
 * effective range, including this player's profile, lie, slope and wind.
 * Leave putting and the initial caddie strategy alone. */
export function clubForLanding(round: PlayerPlayableRound, skills: PlayerProSkills, aim: PlayerProPoint) {
  if (round.lie === "green" || round.phase !== "awaiting_shot") return null;
  let best: { club: string; power: number; reach: number; fits: boolean } | null = null;
  for (const { name } of availablePlayerClubs(round.lie)) {
    if (name === "Putter") continue;
    const style = defaultShotStyle(shotClubIdForLabel(name) ?? "");
    const full = previewPlayableShot(round, skills, { club: name, aim, style, technique: "normal", power: 1 });
    const reach = full.carryYards;
    const required = full.shotSlope?.playsLikeDistanceYards ?? full.targetYards;
    if (!full.available || !full.expectedFlight || !(reach > 0 && required > 0)) continue;
    const fits = reach >= required;
    if (!best || (fits && !best.fits) || (fits === best.fits && (fits ? reach < best.reach : reach > best.reach))) {
      const power = Math.min(100, Math.max(25, Math.ceil(required / reach * 100))) / 100;
      best = { club: name, power, reach, fits };
    }
  }
  return best;
}
