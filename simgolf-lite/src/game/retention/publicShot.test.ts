import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PublicShotKeepsake } from "../../ui/PublicShotKeepsake";
import { I18nContext } from "../../i18n/context";
import { translateCurrent } from "../../i18n/core";
import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD } from "../models/defaults";
import { createPlayerProReferenceCourse } from "../testing/referenceCourse";
import { createLiveState, stepLive } from "../live/simulation";
import { emptyCourseRecords, recordCompletedRound } from "./records";
import { normalizePublicShot, publicShotStatus } from "./publicShot";
import { CURRENT_SAVE_SCHEMA_VERSION, normalizeLoadedSaveResult } from "../../utils/save";
import { sampleRetainedShotMotion } from "../rules/shotMotion";

const fresh = normalizeLoadedSaveResult({ schemaVersion: 6, course: createPlayerProReferenceCourse(), savedAt: 1, world: DEFAULT_WORLD });
if (!fresh.ok) throw Error("Invalid reference course");
const course = fresh.payload.course;
const world = { ...DEFAULT_WORLD, runSeed: 1142 };
const live = createLiveState(course, world, 0);
live.arrivals = live.arrivals.slice(0, 1);
function play() {
  for (let i = 0; i < 2000; i++) {
    const round = stepLive(live, course, .5, world).completedRounds[0];
    if (round) return round;
  }
  throw Error("No public round completed");
}
const round = play();
const record = recordCompletedRound(emptyCourseRecords(), round, world.week, { course, day: 0 });
const shot = record.records.publicShot!;
describe("public record shot", () => {
  it("keeps the exact stroke once, apart from the feed, and never promotes a tie or tournament", () => {
    expect(shot).toBeDefined();
    expect(shot.motion).toEqual(round.shotOutcomes!.find(s => s.id === shot.shotId)?.sharedOutcome?.motion);
    expect(shot.holeId).toBe(round.holeIds![shot.hole - 1]);
    expect(shot.witness).toBeUndefined();
    const card = (motion = true) => renderToStaticMarkup(createElement(I18nContext.Provider, {
      value: { locale: "en", setLocale: () => {}, t: translateCurrent },
      children: createElement(PublicShotKeepsake, { shot: motion ? shot : { ...shot, motion: undefined }, course, reduced: false }),
    }));
    expect(card()).toContain('data-testid="public-shot-replay"');
    expect(card(false)).toContain("Historical shot");
    expect(card(false)).not.toContain("public-shot-replay");
    for (const result of [round, { ...round, golferName: "Tie" }, { ...round, scoreToPar: round.scoreToPar + 1 },
      { ...round, tournamentId: "tour", scoreToPar: round.scoreToPar - 1 }]) {
      const next = recordCompletedRound(record.records, result, world.week, { course, day: 1 });
      expect(next.records.publicShot).toEqual(shot);
    }
  });
  it("reads the original motion after reload without touching the day, score, receipts or RNG", () => {
    const saved = normalizeLoadedSaveResult({ schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, course, savedAt: 1, world, records: record.records });
    if (!saved.ok) throw Error("Failed to load");
    const kept = saved.payload.records!.publicShot!;
    expect(kept).toEqual(shot);
    expect(publicShotStatus(saved.payload.course, kept)).toBe("ready");
    const before = JSON.stringify([world, live, record]);
    expect(sampleRetainedShotMotion(kept.motion, 0)?.point).toEqual(kept.from);
    expect(sampleRetainedShotMotion(kept.motion, 1)?.point).toEqual(kept.rest);
    expect(JSON.stringify([world, live, record])).toBe(before);
  });
  it("separates a redesign and missing or transplanted traces from the surviving facts", () => {
    const edited = { ...course, elevations: course.elevations.map((h, i) => i === 0 ? h + 1 : h) };
    expect(publicShotStatus(edited, shot)).toBe("changed");
    const wrong = { ...shot.motion!, identity: { ...shot.motion!.identity, shotId: "other" } };
    for (const motion of [undefined, wrong]) {
      const facts = normalizePublicShot({ ...shot, motion })!;
      expect(facts.motion).toBeUndefined();
      expect(facts.yards).toBe(shot.yards);
      expect(publicShotStatus(course, facts)).toBe("expired");
    }
    expect(normalizePublicShot({ ...shot, hole: 0 })).toBeUndefined();
  });
});
