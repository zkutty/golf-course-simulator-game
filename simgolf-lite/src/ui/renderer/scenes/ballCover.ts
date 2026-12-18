import type { Graphics } from "pixi.js";

export function ballCover(terrain: string) {
  return terrain === "rough" || terrain === "deep_rough" ? terrain : null;
}
export type BallCover = ReturnType<typeof ballCover>;

/** Only the ink sinks. The contact point, sort depth and camera target stay put. */
export function drawBall(
  graphics: Graphics, x: number, y: number, cover: BallCover,
  style: "live" | "player" | "waiting-player" | "waiting-partner" = "live",
) {
  const live = style === "live";
  const waiting = style === "waiting-player" || style === "waiting-partner";
  const deep = cover === "deep_rough";
  const radius = live ? 2.2 : 3;
  const sink = !cover ? 0 : (deep ? .33 : .18) * radius;
  graphics.circle(x, y - 2 + sink, radius);
  graphics.fill(waiting ? { color: 0xffffff, alpha: .95 } : 0xffffff);
  if (live) graphics.stroke({ width: .8, color: 0x555555, alignment: 0 });
  else if (waiting) graphics.stroke({ width: 2.5, color: style === "waiting-player" ? 0x467449 : 0x236b9a, alpha: 1 });
  else graphics.stroke({ width: 1, color: 0x253c2b, alpha: .9 });
  if (!cover) return;

  // A broken foreground edge leaves the white crown readable at normal zoom.
  const r = radius + (waiting ? 1 : 0);
  const foot = y - 2 + sink + r;
  const h = r * (deep ? 1.04 : .77);
  graphics.poly([
    x - 1.35 * r, foot - 1.1 * h, x - .61 * r, foot - .44 * h,
    x - .54 * r, foot - h, x - .16 * r, foot - .32 * h,
    x + .26 * r, foot - .81 * h, x + .28 * r, foot - .36 * h,
    x + 1.15 * r, foot - 1.19 * h, x + .87 * r, foot - .07 * h,
    x + .15 * r, foot + .23 * r, x - .89 * r, foot + .06 * r,
  ]);
  graphics.fill(deep ? 0x275222 : 0x43732d);
  graphics.poly([
    x - .86 * r, foot, x - .81 * r, foot - .74 * h, x - .45 * r, foot - .16 * h,
    x + .05 * r, foot - .54 * h, x - .16 * r, foot + .09 * r,
  ]);
  graphics.fill(deep ? 0x52782c : 0x78a444);
}
