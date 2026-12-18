# Planted borders

Run `node scripts/flower-bed-sheet.mjs` from `simgolf-lite` to render
`test-results/flower-bed-sheet.png`. The sheet shows original art at a
nominal tile width of 61 pixels and at double size. It omits the live scene’s
climate tint, seasonal scaling, shadows, lighting and camera zoom.

| Registered planting | Visible form | Seasonal treatment |
| --- | --- | --- |
| Parkland · Blazing star & coreopsis | Four violet spikes behind lower golden rays | Yellow flowers open first. Summer adds the spikes. Autumn, winter and drought leave seedheads. |
| Links · Heather bed | Low, overlapping cushions with inclined shoots | Pink-purple tips from mid-summer into early autumn. Evergreen cushions bronze in winter or drought. |
| Desert · Xeric flower bed | Three separated succulent rosettes in open mineral ground | The bed shows small orange blooms in rain or favorable moist conditions. Drought suppresses them. |

These are the existing registry’s mixed beds. The desert bed represents a
planting style without assigning an undocumented species to its blooms.
The silhouettes draw on the NC State Extension references for
[blazing star](https://plants.ces.ncsu.edu/plants/liatris-spicata/),
[coreopsis](https://plants.ces.ncsu.edu/plants/coreopsis-lanceolata/) and
[heather](https://plants.ces.ncsu.edu/plants/calluna-vulgaris/) and on
[Arizona Extension’s desert succulent notes](https://www.extension.arizona.edu/publication/problems-and-pests-agave-aloe-cactus-and-yucca).
The artwork uses no reference images. The timing thresholds are game tuning.

## Live comparison

1. In Design, place a native bed on an unobstructed tile beside a path.
   Use `parkland-perennial-bed`, `links-heather-bed` or `desert-xeric-bed`
   on its matching biome. Retain the tile coordinates, camera and zoom.
2. In a test-enabled browser, call
   `window.__coursecraftTest.setRendererSeasonFixture("summer", "settled")`.
   Wait for the requested and rendered seasonal signatures to match in
   `window.__coursecraftPixiTest.rendererAtlasState()`. Repeat with spring,
   autumn and winter. For desert flowering also compare a wet day and drought.
3. Compare Low, Medium and High at playing zoom. Rotate through the four
   camera angles and check the original tile remains selectable. The bed uses
   the same single non-interactive billboard, shadow and footprint at every quality.
4. Missing identities, non-native imports, absent seasonal data and unavailable
   canvas contexts use the original atlas. Scene tests can select that path
   explicitly with `createBedTexture: () => null`.

At most ten shared 128 × 96 textures are retained by one scene, totaling
480 KiB of RGBA pixels before any driver overhead. Scene disposal releases
these textures. The existing atlas remains owned by the atlas loader.
