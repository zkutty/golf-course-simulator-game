import { Graphics, type Texture } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_COURSE } from "../../../game/models/defaults";
import type { OpeningPlaybackFrame } from "../../../game/onboarding/openingDemo";
import { canvas } from "../../../game/render/golferInk.mjs";
import { ISO_ROTATIONS, tileCenterIso } from "../../../game/render/iso";
import { openingGolferPose, type OpeningGround } from "../../../game/render/openingGolfers";
import { openingGolferKit } from "../../openingGolferKit";
import { createOpeningGolfers } from "./openingGolferArt";
import { paintGreenResponse, paintBagPickup, paintPracticeGolfer, PRACTICE_FRAME } from "./practiceGolferInk";

const from = { x: 6, y: 7 }, landing = { x: 14, y: 4 };
const marker: OpeningPlaybackFrame = {
  previewId: "sample", golferId: "guest0", golferName: "Lee", shotId: "drive",
  shot: { id: "drive", shotNumber: 1, intent: "safe", club: "Driver", from, landing, rest: landing,
    lieAfter: "green", penaltyStrokes: 0 },
  index: 0, total: 2, progress: 0, addressProgress: 0, transferProgress: 0,
  golfer: from, ball: from, landing, rest: landing, complete: false,
  partner: { golferId: "guest1", position: { x: 7.2, y: 7 } },
};
const ground: OpeningGround = { rotation: 0, surfaceHeightAt: () => 0, walkable: () => true };
const { width, height, cx, cy, scale } = PRACTICE_FRAME;

describe("articulated practice figures", () => {
  it.each(ISO_ROTATIONS)("fits the complete club arc and meets the retained ball across slopes at %i°", rotation => {
    // The strict painter throws even for a single out-of-bounds ink pixel.
    const p = canvas(width, height);
    for (const slope of [-1, 0, 1]) for (const club of ["Driver", "Sand Wedge", "Putter"]) {
      const view = { ...ground, rotation, surfaceHeightAt: (x: number, y: number) => slope * (x + y) };
      for (let direction = 0; direction < 8; direction++) {
        const angle = direction * Math.PI / 4;
        const end = { x: from.x + Math.cos(angle) * 4, y: from.y + Math.sin(angle) * 4 };
        const shot = { ...marker.shot, landing: end, rest: end, club };
        for (const [addressProgress, progress] of [[0, 0], [.72, 0], [.85, 0], [1, 0], [1, .095], [1, .45]]) {
          const a = openingGolferPose({ ...marker, shot, addressProgress, progress }, view, "striker", false, 4);
          paintPracticeGolfer(p, a, openingGolferKit("guest0"), 0, undefined, false);
          if (addressProgress !== 1 || progress) continue;
          const ball = tileCenterIso(from.x, from.y, view.surfaceHeightAt(from.x + .5, from.y + .5), rotation);
          const x = Math.round(cx + (ball.x - a.center.x) / scale);
          const y = Math.round(cy + (ball.y - 4 - a.center.y) / scale);
          expect(p.pixels[y * width + x]).not.toBe(0);
        }
      }
    }
  });

  it("stows the club and retires the last reaction on a detour, even when paused mid-step", () => {
    const frame = { ...marker, progress: 1, transferProgress: .1, resultReaction: "pleased" as const };
    const trip = { point: { x: 12, y: 3 }, forward: { x: 1, y: 0 }, moving: true, distance: 4.7 };
    const actor = (moving: boolean, reduced = false) =>
      openingGolferPose(frame, ground, "striker", reduced, 4, null, undefined, { ...trip, moving });
    expect(actor(true)).toMatchObject({ gait: 1, club: null, foot: trip.point, reaction: null });
    expect(actor(false).bag).toBeTruthy();
    expect(actor(true, true).feet).toEqual(actor(false).feet);
    const p = canvas(width, height);
    const a = actor(false);
    for (const served of [false, true]) {
      paintPracticeGolfer(p, a, openingGolferKit("guest0"), 0,
        { x: a.center.x + 10, y: a.center.y - 21, reach: 1 }, served);
      expect(p.pixels.includes(0x60cbe3)).toBe(served);
    }
    expect(openingGolferPose(marker, ground, "striker", false, 4).club).not.toBeNull();
  });

  it("keeps one texture per identity across role swaps, reuses held frames and disposes both surfaces", () => {
    const ink = new Graphics(), pair = createOpeningGolfers();
    const drawTexture = vi.spyOn(ink, "texture");
    const draw = (m: OpeningPlaybackFrame) => {
      ink.clear();
      drawTexture.mockClear();
      const actors = pair.draw(ink, { course: DEFAULT_COURSE, effectiveTiles: DEFAULT_COURSE.tiles,
        rotation: 0, surfaceHeightAt: ground.surfaceHeightAt, reducedMotion: false, openingMarker: m }, 4, { kitIds: ["guest0", "guest1"] })!;
      return new Map(actors.map((a, i) => [a.golferId, drawTexture.mock.calls[i][0] as Texture]));
    };
    const original = draw(marker);
    const first = original.get("guest0")!, other = original.get("guest1")!;
    expect(first).not.toBe(other);
    const update = vi.spyOn(first.source, "update");
    draw(marker);
    expect(update).not.toHaveBeenCalled();
    const swapped = draw({ ...marker, golferId: "guest1", partner: { golferId: "guest0", position: from } });
    expect(swapped.get("guest0")).toBe(first);
    expect(swapped.get("guest1")).toBe(other);
    expect(update).toHaveBeenCalledOnce();
    draw({ ...marker, partner: undefined });
    expect(other.destroyed).toBe(true);
    expect(first.destroyed).toBe(false);
    pair.clear();
    expect(first.destroyed).toBe(true);
    ink.destroy();
  });
});

it("plants the bag until the hand catches the strap, then lifts it to the shoulder", () => {
  const p = canvas(width, height);
  for (const variant of [0, 1, 2]) {
    for (const dx of [-22, 22]) for (const dy of [-11, 11]) {
      const base: [number, number] = [cx + dx, cy + dy];
      const start = paintBagPickup(p, base, 0, variant);
      expect(start.heel).toEqual(base);
      const catchBag = paintBagPickup(p, base, .34, variant);
      expect(catchBag.heel).toEqual(base);
      expect(Math.hypot(catchBag.hand[0] - catchBag.rim[0], catchBag.hand[1] - catchBag.rim[1])).toBeLessThan(4);
      const halfway = paintBagPickup(p, base, .7, variant);
      const end = paintBagPickup(p, base, 1, variant);
      expect(halfway.heel[1]).toBeLessThan(base[1]);
      expect(end.heel[1]).toBeLessThan(halfway.heel[1]);
      expect(p.pixels.some(Boolean)).toBe(true);
    }
  }
});

it("brings both palms together twice and raises one glove on a miss in each view", () => {
  const p = canvas(width, height);
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const variant of [0, 1, 2]) {
    const pose = (t: number) => paintGreenResponse(p, "clap", t, { x, y }, variant);
    for (const t of [.2 + .5 / 3.6, .2 + 1.5 / 3.6]) {
      const [a, b] = pose(t);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(3);
    }
    const [left, right] = pose(.2 + 1 / 3.6);
    expect(right[0] - left[0]).toBeGreaterThan(14);
    const [glove, bare] = paintGreenResponse(p, "wince", .5, { x, y }, variant);
    expect(bare[1] - glove[1]).toBeGreaterThan(20);
    const [high, low] = paintGreenResponse(p, "salute", .5, { x, y }, variant);
    const [a, b] = paintGreenResponse(p, "nod", .5, { x, y }, variant);
    expect(low[1] - high[1]).toBeGreaterThan(30);
    expect(Math.abs(a[1] - b[1])).toBeLessThan(3);
    expect(pose(0)).toEqual(pose(1));
  }
});
