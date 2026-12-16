import { expect, it } from "vitest";
import type { ArchitectureShotEvidence as Shot } from "../livingClub/types";
import { openingRests } from "./openingRests";

const shot: Shot = {
  id: "one", roundId: "one", source: "regular", sourceSegment: "club", golferId: "id",
  golferName: "Morgan", week: 1, day: 1, courseId: "course", courseName: "Bend",
  holeId: "h1", teeSet: "member", pinRotation: "A", geometryVersion: "now", shotNumber: 1,
  shotType: "drive", from: { x: 0, y: 0 }, aim: { x: 10, y: 1 }, landing: { x: 8, y: 1 },
  physicalRest: { x: 9, y: 2 }, rest: { x: 9, y: 2 }, scoreToPar: 1, waitMinutes: 0, lieAfter: "sand",
};
it("separates versions, flags and tees and counts distinct targets without double counting replays", () => {
  const trials = Array.from({ length: 72 }, (_, i) => ({ ...shot, roundId: String(i),
    aim: { x: i % 2, y: 1 }, lieAfter: i < 9 ? "sand" : "rough" }));
  const rows = openingRests([...trials, trials[0], { ...shot, shotNumber: 2 },
    { ...shot, geometryVersion: "old" }, { ...shot, pinRotation: "B" }, { ...shot, teeSet: "forward" }], "now");
  expect(rows).toHaveLength(4);
  expect(rows.find(r => r.total === 72)).toMatchObject({ current: true, known: 72, sand: 9, aims: 2 });
  expect(rows.at(-1)).toMatchObject({ current: false, total: 1 });
});
it("never substitutes landing or relief for an unknown physical lie", () => {
  const [row] = openingRests([{ ...shot, physicalRest: undefined, aim: undefined },
    { ...shot, roundId: "two", rest: shot.from }], "now");
  expect(row).toMatchObject({ total: 2, known: 0, aimed: 1, sand: 0 });
});
