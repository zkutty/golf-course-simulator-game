import { translateCurrent as t } from "../../i18n/core";
import { formatCurrency } from "../../i18n/format";
import type { QueueDeparture } from "../live/simulation";
import type { VisitReceipt } from "../live/visitReceipts";
import { BUILDING_SPECS } from "../models/buildings";
import type { RetentionEvent } from "./types";

/** A receipt describes a past gross charge. It never books money or modifies a guest. */
export function visitEvent(r: VisitReceipt): RetentionEvent {
  const amount = formatCurrency(r.amount, "en", { maximumFractionDigits: 2 });
  const receiptId = `visit-${r.week}-${r.day}-${r.courseId}-${r.golferId}-${r.kind === "fee" ? "fee" : r.transactionId}`;
  const message = r.kind === "fee"
    ? t(r.partySize === 1 ? "live.receipt.solo" : "live.receipt.party", {
      guest: r.golferName, amount, course: r.courseName, holes: r.holes, count: r.partySize,
      total: formatCurrency(r.partySize * r.amount, "en", { maximumFractionDigits: 2 }),
    })
    : t("live.receipt.sale", { guest: r.golferName, item: r.item, amount, building: BUILDING_SPECS[r.buildingType].name });
  return {
    id: receiptId, receiptId, createdAt: 0, category: "economy", severity: "notable", message,
    type: r.kind === "fee" ? "first-green-fee" : "first-facility-sale",
    week: r.week, day: r.day, golferId: r.golferId, golferName: r.golferName,
    courseId: r.courseId, holeId: r.kind === "fee" ? r.holeId : undefined, point: r.point,
  };
}

// The transient ticker keeps chronological order. Saved receipts remain
// inspectable after reloading, without replaying notifications or camera moves.
export function withVisitHistory(feed: RetentionEvent[], receipts: RetentionEvent[] = []) {
  const saved = new Map(receipts.map(event => [event.id, event]));
  const visible: RetentionEvent[] = [];
  for (const event of feed) {
    if (!event.receiptId) visible.push(event);
    else {
      const receipt = saved.get(event.receiptId);
      if (receipt) visible.push(receipt);
      saved.delete(event.receiptId);
    }
  }
  return [...visible, ...saved.values()];
}

/** Explain the booked adjustment without applying it again or moving the camera. */
export function queueDepartureEvent(departure: QueueDeparture, week: number, day: number): Omit<RetentionEvent, "id" | "createdAt"> {
  const { golferId, golferName, courseId, holeId, holeIndex, waitMinutes, policy, amount } = departure;
  const key = amount <= 0 ? "live.queueLeft" : policy === "refund" ? "live.queueRefund" : policy === "credit" ? "live.queueCredit" : "live.queueVoucher";
  return {
    type: "queue-departure", category: "economy", severity: "notable", week, day,
    golferId, golferName, courseId, holeId, holeIndex,
    message: t(key, { guest: golferName, minutes: Math.round(waitMinutes), amount: formatCurrency(amount, "en", { maximumFractionDigits: 2 }) }),
  };
}
