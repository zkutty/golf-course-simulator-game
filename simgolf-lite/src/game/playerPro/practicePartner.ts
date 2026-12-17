import { hashCanonicalValue } from "../../utils/canonical";
import type { PlayerPlayableRound, PlayerProSkills, PlayerShotTrace } from "../models/playerProTypes";
import { freezeProfileCalibration } from "../rules/profileCalibration";

// A regular plays the same frozen hole. Only completed traces are stored. The
// shared presentation slot holds the in-flight swing, never a future score.
const SHOT_LIMIT = 12;

export function partnerCard(shots: PlayerShotTrace[]) {
  let putts = 0, penalties = 0;
  for (const shot of shots) {
    putts += shot.greenPutting?.putts ?? 0;
    penalties += shot.penaltyStrokes;
  }
  const last = shots.at(-1);
  const putt = last?.greenPutting?.strokes?.at(-1);
  const holed = last?.holed || putt?.events.at(-1)?.kind === "hole_out";
  return {
    strokes: shots.length + putts, penalties, putts, holed,
    total: shots.length + putts + penalties,
    ball: putt?.physicalRest.point ?? last?.rest,
    lie: holed ? "cup" : putt?.groundRestTerrain ?? last?.lieAfter ?? "tee",
  };
}

function partnerSeed(round: PlayerPlayableRound) {
  return parseInt(hashCanonicalValue(["practice", round.id, round.opponent!.id, round.rngSeed]), 16);
}

export function validPracticePartner(round: PlayerPlayableRound, validTrace: (trace: PlayerShotTrace) => boolean) {
  const partner = round.practicePartner;
  const partnerPending = round.phase === "flight" && round.pendingShot?.id.startsWith("partner-shot-") === true;
  if (partner === undefined) return !partnerPending;
  const rival = round.opponent;
  if (!partner || partner.version !== 1 || round.kind !== "exhibition" || !round.id.startsWith("practice-")
    || round.course.holes.length !== 1 || !round.course.holes[0]?.tee || !round.scorecard[0]
    || round.shots.some(shot => shot.id.startsWith("partner-shot-"))
    || !rival || typeof rival.id !== "string" || !rival.id
    || typeof rival.name !== "string" || !Number.isFinite(rival.skill) || rival.skill < 0 || rival.skill > 1
    || rival.wager !== 0 || !Array.isArray(partner.shots) || partner.shots.length > SHOT_LIMIT
    || !["waiting", "playing", "holed", "picked_up"].includes(partner.status)) return false;
  const playing = partner.status === "playing";
  if (playing !== partnerPending) return false;
  if (playing && (!round.shots.length || partner.shots.length >= SHOT_LIMIT)) return false;
  if (partner.status === "waiting" && (partner.shots.length !== round.shots.length
    || round.scorecard[0].complete || partner.shots.length === SHOT_LIMIT)) return false;
  const hole = round.course.holes[0];
  const seed = partnerSeed(round);
  const traces = playing ? [...partner.shots, round.pendingShot!] : partner.shots;
  let from = hole.tee;
  for (const [index, shot] of traces.entries()) {
    if (!validTrace(shot) || !shot.sharedOutcome?.motion || shot.holeId !== hole.id
      || shot.shotNumber !== index + 1 || shot.seed !== seed + index * 104729
      || shot.id !== `partner-shot-${hole.id}-${index + 1}`
      || shot.from.x !== from.x || shot.from.y !== from.y
      || (shot.greenPutting && !shot.greenPutting.strokes)
      || ((shot.greenPutting || shot.holed) && index < traces.length - 1)) return false;
    from = shot.rest;
  }
  if (partner.shots.at(-1)?.greenPutting?.fallback && partner.status !== "picked_up") return false;
  return (partner.status === "holed") === partnerCard(partner.shots).holed;
}

type PlayTurn = (round: PlayerPlayableRound, skills: PlayerProSkills) => PlayerPlayableRound;

/** Alternate complete swings, including their automatic putts. Once the human
 * finishes, keep playing the regular's own ball to the cup or a pickup. */
export function nextPracticeTurn(round: PlayerPlayableRound, play: PlayTurn): PlayerPlayableRound {
  const partner = round.practicePartner;
  if (!partner || !round.opponent || partner.status === "holed" || partner.status === "picked_up") return round;
  const returning = partner.status === "playing";
  const shots = returning ? [...partner.shots, round.pendingShot!] : partner.shots;
  const card = partnerCard(shots);
  const next: PlayerPlayableRound = returning ? {
    ...round, phase: round.scorecard[0].complete ? "hole_complete" : "awaiting_shot",
    pendingShot: null, shotPresentation: undefined,
  } : round;
  const stop = (status: "holed" | "picked_up" | "waiting"): PlayerPlayableRound =>
    ({ ...next, practicePartner: { version: 1, shots, status } });
  if (card.holed) return stop("holed");
  if (shots.length >= SHOT_LIMIT || shots.at(-1)?.greenPutting?.fallback) return stop("picked_up");
  if (returning && next.phase !== "hole_complete") return stop("waiting");

  const skill = Math.round(round.opponent.skill * 100);
  const skills = { power: skill, driving: skill, irons: skill, shortGame: skill, putting: skill, recovery: skill };
  const turn = play({
    ...next, phase: "awaiting_shot", opponent: undefined, practicePartner: undefined,
    course: { ...next.course, distanceProfile: freezeProfileCalibration(skills) },
    handedness: "right", performanceLoadout: undefined, confidenceSnapshot: undefined,
    rngSeed: partnerSeed(round), rngCursor: shots.length,
    ball: card.ball ?? round.course.holes[0].tee, lie: card.lie,
    scorecard: [{ ...round.scorecard[0], strokes: card.strokes, penalties: card.penalties, complete: false }],
    shots, strokes: card.strokes, penalties: card.penalties,
  }, skills);
  if (!turn.pendingShot) return stop("picked_up");
  return {
    ...next, phase: "flight", pendingShot: turn.pendingShot, shotPresentation: turn.shotPresentation,
    practicePartner: { version: 1, shots, status: "playing" },
  };
}
