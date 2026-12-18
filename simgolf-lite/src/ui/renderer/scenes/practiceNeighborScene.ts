import { flagBounds, greenLabel, practicePennant, silhouette, type Box } from "./greenLayout";
import type * as PIXI from "pixi.js";
import type { StaffMember } from "../../../game/models/types";
import type { NeighborCursor } from "../../../game/models/playerProTypes";
import type { RegularGolfer } from "../../../game/livingClub/types";
import type { Translator } from "../../../i18n/context";
import { practiceLife } from "../../playerPro/practiceLife";
import { lifePhase } from "../../../game/playerPro/neighborLife";
import { practiceDetours, practiceVendors } from "../../../game/playerPro/neighborDetours";
import { crossingSurface } from "../../../game/render/crossingSurface";
import { practiceDetails, type PracticeGallery } from "../../playerPro/practiceGallery";
import { advanceNeighbors, startNeighbors, type NeighborGroup } from "../../../game/playerPro/practiceNeighbors";
import { tileCenterIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";
import { createVendorLabels } from "./vendorLabels";
import { createVendorScene } from "./refreshmentHandoff";
import { handoffStep, handoffReach, practiceServiceProgress } from "./golferRefreshment";
import { createOpeningGolfers } from "./openingGolferArt";

export type NeighborFrame = {
  holeId: string; visit: number; turn: number; turnPhase: number; golferId: string; golfer: string; shot: string; club: string;
  phase: string; progress: number; ball: { x: number; y: number } | null;
  vendors?: ReturnType<typeof practiceVendors>;
  golfers: { id: string; foot: { x: number; y: number }; detour?: string }[];
  scores?: { name: string; strokes: number; holed: boolean }[];
};

export type PracticeInput = {
  dtMs: number; zoom: number; passers: boolean; t: Translator;
  clock?: { current: NeighborClock | null };
  staff?: readonly StaffMember[];
  people?: readonly RegularGolfer[];
  gallery?: PracticeGallery;
  following?: boolean;
  watchingGuest?: boolean;
};

export type NeighborClock = { roundId: string; cursors: NeighborCursor[] };

/** Reuse the private practice actors and their obstacle-aware walking paths.
 * The two graphics objects stay below the player's ball and never own input. */
export function createPracticeNeighborScene(layer: PIXI.Container, screen: PIXI.Container,
  createGraphics: () => PIXI.Graphics, createText: (options: PIXI.TextOptions) => PIXI.Text) {
  const displays = Array.from({ length: 2 }, (_, i) => ({
    bubble: undefined as PIXI.Graphics | undefined,
    caption: undefined as PIXI.Text | undefined,
    life: undefined as ReturnType<typeof practiceLife> | undefined,
    players: createOpeningGolfers(i === 1), ink: undefined as PIXI.Graphics | undefined, label: undefined as PIXI.Text | undefined,
  }));
  const vendors = createVendorScene(layer, createGraphics, 1.82);
  const vendorLabels = createVendorLabels(screen, createText);
  let groups: NeighborGroup[] | undefined;
  let deck: ReturnType<typeof crossingSurface> | undefined;
  let detailKey = "";
  let translator: Translator | undefined;
  let previousGallery: PracticeGallery | undefined;
  // World pixels for the flag layer. Text uses the corresponding screen
  // rectangles after zoom, pan and rotation have been applied.
  const bounds: Box[] = [];
  function hide() {
    bounds.length = 0;
    vendors.hide();
    vendorLabels.hide();
    for (const display of displays) {
      if (display.bubble) display.bubble.visible = false;
      if (display.caption) display.caption.visible = false;
      if (display.ink) display.ink.visible = false;
      if (display.label) display.label.visible = false;
    }
  }
  function reset() {
    groups = undefined;
    vendors.reset();
    vendorLabels.reset();
    deck = undefined;
    detailKey = "";
    hide();
    for (const display of displays) display.players.clear();
  }
  return {
    hide, reset, bounds,
    tick(snapshot: RenderSnapshot, practice: PracticeInput, viewport?: { width: number; height: number }) {
      const { clock, dtMs, people, gallery, t } = practice;
      bounds.length = 0;
      const labels: { text: PIXI.Text; anchor: { x: number; y: number }; bubble?: PIXI.Graphics; below?: number }[] = [];
      const balls: Box[] = [];
      const round = snapshot.playerRound!;
      const restoring = !groups && round.neighbors?.length;
      groups ??= startNeighbors(snapshot.course, round, snapshot.worldSeed, people, practice.staff);
      if (!groups.length) return;
      if (clock) clock.current = { roundId: round.id, cursors: groups.map(g => g.cursor) };
      const frames: NeighborFrame[] = [];
      const project = (p: { x: number; y: number }) =>
        tileCenterIso(p.x, p.y, snapshot.surfaceHeightAt(p.x + .5, p.y + .5), snapshot.rotation);
      const playing = groups;
      const states = advanceNeighbors(playing, restoring ? 0 : dtMs);
      const detours = playing.map(practiceDetours);
      deck ??= crossingSurface(snapshot.course, snapshot.surfaceHeightAt);
      const surface = deck;
      const contacts = new Map<string, { x: number; y: number; reach: number }>();
      const staff = practiceVendors(playing).map(v => {
        if (v.handoffProgress == null || !v.guestId) return v;
        const guest = detours.flat().find(d => d.id === v.guestId);
        if (!guest) return v;
        const p = practiceServiceProgress(v.handoffProgress);
        const foot = handoffStep(v, guest.point, snapshot.rotation, snapshot.reducedMotion ? .5 : p);
        const at = tileCenterIso(foot.x, foot.y, surface(foot.x + .5, foot.y + .5), snapshot.rotation);
        const facing = { x: guest.point.x - foot.x, y: guest.point.y - foot.y };
        if (!snapshot.reducedMotion) {
          const sign = at.x < project(guest.point).x ? 1 : -1;
          contacts.set(guest.id, { x: at.x + sign * 11, y: at.y - 21, reach: handoffReach(p) });
        }
        return { ...v, ...foot, dx: facing.x, dy: facing.y, handoffProgress: p };
      });
      vendors.tick(staff, snapshot.rotation, deck, snapshot.reducedMotion);
      const vendorPoint = (p: { x: number; y: number }, lift = 0) => {
        const xy = tileCenterIso(p.x, p.y, surface(p.x + .5, p.y + .5), snapshot.rotation);
        return screen.toLocal({ x: xy.x, y: xy.y - lift }, layer);
      };
      const protectedPoints: { x: number; y: number }[] = [];
      const key = states.map((s, i) => s && [s.marker.previewId, !!playing[i]!.cursor.detour,
        playing[i]!.cursor.card?.at(-1)?.stops?.join(","), detours[i]!.map(d => d.id + ":" + d.phase).join(","), lifePhase(playing[i]!, s.marker), s.marker.index, s.marker.progress === 1,
        s.marker.complete, !!s.transfer].join("/")).join("|");
      if (key !== detailKey || translator !== t || gallery !== previousGallery) {
        previousGallery = gallery;
        detailKey = key;
        translator = t;
        for (const [i, state] of states.entries()) {
          displays[i]!.life = state && practiceLife(playing[i]!, state.marker, t, detours[i], staff);
        }
        gallery?.publish(states.flatMap((s, i) => s ? practiceDetails(playing[i]!, s.marker, t, displays[i]!.life) : []));
      }
      for (const [i, group] of groups.entries()) {
        const state = states[i];
        if (!state) continue;
        const { marker, alpha, scores, transfer } = state;
        const display = displays[group.slot]!;
        const ink = display.ink ??= layer.addChild(createGraphics());
        ink.label = "practice-neighbor-" + group.cursor.holeId;
        ink.clear();
        ink.visible = true;
        ink.alpha = alpha;
        // The next tee's two address stations are also the exact destination
        // of the walk. A distinct route key keeps this separate from shot one.
        const moving = transfer && marker.pair ? {
          ...marker, index: -1, progress: 1, transferProgress: .2 + .8 * transfer.progress,
          transferDurationMs: transfer.durationMs / .8,
          walkTo: undefined, walkAim: undefined, resultReaction: undefined,
          pair: { pin: marker.pair.pin, startPin: transfer.from, end: marker.pair.start,
            start: transfer.stations ?? marker.pair.start.map(player => ({ golferId: player.golferId, lie: transfer.from, finished: true })) },
        } : marker;
        const actors = display.players.draw(ink, {
          course: group.course, effectiveTiles: group.course.tiles, openingMarker: moving,
          surfaceHeightAt: deck, rotation: snapshot.rotation, reducedMotion: snapshot.reducedMotion,
        }, 4, group.cursor.golferIds, detours[i], contacts, gallery?.selected ?? undefined);
        const host = staff.find(v => v.id === (group.excursion?.vendorId ?? group.cursor.invitation?.vendorId));
        const speech = display.life?.speech;
        const vendor = speech?.vendor && staff.find(v => v.id === speech.id);
        const speaker = speech && !speech.vendor ? actors?.find(a => a.golferId === speech.id) : undefined;
        if ((vendor || speaker) && speech && viewport && (!gallery?.selected || group.cursor.golferIds?.includes(gallery.selected))) {
          const bubble = display.bubble ??= screen.addChild(createGraphics());
          bubble.eventMode = "none";
          const caption = display.caption ??= screen.addChild(createText({ style: {
            fontFamily: "Georgia, serif", fontWeight: "bold", fontSize: 14,
            fill: 0xfff4bd, align: "center", wordWrap: true, wordWrapWidth: 235,
          } }));
          caption.eventMode = "none";
          caption.text = speech.name + " · " + speech.text;
          const base = vendor ? vendorPoint(vendor) : screen.toLocal(speaker!.center, layer);
          const anchor = { x: base.x, y: base.y - 39 * practice.zoom - 5 };
          labels.push({ text: caption, anchor, bubble, below: base.y + 6 * practice.zoom });
          caption.alpha = alpha * (speaker ? speaker.opacity : 1);
        }
        const ball = !transfer && marker.pose?.ball;
        const atRest = marker.progress === 1;
        const sunk = atRest && marker.shot.motion?.events.at(-1)?.kind === "hole_out";
        const lift = marker.pose?.heightPx ?? 0;
        const visible = !sunk && ball && (atRest && marker.shot.penaltyStrokes ? marker.shot.rest : ball);
        for (const actor of actors ?? []) {
          if (alpha * actor.opacity >= .25) bounds.push(silhouette(actor.center, 1));
          if (staff.length) protectedPoints.push(screen.toLocal(actor.head, layer), screen.toLocal(actor.center, layer));
          if (!gallery || alpha * actor.opacity < .25) continue;
          const id = actor.golferId;
          // Keep both endpoints in the composition for the entire visit.
          // Moving the focus from golfer to vendor and back hides the offer
          // behind the inspector and loses the ball during the return.
          const walk = group.excursion?.walks.find(w => group.roster[w.seat]?.id === id);
          const origin = marker.pair?.end.find(p => p.golferId === id)?.ball;
          const serviceContext = host && walk && walk.item !== "snack"
            ? [host, origin ?? walk.path[0]!] : undefined;
          const target = { id, serviceContext, foot: actor.foot, head: screen.toLocal(actor.head, layer), base: screen.toLocal(actor.center, layer),
            ball: visible && marker.golferId === id && marker.progress > 0 && !atRest ? visible : undefined };
          gallery.targets.push(target);
        }
        for (const [p, height, waiting] of [[!transfer && marker.partner?.ball, 0, true], [visible, lift, false]] as const) {
          if (!p) continue;
          const xy = project(p);
          // Balls already paint above the flag. Using a moving ball to
          // decide tending would make the pole blink out on every sink.
          (waiting ? bounds : balls).push({ x: xy.x - 4, y: xy.y - 8 - height, width: 8, height: 8 });
          if (staff.length) protectedPoints.push(screen.toLocal({ x: xy.x, y: xy.y - 4 - height }, layer));
          ink.ellipse(xy.x, xy.y, 2.6, 1.3).fill({ color: 0x10241a, alpha: .5 });
          const owner = actors?.find(a => a.role === (waiting ? "partner" : "striker"));
          if (owner?.marked ?? (waiting && marker.pair?.start.some(p => p.marked))) {
            ink.ellipse(xy.x, xy.y - 1, 2.5, 1.2).fill(0xffd36b).stroke({ color: 0x493c22, width: .9 });
          } else ink.circle(xy.x, xy.y - 4 - height, 2.3).fill(0xfff9df).stroke({ color: 0x19332a, width: 1 });
        }
        if (scores && viewport && !group.cursor.detour) {
          const label = display.label ??= screen.addChild(createText({ style: {
            fontFamily: "Georgia, serif", fontWeight: "bold", fontSize: 14,
            fill: 0xfff5cc, stroke: { color: 0x163a30, width: 4, join: "round" },
          } }));
          const pin = group.plan.evidence.playback!.pin;
          const xy = project(pin);
          const at = screen.toLocal(xy, layer);
          label.text = scores.map(s => s.name + " " + (s.holed ? s.strokes : "–")).join("   ");
          labels.unshift({ text: label, anchor: at });
          label.alpha = alpha;
        }
        frames.push({ holeId: group.cursor.holeId, visit: group.cursor.visit, turn: group.cursor.turn,
          turnPhase: group.cursor.phase, golferId: marker.golferId, golfer: marker.golferName,
          shot: marker.shotId, club: marker.shot.club, progress: marker.progress,
          vendors: staff,
          golfers: actors?.map(a => ({ id: a.golferId, foot: { ...a.foot }, detour: detours[i]!.find(d => d.id === a.golferId)?.phase })) ?? [],
          phase: transfer ? "next_tee" : marker.complete ? "finished" : atRest ? "transfer" : marker.progress ? marker.pose?.phase ?? "flight" : "address",
          ball: visible ? { ...visible } : null, scores });
      }
      // Resolve both groups together, after all heads, bags and balls are
      // known. A score has first claim on the space above its own cup.
      if (viewport && labels.length) {
        const zoom = practice.zoom;
        const occupied = [...bounds, ...balls].map(b => {
          const p = screen.toLocal(b, layer);
          return { x: p.x, y: p.y, width: b.width * zoom, height: b.height * zoom };
        });
        for (const group of groups) {
          const pin = project(group.plan.evidence.playback!.pin);
          const at = screen.toLocal(pin, layer);
          occupied.push(practicePennant(pin, bounds) ? flagBounds(at, zoom)
            : { x: at.x - 6 * zoom, y: at.y - 6 * zoom, width: 12 * zoom, height: 12 * zoom });
        }
        for (const vendor of staff) occupied.push(silhouette(vendorPoint(vendor), zoom));
        for (const { text, anchor, below, bubble } of labels) {
          const size = bubble ? { width: text.width + 16, height: text.height + 8 } : text;
          const box = greenLabel(anchor, size, viewport, occupied, gallery?.panel, below);
          text.visible = !!box;
          if (!box) continue;
          text.position.set(box.x + (bubble ? 8 : 0), box.y + (bubble ? 4 : 0));
          occupied.push(box);
          if (bubble) {
            bubble.visible = true;
            bubble.alpha = text.alpha;
            const { x, y, width, height } = box;
            if ("side" in box) {
              const right = x > anchor.x;
              const edge = right ? x : x + width, mid = y + height / 2;
              bubble.clear().roundRect(x, y, width, height, 7)
                .poly([edge, mid - 5, edge, mid + 5, edge + (right ? -5 : 5), mid])
                .fill({ color: 0x12362b, alpha: .89 });
              continue;
            }
            const tail = Math.max(x + 10, Math.min(x + width - 10, anchor.x));
            const top = y > anchor.y;
            const edge = top ? y : y + height;
            bubble.clear().roundRect(x, y, width, height, 7)
              .poly([tail - 5, edge, tail + 5, edge, tail, edge + (top ? -5 : 5)])
              .fill({ color: 0x12362b, alpha: .89 });
          }
        }
      }
      if (viewport && staff.length) vendorLabels.tick(staff, vendorPoint, t, viewport, gallery?.panel, protectedPoints,
        displays.flatMap(d => [d.caption, d.label].filter((v): v is PIXI.Text => !!v?.visible)));
      return frames;
    },
    destroy() {
      reset();
      for (const display of displays) {
        display.ink?.destroy(); display.ink = undefined;
        display.bubble?.destroy(); display.bubble = undefined;
        display.caption?.destroy(); display.caption = undefined;
        display.label?.destroy(); display.label = undefined;
      }
    },
  };
}
