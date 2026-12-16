import type { Building, ConcessionTransaction, ConcessionType, Course, Point } from "../models/types";
import type { Golfer, LiveState } from "./types";

interface Visit {
  week: number;
  day: number;
  golferId: number;
  golferName: string;
  courseId: string;
  amount: number;
  point?: Point;
}

export type VisitReceipt = Visit & (
  | { kind: "fee"; courseName: string; holeId?: string; holes: number; partySize: number }
  | { kind: "sale"; buildingId: string; buildingType: ConcessionType; item: string; transactionId: string }
);

const MAX_RECEIPTS = 32;

function append(state: LiveState, receipt: VisitReceipt) {
  // Keep the very first green fee even when the estate has many shops.
  const prior = state.receipts ?? [];
  const feeReserved = receipt.kind === "sale" && !prior.some(r => r.kind === "fee");
  if (prior.length >= MAX_RECEIPTS - Number(feeReserved)) return;
  state.receipts = [receipt, ...prior];
}

export function recordFirstFee(state: LiveState, course: Course, week: number, golfers: Golfer[], fee: number) {
  const first = golfers[0];
  if (!first || first.tournamentId || fee <= 0 || !first.courseId || state.receipts?.some(r => r.kind === "fee")) return;
  const holeId = first.holePlans?.[0]?.holeId ?? first.segments.find(s => s.kind === "flight")?.holeId;
  const tee = course.holes.find(h => h.id === holeId)?.tee;
  append(state, {
    kind: "fee", week, day: state.dayIndex, golferId: first.id, golferName: first.name,
    courseId: first.courseId, courseName: first.courseName ?? course.name, holeId,
    holes: first.holePar.length, amount: fee, partySize: golfers.length,
    point: tee ? { ...tee } : undefined,
  });
}

/** Only called after a linked facility transaction reaches the public ledger.
 * A beverage cart passing a shop must never count as a visit to it. */
export function recordFacilityVisit(
  state: LiveState, week: number, sale: ConcessionTransaction, golfer: Golfer, building?: Building,
) {
  if (!building || !golfer.courseId || building.type !== sale.buildingType || sale.amount <= 0 ||
    sale.golferId !== golfer.id || sale.golferName !== golfer.name) return;
  const buildingId = building.id ?? `building-${building.type}-${building.x}-${building.y}`;
  if (state.receipts?.some(r => r.kind === "sale" && r.buildingId === buildingId)) return;
  append(state, {
    kind: "sale", week, day: state.dayIndex, golferId: golfer.id, golferName: golfer.name,
    courseId: golfer.courseId, amount: sale.amount, item: sale.item, transactionId: sale.id,
    buildingId, buildingType: sale.buildingType, point: { x: building.x, y: building.y },
  });
}

export function validVisitReceipts(value: unknown): value is VisitReceipt[] {
  const text = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 1024;
  const integer = (v: number) => Number.isSafeInteger(v) && v >= 0;
  const seen = new Set<string>();
  return Array.isArray(value) && value.length <= MAX_RECEIPTS && value.every((r: VisitReceipt) => {
    if (!r || !integer(r.week) || !integer(r.day) || r.day > 6 ||
      !integer(r.golferId) || !text(r.golferName) || !text(r.courseId) || !Number.isFinite(r.amount) || r.amount <= 0 ||
      (r.point !== undefined && (!r.point || !Number.isFinite(r.point.x) || !Number.isFinite(r.point.y)))) return false;
    const key = r.kind === "fee" ? "fee" : "sale-" + r.buildingId;
    if (seen.has(key)) return false;
    seen.add(key);
    if (r.kind === "fee") return text(r.courseName) && (!r.holeId || text(r.holeId))
      && integer(r.holes) && integer(r.partySize) && r.partySize >= 1;
    return r.kind === "sale" && text(r.buildingId) && text(r.transactionId) && text(r.item)
      && ["snack_bar", "pro_shop", "cart_rental"].includes(r.buildingType);
  });
}
