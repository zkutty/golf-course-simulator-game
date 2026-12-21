import type { PracticeDetour } from "../../../game/playerPro/neighborDetours";
import { greenAddressRenderPoint } from "../../../game/render/greenShotAlignment";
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

// A marked lip-out can be less than a pixel from the pin. Prefer the
// opposite side of the cup unless the planted putter would cover it.
function rimCoin(pin: Point, ball: Point | undefined, feet: Point | undefined, first: boolean) {
  // Both balls can finish right on the lip. Reserve the near rim for a
  // tap-in so its new coin need not cover the previous side marker.
  // Pair order is stable across the exchange, even on a replay or seek.
  if (ball && feet && Math.hypot(ball.x - pin.x, 2 * (ball.y - pin.y)) < 5) {
    const x = pin.x + (first ? -4 : 4);
    if (Math.abs(feet.x - x) >= 9) return { x, y: pin.y + 6 };
  }
  const side = ball && ball.x > pin.x ? -1 : 1;
  const usual = { x: pin.x + side * 9.5, y: pin.y };
  if (!feet || !ball || feet.y <= pin.y - 3 || feet.y >= pin.y + 34 || Math.abs(feet.x - usual.x) >= 9) return usual;

  // For a putt coming up the screen the near rim can be in the roll.
  // Check the far shoulder against the line of the ball center (4 px up).
  const fromBelow = ball.y - 4 > pin.y;
  const x = pin.x - side * (fromBelow ? 9.5 : 4);
  const y = pin.y + (fromBelow ? -5 : 6);
  if (Math.abs(feet.x - x) < 9) return usual;
  if (fromBelow) {
    const dx = ball.x - pin.x, dy = ball.y - pin.y;
    const cross = (x - pin.x) * dy - (y - pin.y + 4) * dx;
    if (Math.abs(cross) <= 6.5 * Math.hypot(dx, dy)) return usual;
  }
  return { x, y };
}

// One coin for the full exchange. Prefer the earliest stance's spot
// that clears every address and the segment of each projected roll.
function sharedCoin(pin: Point, turns: { ball: Point; aim: Point; feet: Point }[], first: boolean) {
  const spots = turns.map(({ ball, feet }) => rimCoin(pin, ball, feet, first));
  // On a slope the near rim and both preferred spots can be blocked.
  // Check both far corners before falling back to a stationary side.
  spots.push({ x: pin.x - 9.5, y: pin.y - 6 }, { x: pin.x + 9.5, y: pin.y - 6 });
  return spots.find(spot => turns.every(({ ball, aim, feet }) => {
    if (Math.abs(feet.x - spot.x) < 9 && feet.y > spot.y - 3 && feet.y < spot.y + 34) return false;
    const dx = aim.x - ball.x, dy = aim.y - ball.y;
    const x = spot.x - ball.x, y = spot.y - ball.y + 4;
    const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - dx * t, y - dy * t) > 6.5;
  })) ?? spots[0];
}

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
    // A partner can mark while the same striker takes another turn.
    // Use the stance for the putt this coin protects, even during the walk.
    const alreadyMarked = waiting && pair.start.some(player => player.golferId === marker.partner?.golferId && player.marked);
    const stations = alreadyMarked ? pair.start : pair.end;
    const putter = stations.find(player => player.aim);
    const ball = putter && project(putter.lie);
    const route = putter && routes?.get(putter.golferId);
    const feet = route && project(alreadyMarked ? route.from : route.to);
    const owner = waiting ? marker.partner?.golferId : marker.golferId;
    const run = owner && routes?.get(owner)?.markedFor;
    const first = putter === stations[0];
    ({ x, y } = run && run.length > 1
      ? sharedCoin(pin, run.map(turn => ({ ball: project(turn.lie), aim: project(turn.aim), feet: project(turn.feet) })), first)
      : rimCoin(pin, ball, feet, first));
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
      "course" | "effectiveTiles" | "openingMarker" | "rotation" | "surfaceHeightAt" | "reducedMotion"> & Partial<Pick<RenderSnapshot, "graphicsQuality">>, ballOffset: number,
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
      const lieCourse = { ...course, tiles: snapshot.effectiveTiles };
      const renderPoint = (point: Point) => {
        const from = greenAddressRenderPoint(lieCourse, point, marker.shot.from, snapshot.graphicsQuality);
        if (!marker.walkTo) return from;
        const to = greenAddressRenderPoint(lieCourse, point, marker.walkTo, snapshot.graphicsQuality);
        const a = Math.hypot(point.x - marker.shot.from.x, point.y - marker.shot.from.y);
        const b = Math.hypot(point.x - marker.walkTo.x, point.y - marker.walkTo.y);
        const t = a + b > 0 ? a / (a + b) : 0;
        return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      };
      const ground: OpeningGround = { rotation, surfaceHeightAt, renderPoint, walkable: (x, y) => {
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
