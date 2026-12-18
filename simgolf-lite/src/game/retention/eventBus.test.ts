import { afterEach, expect, it, vi } from "vitest";
import { clearRetentionEventsForTests, publishRetentionEvent, retentionFeed } from "./eventBus";

afterEach(() => {
  clearRetentionEventsForTests();
  vi.restoreAllMocks();
});

it("keeps a rapid record announcement paired with its newest golfer, route and day", () => {
  vi.spyOn(Date, "now").mockReturnValue(100_000);
  const record = { week: 1, day: 1, type: "course-record", category: "play", severity: "major" } as const;
  const first = publishRetentionEvent({ ...record, message: "Ada", courseId: "a", golferId: 1, point: { x: 1, y: 2 } });
  const second = publishRetentionEvent({ ...record, message: "Sam", courseId: "b", golferId: 2 });
  expect(second).toMatchObject({ id: first!.id, courseId: "b", message: "Sam", golferId: 2, count: 2 });
  expect(second).not.toHaveProperty("point");
  expect(retentionFeed()).toEqual([second]);
  const tomorrow = publishRetentionEvent({ ...record, day: 2, message: "Tina", golferId: 1 });
  expect(tomorrow?.message).toBe("Tina");
  expect(retentionFeed()).toEqual([tomorrow, second]);
});
