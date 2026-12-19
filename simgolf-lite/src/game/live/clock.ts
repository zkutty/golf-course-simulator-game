import { LIVE, type SpeedName } from "./liveConfig";

export const FIXED_GAME_STEP_MINUTES = 0.05;
// Training lasts 45 minutes plus five minutes per facility tier (maximum five).
export const MAX_TRAINING_STEPS = 70 / FIXED_GAME_STEP_MINUTES;

export interface TrainingTimeRemainder {
  completedWeek: number;
  remainingSteps: number;
  resumeSpeed: SpeedName;
  settlementId: string;
}

export interface ClockAdvance {
  steps: number;
  remainderMinutes: number;
}

/** Convert wall time into deterministic, fixed-size simulation steps. */
export function consumeClock(
  realMs: number,
  speed: SpeedName,
  remainderMinutes = 0,
  minuteRate = LIVE.speed["1x"],
): ClockAdvance {
  if (!Number.isFinite(realMs) || realMs <= 0 || speed === "paused") {
    return { steps: 0, remainderMinutes };
  }
  const available = remainderMinutes + (realMs / 1000) * LIVE.speed[speed] * (minuteRate / LIVE.speed["1x"]);
  const steps = Math.floor((available + 1e-9) / FIXED_GAME_STEP_MINUTES);
  return {
    steps,
    remainderMinutes: Math.max(0, available - steps * FIXED_GAME_STEP_MINUTES),
  };
}
