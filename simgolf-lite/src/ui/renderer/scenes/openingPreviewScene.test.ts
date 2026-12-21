import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { tileCenterIso } from "../../../game/render/iso";
import { DEFAULT_STATE } from "../../../game/gameState";
import type { RenderSnapshot } from "../../../game/render/renderSnapshot";
import { SceneSystemHost } from "../SceneSystemHost";
import { createOpeningPreviewSceneSystem } from "./openingPreviewScene";
import { greenShotRenderPoint } from "../../../game/render/greenShotAlignment";

function snapshot(revision: number, overrides: Partial<RenderSnapshot> = {}): RenderSnapshot {
  const course = DEFAULT_STATE.course;
  return {
    course, obstacles: course.obstacles, effectiveTiles: course.tiles, holes: course.holes,
    draftTee: null, draftGreen: null, rotation: 0, graphicsQuality: "high", colorVision: "standard",
    reducedMotion: true, animationsEnabled: false, showObstacles: true, atlasRevision: 0,
    surveyMode: false, worldSeed: 42, surfaceHeightAt: () => 0,
    revisions: { atmosphere: 0, surfaceCare: 0, structuresProps: 0, playerProCollection: 0, naturalProps: 0, overlaysDiagnostics: 0, estateSurvey: 0, openingPreview: revision },
    ...overrides,
  };
}

describe("Opening preview endpoint markers", () => {
  it.each([0, 90, 180, 270].flatMap(rotation => [-4, 0, 4].map(slope => [rotation, slope] as const)))("grounds either green lie at %s degrees on slope %s", (rotationValue, slope) => {
    const rotation = rotationValue as 0 | 90 | 180 | 270;
    const surfaceHeightAt = (x: number, y: number) => 2 + slope * (x - 4.5) + slope / 2 * (y - 3.5);
    const layer = new PIXI.Container();
    const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer)]);
    const course = { ...DEFAULT_STATE.course, tiles: DEFAULT_STATE.course.tiles.map(() => "rough" as const) as typeof DEFAULT_STATE.course.tiles };
    course.tiles[3 * course.width + 4] = "green";
    const rest = { x: 4.941, y: 3.03 };
    const frame = (revision: number, point: typeof rest) => snapshot(revision, { course, effectiveTiles: course.tiles,
      rotation, surfaceHeightAt, openingMarker: { previewId: "preview", golferId: "first", golferName: "Lee", shotId: "chip",
        shot: { shotNumber: 2, club: "Chip", intent: "approach", from: { x: 1, y: 3 }, landing: point, rest: point,
          lieAfter: "green", penaltyStrokes: 0 }, index: 1, total: 2, progress: 1,
        golfer: point, ball: point, landing: point, rest: point, complete: false } });
    host.sync(frame(1, rest));
    const graphic = layer.children[0] as PIXI.Graphics;
    const circle = vi.spyOn(graphic, "circle");
    for (const x of [4.941, 3.941]) {
      const point = { x, y: rest.y };
      host.sync(frame(x === 4.941 ? 2 : 3, point));
      const adjusted = greenShotRenderPoint(course, point);
      const projected = tileCenterIso(adjusted.x, adjusted.y, surfaceHeightAt(adjusted.x + .5, adjusted.y + .5), rotation);
      expect(circle).toHaveBeenCalledWith(projected.x, projected.y - 4, 2.45);
    }
    expect(rest).toEqual({ x: 4.941, y: 3.03 });
    host.dispose();
  });

  it("allocates only when visible, reuses one graphic, clears on skip and preserves siblings", () => {
    const layer = new PIXI.Container();
    const sibling = new PIXI.Container();
    layer.addChild(sibling);
    const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer)]);
    host.sync(snapshot(0));
    expect(layer.children).toEqual([sibling]);
    const shot = { id: "shot-1", shotNumber: 1, intent: "safe" as const, club: "7i", from: { x: 1, y: 2 }, landing: { x: 8, y: 2 }, rest: { x: 4, y: 3 }, lieAfter: "rough", penaltyStrokes: 1 };
    const visible = snapshot(1, { openingMarker: {
      previewId: "preview-1", golferId: "golfer-1", golferName: "Preview", shotId: shot.id,
      shot, index: 0, total: 1, progress: 0.5, golfer: shot.from, ball: { x: 5, y: 2 }, landing: shot.landing, rest: shot.rest,
      complete: false,
    },
      openingTargets: [{ id: 129, x: 1, y: 2 }, { id: 130, x: 2, y: 2 }],
    });
    const unchanged = JSON.stringify(visible);
    expect(host.sync(visible)).toEqual(["openingPreview"]);
    const graphic = layer.children[1];
    expect(graphic.label).toBe("opening-preview-markers");
    expect((graphic as PIXI.Graphics & { __coursecraftOpeningPreview?: unknown }).__coursecraftOpeningPreview).toEqual({
      targetIds: [129, 130],
      outlineCount: 2,
      impact: null,
      impactCount: 0,
    });
    expect(host.sync(visible)).toEqual([]);
    host.sync({ ...visible, revisions: { ...visible.revisions, openingPreview: 2 }, rotation: 90 });
    expect(layer.children[1]).toBe(graphic);
    expect(JSON.stringify(visible)).toBe(unchanged);
    host.sync(snapshot(3));
    expect(graphic.destroyed).toBe(true);
    expect(layer.children).toEqual([sibling]);
    host.dispose();
    host.dispose();
    expect(sibling.destroyed).toBe(false);
  });

  it("opens the foreground over the real pair and keeps the shared tee clear between turns", () => {
    const layer = new PIXI.Container();
    const reveal = vi.fn();
    const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer, reveal)]);
    const from = { x: 3, y: 3 }, landing = { x: 10, y: 3 };
    const shot = { id: "s1", shotNumber: 1, intent: "safe" as const, club: "7 Iron", from,
      landing, rest: landing, lieAfter: "rough", penaltyStrokes: 0 };
    const a = { golferId: "one", lie: from, finished: false };
    const b = { golferId: "two", lie: from, finished: false };
    const frame = { previewId: "round", golferId: "one", golferName: "First", shotId: shot.id,
      shot, index: 0, total: 2, progress: 1, transferProgress: .5, golfer: from, ball: landing,
      landing, rest: landing, complete: false, partner: { golferId: "two", position: from },
      pair: { pin: landing, start: [{ ...a, aim: landing }, b], end: [a, { ...b, aim: landing }] } };
    const read = () => reveal.mock.lastCall![0];
    host.sync(snapshot(1, { openingMarker: frame, reducedMotion: false }));
    const subjects = read();
    expect(subjects).toHaveLength(3);
    expect(subjects[2]).toEqual({ ...from, shot: "swing" });
    expect(subjects.slice(0, 2)).toEqual(expect.arrayContaining([
      expect.objectContaining({ shot: null, x: expect.any(Number), y: expect.any(Number) }),
    ]));
    expect(subjects.some((p: typeof from) => p.x === landing.x && p.y === landing.y)).toBe(false);
    host.sync(snapshot(2, { openingMarker: { ...frame, progress: 0, pair: { ...frame.pair, end: [a, b] } } }));
    expect(read()).toHaveLength(2);
    expect(read()).toContainEqual(expect.objectContaining({ shot: "swing" }));
    host.sync(snapshot(3, { openingTargets: [{ id: 1, x: 1, y: 0 }] }));
    expect(read()).toEqual([]);
    host.sync(snapshot(4, { openingMarker: frame }));
    host.dispose();
    expect(read()).toEqual([]);
  });

  it("fires one bounded impact at the retained touchdown and clears it on replay", () => {
    const layer = new PIXI.Container();
    const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer)]);
    const shot = { id: "shot-impact", shotNumber: 1, intent: "safe" as const, club: "7i", from: { x: 1, y: 2 }, landing: { x: 8, y: 2 }, rest: { x: 9, y: 2 }, lieAfter: "green", penaltyStrokes: 0 };
    const tiles = [...DEFAULT_STATE.course.tiles];
    tiles[Math.floor(shot.landing.y + .5) * DEFAULT_STATE.course.width + Math.floor(shot.landing.x + .5)] = "green";
    // A nearby tree without a committed strike must not override the green.
    const landed = snapshot(1, { effectiveTiles: tiles, obstacles: [{ type: "tree", x: 8, y: 2 }], openingMarker: {
      previewId: "preview-1", golferId: "golfer-1", golferName: "Preview", shotId: shot.id, shot,
      index: 0, total: 1, progress: .8, golfer: shot.from, ball: shot.landing, landing: shot.landing, rest: shot.rest,
      complete: false,
    } });
    host.sync(landed);
    const graphic = layer.children[0] as PIXI.Graphics & { __coursecraftOpeningPreview?: { impactCount: number; impact: unknown } };
    expect(graphic.__coursecraftOpeningPreview).toMatchObject({ impactCount: 1, impact: { shotId: shot.id, type: "green", x: 8, y: 2 } });
    host.sync({ ...landed, revisions: { ...landed.revisions, openingPreview: 2 } });
    expect(graphic.__coursecraftOpeningPreview?.impactCount).toBe(1);
    host.sync({ ...landed, revisions: { ...landed.revisions, openingPreview: 3 }, openingMarker: { ...landed.openingMarker!, progress: 0 } });
    expect(graphic.__coursecraftOpeningPreview).toMatchObject({ impact: null, impactCount: 0 });
    host.dispose();
    expect(layer.children).toEqual([]);
  });

  it("keeps the grounded ball unboxed on an automatic-putt leave, then clears a holed ball", () => {
    const layer = new PIXI.Container();
    const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer)]);
    const from = { x: 3, y: 2 }, rest = { x: 4, y: 2 };
    const frame = (revision: number, lieAfter: string) => snapshot(revision, { openingMarker: {
      previewId: "preview", golferId: "first", golferName: "Lee", shotId: "chip",
      shot: { shotNumber: 2, club: "Chip", intent: "approach", from, landing: rest, rest, lieAfter, penaltyStrokes: 0 },
      index: 1, total: 2, progress: 1, golfer: from, ball: rest, landing: rest, rest, complete: false,
    } });
    host.sync(frame(1, "green"));
    const graphic = layer.children[0] as PIXI.Graphics;
    const circle = vi.spyOn(graphic, "circle");
    const rect = vi.spyOn(graphic, "rect");
    host.sync(frame(2, "cup"));
    expect(circle.mock.calls.some(([, , radius]) => radius === 2.45)).toBe(false);
    expect(rect).not.toHaveBeenCalled();
    host.sync(frame(3, "green"));
    expect(circle.mock.calls.some(([, , radius]) => radius === 2.45)).toBe(true);
    expect(rect).not.toHaveBeenCalled();
    const stroke = vi.spyOn(graphic, "stroke");
    const drop = frame(4, "penalty-relief");
    host.sync({ ...drop, openingMarker: { ...drop.openingMarker!, landing: from,
      shot: { ...drop.openingMarker!.shot, penaltyStrokes: 1, landing: from } } });
    expect(rect).not.toHaveBeenCalled();
    expect(stroke).toHaveBeenCalledWith(expect.objectContaining({ color: 0xffe6a3, cap: "round" }));
    host.dispose();
  });

  it.each([0, 90, 180, 270] as const)("clears the landing cue on the walk without losing the ball at %i°", rotation => {
    const layer = new PIXI.Container();
    const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer)]);
    const from = { x: 2, y: 3 }, landing = { x: 9, y: 3 }, rest = { x: 9.7, y: 3 };
    const shot = { shotNumber: 1, club: "7 Iron", intent: "approach" as const, from, landing, rest,
      lieAfter: "rough" as const, penaltyStrokes: 0 };
    const frame = { previewId: "preview", golferId: "one", golferName: "Lee", shotId: "drive", shot,
      index: 1, total: 3, progress: 1, golfer: from, ball: rest, landing, rest, complete: false,
      transferDurationMs: 14000, transferProgress: .1 };
    const view = { openingMarker: frame, rotation, reducedMotion: false, animationsEnabled: true };
    host.sync(snapshot(1, view));
    const graphic = layer.children[0] as PIXI.Graphics;
    const oval = vi.spyOn(graphic, "ellipse");
    const box = vi.spyOn(graphic, "rect");
    const ball = vi.spyOn(graphic, "circle");
    const stroke = vi.spyOn(graphic, "stroke");
    const reliefStroke = expect.objectContaining({ color: 0xffe6a3, width: 1.8, cap: "round" });
    const read = (revision: number, transferProgress: number, overrides: Partial<RenderSnapshot> = {}) => {
      for (const spy of [oval, box, ball, stroke]) spy.mockClear();
      host.sync(snapshot(revision, { ...view, openingMarker: { ...frame, transferProgress }, ...overrides }));
      expect(box).not.toHaveBeenCalled();
      return {
        landing: oval.mock.calls.some(([, , w, h]) => w === 5 && h === 2.7),
        relief: stroke.mock.calls.some(([style]) => reliefStroke.asymmetricMatch(style)),
        ball: ball.mock.calls.some(([, , r]) => r === 2.45),
      };
    };
    const evidence = { landing: true, relief: false, ball: true };
    expect(read(2, .1)).toEqual(evidence);
    expect(read(3, .9)).toEqual({ landing: false, relief: false, ball: true });
    expect(read(4, .1)).toEqual(evidence);
    expect(read(5, .9, { reducedMotion: true })).toEqual(evidence);
    expect(read(6, .9, { openingMarker: { ...frame, transferProgress: .9, shot: { ...shot, penaltyStrokes: 1 } } }))
      .toEqual({ landing: false, relief: true, ball: true }); // Penalty ball stays at contact with a separate drop cue.
    expect(read(7, .2 + 250 / frame.transferDurationMs)).toEqual(evidence);
    expect(stroke).toHaveBeenCalledWith(expect.objectContaining({ color: 0xfffdf1, width: .9, alpha: expect.closeTo(.5) }));
    expect(read(8, 0, { openingMarker: { ...frame, progress: .96 } })).toEqual(evidence);
    expect(read(9, .9, { openingMarker: { ...frame, transferDurationMs: undefined, transferProgress: .9 } })).toEqual(evidence);
    const water = { ...shot, contact: "water" as const, penaltyStrokes: 1, lieAfter: "penalty-relief" };
    expect(read(10, .9, { openingMarker: { ...frame, transferProgress: .9, shot: water } }))
      .toEqual({ landing: true, relief: true, ball: false });
    host.dispose();
  });

  it.each([0, 90, 180, 270] as const)("lets the pair walk in front of settled balls without hiding a moving shot at %i°", rotation => {
    const layer = new PIXI.Container();
    const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer)]);
    const pin = { x: 8, y: 4 }, from = { x: 7.5, y: 3.81 };
    const rest = { x: 8.07, y: 4.27 }, waiting = { x: 8.05, y: 3.68 };
    const one = { golferId: "one", lie: from, ball: from, finished: false };
    const two = { golferId: "two", lie: waiting, ball: waiting, finished: false };
    const turn = { previewId: "p", golferId: "one", golferName: "Casey", shotId: "chip", index: 2, total: 7,
      shot: { shotNumber: 2, intent: "approach" as const, club: "Chip", from, landing: rest, rest,
        lieAfter: "green", penaltyStrokes: 0 }, progress: 1, golfer: from, ball: rest, landing: rest, rest,
      complete: false, partner: { golferId: "two", position: waiting, ball: waiting },
      pair: { pin, start: [{ ...one, aim: pin }, two],
        end: [{ ...one, lie: rest, ball: rest }, { ...two, aim: pin }] } };
    const view = { openingMarker: turn, rotation, reducedMotion: false };
    host.sync(snapshot(1, view));
    const graphic = layer.children[0] as PIXI.Graphics;
    const circle = vi.spyOn(graphic, "circle");
    const figure = vi.spyOn(graphic, "texture");
    const read = (revision: number, progress: number, transferProgress: number,
      depth: "front" | "ground", reducedMotion = false) => {
      circle.mockClear();
      figure.mockClear();
      host.sync(snapshot(revision, { ...view, reducedMotion, openingMarker: { ...turn, progress, transferProgress } }));
      const balls = circle.mock.calls.flatMap(([x, y, r], i) => r === 2.05 || r === 2.45
        ? [{ x, y, r, order: circle.mock.invocationCallOrder[i] }] : []);
      expect(figure).toHaveBeenCalledTimes(2);
      expect(balls.map(b => b.r)).toEqual([2.05, 2.45]);
      for (const ball of balls) {
        if (depth === "ground") expect(ball.order).toBeLessThan(figure.mock.invocationCallOrder[0]);
        else expect(ball.order).toBeGreaterThan(figure.mock.invocationCallOrder[1]);
      }
      return balls.map(({ x, y }) => [x, y]);
    };
    read(2, .7, 0, "front");
    const settled = read(3, 1, .1, "front");
    expect(read(4, 1, .54, "ground")).toEqual(settled);
    expect(read(5, 1, .9, "ground")).toEqual(settled);
    read(6, 1, .54, "front", true);
    read(7, 0, 0, "front");
    host.dispose();
  });

  it.each([0, 90, 180, 270] as const)("keeps a lip-out marker clear of the next putt at %i°", rotation => {
    const layer = new PIXI.Container();
    const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer)]);
    const pin = { x: 8, y: 4 }, lie = { x: 8.005, y: 4.006 }, other = { x: 8.055, y: 4.276 };
    const a = { golferId: "one", lie, ball: lie, marked: true, finished: false };
    const b = { golferId: "two", lie: other, ball: other, aim: pin, finished: false };
    const turn = { previewId: "p", golferId: "two", golferName: "Lee", shotId: "putt", index: 5, total: 7,
      shot: { shotNumber: 3, intent: "approach" as const, club: "Putter", from: other, landing: other, rest: pin,
        lieAfter: "cup", penaltyStrokes: 0 }, progress: 0, golfer: other, ball: other, landing: other, rest: pin,
      complete: false, partner: { golferId: "one", position: lie, ball: lie },
      pair: { pin, start: [a, b], end: [{ ...a, marked: false, aim: pin }, { golferId: "two", lie: pin, finished: true }] } };
    const view = { openingMarker: turn, rotation, reducedMotion: false };
    host.sync(snapshot(1, view));
    const graphic = layer.children[0] as PIXI.Graphics;
    const ellipse = vi.spyOn(graphic, "ellipse");
    const figure = vi.spyOn(graphic, "texture");
    const coinIndex = () => ellipse.mock.calls.findIndex(([, , w, h]) => w === 2.5 && h === 1.2);
    const coin = () => ellipse.mock.calls[coinIndex()]?.slice(0, 2);
    const cup = tileCenterIso(pin.x, pin.y, 0, rotation);
    const start = tileCenterIso(other.x, other.y, 0, rotation);
    host.sync(snapshot(2, view));
    const mark = coin()!;
    expect(ellipse.mock.invocationCallOrder[coinIndex()]).toBeLessThan(figure.mock.invocationCallOrder[0]);
    const dx = mark[0] - cup.x, dy = mark[1] - cup.y;
    expect(Math.hypot(dx, 2 * dy)).toBeGreaterThan(8);
    // At 90° the putter stands directly over the old side marker. In the
    // reverse view the same player is behind the green and the side is clear.
    if (rotation === 90) {
      expect(dy).toBeGreaterThan(4);
      expect(dx).toBeGreaterThan(0);
    } else {
      expect(dx * (start.x - cup.x)).toBeLessThan(0);
      expect(dy).toBeCloseTo(0);
    }
    for (let i = 0; i <= 10; i++) {
      const x = (start.x - cup.x) * i / 10, y = (start.y - cup.y) * i / 10 - 4;
      expect(Math.hypot(dx - x, dy - y)).toBeGreaterThan(5.9);
    }
    expect(ellipse.mock.calls.some(([, , w, h]) => w === 2.6 && h === 1.35)).toBe(false);
    ellipse.mockClear();
    host.sync(snapshot(3, { ...view, openingMarker: { ...turn, progress: 1, transferProgress: 1 } }));
    expect(coin()).toBeUndefined();
    // The striker has holed out. Only the newly replaced waiting ball remains.
    expect(ellipse.mock.calls.filter(([, , w, h]) => w === 2.6 && h === 1.35)).toHaveLength(1);
    expect(ellipse.mock.calls.some(([, , w, h]) => w === 3 && h === 1.55)).toBe(false);
    const away = { x: 9, y: 4 };
    const projected = tileCenterIso(away.x, away.y, 0, rotation);
    ellipse.mockClear();
    host.sync(snapshot(4, { ...view, openingMarker: { ...turn, partner: { ...turn.partner, ball: away } } }));
    expect(coin()).toEqual([projected.x, projected.y - 1]);

    // Step back across the handoff. It must be the very same coin when
    // the marked player was still the striker.
    const from = { x: 8.35, y: 4.075 };
    ellipse.mockClear();
    host.sync(snapshot(5, { ...view, openingMarker: {
      ...turn, index: 4, golferId: "one", shotId: "previous", progress: 1, transferProgress: 1,
      shot: { ...turn.shot, from, landing: from, rest: lie, lieAfter: "green" },
      ball: lie, golfer: from, rest: lie, landing: from, partner: { golferId: "two", position: other, ball: other },
      pair: { pin, start: [{ ...a, lie: from, ball: from, aim: lie, marked: false }, { ...b, aim: undefined }], end: [a, b] },
    } }));
    expect(coin()).toEqual(mark);

    expect(ellipse.mock.calls.some(([, , w, h]) => w === 3 && h === 1.55)).toBe(false);
    // The putter and the player move between these frames. The coin cannot.
    for (const [revision, progress] of [[6, .6], [7, 1]] as const) {
      ellipse.mockClear();
      host.sync(snapshot(revision, { ...view, openingMarker: { ...turn, progress, transferProgress: .15 } }));
      expect(coin()).toEqual(mark);
    }
    host.dispose();
  });

  it.each([0, 90, 180, 270] as const)("keeps both coins distinct through consecutive turns at %i°", rotation => {
    const layer = new PIXI.Container();
    const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer)]);
    // Fox Run, translated to the flat test green. Jordan chips and then
    // putts again. Casey marks during the chip handoff, not as the striker.
    const pin = { x: 8, y: 4 }, from = { x: 8.226765, y: 3.59 };
    const lie = { x: 8.349614, y: 4.101998 }, rest = { x: 8.004747, y: 4.006136 };
    const leave = { x: 8.00769, y: 4.004841 };
    const jordan = { golferId: "j", lie, ball: lie, aim: rest, finished: false };
    const casey = { golferId: "c", lie: leave, ball: leave, marked: true, finished: false };
    const turn = { previewId: "fox", golferId: "j", golferName: "Jordan", shotId: "putt", index: 5, total: 8,
      shot: { shotNumber: 3, intent: "approach" as const, club: "Putter", from: lie, landing: lie, rest,
        lieAfter: "green", penaltyStrokes: 0 }, progress: 0, golfer: lie, ball: lie, landing: lie, rest,
      complete: false, partner: { golferId: "c", position: leave, ball: leave },
      pair: { pin, start: [jordan, casey], end: [
        { golferId: "j", lie: rest, ball: rest, marked: true, finished: false }, { ...casey, marked: false, aim: pin },
      ] } };
    const render = (revision: number, openingMarker: RenderSnapshot["openingMarker"]) =>
      host.sync(snapshot(revision, { openingMarker, rotation, reducedMotion: false }));
    render(1, turn);
    const graphic = layer.children[0] as PIXI.Graphics;
    const ellipse = vi.spyOn(graphic, "ellipse");
    const coins = () => ellipse.mock.calls.filter(([, , w, h]) => w === 2.5 && h === 1.2).map(([x, y]) => ({ x, y }));
    render(2, turn);
    expect(coins()).toHaveLength(1);
    const [mark] = coins();
    const cup = tileCenterIso(pin.x, pin.y, 0, rotation);
    if (rotation === 0) expect(Math.abs(mark.x - (cup.x - 9.876))).toBeGreaterThan(9);
    for (let i = 0; i <= 20; i++) {
      const at = tileCenterIso(lie.x + (rest.x - lie.x) * i / 20, lie.y + (rest.y - lie.y) * i / 20, 0, rotation);
      expect(Math.hypot(at.x - mark.x, at.y - 4 - mark.y)).toBeGreaterThan(6);
    }
    ellipse.mockClear();
    render(3, { ...turn, index: 4, shotId: "chip", progress: 1, transferProgress: 1,
      shot: { ...turn.shot, club: "Chip", from, landing: lie, rest: lie }, golfer: from, rest: lie,
      pair: { pin, start: [{ ...jordan, lie: from, ball: from, aim: lie }, { ...casey, marked: false }], end: turn.pair.start } });
    expect(coins()).toEqual([mark]);
    ellipse.mockClear();
    render(4, { ...turn, progress: .5 });
    expect(coins()).toEqual([mark]);
    ellipse.mockClear();
    render(5, { ...turn, progress: 1, transferProgress: .6, ball: rest });
    expect(coins()).toHaveLength(2);
    expect(coins()).toContainEqual(mark);
    const [one, two] = coins();
    expect(Math.hypot(one.x - two.x, one.y - two.y)).toBeGreaterThan(6);
    ellipse.mockClear();
    render(6, { ...turn, progress: 1, transferProgress: 1, ball: rest });
    expect(coins()).toHaveLength(1);
    const next = one.x === mark.x && one.y === mark.y ? two : one;
    expect(coins()).toEqual([next]);
    const back = tileCenterIso(leave.x, leave.y, 0, rotation);
    expect(ellipse.mock.calls).toContainEqual([back.x + .5, back.y, 2.6, 1.35]);
    // From address through replacement, both sides of a turn use the
    // same screen positions regardless of which golfer is the striker.
    ellipse.mockClear();
    render(7, { ...turn, index: 6, golferId: "c", golferName: "Casey", shotId: "tap",
      shot: { ...turn.shot, from: leave, landing: leave, rest: pin, lieAfter: "cup" },
      golfer: leave, ball: leave, landing: leave, rest: pin,
      partner: { golferId: "j", position: rest, ball: rest },
      pair: { pin, start: turn.pair.end, end: [
        { ...jordan, lie: rest, ball: rest, aim: pin }, { golferId: "c", lie: pin, finished: true },
      ] } });
    expect(coins()).toEqual([next]);
    expect(Math.hypot(next.x - back.x, next.y - back.y + 4)).toBeGreaterThan(6);
    expect(Math.hypot(next.x - cup.x, 2 * (next.y - cup.y))).toBeGreaterThan(8);
    host.dispose();
  });

  it.each([0, 90, 180, 270] as const)("holds one mark through two putts on a direct seek at %i°", rotation => {
    const layer = new PIXI.Container();
    const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer)]);
    const pin = { x: 8, y: 4 }, first = { x: 8.51, y: 4.136 }, short = { x: 8.011, y: 4.047 };
    const leave = { x: 8.012, y: 4.017 };
    const surfaceHeightAt = (x: number) => .4 * (x - pin.x - .5);
    const markedFor = [{ lie: first, aim: short }, { lie: short, aim: pin }];
    const waiting = { golferId: "b", lie: leave, ball: leave, marked: true, markedFor, finished: false };
    const address = (i: number) => ({ ...markedFor[i], golferId: "a", ball: markedFor[i].lie, finished: false });
    const view = (i: number, progress = 0, transferProgress = 0) => {
      const { lie: from, aim: rest } = markedFor[i];
      return { rotation, surfaceHeightAt, reducedMotion: false, openingMarker: {
        previewId: "repeated", golferId: "a", golferName: "Jordan", shotId: "putt" + i, index: 5 + i, total: 8,
        shot: { shotNumber: i + 3, intent: "approach" as const, club: "Putter", from, landing: from, rest,
          lieAfter: i ? "cup" : "green", penaltyStrokes: 0 },
        progress, transferProgress, golfer: from, ball: from, landing: from, rest, complete: false,
        partner: { golferId: "b", position: leave, ball: leave },
        pair: { pin, start: [address(i), waiting], end: i
          ? [{ golferId: "a", lie: pin, finished: true }, { ...waiting, marked: false, markedFor: undefined, aim: pin }]
          : [address(1), waiting] },
      } };
    };
    host.sync(snapshot(1, view(1)));
    const graphic = layer.children[0] as PIXI.Graphics;
    const ellipse = vi.spyOn(graphic, "ellipse");
    const coin = (revision: number, frame: ReturnType<typeof view>) => {
      ellipse.mockClear();
      host.sync(snapshot(revision, frame));
      return ellipse.mock.calls.filter(([, , w, h]) => w === 2.5 && h === 1.2).map(([x, y]) => ({ x, y }));
    };
    const mark = coin(2, view(1));
    expect(mark).toHaveLength(1);
    if (rotation === 0) {
      const cup = tileCenterIso(pin.x, pin.y, 0, rotation);
      expect(Math.abs(mark[0].x - (cup.x - 7.91))).toBeGreaterThan(9);
    }
    expect(coin(3, view(0))).toEqual(mark);
    expect(coin(4, view(0, 1, .95))).toEqual(mark);
    expect(coin(5, view(1, .6))).toEqual(mark);
    expect(coin(6, view(1, 1, 1))).toEqual([]);
    for (const { lie, aim } of markedFor) {
      for (let i = 0; i <= 20; i++) {
        const x = lie.x + (aim.x - lie.x) * i / 20;
        const p = tileCenterIso(x, lie.y + (aim.y - lie.y) * i / 20, surfaceHeightAt(x + .5), rotation);
        expect(Math.hypot(p.x - mark[0].x, p.y - 4 - mark[0].y)).toBeGreaterThan(6);
      }
    }
    host.dispose();
  });

  it("keeps the penalty ball at touchdown across rotations, elevations, and quality tiers", () => {
    const shot = { id: "shot-relief", shotNumber: 2, intent: "recovery" as const, club: "6i", from: { x: 1, y: 1 }, landing: { x: 5, y: 4 }, rest: { x: 12, y: 12 }, lieAfter: "penalty-relief", penaltyStrokes: 1 };
    for (const rotation of [0, 90, 180, 270] as const) {
      for (const graphicsQuality of ["low", "medium", "high"] as const) {
        const layer = new PIXI.Container();
        const host = new SceneSystemHost([createOpeningPreviewSceneSystem(layer)]);
        expect(() => host.sync(snapshot(1, {
          rotation, graphicsQuality, reducedMotion: graphicsQuality === "low", surfaceHeightAt: () => 3,
          openingMarker: {
            previewId: "preview-1", golferId: "golfer-1", golferName: "Preview", shotId: shot.id, shot,
            index: 0, total: 1, progress: 1, golfer: shot.rest, ball: shot.rest, landing: shot.landing, rest: shot.rest, complete: false,
          },
        }))).not.toThrow();
        const graphic = layer.children[0] as PIXI.Graphics & { __coursecraftOpeningPreview?: { impactCount: number } };
        expect(graphic.__coursecraftOpeningPreview?.impactCount).toBeLessThanOrEqual(1);
        host.dispose();
        expect(layer.children).toEqual([]);
      }
    }
  });
});
