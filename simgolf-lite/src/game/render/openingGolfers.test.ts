import { describe, expect, it, vi } from "vitest";
import { createRetainedShotMotion } from "../rules/shotMotion";
import { resolveObstacleCollision } from "../rules/obstacleCollision";
import { Graphics } from "pixi.js";
import { createOpeningGolfers } from "../../ui/renderer/scenes/openingGolferArt";
import * as walkPath from "../live/walkPath";
import { DEFAULT_COURSE } from "../models/defaults";
import type { Course, Terrain } from "../models/types";
import { walkPathAuthority } from "../live/walkPath";
import type { OpeningPlaybackFrame } from "../onboarding/openingDemo";
import { ISO_ROTATIONS, tileCenterIso } from "./iso";
import { openingGolferPose, openingPairRoutes, openingStroke, openingWalkRoute, pairWalkingMs, type OpeningGround } from "./openingGolfers";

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
  it("keeps a mark beside the next putter clear without delaying either walk", () => {
    const tiles = Array<Terrain>(96 * 80).fill("rough");
    tiles.fill("fairway", 40 * 96 + 59, 40 * 96 + 73);
    tiles[40 * 96 + 73] = "green";
    const course: Course = { ...DEFAULT_COURSE, width: 96, height: 80, tiles, elevations: Array(tiles.length).fill(0),
      buildings: [], obstacles: [], decorations: [], holes: [] };
    const view = { ...ground, surfaceHeightAt: () => 0 };
    const start = { x: 73.226765, y: 39.59 }, end = { x: 73.349614, y: 40.101998 };
    const ball = { x: 73.00769, y: 40.00484 };
    const partner = { golferId: marker.partner!.golferId, lie: ball, ball, finished: false };
    const player = { golferId: marker.golferId, finished: false };
    const frame = { ...marker, index: 4, progress: 1, golfer: start, ball: end, rest: end,
      shot: { ...marker.shot, club: "Chip", from: start, rest: end, lieAfter: "green" as const },
      pair: {
        pin: { x: 73, y: 40 },
        start: [{ ...player, lie: start, ball: start, aim: { x: 73.353, y: 40.04 } }, partner],
        end: [{ ...player, lie: end, ball: end, aim: { x: 73.004747, y: 40.006136 } }, { ...partner, marked: true }],
      },
    };
    const routes = openingPairRoutes(frame, course, view);
    const a = routes.get(player.golferId)!, b = routes.get(partner.golferId)!;
    expect(b.stop?.kind).toBe("mark");
    expect(pairWalkingMs(routes)).toBe(4429);
    // Delaying the striker here would hide the resting ball at 270°.
    expect(a.start).toBe(.2);
    expect(a.passing).toBeDefined();
    expect(a.end).toBe(1);
    expect(b.stop!.target).toEqual(ball);
    expect(b.stop!.point.x).toBeCloseTo(ball.x - .36);
    const pause = a.passing!;
    expect(Math.hypot(pause.point.x - end.x, pause.point.y - end.y)).toBeCloseTo(.8);
    expect(a.start + (a.end - a.start) * pause.arrive).toBeLessThan(b.start + (b.end - b.start) * b.stop!.arrive);
    expect(a.start + (a.end - a.start) * pause.leave).toBeGreaterThan(b.start + (b.end - b.start) * b.stop!.leave);
    for (let i = 0; i <= 80; i++) {
      const at = { ...frame, transferProgress: .2 + i / 100 };
      const golfer = openingGolferPose(at, view, "striker", false, 4, null, a);
      expect(golfer.bag).toBeNull();
      expect(golfer.club).not.toBeNull();
      const p = golfer.foot;
      const q = openingGolferPose(at, view, "partner", false, 4, null, b).foot;
      const dx = p.x - q.x, dy = p.y - q.y;
      expect(Math.hypot(dx, dy)).toBeGreaterThan(1.4);
      expect(Math.hypot(p.x - end.x, p.y - end.y)).toBeGreaterThan(.32);
      for (const sign of [-1, 1]) {
        expect(Math.abs(dx + sign * dy) * 32 < 10 && Math.abs(dx - sign * dy) * 16 < 22).toBe(false);
      }
    }
    // If the reading spot is unsupported, keep the original approach.
    const blocked = { ...view, walkable: (x: number, y: number) => x !== 74 || y !== 40 };
    const fallback = openingPairRoutes(frame, course, blocked);
    expect(fallback.get(player.golferId)?.passing).toBeUndefined();
  });
  it("starts the hip turn toward the target while the club is still set", () => {
    const top = pose({ addressProgress: .72 });
    const transition = pose({ addressProgress: .84 });
    const contact = pose({ addressProgress: 1 });
    const target = tileCenterIso(landing.x, landing.y, 0, 0);
    const origin = tileCenterIso(from.x, from.y, 0, 0);
    const along = (p: { x: number; y: number }) => p.x * (target.x - origin.x) + p.y * (target.y - origin.y);
    expect(along(transition.waist)).toBeGreaterThan(along(top.waist));
    expect(transition.club!.y).toBeLessThan(transition.grip.y);
    expect(contact.club!.y).toBeGreaterThan(contact.grip.y);
    expect(transition.feet.map(leg => leg.ankle)).toEqual(top.feet.map(leg => leg.ankle));
  });
  it.each(ISO_ROTATIONS)("plants both shoes and meets the ball at launch on sloped ground at %i°", rotation => {
    for (const club of ["Driver", "Pitching Wedge", "Chip", "Putter"]) {
      for (let i = 0; i < 8; i++) {
        const aim = { x: from.x + Math.cos(i * Math.PI / 4), y: from.y + Math.sin(i * Math.PI / 4) };
        const frame = { ...marker, shot: { ...marker.shot, club, landing: aim, rest: aim } };
        const sample = (addressProgress: number, progress = 0) =>
          openingGolferPose({ ...frame, addressProgress, progress }, { ...ground, rotation }, "striker", false, 4);
        const impact = sample(1);
        const ball = tileCenterIso(from.x, from.y, ground.surfaceHeightAt(from.x + .5, from.y + .5), rotation);
        for (const golfer of [sample(0), sample(.72), impact, sample(1, .06)]) {
          const [right, left] = golfer.arms;
          const dx = golfer.club!.x - golfer.grip.x;
          const dy = golfer.club!.y - golfer.grip.y;
          expect((right.hand.x - left.hand.x) * dx + (right.hand.y - left.hand.y) * dy).toBeGreaterThan(0);
        }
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
  it.each([["sand", "disappointed"], ["deep_rough", "disappointed"], ["green", "pleased"]] as const)(
    "lets both players respond after the ball stops on %s", (lieAfter, expected) => {
      const flight = resolveObstacleCollision({
        from, to: landing, flight: { profile: "standard", apexHeightYards: 4 },
        width: 20, height: 20, yardsPerTile: 10, elevations: Array(400).fill(0), obstacles: [], retainGeometry: true,
      }).retained!;
      const position = (point: typeof from) => ({ point, heightYards: 0 });
      const motion = createRetainedShotMotion({
        identity: { shotId: "first", holeId: "hole-1", shotNumber: 1, seed: 1, club: "Driver", style: "normal", modelVersion: "physical_shot_v1" },
        yardsPerTile: 10, from: position(from), landing: position(landing), physicalRest: position(rest),
        flight, rollPath: [position(landing), position(rest)], holed: false,
      })!;
      expect(motion.events.at(-1)?.kind).toBe("rest");
      const frame = { ...marker, progress: 1, transferProgress: .18, shot: { ...marker.shot, lieAfter, motion } };
      expect(pose({ ...frame, progress: .97 }).reaction).toBeNull();
      expect(pose(frame).reaction).toBe(expected);
      expect(openingGolferPose(frame, ground, "partner", false, 4).reaction).toBe(expected);
      expect(pose(frame, true).reaction).toBeNull();
    },
  );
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

  it("lets the waiting golfer turn with the ball, then acknowledge a green or sympathize with a miss once at rest", () => {
    const shot = { ...marker.shot, lieAfter: "green" };
    const frame = { ...marker, shot, ball: rest, resultReaction: "pleased" as const };
    const partner = (patch: Partial<OpeningPlaybackFrame>, reduced = false) =>
      openingGolferPose({ ...frame, ...patch }, ground, "partner", reduced, 4);
    const address = partner({ progress: 0 });
    const watching = partner({ progress: .8 });
    expect(watching.look).not.toEqual(address.look);
    expect(watching.reaction).toBeNull();
    const responding = partner({ progress: 1, transferProgress: .18 });
    expect(responding.reaction).toBe("pleased");
    expect(responding.arms[1].hand.y).toBeLessThan(responding.arms[1].shoulder.y - 5);
    expect(responding.arms[0].hand.y).toBeGreaterThan(responding.arms[0].shoulder.y + 5);
    expect(partner({ progress: 1, transferProgress: .41 }).reaction).toBeNull();
    expect(partner({ progress: 1, transferProgress: .18, resultReaction: undefined }).reaction).toBeNull();
    expect(partner({ progress: .99, transferProgress: .18 }).reaction).toBeNull();
    const miss = partner({ progress: 1, transferProgress: .18, shot: { ...shot, penaltyStrokes: 1 } });
    expect(miss.reaction).toBe("disappointed");
    expect(miss.head.y - miss.center.y).toBeGreaterThan(responding.head.y - responding.center.y);
    expect(partner({ progress: 1, transferProgress: .18 }, true).reaction).toBeNull();
    expect(partner({ progress: .8 })).toEqual(watching);
  });

  it("gives a physical sink a cap acknowledgement without celebrating an automatic-putt leave", () => {
    const sunk = { ...marker, shot: { ...marker.shot, club: "Putter", lieAfter: "cup" }, progress: 1, transferProgress: .16 };
    const golfer = pose(sunk);
    expect(golfer.reaction).toBe("pleased");
    expect(golfer.arms[0].hand.y).toBeLessThan(golfer.arms[0].shoulder.y + 2);
    expect(pose({ ...sunk, shot: { ...sunk.shot, lieAfter: "green" } }).reaction).toBeNull();
    expect(pose({ ...sunk, transferProgress: .6 }).reaction).toBeNull();
    expect(pose(sunk, true).reaction).toBeNull();
  });
});

describe("opening transfers on the shared walk router", () => {
  const walkTo = { x: 13.2, y: 7.1 };
  const walkAim = { x: 15.5, y: 4.25 };
  const transfer = { ...marker, progress: 1, addressProgress: 1, walkTo, walkAim };
  function bank(gap: "deep_rough" | "water" | "bridge") {
    const width = 19;
    const height = 13;
    const tiles = Array<Terrain>(width * height).fill("fairway");
    for (let y = 0; y < height; y++) tiles[y * width + 10] = "water";
    if (gap === "deep_rough") tiles[3 * width + 10] = gap;
    const course: Course = {
      ...DEFAULT_COURSE, tiles, width, height, buildings: [], obstacles: [],
      decorations: gap === "bridge" ? [{ kind: "bridge", x: 9, y: 3, rotation: 0, span: 1 }] : [],
    };
    const surface = { ...ground, walkable: walkPathAuthority(course).isWalkable };
    return { course, surface };
  }

  it.each(["deep_rough", "bridge"] as const)("travels via the only %s crossing and plants on the exact next stance", gap => {
    const { course, surface } = bank(gap);
    const saved = JSON.stringify(course);
    const route = openingWalkRoute(transfer, course, surface)!;
    expect(route.length).toBeGreaterThan(9);
    expect(route.legs.length).toBeLessThan(256);
    const sample = (transferProgress: number, reduced = false) =>
      openingGolferPose({ ...transfer, transferProgress }, surface, "striker", reduced, 4, route);
    expect(sample(.2).foot).toEqual(sample(0).foot);
    expect(sample(.7, true).foot).toEqual(sample(0).foot);
    expect(sample(.6).gait).toBe(1);
    expect(sample(.6)).toEqual(sample(.6));
    let crossing = false;
    let previous = sample(0);
    for (let i = 1; i <= 240; i++) {
      const actor = sample(i / 240);
      const { x, y } = actor.foot;
      if (Math.round(x) === 10) {
        expect(Math.round(y)).toBe(3);
        crossing = true;
      }
      expect(surface.walkable(Math.round(x), Math.round(y))).toBe(true);
      expect(Math.hypot(x - previous.foot.x, y - previous.foot.y)).toBeLessThan(.13);
      previous = actor;
    }
    expect(crossing).toBe(true);
    const arrived = sample(1);
    const next = openingGolferPose({ ...marker, shot: { ...marker.shot, from: walkTo, landing: walkAim } }, surface, "striker", false, 4);
    expect(arrived.center.x).toBeCloseTo(next.center.x, 7);
    expect(arrived.center.y).toBeCloseTo(next.center.y, 7);
    expect(arrived.club!.x).toBeCloseTo(next.club!.x, 7);
    expect(arrived.club!.y).toBeCloseTo(next.club!.y, 7);
    expect(arrived.gait).toBe(0);
    expect(JSON.stringify(course)).toBe(saved);
  });

  it.each(ISO_ROTATIONS)("leaves the flag visible across the final walk and handoff at %i°", rotation => {
    const { course, surface } = bank("deep_rough");
    const view = { ...surface, rotation };
    const finish = { ...transfer, walkAim: undefined, transferProgress: 1 };
    const route = openingWalkRoute(finish, course, view)!;
    const arrived = openingGolferPose(finish, view, "striker", false, 4, route);
    const handoff = {
      ...marker, golferId: "preview-golfer:2",
      partner: { golferId: marker.golferId, position: walkTo, finished: true },
    };
    const waiting = openingGolferPose(handoff, view, "partner", false, 4);
    const flag = tileCenterIso(walkTo.x, walkTo.y, view.surfaceHeightAt(walkTo.x + .5, walkTo.y + .5), rotation);
    expect(Math.abs(waiting.center.x - flag.x)).toBeGreaterThan(24);
    expect(arrived.center.x).toBeCloseTo(waiting.center.x, 7);
    expect(arrived.center.y).toBeCloseTo(waiting.center.y, 7);
    expect(arrived.watch).toBe(1);
    const atGreen = { ...handoff, shot: { ...marker.shot, club: "Putter", from: waiting.foot, rest: walkTo } };
    const putting = openingGolferPose(atGreen, view, "striker", false, 4);
    const clear = openingGolferPose(atGreen, view, "partner", false, 4);
    expect(Math.abs(putting.center.x - clear.center.x)).toBeGreaterThan(16);
    expect(Math.abs(clear.center.x - flag.x)).toBeGreaterThan(16);
    expect(clear.club).toBeNull();
    const second = { ...finish, golferId: handoff.golferId };
    const other = openingGolferPose(second, view, "striker", false, 4, openingWalkRoute(second, course, view));
    expect(Math.abs(other.center.x - waiting.center.x)).toBeGreaterThan(30);
  });

  it.each(ISO_ROTATIONS)("plants the stance foot through a walking conversation at %i°", rotation => {
    const view = { ...ground, rotation };
    const path = (y: number) => ({
      from: { x: 2, y }, to: { x: 12, y }, start: .2, end: 1,
      route: { length: 10, nextForward: { x: 1, y: 0 },
        legs: [{ from: { x: 2, y }, direction: { x: 1, y: 0 }, start: 0, end: 10 }] },
    });
    const sample = (tiles: number, speaking = true) => {
      // After a 600 ms start ramp, distance grows linearly for 9.6 seconds.
      const u = (300 + tiles * 1020) / 10800;
      return openingGolferPose({ ...transfer, transferDurationMs: 10800 / .8, transferProgress: .2 + .8 * u,
        speakingId: speaking ? "partner" : undefined }, view, "striker", false, 4, null, path(6), undefined, path(8));
    };
    const a = sample(1.42), b = sample(1.61);
    expect(b.foot.x - a.foot.x).toBeCloseTo(.19);
    expect(b.feet[1].ankle.x).toBeCloseTo(a.feet[1].ankle.x);
    expect(b.feet[1].ankle.y).toBeCloseTo(a.feet[1].ankle.y);
    expect(b.look).not.toEqual(sample(1.61, false).look);
    expect(b.feet).toEqual(sample(1.61, false).feet);
    expect(sample(5).look).toEqual(sample(5, false).look);
  });

  it("paces each member's stride from their own time in motion without changing the route", () => {
    const { course, surface } = bank("deep_rough");
    const route = openingWalkRoute(transfer, course, surface)!;
    const pair = { from: route.legs[0].from, to: transfer.walkTo!, route, start: .36, end: .84 };
    // One second in motion, with one tenth at each end for acceleration.
    const frame = { ...transfer, transferDurationMs: 1000 / (pair.end - pair.start) };
    const at = (u: number, duration = frame.transferDurationMs) =>
      openingGolferPose({ ...frame, transferProgress: pair.start + u * (pair.end - pair.start),
        transferDurationMs: duration }, surface, "striker", false, 4, null, pair);
    let crossings = 0, wasUp = false;
    for (let i = 0; i <= 100; i++) {
      const a = at(i / 100);
      expect(a.foot).toEqual(at(i / 100, frame.transferDurationMs * 2).foot);
      const ankle = a.feet[0].ankle;
      const up = ankle.y < a.center.y + ankle.depth - .01;
      if (up && !wasUp) crossings++;
      wasUp = up;
    }
    expect(crossings).toBe(2);
    expect(at(.42)).toEqual(at(.42));
    expect(at(.42).feet).not.toEqual(at(.42, frame.transferDurationMs * 2).feet);
    expect(at(.42).bag).not.toBeNull();
    expect(at(1).club).not.toBeNull();
  });

  it("caches the current path or failure across frames, and retires it on replacement or disposal", () => {
    const search = vi.spyOn(walkPath, "findWalkPathCells");
    const art = createOpeningGolfers();
    const graphics = new Graphics();
    const { course } = bank("deep_rough");
    const draw = (transferProgress: number, rotation: 0 | 90, current = course, reducedMotion = false) => {
      graphics.clear();
      art.draw(graphics, {
        course: current, effectiveTiles: current.tiles, surfaceHeightAt: ground.surfaceHeightAt,
        openingMarker: { ...transfer, transferProgress }, rotation, reducedMotion,
      }, 4);
    };
    try {
      draw(.19, 0);
      draw(.72, 0, course, true);
      expect(search).not.toHaveBeenCalled();
      draw(.21, 0);
      draw(.73, 90);
      draw(.98, 90);
      expect(search).toHaveBeenCalledTimes(1);
      const blocked = bank("water").course;
      draw(.24, 0, blocked);
      draw(.66, 90, blocked);
      expect(search).toHaveBeenCalledTimes(2);
      art.clear();
      draw(.99, 0, blocked);
      expect(search).toHaveBeenCalledTimes(3);
    } finally {
      search.mockRestore();
      art.clear();
      graphics.destroy();
    }
  });

  it("does not march to relief, shortcut a closed bank or walk without the next recorded lie", () => {
    const { course, surface } = bank("water");
    expect(openingWalkRoute(transfer, course, surface)).toBeNull();
    expect(openingWalkRoute(marker, course, surface)).toBeNull();
    const open = bank("deep_rough");
    expect(openingWalkRoute({ ...transfer, shot: { ...transfer.shot, penaltyStrokes: 1 } }, open.course, open.surface)).toBeNull();
    const blocked = openingGolferPose({ ...transfer, transferProgress: .9 }, surface, "striker", false, 4, null);
    expect(blocked.foot).toEqual(openingGolferPose(marker, surface, "striker", false, 4).foot);
    expect(blocked.gait).toBe(0);
  });
});
