import type { PracticeDetour } from "../../../game/playerPro/neighborDetours";
import type { Graphics } from "pixi.js";
import type { Point } from "../../../game/models/types";
import { walkPathAuthority } from "../../../game/live/walkPath";
import { isWalkableTerrain } from "../../../game/models/terrainRules";
import { openingGolferPose, openingPairRoutes, openingWalkRoute, type OpeningWalk, type OpeningGolferPose, type OpeningGround } from "../../../game/render/openingGolfers";
import type { RenderSnapshot } from "../../../game/render/renderSnapshot";
import { openingGolferKit } from "../../openingGolferKit";

const edge = 0x262335;
type Contact = Point & { reach: number };

function drawBody(g: Graphics, actor: OpeningGolferPose, alternate: boolean, kitId?: string, sip = 0, contact?: Contact, cup = false) {
  const { feet, waist, chest, head, arms, look, club, grip, bag } = actor;
  const alpha = actor.opacity;
  const colors = openingGolferKit(kitId ?? actor.golferId, alternate);
  const line = (a: Point, b: Point, width: number, color: number) => {
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width, color, alpha, cap: "round" });
  };
  const limb = (a: Point, b: Point, width: number, color: number, outline = edge) => {
    line(a, b, width + .85, outline);
    line(a, b, width, color);
  };
  const drawBag = () => {
    if (!bag) return;
    const { rim, base, strap } = bag;
    for (const sign of [-1, 1]) {
      const iron = { x: rim.x + sign * 1.6, y: rim.y - 4.8 + sign * .8 };
      line(rim, iron, .88, 0xc2d5ce);
      line(iron, { x: iron.x + sign * 1.32, y: iron.y - .6 }, 1.41, edge);
    }
    line(strap, rim, 1.48, 0x694c35);
    limb(base, rim, 4.1, 0x273f56);
    line({ x: base.x - .82, y: base.y }, { x: rim.x - .82, y: rim.y }, .8, 0x769bb1);
    line({ x: rim.x - 1.8, y: rim.y + .52 }, { x: rim.x + 1.8, y: rim.y + .52 }, 1.3, 0xfad395);
  };
  if (bag && bag.rim.depth <= 0) drawBag();
  const farLegFirst = feet[0].ankle.depth < feet[1].ankle.depth ? feet : [feet[1], feet[0]];
  for (const { ankle, toe, knee, hip } of farLegFirst) {
    limb(hip, knee, 3.55, colors.pants, colors.crease);
    limb(knee, ankle, 2.84, colors.pants, colors.crease);
    line({ x: hip.x + 1, y: hip.y }, { x: knee.x + 1, y: knee.y }, .72, colors.crease);
    line({ x: knee.x + 1, y: knee.y }, { x: ankle.x + .85, y: ankle.y }, .64, colors.crease);
    line({ x: ankle.x, y: ankle.y - .85 }, { x: toe.x, y: ankle.y - .57 }, 2.35, edge);
    line({ x: ankle.x, y: ankle.y - 1.26 }, { x: toe.x, y: ankle.y - .98 }, .78, 0xf6f5e5);
  }
  // Raise the free hand from the hip to the mouth, keeping the elbow
  // outside the torso. The other hand continues holding the club.
  const free = arms[0]!;
  const side = free.shoulder.x < chest.x ? -1 : 1;
  if (contact || cup) {
    const { hand, elbow, shoulder } = free;
    hand.x += (head.x + side * 2.4 - hand.x) * sip;
    hand.y += (head.y + 3.8 - hand.y) * sip;
    hand.depth = chest.depth + 1;
    elbow.x += (shoulder.x + side * 3.7 - elbow.x) * sip;
    elbow.y += (shoulder.y + 3.4 - elbow.y) * sip;
    if (contact) {
      hand.x += (contact.x - hand.x) * contact.reach;
      hand.y += (contact.y - hand.y) * contact.reach;
      elbow.x += ((shoulder.x + hand.x) / 2 - elbow.x) * contact.reach;
      elbow.y += ((shoulder.y + hand.y) / 2 + 3 - elbow.y) * contact.reach;
    }
  }
  const drawArm = ({ shoulder, elbow, hand }: typeof arms[number]) => {
    limb(shoulder, elbow, 2.05, colors.skin);
    limb(elbow, hand, 1.75, colors.skin);
    const sleeve = { x: (shoulder.x + elbow.x) / 2, y: (shoulder.y + elbow.y) / 2 };
    limb(shoulder, sleeve, 3.25, colors.shirt, colors.shade);
    line(shoulder, sleeve, .85, colors.light);
    line({ x: sleeve.x - 1.18, y: sleeve.y }, { x: sleeve.x + 1.18, y: sleeve.y }, .85, 0xfff6dc);
    if (actor.reaction && hand.y < shoulder.y + 2) {
      g.circle(hand.x, hand.y, 1.65).fill({ color: colors.skin, alpha }).stroke({ color: edge, width: .65, alpha });
    }
  };
  for (const arm of arms) if (arm.shoulder.depth < chest.depth) drawArm(arm);
  // Broad shoulders, tucked-in polo, contrasting belt and folded collar.
  const width = Math.max(3.3, Math.abs(arms[1].shoulder.x - arms[0].shoulder.x) / 2 + .65);
  g.poly([waist.x - 3.1, waist.y, chest.x - width, chest.y + .6, chest.x, chest.y - 1.3,
    chest.x + width, chest.y + .6, waist.x + 3.1, waist.y])
    .fill({ color: colors.shirt, alpha }).stroke({ width: .85, alpha, color: colors.shade, join: "round" });
  line({ x: chest.x - width + 1.1, y: chest.y + .9 }, { x: waist.x - 2, y: waist.y - 1 }, 1.5, colors.light);
  line({ x: waist.x - 2.8, y: waist.y }, { x: waist.x + 2.8, y: waist.y }, 1.15, edge);
  line({ x: chest.x - 1.6, y: chest.y - .45 }, { x: chest.x + 1.6, y: chest.y - .45 }, 1.35, 0xfcecd2);
  for (const arm of arms) if (arm.shoulder.depth >= chest.depth) drawArm(arm);
  if (bag && bag.rim.depth > 0) drawBag();
  if (club) {
    limb(grip, club, .78, 0xe8ede1);
    line(club, { x: club.x + (club.x < grip.x ? -1.85 : 1.85), y: club.y - .55 }, 1.85, edge);
    const glove = arms[1].hand;
    const trail = arms[0].hand;
    if (!cup) g.circle(trail.x, trail.y, 1.15).fill({ color: colors.skin, alpha });
    g.circle(glove.x, glove.y, 1.32).fill({ color: 0xfffaea, alpha }).stroke({ width: .45, color: edge, alpha });
  }
  const px = look.x / 44;
  const front = look.y > -5;
  const hair = colors.hair;
  g.ellipse(head.x, head.y, 3.68, 3.94).fill({ color: hair, alpha }).stroke({ width: .82, alpha, color: edge });
  if (front) {
    const x = head.x + px * 1.2;
    g.ellipse(x, head.y + .6, 3.23, 3.24).fill({ color: colors.skin, alpha });
    g.ellipse(x - px * 3, head.y + .52, .86, 1.03).fill({ color: colors.skin, alpha });
    for (const sign of [-1, 1]) {
      if (Math.abs(px) > .72 && sign === Math.sign(px)) continue;
      const eyeX = x + px * 1.68 + sign * (Math.abs(px) > .72 ? 0 : 1.28);
      g.ellipse(eyeX, head.y + .55, .52, .79).fill({ color: edge, alpha });
    }
    const mouth = { x: x + px * 1.44, y: head.y + 2.2 };
    line({ x: mouth.x - .6, y: mouth.y }, { x: mouth.x + .65, y: mouth.y - .24 }, .43, 0x753727);
  }
  const visor = colors.hat === "visor";
  g.ellipse(head.x, head.y - 2.46, 4, 2.7).fill({ color: visor ? hair : colors.cap, alpha }).stroke({ width: .76, alpha, color: edge });
  if (visor) {
    g.ellipse(head.x - px * 3.96, head.y - .1, 1.58, 2.58).fill({ color: hair, alpha });
    line({ x: head.x - 3.68, y: head.y - 1.91 }, { x: head.x + 3.68, y: head.y - 1.91 }, 1.54, colors.cap);
  } else {
    g.ellipse(head.x - 1, head.y - 3.6, 1.85, .87).fill({ color: 0xfff9e7, alpha });
    line({ x: head.x + .6, y: head.y - 4.61 }, { x: head.x + 2.28, y: head.y - 2.16 }, .6, colors.crease);
  }
  if (colors.hat === "bucket") {
    g.ellipse(head.x, head.y - 1.36, 5.28, 1.18).fill({ color: colors.cap, alpha }).stroke({ width: .82, color: edge, alpha });
  } else if (front) {
    const brim = { x: head.x + px * 5.35, y: head.y - 1.03 + look.y * .025 };
    limb({ x: head.x - px, y: head.y - 1.08 }, brim, 1.12, colors.cap);
    g.circle(head.x + px * 2.9, head.y - 2.15, .79).fill({ color: colors.shirt, alpha });
  } else {
    line({ x: head.x - 1.5, y: head.y }, { x: head.x + 1.5, y: head.y }, .89, colors.shade);
  }
  if (cup) {
    const { x, y } = free.hand;
    const rim = { x: x - side * 1.8 * sip, y: y - 2.5 };
    limb({ x: x + side * sip, y: y + .7 }, rim, 2.5, 0x60cbe3);
    line({ x: rim.x - 1.45, y: rim.y }, { x: rim.x + 1.45, y: rim.y }, 1.1, 0xfffcda);
    g.circle(x + side * .9, y, 1.3).fill({ color: colors.skin, alpha });
  }
}

/** One two-person draw in the existing retained graphics, below the ball.
 * Course-only walkability indices are reused for the lifetime of the scene. */
export function createOpeningGolfers(alternate = false) {
  let cache: {
    course: RenderSnapshot["course"];
    tiles: RenderSnapshot["effectiveTiles"];
    authority: ReturnType<typeof walkPathAuthority>;
    transfer?: { key: string; route: OpeningWalk | null };
    pair?: { key: string; routes: ReturnType<typeof openingPairRoutes> };
  } | undefined;
  return {
    clear() { cache = undefined; },
    draw(g: Graphics, snapshot: Pick<RenderSnapshot,
      "course" | "effectiveTiles" | "openingMarker" | "rotation" | "surfaceHeightAt" | "reducedMotion">, ballOffset: number, kitIds?: readonly string[],
      detours?: readonly PracticeDetour[], contacts?: ReadonlyMap<string, Contact>) {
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
        detours?.find(d => d.id === marker.golferId))];
      if (marker.partner && marker.partner.golferId !== marker.golferId) {
        group.push(openingGolferPose(marker, ground, "partner", reducedMotion, ballOffset, null, routes?.get(marker.partner.golferId),
          detours?.find(d => d.id === marker.partner!.golferId)));
      }
      group.sort((a, b) => a.center.y - b.center.y);
      for (const actor of group) {
        g.ellipse(actor.center.x + 1.4, actor.center.y + .7, 7.5, 2.8).fill({ color: 0x10291f, alpha: .25 * actor.opacity });
        for (const { ankle } of actor.feet) g.ellipse(ankle.x, ankle.y, 2.4, .88).fill({ color: 0x10291f, alpha: .39 * actor.opacity });
      }
      for (const actor of group) {
        const seat = kitIds?.indexOf(actor.golferId);
        const stop = detours?.find(d => d.id === actor.golferId);
        const progress = stop?.sip ?? 0;
        const sip = reducedMotion ? 0 : Math.min(1, Math.sin(progress * Math.PI) * 1.4);
        drawBody(g, actor, alternate, seat?.toString(), sip, contacts?.get(actor.golferId),
          stop?.sip != null && stop.item !== "snack");
      }
      return group;
    },
  };
}
