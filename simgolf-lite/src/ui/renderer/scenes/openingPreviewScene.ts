import { GOLFER_DISPLAY_W, GOLFER_FEET_Y, GOLFER_FRAME_H, GOLFER_FRAME_W, facingOctant, golferFrameName, golferPose } from "../../../game/render/golferSprites";
import { getGolferFrame, golfersAtlasReady } from "../../../render/atlas";
import * as PIXI from "pixi.js";
import { tileDiamondCorners, tileCenterIso } from "../../../game/render/iso";
import { retainedPreviewShotPose } from "../../../game/render/ballFlight";
import type { RenderSceneSystem } from "../SceneSystemHost";
import type { RenderSnapshot } from "../../../game/render/renderSnapshot";

type OpeningPreviewGraphics = PIXI.Graphics & {
  __coursecraftOpeningPreview?: {
    targetIds: number[];
    outlineCount: number;
    impact: { shotId: string; type: "sand" | "water" | "green" | "obstacle"; x: number; y: number } | null;
    impactCount: number;
  };
};

type PreviewImpact = NonNullable<OpeningPreviewGraphics["__coursecraftOpeningPreview"]>["impact"];

function impactAt(snapshot: RenderSnapshot, point: { x: number; y: number }): Exclude<PreviewImpact, null>["type"] | null {
  const x = Math.floor(point.x + .5);
  const y = Math.floor(point.y + .5);
  const terrain = x >= 0 && y >= 0 && x < snapshot.course.width && y < snapshot.course.height
    ? snapshot.effectiveTiles[y * snapshot.course.width + x]
    : null;
  if (snapshot.obstacles.some((obstacle) => Math.hypot(obstacle.x - point.x, obstacle.y - point.y) <= .75)) return "obstacle";
  if (terrain === "water" || terrain === "wetland") return "water";
  if (terrain === "sand" || terrain === "waste_area") return "sand";
  return terrain === "green" ? "green" : null;
}

/** Pixel-art selected-preview adapter. Borrows the live golfer atlas. No solver or ticker.
 * It draws only the upstream retained frame. A relief next lie remains a
 * separate static marker and is never connected to the touchdown point.
 */
export function createOpeningPreviewSceneSystem(layer: PIXI.Container): RenderSceneSystem {
  let graphics: OpeningPreviewGraphics | null = null;
  let player: PIXI.Sprite | undefined;
  let shirt: PIXI.Sprite | undefined;
  let lastShotId: string | null = null;
  let lastProgress = 0;
  let impact: Exclude<PreviewImpact, null> | null = null;
  let impactCount = 0;
  const clear = () => {
    graphics?.parent?.removeChild(graphics);
    graphics?.destroy();
    graphics = null;
    player?.destroy(); shirt?.destroy();
    player = shirt = undefined;
    lastShotId = null;
    lastProgress = 0;
    impact = null;
    impactCount = 0;
  };
  return {
    id: "openingPreview",
    render(snapshot) {
      if (!snapshot.openingMarker && !snapshot.openingTargets?.length) { clear(); return; }
      if (!graphics) {
        graphics = new PIXI.Graphics() as OpeningPreviewGraphics;
        graphics.label = "opening-preview-markers";
      }
      if (!graphics.parent) layer.addChild(graphics);
      graphics.clear();
      const project = (point: { x: number; y: number }) => tileCenterIso(
        point.x,
        point.y,
        snapshot.surfaceHeightAt(point.x + 0.5, point.y + 0.5),
        snapshot.rotation,
      );
      const targets = snapshot.openingTargets ?? [];
      for (const target of targets) {
        const corners = tileDiamondCorners(
          target.x,
          target.y,
          snapshot.surfaceHeightAt(target.x + 0.5, target.y + 0.5),
          snapshot.rotation,
        );
        graphics.poly(corners.flatMap((corner) => [corner.x, corner.y]));
        graphics.fill({ color: 0xffe6a3, alpha: 0.22 }).stroke({ color: 0x172e30, width: 4 });
        graphics.stroke({ color: 0xffe6a3, width: 2 });
      }
      const marker = snapshot.openingMarker;
      const pose = marker ? retainedPreviewShotPose(marker.shot, marker.progress) : null;
      if (marker?.shotId !== lastShotId || marker.progress < lastProgress) {
        impact = null;
        impactCount = 0;
      }
      if (marker) {
        const landed = pose?.landed && (marker.shot.club !== "Putter" || marker.progress === 1);
        const type = landed ? impactAt(snapshot, marker.landing) : null;
        if (type && !impact) {
          impact = { shotId: marker.shotId, type, x: marker.landing.x, y: marker.landing.y };
          impactCount = 1;
        }
        lastShotId = marker.shotId;
        lastProgress = marker.progress;
      }
      graphics.__coursecraftOpeningPreview = {
        targetIds: targets.map((target) => target.id),
        outlineCount: targets.length,
        impact,
        impactCount,
      };
      if (player) player.visible = false;
      if (shirt) shirt.visible = false;
      if (!marker) return;
      const golfer = project(marker.shot.from);
      const ball = project(pose?.ball ?? marker.shot.landing);
      const landing = project(marker.shot.landing);
      const rest = project(marker.shot.rest);
      const lift = snapshot.reducedMotion ? 0 : pose?.heightPx ?? 0;
      const { from, landing: target } = marker.shot;
      const swing = golferPose({
        segKind: marker.progress === 0 ? "pause" : "flight",
        segT: marker.progress === 0 ? marker.addressProgress ?? 0 : marker.progress,
        shot: marker.shot.club === "Putter" ? "putt" : "swing",
        facingOct: facingOctant(target.x - from.x, target.y - from.y, snapshot.rotation),
        walkPhase: 0, timeSec: 0, reaction: null,
      });
      const variant = marker.golferId.charCodeAt(marker.golferId.length - 1) % 3;
      const texture = golfersAtlasReady() && getGolferFrame(golferFrameName(variant, swing, false));
      if (texture) {
        player ??= layer.addChild(new PIXI.Sprite());
        shirt ??= layer.addChild(new PIXI.Sprite());
        const tint = getGolferFrame(golferFrameName(variant, swing, true));
        player.texture = texture;
        if (tint) shirt.texture = tint;
        shirt.tint = variant === 1 ? 0xe6a946 : 0x93cbe6;
        const scale = GOLFER_DISPLAY_W / GOLFER_FRAME_W * 1.22;
        for (const sprite of [player, shirt]) {
          sprite.visible = sprite === player || !!tint;
          sprite.anchor.set(.5, GOLFER_FEET_Y / GOLFER_FRAME_H);
          sprite.position.set(golfer.x + (landing.x < golfer.x ? 8 : -8), golfer.y);
          sprite.scale.set(swing.mirror ? -scale : scale, scale);
        }
        graphics.ellipse(player.x, player.y, 9, 3).fill({ color: 0x10291f, alpha: .45 });
      } else {
        graphics.circle(golfer.x - 5, golfer.y - 18, 4).fill(0xffe6a3).stroke({ color: 0x172e30, width: 2 });
        graphics.rect(golfer.x - 9, golfer.y - 13, 8, 10).fill(0x172e30).stroke({ color: 0xffe6a3, width: 2 });
      }
      if (lift > 1 && snapshot.graphicsQuality !== "low") {
        for (const dt of [.09, .06, .03]) {
          if (marker.progress < dt) continue;
          const prev = retainedPreviewShotPose(marker.shot, marker.progress - dt);
          if (!prev.ball) continue;
          const at = project(prev.ball);
          graphics.circle(at.x, at.y - prev.heightPx - 4, 2 - dt * 9).fill({ color: 0xfff8dd, alpha: .8 - dt * 6 });
        }
      }
      const showContact = snapshot.reducedMotion || (pose?.landed && (marker.shot.club !== "Putter" || marker.progress >= 1));
      if (showContact) {
        graphics.circle(landing.x, landing.y, 7).stroke({ color: 0x172e30, width: 4 }).stroke({ color: 0xffffff, width: 1.7 });
        if (pose?.hasReliefMarker || marker.progress === 1 || snapshot.reducedMotion) {
          graphics.rect(rest.x - 5, rest.y - 5, 10, 10).stroke({ color: 0x172e30, width: 3 }).stroke({ color: 0xffe6a3, width: 1.5 });
        }
      }
      graphics.ellipse(ball.x + 1 + lift * .2, ball.y, 4.5, 2.3).fill({ color: 0x122318, alpha: .56 });
      graphics.circle(ball.x, ball.y - 4 - lift, 3.8).fill(0xffffff).stroke({ color: 0x172e30, width: 1.8 });
      if (impact) {
        const cue = project(impact);
        const color = impact.type === "water" ? 0x75def5 : impact.type === "sand" ? 0xffd26c : impact.type === "green" ? 0xaef082 : 0xff8d62;
        const radius = snapshot.reducedMotion || snapshot.graphicsQuality === "low" ? 5 : 8;
        graphics.rect(cue.x - 2, cue.y - 2, 4, 4).fill(color);
        graphics.circle(cue.x, cue.y, radius).stroke({ color, width: 2, alpha: .9 });
      }
    },
    dispose: clear,
  };
}
