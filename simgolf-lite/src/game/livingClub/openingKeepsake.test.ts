import { describe, expect, it } from "vitest";
import { DEFAULT_COURSE, DEFAULT_WORLD } from "../models/defaults";
import { createInvitedPreviewEvidence } from "../onboarding/invitedPreview";
import { compareOpening, freezeOpeningContext, newOpeningDemo, retestOpening } from "../onboarding/openingDemo";
import {
  createOpeningKeepsake, loadOpeningKeepsake, openingKeepsakeLocation, OPENING_KEEPSAKE_BYTE_CAP,
  recallsOpeningKeepsake, removeOpeningKeepsake, saveOpeningKeepsake,
} from "./openingKeepsake";

function previewFixture(deltas: number[] = []) {
  const course = structuredClone(DEFAULT_COURSE);
  const world = structuredClone(DEFAULT_WORLD);
  for (let x = 12; x <= 30; x++) course.tiles[12 * course.width + x] = "fairway";
  course.tiles[12 * course.width + 12] = "tee";
  for (let y = 11; y <= 13; y++) for (let x = 29; x <= 31; x++) course.tiles[y * course.width + x] = "green";
  course.holes[0] = { ...course.holes[0], tee: { x: 12, y: 12 }, green: { x: 30, y: 12 }, parMode: "MANUAL", parManual: 3 };
  const baseline = createInvitedPreviewEvidence(course, world)!;
  const laterCourse = { ...course, tiles: course.tiles.slice() };
  laterCourse.tiles[0] = laterCourse.tiles[0] === "rough" ? "fairway" : "rough";
  const candidate = retestOpening(laterCourse, world, baseline)!;
  // Isolate different observed outcomes while retaining the real cohort and
  // geometry from the same solver.
  candidate.group = baseline.group.map((golfer, index) => ({ ...golfer, strokes: golfer.strokes + (deltas[index] ?? 0) }));
  const opening = { ...newOpeningDemo(), candidate, comparison: compareOpening(baseline, candidate, freezeOpeningContext(baseline), 120) };
  return { course: laterCourse, world, baseline, opening };
}

function fakeStorage() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, raw: string) => { values.set(key, raw); },
    removeItem: (key: string) => { values.delete(key); },
  };
  return { values, storage };
}

describe("first-fairway club-book memory", () => {
  it.each([
    [[-1, 0], "better"], [[1, 0], "worse"], [[0, 0], "unchanged"], [[1, -1], "split"],
  ] as const)("retains the actual comparison %j as %s", (deltas, outcome) => {
    const { course, world, baseline, opening } = previewFixture([...deltas]);
    const retained = createOpeningKeepsake(course, world, baseline, opening, 123);
    expect(retained).toMatchObject({
      version: 1, outcome, courseName: baseline.courseName, courseId: "course-primary", holeId: baseline.holeId, holeNumber: 1,
      golferId: baseline.group[0].id, golferName: baseline.group[0].name, savedAt: 123,
      strokesBefore: baseline.group[0].strokes, strokesAfter: baseline.group[0].strokes + deltas[0],
    });
    expect(createOpeningKeepsake(course, world, baseline, { ...opening, comparison: undefined }, 123)).toBeNull();
    expect(createOpeningKeepsake({ ...course, name: "A different course" }, world, baseline, opening, 123)).toBeNull();
  });

  it("opts in to one private text entry, survives reload, ignores duplicates and supports removal", () => {
    const input = previewFixture([1]);
    const { course, world, baseline, opening } = input;
    const before = structuredClone(input);
    const { storage, values } = fakeStorage();
    const retained = createOpeningKeepsake(course, world, baseline, opening, 123)!;
    expect(loadOpeningKeepsake(storage)).toBeNull();
    expect(values.size).toBe(0);
    expect(saveOpeningKeepsake(retained, storage)).toBe(true);
    // A later reader begins with persisted data only.
    const reloaded = fakeStorage();
    for (const [key, raw] of values) reloaded.storage.setItem(key, raw);
    expect(loadOpeningKeepsake(reloaded.storage)).toEqual(retained);
    expect(values.size).toBe(1);
    expect([...values.values()][0]).not.toContain("data:image");
    expect(saveOpeningKeepsake({ ...retained, savedAt: 999 }, storage)).toBe(true);
    expect(loadOpeningKeepsake(storage)?.savedAt).toBe(123);
    expect(removeOpeningKeepsake(storage)).toBe(true);
    expect(loadOpeningKeepsake(storage)).toBeNull();
    expect(input).toEqual(before);
  });

  it("replaces only on a deliberate save and preserves the prior entry on quota or size failure", () => {
    const { course, world, baseline, opening } = previewFixture();
    const { storage, values } = fakeStorage();
    const retained = createOpeningKeepsake(course, world, baseline, opening, 123)!;
    const replacement = { ...retained, retestPreviewId: "new-candidate", savedAt: 456 };
    expect(saveOpeningKeepsake(retained, storage)).toBe(true);
    const quota = { ...storage, setItem: () => { throw new DOMException("Quota", "QuotaExceededError"); } };
    expect(saveOpeningKeepsake(replacement, quota)).toBe(false);
    expect(loadOpeningKeepsake(storage)).toEqual(retained);
    expect(saveOpeningKeepsake({ ...replacement, courseName: "⛳".repeat(OPENING_KEEPSAKE_BYTE_CAP / 2) }, storage)).toBe(false);
    expect(loadOpeningKeepsake(storage)).toEqual(retained);
    expect(saveOpeningKeepsake(replacement, storage)).toBe(true);
    expect(loadOpeningKeepsake(storage)).toEqual(replacement);
    expect(values.size).toBe(1);

    const [key] = values.keys();
    values.set(key, JSON.stringify({ version: 0, data: "outdated" }));
    expect(loadOpeningKeepsake(storage)).toBeNull();
  });

  it("keeps the original result after terrain changes and revisits only the same retained hole and run", () => {
    const { course, world, baseline, opening } = previewFixture([1]);
    const entry = createOpeningKeepsake(course, world, baseline, opening, 123)!;
    const changed = { ...course, name: "Renamed course", tiles: course.tiles.map(() => "rough" as const) };
    expect(openingKeepsakeLocation(entry, changed, world, baseline.id)).toEqual({ courseId: entry.courseId, holeId: entry.holeId });
    expect(entry).toMatchObject({ courseName: baseline.courseName, outcome: "worse" });
    expect(openingKeepsakeLocation(entry, changed, { ...world, runSeed: world.runSeed + 1 }, baseline.id)).toBeNull();
    expect(openingKeepsakeLocation(entry, changed, world)).toBeNull();
    expect(openingKeepsakeLocation(entry, { ...changed, holes: changed.holes.slice(1) }, world, baseline.id)).toBeNull();
  });

  it("only recalls a different visit of a matched private golfer on the same course and hole", () => {
    const { course, world, baseline, opening } = previewFixture();
    const kept = createOpeningKeepsake(course, world, baseline, opening, 123)!;
    const current = { ...kept, retestPreviewId: `${kept.retestPreviewId}:another-visit` };
    expect(recallsOpeningKeepsake(kept, kept, baseline)).toBe(false);
    expect(recallsOpeningKeepsake(kept, current, baseline)).toBe(true);
    expect(recallsOpeningKeepsake(kept, { ...current, courseId: "another-routing" }, baseline)).toBe(false);
    expect(recallsOpeningKeepsake(kept, current, {
      ...baseline, group: baseline.group.map((golfer) => ({ ...golfer, id: `paid-${golfer.id}` })),
    })).toBe(false);
  });
});
