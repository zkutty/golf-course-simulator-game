import { describe, expect, it } from "vitest";
import { clubhouseProgress } from "./clubhouseProgress";

const progress = (time: number, duration: number, durations = [2.3, 2.916], length = 23, stop = 2.2 / 23) =>
  clubhouseProgress(time, duration, durations, length, stop);

describe("clubhouse shared stride", () => {
  it("keeps partners side by side well into the final third, then preserves both arrivals", () => {
    const durations = [2.3, 2.916];
    const split = durations[0] * .74;
    for (const time of [0, .2, 1, split]) {
      const lead = (progress(time, durations[0]) - progress(time, durations[1])) * (23 - 2.2);
      expect(lead).toBeGreaterThanOrEqual(0);
      expect(lead).toBeLessThan(.71);
      if (time >= 1) expect(lead).toBeGreaterThan(.15);
    }
    expect(progress(split, durations[0])).toBeCloseTo(.74);
    // The later partner is already approaching the clubhouse when the first
    // disappears, rather than being left halfway along the walk.
    expect(progress(durations[0], durations[1])).toBeGreaterThan(.88);
    expect(progress(durations[0], durations[1])).toBeLessThan(.97);
    for (const duration of durations) {
      expect(progress(-1, duration)).toBe(0);
      expect(progress(duration - .001, duration)).toBeLessThan(1);
      expect(progress(duration, duration)).toBe(1);
      expect(progress(duration + 1, duration)).toBe(1);
    }
  });

  it("has no position or stride-speed snap where the shared walk separates", () => {
    const durations = [2.3, 2.916], split = durations[0] * .74, step = .00001;
    for (const duration of durations) {
      const before = progress(split - step, duration), at = progress(split, duration), after = progress(split + step, duration);
      expect(after - before).toBeLessThan(.00002);
      expect((at - before) / step).toBeCloseTo((after - at) / step, 4);
    }
  });

  it.each([
    { name: "peak four", durations: [.88, 1.27, 1.65, 2.11], length: 23, stop: 2.2 / 23 },
    { name: "mismatched", durations: [.45, 3, 8], length: 12, stop: .12 },
    { name: "short", durations: [.4, .7], length: 3.2, stop: .25 },
    { name: "very short", durations: [.15, .3], length: 1.6, stop: .25 },
  ])("keeps $name walks monotonic, bounded, ordered and free of endpoint snaps", ({ durations, length, stop }) => {
    const step = Math.min(...durations) / 1000;
    let previous = durations.map(() => 0);
    for (let time = step; time <= Math.max(...durations) + step; time += step) {
      const positions = durations.map(duration => progress(time, duration, durations, length, stop));
      positions.forEach((position, i) => {
        expect(position).toBeGreaterThanOrEqual(previous[i] - 1e-12);
        expect(position).toBeGreaterThanOrEqual(0);
        expect(position).toBeLessThanOrEqual(1);
        // A bounded stride: no hidden catch-up jump on a long or short leg.
        expect((position - previous[i]) / step).toBeLessThanOrEqual(1.6 / durations[0]);
        if (i) expect(position).toBeLessThanOrEqual(positions[i - 1] + 1e-12);
      });
      previous = positions;
    }
    for (const duration of durations) {
      expect(progress(duration - step, duration, durations, length, stop)).toBeLessThan(1);
      expect(progress(duration, duration, durations, length, stop)).toBe(1);
    }
  });

  it("reserves a final approach on short paths and leaves tiny paths at their natural pace", () => {
    const durations = [.4, .7], length = 3.2, stop = .25;
    const split = durations[0] * (1 - 1.8 / (length * (1 - stop)));
    expect(progress(split, durations[0], durations, length, stop)).toBeCloseTo(.25);
    expect(progress(.2, .4, durations, 1.6, stop)).toBe(.5);
  });

  it("is deterministic across peer order and keeps equal-duration or solo walks linear", () => {
    expect(progress(1, 2.3, [2.916, 2.3])).toBe(progress(1, 2.3));
    for (const durations of [[2.3], [2.3, 2.3]]) {
      expect(progress(1, 2.3, durations)).toBeCloseTo(1 / 2.3);
    }
    expect(progress(Infinity, 2.3)).toBe(1);
    expect(progress(NaN, 2.3)).toBe(0);
    expect(progress(1, 0)).toBe(0);
  });
});
