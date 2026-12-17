import { registerMessages } from "./core";

export const firstFairwayReportEn = {
  "edit.near": "Edited near Hole {holes}",
  "edit.shared": "Near holes {holes}",
  "edit.away": "Landscape edit",
  "edit.cost": "{count} tiles changed · {cost} spent",
  "edit.credit": "{count} tiles changed · {cost} returned",
  "edit.inspect": "Inspect Hole {hole}",
  "edit.compare": "Compare",
  "edit.test": "Private test · same pair, same tee",
  "edit.result": "{golfer} · {before} → {after} strokes · mood {from}% → {to}%",
  "edit.noTest": "Both versions need a playable hole for a fair test.",
  "weekClose.reviewHole": "Investigate hole {hole}",
  "weekClose.holeObservation": "{frustrated} of {visits} recorded public visits to hole {hole} ended in a frustrated or unfair rating.",
  "weekClose.watchGroup": "Watch the next group",
  "weekClose.insufficientHoleEvidence": "This week’s feedback doesn’t point to a particular hole.",
  "firstFairway.frontNine": "Your front nine is ready",
  "firstFairway.watchGroup": "Watch a group",
  "firstFairway.dismissMilestone": "Dismiss milestone",
} as const;

export function registerFirstFairwayReportCatalog(): void {
  registerMessages(firstFairwayReportEn);
}
