import * as PIXI from "pixi.js";
import type { Point } from "../../../game/models/types";
import { tileCenterIso } from "../../../game/render/iso";
import { entityDepth } from "../../../game/render/objectPlacement";
import { disturbPool, findMallardPool, mallardPosition, type PondDisturbance } from "../../../game/render/pondFamily";
import type { RenderSnapshot } from "../../../game/render/renderSnapshot";

/** One compact family owned by the existing ambient system. The mesh for
 * each bird is immutable. Motion uses the same projection as the water. */
function mallard(index: number) {
  const bird = new PIXI.Graphics();
  bird.label = "pond-mallard";
  bird.eventMode = "none";
  bird.ellipse(0, 0, 7, 2.5).fill({ color: 0x203f48, alpha: .38 });
  bird.moveTo(-3, -1).lineTo(-11, -3).moveTo(-3, .7).lineTo(-11, 2.8)
    .stroke({ width: .8, color: 0xd1eddf, alpha: .6 });
  bird.ellipse(0, -2, 5.7, 3.2).fill(index ? 0xbd915a : 0xd3c6a6);
  bird.ellipse(-1, -3, 4, 1.9).fill(index ? 0x70452b : 0x786956);
  bird.circle(3.1, -4, 2.7).fill(index ? 0xc69c58 : 0x873c22);
  bird.circle(4, -6.8, 2.25).fill(index ? 0x744d31 : 0x104b3a);
  bird.circle(4.5, -7.2, .6).fill(0x111611);
  bird.moveTo(5.4, -6.2).lineTo(8, -5.9).stroke({ width: 1.3, color: 0xf1b043 });
  bird.scale.set(index ? .74 : 1);
  return bird;
}

export function createPondFamily(objects: PIXI.Container) {
  const birds: PIXI.Graphics[] = [];
  let pool: Point | null = null;
  let alert: PondDisturbance | null = null;
  let nextLook = 0;
  function disturb(from: Point, seconds: number) {
    if (pool && (!alert || seconds - alert.at > 9)) alert = disturbPool(pool, from, seconds);
  }
  function clear() {
    for (const bird of birds) {
      bird.parent?.removeChild(bird);
      if (!bird.destroyed) bird.destroy();
    }
    birds.length = 0;
    pool = alert = null;
    nextLook = 0;
  }
  return {
    count: () => birds.length,
    clear,
    disturb,
    sync(snapshot: RenderSnapshot) {
      const next = snapshot.reducedMotion || !snapshot.animationsEnabled || snapshot.surveyMode
        || snapshot.seasonalVisualState?.weather.kind === "frost" ? null
        : findMallardPool(snapshot.course, snapshot.effectiveTiles);
      if (!next) { clear(); return }
      if (next.x === pool?.x && next.y === pool.y) return;
      pool = next;
      alert = null;
      if (!birds.length) for (let i = 0; i < 3; i++) birds.push(objects.addChild(mallard(i)));
    },
    update(snapshot: RenderSnapshot, enabled: boolean, nowMs: number, golfers: readonly Point[]) {
      if (!pool) return;
      const time = nowMs / 1_000;
      if (enabled && time >= nextLook) {
        nextLook = time + .2;
        for (const golfer of golfers) {
          disturb(golfer, time);
          if (alert) break;
        }
      }
      for (let i = 0; i < birds.length; i++) {
        const bird = birds[i];
        bird.visible = enabled;
        if (!enabled) continue;
        const p = mallardPosition(pool, i, time, alert);
        const ahead = mallardPosition(pool, i, time + .2, alert);
        const z = snapshot.surfaceHeightAt(p.x + .5, p.y + .5);
        const pos = tileCenterIso(p.x, p.y, z, snapshot.rotation);
        const axis = tileCenterIso(ahead.x, ahead.y, z, snapshot.rotation).x - pos.x;
        if (Math.abs(axis) > .1) bird.scale.x = Math.sign(axis) * bird.scale.y;
        bird.position.set(pos.x, pos.y + .35 * Math.sin(3.4 * time + i));
        bird.zIndex = entityDepth(p.x, p.y, z, snapshot.rotation);
      }
    },
  };
}
