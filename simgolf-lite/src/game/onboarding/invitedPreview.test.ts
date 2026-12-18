import archivedPreviews from "./legacyInvitedPreviews.json";
import { describe, expect, it } from "vitest";
import { hashCanonicalValue } from "../../utils/canonical";
import { createNewGame } from "../gen/newGame";
import type { Course, Terrain } from "../models/types";
import {
  applyInvitedPreviewReward,
  canonicalInvitedPreviewEvidenceId,
  createInvitedPreviewEvidence,
  grantInvitedPreviewReward,
  normalizeOnboardingReceipts,
  normalizeInvitedPreviewEvidence,
  publicThreeHoleOperationUnlocked,
  reconcilePublicMilestones,
  type OnboardingReceipts,
} from "./invitedPreview";
import { openingPlaybackFrame, openingShots, openingStrokeTiming } from "./openingDemo";
import { sampleRetainedShotMotion } from "../rules/shotMotion";
import { invitedPreviewScoreBreakdown } from "./invitedPreviewScore";

function oneHoleCourse(): ReturnType<typeof createNewGame> {
  const game = createNewGame({ mode: "sandbox", courseName: "Preview Links", seed: 686, theme: "parkland", experienceProfile: "relaxed", economicPressure: "friendly" });
  const course = game.course;
  const tiles = course.tiles.slice();
  const tee = { x: 12, y: 12 };
  const green = { x: 30, y: 12 };
  const width = course.width;
  for (let x = tee.x; x <= green.x; x++) tiles[tee.y * width + x] = "fairway";
  tiles[tee.y * width + tee.x] = "tee";
  for (let y = green.y - 1; y <= green.y + 1; y++) for (let x = green.x - 1; x <= green.x + 1; x++) tiles[y * width + x] = "green";
  // This synthetic test hole sits in Northwest Meadow, outside the starter parcel.
  const estate = course.estate!;
  game.course = { ...course, estate: { ...estate, ownedParcelIds: [...estate.ownedParcelIds, "parcel-1"] }, tiles, holes: [{ ...course.holes[0], id: "preview-hole", tee, green, parMode: "MANUAL", parManual: 3 }] };
  return game;
}

function copy<T>(value: T): T { return structuredClone(value); }

describe("invited first-hole preview authority", () => {
  it("reuses shot and reaction evidence without mutating public state", () => {
    const game = oneHoleCourse();
    const beforeCourse = copy(game.course);
    const beforeWorld = copy(game.world);
    const first = createInvitedPreviewEvidence(game.course, game.world);
    const second = createInvitedPreviewEvidence(game.course, game.world);

    expect(first).toEqual(second);
    expect(first?.group).toHaveLength(2);
    expect(first?.group.every((golfer) => golfer.shots.length > 0 && golfer.thought.length > 0)).toBe(true);
    expect(game.course).toEqual(beforeCourse);
    expect(game.world).toEqual(beforeWorld);
    expect(game.world.week).toBe(beforeWorld.week);
    expect(game.world.tournaments).toEqual(beforeWorld.tournaments);
    expect(game.world.objectives).toEqual(beforeWorld.objectives);
  });

  it("keeps the pre-breakdown receipt, RNG-derived outcomes and reward byte-compatible", () => {
    const { course, world } = oneHoleCourse();
    const evidence = createInvitedPreviewEvidence(course, world, false)!;
    const legacy = { ...evidence, group: evidence.group.map(({ scoreEvidence: _scoreEvidence, ...golfer }) => golfer) };

    // Replayed with the fixture parcel owned on 441cba17, before admission changed.
    expect(evidence.id).toBe("invited-preview:686:5f1f1389");
    expect(hashCanonicalValue(legacy)).toBe("4697f8f9");
    expect(hashCanonicalValue(world)).toBe("3b3056bb");
    expect(normalizeInvitedPreviewEvidence(copy(evidence))).toEqual(evidence);
    expect(normalizeInvitedPreviewEvidence(copy(legacy))).toEqual(legacy);

    const current = applyInvitedPreviewReward(world, { status: "observed", evidence, rewardReceipt: null }, course);
    const restored = applyInvitedPreviewReward(world, { status: "observed", evidence: legacy, rewardReceipt: null }, course);
    expect(current.applied).toBe(true);
    expect(restored.applied).toBe(true);
    expect(hashCanonicalValue(current.preview.rewardReceipt)).toBe("845af075");
    expect(restored.preview.rewardReceipt).toEqual(current.preview.rewardReceipt);
    expect(restored.world).toEqual(current.world);
    expect(world.cash).toBe(200_000);
    expect(current.world.cash).toBe(200_750);
  });

  // Captured on 441cba17 with the original unowned endpoints. Keep the
  // records readable without admitting a new invalid round to recreate them.
  it("preserves historical preview and receipt bytes without issuing a new reward on unowned land", () => {
    const { course, world } = oneHoleCourse();
    const estate = course.estate!;
    const unowned = { ...course, estate: { ...estate, ownedParcelIds: [estate.starterParcelId] } };
    const evidence = normalizeInvitedPreviewEvidence(archivedPreviews[0])!;
    expect(evidence.id).toBe("invited-preview:686:1ee701bf");
    const legacy = { ...evidence, group: evidence.group.map(({ scoreEvidence: _scoreEvidence, ...golfer }) => golfer) };
    expect(hashCanonicalValue(legacy)).toBe("1e786751");
    expect(normalizeInvitedPreviewEvidence(legacy)).toEqual(legacy);
    const preview = { status: "observed" as const, evidence, rewardReceipt: null };
    expect(hashCanonicalValue(grantInvitedPreviewReward(preview).rewardReceipt)).toBe("0d0931ff");
    expect(createInvitedPreviewEvidence(unowned, world, false)).toBeNull();
    expect(applyInvitedPreviewReward(world, preview, unowned).applied).toBe(false);
  });

  it.each([
    { seed: 2, id: "invited-preview:2:ea4fc7a7", scores: [16, 5], swingCount: 8, penalties: 8, putts: 0, finish: "attempt-limit" },
    { seed: 5, id: "invited-preview:5:d06161c9", scores: [5, 3], swingCount: 2, penalties: 2, putts: 1, finish: "automatic-putts" },
  ])("balances a par 3 with recorded swings, penalties and automatic putts (seed $seed)", (fixture) => {
    // Seed 2 reproduces the shape of the video report on available terrain data:
    // a high score follows fairway leaves, then the attempt cap ends the hole.
    const evidence = normalizeInvitedPreviewEvidence(archivedPreviews.find(item => item.runSeed === fixture.seed))!;
    expect(evidence.id).toBe(fixture.id);
    expect(evidence.group.map(({ strokes }) => strokes)).toEqual(fixture.scores);
    expect(evidence.group.map(({ par }) => par)).toEqual([3, 3]);
    const breakdowns = evidence.group.map(invitedPreviewScoreBreakdown);
    expect(breakdowns[0]).toMatchObject({
      swingCount: fixture.swingCount,
      penaltyStrokes: fixture.penalties,
      automaticPutts: fixture.putts,
      finish: fixture.finish,
    });
    for (const breakdown of breakdowns) {
      expect(breakdown.complete).toBe(true);
      expect(breakdown.unexplainedStrokes).toBe(0);
      expect(breakdown.rows.reduce((sum, row) => sum + row.accountedStrokes, 0)).toBe(breakdown.recordedTotal);
      expect(breakdown.swingCount + breakdown.penaltyStrokes + breakdown.automaticPutts!).toBe(breakdown.recordedTotal);
    }
    const [first] = breakdowns[0].rows;
    expect(first.nextLie.terrain).toBe("fairway");
    expect(first.nextLie.position).toEqual(evidence.group[0].shots[0].rest);
    expect(first.physicalRest).not.toBeNull();
    expect(first.physicalRest).toEqual(evidence.group[0].scoreEvidence!.swings[0].physicalRest);
  });

  it("keeps historical and inconsistent evidence explicit even when totals happen to add up", () => {
    const evidence = normalizeInvitedPreviewEvidence(archivedPreviews[0])!;
    const [current, other] = evidence.group;
    const { scoreEvidence: _scoreEvidence, ...legacy } = current;
    const breakdown = invitedPreviewScoreBreakdown(legacy);
    expect(breakdown).toMatchObject({ complete: false, automaticPutts: null, finish: null, unexplainedStrokes: 2, recordedTotal: 8 });
    expect(breakdown.rows.every((row) => row.physicalRest === null && row.automaticPutts === null)).toBe(true);
    expect(invitedPreviewScoreBreakdown({ ...legacy, strokes: 6 })).toMatchObject({ complete: false, unexplainedStrokes: 0 });
    expect(invitedPreviewScoreBreakdown({ ...current, strokes: 7 })).toMatchObject({ complete: false, unexplainedStrokes: -1 });

    const scoreEvidence = current.scoreEvidence!;
    const physicalRest = { x: 0, y: 0 };
    const relief = invitedPreviewScoreBreakdown({
      ...current,
      scoreEvidence: { ...scoreEvidence, swings: [{ ...scoreEvidence.swings[0], physicalRest }, ...scoreEvidence.swings.slice(1)] },
    }).rows[0];
    expect(relief.physicalRest).toEqual(physicalRest);
    expect(relief.nextLie.position).toEqual(current.shots[0].rest);
    expect(relief.physicalRest).not.toEqual(relief.nextLie.position);

    const malformed = { ...evidence, group: [{ ...current, scoreEvidence: { version: 1, finish: "holed", swings: [] } }, other] };
    const restored = normalizeInvitedPreviewEvidence(malformed)!;
    expect(restored.group[0]).toEqual(legacy);
    expect(restored.group[1]).toEqual(other);
  });

  it("binds the canonical identity to the selected-hole surface geometry", () => {
    const game = oneHoleCourse();
    const original = createInvitedPreviewEvidence(game.course, game.world)!;
    const tiles = game.course.tiles.slice();
    tiles[12 * game.course.width + 20] = "rough";
    const changed = createInvitedPreviewEvidence({ ...game.course, tiles }, game.world)!;

    expect(changed.holeFingerprint).not.toBe(original.holeFingerprint);
    expect(changed.id).not.toBe(original.id);
  });

  it("canonicalizes deterministic building defaults without dropping building authority", () => {
    const game = oneHoleCourse();
    game.course.buildings = [{ type: "clubhouse", x: 7, y: 9 }];
    const beforeNormalization = createInvitedPreviewEvidence(game.course, game.world)!;
    const normalized = createInvitedPreviewEvidence({
      ...game.course,
      buildings: [{ id: "building-clubhouse-7-9", type: "clubhouse", x: 7, y: 9 }],
    }, game.world)!;
    const moved = createInvitedPreviewEvidence({
      ...game.course,
      buildings: [{ id: "building-clubhouse-8-9", type: "clubhouse", x: 8, y: 9 }],
    }, game.world)!;

    expect(normalized.id).toBe(beforeNormalization.id);
    expect(moved.id).not.toBe(beforeNormalization.id);
  });

  it("grants one deterministic receipt across retry and rerun", () => {
    const game = oneHoleCourse();
    const evidence = createInvitedPreviewEvidence(game.course, game.world)!;
    const initial = { status: "observed", evidence, rewardReceipt: null } as const;
    const rewarded = grantInvitedPreviewReward(initial);
    expect(grantInvitedPreviewReward(rewarded)).toBe(rewarded);
    expect(rewarded.rewardReceipt).toEqual({ id: "founders-preview-pennant", previewId: evidence.id, cash: 750, reputation: 1 });
  });

  it("applies the bounded world benefit atomically and exactly once", () => {
    const game = oneHoleCourse();
    const evidence = createInvitedPreviewEvidence(game.course, game.world)!;
    const initial = { status: "observed", evidence, rewardReceipt: null } as const;
    const before = copy(game.world);
    const first = applyInvitedPreviewReward(game.world, initial, game.course);
    expect(first.applied).toBe(true);
    expect(first.world.cash).toBe(before.cash + 750);
    expect(first.world.reputation).toBe(before.reputation + 1);
    expect(first.world.objectives).toEqual(before.objectives);
    expect(first.world.tournaments).toEqual(before.tournaments);
    expect(first.world.week).toBe(before.week);
    const second = applyInvitedPreviewReward(first.world, initial, game.course);
    expect(second.applied).toBe(false);
    expect(second.world).toBe(first.world);
    expect(second.preview.rewardReceipt).toEqual(first.preview.rewardReceipt);
    const rerunBody = { ...evidence, holeFingerprint: "deadbeef" };
    const { id: _oldId, ...rerunWithoutId } = rerunBody;
    const rerunEvidence = { ...rerunWithoutId, id: canonicalInvitedPreviewEvidenceId(rerunWithoutId) };
    const rerun = applyInvitedPreviewReward(first.world, { status: "observed", evidence: rerunEvidence, rewardReceipt: null }, game.course);
    expect(rerun.applied).toBe(false);
    expect(rerun.world).toBe(first.world);
  });

  it("rejects a self-consistent forged digest at the live claim boundary", () => {
    const game = oneHoleCourse();
    const evidence = createInvitedPreviewEvidence(game.course, game.world)!;
    const { id: _id, ...forgedBody } = { ...evidence, group: evidence.group.map((golfer, index) => index === 0 ? { ...golfer, satisfaction: 100 } : golfer) };
    const forged = { ...forgedBody, id: canonicalInvitedPreviewEvidenceId(forgedBody) };
    expect(normalizeInvitedPreviewEvidence(forged)).toEqual(forged);
    const result = applyInvitedPreviewReward(game.world, { status: "observed", evidence: forged, rewardReceipt: null }, game.course);
    expect(result).toEqual({ world: game.world, preview: { status: "observed", evidence: forged, rewardReceipt: null }, applied: false });
  });

  it("unlocks public operation only after reward and receipts 3/6/9 once", () => {
    const game = oneHoleCourse();
    const evidence = createInvitedPreviewEvidence(game.course, game.world)!;
    let receipts: OnboardingReceipts = {
      preview: grantInvitedPreviewReward({ status: "observed", evidence, rewardReceipt: null }),
      milestones: [],
    };
    expect(publicThreeHoleOperationUnlocked(game.world)).toBe(false);
    const grantedWorld = applyInvitedPreviewReward(game.world, receipts.preview, game.course).world;
    expect(publicThreeHoleOperationUnlocked(grantedWorld)).toBe(true);
    const source = game.course.holes[0];
    const holes = Array.from({ length: 9 }, (_, index) => ({ ...source, id: `hole-${index + 1}` }));
    for (const count of [1, 3, 3, 6, 9, 9]) {
      const course: Course = { ...game.course, holes: holes.slice(0, count) };
      receipts = reconcilePublicMilestones(receipts, course);
    }
    expect(receipts.milestones.map((receipt) => receipt.holes)).toEqual([3, 6, 9]);
    expect(new Set(receipts.milestones.map((receipt) => receipt.id)).size).toBe(3);
  });

  it("rejects a reward and milestones whose preview ID does not match the evidence", () => {
    const game = oneHoleCourse();
    const evidence = createInvitedPreviewEvidence(game.course, game.world)!;
    const forgedPreviewId = `${evidence.id}:forged`;
    const receipts = normalizeOnboardingReceipts({
      preview: {
        evidence,
        rewardReceipt: { id: "founders-preview-pennant", previewId: forgedPreviewId, cash: 750, reputation: 1 },
      },
      milestones: [
        { id: `public-operation:${forgedPreviewId}:3`, holes: 3, previewId: forgedPreviewId },
        { id: `public-operation:${evidence.id}:6`, holes: 6, previewId: forgedPreviewId },
      ],
    });

    expect(receipts.preview).toMatchObject({ status: "observed", evidence, rewardReceipt: null });
    expect(receipts.milestones).toEqual([]);
    expect(publicThreeHoleOperationUnlocked(game.world)).toBe(false);
    expect(reconcilePublicMilestones(receipts, game.course)).toBe(receipts);
  });

  it("does not create evidence for an invalid hole", () => {
    const game = oneHoleCourse();
    const invalid: Course = { ...game.course, tiles: game.course.tiles.map(() => "water" as Terrain) };
    expect(createInvitedPreviewEvidence(invalid, game.world)).toBeNull();
  });
});

describe("recorded Watch motion", () => {
  it("retains the committed track on reload, including the last fractional step, without changing the receipt", () => {
    const { course, world } = oneHoleCourse();
    const evidence = createInvitedPreviewEvidence(course, world)!;
    const loaded = normalizeInvitedPreviewEvidence(JSON.parse(JSON.stringify(evidence)))!;
    expect(loaded).toEqual(evidence);
    const shots = openingShots(loaded);
    expect(shots.length).toBeGreaterThan(1);
    for (const [index, { shot }] of shots.entries()) {
      const track = shot.motion!;
      expect(track.identity.shotId).toBe(shot.id);
      const { readMs, strokeMs, totalMs } = openingStrokeTiming(shots, index);
      for (const t of [0, .3, .75, .85, 1]) {
        const frame = openingPlaybackFrame(loaded, index, (readMs + (.16 + .70 * t) * strokeMs) / totalMs)!;
        const actual = sampleRetainedShotMotion(track, t)!;
        expect(frame.pose?.profileSource).toBe("retained");
        expect(frame.ball?.x).toBeCloseTo(actual.point.x, 5);
        expect(frame.ball?.y).toBeCloseTo(actual.point.y, 5);
        expect(frame.partner?.golferId).not.toBe(frame.golferId);
        if (t < 1) expect(frame.resultReaction).toBeUndefined();
      }
      const end = openingPlaybackFrame(loaded, index, 1)!;
      expect(end.ball).toEqual(track.physicalRest.point);
      if (end.pair) expect(end.pair.end.map(player => player.golferId)).toEqual(loaded.group.map(g => g.id));
      else if (end.walkAim) expect(end.walkTo).toEqual(shots[index + 1].shot.from);
      else if (end.walkTo) expect(end.walkTo).toEqual(shot.rest);
      if (end.partner) expect(end.partner.finished).toBe(!shots.slice(index + 1).some((next) => next.golferId !== end.golferId));
    }
  });

  it("drops bad or mismatched optional motion without losing a single score row or rerolling", () => {
    const { course, world } = oneHoleCourse();
    const evidence = createInvitedPreviewEvidence(course, world)!;
    const golfer = evidence.group[0];
    for (const mismatch of ["ground", "id", "hole"]) {
      const altered = copy(evidence);
      const track = altered.group[0].scoreEvidence!.swings[0].motion!;
      if (mismatch === "ground") track.groundPath[0].time = -1;
      else if (mismatch === "hole") track.identity.holeId = "elsewhere";
      else track.identity.shotId = "other";
      const loaded = normalizeInvitedPreviewEvidence(altered)!;
      expect(loaded.id).toBe(evidence.id);
      expect(invitedPreviewScoreBreakdown(loaded.group[0])).toEqual(invitedPreviewScoreBreakdown(golfer));
      expect(openingPlaybackFrame(loaded, 0, .35)!.pose?.profileSource).toBe("legacy-standard");
    }
  });
});
