import { greenMotionRenderPoint, greenShotRenderPoint } from "../../../game/render/greenShotAlignment";
import { drawReliefSpot } from "./reliefSpot";
import { createOpeningGolfers, type OpeningActors } from "./openingGolferArt";
import * as PIXI from "pixi.js";
import { tileDiamondCorners, tileCenterIso } from "../../../game/render/iso";
import { contactSurface } from "../../../game/onboarding/invitedPreviewScore";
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
  const surface = snapshot.openingMarker?.shot.contact ?? contactSurface(terrain);
  return surface === "other" ? null : surface;
}

export interface OpeningSubject {
  readonly x: number;
  readonly y: number;
  readonly shot: "swing" | "putt" | null;
}

/** Selected-preview adapter. No solver or ticker.
 * It draws only the upstream retained frame. A relief next lie remains a
 * separate static marker and is never connected to the touchdown point.
 */
export function createOpeningPreviewSceneSystem(
  layer: PIXI.Container,
  reveal?: (subjects: readonly OpeningSubject[]) => void,
): RenderSceneSystem {
  let graphics: OpeningPreviewGraphics | null = null;
  const golfers = createOpeningGolfers();
  let lastShotId: string | null = null;
  let lastProgress = 0;
  let impact: Exclude<PreviewImpact, null> | null = null;
  let impactCount = 0;
  const clear = () => {
    graphics?.parent?.removeChild(graphics);
    graphics?.destroy();
    graphics = null;
    golfers.clear();
    reveal?.([]);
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
      const marker = snapshot.openingMarker;
      const motion = marker?.shot.motion;
      const lieCourse = { ...snapshot.course, tiles: snapshot.effectiveTiles };
      const project = (point: { x: number; y: number }, time?: number) => {
        const adjusted = motion && time != null
          ? greenMotionRenderPoint(lieCourse, motion.events, point, time, snapshot.graphicsQuality)
          : greenShotRenderPoint(lieCourse, point, snapshot.graphicsQuality);
        return tileCenterIso(adjusted.x, adjusted.y,
          snapshot.surfaceHeightAt(adjusted.x + 0.5, adjusted.y + 0.5), snapshot.rotation);
      };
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
      const pose = marker ? marker.pose ?? retainedPreviewShotPose(marker.shot, marker.progress) : null;
      const collision = motion?.flight?.collision.kind === "obstacle"
        ? motion.events.find((event) => event.kind === "collision") : undefined;
      const entry = motion?.groundRestTerrain;
      const rolledIn = marker?.progress === 1 && (entry === "water" || entry === "wetland") && marker.shot.contact !== "water";
      const key = marker ? [marker.previewId, marker.golferId, marker.shotId].join("/") : null;
      if (!marker || key !== lastShotId || marker.progress < lastProgress) {
        impact = null;
        impactCount = 0;
      }
      if (marker) {
        const landed = pose?.landed && marker.shot.club !== "Putter";
        // A near miss must never show a collision. The optional event is
        // owned by the committed flight, even if scenery has since changed.
        const hit = collision && marker.progress >= collision.time ? collision : null;
        const type = rolledIn ? "water" : hit ? "obstacle" : landed ? impactAt(snapshot, marker.landing) : null;
        if (type && type !== impact?.type) {
          const point = rolledIn ? motion!.physicalRest.point : hit?.point ?? marker.landing;
          impact = { shotId: marker.shotId, type, x: point.x, y: point.y };
          impactCount++;
        }
        lastShotId = key;
        lastProgress = marker.progress;
      }
      graphics.__coursecraftOpeningPreview = {
        targetIds: targets.map((target) => target.id),
        outlineCount: targets.length,
        impact,
        impactCount,
      };
      if (!marker) { reveal?.([]); return; }
      const ball = project(pose?.ball ?? marker.shot.landing, marker.progress);
      const contactTime = motion?.events.find(event => event.kind === "first_contact")?.time;
      const landing = project(marker.shot.landing, contactTime);
      const rest = project(marker.shot.rest, motion?.reliefPosition ? undefined : 1);
      const lift = snapshot.reducedMotion ? 0 : pose?.heightPx ?? 0;
      const atRest = marker.progress >= 1 || snapshot.reducedMotion;
      // A score with automatic putts still has a real on-green leave.
      // Only the physical swing that went in can remove its own ball.
      const holed = atRest && !marker.shot.penaltyStrokes && (motion
        ? motion.events.at(-1)?.kind === "hole_out" : marker.shot.lieAfter === "cup");
      const sunk = rolledIn || (pose?.landed && (marker.shot.contact === "water" || impact?.type === "water"));
      // Use the actual silhouettes for occlusion only after play has stopped.
      // Keep the ball above the club through contact, roll and result hold.
      const walking = marker.pair && marker.progress === 1 && !snapshot.reducedMotion && (marker.transferProgress ?? 0) > .2;
      const ink = graphics;
      const drawWaitingBall = (actors: OpeningActors) => {
        if (marker.partner?.ball && !actors.find(a => a.role === "partner")?.marked) {
          const waiting = project(marker.partner.ball);
          ink.ellipse(waiting.x + .5, waiting.y, 2.6, 1.35).fill({ color: 0x10241a, alpha: .58 });
          ink.circle(waiting.x, waiting.y - 3, 2.05).fill(0xfff9df).stroke({ color: 0x19332a, width: 1 });
        }
      };
      const drawShotBall = (actors: OpeningActors) => {
        if (!sunk && !holed && !actors.find(a => a.role === "striker")?.marked) {
          ink.ellipse(ball.x + .6, ball.y, 3, 1.55).fill({ color: 0x10241a, alpha: .68 - lift * .005 });
          ink.circle(ball.x, ball.y - 4 - lift, 2.45).fill(0xffffff).stroke({ color: 0x142721, width: 1.05 });
        }
      };
      const actors = golfers.draw(graphics, snapshot, 4, {
        drawGround: walking ? group => {
          drawWaitingBall(group);
          drawShotBall(group);
        } : undefined,
      });
      // The invited pair lives in the preview layer, outside the public
      // population. Follow the feet already drawn, including the walk between
      // shots, rather than opening a hole in the trees over a distant ball.
      if (reveal) {
        const subjects: OpeningSubject[] = [];
        for (const actor of actors ?? []) {
          if (actor.opacity <= .1) continue;
          subjects.push({
            x: actor.foot.x, y: actor.foot.y,
            shot: actor.role !== "striker" || marker.progress === 1 ? null : actor.stroke === "putt" ? "putt" : "swing",
          });
        }
        // Between tee shots both people briefly leave the hitting area.
        // Keep its foreground open until the incoming player is planted.
        const from = marker.shot.from;
        if (subjects.length && marker.shot.shotNumber === 1 && marker.pair?.end.some(next =>
          next.golferId !== marker.golferId && next.aim && next.lie.x === from.x && next.lie.y === from.y)) {
          subjects.push({ ...from, shot: "swing" });
        }
        reveal(subjects);
      }
      if (!walking && actors) drawWaitingBall(actors);
      const animated = !snapshot.reducedMotion && snapshot.graphicsQuality !== "low";
      if (animated && lift > 1 && !pose?.landed) {
        // A short, tapered streak follows the same curve as the ball.
        let head = { x: ball.x, y: ball.y - lift - 4 };
        for (const dt of [.012, .026, .042]) {
          if (marker.progress < dt) break;
          const prev = retainedPreviewShotPose(marker.shot, marker.progress - dt);
          const at = project(prev.ball, marker.progress - dt);
          const tail = { x: at.x, y: at.y - prev.heightPx - 4 };
          graphics.moveTo(head.x, head.y).lineTo(tail.x, tail.y)
            .stroke({ width: 2.1 - 33 * dt, color: 0xfffbed, alpha: .8 - 16 * dt, cap: "round" });
          head = tail;
        }
      }
      const showContact = snapshot.reducedMotion || (pose?.landed && marker.shot.club !== "Putter");
      // Keep the landing cue through the roll and result hold, then fade
      // it as the pair walks. Relief still needs both endpoints.
      const walkElapsedMs = atRest && !snapshot.reducedMotion && !sunk && !marker.shot.penaltyStrokes && !pose?.hasReliefMarker
        ? Math.max(0, (marker.transferProgress ?? 0) - .2) * (marker.transferDurationMs ?? 0) : 0;
      const guideAlpha = Math.max(0, 1 - walkElapsedMs / 500);
      if (guideAlpha > 0 && showContact && (Math.hypot(landing.x - ball.x, landing.y - ball.y) > 6 || sunk || snapshot.reducedMotion)) {
        graphics.ellipse(landing.x, landing.y, 5, 2.7).stroke({ color: 0x193330, width: 2, alpha: .8 * guideAlpha });
        graphics.ellipse(landing.x, landing.y, 5, 2.7).stroke({ color: 0xfffdf1, width: .9, alpha: guideAlpha });
      }
      if (holed && animated && (marker.transferProgress ?? 1) < .24) {
        const t = (marker.transferProgress ?? 0) / .24;
        graphics.ellipse(rest.x, rest.y, 5 + t * 6, 2.5 + t * 3).stroke({ color: 0xffe6a3, width: 1.5, alpha: 1 - t });
      }
      // A legal drop needs its own cue, including when the original ball sank.
      if (atRest && !holed && (pose?.hasReliefMarker || marker.shot.penaltyStrokes > 0)
        && (rest.x !== ball.x || rest.y !== ball.y)) {
        drawReliefSpot(graphics, rest.x, rest.y);
      }
      if (!walking && actors) drawShotBall(actors);
      if (impact) {
        const obstacle = impact.type === "obstacle" && collision;
        const cue = project(impact, rolledIn ? 1 : obstacle ? obstacle.time : contactTime);
        if (obstacle && motion && animated) cue.y -= retainedPreviewShotPose(marker.shot, obstacle.time).heightPx + 4;
        const time = rolledIn ? 1 : obstacle ? obstacle.time : motion?.groundPath[0]?.time ?? .72;
        const age = (marker.progress - time + (marker.transferProgress ?? 0) * .2) / .16;
        const water = impact.type === "water";
        const color = water ? 0x96edff : impact.type === "sand" ? 0xffdb91 : obstacle ? 0xffaf66 : 0xc4ef93;
        if (animated && age >= 0 && age < 1) {
          if (water) graphics.ellipse(cue.x, cue.y, 4 + age * 12, 2 + age * 6).stroke({ color, width: 1.4, alpha: 1 - age });
          for (const side of [-1, 1]) {
            const dx = side * (3 + 7 * age);
            const dy = (water || obstacle ? 13 : 6) * 4 * age * (1 - age);
            graphics.circle(cue.x + dx, cue.y - dy, 1.65 - age).fill({ color, alpha: 1 - age });
          }
          if (obstacle) {
            for (const side of [-1, 1]) {
              graphics.moveTo(cue.x - 4, cue.y - side * 4).lineTo(cue.x + 4, cue.y + side * 4)
                .stroke({ color, width: 1.9, alpha: 1 - age * .8 });
            }
          }
        } else if (water) {
          graphics.ellipse(cue.x, cue.y, 5, 2.5).stroke({ color, width: 1.2 });
        }
      }
    },
    dispose: clear,
  };
}
