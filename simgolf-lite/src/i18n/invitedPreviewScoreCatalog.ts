import { registerMessages } from "./core";

export const invitedPreviewScoreEn = {
  "invitedPreview.score.title": "Invited scorecard",
  "invitedPreview.score.result": "{name} · {strokes} on par {par}",
  "invitedPreview.score.details": "Details",
  "invitedPreview.score.detailControl": "Score details for {name} (golfer {number})",
  "invitedPreview.score.swingCount": "{count, plural, one {# swing} other {# swings}}",
  "invitedPreview.score.penaltyCount": "{count, plural, one {# penalty stroke} other {# penalty strokes}}",
  "invitedPreview.score.puttCount": "{count, plural, one {# automatic putt} other {# automatic putts}}",
  "invitedPreview.score.reaction": "“{thought}”",
  "invitedPreview.score.swing": "Swing {number} · {club}",
  "invitedPreview.score.nextLie": "Next lie on {terrain}",
  "invitedPreview.score.holed": "Holed on the final swing",
  "invitedPreview.score.automatic-putts": "Holed with automatic putting",
  "invitedPreview.score.attempt-limit": "Attempt limit reached",
  "invitedPreview.score.finishUnavailable": "Finish status unavailable.",
  "invitedPreview.score.puttsUnavailable": "Automatic putt count unavailable.",
  "invitedPreview.score.incomplete": "Some score details unavailable",
  "invitedPreview.score.shortfall": "{count, plural, one {# stroke has no retained explanation.} other {# strokes have no retained explanation.}}",
  "invitedPreview.score.excess": "Retained strokes exceed the recorded total by {count}.",
  "invitedPreview.score.noSwings": "No swing records available.",
} as const;

export function registerInvitedPreviewScoreCatalog(): void {
  registerMessages(invitedPreviewScoreEn);
}
