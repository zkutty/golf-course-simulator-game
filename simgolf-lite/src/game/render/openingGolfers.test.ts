import { describe, expect, it } from "vitest";
import type { OpeningPlaybackFrame } from "../onboarding/openingDemo";
import { ISO_ROTATIONS, tileCenterIso } from "./iso";
import { openingGolferPose, openingStroke, type OpeningGround } from "./openingGolfers";

const from = { x: 6, y: 7 };
const landing = { x: 14, y: 9 };
const rest = { x: 16, y: 10 };
const marker: OpeningPlaybackFrame = {
  previewId: "preview", golferId: "preview-golfer:1", golferName: "A", shotId: "first",
  shot: { id: "first", shotNumber: 1, intent: "safe", club: "Driver", from, landing, rest, lieAfter: "fairway", penaltyStrokes: 0 },
  index: 0, total: 2, progress: 0, addressProgress: 0, transferProgress: 0,
  golfer: from, ball: from, landing, rest, complete: false,
  partner: { golferId: "preview-golfer:2", position: from },
};
const ground: OpeningGround = { surfaceHeightAt: (x, y) => .15 * x - .09 * y, rotation: 0, walkable: () => true };
const pose = (patch: Partial<OpeningPlaybackFrame>, reduced = false) =>
  openingGolferPose({ ...marker, ...patch }, ground, "striker", reduced, 4);

describe("opening pair", () => {
  it.each(ISO_ROTATIONS)("plants both shoes and meets the ball at launch on sloped ground at %i°", rotation => {
    for (const club of ["Driver", "Pitching Wedge", "Chip", "Putter"]) {
      for (let i = 0; i < 8; i++) {
        const aim = { x: from.x + Math.cos(i * Math.PI / 4), y: from.y + Math.sin(i * Math.PI / 4) };
        const frame = { ...marker, shot: { ...marker.shot, club, landing: aim, rest: aim } };
        const sample = (addressProgress: number, progress = 0) =>
          openingGolferPose({ ...frame, addressProgress, progress }, { ...ground, rotation }, "striker", false, 4);
        const impact = sample(1);
        const ball = tileCenterIso(from.x, from.y, ground.surfaceHeightAt(from.x + .5, from.y + .5), rotation);
        expect(impact.club?.x).toBeCloseTo(ball.x, 8);
        expect(impact.club?.y).toBeCloseTo(ball.y - 4, 8);
        for (const other of [sample(0), sample(.72), sample(1, .11), sample(1, .8)]) {
          expect(other.center).toEqual(impact.center);
          expect(other.feet.map(leg => leg.ankle)).toEqual(impact.feet.map(leg => leg.ankle));
        }
      }
    }
  });
  it("chooses a single unobstructed waiting spot across cameras without putting the partner on the ball", () => {
    for (let i = 0; i < 16; i++) {
      const aim = { x: from.x + Math.cos(i * Math.PI / 8), y: from.y + Math.sin(i * Math.PI / 8) };
      const frame = { ...marker, shot: { ...marker.shot, landing: aim } };
      const views = ISO_ROTATIONS.map(rotation => {
        const view = { ...ground, rotation };
        const striker = openingGolferPose(frame, view, "striker", false, 4);
        const partner = openingGolferPose(frame, view, "partner", false, 4);
        expect(Math.abs(partner.center.x - striker.center.x)).toBeGreaterThan(11);
        expect(Math.abs(partner.center.x - striker.club!.x)).toBeGreaterThan(11);
        expect(partner.bag).not.toBeNull();
        expect(striker.bag).toBeNull();
        return partner.foot;
      });
      for (const p of views) expect(p).toEqual(views[0]);
    }
  });
  it("releases only the trailing shoe on a supported post-rest step", () => {
    const start = pose({ progress: 1 });
    const finish = pose({ progress: 1, transferProgress: 1, resultReaction: "pleased" });
    expect(finish.reaction).toBeNull();
    expect(finish.feet[1].ankle.x).toBeCloseTo(start.feet[1].ankle.x, 8);
    expect(finish.feet[1].ankle.y).toBeCloseTo(start.feet[1].ankle.y, 8);
    expect(finish.feet[0].ankle.x).not.toBeCloseTo(start.feet[0].ankle.x);
    expect(pose({ progress: 1, transferProgress: .52 }).step).toBe(0);
  });
  it("keeps a compact pitch, lower putt and a held finish before watching", () => {
    const top = (club: string) => pose({ shot: { ...marker.shot, club }, addressProgress: .72 });
    expect(top("Driver").grip.y).toBeLessThan(top("Sand Wedge").grip.y - 7);
    expect(top("Chip").grip.y).toBeLessThan(top("Putter").grip.y - 1);
    expect(openingStroke("unknown")).toBe("full");
    expect(pose({ progress: .14 }).watch).toBe(0);
    expect(pose({ progress: .65 }).watch).toBe(1);
    expect(pose({ progress: .82 }).step).toBe(0);
  });
  it("keeps the waiting partner away from the striker and mirrors neither the strike nor the reaction", () => {
    const preview = { ...marker, resultReaction: "pleased" as const, progress: 1, transferProgress: .25 };
    const partner = openingGolferPose(preview, ground, "partner", false, 4);
    const striker = pose(preview);
    expect(partner.golferId).toBe(marker.partner?.golferId);
    expect(Math.hypot(partner.center.x - striker.center.x, partner.center.y - striker.center.y)).toBeGreaterThan(16);
    expect(partner).toMatchObject({ club: null, reaction: null, step: 0 });
    expect(striker.reaction).toBe("pleased");
    const switched = { ...preview, golferId: partner.golferId, partner: { golferId: marker.golferId, position: rest } };
    expect(pose(switched).golferId).toBe(partner.golferId);
    expect(openingGolferPose(switched, ground, "partner", false, 4).foot).toEqual(rest);
  });
  it("depends only on observed results and remains still on relief, replay, blocked steps and reduced motion", () => {
    const receipt: OpeningPlaybackFrame = { ...marker, resultReaction: "pleased", progress: 1, transferProgress: .27 };
    const penalty = { ...receipt, shot: { ...marker.shot, penaltyStrokes: 1 } };
    expect(pose({ ...receipt, progress: .99 }).reaction).toBeNull();
    expect(pose({ ...receipt, resultReaction: undefined }).reaction).toBeNull();
    expect(pose(penalty).reaction).toBe("disappointed");
    expect(pose({ ...penalty, transferProgress: .9 }).step).toBe(0);
    expect(pose({ ...receipt, complete: true }).reaction).toBeNull();
    expect(pose({ ...receipt, transferProgress: .9 }).step).toBeGreaterThan(0);
    expect(openingGolferPose({ ...receipt, transferProgress: .9 }, { ...ground, walkable: () => false }, "striker", false, 4).step).toBe(0);
    expect(pose(receipt, true)).toEqual(pose({ ...receipt, transferProgress: .9 }, true));
    expect(pose({}, true)).toEqual(pose({ addressProgress: .72 }, true));
    expect(pose(receipt)).toEqual(pose(receipt));
  });
});
