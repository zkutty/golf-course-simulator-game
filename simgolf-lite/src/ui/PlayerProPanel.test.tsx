import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nContext } from "../i18n/context";
import { translate, type Locale } from "../i18n/core";
import * as playerShots from "../game/playerPro/playerPro";
import type { PlayerPlayableRound, PlayerProCareer } from "../game/models/playerProTypes";
import type { PlayerShotPreview, PlayerShotSelection } from "../game/playerPro/playerPro";
import type { SharedShotOutcome, ShotLie } from "../game/rules/contracts";
import { dispersionClubIdForLabel } from "../game/rules/dispersionRegistry";
import { defaultShotStyle, calculateShotStyleEffects } from "../game/rules/shotStyles";
import { createShotModelSnapshotV1 } from "../game/rules/shotModelSnapshot";
import { freezeProfileCalibration } from "../game/rules/profileCalibration";
import { createControlledRoundSnapshotV2 } from "../game/rules/roundSnapshot";
import { PlayerShotHud } from "./PlayerProPanel";
import { DEFAULT_WORLD } from "../game/models/defaults";
import { createDefaultPlayerPro } from "../game/playerPro/playerPro";
import { playerProTournamentEntries, playerProTournamentEntryEligibility } from "../game/playerPro/playerProPanelAuthority";
import type { TournamentEvent } from "../game/tournaments/types";

const field = [{ id: "entrant", name: "Entrant", archetype: "pro" as const, skill: .8 }];
const scheduled: TournamentEvent = { id: "scheduled", name: "Scheduled", tier: "local", scheduledWeek: 2, scheduledDay: 3, status: "scheduled", bookingCost: 1, revenueAward: 1, reputationAward: 1, field };
const active: TournamentEvent = { ...scheduled, id: "active", name: "Active", status: "active", roundCount: 2, currentRound: 2, rounds: [
  { roundNumber: 1, scheduledWeek: 2, scheduledDay: 3, status: "completed", scorecards: [] },
  { roundNumber: 2, scheduledWeek: 2, scheduledDay: 4, status: "active", scorecards: [] },
] };

describe("Player Pro tournament production surface", () => {
  it("lists scheduled plus the player's entered active event and gates continuation to its current day", () => {
    const career = { ...createDefaultPlayerPro({ seed: 733 }), tournaments: [{ id: "record", eventId: active.id, name: active.name, tier: active.tier, status: "active" as const }] };
    const world = { ...DEFAULT_WORLD, week: 2, tournaments: { version: 2 as const, events: [scheduled, active, { ...active, id: "other" }] } };
    expect(playerProTournamentEntries(world, career).map((event) => event.id)).toEqual(["scheduled", "active"]);
    expect(playerProTournamentEntryEligibility(career, scheduled, world, 2)).toEqual({ eligible: false, reason: "round_date" });
    expect(playerProTournamentEntryEligibility(career, scheduled, world, 3)).toEqual({ eligible: true, reason: null });
    expect(playerProTournamentEntryEligibility(career, active, world, 3).eligible).toBe(false);
    expect(playerProTournamentEntryEligibility(career, active, world, 4).eligible).toBe(true);
    expect(playerProTournamentEntryEligibility(career, { ...active, rounds: active.rounds?.map((round) => round.roundNumber === 2 ? { ...round, status: "interrupted" } : round) }, world, 4).eligible).toBe(false);
  });
});


function hudRound(newModel = true): PlayerPlayableRound {
  const holes = [{ id: "one", name: "First", par: 4, tee: { x: 2, y: 5 }, pin: { x: 24, y: 5 }, waypoints: [] }];
  return { version: 1, id: "hud", kind: "casual", phase: "awaiting_shot",
    course: { courseId: "hud", courseName: "HUD fixture", theme: "parkland", width: 32, height: 12, yardsPerTile: 10,
      tiles: Array(384).fill("fairway"), elevations: Array(384).fill(0), obstacles: [], holes,
      ...(newModel ? { shotModel: createShotModelSnapshotV1(), distanceProfile: freezeProfileCalibration(createDefaultPlayerPro({ seed: 332 }).skills) } : {}) },
    teeSet: "member", pinRotation: "A", currentHoleIndex: 0, ball: holes[0].tee, lie: "fairway",
    strokes: 0, penalties: 0, scorecard: [{ holeId: "one", name: "First", par: 4, strokes: 0, penalties: 0, complete: false }],
    shots: [], pendingShot: null, rngSeed: 45, rngCursor: 0, autoPlay: false, rewardsApplied: false, startedWeek: 1, startedDay: 0 };
}

function renderRoundHud(career: PlayerProCareer, round: PlayerPlayableRound, aim: PlayerShotSelection["aim"], locale: Locale = "en", skip = false, closeUp?: boolean) {
  return renderToStaticMarkup(<I18nContext.Provider value={{ locale, setLocale: () => undefined, t: (key, params) => translate(locale, key, params) }}>
    <PlayerShotHud career={career} round={round} aim={aim} onAim={() => undefined} onCommit={() => undefined}
      onAdvance={() => undefined} onAutoFinish={() => undefined} onConcede={() => undefined} onReturnToDesign={() => undefined}
      {...(closeUp !== undefined ? { puttCloseUp: closeUp, onPuttCloseUpChange: () => undefined } : {})}
      {...(skip ? { onSkipShot: () => undefined } : {})} />
  </I18nContext.Provider>);
}

function renderHud(options: { newModel?: boolean; club?: string; style?: PlayerShotSelection["style"]; locale?: Locale; locked?: boolean; phase?: PlayerPlayableRound["phase"]; skip?: boolean; blocked?: boolean; frozenPower?: number; closeUp?: boolean; lie?: ShotLie; recovery?: number } = {}) {
  const career: PlayerProCareer = createDefaultPlayerPro({ seed: 332 });
  career.skills = { power: 80, driving: 80, irons: options.locked ? 20 : 80, shortGame: 80, putting: 80, recovery: options.recovery ?? 80 };
  const round = hudRound(options.newModel ?? true);
  if (round.course.shotModel) round.course.distanceProfile = freezeProfileCalibration({ ...career.skills, power: options.frozenPower ?? career.skills.power });
  round.phase = options.phase ?? "awaiting_shot";
  round.lie = options.lie ?? "fairway";
  const selection: PlayerShotSelection = { club: options.club ?? "7 Iron", aim: { x: 15, y: 5 }, power: 1, technique: "normal", ...(options.style ? { style: options.style } : {}) };
  const selectedClubId = dispersionClubIdForLabel(selection.club)!;
  const styled = calculateShotStyleEffects({ clubId: selectedClubId, lie: options.lie ?? "fairway", style: options.style ?? defaultShotStyle(selectedClubId), power: 1, recoverySkill: options.recovery ?? 80, shortGameSkill: 80 });
  if (!styled.ok) throw new Error(styled.blocker.message);
  const preview: PlayerShotPreview = { available: !options.blocked, blocker: options.blocked ? "style_club_mismatch" : null,
    carryYards: 122, targetYards: 130, dispersionTiles: 1.5, expectedPenalty: .05, landingTerrain: "fairway", risk: "low", recommended: true,
    flightProfile: styled.value.effectiveSelection.flightProfile, shotEffects: styled.value.effects,
    impact: styled.value.impact,
    sharedOutcome: { flight: { profile: "standard", launchAngleDegrees: 25, apexHeightYards: 20, clearance: [] },
      collision: { kind: "terrain", point: { x: 987.6, y: 543.2 }, terrain: "SECRET_SEEDED_CONTACT" },
      ruling: { status: "in_play" }, relief: { type: "SECRET_SEEDED_RELIEF" }, finalPosition: { x: 987.6, y: 543.2 } } as unknown as SharedShotOutcome,
    greenRollout: null,
    automaticPuttingEstimate: { expectedPutts: 1.4, leaveDistanceYards: 6.8, breakTiles: .2, realizedSpeedFeet: 10 } as PlayerShotPreview["automaticPuttingEstimate"],
    shotSlope: null };
  vi.spyOn(playerShots, "caddieShotGuidance").mockReturnValue({ selection, preview, shotSlope: null });
  const previewSpy = vi.spyOn(playerShots, "previewPlayableShot").mockReturnValue(preview);
  const markup = renderRoundHud(career, round, selection.aim, options.locale, options.skip, options.closeUp);
  return { markup, previewSpy, round };
}

describe("Player shot styles and expected preview surface", () => {
  afterEach(() => vi.restoreAllMocks());

  it("offers localized styles and expected impact while withholding sampled contact, relief and automatic putts", () => {
    const { markup } = renderHud();
    expect(markup).toContain('data-testid="player-shot-style"');
    expect(markup).toContain("High Spin");
    expect(markup).toContain("Style availability and requirements");
    expect(markup).toContain("Stopping potential:");
    expect(markup).toContain("before surface and slope effects");
    expect(markup).toContain("actual contact and rest can vary");
    for (const secret of ["SECRET_SEEDED", "987.6", "543.2", 'data-testid="player-shot-rules-preview"', 'data-testid="player-shot-auto-putt-preview"', 'data-testid="player-shot-green-rollout-preview"', "RPM"]) expect(markup).not.toContain(secret);
    expect(markup).toContain('aria-describedby="player-shot-style-hint"');
    expect(markup).toContain("overflow-wrap:anywhere");
  });

  it("starts with automatic power and one illustrated shot group, with extra controls on demand", () => {
    const { markup } = renderHud();
    expect(markup).toMatch(/data-testid="player-shot-power-toggle"[^>]*aria-expanded="false"/);
    expect(markup).toContain('aria-label="Automatic power 100%"');
    expect(markup).toContain("Power 100%");
    expect(markup).not.toContain('data-testid="player-shot-power"');
    expect(markup).not.toContain('<select data-testid="player-shot-style"');
    expect(markup).toContain('data-testid="player-shot-more-shots"><summary>More shots &amp; loft');
    expect(markup.match(/data-testid="player-shot-style-straight_run"/g)).toHaveLength(1);
  });

  it("makes the active shot, loft choices and authoritative impact values explicit", () => {
    const { markup } = renderHud({ style: "high_spin" });
    expect(markup).toContain('data-testid="player-shot-selected">7 Iron · High Spin · 100%');
    expect(markup).toContain("Less loft");
    expect(markup).toContain("Stock loft");
    expect(markup).toContain("More loft");
    expect(markup).toContain('data-testid="player-shot-carry">122 yd');
    expect(markup).toContain('data-testid="player-shot-spin-control">95%');
    const styled = calculateShotStyleEffects({ clubId: "seven_iron", lie: "fairway", style: "high_spin", power: 1, recoverySkill: 80, shortGameSkill: 80 });
    if (!styled.ok) throw new Error(styled.blocker.message);
    expect(markup).toContain(`data-testid="player-shot-launch">${styled.value.impact.launchAngleDegrees.toFixed(0)}°`);
    expect(markup).toContain(`data-testid="player-shot-roll-potential">${styled.value.impact.forwardRollPotentialYards.toFixed(1)} yd`);
  });

  it.each([["rough", 10, 64], ["deep_rough", 30, 40], ["sand", 35, 56]] as const)("shows %s carry loss separately from source lie spin retention", (lie, carryLoss, retained) => {
    const { markup } = renderHud({ club: "Sand Wedge", lie, recovery: 80 });
    // Recovery retains 40% of the carry penalty, but only 20% of the spin loss.
    expect(markup).toContain(`Carry −${Math.round(carryLoss * .6)}%`);
    expect(markup).toContain(`Spin retained ${retained}%`);
    expect(markup).toContain('data-penalized="true"');
    expect(markup.indexOf('data-testid="player-shot-lie-effects"')).toBeLessThan(markup.indexOf('data-testid="player-shot-club"'));
  });

  it("offers the low running Stinger only for its compatible clubs and retains the Punch unlock", () => {
    const { markup, previewSpy } = renderHud({ style: "stinger", club: "5 Iron" });
    expect(previewSpy.mock.calls[0][2]).toMatchObject({ style: "stinger", technique: "punch", flightProfile: "low" });
    expect(markup).toContain("Uses the Punch skill unlock");
    expect(markup).toMatch(/data-testid="player-shot-flight-low" aria-pressed="true"/);
    vi.restoreAllMocks();
    expect(renderHud({ club: "Sand Wedge" }).markup).toContain("Stinger: Unavailable with Sand Wedge");
  });

  it("keeps the historical technique and seeded preview surface for legacy rounds", () => {
    const { markup, previewSpy } = renderHud({ newModel: false });
    expect(markup).not.toContain('data-testid="player-shot-style"');
    expect(markup).toContain("Technique");
    expect(markup).toContain("SECRET_SEEDED_CONTACT");
    expect(markup).toContain('data-testid="player-shot-auto-putt-preview"');
    expect(previewSpy.mock.calls[0][2]).not.toHaveProperty("style");
  });

  it("labels full club carries from the frozen actor profile even when live career power differs", () => {
    const shorter = renderHud({ frozenPower: 10 });
    vi.restoreAllMocks();
    const longer = renderHud({ frozenPower: 90 });
    const driverLabel = (result: ReturnType<typeof renderHud>) => `Driver · ${Math.round(result.round.course.distanceProfile!.clubCarryYards.driver)} yd`;
    expect(shorter.markup).toContain(driverLabel(shorter));
    expect(longer.markup).toContain(driverLabel(longer));
    expect(driverLabel(shorter)).not.toBe(driverLabel(longer));
    expect(shorter.markup).not.toContain("Driver · 270 yd");
    vi.restoreAllMocks();
    expect(renderHud({ newModel: false }).markup).toContain("Driver · 270 yd");
  });

  it("uses canonical High Spin technique and high flight together", () => {
    const { markup, previewSpy } = renderHud({ style: "high_spin" });
    expect(previewSpy.mock.calls[0][2]).toMatchObject({ style: "high_spin", technique: "backspin", flightProfile: "high" });
    expect(markup).toMatch(/data-testid="player-shot-flight-high" aria-pressed="true"/);
    expect(markup).toContain("High Spin is locked to high flight");
  });

  it.each([["Putter", "putt", "standard"], ["Chip", "chip", "low"]] as const)("defaults %s to its contextual style", (club, style, flightProfile) => {
    const { markup, previewSpy } = renderHud({ club });
    expect(previewSpy.mock.calls[0][2]).toMatchObject({ club, style, technique: "normal", flightProfile });
    expect(markup).toMatch(new RegExp(`data-testid="player-shot-style-${style}"[^>]*aria-pressed="true"`));
  });

  it("explains Pitch as a partial wedge and preserves the requested power for shared authority", () => {
    const { markup, previewSpy } = renderHud({ style: "pitch", club: "Pitching Wedge" });
    expect(markup).toContain("Controlled partial wedge shot");
    expect(previewSpy.mock.calls[0][2]).toMatchObject({ club: "Pitching Wedge", style: "pitch", technique: "normal", flightProfile: "standard", power: 1 });
  });

  it("explains incompatible and skill-locked options in the availability details", () => {
    const { markup } = renderHud({ locked: true });
    expect(markup).not.toContain('data-testid="player-shot-style-high_spin"');
    expect(markup).toContain("Requires Irons 62");
    expect(markup).not.toContain('data-testid="player-shot-style-pitch"');
    expect(markup).toContain("Unavailable with 7 Iron from Fairway");
    expect(markup).toContain('id="player-shot-style-hint" role="status"');
  });

  it("renders expanded pseudo copy and a disabled blocked shot", () => {
    const { markup } = renderHud({ locale: "pseudo", blocked: true });
    expect(markup).toContain("⟦");
    expect(markup).not.toContain("playerPro.shot.style.");
    expect(markup).toMatch(/data-testid="commit-player-shot" disabled=""/);
    expect(markup).toContain('role="alert"');
  });

  it("offers putt framing before and during play only when camera motion is available", () => {
    expect(renderHud({ closeUp: false }).markup).toContain("Putt close-up");
    vi.restoreAllMocks();
    expect(renderHud({ phase: "flight", closeUp: true }).markup).toMatch(/data-testid="putt-close-up" checked=""/);
    vi.restoreAllMocks();
    expect(renderHud({ phase: "flight" }).markup).not.toContain('data-testid="putt-close-up"');
  });

  it.each(["waiting", "playing"] as const)("credits only the active golfer on contact (%s)", status => {
    const career = createDefaultPlayerPro({ seed: 332 });
    const round = playerShots.commitPlayerShot(hudRound(), career.skills,
      { club: "7 Iron", aim: { x: 15, y: 5 }, power: 1, technique: "normal" });
    round.kind = "exhibition";
    round.opponent = { id: "r", name: "Morgan", skill: .7, projectedStrokes: 6, relationshipDelta: 0, wager: 0 };
    round.practicePartner = { version: 1, status, shots: [] };
    const card = (progress: number) => {
      round.shotPresentation = { version: 1, shotId: round.pendingShot!.id, progress };
      return renderRoundHud(career, round, round.course.holes[0]!.pin);
    };
    expect(card(.17)).toContain("You · 0");
    expect(card(.17)).toContain("Morgan · 0");
    expect(card(.18)).toContain(status === "waiting" ? "You · 1" : "You · 0");
    expect(card(.18)).toContain(status === "playing" ? "Morgan · 1" : "Morgan · 0");
    expect(card(.99)).not.toContain("won this hole");
    expect(round.shots).toHaveLength(0);
    expect(card(.18)).toContain("Morgan · Tee · 0 putts · 0 penalties");
    round.shots = [{ ...round.pendingShot!, penaltyStrokes: 1, lieAfter: "rough", greenPutting: undefined }];
    expect(card(.18)).toContain("You · Rough · 0 putts · 1 penalty");
  });

  it("exposes Skip animation only when an actual flight callback exists", () => {
    expect(renderHud({ phase: "flight", skip: true }).markup).toContain('data-testid="skip-player-shot"');
    vi.restoreAllMocks();
    expect(renderHud({ phase: "flight" }).markup).not.toContain('data-testid="skip-player-shot"');
  });

  it("shows interchangeable low and high centerlines at the same target without inspecting the shot seed", () => {
    const career = createDefaultPlayerPro({ seed: 332 });
    career.skills = { power: 80, driving: 80, irons: 80, shortGame: 80, putting: 80, recovery: 80 };
    const round = hudRound();
    round.course.obstacles = [{ type: "tree", x: 7, y: 5 }];
    const aim = { x: 15, y: 5 };
    const low: PlayerShotSelection = { club: "7 Iron", aim, power: 1, technique: "punch", style: "punch" };
    const high: PlayerShotSelection = { ...low, technique: "backspin", style: "high_spin" };
    const lowPreview = playerShots.previewPlayableShot(round, career.skills, low);
    const highPreview = playerShots.previewPlayableShot(round, career.skills, high);
    expect(lowPreview.flightProfile).toBe("low");
    expect(highPreview.flightProfile).toBe("high");
    expect(lowPreview.targetYards).toBe(highPreview.targetYards);
    expect(lowPreview.carryYards).not.toBeCloseTo(highPreview.carryYards, 1);
    expect(lowPreview.impact!.forwardRollPotentialYards).toBeGreaterThan(highPreview.impact!.forwardRollPotentialYards);
    expect(lowPreview.sharedOutcome).toBeNull();
    expect(playerShots.checkPlayerShotCenterline(round.course, lowPreview)?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
    expect(playerShots.checkPlayerShotCenterline(round.course, highPreview)).toMatchObject({
      collision: { kind: "none" }, clearance: [{ obstacleType: "tree", relationship: "over" }],
    });
    const caddie = vi.spyOn(playerShots, "caddieShotGuidance").mockReturnValue({ selection: low, preview: lowPreview, shotSlope: null });
    const contact = renderRoundHud(career, round, aim);
    expect(contact).toContain("Centerline meets a tree");
    expect(contact).not.toContain("Expected landing:");
    expect(contact).toContain("To contact");
    expect(contact).not.toContain('data-testid="player-shot-ground-roll"');
    expect(contact).toContain("Orange cross: blocked");
    expect(contact).not.toContain("Dotted turquoise: roll");
    expect(contact).toEqual(renderRoundHud(career, { ...round, rngSeed: 123456, rngCursor: 19 }, aim));
    caddie.mockReturnValue({ selection: high, preview: highPreview, shotSlope: null });
    const clear = renderRoundHud(career, round, aim);
    expect(clear).toContain("Centerline passes over the tree");
    expect(clear).toContain("Expected landing: Fairway");
    expect(clear).not.toContain("Centerline meets");
    const estimated = playerShots.estimatePlayerRoll(round, highPreview, playerShots.checkPlayerShotCenterline(round.course, highPreview));
    expect(estimated).not.toBeNull();
    expect(clear).toContain(`data-testid="player-shot-ground-roll">${estimated!.rollYards.toFixed(1)} yd`);
    expect(clear).toContain("Dotted turquoise: roll");
    expect(clear).not.toContain("Orange cross: blocked");
  });

  it("keeps a bunker lie and its club restrictions distinct from a penalty", () => {
    const career = createDefaultPlayerPro({ seed: 332 });
    const round = hudRound();
    round.course.tiles.fill("sand");
    round.lie = "sand";
    const selection: PlayerShotSelection = { club: "Sand Wedge", aim: { x: 7, y: 5 }, power: 1, technique: "normal", style: "pitch" };
    const pending = playerShots.commitPlayerShot(round, career.skills, selection);
    expect(pending.pendingShot?.lieAfter).toBe("sand");
    const next = playerShots.finishPlayerShot(pending);
    const markup = renderRoundHud(career, next, { x: 18, y: 5 });
    expect(next.strokes + next.penalties).toBe(1);
    expect(markup).toContain("Shot 1 · Sand Wedge");
    expect(markup).toContain("In play · no penalty");
    expect(markup).toContain("Next lie: Bunker sand");
    expect(markup).toContain("Clubs unavailable from Bunker sand: Driver");
    expect(markup).not.toContain('value="Driver"');
  });

  it("names the recorded obstacle contact and only describes a drop when retained", () => {
    const career = createDefaultPlayerPro({ seed: 332 });
    career.skills.recovery = 80;
    const round = hudRound();
    round.course.obstacles = [{ type: "tree", x: 3, y: 5 }];
    const selection: PlayerShotSelection = { club: "7 Iron", aim: { x: 15, y: 5 }, power: 1, technique: "punch" };
    const pending = playerShots.commitPlayerShot(round, career.skills, selection);
    const outcome = pending.pendingShot?.sharedOutcome;
    expect(outcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
    expect(outcome?.motion?.postCollisionPath).toHaveLength(2);
    const next = playerShots.finishPlayerShot(pending);
    const markup = renderRoundHud(career, next, { x: 15, y: 6 });
    expect(markup).toMatch(/Collision: tree contact at \d+ yd/);
    expect(markup).toContain("Contact point:");
    expect(markup).toContain("Ball dropped to the ground at the contact point.");
    expect(markup).not.toContain("(through)");
  });

  it("carries the committed club and shot identity from playback to legal water relief", () => {
    const career = createDefaultPlayerPro({ seed: 332 });
    const round = hudRound();
    const { width, height } = round.course;
    const penaltyMask = round.course.tiles.map((_, index) => index % width >= 10 && index % width <= 20);
    round.course.tiles = round.course.tiles.map((tile, index) => penaltyMask[index] ? "water" : tile);
    const snapshot = createControlledRoundSnapshotV2({ width, height, inBounds: penaltyMask.map(() => true),
      penaltyMask, holeClassifications: [{ holeId: "one", red: [], yellow: [1] }] });
    if (!snapshot.ok) throw new Error(snapshot.error.message);
    round.rulesSnapshot = snapshot.value;
    const selection: PlayerShotSelection = { club: "7 Iron", aim: { x: 15, y: 5 }, power: 1, technique: "normal" };
    const pending = playerShots.commitPlayerShot(round, career.skills, selection);
    const shot = pending.pendingShot!;
    expect(shot.sharedOutcome?.ruling).toMatchObject({ status: "penalty", penaltyKind: "penalty_area", penaltyStrokes: 1 });
    expect(shot.sharedOutcome?.relief.status).toBe("resolved");
    const flying = renderRoundHud(career, pending, selection.aim);
    expect(flying).toContain(`data-testid="player-shot-playback" data-shot-id="${shot.id}"`);
    expect(flying).toContain("Shot 1 · 7 Iron");
    expect(flying).not.toContain("Penalty area · +1 penalty stroke");
    const next = playerShots.finishPlayerShot(pending);
    expect(next.strokes + next.penalties).toBe(2);
    expect(next.lie).toBe("fairway");
    expect(next.ball).toEqual(shot.sharedOutcome?.finalPosition);
    expect(next.ball).not.toEqual(shot.sharedOutcome?.physicalRest);
    const marked = renderRoundHud(career, next, { x: 21, y: 5 });
    expect(marked).toContain(`data-testid="player-shot-ruling" data-shot-id="${shot.id}"`);
    expect(marked).toContain("Shot 1 · 7 Iron");
    expect(marked).toContain("Penalty area · +1 penalty stroke");
    expect(marked).toContain("relief · next lie Fairway");
    expect(marked).toContain("Physical rest before relief:");
  });
});
