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
  // Shallow curved rake passes. Keep each fan inside the repeat and leave
  // gaps between passes so the exposed floor still shows through.
  context.globalCompositeOperation = "source-over";
  context.scale(width, height);
  context.lineWidth = .0028;
  for (let i = 0; i < 16; i++) {
    const x = .12 + (i % 4) * .25 + .025 * Math.sin(i * 7);
    const y = .12 + Math.floor(i / 4) * .25 + .032 * Math.cos(i * 3);
    context.save();
    context.translate(x, y);
    context.rotate(.34 * Math.sin(i * 5));
    context.scale(.8 + .18 * Math.cos(i * 3), .85);
    const wash = context.createLinearGradient(-.095, 0, .095, 0);
    wash.addColorStop(0, "rgba(144,101,46,0)");
    wash.addColorStop(.5, "rgba(144,101,46,.115)");
    wash.addColorStop(1, "rgba(144,101,46,0)");
    context.strokeStyle = wash;
    for (let j = -2; j <= 1 + i % 3; j++) {
      const yy = j * .012;
      context.beginPath();
      context.moveTo(-.095, yy);
      context.quadraticCurveTo(0, yy + .04 * Math.sin(i * 4), .095, yy);
      context.stroke();
    }
    context.restore();
  }
  return canvas;
}

/** A static layer under the moving glints. Repeat every wash that crosses the
 * texture boundary so the color stays continuous across pond floor cells. */
export function pondFloor(source: CanvasImageSource, width: number, height: number, marsh: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, width, height);
  let seed = marsh ? 1379 : 573;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  ctx.scale(width, height);
  for (let i = 0; i < (marsh ? 125 : 58); i++) {
    const x = rand(), y = rand(), r = (.04 + rand() * .18) * (marsh ? .67 : 1);
    const tilt = rand() * .8 - .4;
    const color = marsh ? (i % 3 ? "153,150,69" : "14,58,48") : (i % 2 ? "85,183,172" : "18,62,113");
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
      if (x + u < -r || x + u > 1 + r || y + v < -r || y + v > 1 + r) continue;
      ctx.save();
      ctx.translate(x + u, y + v);
      ctx.rotate(tilt);
      ctx.scale(1, .47);
      const tint = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      tint.addColorStop(0, `rgba(${color},${marsh ? .23 : .19})`);
      tint.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = tint;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    }
  }
  if (marsh) {
    // Keep small rafts of floating leaves separate from the open channels.
    for (let i = 0; i < 17; i++) {
      const x = .055 + rand() * .89, y = .055 + rand() * .89;
      for (let j = 0; j < 3 + i % 5; j++) {
        const angle = j * 2.4 + i;
        const u = x + Math.cos(angle) * .013 * Math.sqrt(j);
        const v = y + Math.sin(angle) * .013 * Math.sqrt(j);
        const r = .005 + rand() * .006;
        ctx.beginPath();
        ctx.arc(u, v, r, angle, angle + Math.PI * 1.78);
        ctx.lineTo(u, v);
        ctx.fillStyle = j % 2 ? "rgba(153,166,78,.58)" : "rgba(104,148,78,.63)";
        ctx.fill();
      }
    }
  }
  return canvas;
}
