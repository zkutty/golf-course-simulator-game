import { expect, it } from "vitest";
import { firstFairwayPropScale } from "./firstFairwayProps";

it("gives the preview and the planted tree the same stable silhouette size", () => {
  expect(firstFairwayPropScale("tree")).toBe(1.75);
  expect(firstFairwayPropScale("bush")).toBe(1.22);
  expect(firstFairwayPropScale("rock")).toBe(1.18);
});
