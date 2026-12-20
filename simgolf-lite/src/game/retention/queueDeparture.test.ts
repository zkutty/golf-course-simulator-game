import { expect, it } from "vitest";
import { queueDepartureEvent } from "./visitEvents";

const guest = { golferId: 34, golferName: "Jamie K.", courseId: "park", holeIndex: 14, waitMinutes: 76.5 };

it.each([["credit", "credit"], ["goodwill", "voucher"], ["refund", "refunded"]] as const)(
  "reports the booked %s without inferring an amount from current prices", (policy, label) => {
    const event = queueDepartureEvent({ ...guest, policy, amount: 18.75 }, 1, 0);
    expect(event.message).toContain(label);
    expect(event.message).toContain("$18.75");
    expect(event).toMatchObject({ week: 1, day: 0, courseId: "park", holeIndex: 14, severity: "notable" });
  });

it("does not announce a zero-dollar credit for a free round", () => {
  expect(queueDepartureEvent({ ...guest, policy: "credit", amount: 0 }, 1, 0).message)
    .toBe("Jamie K. left after 77 min of waiting this round.");
});
