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

## Initial rough preview

The local review package includes `Turf-study.png`, `Terrain-survey.png` and `Rough-concept.png`. In the preview a browser-only layer adds grouped dark roots and slanted olive tips to rough and deep rough. One repeating 512 × 512 texture covers 12 tiles per axis. It follows the projected terrain and uses mipmaps as the camera backs away. This was a browser experiment on the original build.

At matched camera settings the same open patch rose from 0.57 to 3.44 in adjacent-pixel contrast at 1.45× zoom and from 0.73 to 2.71 at 1× zoom. Average brightness changed by less than one level. The center samples of fairway, green, water, sand and path were pixel-identical. During a separate 12-second Follow run with this layer enabled, 28 golfers at 1× simulation speed averaged 60.0 FPS after entry. The largest gap including entry was 26.2 ms. This is one local camera route on high quality, with the overlay already built.

## Parkland implementation and checks

[ZK-1716](https://linear.app/zkutty/issue/ZK-1716) covers Standard High and Medium. The existing meadow worker builds four deterministic 256 × 256 ink textures. The atlas loader combines them with the original eight-tile cues, so they reuse the existing projected meshes and path underlay. Mipmaps soften the strokes at overview zoom. The larger 64-tile meadow patches remain visible underneath. There are no per-blade objects and no new grass mesh.

- Rough uses paired roots and tips. Deep rough has longer, more closely grouped stems, with a lighter blend across the cut. Fairways and tees use a lower-contrast, shorter nap.
- A feathered apron follows the outside of a joined green, respecting neighboring hazards and paths. The putting center and the walking surface of a curved path were unchanged in the fixed central samples.
- Pale, separated rake passes cross the bunker floor. Sparse gravel varies in clusters across waste areas. Static color washes sit under existing water glints, and groups of small leaves leave open channels in the marsh.
- The changes are visual. The game still uses its existing lie, price, movement, scoring, collision and save systems. Links and Desert retain their existing materials.

### Matched results

In the same 162 × 64 open-rough crop the mean adjacent brightness difference on High moved from 0.57 to 3.44 at 1.45× zoom and 0.73 to 2.62 at 1× zoom. Average brightness shifted by less than one level in both samples. Medium moved from 0.51 to 2.15 at 1.45×. All six Low crops matched. With motion disabled all twelve deuteranopia crops and all twelve patterned crops matched the previous renderer exactly.

The browser survey checked all ten materials at the original bearing and repeated rough, green, path and bunker checks at the other three bearings. All 36 surveyed projections picked the intended tile. The editor browser test also checked painted bends, price, rotation and undo. A separate oak placement test returned identical 264 × 220 crops on rough and fairway after removal, panning away and back, and reloading High via Medium.

In the 29-second Stone Meadows test from [Watch at 1×](WATCH_18_PERFORMANCE.md), a field of 28 grew to 32. The new turf averaged 60.0 FPS after entry. The maximum gap during entry was 30.7 ms and the maximum afterward was 38.3 ms. After refining gravel, a second run averaged 59.8 FPS after entry with a 28.3 ms maximum entry gap and 42.8 ms maximum afterward. Both runs showed all ten poses in the first swing and 757 distinct visible airborne position samples for the selected golfer. Timings used the Pixi ticker with recording disabled. The separate movie pairs the same shot, with the old turf on the left.

Edits still cause individual long frames. On the smaller [live editing fixture](LIVE_EDIT_PERFORMANCE.md), a watched 7-iron showed 99.4 and 88.6 ms maximum gaps during oak placement and removal. The 34-object burst measured 166.9 and 147.9 ms. The earlier recorded maxima were 98.5 and 96.0 ms for the oak, and 189.6 and 153.7 ms for the burst. These single repeats show a similar order of cost. They do not establish an improvement to editing performance. The test restored the original object counts and every rendered airborne sample remained visible and distinct.

The evidence package includes `Parkland-grass.png`, `Parkland-hazards.png`, `Parkland-in-motion.mp4`, matched images, raw traces and the test harness. Results cover this local Chromium configuration. Check mobile GPU cost and texture repetition during longer pans before extending the treatment to other biomes.

### Taller rough and resting balls

Compared with `378d7fcd`, Parkland now mixes taller groups of blades into the existing High and Medium grass texture. Varying their roots and lean broke up the rows visible in the first trial. The same open-rough crop measured 4.26 at 1.45× zoom and 3.17 at normal zoom, with mean brightness changes of −0.32 and −0.42 levels. All six Low terrain samples stayed identical.

The live and player-controlled views now lower the white crown slightly and draw a few foreground blades over its lower edge at rest. Deep rough covers more of the ball. Compare `Ball-in-rough.png` for controlled placements at identical coordinates. The effect uses the final lie, so a ball rolling out of rough onto a fairway ends fully exposed. The drawing leaves the ball’s world position, shot outcome and camera target unchanged.

In `Rough-at-1x.mp4`, Avery’s three-wood enters from the right on hole 4 at Stone Meadows. In the underlying 1× trace, rollout started at 4.65 s, grass appeared at rest at 6.43 s and cleared at the next launch at 9.86 s. The following fairway finish stayed clear. The clip is cropped and starts partway through the first shot.

A separate 29-second Chromium run with recording off grew from 28 to 32 golfers on 18 holes. The first second averaged 59.9 FPS with a 34.6 ms maximum gap. Subsequent play averaged 60.0 FPS with a 37.9 ms maximum gap. The selected golfer showed all ten swing poses and 757 distinct airborne samples. These figures describe this local run only.

### Standing grass at the fairway edge

The longer strokes in `94cf9b86` still looked like a crumpled surface. Rotating the camera turned the strokes sideways. In the new Parkland High and Medium views, the short ground texture is quieter. Taller, tapered blades project above the surface. Their roots rotate with the course while their tips grow upward at every bearing. A mix of short growth, taller fans and occasional pale seed tips avoids the evenly spaced clumps visible in the first trial. Deep rough has more of the tallest blades.

The two cuts share one additional mesh. The meadow worker prepares the first view, and the other three bearings are cached on demand. Each patch uses the elevation at its tile center. Individual blades are static and do not bend around moving golfers. The effect follows the actual rough tiles, so path backing stays clear. Ball cover, lies and shot timing are unchanged.

* Compare `Standing-grass.png` and `Standing-grass-at-1x.mp4`. The movie pairs two recordings of the same hole 4 three-wood, rollout and next shot. The first row of the sheet comes from gameplay. The remaining rows use controlled ball placements.
* All 36 survey views picked the expected tiles. The six Low and 24 accessibility crops matched their references exactly. Removing an oak restored identical rough and fairway pixels after panning and a High–Medium–High graphics reload.
* In a separate 29-second 1× Chromium run with recording disabled, 28 golfers grew to 32. The first second averaged 59.0 FPS with a 29.1 ms maximum gap. Subsequent play averaged 60.0 FPS with a 35.3 ms maximum gap. All ten swing poses and 757 distinct airborne samples appeared. Mobile GPU cost remains unmeasured.
* On the smaller live editing fixture, maximum frame gaps for placement and removal were 83.7 and 76.6 ms for one oak and 165.1 and 147.8 ms for 34 objects. Large edits still hitch. Each run restored the original object counts and kept every sampled airborne position visible and distinct.
