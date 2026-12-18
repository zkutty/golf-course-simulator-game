import { describe, expect, it } from "vitest";
import { applyAction } from "../../core/reducer";
import { DEFAULT_STATE } from "../gameState";
import { createNewGame } from "../gen/newGame";
import { courseCanReceiveLiveArrivals, createLiveState } from "../live/simulation";
import { restoreLiveSimulation, snapshotLiveSimulation } from "../live/persistence";
import { scoreCourseHoles } from "../sim/holes";
import { applyInvitedPreviewReward, createInvitedPreviewEvidence, validHoleCount } from "./invitedPreview";
import { localHoleEligibility } from "./localHole";
import { advanceLocalPractice, closeLocalPractice, localPracticeView, reconcileLocalPractice, startLocalPractice, type LocalPractice } from "./localPractice";
import { openingShots } from "./openingDemo";

function recordedCourse(seed = 495782, x = 96, y = 56) {
  const game = createNewGame({ mode: "sandbox", theme: "parkland", starterWoodland: true, woodlandVersion: 2, seed,
    courseName: "Comparison", experienceProfile: "classic", economicPressure: "balanced" });
  return applyAction({ ...DEFAULT_STATE, ...game }, { type: "PLACE_HOLE", holeIndex: 0, tee: { x, y }, green: { x: x + 19, y } });
}

function flatCourse() {
  const state = structuredClone(DEFAULT_STATE);
  const { course } = state;
  course.tiles.fill("rough");
  course.elevations.fill(0);
  course.obstacles = [];
  course.buildings = [];
  const first = applyAction(state, { type: "PLACE_HOLE", holeIndex: 0, tee: { x: 12, y: 12 }, green: { x: 31, y: 12 } });
  return applyAction(first, { type: "PLACE_HOLE", holeIndex: 1, tee: { x: 12, y: 18 }, green: { x: 31, y: 18 } });
}

function finishPair(session: LocalPractice, game: ReturnType<typeof flatCourse>) {
  const before = session.visits;
  for (let i = 0; session.visits === before && i < 1500; i++) advanceLocalPractice(session, game.course, game.world, 100, 2);
  expect(session.visits).toBe(before + 1);
}

describe("selected local practice", () => {
  it.each([[495782, 96, 56], [424242, 97, 60], [12345, 90, 78], [20261216, 96, 57]])(
    "admits the bare 190-yard Parkland route at seed %i without public credit", (seed, x, y) => {
      const { course, world } = recordedCourse(seed, x, y);
      expect(course.tiles).not.toContain("fairway");
      expect(scoreCourseHoles(course).holes[0]).toMatchObject({ isValid: false, corridor: { rough: 7, samples: 9 } });
      expect(localHoleEligibility(course, 0)).toEqual({ canOpen: true, blockers: [], advice: ["Mostly rough on main line"], par: 3 });
      expect(validHoleCount(course)).toBe(0);
      expect(courseCanReceiveLiveArrivals(course, { tutorialThreeHolePreview: true })).toBe(false);
      const pair = startLocalPractice(course, world, 0)!.pair!;
      expect(pair.evidence.group).toHaveLength(2);
      expect(pair.outcomes.every(rows => rows.length > 0 && rows[0].sharedOutcome?.motion)).toBe(true);
      const invitation = createInvitedPreviewEvidence(course, world, true, 0)!;
      expect(invitation.holeIndex).toBe(0);
      expect(applyInvitedPreviewReward(world, { status: "observed", evidence: pair.evidence, rewardReceipt: null }, course).applied).toBe(false);
      expect(applyInvitedPreviewReward(world, { status: "observed", evidence: invitation, rewardReceipt: null }, course).applied).toBe(true);
    });

  it("blocks the original seed 12345 parking overlap during placement and on legacy courses", () => {
    const { course, world } = recordedCourse(12345, 90, 74);
    const hole = course.holes[0];
    expect(hole.tee).toBeFalsy();
    expect(hole.green).toBeFalsy();
    const tee = { x: 90, y: 74 }, green = { x: 109, y: 74 };
    course.holes[0] = { ...hole, tee, green, teeBoxes: { member: tee }, pinPositions: { A: green } };
    course.tiles[tee.y * course.width + tee.x] = "tee";
    course.tiles[green.y * course.width + green.x] = "green";
    expect(localHoleEligibility(course, 0).blockers.join(" ")).toMatch(/facility or its access route/);
    expect(startLocalPractice(course, world, 0)).toBeUndefined();
    expect(createInvitedPreviewEvidence(course, world, true, 0)).toBeNull();
  });

  it.each(["deep_rough", "water"] as const)("keeps a forced %s corridor closed even after four off-line edits", terrain => {
    const { course, world } = flatCourse();
    for (let y = 0; y < course.height; y++) for (let x = 13; x < 31; x++) course.tiles[y * course.width + x] = terrain;
    for (let x = 13; x < 17; x++) course.tiles[14 * course.width + x] = "fairway";
    expect(localHoleEligibility(course, 0).blockers.join(" ")).toMatch(/deep rough|water|unreachable|forced penalties/i);
    expect(startLocalPractice(course, world, 0)).toBeUndefined();
    expect(createInvitedPreviewEvidence(course, world, true, 0)).toBeNull();
  });

  it("refuses overlap, steep sites, short routes and unowned endpoints", () => {
    const { course } = flatCourse();
    const tee = course.holes[0].tee!;
    const edited = structuredClone(course);
    edited.holes[1].tee = tee;
    edited.holes[1].teeBoxes = { member: tee };
    expect(localHoleEligibility(edited, 0).blockers[0]).toMatch(/other marker/);
    const high = structuredClone(course);
    high.elevations[tee.y * high.width + tee.x] = 6;
    expect(localHoleEligibility(high, 0).blockers[0]).toMatch(/Level/);
    const close = structuredClone(course);
    const near = { x: tee.x + 1, y: tee.y };
    close.holes[0] = { ...close.holes[0], green: near, pinPositions: { A: near } };
    expect(localHoleEligibility(close, 0).blockers.join(" ")).toMatch(/short/);
    const { course: unowned } = recordedCourse();
    unowned.estate!.ownedParcelIds = [];
    expect(localHoleEligibility(unowned, 0).blockers[0]).toMatch(/your land/);
  });

  it("keeps the requested second route and active pin, restores a turn and finishes exactly once on close", () => {
    const game = flatCourse();
    const { course, world } = game;
    const pin = { x: 31, y: 19 };
    course.tiles[pin.y * course.width + pin.x] = "green";
    course.holes[1].pinPositions = { ...course.holes[1].pinPositions, B: pin };
    course.activePinRotation = "B";
    expect(createInvitedPreviewEvidence(course, world, true, 1)).toMatchObject({ holeIndex: 1, playback: { pin } });
    expect(createInvitedPreviewEvidence(course, world, true, 2)).toBeNull();
    const state = createLiveState(course, world, 0);
    const session = state.localPractice = startLocalPractice(course, world, 1)!;
    expect(session.pair!.evidence.playback?.pin).toEqual(pin);
    const first = session.pair!.evidence;
    const turns = openingShots(first);
    expect(turns[0].golferId).not.toBe(turns[1].golferId);
    expect(turns[1].pair!.end[0].lie).not.toEqual(turns[1].pair!.start[0].lie);
    for (let i = 0; i < 160 && session.cursor === 0; i++) advanceLocalPractice(session, course, world, 100, 1);
    expect(session.cursor).toBeGreaterThan(0);
    const snapshot = snapshotLiveSimulation({ state, speed: "paused", pendingCash: 0, selectedGolferId: null });
    const resumed = restoreLiveSimulation(snapshot)!.state.localPractice!;
    expect(localPracticeView(resumed, course)).toEqual(localPracticeView(session, course));
    const stopped = structuredClone(resumed);
    advanceLocalPractice(resumed, course, world, 100, 0);
    expect(resumed).toEqual(stopped);
    finishPair(resumed, game);
    expect(resumed.lastScores).toEqual(first.group.map(({ name, strokes }) => ({ name, strokes })));
    expect(resumed.pair?.evidence.id).not.toBe(first.id);
    expect(resumed.pair?.evidence.holeIndex).toBe(1);
    closeLocalPractice(resumed);
    finishPair(resumed, game);
    advanceLocalPractice(resumed, course, world, 100, 2);
    expect(resumed).toMatchObject({ open: false, pair: null, visits: 2 });
    expect(startLocalPractice(course, world, 0, resumed)?.pair?.evidence.holeIndex).toBe(0);
    expect(state).toMatchObject({ roundsStarted: 0, roundsFinished: 0, greenFeeCollected: 0 });
    snapshot.state.localPractice!.cursor = 999;
    expect(restoreLiveSimulation(snapshot)?.state.localPractice).toBeUndefined();
  });

  it("retains the struck ball through mowing, replans the next lie, and stops new starts after unsafe edits", () => {
    const game = recordedCourse();
    const { course, world } = game;
    const session = startLocalPractice(course, world, 0)!;
    for (let i = 0; i < 12; i++) advanceLocalPractice(session, course, world, 100, 1);
    const before = session.pair!;
    const marker = localPracticeView(session)!.marker!;
    const mown = { ...course, tiles: course.tiles.map(t => t === "rough" ? "fairway" as const : t) };
    reconcileLocalPractice(session, mown, world);
    expect(session.open).toBe(true);
    expect(session.pair!.outcomes[0][0]).toEqual(before.outcomes[0][0]);
    expect(localPracticeView(session)!.marker!.ball).toEqual(marker.ball);
    expect(session.pair!.evidence.group.map(g => g.name)).toEqual(before.evidence.group.map(g => g.name));
    expect(session.pair!.outcomes[0][1].lieBefore).toBe("fairway");
    const unsafe = { ...mown, tiles: mown.tiles.map(t => t === "fairway" ? "water" as const : t) };
    reconcileLocalPractice(session, unsafe, world);
    expect(session.open).toBe(false);
    expect(session.reason).toBeTruthy();
    finishPair(session, game);
    expect(session.pair).toBeNull();
  });
});
