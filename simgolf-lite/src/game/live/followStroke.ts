import { sampleRetainedShotMotion } from "../rules/shotMotion";
import type { Golfer, GolferRenderData } from "./types";
import { LIVE } from "./liveConfig";

// Spend more wall time on the selected stroke. The fixed clock still advances
// every golfer together and commits the result only on the normal simulation tick.
export function followStroke(g: Golfer, row: GolferRenderData) {
  if (row.id !== g.id || !row.shot || row.detour || row.vendorOffer || row.teeCompany?.moving
    || row.teeCompany?.role === "approaching" || row.heldForGroup) return;
  const seg = g.segments[g.segIndex];
  if (!seg || seg.kind !== row.segKind || seg.kind === "walk" || seg.dur <= 0) return;
  const address = seg.kind === "pause";
  const stroke = address ? g.segments[g.segIndex + 1] : seg;
  const motion = stroke?.motion;
  if (!motion || stroke.kind !== "flight" || (!address && (!row.ballMotion?.active
    || row.ballMotion.identity.shotId !== motion.identity.shotId))) return;
  const putt = motion.identity.club === "Putter";
  const distance = Math.hypot(stroke.to.x - stroke.from.x, stroke.to.y - stroke.from.y);
  const seconds = address ? (putt ? .88 : row.compactSwing ? .68 : 1.05)
    : putt ? .72 + Math.min(.55, distance * .26) : .74 + Math.min(1.12, distance * .05);
  const duration = row.fairwayAddressT == null || row.fairwayAddressT >= 1 ? seg.dur
    : (seg.dur - g.segElapsed) / (1 - row.fairwayAddressT);
  const scale = Math.min(1, duration / (seconds * LIVE.speed["1x"]));
  return {
    scale,
    sample(minutes: number): GolferRenderData {
      const segT = Math.min(1, (g.segElapsed + minutes) / seg.dur);
      const next = { ...row, segT };
      if (row.fairwayAddressT != null && row.segT < 1) {
        next.fairwayAddressT = 1 - (1 - row.fairwayAddressT) * (1 - segT) / (1 - row.segT);
      }
      const company = row.teeCompany;
      if (company?.addressT != null && row.segT < 1) {
        next.teeCompany = { ...company, addressT: 1 - (1 - company.addressT) * (1 - segT) / (1 - row.segT) };
      }
      if (!address && row.ballMotion) {
        const pose = sampleRetainedShotMotion(motion, segT);
        if (pose) {
          next.ballMotion = { ...row.ballMotion, pose };
          next.ballX = pose.point.x;
          next.ballY = pose.point.y;
        }
      }
      return next;
    },
  };
}
