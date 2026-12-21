import { practicePennant, type Box } from "./greenLayout";
import * as PIXI from "pixi.js";
import { getPinPosition, getTeeBox, resolveCourseSetup } from "../../../game/models/courseSetup";
import { PIN_ROTATIONS, TEE_SETS, type Point, type TeeSet } from "../../../game/models/types";
import { TILE_H, TILE_W, tileCenterIso } from "../../../game/render/iso";
import { walkingMs } from "../../../game/presentation/walking";
import { entityDepth } from "../../../game/render/objectPlacement";
import { drawGreenExitSign, drawTeeDeck, drawTeeWalk, teeWalkClearance } from "./teeDecks";
import { greenExitSigns } from "./teeWayfinding";
import type { RenderSnapshot } from "../RenderSnapshot";
import type { RenderSceneSystem } from "../SceneSystemHost";

type LivePosition = Point & {
  currentHoleId?: string;
  shot?: "putt" | "swing" | null;
  greenAction?: { kind: string };
  teeSet?: TeeSet;
  ballMotion?: { identity: { holeId: string }; events: readonly { kind: string }[] } | null;
};

// Tend once for the incoming pair, even when the golfers cross the
// pennant several steps apart. Use the replay clock so seeking and
// changing the viewing angle cannot restart the fade.
function approachingPinAlpha(frame: NonNullable<RenderSnapshot["openingMarker"]>, pin: Point, nearby: (p: Point) => boolean) {
  const { pair, transferDurationMs: duration, transferProgress = 0 } = frame;
  if (frame.progress !== 1 || !duration || !pair || pair.pin.x !== pin.x || pair.pin.y !== pin.y) return 1;
  const next = pair.end.find(player => player.aim);
  if (!next || !nearby(next.lie)) return 1;

  // Allow three tiles of walking with the pin out. On a short approach
  // the flag stays up for at least half the walk (progress .2 to .6).
  const remaining = (1 - transferProgress) * duration;
  const lead = Math.min(walkingMs(3), .32 * duration);
  const fade = Math.min(walkingMs(.5), .08 * duration);
  return Math.max(0, Math.min(1, (remaining - lead) / fade));
}

const MARKER_LABEL = "hole-marker";
const FLAG_LABEL = "hole-pin-flag";

export interface HoleMarkersSceneDependencies {
  /** Playback advances between marker rebuilds, including two shots from one tee. */
  readonly readOpeningMarker?: () => RenderSnapshot["openingMarker"];
  readonly createGraphics?: () => PIXI.Graphics;
}

export interface HoleMarkersSceneSystem extends RenderSceneSystem {
  readonly id: "holeMarkers";
  tick(nowMs: number, golfers?: readonly LivePosition[], tendedHoleId?: string, practice?: readonly Box[]): void;
  markerCount(): number;
  flagCount(): number;
  rebuildCount(): number;
}

/** Owns every authored/draft tee and cup decal plus the live pin-flag pool. */
export function createHoleMarkersSceneSystem(
  terrainDecals: PIXI.Container,
  objects: PIXI.Container,
  dependencies: HoleMarkersSceneDependencies = {},
): HoleMarkersSceneSystem {
  const createGraphics = dependencies.createGraphics ?? (() => new PIXI.Graphics());
  let markerPool: PIXI.Graphics[] = [];
  let activeMarkerCount = 0;
  const flags = new Map<number, PIXI.Graphics>();
  let current: RenderSnapshot | null = null;
  let rebuilds = 0;
  const liveDecks = new Map<string, { marker: PIXI.Graphics; point: Point; set: TeeSet }[]>();

  const acquireMarker = () => {
    const index = activeMarkerCount++;
    const graphic = markerPool[index] ?? createGraphics();
    if (!markerPool[index]) markerPool.push(graphic);
    graphic.clear();
    graphic.visible = true;
    graphic.alpha = 1;
    graphic.label = MARKER_LABEL;
    // The legacy effect recreated marker graphics as direct terrain-decal
    // children. Re-appending on every marker revision preserves its stacking
    // above already-mounted route/architecture overlays for marker-only edits.
    graphic.parent?.removeChild(graphic);
    terrainDecals.addChild(graphic);
    return graphic;
  };

  const hideUnusedMarkers = () => {
    for (let index = activeMarkerCount; index < markerPool.length; index++) {
      markerPool[index].clear();
      markerPool[index].visible = false;
    }
  };

  const drawMarker = (snapshot: RenderSnapshot, point: Point, fill: number, alpha = 1) => {
    const graphic = acquireMarker();
    const center = tileCenterIso(
      point.x,
      point.y,
      snapshot.surfaceHeightAt(point.x + 0.5, point.y + 0.5),
      snapshot.rotation,
    );
    graphic.ellipse(center.x, center.y, TILE_W * 0.18, TILE_H * 0.36);
    graphic.fill({ color: fill, alpha });
    graphic.stroke({ width: 2, color: 0xffffff, alpha });
  };

  const drawCup = (snapshot: RenderSnapshot, green: Point, alpha = 1) => {
    const graphic = acquireMarker();
    const center = tileCenterIso(
      green.x,
      green.y,
      snapshot.surfaceHeightAt(green.x + 0.5, green.y + 0.5),
      snapshot.rotation,
    );
    graphic.ellipse(center.x, center.y, 3.2, 1.6);
    graphic.fill({ color: 0x112e25, alpha });
    graphic.stroke({ width: 0.65, color: 0xfff8d9, alpha: 0.6 * alpha });
  };

  const drawFlag = (graphic: PIXI.Graphics, snapshot: RenderSnapshot, holeIndex: number, nowMs: number, golfers?: readonly LivePosition[], tendedHoleId?: string, practice?: readonly Box[]) => {
    const phase = snapshot.animationsEnabled ? nowMs / 160 + holeIndex * 1.3 : 0;
    const waveOne = Math.sin(phase) * 2.8;
    const waveTwo = Math.sin(phase + 0.9) * 4;
    const flagColor = snapshot.flagColor ?? "#d9534f";
    graphic.clear();
    // The cup lives on the turf. Only the pole and pennant can occlude a golfer.
    if (tendedHoleId && snapshot.holes[holeIndex].id === tendedHoleId) return;
    // Tend the flag for a nearby stroke. Keep the cup in place, including
    // during flag ticks, without rebuilding all markers on every ball frame.
    const opening = dependencies.readOpeningMarker ? dependencies.readOpeningMarker() : snapshot.openingMarker;
    const from = opening?.shot.from;
    let pinAlpha = 1;
    if (from || golfers?.length) {
      const hole = snapshot.holes[holeIndex];
      const pin = getPinPosition(hole, snapshot.course.activePinRotation ?? "A") ?? getPinPosition(hole, "A");
      if (pin) {
        // Keep the pole out of the golfer's silhouette from address through
        // the walk to the cup. A group on an adjacent hole keeps its flag.
        const nearby = (p: Point) => Math.hypot(pin.x - p.x, pin.y - p.y) <= 1.35;
        if (from && nearby(from)) return;
        if (opening && !snapshot.reducedMotion) {
          pinAlpha = approachingPinAlpha(opening, pin, nearby);
          if (!pinAlpha) return;
        }
        if (golfers?.some(g => {
          if (g.currentHoleId && hole.id && g.currentHoleId !== hole.id) {
            // Scoring advances the hole before the golfer finishes the
            // acknowledgement and walks clear of the previous cup.
            return g.ballMotion?.identity.holeId === hole.id
              && g.ballMotion.events.at(-1)?.kind === "hole_out" && nearby(g);
          }
          // Position-only previews cannot tell us when a ball is being
          // retrieved. In live play keep the flag up for a clear sightline.
          if (nearby(g) && (g.shot === undefined || g.greenAction?.kind === "pickup"
            || Math.hypot(g.x - pin.x, g.y - pin.y) < .42)) return true;
          // From across the green, a golfer beyond the usual tending
          // radius can still sit directly behind the pole or pennant.
          if (Math.abs(g.x - pin.x) > 3 || Math.abs(g.y - pin.y) > 3) return false;
          const z = snapshot.surfaceHeightAt(g.x + .5, g.y + .5);
          if (entityDepth(g.x, g.y, z, snapshot.rotation) >= graphic.zIndex) return false;
          const feet = tileCenterIso(g.x, g.y, z, snapshot.rotation);
          const dx = feet.x - graphic.position.x, dy = feet.y - graphic.position.y;
          const pole = Math.abs(dx) <= 8 && dy >= -46 && dy <= 27;
          const pennant = dx >= -6 && dx <= 28 && dy >= -46 && dy <= -6;
          return pole || pennant;
        })) return;
      }
    }
    const width = practice?.length ? practicePennant(graphic.position, practice) : 1;
    if (!width) return;
    graphic.moveTo(0, 1);
    graphic.lineTo(0, -46);
    graphic.stroke({ width: 4, color: 0x173f31, alpha: 0.92 * pinAlpha });
    graphic.moveTo(0, 0);
    graphic.lineTo(0, -46);
    graphic.stroke({ width: 2, color: 0xfff9dc, alpha: pinAlpha });
    graphic.poly([0, -46, 18 * width, -40.5 + waveOne, 0, -33]);
    graphic.fill({ color: flagColor, alpha: pinAlpha });
    graphic.stroke({ width: 1.5, color: 0x173f31, alpha: 0.9 * pinAlpha });
    graphic.poly([12 * width, -42 + waveOne * 0.8, 18 * width, -40.5 + waveOne, 23 * width, -39 + waveTwo, 12 * width, -37.5]);
    graphic.fill({ color: flagColor, alpha: 0.85 * pinAlpha });
    graphic.stroke({ width: 1.2, color: 0x173f31, alpha: 0.8 * pinAlpha });
  };

  const render = (snapshot: RenderSnapshot) => {
    current = snapshot;
    rebuilds++;
    activeMarkerCount = 0;
    liveDecks.clear();
    if (snapshot.showMarkers !== false) {
      let clear: ReturnType<typeof teeWalkClearance> | undefined;
      for (const [index, hole] of snapshot.holes.entries()) {
        const activeRotation = snapshot.course.activePinRotation ?? "A";
        const activePin = getPinPosition(hole, activeRotation) ?? getPinPosition(hole, "A");
        const target = hole.waypoints?.[0] ?? (snapshot.activeTeeHoleIndex === index
          ? snapshot.activeShotDestinations?.[0] : null) ?? activePin;
        const selected = resolveCourseSetup(hole, snapshot.playerRound?.teeSet ?? snapshot.selectedTeeSet);
        const anchor = getTeeBox(hole, "member") ?? selected.tee;
        const pads = TEE_SETS.flatMap(set => {
          const tee = getTeeBox(hole, set);
          return tee ? [{ set, tee, graphic: acquireMarker(), needsSign: true }] : [];
        });
        // Ground strokes go below every deck, including the anchor. A split
        // arrangement retains matching numbered posts instead of a fake path.
        if (anchor && pads.length > 1) {
          if (hole.id) liveDecks.set(hole.id, pads.map(p => ({ marker: p.graphic, point: p.tee, set: p.set })));
          clear ??= teeWalkClearance(snapshot);
          for (const pad of pads) {
            if (pad.tee === anchor || !clear(anchor, pad.tee, index)) continue;
            drawTeeWalk(pads[0].graphic, snapshot, anchor, pad.tee);
            pad.needsSign = false;
          }
        }
        for (const { set, tee, graphic, needsSign } of pads) {
          drawTeeDeck(graphic, snapshot, tee, target, set, set === selected.teeSet, needsSign ? index + 1 : null);
        }
        for (const pinRotation of PIN_ROTATIONS) {
          const pin = getPinPosition(hole, pinRotation);
          if (pin) {
            const active = pinRotation === activeRotation
              || (!getPinPosition(hole, activeRotation) && pinRotation === "A");
            drawCup(snapshot, pin, active ? 1 : 0.28);
          }
        }
      }
      for (const sign of greenExitSigns(snapshot)) {
        drawGreenExitSign(acquireMarker(), snapshot, sign.point, sign.tee, sign.number);
      }
      if (snapshot.draftTee) drawTeeDeck(acquireMarker(), snapshot, snapshot.draftTee, snapshot.draftGreen, snapshot.selectedTeeSet ?? "member", true, null, true);
      if (snapshot.draftGreen) drawMarker(snapshot, snapshot.draftGreen, 0x1b5e20, 0.55);
    } else {
      // Photo mode hides the editing markers. The physical cup remains
      // on the turf even when a nearby golfer takes the flag out.
      for (const hole of snapshot.holes) {
        const pin = getPinPosition(hole, snapshot.course.activePinRotation ?? "A") ?? getPinPosition(hole, "A");
        if (pin) drawCup(snapshot, pin);
      }
    }
    hideUnusedMarkers();

    const liveHoles = new Set<number>();
    snapshot.holes.forEach((hole, holeIndex) => {
      const pin = getPinPosition(hole, snapshot.course.activePinRotation ?? "A") ?? getPinPosition(hole, "A");
      if (!pin) return;
      liveHoles.add(holeIndex);
      let graphic = flags.get(holeIndex);
      if (!graphic) {
        graphic = createGraphics();
        graphic.label = FLAG_LABEL;
        flags.set(holeIndex, graphic);
        objects.addChild(graphic);
      }
      const elevation = snapshot.surfaceHeightAt(pin.x + 0.5, pin.y + 0.5);
      const center = tileCenterIso(pin.x, pin.y, elevation, snapshot.rotation);
      graphic.position.set(center.x, center.y);
      graphic.zIndex = entityDepth(pin.x + 0.5, pin.y + 0.5, elevation, snapshot.rotation) + 0.05;
      drawFlag(graphic, snapshot, holeIndex, performance.now());
    });
    for (const [holeIndex, graphic] of flags) {
      if (liveHoles.has(holeIndex)) continue;
      graphic.parent?.removeChild(graphic);
      graphic.destroy();
      flags.delete(holeIndex);
    }
  };

  const destroy = () => {
    current = null;
    liveDecks.clear();
    for (const graphic of markerPool) {
      graphic.parent?.removeChild(graphic);
      graphic.destroy();
    }
    markerPool = [];
    activeMarkerCount = 0;
    for (const graphic of flags.values()) {
      graphic.parent?.removeChild(graphic);
      graphic.destroy();
    }
    flags.clear();
  };

  return {
    id: "holeMarkers",
    create(snapshot) {
      render(snapshot);
    },
    update: render,
    destroy,
    tick(nowMs, golfers, tendedHoleId, practice) {
      if (!current) return;
      if (liveDecks.size) {
        // The player at address can use a different deck from the inspector.
        // Dim the other pads slightly without rebuilding geometry on a tick.
        for (const pads of liveDecks.values()) for (const pad of pads) pad.marker.alpha = 1;
        for (const golfer of golfers ?? []) {
          if (!golfer.currentHoleId || !golfer.teeSet) continue;
          const pads = liveDecks.get(golfer.currentHoleId);
          const occupied = pads?.find(p => p.set === golfer.teeSet);
          if (!pads || !occupied || Math.hypot(occupied.point.x - golfer.x, occupied.point.y - golfer.y) > .65) continue;
          for (const pad of pads) pad.marker.alpha = pad === occupied ? 1 : .73;
        }
      }
      for (const [holeIndex, graphic] of flags) drawFlag(graphic, current, holeIndex, nowMs, golfers, tendedHoleId, practice);
    },
    markerCount: () => activeMarkerCount,
    flagCount: () => flags.size,
    rebuildCount: () => rebuilds,
  };
}
