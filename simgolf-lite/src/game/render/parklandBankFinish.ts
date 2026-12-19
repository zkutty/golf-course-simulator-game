/** Shared sand skirt shader input. Across a single joined contour, the
 * vegetation cap, soil undercut and washed sand toe retain their order.
 * The source never edits the sand mask or the playable collision grid. */
export const BANK_RAMP_SIZE = 32;
export function parklandBunkerRamp(): Uint8Array {
  const n = BANK_RAMP_SIZE;
  const data = new Uint8Array(n * n * 4);
  for (let col = 0; col < n; col++) {
    const sun = col / (n - 1);
    for (let row = 0; row < n; row++) {
      const depth = row / (n - 1);
      const cap = .09 + sun * .06;
      const roll = Math.max(0, Math.min(1, (depth - .29) * 1.75));
      const shade = .76 + .24 * sun;
      const color = depth < cap ? [102, 137, 57]
        : depth < cap + .13 ? [88, 63, 35]
          : [166 + 77 * roll, 128 + 101 * roll, 78 + 111 * roll];
      for (let i = 0; i < 3; i++) data[(row * n + col) * 4 + i] = Math.round(color[i] * shade);
      data[(row * n + col) * 4 + 3] = 255;
    }
  }
  return data;
}

/** Use the actual world-space inward normal. Rotation changes which face
 * is visible, while the sun still lights the same shoulders. */
export function bankExposure(dx: number, dy: number): number {
  return .5 + .5 * (.8 * dx - .6 * dy) / Math.max(.00001, Math.hypot(dx, dy));
}

/** Only carry a fairway cut behind a bank surrounded by that same cut.
 * A rough or path boundary keeps its natural underlay. */
export function fairwayUnderBank(cells: readonly number[], tiles: readonly string[], width: number) {
  const surface = tiles[cells[0]];
  if (surface !== "sand" && surface !== "water" && surface !== "wetland") return;
  return surroundingFairway(cells, tiles, width, surface);
}

export function surroundingFairway(cells: readonly number[], tiles: readonly string[], width: number, surface: string) {
  let anchor: number | undefined;
  for (const i of cells) {
    if (tiles[i] !== surface || i % width === 0 || i % width === width - 1) return undefined;
    for (const n of [i - 1, i + 1, i - width, i + width]) {
      if (tiles[n] === surface) continue;
      if (tiles[n] !== "fairway") return undefined;
      anchor ??= n;
    }
  }
  return anchor;
}

/** Continue the approach at each exposed edge of a compact green.
 * At a mixed corner, the diagonal decides if the mower wraps around it.
 * A hazard or path can border grass but never becomes part of this layer. */
export function greenApron(cells: readonly number[], tiles: readonly string[], width: number) {
  if (cells.some(i => tiles[i] !== "green")) return [];
  const at = (i: number, dx: number, dy: number) => {
    const x = i % width + dx;
    if (x >= 0 && x < width) return tiles[i + dx + dy * width];
  };
  return cells.map(cell => {
    let anchor: number | undefined, dx = 0, dy = 0;
    for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const surface = at(cell, x, y);
      if (surface === "green") continue;
      if (surface === "fairway") anchor ??= cell + x + y * width;
      dx += x;
      dy += y;
    }
    if (dx && dy && at(cell, dx, dy) !== "fairway"
      && (at(cell, dx, 0) !== "fairway" || at(cell, 0, dy) !== "fairway")) anchor = undefined;
    return { cell, anchor };
  });
}

/** Lift the existing seamless mineral grain into sunlit sand, once per cache. */
export function sunlitBunkerFloor(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(source, 0, 0, width, height);
  context.globalCompositeOperation = "screen";
  context.fillStyle = "#9c865c";
  context.fillRect(0, 0, width, height);
  return canvas;
}
