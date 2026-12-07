import {
  Buffer, GlBackBufferSystem, GlRenderTargetSystem, Mesh, MeshGeometry,
  RenderGroupSystem, RenderTargetSystem, WebGLRenderer,
} from "pixi.js";
import type { Application, Container, RenderOptions } from "pixi.js";

const MAX_MESHES = 10;
const MAX_RANGES = 4096;
const MAX_SELECTED_BYTES = 12 * 1024 * 1024;
const CELLS_PER_RANGE = 16;
const RELIEF_INDICES_PER_RANGE = 32 * 6;
const MAX_REFINED_CELLS = MAX_RANGES * 4;
const MODEL_ERROR_LIMIT = 0.4;
const RETENTION = 32;
const stockBackBufferStart: unknown = Reflect.get(GlBackBufferSystem.prototype, "renderStart");
const stockTargetStart = RenderTargetSystem.prototype.renderStart;
const stockGroupRender: unknown = Reflect.get(RenderGroupSystem.prototype, "render");

// H is a private engineering hypothesis, not a WebGL/ESSL guarantee. The
// stock affine shader uses the packed inputs and binary32-or-better
// add/multiply/FMA, with at most 16 rounding steps per contributing term.
// Precision format checks below qualify inputs, not those shader operations.
const UNIT_ERROR = 2 ** -23;
const ROUNDING_STEPS = 16;
const UNDERFLOW_ERROR = 2 ** -64;
const doubleBits = new DataView(new ArrayBuffer(8));
function up(value: number): number {
  if (value === 0) return Number.MIN_VALUE;
  if (!Number.isFinite(value)) return value;
  doubleBits.setFloat64(0, value);
  doubleBits.setBigUint64(0, doubleBits.getBigUint64(0) + (value < 0 ? -1n : 1n));
  return doubleBits.getFloat64(0);
}
const down = (value: number) => -up(-value);
const GAMMA = up(ROUNDING_STEPS * UNIT_ERROR / (1 - ROUNDING_STEPS * UNIT_ERROR));

export interface OrderedProjection {
  width: number;
  height: number;
  scale: number;
  tx: number;
  ty: number;
}

export interface OrderedRange {
  start: number;
  end: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function between(value: number, lo: number, hi: number): boolean {
  return Number.isFinite(value) && lo <= value && value <= hi;
}

interface Axis {
  scale: number;
  translation: number;
  unitOffset: number;
  clipLimit: number;
  logicalSpan: number;
}

function axis(span: number, scale: number, translation: number, sign: 1 | -1): Axis {
  const p = Math.fround(sign * (1 / span * 2));
  return {
    // Both operands of each product are binary32, so binary64 holds each
    // product exactly (including the supported subnormal input range).
    scale: p * scale,
    translation: p * translation,
    unitOffset: -sign,
    clipLimit: up(1 + up(2 * RETENTION / span)),
    logicalSpan: span,
  };
}

function axes(projection: OrderedProjection): readonly [Axis, Axis] | null {
  const { width, height, scale, tx, ty } = projection;
  if (!between(width, 256, 8192) || !between(height, 256, 8192)
    || !between(scale, 1 / 256, 4) || !between(tx, -65536, 65536) || !between(ty, -65536, 65536)) return null;
  return [
    axis(width, Math.fround(scale), Math.fround(tx), 1),
    axis(height, Math.fround(scale), Math.fround(ty), -1),
  ];
}

type ClipVisibility = "inside" | "boundary" | "outside";

function axisVisibility(a: Axis, min: number, max: number): ClipVisibility | null {
  if (!between(min, -32768, 32768) || !between(max, min, 32768)
    || Math.fround(min) !== min || Math.fround(max) !== max) return null;

  // Identity stage and layer/leaf: P * I * W * [x,y,1]. With positive
  // diagonal W and no rounding, w=1 and each axis is (p*s)*x + p*t + q.
  // Bound by the sum of term magnitudes, including cancellation. 2^-64
  // also bounds flushed subnormals. Allow 128 contributions for at most
  // 16 steps on each of three term paths plus packed inputs, each below
  // 2^-126 and amplified by at most two 2^16 factors.
  const magnitude = up(up(up(Math.abs(a.scale) * Math.max(Math.abs(min), Math.abs(max)))
    + Math.abs(a.translation)) + 1);
  const error = up(up(GAMMA * magnitude) + UNDERFLOW_ERROR);
  const first = a.scale * (a.scale >= 0 ? min : max);
  const last = a.scale * (a.scale >= 0 ? max : min);
  const lo = down(down(down(first) + a.translation) + a.unitOffset);
  const hi = up(up(up(last) + a.translation) + a.unitOffset);
  const endpointWidth = Math.max(
    up(up(up(up(first) + a.translation) + a.unitOffset) - lo),
    up(hi - down(down(down(last) + a.translation) + a.unitOffset)),
  );
  if (up(up(error + endpointWidth) * (a.logicalSpan / 2)) > MODEL_ERROR_LIMIT) return null;
  const safeLo = down(lo - error), safeHi = up(hi + error);
  if (safeLo > a.clipLimit || safeHi < -a.clipLimit) return "outside";
  return safeLo >= -a.clipLimit && safeHi <= a.clipLimit ? "inside" : "boundary";
}

function rangeVisibility(pair: readonly [Axis, Axis], range: OrderedRange): ClipVisibility | null {
  const x = axisVisibility(pair[0], range.minX, range.maxX);
  const y = axisVisibility(pair[1], range.minY, range.maxY);
  if (x === null || y === null) return null;
  if (x === "outside" || y === "outside") return "outside";
  return x === "inside" && y === "inside" ? "inside" : "boundary";
}

/** Source-census and deterministic-control entry point for the conditional model. */
export function orderedRangeOutside(projection: OrderedProjection, range: OrderedRange): boolean | null {
  const pair = axes(projection);
  const visibility = pair && rangeVisibility(pair, range);
  return visibility === null ? null : visibility === "outside";
}

export interface ParklandOrderedMesh {
  mesh: Mesh;
  componentCells: readonly number[];
}

export interface ParklandOrderedRelief {
  layer: Container;
  shadow: Mesh;
  highlight: Mesh;
}

type ReliefBlend = "multiply" | "screen";

interface OwnedMesh {
  mesh: Mesh;
  parent: Container;
  blend?: ReliefBlend;
  geometry: MeshGeometry;
  index: Buffer;
  original: Uint32Array;
  indexVersion: number;
  position: Buffer;
  positionData: Float32Array;
  positionVersion: number;
  uv: Buffer;
  uvData: Float32Array;
  uvVersion: number;
  texture: Mesh["texture"];
  source: Mesh["texture"]["source"];
  elementsPerCell: number;
  ranges: OrderedRange[];
  selected: Uint32Array | null;
}

type IndexSpan = Pick<OrderedRange, "start" | "end">;

function appendIndexSpan(spans: IndexSpan[], start: number, end: number): void {
  const previous = spans[spans.length - 1];
  if (previous?.end === start) previous.end = end;
  else spans.push({ start, end });
}

function referencedBounds(entry: OwnedMesh, start: number, end: number): OrderedRange {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let offset = start; offset < end; offset++) {
    const vertex = entry.original[offset] * 2;
    const x = entry.positionData[vertex], y = entry.positionData[vertex + 1];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { start, end, minX, maxX, minY, maxY };
}

function zeroDistortion(node: Container): boolean {
  return node.rotation === 0 && node.skew.x === 0 && node.skew.y === 0
    && node._origin.x === 0 && node._origin.y === 0;
}

function identity(node: Container): boolean {
  return zeroDistortion(node) && node.scale.x === 1 && node.scale.y === 1
    && node.position.x === 0 && node.position.y === 0 && node.pivot.x === 0 && node.pivot.y === 0;
}

function plain(node: Container, blend?: ReliefBlend): boolean {
  return !node.destroyed && !node._onRender && node.effects?.length === 0 && !node.parentRenderLayer
    && node.visible && node.renderable && !node.cullable && !node.culled && !node.sortableChildren
    && (blend ? node.blendMode === blend : node.blendMode === "normal" || node.blendMode === "inherit")
    && node.alpha === 1;
}

function stockMesh(mesh: Mesh, parent: Container, blend?: ReliefBlend): mesh is Mesh<MeshGeometry> {
  const g = mesh.geometry;
  return mesh.constructor === Mesh && g?.constructor === MeshGeometry
    && mesh.parent === parent && !mesh.renderGroup && mesh.children.length === 0 && plain(mesh, blend) && identity(mesh)
    && !mesh.batched && !mesh.roundPixels && !mesh.shader && !!mesh.texture && !mesh.texture.destroyed
    && g.topology === "triangle-list" && g.instanceCount === 1
    && g.attributes.aPosition?.format === "float32x2" && g.attributes.aPosition.stride === 8 && g.attributes.aPosition.offset === 0
    && g.attributes.aUV?.format === "float32x2" && g.attributes.aUV.stride === 8 && g.attributes.aUV.offset === 0;
}

function captureMesh(mesh: Mesh, parent: Container, blend?: ReliefBlend): OwnedMesh | null {
  if (!stockMesh(mesh, parent, blend)) return null;
  const geometry = mesh.geometry;
  const { positions, indices, uvs, indexBuffer } = geometry;
  const position = geometry.attributes.aPosition.buffer;
  const uv = geometry.attributes.aUV.buffer;
  if (!(positions instanceof Float32Array) || !(uvs instanceof Float32Array) || !(indices instanceof Uint32Array)
    || indexBuffer.constructor !== Buffer || position.constructor !== Buffer || uv.constructor !== Buffer
    || indexBuffer.shrinkToFit || uvs.length !== positions.length) return null;
  return {
    mesh, parent, blend, geometry, index: indexBuffer, original: indices, indexVersion: indexBuffer._updateID,
    position, positionData: positions, positionVersion: position._updateID,
    uv, uvData: uvs, uvVersion: uv._updateID, texture: mesh.texture, source: mesh.texture.source,
    elementsPerCell: 0, ranges: [], selected: null,
  };
}

function capture(mesh: Mesh, layer: Container, counts: readonly number[], subdivisions: number, peer?: OwnedMesh): OwnedMesh | null {
  const entry = captureMesh(mesh, layer);
  if (!entry) return null;
  const { positionData: positions, original: indices, ranges } = entry;
  if (peer && peer.original === indices && peer.positionData === positions) {
    entry.ranges = peer.ranges;
    entry.elementsPerCell = peer.elementsPerCell;
    return entry;
  }
  const verticesPerCell = (subdivisions + 1) ** 2;
  const elementsPerCell = 6 * subdivisions ** 2;
  const cells = counts.reduce((sum, count) => sum + count, 0);
  if (positions.length !== cells * verticesPerCell * 2 || indices.length !== cells * elementsPerCell) return null;

  let cell = 0;
  // This call site is exclusive to the owned within-cell tessellator. Check
  // the partition invariant independently against its actual stored indices.
  for (const count of counts) {
    const end = cell + count;
    while (cell < end) {
      const next = Math.min(cell + CELLS_PER_RANGE, end);
      const base = cell * verticesPerCell;
      const limit = next * verticesPerCell;
      const start = cell * elementsPerCell;
      const indexEnd = next * elementsPerCell;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = base * 2; i < limit * 2; i += 2) {
        const x = positions[i], y = positions[i + 1];
        if (!between(x, -32768, 32768) || !between(y, -32768, 32768)) return null;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
      for (let i = start; i < indexEnd; i++) if (indices[i] < base || indices[i] >= limit) return null;
      ranges.push({ start, end: indexEnd, minX, maxX, minY, maxY });
      cell = next;
    }
  }
  entry.elementsPerCell = elementsPerCell;
  return entry;
}

function plainReliefLayer(parent: Container, layer: Container): boolean {
  return parent.parent === layer && !parent.renderGroup && plain(parent) && identity(parent);
}

function captureRelief(relief: ParklandOrderedRelief, layer: Container): OwnedMesh[] {
  if (!plainReliefLayer(relief.layer, layer)) return [];
  const shadow = captureMesh(relief.shadow, relief.layer, "multiply");
  const highlight = captureMesh(relief.highlight, relief.layer, "screen");
  if (!shadow || !highlight || shadow.original !== highlight.original || shadow.positionData !== highlight.positionData
    || shadow.original.length % 6 !== 0 || Math.ceil(shadow.original.length / RELIEF_INDICES_PER_RANGE) > MAX_RANGES) return [];

  // The paired passes use the same grid. Bound each group by its actual
  // indexed vertices so this also covers grade changes and row boundaries.
  for (let start = 0; start < shadow.original.length; start += RELIEF_INDICES_PER_RANGE) {
    const range = referencedBounds(shadow, start, Math.min(start + RELIEF_INDICES_PER_RANGE, shadow.original.length));
    if (!between(range.minX, -32768, 32768) || !between(range.maxX, range.minX, 32768)
      || !between(range.minY, -32768, 32768) || !between(range.maxY, range.minY, 32768)) return [];
    shadow.ranges.push(range);
  }
  highlight.ranges = shadow.ranges;
  return [shadow, highlight];
}

function stillOwned(owned: OwnedMesh, layer: Container): boolean {
  const { mesh, parent, blend, geometry, index, original, selected, position, uv, texture } = owned;
  return (parent === layer || plainReliefLayer(parent, layer)) && stockMesh(mesh, parent, blend)
    && mesh.geometry === geometry && mesh.texture === texture && texture.source === owned.source
    && !owned.source.destroyed && geometry.indexBuffer === index && !index.destroyed
    && index.data === (selected ?? original) && index._updateID === owned.indexVersion
    && geometry.attributes.aPosition.buffer === position && !position.destroyed
    && position.data === owned.positionData && position._updateID === owned.positionVersion
    && geometry.attributes.aUV.buffer === uv && !uv.destroyed
    && uv.data === owned.uvData && uv._updateID === owned.uvVersion;
}

export interface ParklandOrderedSelection {
  register(meshes: readonly ParklandOrderedMesh[], subdivisions: number, isCurrent: () => boolean, relief?: ParklandOrderedRelief): void;
  dispose(): void;
}

/** One connected scene generation; register only after successful owned assembly. */
export function observeParklandOrderedSelection(
  app: Application,
  world: Container,
  layer: Container,
  appIsCurrent: () => boolean,
): ParklandOrderedSelection | null {
  const currentRenderer = app.renderer;
  if (!(currentRenderer instanceof WebGLRenderer)
    || currentRenderer.context.webGLVersion !== 2 || currentRenderer.context.isLost) return null;
  const renderer: WebGLRenderer = currentRenderer;
  const { gl } = renderer;
  try {
    const format = gl.getShaderPrecisionFormat(gl.VERTEX_SHADER, gl.HIGH_FLOAT);
    if (!format || !Number.isInteger(format.precision) || format.precision < 23
      || !Number.isInteger(format.rangeMin) || format.rangeMin < 126
      || !Number.isInteger(format.rangeMax) || format.rangeMax < 127) return null;
  } catch {
    return null;
  }

  const { stage, canvas } = app;
  const target = renderer.view.renderTarget;
  const source = target.colorTexture;
  const pre = renderer.runners.prerender;
  const context = renderer.runners.contextChange;
  const { renderStart, render } = renderer.runners;
  function stockSubmission(): boolean {
    const startItems = renderStart.items, drawItems = render.items;
    const { backBuffer, renderTarget, renderGroup } = renderer;
    return renderer.runners.renderStart === renderStart && renderer.runners.render === render
      && startItems.length === 2 && startItems[0] === backBuffer && startItems[1] === renderTarget
      && drawItems.length === 1 && drawItems[0] === renderGroup
      && backBuffer.constructor === GlBackBufferSystem && Reflect.get(backBuffer, "renderStart") === stockBackBufferStart
      && renderTarget.constructor === GlRenderTargetSystem && renderTarget.renderStart === stockTargetStart
      && renderGroup.constructor === RenderGroupSystem && Reflect.get(renderGroup, "render") === stockGroupRender;
  }
  if (!stockSubmission()) return null;
  let owns = true;
  let registered = false;
  let rollbackPending = false;
  let generation: { meshes: OwnedMesh[]; isCurrent: () => boolean } | null = null;
  let stamp: (OrderedProjection & { resolution: number; pixelWidth: number; pixelHeight: number }) | null = null;

  function retire(): void {
    const previous = generation;
    stamp = null;
    if (!previous) return;
    let unresolved: unknown;
    let failed = false;
    for (const entry of previous.meshes) {
      const { mesh, geometry, index, selected, original } = entry;
      // A still-selected buffer is ours by data identity. A foreign replacement
      // of the geometry, buffer, or view never receives an overwrite.
      if (selected && !mesh.destroyed && mesh.geometry === geometry && geometry.indexBuffer === index
        && !index.destroyed && index.data === selected) {
        try {
          index.data = original;
        } catch (error) {
          if (index.data === selected) {
            failed = true;
            unresolved = error;
          }
        }
      }
    }
    rollbackPending = failed;
    if (failed) throw unresolved ?? new Error("Parkland original index restoration failed");
    generation = null;
  }

  function familyStillOwned(meshes: OwnedMesh[]): boolean {
    for (const entry of meshes) if (!stillOwned(entry, layer)) return false;
    return true;
  }

  const listener = {
    contextChange(): void { retire(); },
    prerender(options: RenderOptions & { frame?: unknown }): void {
      if (!generation) return;
      if (rollbackPending) {
        retire();
        return;
      }
      const { meshes, isCurrent } = generation;
      const transform = options.transform;
      if (!appIsCurrent() || !isCurrent() || app.renderer !== renderer || app.stage !== stage
        || app.canvas !== canvas || !canvas.isConnected || canvas.ownerDocument !== document
        || renderer.gl !== gl || renderer.context.webGLVersion !== 2 || renderer.context.isLost || renderer.roundPixels
        || renderer.backBuffer.useBackBuffer || renderer.view.renderTarget !== target || !target.isRoot
        || target.colorTexture !== source || options.target !== target || options.container !== stage
        || options.frame || options.transform !== stage.localTransform || !transform
        || transform.a !== 1 || transform.d !== 1 || transform.b !== 0 || transform.c !== 0 || transform.tx !== 0 || transform.ty !== 0
        || renderer.runners.prerender !== pre || pre.items[pre.items.length - 1] !== listener || !stockSubmission()
        || stage.parent || world.parent !== stage || layer.parent !== world || !stage.renderGroup || stage.renderGroup.isCachedAsTexture
        || world.renderGroup || layer.renderGroup || !plain(stage) || !plain(world) || !plain(layer)
        || !identity(stage) || !identity(layer) || !zeroDistortion(world)
        || world.scale.x !== world.scale.y || !familyStillOwned(meshes)) {
        retire();
        return;
      }
      const pixelWidth = source.pixelWidth, pixelHeight = source.pixelHeight, resolution = source.resolution;
      const width = pixelWidth / resolution, height = pixelHeight / resolution, scale = world.scale.x;
      const tx = world.position.x - world.pivot.x * scale;
      const ty = world.position.y - world.pivot.y * scale;
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight || !between(resolution, 0.25, 4)) {
        retire();
        return;
      }
      if (stamp) {
        if (stamp.width !== width || stamp.height !== height || stamp.scale !== scale || stamp.tx !== tx || stamp.ty !== ty
          || stamp.pixelWidth !== pixelWidth || stamp.pixelHeight !== pixelHeight || stamp.resolution !== resolution) retire();
        return;
      }
      const projection = { width, height, scale, tx, ty, pixelWidth, pixelHeight, resolution };
      const pair = axes(projection);
      if (!pair) {
        retire();
        return;
      }

      // Qualify every range and account the whole family before allocating or
      // publishing any selected view. The lists are disposed after this step.
      const plans: Array<{ peers: OwnedMesh[]; kept: IndexSpan[]; length: number }> = [];
      let refinementBudget = MAX_REFINED_CELLS;
      for (const entry of meshes) {
        const previous = plans[plans.length - 1];
        if (previous?.peers[0].ranges === entry.ranges) {
          previous.peers.push(entry);
          continue;
        }
        const kept: IndexSpan[] = [];
        let length = 0;
        for (const range of entry.ranges) {
          const visibility = rangeVisibility(pair, range);
          if (visibility === null) {
            retire();
            return;
          }
          if (visibility === "outside") continue;
          // Relief ranges share a different grid and need only the coarse clip.
          const cellCount = entry.elementsPerCell ? (range.end - range.start) / entry.elementsPerCell : 1;
          if (visibility === "inside" || cellCount === 1 || cellCount > refinementBudget) {
            appendIndexSpan(kept, range.start, range.end);
            length += range.end - range.start;
            continue;
          }
          refinementBudget -= cellCount;
          // Preserve every triangle's original index order. Bounds come from
          // actual references because the coarse partition only proves those
          // references stay inside this entire range, not inside each cell.
          for (let start = range.start; start < range.end; start += entry.elementsPerCell) {
            const end = start + entry.elementsPerCell;
            const cell = rangeVisibility(pair, referencedBounds(entry, start, end));
            if (cell === null) {
              retire();
              return;
            }
            if (cell === "outside") continue;
            appendIndexSpan(kept, start, end);
            length += entry.elementsPerCell;
          }
        }
        if (length === 0 || length === entry.original.length) continue;
        plans.push({ peers: [entry], kept, length });
      }
      let bytes = 0;
      try {
        for (const { peers, kept, length } of plans) {
          const plannedBytes = bytes + peers.length * length * Uint32Array.BYTES_PER_ELEMENT;
          if (plannedBytes > MAX_SELECTED_BYTES) {
            if (peers[0].blend) continue;
            retire();
            return;
          }
          bytes = plannedBytes;
          const view = new Uint32Array(length);
          const { original } = peers[0];
          let offset = 0;
          for (const { start, end } of kept) {
            view.set(original.subarray(start, end), offset);
            offset += end - start;
          }
          // Selected arrays are immutable, just like the peers' original
          // data. Each mesh still updates and restores its own index Buffer.
          for (const entry of peers) entry.selected = view;
        }
        for (const { peers } of plans) {
          for (const entry of peers) {
            if (!entry.selected) continue;
            entry.index.data = entry.selected;
            entry.indexVersion = entry.index._updateID;
          }
        }
      } catch {
        retire();
        return;
      }
      if (!bytes || !familyStillOwned(meshes)) {
        retire();
        return;
      }
      for (const entry of meshes) entry.ranges.length = 0;
      stamp = projection;
    },
  };
  pre.add(listener);
  context.add(listener);

  return {
    register(meshes, subdivisions, isCurrent, relief): void {
      if (!owns || registered) return;
      registered = true;
      if (meshes.length !== MAX_MESHES || (subdivisions !== 2 && subdivisions !== 4)) return;
      let ranges = 0;
      for (const { componentCells } of meshes) {
        for (const count of componentCells) {
          if (!Number.isSafeInteger(count) || count <= 0) return;
          ranges += Math.ceil(count / CELLS_PER_RANGE);
          if (ranges > MAX_RANGES) return;
        }
      }
      const captured: OwnedMesh[] = [];
      const buffers = new Set<Buffer>();
      const ownsBuffers = (entries: readonly OwnedMesh[]) => {
        for (const { index, position, uv } of entries) {
          for (const buffer of [index, position, uv]) {
            if (buffers.has(buffer)) return false;
            buffers.add(buffer);
          }
        }
        return true;
      };
      for (const [index, { mesh, componentCells }] of meshes.entries()) {
        const peer = meshes[index - 1]?.componentCells === componentCells ? captured[index - 1] : undefined;
        const entry = capture(mesh, layer, componentCells, subdivisions, peer);
        if (!entry || !ownsBuffers([entry])) return;
        captured.push(entry);
      }
      if (relief) {
        const entries = captureRelief(relief, layer);
        if (ownsBuffers(entries)) captured.push(...entries);
      }
      generation = { meshes: captured, isCurrent };
    },
    dispose(): void {
      if (!owns) return;
      // Keep the fail-closed listener in place if a hostile setter prevents
      // restoration. In the ordinary stock path disposal always detaches.
      retire();
      owns = false;
      pre.remove(listener);
      context.remove(listener);
    },
  };
}
