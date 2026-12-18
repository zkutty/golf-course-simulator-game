import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { AudioReactContext, type AudioContextValue } from "../audio/audioContext";
import { translate } from "../i18n/core";
import { I18nContext } from "../i18n/context";
import { DEFAULT_COURSE, DEFAULT_WORLD } from "../game/models/defaults";
import type { Course, Hole, Terrain } from "../game/models/types";
import * as scoring from "../game/sim/holes";
import { scoreCourseHoles } from "../game/sim/holes";
import { computeAutoPar, computeHoleDistanceTiles } from "../game/sim/holeMetrics";
import { DEFAULT_LEGACY } from "../utils/legacy";
import { HUD } from "./HUD";

const audio: AudioContextValue = {
  unlock: async () => undefined,
  setMusicContext: async () => undefined,
  setSurface: () => undefined,
  setMusicOverride: async () => undefined,
  playSfx: async () => undefined,
  playSting: async () => undefined,
  setAmbientMix: () => undefined,
  setPaused: () => undefined,
  testChannel: () => undefined,
  setVolumes: () => undefined,
  syncVolumes: () => undefined,
  getVolumes: () => ({
    masterVolume: 0,
    musicVolume: 0,
    ambienceVolume: 0,
    sfxVolume: 0,
    masterMuted: false,
    muteWhenHidden: false,
  }),
};

function courseWithFirstHole(hole: Hole): Course {
  return {
    ...DEFAULT_COURSE,
    tiles: Array.from({ length: DEFAULT_COURSE.width * DEFAULT_COURSE.height }, () => "fairway" as const),
    elevations: Array(DEFAULT_COURSE.width * DEFAULT_COURSE.height).fill(0),
    holes: [hole, ...DEFAULT_COURSE.holes.slice(1)],
  };
}

function firstHole(overrides: Partial<Hole> = {}): Hole {
  return {
    ...DEFAULT_COURSE.holes[0],
    tee: { x: 10, y: 10 },
    green: { x: 44, y: 14 },
    ...overrides,
  };
}

function compactWaterRingCourse(radius: number): Course {
  const width = 20;
  const height = 20;
  const hole = firstHole({ tee: { x: 1, y: 10 }, green: { x: 18, y: 10 } });
  const tiles: Terrain[] = Array.from({ length: width * height }, () => "fairway");
  for (let y = hole.green!.y - radius; y <= hole.green!.y + radius; y++) {
    for (let x = hole.green!.x - radius; x <= hole.green!.x + radius; x++) {
      if (x >= 0 && y >= 0 && x < width && y < height && (x !== hole.green!.x || y !== hole.green!.y)) tiles[y * width + x] = "water";
    }
  }
  tiles[hole.green!.y * width + hole.green!.x] = "green";
  return {
    ...DEFAULT_COURSE,
    width,
    height,
    tiles,
    elevations: Array(width * height).fill(0),
    holes: [hole, ...DEFAULT_COURSE.holes.slice(1)],
    yardsPerTile: 1,
  };
}

function renderParLabels(course: Course, activeHoleIndex = 0, overrides: Partial<ComponentProps<typeof HUD>> = {}) {
  const props: ComponentProps<typeof HUD> = {
    course,
    world: DEFAULT_WORLD,
    terrainBrushWidth: 1,
    setTerrainBrushWidth: () => undefined,
    onUndoTerrain: () => undefined,
    onRedoTerrain: () => undefined,
    setGreenFee: () => undefined,
    setMaintenance: () => undefined,
    setGreenProgram: () => undefined,
    editorMode: "PAINT",
    setEditorMode: () => undefined,
    onEnterDesignMode: () => undefined,
    startWizard: () => undefined,
    buildingType: "pro_shop",
    setBuildingType: () => undefined,
    concessionTypes: [],
    decorationKind: "bench",
    setDecorationKind: () => undefined,
    decorationRotation: 0,
    setDecorationRotation: () => undefined,
    decorationSpan: 1,
    setDecorationSpan: () => undefined,
    decorationAction: "place",
    setDecorationAction: () => undefined,
    onConfigureBuilding: () => undefined,
    onUpgradeCartRental: () => undefined,
    activeHoleIndex,
    setActiveHoleIndex: () => undefined,
    wizardStep: "TEE",
    draftTee: null,
    draftGreen: null,
    onAdditionalTees: () => undefined,
    onWizardNextHole: () => undefined,
    setActiveHoleParMode: () => undefined,
    setActiveHoleParManual: () => undefined,
    onUpgradeStaff: () => undefined,
    onUpgradeMarketing: () => undefined,
    staffUpgradeCost: null,
    marketingUpgradeCost: null,
    canUpgradeStaff: false,
    canUpgradeMarketing: false,
    onSave: () => undefined,
    onLoad: () => undefined,
    onResetSave: () => undefined,
    viewMode: "ARCHITECT",
    setViewMode: () => undefined,
    onFlyover: () => undefined,
    isBankrupt: false,
    onTakeBridgeLoan: () => undefined,
    onTakeExpansionLoan: () => undefined,
    legacy: DEFAULT_LEGACY,
    onUnlockFlagColor: () => undefined,
    onSelectFlagColor: () => undefined,
    showShotPlan: false,
    setShowShotPlan: () => undefined,
    onOpenGolfopedia: () => undefined,
    onStartTutorial: () => undefined,
    ...overrides,
  };
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: "en", setLocale: () => undefined, t: (key, params) => translate("en", key, params) }}>
      <AudioReactContext.Provider value={audio}>
        <HUD {...props} />
      </AudioReactContext.Provider>
    </I18nContext.Provider>,
  );
}

describe("Cart Rental pricing and tiers", () => {
  const cartRental = { id: "rental-verified", type: "cart_rental", tier: 1, x: 4, y: 6 } as const;
  const operatingWorld = { ...DEFAULT_WORLD, reputation: 85, cash: 10_000 };

  it("quotes the next paid tier and sends prices to the operating panel while other concessions keep their controls", () => {
    const course = {
      ...DEFAULT_COURSE,
      buildings: [cartRental, { type: "pro_shop" as const, x: 7, y: 6 }],
    };
    const markup = renderParLabels(course, 0, { editorMode: "BUILDING", world: operatingWorld });
    expect(markup).toContain('data-testid="cart-rental-controls" data-building-id="rental-verified"');
    expect(markup).toContain("Current tier: 1");
    const button = markup.match(/<button[^>]*data-testid="cart-rental-upgrade"[^>]*>([^<]+)<\/button>/);
    expect(button?.[1]).toBe("Upgrade to tier 2 for $4,000");
    expect(button?.[0]).not.toContain('disabled=""');
    expect(markup).toContain("Manage rental prices in Operate → Mobility.");
    expect(markup).not.toContain('aria-label="Cart Rental tier"');
    expect(markup).not.toContain('aria-label="Cart Rental price"');
    expect(markup).toContain('aria-label="Pro Shop tier"');
    expect(markup).toContain('aria-label="Pro Shop price"');
  });

  it.each([
    { tier: 1, reputation: 64, cash: 10_000, isBankrupt: false, label: "Upgrade to tier 2 for $4,000", reason: "Unlocks at 65 reputation." },
    { tier: 2, reputation: 84, cash: 10_000, isBankrupt: false, label: "Upgrade to tier 3 for $9,000", reason: "Unlocks at 85 reputation." },
    { tier: 2, reputation: 85, cash: 8_999, isBankrupt: false, label: "Upgrade to tier 3 for $9,000", reason: "Not enough cash for this upgrade." },
    { tier: 1, reputation: 85, cash: 10_000, isBankrupt: true, label: "Upgrade to tier 2 for $4,000", reason: "Upgrades are unavailable during bankruptcy." },
    { tier: 3, reputation: 85, cash: 10_000, isBankrupt: false, label: "Maximum tier reached", reason: "" },
  ] as const)("disables the tier $tier control with the applicable restriction ($reason)", ({ tier, reputation, cash, isBankrupt, label, reason }) => {
    const course = { ...DEFAULT_COURSE, buildings: [{ ...cartRental, tier }] };
    const markup = renderParLabels(course, 0, { editorMode: "BUILDING", world: { ...operatingWorld, reputation, cash, isBankrupt } });
    const button = markup.match(/<button[^>]*data-testid="cart-rental-upgrade"[^>]*>([^<]+)<\/button>/);
    expect(button?.[1]).toBe(label);
    expect(button?.[0]).toContain('disabled=""');
    if (reason) expect(markup).toContain(reason);
  });
});

function parLabel(markup: string, testId: "active-hole-summary-par" | "active-hole-distance-par") {
  const match = markup.match(new RegExp(`<span data-testid="${testId}">([^<]*?)([345])</span>`));
  if (!match) throw new Error(`Missing ${testId} label in rendered HUD.`);
  return Number(match[2]);
}

function testIdText(markup: string, testId: string) {
  const match = markup.match(new RegExp(`<[^>]+data-testid="${testId}"[^>]*>([\\s\\S]*?)</(?:span|div)>`));
  if (!match) throw new Error(`Missing ${testId} in rendered HUD.`);
  return match[1].replace(/<[^>]+>/g, "");
}

function retiredStraightDistanceDetail(course: Course) {
  const hole = course.holes[0];
  const straightDistance = hole.tee && hole.green ? computeHoleDistanceTiles(hole.tee, hole.green) : null;
  return `${translate("en", "auto.ui.hud.par")}${straightDistance == null ? 4 : computeAutoPar(straightDistance)}`;
}

// SSR cannot click a disclosure. The shot-plan tutorial exposes the same
// requested Details content while keeping its full par-authority assertions.
function renderParDetails(course: Course, activeHoleIndex = 0) {
  return renderParLabels(course, activeHoleIndex, { tutorialTarget: "shot-plan" });
}

it("shows scored par and practice eligibility without solving the closed inspector", () => {
  const selected = vi.spyOn(scoring, "scoreSelectedCourseHole");
  try {
    const course = courseWithFirstHole(firstHole());
    const compact = renderParLabels(course, 0, { onPracticeHole: () => undefined });
    expect(compact).toContain("342 yd · Par 4");
    expect(compact).toContain('data-testid="design-play-hole"');
    expect(selected).not.toHaveBeenCalled();
    expect(renderParDetails(course)).toContain('data-testid="active-hole-summary-par"');
    expect(selected).toHaveBeenCalledOnce();
  } finally {
    selected.mockRestore();
  }
});

describe("ZK-1184 first-hole editor par authority", () => {
  it("keeps the 342-yard guided-hole regression fixture on the scored par, not the retired straight-distance threshold", () => {
    const course = courseWithFirstHole(firstHole());
    const straightDistance = computeHoleDistanceTiles(course.holes[0].tee!, course.holes[0].green!);
    const scoredPar = scoreCourseHoles(course).holes[0].par;

    expect(Math.round(straightDistance * course.yardsPerTile)).toBe(342);
    expect(computeAutoPar(straightDistance)).toBe(5);
    // At 342 yards the registered clubs now require a second shot.
    expect(scoredPar).toBe(4);

    const markup = renderParDetails(course);
    // This is the visible value produced by origin/develop's former distance
    // line. Assert it before test-only selectors so the regression remains
    // red against that baseline rather than merely missing a new attribute.
    expect(retiredStraightDistanceDetail(course)).toBe("• Par:5");
    expect(markup).not.toContain(retiredStraightDistanceDetail(course));
    expect(markup).toContain("• Par:4");
    expect(parLabel(markup, "active-hole-summary-par")).toBe(scoredPar);
    expect(parLabel(markup, "active-hole-distance-par")).toBe(scoredPar);
    expect(testIdText(markup, "active-hole-summary-auto-par")).toContain("Auto Par 4");
    expect(testIdText(markup, "active-hole-auto-par-explanation")).toContain("Auto Par 4");
    expect(testIdText(markup, "hole-list-par-0")).toBe("4");
  });

  it.each([
    { course: courseWithFirstHole(firstHole({ tee: { x: 10, y: 10 }, green: { x: 17, y: 10 } })), expectedPar: 3 },
    { course: compactWaterRingCourse(1), expectedPar: 4 },
    { course: compactWaterRingCourse(4), expectedPar: 5 },
  ])("renders each auto-derived scored par through summary, detail, list, and explanation", ({ course, expectedPar }) => {
    const scoredPar = scoreCourseHoles(course).holes[0].par;
    const markup = renderParDetails(course);

    expect(scoredPar).toBe(expectedPar);
    expect(parLabel(markup, "active-hole-summary-par")).toBe(scoredPar);
    expect(parLabel(markup, "active-hole-distance-par")).toBe(scoredPar);
    expect(testIdText(markup, "hole-list-par-0")).toBe(String(scoredPar));
    expect(testIdText(markup, "active-hole-summary-auto-par")).toContain(`Auto Par ${scoredPar}`);
    expect(testIdText(markup, "active-hole-auto-par-explanation")).toContain(`Auto Par ${scoredPar}`);
    expect(markup).toContain("(auto)");
  });

  it("keeps a manual selection while exposing the current Auto Par recommendation", () => {
    const manualCourse = courseWithFirstHole(firstHole({ parMode: "MANUAL", parManual: 5 }));
    const markup = renderParDetails(manualCourse);

    expect(parLabel(markup, "active-hole-summary-par")).toBe(5);
    expect(parLabel(markup, "active-hole-distance-par")).toBe(5);
    expect(testIdText(markup, "hole-list-par-0")).toBe("5");
    expect(testIdText(markup, "active-hole-summary-auto-par")).toContain("Auto Par 4");
    expect(testIdText(markup, "active-hole-auto-par-explanation")).toContain("Auto Par 4");
    expect(markup).toContain("(manual)");
    expect(markup).toContain("Manual");
  });

  it("keeps active-hole labels and recommendation scoped to the selected hole while retaining both scorecard values", () => {
    const firstHoleCourse = compactWaterRingCourse(1);
    const secondHole = firstHole({
      id: "hole-2",
      name: "Hole 2",
      tee: { x: 1, y: 2 },
      green: { x: 5, y: 2 },
      parMode: "MANUAL",
      parManual: 5,
    });
    const course = {
      ...firstHoleCourse,
      holes: [firstHoleCourse.holes[0], secondHole, ...DEFAULT_COURSE.holes.slice(2)],
    };
    const scored = scoreCourseHoles(course).holes;
    const firstSelected = renderParDetails(course, 0);
    const secondSelected = renderParDetails(course, 1);

    expect(scored[0]).toMatchObject({ par: 4, autoPar: 4 });
    expect(scored[1]).toMatchObject({ par: 5, autoPar: 3 });

    expect(parLabel(firstSelected, "active-hole-summary-par")).toBe(4);
    expect(parLabel(firstSelected, "active-hole-distance-par")).toBe(4);
    expect(testIdText(firstSelected, "active-hole-auto-par-explanation")).toContain("Auto Par 4");
    expect(firstSelected).toContain("(auto)");
    expect(testIdText(firstSelected, "hole-list-par-0")).toBe("4");
    expect(testIdText(firstSelected, "hole-list-par-1")).toBe("5");

    expect(parLabel(secondSelected, "active-hole-summary-par")).toBe(5);
    expect(parLabel(secondSelected, "active-hole-distance-par")).toBe(5);
    expect(testIdText(secondSelected, "active-hole-auto-par-explanation")).toContain("Auto Par 3");
    expect(secondSelected).toContain("(manual)");
    expect(testIdText(secondSelected, "hole-list-par-0")).toBe("4");
    expect(testIdText(secondSelected, "hole-list-par-1")).toBe("5");
  });

  it("re-reads the current scored par after a tee/pin change and keeps incomplete states explicit", () => {
    const course = compactWaterRingCourse(1);
    const movedCourse = {
      ...course,
      holes: [{ ...course.holes[0], green: { x: 5, y: 10 } }, ...course.holes.slice(1)],
    };
    const incompleteAutoCourse = courseWithFirstHole(firstHole({ tee: null, green: null }));
    const incompleteManualCourse = courseWithFirstHole(firstHole({ tee: null, green: null, parMode: "MANUAL", parManual: 3 }));

    expect(scoreCourseHoles(course).holes[0].par).toBe(4);
    expect(scoreCourseHoles(movedCourse).holes[0].par).toBe(3);
    expect(parLabel(renderParDetails(course), "active-hole-distance-par")).toBe(4);
    expect(parLabel(renderParDetails(movedCourse), "active-hole-distance-par")).toBe(3);

    const incompleteAuto = renderParDetails(incompleteAutoCourse);
    const incompleteManual = renderParDetails(incompleteManualCourse);
    // Incomplete holes keep manual par controls inside requested Details, but
    // never show a fabricated yardage/par or missing-marker error in the card.
    for (const markup of [incompleteAuto, incompleteManual]) {
      expect(markup).not.toContain('data-testid="active-hole-distance-par"');
      expect(markup).not.toContain('data-testid="active-hole-summary-par"');
      expect(markup).toContain('data-testid="design-hole-status">Hole 1 · Unfinished');
      expect(testIdText(markup, "active-hole-auto-par-explanation")).toBe("Auto Par 4");
    }
    expect(incompleteManual).toContain("Manual");
  });
});


describe("unified design sidebar", () => {
  it.each(["COZY", "ARCHITECT"] as const)("keeps Details closed independently of the %s grid preference", (viewMode) => {
    const course = courseWithFirstHole(firstHole());
    const markup = renderParLabels(course, 0, { viewMode });
    const par = scoreCourseHoles(course).holes[0].par;
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain(`Hole 1 · 342 yd · Par ${par}`);
    expect(markup).not.toContain('data-testid="active-hole-summary-par"');
    expect(markup).not.toContain("Hole Wizard");
    expect(markup).not.toMatch(/>Cozy<|>Architect</);
    expect(markup).toContain("New hole");
    expect(markup).toContain("Move tee");
    expect(markup).toContain("Move flag");
    expect(markup).toContain("1 / 9 built");
  });

  it("keeps supplied practice actions after saving into paint mode", () => {
    const markup = renderParLabels(courseWithFirstHole(firstHole()), 0, {
      editorMode: "PAINT", wizardStep: "CONFIRM",
      wizardActions: <button>Open free practice</button>,
    });
    expect(markup.match(/Open free practice/g)).toHaveLength(1);
    expect(markup).toContain("New hole");
  });

  it.each([
    { wizardStep: "TEE" as const, draftTee: null, status: "Place tee" },
    { wizardStep: "GREEN" as const, draftTee: { x: 10, y: 10 }, status: "Place flag" },
  ])("shows one contextual $status prompt during a draft", ({ wizardStep, draftTee, status }) => {
    const markup = renderParLabels(courseWithFirstHole(firstHole({ tee: null, green: null })), 0, {
      editorMode: "HOLE_WIZARD", wizardStep, draftTee, onWizardCancel: () => undefined,
    });
    expect(markup).toContain(`data-testid="design-hole-status">Hole 1 · ${status}`);
    expect(markup).not.toContain("missing tee/green");
    expect(markup).not.toContain("Auto Par");
    expect(markup).not.toContain("Hole Setup Wizard");
    expect(markup).toContain("Cancel");
  });
});
