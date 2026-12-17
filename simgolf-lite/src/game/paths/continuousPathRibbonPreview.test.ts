import { describe, expect, it } from 'vitest';
import { defaultSurfaceTangents, rasterizeSurfaceFeatureDetailed } from '../models/surfaceIntent';
import { authoredPathFixture } from '../testing/continuousPathFixtures';
import { createContinuousPathPreviewBuilder } from './continuousPathPlan';
import { buildContinuousPathPlan as buildAcceptedPathPlan } from './continuousPathPlan.accepted-10c85b89.test-support';
import { buildPathRibbon } from './continuousPathRibbon';
import { buildPathRibbon as buildAcceptedPathRibbon } from './continuousPathRibbon.accepted-10c85b89.test-support';
import type { PathChain } from './continuousPathTopology';

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}

describe('continuous path ribbon scratch work', () => {
  it('preserves exact triangles and boundaries when intervals merge and separate across successive cuts', () => {
    const width = 8, height = 8;
    const coverage = Array.from({ length: width * height }, (_, cell) => cell);
    const chains: PathChain[] = [
      [{ x: .5, y: 2.5 }, { x: 7.5, y: 4.5 }],
      [{ x: .5, y: 4.5 }, { x: 7.5, y: 2.5 }],
      [{ x: 3.5, y: .5 }, { x: 3.5, y: 7.5 }],
    ].map((points, index) => ({ points, coverage, width: [.6, .9, 1.5][index], source: 'intent', featureIds: [`cross-${index}`], closed: false }));
    freeze(chains);
    expect(buildPathRibbon(chains, coverage, width, height))
      .toStrictEqual(buildAcceptedPathRibbon(chains, coverage, width, height));
  });

  it('keeps complete accepted output fresh through width reversals and node/tangent updates', () => {
    const source = authoredPathFixture(undefined, 1);
    const feature = source.surfaceIntent!.features[0];
    if (feature.geometry.kind !== 'corridor') throw new Error('Expected corridor');
    const geometry = feature.geometry;
    geometry.tangents = defaultSurfaceTangents(geometry.knots, false);
    const build = createContinuousPathPreviewBuilder();
    const retained: { plan: ReturnType<typeof build>; serialized: string }[] = [];
    const check = () => {
      const raster = rasterizeSurfaceFeatureDetailed(feature, source.width, source.height);
      feature.coverage = raster.tiles.map(({ x, y }) => y * source.width + x);
      source.tiles.fill('rough');
      for (const cell of feature.coverage) source.tiles[cell] = 'path';
      const input = freeze(structuredClone(source));
      const before = JSON.stringify(input);
      const actual = build(input);
      expect(actual).toStrictEqual(buildAcceptedPathPlan(input));
      expect(JSON.stringify(input)).toBe(before);
      // Later slabs and later previews must not reuse any returned scratch
      // storage, including the lazy boundary values of an earlier plan.
      for (const prior of retained) expect(JSON.stringify(prior.plan)).toBe(prior.serialized);
      retained.push({ plan: actual, serialized: JSON.stringify(actual) });
    };
    for (let index = 0; index < 3; index++) {
      geometry.width = index % 2 ? 1.5 : 2.5;
      check();
    }
    for (let index = 0; index < 3; index++) {
      geometry.knots[0] = { x: geometry.knots[0].x + .07, y: geometry.knots[0].y - .03 };
      geometry.tangents = defaultSurfaceTangents(geometry.knots, false);
      check();
    }
    for (let index = 0; index < 3; index++) {
      geometry.tangents[0].out.x += .06;
      geometry.tangents[0].out.y += .04;
      check();
    }
    const gap = structuredClone(source);
    gap.tiles[feature.coverage[Math.floor(feature.coverage.length / 2)]] = 'water';
    freeze(gap);
    expect(build(gap)).toStrictEqual(buildAcceptedPathPlan(gap));
    expect(build(freeze(structuredClone(source)))).toStrictEqual(buildAcceptedPathPlan(source));
  }, 30_000);
});
