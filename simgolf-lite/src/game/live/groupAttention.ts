import { crossesPuttingLine } from "../greens/ballMarker";
import type { Golfer, GolferRenderData, Segment } from "./types";

const COMPANY_RADIUS_TILES = 7;

function holeKey(golfer: Golfer, segment: Segment): string {
  return segment.holeId ?? golfer.currentHoleId ?? String(segment.holeIndex);
}

/** Render-only attention from the turns actually staged in the itinerary.
 * No clocks, strokes, movement, moods or saved golfer data are changed. */
export function applyGroupAttention(
  golfers: readonly Golfer[],
  display: GolferRenderData[],
  dayMinute: number,
): void {
  const renders = new Map(display.map(value => [value.id, value]));
  const strikers = new Map<string, Array<{ golfer: Golfer; render: GolferRenderData; stroke: Segment }>>();
  const cohortKey = (g: Golfer, segment: Segment) => JSON.stringify([g.groupId, g.courseId, holeKey(g, segment)]);
  for (const golfer of golfers) {
    const render = renders.get(golfer.id);
    if (!render) continue;
    // Slots are reused; a departing/walking golfer must forget old company.
    render.groupAttention = undefined;
    render.ballMarked = false;
    render.presentationMinute = dayMinute;
    const segment = golfer.segments[golfer.segIndex];
    if (!golfer.groupId || golfer.finished || !segment || segment.holeIndex < 0) continue;
    const stroke = segment.kind === "pause" && !segment.concession
      ? golfer.segments[golfer.segIndex + 1] : segment;
    if (stroke?.kind !== "flight" || !stroke.motion || !render.shot || render.teeCompany?.role === "approaching") continue;
    const key = cohortKey(golfer, segment);
    const members = strikers.get(key) ?? [];
    members.push({ golfer, render, stroke });
    strikers.set(key, members);
  }
  for (const golfer of golfers) {
    const render = renders.get(golfer.id);
    const segment = golfer.segments[golfer.segIndex];
    if (!render || !golfer.groupId || golfer.finished || !segment || segment.holeIndex < 0
      || segment.kind !== "pause" || segment.concession || render.shot || render.teeCompany?.moving) continue;
    const partner = strikers.get(cohortKey(golfer, segment))
      ?.filter(candidate => candidate.golfer.id !== golfer.id
        && Math.hypot(candidate.render.x - render.x, candidate.render.y - render.y) <= COMPANY_RADIUS_TILES)
      .sort((a, b) => Math.hypot(a.render.x - render.x, a.render.y - render.y)
        - Math.hypot(b.render.x - render.x, b.render.y - render.y) || a.golfer.id - b.golfer.id)[0];
    if (!partner) continue;
    if (render.ballX != null && render.ballY != null && !render.ballMotion?.active &&
      render.ballMotion?.groundRestTerrain === "green" && !render.addressingPutt) {
      render.ballMarked = crossesPuttingLine({ x: render.ballX, y: render.ballY }, partner.stroke.motion);
    }
    if (render.steppingAside) continue;
    const motion = partner.render.ballMotion;
    const following = partner.render.segKind === "flight" && partner.render.segT > .08
      && motion?.active && motion.identity.shotId === partner.stroke.motion!.identity.shotId;
    const settled = following && motion.events.some(event => event.kind === "rest" && event.time <= motion.pose.time);
    const target = following ? motion.pose.point : partner.render;
    render.groupAttention = {
      kind: following ? settled ? "fairway" : "ball" : "striker",
      partnerId: partner.golfer.id,
      targetX: target.x,
      targetY: target.y,
    };
  }
}
