# What makes rough read as grass?

The clearest difference is in the empty ground between objects. At 05:40 in the original SimGolf recording, fine pairs of light and dark flecks cover the rough even where there are no flowers, shrubs or trees. Larger shifts in color suggest thicker and thinner grass. The dark edge and broad mowing bands on the adjacent fairway make the cut look deliberate. In CourseCraft’s Parkland Follow view at `123fbe77`, the broad shifts survive, but most of the close grain disappears. Adding more flowers would leave the same smooth gaps between them.

**First priority** is a fine layer of short, irregular grass marks that stays fixed to the ground. Keep the broad swathes underneath. Vary blade length and grouping with the cut. A golfer should see the difference between rough and fairway even in a small patch without trees or signs.

## Evidence

The reference is the local 800 × 600 Jurassic Springs recording. At 01:20 the river, banks, tees, striped fairway and terrain palette are visible together. At 05:40 the upper and lower meadows are unobstructed. At 07:52 the ball, flowers, tree bases and green are visible in the same view. The comparison uses CourseCraft’s 1360 × 840 Stone Meadows Follow capture and the earlier grounds review for paths and water. The original recording does not show a clear example of every material in play.

To check the rough, take the mean absolute brightness difference between horizontally and vertically adjacent pixels within each crop. Use 0.2126 R + 0.7152 G + 0.0722 B on 8-bit channels at native capture resolution. Crop coordinates below are x, y, width, height from the upper left.

| Source | Three clear rough samples | Mean difference per sample |
| --- | --- | --- |
| SimGolf at 05:40, 05:40 and 01:20 | (290,359,162,64), (309,88,90,33), (225,365,38,18) | 8.88, 9.99, 9.64 |
| CourseCraft at `123fbe77`, Stone Meadows, second tee | (448,95,162,64), (730,61,162,64), (520,500,162,64) | 0.43, 0.29, 0.36 |

This measures contrast at the screen pixel scale. Camera scale, art direction and video compression differ. Use the result to locate lost detail. Matching the original value could make CourseCraft shimmer during a pan. Compare future builds at identical camera settings and use the moving ball as the visibility check.

## All ten playable terrain types

The middle column distinguishes direct observations from palette samples and design inferences. CourseCraft observations include an inspection of the rendering code at `123fbe77`.

| Terrain | SimGolf evidence | CourseCraft recommendation |
| --- | --- | --- |
| Rough | At 05:40 dense small flecks continue across open patches. | Preserve the broad meadow texture. Add short leaning highlights with shadowed roots between the existing clumps. Let grass thin near worn soil. |
| Deep rough | The 01:20 palette shows a darker, busier cut. No isolated full-size example was confirmed. | Strengthen the grouped stems and occasional seed heads already in the deep grass. Let height and density carry the distinction in grayscale. |
| Fairway | At 01:20 and 05:40 broad stripes follow each run with a narrow, shaded margin. | Keep the continuous mowing pattern and collar. Use faint, aligned short fibers across both shades, with a slightly longer first cut outside. |
| Green | At 05:40 and 07:52 the bright, quiet putting surface is enclosed by a darker apron. | Keep this the finest, lowest-contrast cut. Preserve the collar, readable white ball and dark cup. Avoid bright flecks at ball scale. |
| Tee | At 01:20 and 07:52 the compact pad and paired markers identify the starting point. | Give the pad a short directional nap and subtle clustered divot wear behind the markers. Protect the stance and ball from visual clutter. |
| Sand | The 01:20 palette shows pale sand and a darker pot bunker. Lip depth in play is unclear. | Retain the existing rim and mineral grain. Vary the warm floor with faint rake arcs and a darker bank toe. Keep the lip continuous across joined cells. |
| Waste area | The 01:20 waste bunker icon mixes irregular pale patches with darker islands. | Make exposed grit, sparse scrub and occasional larger stones cluster together. Leave open strips to distinguish waste from raked sand. |
| Water | At 01:20 light and dark blue patches meet a mixture of stony and steep banks. | Add still shallow-to-deep color variation under the existing moving glints. Concentrate stone fragments at the toe of steep banks. Keep the waterline clear. |
| Wetland | The stream and water icons at 01:20 do not establish a direct wetland equivalent. | Use muted shallows with broken patches of silt, reed groups and small open pools. Keep enough uninterrupted water visible to read as a hazard. |
| Path | No clear matching path surface was confirmed in these frames. | Use quiet compacted grit along the middle and irregular grass along the shoulders. Keep the route continuous through bends, bridges and building approaches. |

## Implementation and acceptance

- **Start with Parkland rough.** The baseline meadow finish spreads 768 texture samples over 64 tiles per axis and uses linear filtering. The existing clumps leave large gaps. Give finer detail its own shorter repeat in world coordinates, with soft variation in density to disguise repetition. Reuse a cached texture or mesh. Avoid per-frame blade generation or a sprite per blade.
- **Keep the cuts distinct.** Vary the grain by material. In Links, lean the fescue in groups. In Desert, leave more dry ground between tufts. These are CourseCraft design suggestions. The capture only supports the comparison with Parkland.
- **Check boundaries.** The meadow mesh also covers ground beneath hazards. Inspect joined bunkers, shallow banks, path shoulders, tees, green collars and tree removal at all four rotations. Grass should stop at the visible edge. Removing an object should reveal the same underlying pattern. Keep visual detail independent of lie, collision, repair and save data.
- **Check movement.** Compare the same busy 18-hole scene at 1× before and after, at overview and Follow zoom. Pan across a broad meadow and watch for repeating blocks, crawling speckles and changes when chunks reload. Confirm the ball remains legible from launch through rest. Record Watch entry separately from sustained frame gaps, with recording disabled for timings.

The terrain list follows `src/game/models/types.ts` and `src/game/render/terrainPresentationPolicy.ts`. The main rendering references are `parklandMeadowTurf.ts`, `parklandComposable.ts`, `parklandFairwayTurf.ts`, `parklandGreenCollar.ts`, `parklandBankFinish.ts`, `terrainDetails.ts` and `pathMaterialCrossSection.ts` in `src/game/render`.

## Rough preview and follow-up

The local review package includes `Turf-study.png`, `Terrain-survey.png` and `Rough-concept.png`. In the preview a browser-only layer adds grouped dark roots and slanted olive tips to rough and deep rough. One repeating 512 × 512 texture covers 12 tiles per axis. It follows the projected terrain and uses mipmaps as the camera backs away. The game still uses the original turf.

At matched camera settings the same open patch rose from 0.57 to 3.44 in adjacent-pixel contrast at 1.45× zoom and from 0.73 to 2.71 at 1× zoom. Average brightness changed by less than one level. The center samples of fairway, green, water, sand and path were pixel-identical. During a separate 12-second Follow run with this layer enabled, 28 golfers at 1× simulation speed averaged 60.0 FPS after entry. The largest gap including entry was 26.2 ms. This is one local camera route on high quality, with the overlay already built.

Start with the preview's level of grain. Feather it at the visible shoulders of curved paths and around greens, where the current cell mask exposes straight edges. Before release check the cost of rebuilding the extra mesh during edits, motion at lower detail settings, and all four rotations. The comparison does not establish a performance budget for other devices.
