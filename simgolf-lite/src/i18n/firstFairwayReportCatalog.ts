import { registerMessages } from "./core";

export const firstFairwayReportEn = {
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
