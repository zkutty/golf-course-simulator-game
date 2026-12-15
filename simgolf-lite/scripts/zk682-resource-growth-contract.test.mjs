import assert from "node:assert/strict";
import test from "node:test";
import {
  ZK682_RESOURCE_GROWTH_SCHEMA_VERSION,
  ZK682_RESOURCE_GROWTH_THRESHOLDS,
  createZk682ResourceGrowthReport,
  evaluateZk682ResourceGrowth,
} from "./zk682-resource-growth-contract.mjs";

const residency = {
  baseBundles: ["desert:high", "links:medium", "parkland:low"],
  seasonalOverlays: [],
  seasonalFrameMaps: [],
  materialFields: 20,
  pathMaterialFields: 4,
  seasonalMaterialFields: 0,
  parklandComposableFields: 8,
};

function sample(cycle, overrides = {}) {
  return {
    cycle,
    resources: {
      displayObjects: 2_000,
      containers: 2_000,
      sprites: 1_400,
      graphics: 300,
      meshes: 12,
      text: 2,
      attachedTextures: 80,
      attachedTextureSources: 20,
      managedTextureSources: 48,
      canvasConnected: true,
      ...overrides.resources,
    },
    heap: { runtimeUsedBytes: 40_000_000 + cycle * 20_000, ...overrides.heap },
    atlasResidency: overrides.atlasResidency ?? structuredClone(residency),
  };
}

test("accepts bounded post-warmup renderer and heap metrics", () => {
  const samples = Array.from({ length: 7 }, (_, cycle) => sample(cycle));
  const result = evaluateZk682ResourceGrowth(samples);
  assert.equal(result.passed, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.metrics.displayObjects.maxGrowth, 0);
  assert.equal(result.metrics.heap.slopePerCycle, 20_000);
});

test("accepts additional sequential measurements after cycle six", () => {
  const samples = Array.from({ length: 9 }, (_, cycle) => sample(cycle));
  const result = evaluateZk682ResourceGrowth(samples);
  assert.equal(result.passed, true);
  assert.equal(result.metrics.heap.endGrowth, 160_000);
  assert.equal(result.metrics.heap.slopePerCycle, 20_000);
});

for (const [label, cycles, error] of [
  ["truncated measurements", [0, 1, 2, 3, 4, 5], /cycle-zero baseline and at least 6 measured browser cycles/],
  ["missing baseline", [1, 2, 3, 4, 5, 6], /cycle-zero baseline and at least 6 measured browser cycles/],
  ["shifted indices", [1, 2, 3, 4, 5, 6, 7], /checkpoint 0 must have cycle index 0/],
  ["duplicate measurement", [0, 1, 2, 3, 4, 5, 5], /checkpoint 6 must have cycle index 6/],
  ["skipped measurement", [0, 1, 2, 3, 4, 5, 7], /checkpoint 6 must have cycle index 6/],
  ["reordered measurements", [0, 1, 2, 3, 5, 4, 6], /checkpoint 4 must have cycle index 4/],
  ["missing cycle field", [0, 1, 2, 3, 4, 5, undefined], /checkpoint 6 must have cycle index 6/],
  ["string cycle index", [0, 1, 2, 3, 4, 5, "6"], /checkpoint 6 must have cycle index 6/],
]) {
  test(`rejects ${label} with flat resource and heap metrics`, () => {
    const samples = cycles.map((cycle) => ({ ...sample(0), cycle }));
    const result = evaluateZk682ResourceGrowth(samples);
    assert.equal(result.passed, false);
    assert.deepEqual(result.metrics, {});
    assert.match(result.errors.join("\n"), error);
  });
}

test("allows bounded theme footprints but requires repeated states to remain stable", () => {
  const states = [
    ["links", "low", 56],
    ["desert", "medium", 62],
    ["parkland", "high", 48],
    ["links", "low", 55],
    ["desert", "medium", 61],
    ["parkland", "high", 48],
  ];
  const samples = [sample(0), ...states.map(([theme, quality, managedTextureSources], index) => ({
    ...sample(index + 1, { resources: { managedTextureSources } }),
    exercised: { theme, quality },
  }))];
  const result = evaluateZk682ResourceGrowth(samples);
  assert.equal(result.passed, true);
  assert.equal(result.metrics.managedTextureSources.maxGrowth, 14);
  assert.equal(result.metrics.managedTextureSources.repeatedStateMaxGrowth, 0);
});

test("rejects renderer-managed texture accumulation when the same state recurs", () => {
  const states = [
    ["links", "low", 50],
    ["desert", "medium", 52],
    ["parkland", "high", 48],
    ["links", "low", 53],
    ["desert", "medium", 55],
    ["parkland", "high", 51],
  ];
  const samples = [sample(0), ...states.map(([theme, quality, managedTextureSources], index) => ({
    ...sample(index + 1, { resources: { managedTextureSources } }),
    exercised: { theme, quality },
  }))];
  const result = evaluateZk682ResourceGrowth(samples);
  assert.equal(result.passed, false);
  assert.match(result.errors.join("\n"), /managedTextureSources repeated-state growth was 3/);
});

test("rejects linear display-object growth", () => {
  const samples = Array.from({ length: 7 }, (_, index) => sample(index, {
    resources: { displayObjects: 2_000 + index },
  }));
  const result = evaluateZk682ResourceGrowth(samples);
  assert.equal(result.passed, false);
  assert.match(result.errors.join("\n"), /displayObjects grew 6/);
});

test("fails closed when browser heap diagnostics are missing", () => {
  const samples = Array.from({ length: 7 }, (_, cycle) => sample(cycle));
  samples[3].heap.runtimeUsedBytes = null;
  const result = evaluateZk682ResourceGrowth(samples);
  assert.equal(result.passed, false);
  assert.match(result.errors.join("\n"), /missing real Chromium heap diagnostics/);
});

test("rejects atlas residency growth after warmup", () => {
  const samples = Array.from({ length: 7 }, (_, cycle) => sample(cycle));
  samples[5].atlasResidency.baseBundles.push("links:high");
  const result = evaluateZk682ResourceGrowth(samples);
  assert.equal(result.passed, false);
  assert.match(result.errors.join("\n"), /atlas residency changed/);
});

test("builds a versioned aggregation-ready report", () => {
  const samples = Array.from({ length: 7 }, (_, cycle) => sample(cycle));
  const report = createZk682ResourceGrowthReport({
    source: { commit: "a".repeat(40), mode: "e2e" },
    capturedAt: "2026-09-29T12:00:00.000Z",
    command: "fixture resource growth",
    browser: { name: "chromium", version: "test", cdpHeap: true },
    thresholds: ZK682_RESOURCE_GROWTH_THRESHOLDS,
    warmup: { baseBundles: residency.baseBundles },
    samples,
  });
  assert.equal(report.schemaVersion, ZK682_RESOURCE_GROWTH_SCHEMA_VERSION);
  assert.equal(report.gate, "renderer-resource-growth");
  assert.equal(report.passed, true);
  const truncated = createZk682ResourceGrowthReport({ ...report, samples: samples.slice(0, -1) });
  assert.equal(truncated.passed, false);
  assert.deepEqual(truncated.summary, {});
  assert.match(truncated.errors.join("\n"), /cycle-zero baseline and at least 6 measured browser cycles/);
});

test("rejects local and abbreviated source identities", () => {
  const samples = Array.from({ length: 7 }, (_, cycle) => sample(cycle));
  for (const commit of ["local", "abc123"]) {
    assert.throws(() => createZk682ResourceGrowthReport({
      source: { commit, mode: "e2e" },
      capturedAt: "2026-09-29T12:00:00.000Z",
      command: "fixture resource growth",
      browser: { name: "chromium", version: "test", cdpHeap: true },
      thresholds: ZK682_RESOURCE_GROWTH_THRESHOLDS,
      warmup: { baseBundles: residency.baseBundles },
      samples,
    }), /full candidate SHA/);
  }
});
