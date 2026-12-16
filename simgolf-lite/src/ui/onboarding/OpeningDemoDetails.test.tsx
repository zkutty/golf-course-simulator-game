import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { compareOpening, freezeOpeningContext, newOpeningDemo, openingShotId } from "../../game/onboarding/openingDemo";
import { createInvitedPreviewEvidence, type InvitedPreviewEvidence } from "../../game/onboarding/invitedPreview";
import { createTutorialProgress } from "../../game/onboarding/tutorial";
import { DEFAULT_COURSE, DEFAULT_WORLD } from "../../game/models/defaults";
import { I18nContext } from "../../i18n/context";
import { translate } from "../../i18n/core";
import { OpeningDemoDetails } from "./OpeningDemoDetails";

function previewFixture() {
  const course = structuredClone(DEFAULT_COURSE);
  for (let x = 12; x <= 30; x++) course.tiles[12 * course.width + x] = "fairway";
  course.tiles[12 * course.width + 12] = "tee";
  for (let y = 11; y <= 13; y++) for (let x = 29; x <= 31; x++) course.tiles[y * course.width + x] = "green";
  course.holes[0] = { ...course.holes[0], tee: { x: 12, y: 12 }, green: { x: 30, y: 12 }, parMode: "MANUAL", parManual: 3 };
  const baseline = createInvitedPreviewEvidence(course, DEFAULT_WORLD)!;
  return { course, baseline };
}

function comparisonFixture(baseline: InvitedPreviewEvidence, cost: number | null, outcomes: { strokes?: number; lie?: string }[]) {
  const candidate = {
    ...baseline, id: `${baseline.id}:candidate`, holeFingerprint: "1234abcd",
    group: baseline.group.map((golfer, index) => {
      const { strokes = 0, lie } = outcomes[index] ?? {};
      return { ...golfer, strokes: golfer.strokes + strokes, shots: golfer.shots.map((shot, i) => lie && !i ? { ...shot, lieAfter: lie } : shot) };
    }),
  };
  const comparison = compareOpening(baseline, candidate, freezeOpeningContext(baseline), cost);
  return { candidate, comparison };
}

function previewMarkup(
  fixture: ReturnType<typeof previewFixture>, options: {
    stage?: "observe-play" | "review-reaction" | "compare-preview";
    opening?: Partial<ReturnType<typeof newOpeningDemo>>;
    currentFingerprint?: string | null;
    reducedMotion?: boolean;
  } = {},
) {
  const { course, baseline } = fixture;
  const progress = {
    ...createTutorialProgress(course, DEFAULT_WORLD),
    stage: options.stage ?? "compare-preview",
    receipts: { preview: { status: "observed" as const, evidence: baseline, rewardReceipt: null }, milestones: [] },
    opening: { ...newOpeningDemo(), ...options.opening },
  };
  const html = renderToStaticMarkup(createElement(I18nContext.Provider, {
    value: { locale: "en", setLocale: () => {}, t: (key, params) => translate("en", key, params) },
  }, createElement(OpeningDemoDetails, {
    progress, width: course.width, currentFingerprint: options.currentFingerprint,
    playback: null, playing: false, playbackSpeed: 1, following: false, reducedMotion: options.reducedMotion ?? false,
    onCursor: () => {}, onRetry: () => {}, onFocus: () => {}, onTogglePlaying: () => {}, onSpeed: () => {}, onToggleFollow: () => {},
    onWatchAgain: () => {}, onKeepDesign: () => {},
  })));
  return { html, visible: html.split("<details")[0] };
}

describe("OpeningDemoDetails retained comparison truth", () => {
  it("keeps the player and transport visible while grouping the guide and evidence in Details", () => {
    const fixture = previewFixture();
    const { visible, html } = previewMarkup(fixture, { stage: "observe-play" });
    expect(visible).toContain(fixture.baseline.group[0].name);
    expect(visible).toContain("cc-watch-shirt");
    expect(visible).toContain('aria-label="Resume playback"');
    expect(visible).toContain('aria-label="Next recorded shot"');
    expect(visible).toContain('aria-label="Focus on preview hole"');
    expect(visible).toContain('data-testid="opening-speed-1" aria-pressed="true"');
    expect(visible).not.toContain("opening-evidence-context");
    expect(visible).not.toContain("The gold square");
    expect(html).toContain("opening-evidence-context");
    expect(html).toContain("The gold square");
  });

  it("shows the current result and only usable controls during static playback", () => {
    const { visible } = previewMarkup(previewFixture(), { stage: "observe-play", reducedMotion: true });
    expect(visible).toContain("Shots: 1/");
    expect(visible).toContain("opening-step");
    expect(visible).toContain("opening-skip");
    expect(visible).not.toContain("opening-play-pause");
    expect(visible).not.toContain("opening-speed-");
  });

  it("puts the saved spend and the named result first and keeps technical measures behind Details", () => {
    const fixture = previewFixture();
    const opening = comparisonFixture(fixture.baseline, 125, [{ strokes: -1 }]);
    const { html, visible } = previewMarkup(fixture, { opening });
    expect(visible).toContain("Spent $125 on terrain.");
    expect(visible).toContain("Recorded results improved on the retest.");
    expect(visible).toContain("Watch again");
    expect(visible).toContain("Keep design");
    for (const golfer of fixture.baseline.group) expect(visible).toContain(golfer.name);
    expect(visible).not.toContain(fixture.baseline.id);
    expect(visible).not.toContain("Recorded penalties");
    expect(html).toContain('<details class="cc-opening-disclosure" data-testid="opening-technical-details">');
    expect(html).toContain("Equal weight: 1 improved, 0 worsened.");
    expect(html).toContain('data-testid="opening-comparison-risk"');
    expect(html).toContain('data-testid="opening-comparison-risk-note"');
  });

  it("shows the two tiny satisfaction changes from the 995458 retest without calling the $120 edit harmful", () => {
    const fixture = previewFixture();
    const { baseline } = fixture;
    baseline.runSeed = 995458;
    baseline.group[0].satisfaction = 29.90;
    baseline.group[1].satisfaction = 48.02;
    const { candidate } = comparisonFixture(baseline, 120, []);
    candidate.group[0].satisfaction = 29.86;
    candidate.group[1].satisfaction = 47.95;
    const comparison = compareOpening(baseline, candidate, freezeOpeningContext(baseline), 120);
    expect(comparison.status).toBe("neutral");
    for (const status of ["negative", "neutral"] as const) {
      const { html, visible } = previewMarkup(fixture, { opening: { candidate, comparison: { ...comparison, status } } });
      expect(visible).toContain("essentially unchanged");
      expect(html).not.toContain("Harmful");
      expect(html).toContain("0 improved, 0 worsened");
      for (const recorded of ["29.90%", "29.86%", "48.02%", "47.95%"]) expect(html).toContain(recorded);
    }
  });

  it("preserves a legacy verdict but withholds incomplete risk and debit claims", () => {
    const fixture = previewFixture();
    const opening = comparisonFixture(fixture.baseline, null, [{ strokes: -1 }]);
    delete opening.comparison.measures[0].riskAfter;
    const { html, visible } = previewMarkup(fixture, { opening });
    expect(visible).toContain('data-testid="opening-comparison-state" data-state="positive"');
    expect(visible).toContain("Terrain spend unavailable.");
    expect(html).toContain("Older save: risk summary unavailable; counts use recorded fields only: 1 improved, 0 worsened.");
    expect(html).not.toContain('data-testid="opening-comparison-risk"');
    expect(html).not.toContain('data-testid="opening-comparison-risk-note"');
  });

  it("describes a missed green on the second visit even when strokes are unchanged", () => {
    const fixture = previewFixture();
    const first = fixture.baseline.group[0];
    first.shots[0].lieAfter = "green";
    const opening = comparisonFixture(fixture.baseline, 120, [{ lie: "rough" }]);
    const { visible } = previewMarkup(fixture, { opening });
    expect(visible).toContain(`${first.name}’s shot ${first.shots[0].shotNumber} finished on the green on the first visit and in the rough on the retest.`);
    expect(visible).toContain(`${first.strokes} strokes each time.`);
    expect(visible).toContain("Recorded results got worse on the retest.");
    expect(visible.indexOf("Spent $120")).toBeLessThan(visible.indexOf(first.name));
  });

  it("shows a retained cup finish in playback and review without inferring it from a one-stroke score", () => {
    const fixture = previewFixture();
    const golfer = fixture.baseline.group[0];
    const shot = { ...golfer.shots[0], penaltyStrokes: 0, lieAfter: "cup" };
    golfer.shots = [shot];
    golfer.strokes = 1;
    for (const stage of ["observe-play", "review-reaction"] as const) {
      const visible = previewMarkup(fixture, { stage }).visible;
      expect(visible).toContain(`${golfer.name}’s shot ${shot.shotNumber} finished in the cup.`);
    }
    shot.lieAfter = "unknown";
    expect(previewMarkup(fixture, { stage: "observe-play" }).visible).toContain(`${golfer.name}’s shot finish is unavailable.`);
  });

  it("reports a change in penalties without treating relief as where the ball finished", () => {
    const fixture = previewFixture();
    const first = fixture.baseline.group[0];
    const [firstShot] = first.shots;
    firstShot.lieAfter = "rough";
    firstShot.penaltyStrokes = 0;
    const opening = comparisonFixture(fixture.baseline, 120, []);
    opening.candidate.group[0].shots[0] = { ...firstShot, penaltyStrokes: 1 };
    opening.comparison = compareOpening(fixture.baseline, opening.candidate, freezeOpeningContext(fixture.baseline), 120);
    const { visible } = previewMarkup(fixture, { opening });
    expect(visible).toContain(`After shot ${firstShot.shotNumber}, ${first.name}’s next lie was in the rough`);
    expect(visible).toContain("Penalty strokes on this shot went from 0 to 1.");
    expect(visible).toContain("Recorded results got worse on the retest.");
  });

  it("distinguishes split and unchanged results from a missing or stale comparison", () => {
    const fixture = previewFixture();
    const split = comparisonFixture(fixture.baseline, 120, [{ strokes: -1 }, { strokes: 1 }]);
    expect(previewMarkup(fixture, { opening: split }).visible).toContain("Some recorded results improved and others got worse.");
    const unchanged = comparisonFixture(fixture.baseline, 120, []);
    expect(previewMarkup(fixture, { opening: unchanged }).visible).toContain("The recorded measures stayed the same.");
    for (const options of [{}, { opening: split, currentFingerprint: "stale" }, { opening: split, currentFingerprint: null }]) {
      const { visible } = previewMarkup(fixture, options);
      expect(visible).toContain("A comparison is unavailable for the current hole.");
      expect(visible).not.toContain("Spent $120");
      expect(visible).not.toContain(fixture.baseline.group[0].name);
    }
    split.candidate.group[1].id = "another-golfer";
    expect(previewMarkup(fixture, { opening: split }).visible).toContain("A comparison is unavailable");
  });

  it("combines matching actual shot finishes and distinguishes missing targets", () => {
    const fixture = previewFixture();
    const [first, second] = fixture.baseline.group;
    const [shot] = first.shots;
    shot.lieAfter = second.shots[0].lieAfter = "rough";
    const diagnosis = {
      kind: "supported" as const, previewId: fixture.baseline.id, golferId: first.id, golferName: "Not the retained name",
      shotId: openingShotId(fixture.baseline.id, first.id, shot), regionId: "internal-region", anchor: shot.rest, cells: [10],
    };
    const supported = previewMarkup(fixture, { stage: "review-reaction", opening: { diagnosis, targetCells: [10] } });
    expect(supported.visible).toContain(`${first.name} and ${second.name} both finished in the rough on shot ${shot.shotNumber}.`);
    expect(supported.visible).toContain("Try widening");
    expect(supported.visible).not.toContain(diagnosis.regionId);
    expect(supported.html).toContain(diagnosis.regionId);
    const noTarget = previewMarkup(fixture, { stage: "review-reaction" }).visible;
    expect(noTarget).toContain("There is no fairway edit to try around these shots.");
    expect(noTarget).not.toContain("Try widening");
    second.shots[0].lieAfter = "green";
    const different = previewMarkup(fixture, { stage: "review-reaction", opening: { diagnosis, targetCells: [10] } }).visible;
    expect(different).toContain(first.name);
    expect(different).toContain(second.name);
    expect(different).not.toContain("both finished");
  });
});
