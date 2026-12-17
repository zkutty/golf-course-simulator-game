import { completePathPreviewCompute } from "../../../game/render/pathPreviewTelemetry";
import * as PIXI from "pixi.js";
import { buildGreenSurfaceOverlayCommands } from "../../../game/greens/greenSurfaceRender";
import type { Course, Point, SurfaceFeature } from "../../../game/models/types";
import {
  defaultSurfaceTangents,
  sampleCorridor,
  sampleRegion,
} from "../../../game/models/surfaceIntent";
import { ringSignedArea } from "../../../game/render/landscapeGeometry";
import { worldToIso } from "../../../game/render/iso";
import type {
  RenderSnapshot,
  SurfaceEditorRenderSnapshot,
} from "../../../game/render/renderSnapshot";
import type { RenderSceneSystem } from "../SceneSystemHost";
import type { ContinuousPathPlan } from "../../../game/paths/continuousPathPlan";

function surfaceFeaturePoints(feature: SurfaceFeature): Point[] {
  return feature.geometry.kind === "corridor"
    ? feature.geometry.knots
    : feature.geometry.ring;
}

function sampledSurfacePath(feature: SurfaceFeature): Point[] {
  return feature.geometry.kind === "corridor"
    ? sampleCorridor(feature.geometry.knots, 0.2, feature.geometry.tangents)
    : sampleRegion(feature.geometry.ring, feature.geometry.tangents);
}

/** Clip final role triangles, so a local ghost retains exact junctions and holes. */
export function surfacePathPreviewPolygons(
  plan: ContinuousPathPlan | null | undefined,
  coverage: readonly number[] | undefined,
  width: number,
  height: number,
): readonly (readonly Point[])[] {
  if (!plan || !coverage?.length) return [];
  const active = new Set(coverage);
  const polygons: Point[][] = [];
  const clip = (points: Point[], axis: "x" | "y", bound: number, sign: number): Point[] => {
    const result: Point[] = [];
    for (let index = 0; index < points.length; index++) {
      const a = points[index]; const b = points[(index + 1) % points.length];
      const da = sign * (a[axis] - bound); const db = sign * (b[axis] - bound);
      if (da >= 0) result.push(a);
      if ((da < 0) !== (db < 0)) {
        const t = da / (da - db);
        result.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
      }
    }
    return result;
  };
  for (const { indices, positions } of plan.layers) {
    let lastA = -1;
    let lastC = -1;
    let pointA: Point | undefined;
    let pointC: Point | undefined;
    for (let index = 0; index < indices.length; index += 3) {
      const a = indices[index] * 2;
      const b = indices[index + 1] * 2;
      const c = indices[index + 2] * 2;
      const ax = positions[a], ay = positions[a + 1];
      const bx = positions[b], by = positions[b + 1];
      const cx = positions[c], cy = positions[c + 1];
      const left = Math.min(ax, bx, cx);
      const right = Math.max(ax, bx, cx);
      const top = Math.min(ay, by, cy);
      const bottom = Math.max(ay, by, cy);
      const minX = Math.max(0, Math.floor(left));
      const minY = Math.max(0, Math.floor(top));
      const maxX = Math.min(width - 1, Math.ceil(right) - 1);
      const maxY = Math.min(height - 1, Math.ceil(bottom) - 1);
      // Most triangles are already in one accepted tile. Apply the same signed
      // area test before allocating points, and reuse a quad's shared diagonal.
      if (minX === maxX && minY === maxY && left >= minX && right <= minX + 1 && top >= minY && bottom <= minY + 1) {
        if (active.has(minY * width + minX)
          && Math.abs((0 + (ax * by - bx * ay) + (bx * cy - cx * by) + (cx * ay - ax * cy)) / 2) > 1e-12) {
          const sharedB = b === lastC ? pointC : undefined;
          if (a !== lastA || !pointA) pointA = { x: ax, y: ay };
          if (c !== lastC || !pointC) pointC = { x: cx, y: cy };
          polygons.push([pointA, sharedB ?? { x: bx, y: by }, pointC]);
          lastA = a;
          lastC = c;
        }
        continue;
      }
      let triangle: Point[] | undefined;
      for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
        if (!active.has(y * width + x)) continue;
        triangle ??= [{ x: ax, y: ay }, { x: bx, y: by }, { x: cx, y: cy }];
        const polygon = clip(clip(clip(clip(triangle, "x", x, 1), "x", x + 1, -1), "y", y, 1), "y", y + 1, -1);
        if (polygon.length >= 3 && Math.abs(ringSignedArea(polygon)) > 1e-12) polygons.push(polygon);
      }
    }
  }
  return polygons;
}

interface PathPreviewProjection {
  surfaceHeightAt: SurfaceEditorRenderSnapshot["surfaceHeightAt"];
  rotation: SurfaceEditorRenderSnapshot["rotation"];
  projectedByX: Map<number, Map<number, Point>>;
  pointCount: number;
}

const MAX_RETAINED_PATH_PREVIEW_POINTS = 8192;

function projectPathPreview(
  polygons: readonly (readonly Point[])[],
  project: (point: Point) => Point,
  projection: PathPreviewProjection,
): PIXI.GraphicsPath {
  const path = new PIXI.GraphicsPath();
  const { projectedByX } = projection;
  let previous: readonly Point[] | undefined;
  let lastPositions: number[] | undefined;
  let column: number | undefined;
  let projectedByY: Map<number, Point> | undefined;
  for (const polygon of polygons) {
    const positions = new Array<number>(polygon.length * 2);
    // Each sweep quad emits [A,B,C] and [A,C,D]. The clipper shares the
    // actual objects only for intact triangles, so no coordinate tolerance
    // or assumptions about the terrain are needed to reuse the diagonal.
    let first = 0;
    if (previous && lastPositions && polygon[0] === previous[0] && polygon[1] === previous[2]) {
      positions[0] = lastPositions[0]; positions[1] = lastPositions[1];
      positions[2] = lastPositions[4]; positions[3] = lastPositions[5];
      first = 2;
    }
    for (let index = first; index < polygon.length; index++) {
      const point = polygon[index];
      if (!projectedByY || column !== point.x) {
        column = point.x;
        projectedByY = projectedByX.get(column);
        if (!projectedByY) {
          projectedByY = new Map();
          projectedByX.set(column, projectedByY);
        }
      }
      let projected = projectedByY.get(point.y);
      if (!projected) {
        projected = project(point);
        projectedByY.set(point.y, projected);
        projection.pointCount++;
      }
      positions[index * 2] = projected.x;
      positions[index * 2 + 1] = projected.y;
    }
    path.poly(positions);
    previous = polygon;
    lastPositions = positions;
  }
  return path;
}

function drawSurfaceEditor(
  graphics: PIXI.Graphics,
  state: SurfaceEditorRenderSnapshot | undefined,
  pathPreviewPolygons: readonly (readonly Point[])[],
  projection: PathPreviewProjection | null,
): void {
  graphics.clear();
  if (!state) return;

  const project = (point: Point) => worldToIso(
    point.x,
    point.y,
    state.surfaceHeightAt(point.x, point.y),
    state.rotation,
  );

  if (state.editorMode === "SCULPT" || state.showGridOverlays) {
    // greenSurfaceRender consumes exactly this compact Course projection.
    const course = {
      width: state.width,
      height: state.height,
      tiles: state.tiles,
      elevations: state.elevations,
      greenSurface: state.greenSurface,
    } as Course;
    const overlay = buildGreenSurfaceOverlayCommands({
      course,
      surface: state.previewSurface,
      colorVision: state.colorVision,
      quality: state.graphicsQuality,
    });
    for (const shade of overlay.shades) {
      const corners = [
        project({ x: shade.x + 0.5, y: shade.y }),
        project({ x: shade.x + 1, y: shade.y + 0.5 }),
        project({ x: shade.x + 0.5, y: shade.y + 1 }),
        project({ x: shade.x, y: shade.y + 0.5 }),
      ];
      graphics.poly(corners.flatMap((point) => [point.x, point.y]));
      graphics.fill({
        color: shade.uphill ? overlay.palette.uphill : overlay.palette.downhill,
        alpha: shade.intensity,
      });
    }
    for (const contour of overlay.contours) {
      const from = project(contour.from);
      const to = project(contour.to);
      graphics.moveTo(from.x, from.y);
      graphics.lineTo(to.x, to.y);
      graphics.stroke({ width: contour.major ? 2.5 : 1.7, color: overlay.palette.outline, alpha: 0.58, cap: "round" });
      graphics.moveTo(from.x, from.y);
      graphics.lineTo(to.x, to.y);
      graphics.stroke({ width: contour.major ? 1.2 : 0.75, color: overlay.palette.contour, alpha: 0.92, cap: "round" });
    }
    for (const line of overlay.fallLines) {
      const from = project(line.from);
      const to = project(line.to);
      graphics.moveTo(from.x, from.y);
      graphics.lineTo(to.x, to.y);
      graphics.stroke({ width: 2.6, color: overlay.palette.outline, alpha: 0.72, cap: "round" });
      // Alternating light dots make fall direction legible without hue.
      for (const fraction of [0.2, 0.5, 0.8]) {
        graphics.circle(from.x + (to.x - from.x) * fraction, from.y + (to.y - from.y) * fraction, 1.5);
        graphics.fill({ color: overlay.palette.contour, alpha: 0.95 });
      }
    }
    for (const arrow of overlay.arrows) {
      const at = project(arrow.at);
      const tip = project({
        x: arrow.at.x + arrow.downhill.x * 0.22,
        y: arrow.at.y + arrow.downhill.y * 0.22,
      });
      const tail = project({
        x: arrow.at.x - arrow.downhill.x * 0.12,
        y: arrow.at.y - arrow.downhill.y * 0.12,
      });
      graphics.moveTo(tail.x, tail.y);
      graphics.lineTo(tip.x, tip.y);
      graphics.stroke({ width: 2.2, color: overlay.palette.downhill, alpha: 0.96, cap: "round" });
      const angle = Math.atan2(tip.y - at.y, tip.x - at.x);
      for (const side of [-1, 1]) {
        graphics.moveTo(tip.x, tip.y);
        graphics.lineTo(tip.x - Math.cos(angle + side * 0.55) * 6, tip.y - Math.sin(angle + side * 0.55) * 6);
        graphics.stroke({ width: 2, color: overlay.palette.downhill, alpha: 0.96, cap: "round" });
      }
    }
  }

  if (state.editorMode !== "PAINT") return;
  const drawPath = (points: readonly Point[], closed: boolean, color: number, alpha: number) => {
    if (points.length < 2) return;
    const first = project(points[0]);
    graphics.moveTo(first.x, first.y);
    for (let index = 1; index < points.length; index++) {
      const current = project(points[index]);
      graphics.lineTo(current.x, current.y);
    }
    if (closed) graphics.lineTo(first.x, first.y);
    graphics.stroke({ width: 2.2, color, alpha, cap: "round", join: "round" });
  };

  // These disjoint polygons come only from the final G triangles intersecting
  // the edit footprint. Empty loop interiors stay empty without ring repair.
  if (projection) {
    // Submit a single Graphics path for polygons already in screen space.
    // This avoids copying the same Graphics transform for each triangle.
    graphics.path(projectPathPreview(pathPreviewPolygons, project, projection));
    graphics.fill({ color: state.pathPreviewAffordable === false ? 0xff7664 : 0xffe28a, alpha: .38 });
  }

  if (state.terrainTool === "spline" && state.splineDraft.length > 0) {
    const previewPoints = state.splineHover
      ? [...state.splineDraft, state.splineHover]
      : state.splineDraft;
    drawPath(sampleCorridor(previewPoints), false, 0xffe28a, 0.95);
    for (const point of state.splineDraft) {
      const projected = project(point);
      graphics.circle(projected.x, projected.y, 4.5);
      graphics.fill({ color: 0xfff4bf, alpha: 0.98 });
      graphics.stroke({ width: 1.5, color: 0x493712, alpha: 0.95 });
    }
  }

  if (state.terrainTool === "edit" && state.selectedFeature) {
    drawPath(
      sampledSurfacePath(state.selectedFeature),
      state.selectedFeature.geometry.kind === "region",
      0xffe28a,
      0.95,
    );
    const points = surfaceFeaturePoints(state.selectedFeature);
    points.forEach((point, index) => {
      const projected = project(point);
      graphics.circle(projected.x, projected.y, index === state.selectedNode ? 6 : 4.5);
      graphics.fill({
        color: index === state.selectedNode ? 0xffc64c : 0xfff4bf,
        alpha: 0.98,
      });
      graphics.stroke({ width: 1.5, color: 0x493712, alpha: 0.95 });
    });
    if (state.selectedNode != null && points[state.selectedNode]) {
      const tangents = state.selectedFeature.geometry.tangents
        ?? defaultSurfaceTangents(
          points,
          state.selectedFeature.geometry.kind === "region",
        );
      const handles = tangents[state.selectedNode];
      const node = project(points[state.selectedNode]);
      for (const handle of [handles.in, handles.out]) {
        const projected = project(handle);
        graphics.moveTo(node.x, node.y);
        graphics.lineTo(projected.x, projected.y);
        graphics.stroke({ width: 1.2, color: 0xfff0b0, alpha: 0.85 });
        graphics.circle(projected.x, projected.y, 3.8);
        graphics.fill({ color: 0x5ea8ff, alpha: 0.98 });
        graphics.stroke({ width: 1.2, color: 0x17385d, alpha: 0.95 });
      }
    }
  }
}

/** Owns the single persistent Graphics child attached to layers.surfaceEditor. */
export function createSurfaceEditorSceneSystem(
  layer: PIXI.Container,
  createGraphics: () => PIXI.Graphics = () => new PIXI.Graphics(),
  now: () => number = () => performance.now(),
): RenderSceneSystem {
  let graphics: PIXI.Graphics | null = null;
  let previousPlan: ContinuousPathPlan | null | undefined;
  let previousFootprint = "";
  let previewPolygons: readonly (readonly Point[])[] = [];
  let previewClipMs = 0;
  let projection: PathPreviewProjection | null = null;
  const resolvePreview = (state: SurfaceEditorRenderSnapshot | undefined) => {
    const startedAt = state?.pathPreview ? now() : 0;
    const footprint = `${state?.width}:${state?.height}:${state?.pathPreviewCoverage?.join(",") ?? ""}`;
    if (previousPlan !== state?.pathPreview || previousFootprint !== footprint) {
      const polygons = surfacePathPreviewPolygons(state?.pathPreview, state?.pathPreviewCoverage, state?.width ?? 0, state?.height ?? 0);
      previewClipMs = state?.pathPreview ? now() - startedAt : 0;
      previousPlan = state?.pathPreview; previousFootprint = footprint;
      previewPolygons = polygons;
    }
    return previewPolygons;
  };

  const draw = (owned: PIXI.Graphics, state: SurfaceEditorRenderSnapshot | undefined) => {
    const polygons = resolvePreview(state);
    const receipt = state?.editorMode === "PAINT" && state.pathPreview?.key === state.pathPreviewReceipt?.key ? state.pathPreviewReceipt : null;
    const startedAt = receipt ? now() : 0;
    if (state?.editorMode !== "PAINT" || !polygons.length) {
      projection = null;
    } else if (projection?.surfaceHeightAt !== state.surfaceHeightAt || projection.rotation !== state.rotation) {
      // A drag can change one part of the path while keeping many vertices
      // exactly fixed. Reuse their projection only against the same surface.
      projection = { surfaceHeightAt: state.surfaceHeightAt, rotation: state.rotation, projectedByX: new Map(), pointCount: 0 };
    }
    drawSurfaceEditor(owned, state, polygons, projection);
    if (projection && projection.pointCount > MAX_RETAINED_PATH_PREVIEW_POINTS) projection = null;
    if (receipt) completePathPreviewCompute(receipt, previewClipMs, now() - startedAt);
  };

  return {
    id: "surfaceEditor",
    create(snapshot: RenderSnapshot) {
      const next = createGraphics();
      layer.addChild(next);
      graphics = next;
      draw(next, snapshot.surfaceEditor);
    },
    update(snapshot: RenderSnapshot) {
      if (!graphics) throw new Error("Surface editor scene updated before creation");
      draw(graphics, snapshot.surfaceEditor);
    },
    destroy() {
      const owned = graphics;
      graphics = null;
      previousPlan = undefined;
      previousFootprint = "";
      previewPolygons = [];
      previewClipMs = 0;
      projection = null;
      if (!owned) return;
      if (owned.parent) owned.parent.removeChild(owned);
      owned.destroy();
    },
  };
}
