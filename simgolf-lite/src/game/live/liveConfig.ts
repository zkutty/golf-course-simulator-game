// Tuning constants for the real-time "living course" simulation layer.
// All durations are in GAME-MINUTES; the clock converts real seconds into
// game-minutes based on the selected speed.

export type SpeedName = "paused" | "1x" | "2x" | "4x";

export const LIVE = {
  // How many game-minutes elapse per real second at each speed.
  speed: {
    paused: 0,
    "1x": 2.8,
    "2x": 5.6,
    "4x": 11.2,
  } as Record<SpeedName, number>,

  // Wall time only. The relaxed clubhouse runs at 7 simulation ticks/s.
  // At 0.15 game minutes per tile, a walker covers 2⅓ tiles per second.
  relaxedMinuteRate: .35,

  day: {
    openMinute: 0, // 0 == 6:00 AM (display offset applied in UI)
    displayStartHour: 6, // 6 AM
    closeMinute: 840, // 14 hours of daylight -> 8:00 PM
    lastArrivalMinute: 600, // no new golfers after this
    firstArrivalMinute: 20,
    // Minimum game-minutes between successive tee-offs, so arriving golfers
    // queue at the first tee instead of all starting at once (ZKU-110).
    teeGapMinutes: 7,
  },

  // Entry/exit is a point on the left edge of the course where golfers walk in.
  entry: { xFrac: 0.02, yFrac: 0.5 },

  // Segment pacing (game-minutes).
  pace: {
    swingPause: 0.4,
    // Rebalance address and release within a bounded extra stroke budget.
    // At 1x a long drive has 370 ms of windup and 291 ms of release;
    // shorter strokes pay proportionally less. Walking is never compressed.
    fullSwingExtraMax: 0.45,
    fullSwingWindupFraction: 0.56,
    flightPerTile: 0.05,
    flightMin: 0.3,
    flightMax: 1.0,
    walkPerTile: 0.15,
    interHoleWalkCap: 6,
    puttPause: 0.3,
    pickup: 1.12, // 400 ms at normal speed, shared with the next player’s wait.
    puttFlight: 0.2,
    puttWalk: 0.2,
    recoverySearchPause: 2.5,
  },

  scoring: {
    basePutts: 2,
    puttVarianceScratch: 0.15, // chance of a 1-putt / 3-putt swing
    puttVarianceBogey: 0.35,
  },

  // Golfers actually simulated & drawn per day. Derived from the blended demand
  // index, then clamped into a watchable range (you see every golfer on-course).
  volume: {
    minGolfers: 3,
    maxGolfers: 42,
    // Demand index treated as a "full house" — days at or above this fill the
    // course to maxGolfers. The blended index tops out around 1.2.
    demandFullHouse: 1.0,
  },

  mood: {
    start: 0.7, // neutral-happy on arrival
    perStrokeOverPar: -0.06, // each stroke over par nudges mood down
    perStrokeUnderPar: 0.05,
    conditionWeight: 0.25, // course condition contribution
    min: 0,
    max: 1,
  },

  // Thresholds that turn a finished golfer's mood into a discrete reaction,
  // aggregated into reputation (ZKU-116).
  reactions: {
    promoterMood: 0.8, // at/above this they'd recommend the course
    detractorMood: 0.45, // at/below this they leave disappointed
    returnMood: 0.55, // at/above this (after a patience nudge) they'd return
    returnPatienceNudge: 0.1, // patient golfers forgive a so-so round
  },
} as const;
