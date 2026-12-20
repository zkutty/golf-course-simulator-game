import type { PracticeDetour } from "../../../game/playerPro/neighborDetours";
import type { Graphics } from "pixi.js";
import { practiceFigure, type Contact } from "./practiceGolferInk";
import { walkPathAuthority } from "../../../game/live/walkPath";
import { isWalkableTerrain } from "../../../game/models/terrainRules";
import { openingGolferPose, openingPairRoutes, openingWalkRoute, type OpeningWalk, type OpeningGround } from "../../../game/render/openingGolfers";
import { tileCenterIso } from "../../../game/render/iso";
import type { Point } from "../../../game/models/types";
import type { RenderSnapshot } from "../../../game/render/renderSnapshot";
import { openingGolferKit } from "../../openingGolferKit";

export type OpeningActors = readonly ReturnType<typeof openingGolferPose>[];

// A marked lip-out can be less than a pixel from the pin. Move only the
// coin to the open side of the rim. The end of the marking turn and the
// start of the next share the same putter, even as that ball rolls.
function drawCoin(g: Graphics, ground: OpeningGround, marker: NonNullable<RenderSnapshot["openingMarker"]>,
  waiting: boolean, routes: ReturnType<typeof openingPairRoutes> | undefined) {
  const lie = waiting ? marker.partner?.ball : marker.shot.rest;
  if (!lie || marker.index < 0) return;
  const project = (p: Point) => tileCenterIso(p.x, p.y, ground.surfaceHeightAt(p.x + .5, p.y + .5), ground.rotation);
  const at = project(lie);
  const pair = marker.pair;
  const pin = pair && project(pair.pin);
  let x = at.x, y = at.y - 1;
  // Allow for both outlines on the 2:1 ground plane.
  if (pair && pin && Math.hypot(x - pin.x, (y - pin.y + .55) * 2) < 9) {
    const putter = (waiting ? pair.start : pair.end).find(player => player.aim);
    const ball = putter && project(putter.lie);
    const side = ball && ball.x > pin.x ? -1 : 1;
    x = pin.x + side * 9.5;
    y = pin.y;
    // Project the planted stance, not the moving feet. Both sides of the
    // handoff must pick the same spot even before the putter gets there.
    const route = putter && routes?.get(putter.golferId);
    if (ball && route && ball.y - 4 <= pin.y) {
      const feet = project(waiting ? route.from : route.to);
      const frontX = pin.x - side * 4;
      if (feet.y > y - 3 && feet.y < y + 34 && Math.abs(feet.x - x) < 9 && Math.abs(feet.x - frontX) >= 9) {
        x = frontX;
        y += 6;
      }
    }
  }
  g.ellipse(x, y, 2.5, 1.2).fill(0xffd36b).stroke({ color: 0x493c22, width: .9 });
}

/** One two-person draw in the existing retained graphics, below the ball.
 * Course-only walkability indices are reused for the lifetime of the scene. */
export function createOpeningGolfers(alternate = false) {
  const figures = new Map<string, ReturnType<typeof practiceFigure>>();
  let cache: {
    course: RenderSnapshot["course"];
    tiles: RenderSnapshot["effectiveTiles"];
    authority: ReturnType<typeof walkPathAuthority>;
    transfer?: { key: string; route: OpeningWalk | null };
    pair?: { key: string; routes: ReturnType<typeof openingPairRoutes> };
  } | undefined;
  return {
    clear() {
      cache = undefined;
      for (const figure of figures.values()) figure.destroy();
      figures.clear();
    },
    draw(g: Graphics, snapshot: Pick<RenderSnapshot,
      "course" | "effectiveTiles" | "openingMarker" | "rotation" | "surfaceHeightAt" | "reducedMotion">, ballOffset: number,
      { kitIds, detours, contacts, selected, drawGround }: {
        kitIds?: readonly string[];
        detours?: readonly PracticeDetour[];
        contacts?: ReadonlyMap<string, Contact>;
        selected?: string;
        drawGround?: (actors: OpeningActors) => void;
      } = {}) {
      const { openingMarker: marker, course, rotation, surfaceHeightAt, reducedMotion } = snapshot;
      if (!marker) return;
      if (cache?.course !== course || cache.tiles !== snapshot.effectiveTiles) {
        cache = { course, tiles: snapshot.effectiveTiles, authority: walkPathAuthority(course) };
      }
      const { authority } = cache;
      const ground: OpeningGround = { rotation, surfaceHeightAt, walkable: (x, y) => {
        const id = y * course.width + x;
        return authority.isWalkable(x, y) && (authority.bridges.has(id) || isWalkableTerrain(snapshot.effectiveTiles[id]));
      } };
      if (marker.pair) {
        const key = [marker.previewId, marker.golferId, marker.shotId, marker.index].join("|");
        if (cache.pair?.key !== key) {
          const routingCourse = course.tiles === snapshot.effectiveTiles ? course : { ...course, tiles: [...snapshot.effectiveTiles] };
          cache.pair = { key, routes: openingPairRoutes(marker, routingCourse, ground) };
        }
      }
      const routes = marker.pair && cache.pair?.routes;
      let walk: OpeningWalk | null = null;
      if (marker.walkTo && marker.progress === 1 && !reducedMotion && (marker.transferProgress ?? 0) > .2) {
        // Only one route lives with the scene, including a negative result.
        // Camera and cadence changes reproject it without another path search.
        const { walkTo, walkAim } = marker;
        const key = [marker.previewId, marker.golferId, marker.shotId, walkTo.x, walkTo.y, walkAim?.x, walkAim?.y].join("|");
        if (cache.transfer?.key !== key) {
          const routingCourse = course.tiles === snapshot.effectiveTiles ? course : { ...course, tiles: [...snapshot.effectiveTiles] };
          cache.transfer = { key, route: openingWalkRoute(marker, routingCourse, ground) };
        }
        walk = cache.transfer.route;
      }
      const group = [openingGolferPose(marker, ground, "striker", reducedMotion, ballOffset, walk, routes?.get(marker.golferId),
        detours?.find(d => d.id === marker.golferId), marker.partner && routes?.get(marker.partner.golferId))];
      if (marker.partner && marker.partner.golferId !== marker.golferId) {
        group.push(openingGolferPose(marker, ground, "partner", reducedMotion, ballOffset, null, routes?.get(marker.partner.golferId),
          detours?.find(d => d.id === marker.partner!.golferId), routes?.get(marker.golferId)));
      }
      for (const [id, figure] of figures) if (!group.some(a => a.golferId === id)) {
        figure.destroy();
        figures.delete(id);
      }
      group.sort((a, b) => a.center.y - b.center.y);
      for (const actor of group) {
        // Resolve marks before the ground pass so a ball and its coin never coexist.
        const waiting = actor.role === "partner";
        if (waiting && actor.marked == null) {
          actor.marked = marker.pair?.start.find(p => p.golferId === actor.golferId)?.marked;
        }
        if (actor.marked) drawCoin(g, ground, marker, waiting, routes);
        g.ellipse(actor.center.x + 1.4, actor.center.y + .7, 7.5, 2.8).fill({ color: 0x10291f, alpha: .25 * actor.opacity });
        if (actor.golferId === selected && actor.opacity * g.alpha >= .25) {
          g.ellipse(actor.center.x, actor.center.y + 1, 10, 5).stroke({ color: 0x18382d, width: 3 });
          g.ellipse(actor.center.x, actor.center.y + 1, 10, 5).stroke({ color: 0xffe792, width: 1.5 });
        }
        for (const { ankle } of actor.feet) g.ellipse(ankle.x, ankle.y, 2.4, .88).fill({ color: 0x10291f, alpha: .39 * actor.opacity });
      }
      drawGround?.(group);
      for (const actor of group) {
        const seat = kitIds?.indexOf(actor.golferId);
        const stop = detours?.find(d => d.id === actor.golferId);
        const progress = stop?.sip ?? 0;
        const sip = reducedMotion ? 0 : Math.min(1, Math.sin(progress * Math.PI) * 1.4);
        const figure = figures.get(actor.golferId) ?? practiceFigure();
        figures.set(actor.golferId, figure);
        const kit = openingGolferKit(seat != null && seat >= 0 ? String(seat) : actor.golferId, alternate);
        figure.draw(g, actor, kit, sip, contacts?.get(actor.golferId),
          stop?.sip != null && stop.item !== "snack");
      }
      return group;
    },
  };
}
