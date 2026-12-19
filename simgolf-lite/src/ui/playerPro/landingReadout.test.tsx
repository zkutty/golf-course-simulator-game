import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlayerPlayableRound } from "../../game/models/playerProTypes";
import type { GreenRolloutV1 } from "../../game/greens/greenRollout";
import { withPlayerShotPath, type PlayerShotPreview } from "../../game/playerPro/playerPro";
import { landingReadoutMetrics, placeLandingReadout, type LandingReadoutGeometry } from "./landingReadout";
import { ShotLandingReadout } from "./ShotLandingReadout";
import { createPlayerShotPreviewReceiver } from "./shotPreviewReceiver";
import { I18nContext } from "../../i18n/context";
import { translate } from "../../i18n/core";

function renderReadout(metrics: ReturnType<typeof landingReadoutMetrics>) {
  return renderToStaticMarkup(<I18nContext.Provider value={{ locale: "en", setLocale: () => undefined,
    t: (key, params) => translate("en", key, params) }}><ShotLandingReadout elementRef={null} metrics={metrics} /></I18nContext.Provider>);
}

const round = { phase: "awaiting_shot", ball: { x: 0, y: 0 }, course: { yardsPerTile: 5 } } as PlayerPlayableRound;
function preview(): PlayerShotPreview {
  return { available: true, blocker: null, carryYards: 999, targetYards: 200, dispersionTiles: 1,
    expectedPenalty: 0, landingTerrain: "fairway", risk: "low", recommended: true,
    flightProfile: "standard", sharedOutcome: null, greenRollout: null, automaticPuttingEstimate: null, shotSlope: null,
    expectedFlight: { from: { x: 0, y: 0 }, landing: { x: 30, y: 40 }, apexHeightYards: 20,
      curveOffsetTiles: 0, envelope: [], estimatedRollYards: 4.37 } };
}
const geometry: LandingReadoutGeometry = { landing: { x: 300, y: 240 }, from: { x: 80, y: 400 },
  rollEnd: { x: 340, y: 260 }, flight: [{ x: 80, y: 400 }, { x: 150, y: 170 }, { x: 300, y: 238 }],
  groundPath: [{ x: 300, y: 240 }, { x: 340, y: 260 }] };
const viewport = { width: 800, height: 600 }, label = { width: 118, height: 44 };

describe("landing readout planning values", () => {
  it("matches HUD physical carry and exact unseeded roll, ignoring seeded values", () => {
    const value = preview();
    value.sharedOutcome = { rollYards: 777, carryYards: 888 } as unknown as PlayerShotPreview["sharedOutcome"];
    value.greenRollout = { rollYards: 666 } as GreenRolloutV1;
    expect(landingReadoutMetrics(round, value)).toEqual({ carry: 250, roll: "4.4" });
    const html = renderReadout(landingReadoutMetrics(round, value));
    expect(html).toContain('data-testid="landing-readout-carry">250 yd');
    expect(html).toContain('data-testid="landing-readout-roll">4.4 yd');
    for (const secret of ["999", "777", "888", "666"]) expect(html).not.toContain(secret);
  });

  it("transports the HUD roll estimate and publishes changes even with identical flight coordinates", () => {
    const first = withPlayerShotPath(preview(), null, { path: [], rollYards: 4.37 } as unknown as GreenRolloutV1);
    const next = withPlayerShotPath(preview(), null, { path: [], rollYards: 8.62 } as unknown as GreenRolloutV1);
    const publish = vi.fn(), receive = createPlayerShotPreviewReceiver(publish);
    receive(first); receive(structuredClone(first)); receive(next);
    expect(publish.mock.calls).toEqual([[first], [next]]);
    expect(landingReadoutMetrics(round, next)?.roll).toBe("8.6");
    expect(withPlayerShotPath(first, null, null).expectedFlight?.estimatedRollYards).toBeUndefined();
  });

  it("suppresses putts, blocked, stale, unavailable, non-aiming and unknown estimates", () => {
    const value = preview(), path = value.expectedFlight!;
    const absent = [null, { ...value, available: false }, { ...value, blocker: "restricted" },
      { ...value, impact: { clubId: "putter" } as PlayerShotPreview["impact"] },
      { ...value, expectedFlight: undefined },
      ...[{ groundOnly: true }, { blockedAt: .5 }, { estimatedRollYards: undefined },
        { estimatedRollYards: NaN }, { estimatedRollYards: -1 }, { from: { x: 1, y: 0 } },
        { landing: { x: NaN, y: 40 } }].map(change => ({ ...value, expectedFlight: { ...path, ...change } }))];
    for (const input of absent) expect(landingReadoutMetrics(round, input)).toBeNull();
    expect(landingReadoutMetrics({ ...round, phase: "flight" }, value)).toBeNull();
    expect(renderReadout(null)).toBe("");
    expect(landingReadoutMetrics(round, { ...value, expectedFlight: { ...path, estimatedRollYards: 0 } })).toEqual({ carry: 250, roll: "0.0" });
  });
});

describe("landing readout placement", () => {
  it("stays close to the landing and clear of the ball, flight and roll endpoints", () => {
    const box = placeLandingReadout({ geometry, viewport, label });
    expect(box).not.toBeNull();
    expect(box!.left).toBeGreaterThanOrEqual(8);
    expect(box!.left + box!.width).toBeLessThanOrEqual(viewport.width - 8);
    expect(Math.hypot(box!.left + label.width / 2 - geometry.landing.x, box!.top + label.height / 2 - geometry.landing.y)).toBeLessThan(130);
    for (const point of [geometry.from, geometry.landing, geometry.rollEnd!]) {
      expect(point.x >= box!.left - 6 && point.x <= box!.left + box!.width + 6
        && point.y >= box!.top - 6 && point.y <= box!.top + box!.height + 6).toBe(false);
    }
  });

  it("avoids the shot HUD and bottom navigation at 390px", () => {
    const narrow = { ...geometry, landing: { x: 195, y: 190 }, from: { x: 95, y: 420 }, rollEnd: { x: 220, y: 205 },
      flight: [{ x: 95, y: 420 }, { x: 130, y: 120 }, { x: 195, y: 188 }],
      groundPath: [{ x: 195, y: 190 }, { x: 220, y: 205 }] };
    const box = placeLandingReadout({ geometry: narrow, viewport: { width: 390, height: 844 }, label,
      obstacles: [{ left: 8, top: 450, width: 374, height: 320 }, { left: 0, top: 780, width: 390, height: 64 }] });
    expect(box).not.toBeNull();
    expect(box!.top + box!.height).toBeLessThan(444);
    expect(box!.left).toBeGreaterThanOrEqual(8);
    expect(box!.left + box!.width).toBeLessThanOrEqual(382);
  });

  it("fits the estimates beside a 90% iron shot above the 320px manual slider", () => {
    const from = { x: 17, y: 100 }, landing = { x: 143, y: 166 }, rollEnd = { x: 150, y: 170 };
    const box = placeLandingReadout({
      geometry: { from, landing, rollEnd, flight: [from, { x: 85, y: 105 }, landing], groundPath: [landing, rollEnd] },
      viewport: { width: 274, height: 544 }, label: { width: 101, height: 45 },
      obstacles: [{ left: 10, top: 10, width: 254, height: 52 }, { left: 4, top: 216, width: 266, height: 316 },
        { left: 222, top: 68, width: 38, height: 34 }],
    });
    expect(box).not.toBeNull();
    expect(box!.top + box!.height).toBeLessThanOrEqual(210);
    expect(box!.left + box!.width).toBeLessThanOrEqual(125);
  });

  it("rejects a flight segment crossing a candidate even with endpoints outside the label", () => {
    const clear = { ...geometry, from: { x: 100, y: 240 }, rollEnd: null, flight: [], groundPath: [] };
    const first = placeLandingReadout({ geometry: clear, viewport, label })!;
    const crossing = { ...clear, flight: [{ x: 0, y: first.top + 20 }, { x: 800, y: first.top + 20 }] };
    const next = placeLandingReadout({ geometry: crossing, viewport, label });
    expect(next).not.toEqual(first);
    expect(next).not.toBeNull();
    expect(next!.top > first.top + 26 || next!.top + label.height < first.top + 14).toBe(true);
  });

  it("hides when offscreen or fully occluded and remains deterministic", () => {
    const input = { geometry, viewport, label };
    expect(placeLandingReadout(input)).toEqual(placeLandingReadout(structuredClone(input)));
    expect(placeLandingReadout({ ...input, geometry: { ...geometry, landing: { x: -20, y: 240 } } })).toBeNull();
    expect(placeLandingReadout({ ...input, obstacles: [{ left: 0, top: 0, ...viewport }] })).toBeNull();
  });
});
