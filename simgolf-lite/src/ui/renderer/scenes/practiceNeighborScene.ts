import type * as PIXI from "pixi.js";
import type { NeighborCursor } from "../../../game/models/playerProTypes";
import { advanceNeighbor, startNeighbors, type NeighborGroup } from "../../../game/playerPro/practiceNeighbors";
import { tileCenterIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";
import { createOpeningGolfers } from "./openingGolferArt";

export type NeighborFrame = {
  holeId: string; visit: number; turn: number; turnPhase: number; golferId: string; golfer: string; shot: string; club: string;
  phase: string; progress: number; ball: { x: number; y: number } | null;
  golfers: { id: string; foot: { x: number; y: number } }[];
  scores?: { name: string; strokes: number; holed: boolean }[];
};

export type NeighborClock = { roundId: string; cursors: NeighborCursor[] };

/** Reuse the private practice actors and their obstacle-aware walking paths.
 * The two graphics objects stay below the player's ball and never own input. */
export function createPracticeNeighborScene(layer: PIXI.Container, screen: PIXI.Container,
  createGraphics: () => PIXI.Graphics, createText: (options: PIXI.TextOptions) => PIXI.Text) {
  const displays = Array.from({ length: 2 }, (_, i) => ({
    players: createOpeningGolfers(i === 1), ink: undefined as PIXI.Graphics | undefined, label: undefined as PIXI.Text | undefined,
  }));
  let groups: NeighborGroup[] | undefined;
  function hide() {
    for (const display of displays) {
      if (display.ink) display.ink.visible = false;
      if (display.label) display.label.visible = false;
    }
  }
  function reset() {
    groups = undefined;
    hide();
    for (const display of displays) display.players.clear();
  }
  return {
    hide, reset,
    tick(snapshot: RenderSnapshot, dtMs: number, viewport?: { width: number; height: number }, clock?: { current: NeighborClock | null }) {
      const round = snapshot.playerRound!;
      const restoring = !groups && round.neighbors?.length;
      groups ??= startNeighbors(snapshot.course, round, snapshot.worldSeed);
      if (!groups.length) return;
      if (clock) clock.current = { roundId: round.id, cursors: groups.map(g => g.cursor) };
      const frames: NeighborFrame[] = [];
      const project = (p: { x: number; y: number }) =>
        tileCenterIso(p.x, p.y, snapshot.surfaceHeightAt(p.x + .5, p.y + .5), snapshot.rotation);
      for (const [i, group] of groups.entries()) {
        const state = advanceNeighbor(group, restoring ? 0 : dtMs);
        if (!state) continue;
        const { marker, alpha, scores } = state;
        const display = displays[i]!;
        const ink = display.ink ??= layer.addChild(createGraphics());
        ink.label = "practice-neighbor-" + group.cursor.holeId;
        ink.clear();
        ink.visible = true;
        ink.alpha = alpha;
        const actors = display.players.draw(ink, {
          course: group.course, effectiveTiles: group.course.tiles, openingMarker: marker,
          surfaceHeightAt: snapshot.surfaceHeightAt, rotation: snapshot.rotation, reducedMotion: false,
        }, 4);
        const ball = marker.pose?.ball;
        const atRest = marker.progress === 1;
        const sunk = atRest && marker.shot.motion?.events.at(-1)?.kind === "hole_out";
        const lift = marker.pose?.heightPx ?? 0;
        const visible = !sunk && ball && (atRest && marker.shot.penaltyStrokes ? marker.shot.rest : ball);
        for (const [p, height] of [[marker.partner?.ball, 0], [visible, lift]] as const) {
          if (!p) continue;
          const xy = project(p);
          ink.ellipse(xy.x, xy.y, 2.6, 1.3).fill({ color: 0x10241a, alpha: .5 });
          ink.circle(xy.x, xy.y - 4 - height, 2.3).fill(0xfff9df).stroke({ color: 0x19332a, width: 1 });
        }
        if (scores && viewport) {
          const label = display.label ??= screen.addChild(createText({ style: {
            fontFamily: "Georgia, serif", fontWeight: "bold", fontSize: 14,
            fill: 0xfff5cc, stroke: { color: 0x163a30, width: 4, join: "round" },
          } }));
          const pin = group.plan.evidence.playback!.pin;
          const xy = project(pin);
          const at = screen.toLocal(xy, layer);
          label.text = scores.map(s => s.name + " " + (s.holed ? s.strokes : "–")).join("   ");
          // Never leave a clipped name at the edge of a shot close-up.
          const left = Math.max(8, Math.min(viewport.width - label.width - 8, at.x - label.width / 2));
          label.position.set(left, at.y - 60);
          label.visible = at.x > 0 && at.x < viewport.width && at.y > 114 && at.y < viewport.height
            && label.width < viewport.width - 16;
          label.alpha = alpha;
        }
        frames.push({ holeId: group.cursor.holeId, visit: group.cursor.visit, turn: group.cursor.turn,
          turnPhase: group.cursor.phase, golferId: marker.golferId, golfer: marker.golferName,
          shot: marker.shotId, club: marker.shot.club, progress: marker.progress,
          golfers: actors?.map(a => ({ id: a.golferId, foot: { ...a.foot } })) ?? [],
          phase: marker.complete ? "finished" : atRest ? "transfer" : marker.progress ? marker.pose?.phase ?? "flight" : "address",
          ball: visible ? { ...visible } : null, scores });
      }
      return frames;
    },
    destroy() {
      reset();
      for (const display of displays) {
        display.ink?.destroy(); display.ink = undefined;
        display.label?.destroy(); display.label = undefined;
      }
    },
  };
}
