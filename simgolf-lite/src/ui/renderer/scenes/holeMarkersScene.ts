import * as PIXI from "pixi.js";
import { getPinPosition, getTeeBox } from "../../../game/models/courseSetup";
import { PIN_ROTATIONS, TEE_SETS, type Point } from "../../../game/models/types";
import { TILE_H, TILE_W, tileCenterIso, worldToIso } from "../../../game/render/iso";
import { entityDepth } from "../../../game/render/objectPlacement";
import type { RenderSnapshot } from "../RenderSnapshot";
import type { RenderSceneSystem } from "../SceneSystemHost";

type LivePosition = Point & { currentHoleId?: string };

const MARKER_LABEL = "hole-marker";
const FLAG_LABEL = "hole-pin-flag";

export interface HoleMarkersSceneDependencies {
  readonly createGraphics?: () => PIXI.Graphics;
}

export interface HoleMarkersSceneSystem extends RenderSceneSystem {
  readonly id: "holeMarkers";
  tick(nowMs: number, golfers?: readonly LivePosition[]): void;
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

  const acquireMarker = () => {
    const index = activeMarkerCount++;
    const graphic = markerPool[index] ?? createGraphics();
    if (!markerPool[index]) markerPool.push(graphic);
    graphic.clear();
    graphic.visible = true;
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

  const drawTee = (snapshot: RenderSnapshot, tee: Point, green: Point | null, alpha = 1) => {
    const graphic = acquireMarker();
    const elevation = snapshot.surfaceHeightAt(tee.x + 0.5, tee.y + 0.5);
    const center = tileCenterIso(tee.x, tee.y, elevation, snapshot.rotation);
    graphic.ellipse(center.x, center.y, TILE_W * 0.3, TILE_H * 0.3);
    graphic.fill({ color: 0x9a7a58, alpha: 0.9 * alpha });
    let perpendicularX = 0.7;
    let perpendicularY = -0.7;
    if (green) {
      const deltaX = green.x - tee.x;
      const deltaY = green.y - tee.y;
      const length = Math.max(1e-6, Math.hypot(deltaX, deltaY));
      perpendicularX = -deltaY / length;
      perpendicularY = deltaX / length;
    }
    for (const side of [-0.28, 0.28]) {
      const marker = worldToIso(
        tee.x + 0.5 + perpendicularX * side,
        tee.y + 0.5 + perpendicularY * side,
        elevation,
        snapshot.rotation,
      );
      graphic.circle(marker.x, marker.y - 2, 2.2);
      graphic.fill({ color: 0xe8c15a, alpha });
      graphic.stroke({ width: 1, color: 0x6b5426, alpha });
    }
  };

  const drawCup = (snapshot: RenderSnapshot, green: Point, alpha = 1) => {
    const graphic = acquireMarker();
    const center = tileCenterIso(
      green.x,
      green.y,
      snapshot.surfaceHeightAt(green.x + 0.5, green.y + 0.5),
      snapshot.rotation,
    );
    graphic.ellipse(center.x, center.y, 4.5, 2.2);
    graphic.fill({ color: 0x1c2b1c, alpha });
    graphic.stroke({ width: 1, color: 0xe9efe4, alpha: 0.85 * alpha });
  };

  const drawFlag = (graphic: PIXI.Graphics, snapshot: RenderSnapshot, holeIndex: number, nowMs: number, golfers?: readonly LivePosition[]) => {
    const phase = snapshot.animationsEnabled ? nowMs / 160 + holeIndex * 1.3 : 0;
    const waveOne = Math.sin(phase) * 2.8;
    const waveTwo = Math.sin(phase + 0.9) * 4;
    const flagColor = snapshot.flagColor ?? "#d9534f";
    graphic.clear();
    graphic.circle(0, 0, 4.5);
    graphic.fill({ color: 0x173f31, alpha: 0.78 });
    graphic.stroke({ width: 1.5, color: 0xfff4ba, alpha: 0.95 });
    // Tend the flag for a nearby stroke. Keep the cup in place, including
    // during flag ticks, without rebuilding all markers on every ball frame.
    const from = snapshot.openingMarker?.shot.from;
    if (from || golfers?.length) {
      const hole = snapshot.holes[holeIndex];
      const pin = getPinPosition(hole, snapshot.course.activePinRotation ?? "A") ?? getPinPosition(hole, "A");
      if (pin) {
        // Keep the pole out of the golfer's silhouette from address through
        // the walk to the cup. A group on an adjacent hole keeps its flag.
        const nearby = (p: Point) => Math.hypot(pin.x - p.x, pin.y - p.y) <= 1.35;
        if (from && nearby(from)) return;
        if (golfers?.some(g => {
          if (g.currentHoleId && hole.id && g.currentHoleId !== hole.id) return false;
          if (nearby(g)) return true;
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
    graphic.moveTo(0, 1);
    graphic.lineTo(0, -46);
    graphic.stroke({ width: 4, color: 0x173f31, alpha: 0.92 });
    graphic.moveTo(0, 0);
    graphic.lineTo(0, -46);
    graphic.stroke({ width: 2, color: 0xfff9dc, alpha: 1 });
    graphic.poly([0, -46, 18, -40.5 + waveOne, 0, -33]);
    graphic.fill(flagColor);
    graphic.stroke({ width: 1.5, color: 0x173f31, alpha: 0.9 });
    graphic.poly([12, -42 + waveOne * 0.8, 18, -40.5 + waveOne, 22, -39 + waveTwo, 12, -37.5]);
    graphic.fill({ color: flagColor, alpha: 0.85 });
    graphic.stroke({ width: 1.2, color: 0x173f31, alpha: 0.8 });
  };

  const render = (snapshot: RenderSnapshot) => {
    current = snapshot;
    rebuilds++;
    activeMarkerCount = 0;
    if (snapshot.showMarkers !== false) {
      for (const hole of snapshot.holes) {
        const activeRotation = snapshot.course.activePinRotation ?? "A";
        const activePin = getPinPosition(hole, activeRotation) ?? getPinPosition(hole, "A");
        for (const teeSet of TEE_SETS) {
          const tee = getTeeBox(hole, teeSet);
          if (tee) drawTee(snapshot, tee, activePin, teeSet === (snapshot.selectedTeeSet ?? "member") ? 1 : 0.34);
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
      if (snapshot.draftTee) drawTee(snapshot, snapshot.draftTee, snapshot.draftGreen, 0.55);
      if (snapshot.draftGreen) drawMarker(snapshot, snapshot.draftGreen, 0x1b5e20, 0.55);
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
    tick(nowMs, golfers) {
      if (!current) return;
      for (const [holeIndex, graphic] of flags) drawFlag(graphic, current, holeIndex, nowMs, golfers);
    },
    markerCount: () => activeMarkerCount,
    flagCount: () => flags.size,
    rebuildCount: () => rebuilds,
  };
}
