import { describe, expect, it } from "vitest";
import { CURRENT_SAVE_SCHEMA_VERSION, normalizeLoadedSave } from "../../utils/save";
import { DEFAULT_COURSE, DEFAULT_WORLD } from "../models/defaults";
import { freezeOpeningContext, newOpeningDemo, openingShots } from "./openingDemo";
import {
  advanceTutorialProgress, canWatchClassicInvitation, claimTutorialPreviewReward,
  createTutorialProgress, keepClassicDesign, normalizeTutorialProgress, restartTutorialProgress,
  tutorialCanAdvance, tutorialStep, watchClassicInvitation, type TutorialProgress,
} from "./tutorial";

function invitation(allFairway = false) {
  const course = structuredClone(DEFAULT_COURSE);
  if (allFairway) course.tiles.fill("fairway");
  const tee = { x: 12, y: 12 };
  const green = { x: 30, y: 12 };
  for (let x = tee.x; x <= green.x; x++) course.tiles[tee.y * course.width + x] = "fairway";
  course.tiles[tee.y * course.width + tee.x] = "tee";
  for (let y = 11; y <= 13; y++) for (let x = 29; x <= 31; x++) course.tiles[y * course.width + x] = "green";
  course.holes[0] = { ...course.holes[0], tee, green, parMode: "MANUAL", parManual: 3 };
  const world = { ...structuredClone(DEFAULT_WORLD), runSeed: 2, experienceProfile: "classic" as const };
  const context = { course, world, onCourse: 0 };
  const invited = advanceTutorialProgress({ ...createTutorialProgress(course, world), stage: "invite-group" }, context);
  expect(invited.stage).toBe("observe-play");
  return { context, invited };
}

function finishVisit(progress: TutorialProgress): TutorialProgress {
  const evidence = progress.stage === "retest-play" ? progress.opening!.candidate : progress.receipts.preview.evidence;
  return { ...progress, opening: { ...progress.opening!, cursor: openingShots(evidence).length } };
}

describe("ZK-1584 Classic invitation", () => {
  it("watches the retained pair, restores mid-visit and returns from a real retest without a second grant", () => {
    const { context, invited } = invitation();
    const untouched = structuredClone(context);
    const baseline = invited.receipts.preview.evidence!;
    const watched = watchClassicInvitation(invited, context);
    expect(watched.receipts).toBe(invited.receipts);
    expect(watched.opening?.context).toEqual(freezeOpeningContext(baseline));
    expect(tutorialCanAdvance(watched, context)).toBe(false);
    expect(keepClassicDesign(watched, context.world)).toBe(watched);
    const saved = { ...watched, opening: { ...watched.opening!, cursor: 1 } };
    const loaded = normalizeLoadedSave({
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, savedAt: Date.now(), course: context.course, world: context.world, tutorial: saved,
    })!;
    expect(loaded.tutorial?.opening).toEqual(saved.opening);
    expect(loaded.tutorial?.receipts.preview.evidence).toEqual(baseline);
    const review = advanceTutorialProgress(finishVisit(loaded.tutorial!), context);
    expect(review.stage).toBe("review-reaction");
    const paid = claimTutorialPreviewReward(review, context.course, context.world);
    expect(paid.world.cash).toBe(context.world.cash + 750);
    expect(paid.world.onboardingRewards!.receipts).toHaveLength(1);
    expect(keepClassicDesign(paid.progress, context.world)).toBe(paid.progress);
    expect(keepClassicDesign(paid.progress, paid.world)).toMatchObject({ stage: "public-three", active: true });
    const edit = advanceTutorialProgress(paid.progress, { ...context, world: paid.world });
    expect(edit.stage).toBe("improve-hole");
    expect(keepClassicDesign(edit, paid.world).stage).toBe("public-three");
    expect(tutorialCanAdvance(edit, context)).toBe(false);
    const course = structuredClone(context.course);
    course.tiles[edit.opening!.targetCells[0]] = "fairway";
    const edited = { ...context, course, world: { ...paid.world, cash: paid.world.cash - 120 } };
    const editedBefore = structuredClone(edited);
    const retest = advanceTutorialProgress(edit, edited);
    expect(retest.stage).toBe("retest-play");
    const candidate = retest.opening!.candidate!;
    expect(candidate.runSeed).toBe(baseline.runSeed);
    expect(freezeOpeningContext(candidate).cohort).toEqual(watched.opening!.context!.cohort);
    expect(candidate.holeFingerprint).not.toBe(baseline.holeFingerprint);
    expect(retest.opening?.comparison?.terrainCost).toBe(120);
    const compare = advanceTutorialProgress(finishVisit(retest), edited);
    expect(tutorialStep(compare).actionLabelKey).toBe("opening.keepDesign");
    const handoff = advanceTutorialProgress(compare, edited);
    expect(handoff).toMatchObject({ active: true, stage: "public-three", receipts: paid.progress.receipts });
    expect(handoff.opening).toBeUndefined();
    expect(handoff.receipts.milestones).toEqual([]);
    expect(claimTutorialPreviewReward(review, course, paid.world).applied).toBe(false);
    expect(edited).toEqual(editedBefore);
    expect(context).toEqual(untouched);
  });

  it("allows a direct skip and a clear exit from an invitation without editable rough", () => {
    const { context, invited } = invitation(true);
    const skipped = advanceTutorialProgress(invited, context);
    expect(skipped.stage).toBe("review-reaction");
    expect(skipped.opening).toBeUndefined();
    const watched = watchClassicInvitation(invited, context);
    expect(watched.opening?.diagnosis?.kind).toBe("none");
    const review = advanceTutorialProgress(finishVisit(watched), context);
    for (const choice of [skipped, review]) {
      const paid = claimTutorialPreviewReward(choice, context.course, context.world);
      if (choice === review) expect(tutorialStep(paid.progress).actionLabelKey).toBe("opening.keepDesign");
      const handoff = advanceTutorialProgress(paid.progress, { ...context, world: paid.world });
      expect(handoff.stage).toBe("public-three");
      expect(handoff.opening).toBeUndefined();
      expect(handoff.receipts.preview.evidence).toEqual(invited.receipts.preview.evidence);
    }
  });

  it("leaves outdated, operator and non-Classic receipts on their own guide paths", () => {
    const { context, invited } = invitation();
    const fingerprint = invited.receipts.preview.evidence!.holeFingerprint;
    expect(canWatchClassicInvitation(invited, fingerprint)).toBe(true);
    for (const profile of ["relaxed", "simulation"] as const) {
      expect(canWatchClassicInvitation({ ...invited, profile }, fingerprint)).toBe(false);
    }
    const changed = { ...context, course: { ...context.course, name: "Different club" } };
    expect(watchClassicInvitation(invited, changed)).toBe(invited);
    const operator = normalizeTutorialProgress({ ...invited, opening: newOpeningDemo() })!;
    expect(operator.opening?.returnTo).toBeUndefined();
    expect(canWatchClassicInvitation(operator, fingerprint)).toBe(false);
    expect(normalizeTutorialProgress({ stepIndex: 6 })?.stage).toBe("invite-group");
    const restart = restartTutorialProgress(watchClassicInvitation(invited, context), context.course, context.world);
    expect(restart.opening).toBeUndefined();
    expect(restart.receipts).toBe(invited.receipts);
  });
});
