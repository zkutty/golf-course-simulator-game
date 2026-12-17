# Fairway trees · Study C

[ZK-1699](https://linear.app/zkutty/issue/ZK-1699) covers the grassy edge, lie and editing behavior. The comparison baseline is `ba876a9b` on the local watched-golf branch.

## What players see

When a tree stands on fairway, the mowing stripe stops at a small patch of ordinary rough. Soil, roots and a contact shadow sit under the trunk. Adjacent trees share one edge. The canopy remains a separate obstruction. An isolated tree between two open fairway cells leaves both neighboring centers playable.

The Nature tool shows the footprint and price before purchase. On the test course an oak cost $153. Its rough footprint counts as one tile for maintenance. Removing it exposes the latest underlying terrain. A repaint to another surface while the tree is present takes precedence. Placing a tree does not trigger a turf purchase or a salvage credit.

## How the rule works

- `treeFootprint.ts` indexes immutable terrain and obstacle arrays together. `treeBeds` supplies the fairway trunk cells. `treeFloorBeds` includes the first adjoining row of trees on ordinary rough so the cut can run into the woods. `onTreeRough` queries world-space polygons at shot coordinates offset by half a tile. Use `treeCareTiles` only for cell-based planning, inspection, counts and maintenance.
- `ballTerrainAt` and rollout use the contour. A crown shadow has no lie effect. Existing water, wetland, path and bunker rules retain priority. Underlying paint, course IDs, repair records and save schemas are unchanged. Frozen rounds use their saved effective tiles and obstacle positions. If a worn tee or green is already represented as fairway in a frozen snapshot, the snapshot has no earlier surface identity to recover.
- `fairwayTreeFloor.ts` rasterizes the union before shading the outside edge. The overlay bypasses the Parkland rule that smooths away a single rough cell. The renderer reuses the atlas at each quality and drapes it over the terrain using a 2 × 2 mesh per tile. Fine detail thins out above 48 trunks. The collision boundary stays independent of zoom, quality and season.
- Parkland terrain wear weights are 1.00 for fairway and 0.30 for ordinary rough. The maintained area subtracts one fairway cell per fairway tree. The curved contour governs individual shots. The weights are inputs to care calculations, not direct dollar charges.

## Repeat the checks

Use a level nine-cell-wide fairway on Stone Meadows, 10 yards per cell. Lay it along y from 78 through 98 between x 101 and 109, with a path at x 111. Place an oak at (105,86), a diagonal oak and pine at (103,92) and (104,91), then a pine and oak at (109,82) and (110,81). The last oak is already on rough. Keep the same camera and obstacle positions on both builds. The original game study at 05:31 and 05:39 showed connected tree beds. We did not infer SimGolf lie rules from the image.

1. Probe (104,86), (105,86), (106,86). The previous build reports three fairways. The new result is fairway, rough, fairway. Compare points just inside and outside the ring, including across the diagonal join. The renderer tests sample atlas coverage at all three qualities.
2. Compare at 1× and 2× camera zoom, rotate through all four directions, then switch to low detail. Check a sloped variant with sand at y 85, x 104–106, and water at y 93, x 101–104. Verify that the trunks stay planted and no grass covers the hazards or path.
3. Plant an oak at (105,89), inspect it and confirm removal. Check authored fairway and the count of derived cells before, during and after. The matched save included one more tree on a separate hole, so the observed course-wide counts were 5, 6, 5. The editor tests cover paint, removal, undo, redo and persistence.
4. Run the focused Vitest files for `treeFootprint`, `fairwayTreeFloor`, `treeRough`, `naturalPropsScene`, `placementFeedback`, `greenTreeReview`, `focusedShot` and `audio/m15`. Release checks also include the full suite, changed-file lint and production build.

## Local timing evidence

Chromium, 1360 × 840, high detail, 60 Hz, recorder disabled. For the dense case place 86 trees on alternating cells over x 101–109 and y 79–97. Take three 3.7-second samples of the Pixi ticker after warm-up in a fixed camera view with the clock paused. For live motion, place trees at (104,82), (104,83) and (106,79) on the [watched 7-iron fixture](WATCHED_GOLF.md) and measure the first continuous airborne sequence at the ball position write. The film was recorded separately.

| Measure | Before | Study C |
| --- | ---: | ---: |
| Dense scene, sampled intervals | 663 | 663 |
| Dense scene, average frames/s | 60.0 | 60.0 |
| Dense scene, p95 interval | 18.2 ms | 18.1 ms |
| Dense scene, intervals over 50 ms | 0 | 0 |
| Watched 1× shot, distinct airborne positions | 240/240 | 240/240 |
| Watched 1× shot, hidden airborne samples | 0 | 0 |
| Watched 1× shot, air time | 3.998 s | 3.999 s |
| Watched 1× shot, p95 interval | 24.2 ms | 24.1 ms |
| Watched 1× shot, longest interval | 25.7 ms | 25.7 ms |

These samples cover a warm scene and one watched shot. They do not establish first-load costs for a very large imported forest or performance on other hardware. The small treeless economy control used one seed per archetype and difficulty. It matched the baseline, including insolvency on all nine runs. Use the tree-specific daily and weekly settlement tests for the actual maintenance effect.

## Handoff

Apply the local Study C change after the watched-golf handoff. Revert the Study C commit as a unit to roll back. No stored terrain needs conversion. The separate development refresh failure is tracked in [ZK-1704](https://linear.app/zkutty/issue/ZK-1704).
