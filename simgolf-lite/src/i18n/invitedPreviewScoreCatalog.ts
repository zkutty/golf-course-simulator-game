import { registerMessages } from "./core";

export const invitedPreviewScoreEn = {
  "opening.classic.invitation": "{first} and {second} are ready to play your hole. Watch their shots or go straight to their scores.",
  "opening.classic.watch": "Watch",
  "opening.classic.skip": "Skip to reactions",
  "opening.classic.reward": "Your pennant earns $750 and +1 reputation once. Try a fairway edit with the same pair, or keep the hole and build toward three.",
  "opening.classic.noEdit": "Your pennant earns $750 and +1 reputation once. There’s no suitable patch of rough to widen. Keep this hole and build toward three.",
  "invitedPreview.score.title": "Invited scorecard",
  "invitedPreview.score.result": "{name} · {strokes} on par {par}",
  "invitedPreview.score.details": "Details",
  "invitedPreview.score.detailControl": "Score details for {name} (golfer {number})",
  "invitedPreview.score.swingCount": "{count, plural, one {# swing} other {# swings}}",
  "invitedPreview.score.penaltyCount": "{count, plural, one {# penalty stroke} other {# penalty strokes}}",
  "invitedPreview.score.puttCount": "{count, plural, one {# automatic putt} other {# automatic putts}}",
  "invitedPreview.score.puttMade": "Putt {number} · {feet} ft · holed",
  "invitedPreview.score.puttMiss": "Putt {number} · {feet} ft · {left} ft left",
  "invitedPreview.score.pickup": "Picked up after the last recorded putt",
  "invitedPreview.score.sharedReaction": "Both golfers said “{thought}”",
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
