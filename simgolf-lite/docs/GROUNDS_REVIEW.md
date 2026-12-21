# CourseCraft grounds and removal review

This change follows [the fairway tree study](FAIRWAY_TREES.md) at `d95947d2`. The comparison uses disposable Stone Meadows saves. The test plot deliberately includes some older placements that the current editor would reject. The original SimGolf observations inform the appearance of edges and entrances. Prices, ball lies and walking distances below come from CourseCraft.

## What to check in the editor

| Area | Expected result |
| --- | --- |
| [Entrance and property](https://linear.app/zkutty/issue/ZK-1705) | Close the road and review the arrival warning. Reopening keeps the purchased tier. Removing a component and buying a replacement creates a connected entrance at the purchased capacity. **Reconnect entrance** repairs an existing disconnected starter layout and quotes only missing components. |
| [Shops and grading](https://linear.app/zkutty/issue/ZK-1706) | Select a concession in Shops. Compare the outlined walls and surrounding cuts and fills. Keep the level pad for a replacement or pay to restore eligible cells. Escape cancels. Undo restores the structure, heights and cash. |
| [Moving and removing](https://linear.app/zkutty/issue/ZK-1707) | Choose **Move or remove** in Design. Select the installed object, review what will remain and move it to a valid site or take the removal quote. A second click commits a move. Escape leaves it in place. Test both keyboard and toolbar history. |
| [Visible edges](https://linear.app/zkutty/issue/ZK-1708) | Rotate the same fairway at normal and close zoom. Look for joined tree and shrub edges, gravel at rocks, furniture pads, fence ends, dry approaches, door aprons and property frontages. Repeat on low graphics. |

Trees and shrubs on fairway use rough inside their visible beds. Care counts the occupied cells as rough once. Rocks, furniture and ornamental planting retain the underlying lie. Their bases add no grounds bill. Removing an object exposes the latest paint immediately. Native clearing charges, protected trees, property relocation fees and resident buybacks still apply. Player-installed course plants and decorations can move for free.

A water stroke that would strand a site or break a crossing is rejected as a whole. Move or remove the obstruction first. Natural obstacles still use the existing clearing rules. Bridge and boardwalk review measures the walk between the original approaches using the live eight-direction pathfinder. It warns about losing the link. It does not guarantee a route for every golfer elsewhere on the course.

A moved or retired tee can expose rough or restore a recorded surface at the quoted cost. Moving a pin leaves its old green in place. Legacy tees without a recorded surface retain ordinary rough on retirement. A legacy building lacking original heights offers a labeled estimate when a blend is available. Later edits, other owners and occupied shoulders are protected. Save records for grade and tee paint are optional.

## Results from the study fixtures

- All 17 course object types and all 16 named plants passed place, remove, ground comparison, save/load and Undo/Redo checks. The same-anchor placement matrix accepted no second occupant. A bench cost $119. The rejected oak and the bench move both left $499,881. Removal returned $59.50, shown as $60.
- All 340 crossing removal targets passed across both deck types, every supported span and four rotations. In the original plot six eastbound layouts reached the driveway. Those six placements were rejected before removal, accounting for 49 unavailable targets. Repeating the eastbound trials four cells west covered every target. The recorded local detour was four steps to ten. A separate bank-to-bank channel had no alternative walk.
- All 29 property asset types left their original terrain and heights after removal. Twenty-seven could move directly. The two occupied residential phases required buybacks before removal.
- All 48 fresh entrance replacements restored access. The Stone Meadows daily plan went from 41 golfers to one with a missing component. Rebuilding the road produced 22 and rebuilding parking produced 25. Both repairs survived reload. Tier-one replacement preserves the value of upgrades. Closing and reopening retained full prior capacity.
- The snack bar changed eight elevations, six outside the walls. Keeping the pad credited $1,629. Restoring all eight cost $408 and credited $1,221 net. A separate tee test offered $45 back for rough or $75 to restore the fairway. These are fixture prices.

## Timing and iteration

Chromium used a 1360 × 840 viewport with high graphics. The steady scene samples covered three warm 3.7-second windows with recording disabled. Timings come from the Pixi ticker and rendered ball positions. Video encoding has its own frame rate.

| Check | Earlier run | Final run |
| --- | ---: | ---: |
| Dense planting, average frames per second | 60.01 | 60.02 |
| Dense planting, 95th percentile frame interval | 18.1 ms | 18.4 ms |
| Watched 1× 7-iron, airborne time | 3.999 s | 3.994 s |
| Distinct airborne positions / samples | 240 / 240 | 240 / 240 |
| Watched shot, 95th percentile interval | 24.1 ms | 25.0 ms |
| Watched shot, longest interval | 25.7 ms | 26.8 ms |

The mixed prop scene also averaged 60.02 fps. An intermediate shot had a 35.9 ms interval and 239 distinct positions. These short samples cannot establish smooth playback on other hardware. No shot clock, visitor pacing or green fee changed.

The dense editor probe removed two trees to leave the bench sites clear. These are the **longest** intervals around each action in successive local implementations. The first column already included the new object rules.

| Action | First pass | Reuse shot inputs and habitat | Also reuse minimap and camera work |
| --- | ---: | ---: | ---: |
| Place | 191.6 ms | 96.5 ms | 42.9 ms |
| Remove | 175.5 ms | 98.3 ms | 38.0 ms |
| Undo | 153.6 ms | 85.4 ms | 40.9 ms |
| Redo | 158.5 ms | 94.3 ms | 34.8 ms |

The final edit sample still exceeds a single 60 Hz frame. The optimization applies to decoration changes. Planting, earthwork, marker changes and property construction can invalidate more of the scene. Walking and site checks always read the current course.

## Repeat the repository checks

Run from `simgolf-lite`. The cold rating projection exceeded the default five-second timeout during this study. Allow extra time on the command line while retaining its exact score and solver-count assertions.

```sh
./node_modules/.bin/vitest run --maxWorkers=3 --testTimeout=15000
npm run lint
npm run build
git diff --check
```

The focused tests live in `game/editor`, `game/models/buildingRemoval.test.ts`, `game/property`, `game/render` and `ui/renderer/scenes/propGround.test.ts` under `src`. The local recording bundle is separate from the game. Promote this commit after the fairway tree commit.

## Clubhouse access and parking at 1×

The comparison uses the same Stone Meadows 18-hole save, camera and entrance coordinates on `c241ad01` and the revised branch. The previous static parking pad made the drive hard to follow. The Parkland gravel starter lot now has a clear aisle, wheel stops, an opening in the kerb and a paved walk to the clubhouse steps. A gate, lamps and sign identify the entrance. Low planting yields to edited turf, buildings and obstacles. That first pass (`a2160f17`) covered the Parkland gravel starter. The follow-up below extends it to all three themes and five finishes.

New layouts prefer a central approach on unoccupied ground. Across 256 generated starts the drive connected in every case, with no drive crossing the walk. In 248 cases the walk met the steps squarely. One Desert start had natural waste ground at the required doorstep. On the 18-hole study layout a fresh survey put the gate at (107,35) and parking at (105,61). All 27 drive cells and 11 walk cells were rough. Loading an existing save preserves its positions, including any old conflict with a subsequently painted hole. The new survey applies when creating a course or planning a reconnection.

A small fleet illustrates a subset of tee bookings. Each represented party has one bay. Cars brake, steer in, and wait until the group finishes before reversing, stopping to change gear and leaving. Through traffic waits for departures to clear. The live clock controls both cars and golfers. Reduced motion shows parked vehicles. The art and timetable have no effect on fees, access capacity, group starts, scoring or pace rules.

### Browser observations

Chromium, High graphics, 1360 × 840, 1×. Frame intervals are from the Pixi ticker in separate runs with video recording off. The reviewed layout uses a straight approach from the east. A fixture supplied a completed-group timestamp to exercise a departure in the short recording. The automatic layout used the unmodified busy tee sheet. Each sample began with 28 golfers.

| Scene | Seconds | Golfers at end | Mean FPS | 95th percentile frame | Longest frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| Automatically placed entrance | 12.5 | 36 | 59.9 | 24.5 ms | 44.8 ms |
| Arrival and departure on reviewed layout | 19.7 | 40 | 60.0 | 21.6 ms | 41.8 ms |
| Watch first group, first second | 1 | 28 | 59.9 | 25.2 ms | 31.4 ms |
| Watch first group, subsequent play | 28 | 32 | 60.0 | 22.5 ms | 38.9 ms |

No sampled interval exceeded 50 ms. The original integration moved the car 0.676 tiles in one frame at the driveway joint. Accounting for the distance from the rear axle to the vehicle centre reduced the maximum to 0.035 tiles in the final unrecorded run. Pickup tests sample the turn at 120 Hz in both directions and all four orientations, with adjacent stalls occupied. The follow-camera check observed all ten swing poses, 757 distinct airborne positions in 757 samples and one four-player admission. These measurements describe this local scene and machine.

## All themes, upgraded parking and placed objects · 18 December 2026

The [ZK-1708](https://linear.app/zkutty/issue/ZK-1708) follow-up compares the same camera and coordinates against `a2160f17`. The local gallery `CourseCraft-art-review.html` contains 243 pairs. Use the selectors or arrow keys to check the following groups.

| Group | Coverage | What changed |
| --- | --- | --- |
| Arrival | 10 views per theme | Grass and dirt have wheel tracks, gravel has a broken surface, asphalt has striped stalls and pavers have staggered joints. Road and lot finishes can differ. Watch the kerb opening, reserved walk, gate, works barrier and closed entrance. |
| Property | 29 facilities per theme | Seven empty pads gained buildings. Terraces, awnings, pools, practice targets, posts, screening and ground shadows give facilities a purpose and scale. Survey mode shows operational links. The shuttle is stationary. Main and overflow lots retain their own parked cars. |
| Course objects and planting | 14 general objects and 16 named plantings per theme | Check soil or gravel at the base, cast shadows, fence ends, contact under wheels, crossing planks and the distinction between a specimen plant and a fountain. |
| Course buildings | Clubhouse and three tiers each of the shop, rental and snack buildings per theme | Compare the sill, foundation, apron and shadow against the terrain. Rotation checks cover all four camera headings. |
| Earlier saves | Six views from three disposable study files | An 18-hole Stone Meadows save, a built nine and a legacy grading variant cover existing entrances, rerouting and previously placed objects. Originals stayed untouched. |

The isolated object plots use the game renderer with controlled placements. They include combinations the current editor would reject. Imported plants can reuse local equivalents. Some buildings share roof designs and a group of homes still sorts as one parcel. The old clubhouse sprite can show a thin fringe at very high zoom. Check separately sorted homes and native artwork for imported plants in the next art pass.

### Repairing an entrance on a saved course

The 18-hole save put a working tier-three lot over a green and bunker. Loading it now leaves the saved position and economics alone, cuts the pavement back at the playing surface and stops moving cars on that route. Lots without a saved drive retain stationary vehicles. Ordinary Desert sand can carry a road. Authored bunkers are protected.

Open **Operate → Property → Club campus** and review the proposed route and cost. **Reconnect entrance** moves the paid components only after confirmation. In the browser check the lot moved from (107, 73) to (105, 61) for $0. Tier three, 72 parking spaces and effective arrival capacity of 63 were preserved. The old green and bunker reappeared without repainting or regrading. Missing components still cost their replacement price. This action requires a routed entrance and a valid replacement site.

### Checks on the revised build

* Each theme went through gravel/gravel, gravel/asphalt, asphalt/asphalt, asphalt/paver and paver/paver in road/lot order. All 15 cases retained access and usable stalls after construction, save and reload. Grass and dirt are additional controlled render cases.
* Placement and removal checks covered 17 ordinary objects and shops, 16 named plantings and 340 crossing cases. All 29 property types cleared without changing the grade. Occupied houses and condos required buyback. The existing shop pad and repair rules above still apply.
* The separate 1× capture (`Arrival-at-1x.mp4`, 25 fps) uses a controlled tee sheet and a seeded completion to show a pickup arriving and a sedan leaving together. Performance measurements below came from unrecorded local Chromium runs on the 18-hole fixture with 28 to 40 golfers, high detail, 1360 × 840, zoom 1.48 and about 17 seconds per theme.

| Theme and lot | Mean FPS | 95th percentile frame interval | Longest interval |
| --- | ---: | ---: | ---: |
| Parkland gravel | 59.93 | 24.3 ms | 38.4 ms |
| Links asphalt | 59.96 | 21.0 ms | 42.1 ms |
| Desert pavers | 60.05 | 19.3 ms | 36.2 ms |

No sampled interval exceeded 50 ms. Each moving car advanced at most 0.035 tiles between samples. These are short measurements on one machine. Property art loads with the existing course scenes. Production startup transfer was 1,295,423 Brotli bytes against the unchanged 1,310,720-byte limit.

## Native planting and course buildings · 18 December 2026

Compare against `40a408df`. The clearest difference appears on an untouched Links course. In the earlier build a band of enlarged grass marks sat on dark green discs behind the trees. The game also used the same rounded silhouette for every bush on Low. On Desert, the round discs showed through the sand-coloured landscape and planting pots still held clipped topiary.

* **Links** uses wind-shaped pines and hawthorn, gorse, heather, salt shrubs, fescue, dune grass and marram. An exposed stand has different crown heights, with low plants beneath it. Small tips add colour to heather, gorse and hawthorn outside winter and drought.
* **Desert** uses distinct mesquite, palo verde, palm, saguaro, agave, creosote, barrel cactus, prickly pear and dry grass silhouettes. Looser gravel and sparse ground cover surround plants. Yucca and straw-coloured grasses edge buildings and approaches.
* **Ground and movement** use the same projected root for trunks, shadows and tree inspection. Ground texture follows slope and is shared between nearby plants. Removing the last plant clears it. It yields to maintained surfaces, buildings, paths, driveways, walks and decorations. Wind still uses the existing animation settings. These changes do not add obstacles, change the lie or alter care prices.
* **Low graphics** uses 26 individual pixel silhouettes drawn on demand, including the nine Parkland forms. The optional natural atlas stays unloaded on Low. The [bed and planter guide](flower-bed-art.md) describes seasonal colour, flowering and drought. The Nature menu, placement preview and installed plants share the new planter and bed art.
* **Buildings** now sort grouped homes, condos and cottages individually so a walker can pass between them. Shadows stay at ground level. The shared path follows the gap between rows and entrances have their own steps. Rooflines, shaded porches and planted edges distinguish the sites. A test found an overhanging plot border. The final version moves the roots inward and checks all three themes in four rotations.

### Repeat the visual review

The local gallery `CourseCraft-foliage.html` has 147 before-and-after pairs. Each theme includes two views from a new sandbox course with seed 424242, identical controlled stands, an ordered planting row, every wild and catalogue plant at High and Low, and 13 property views. The generated views use the densest interior stand. The isolated plots use matching seeds, positions, grades and camera settings. Existing Parkland High views serve as a control. The gallery uses the browser renderer and loads offline.

For motion, `Foliage-at-1x.mp4` shows consecutive Links and Desert comparisons at 25 fps. Both sides use disposable copies of the same 18-hole study course, with 29 extra plants around the entrance and a seeded departure. The time marker is the switch to 1×. Measure gameplay separately with recording off. At 1360 × 840, High detail, zoom 1.20 and 28 to 40 golfers, about 15 seconds per theme gave the following results.

| Theme | Mean FPS | 95th percentile interval | Longest interval |
| --- | ---: | ---: | ---: |
| Links | 60.05 | 20.0 ms | 36.5 ms |
| Desert | 60.02 | 18.9 ms | 36.9 ms |
| Parkland | 60.01 | 18.6 ms | 35.7 ms |

No interval exceeded 50 ms in those samples. These short runs measure steady play around the entrance. They do not establish worst-case performance while bulk editing. Named imported trees and shrubs still use local equivalents when their own frames are absent. The shared lighting and artwork retain some repetition in very dense stands. A future terrain pass should examine the broad exposed rough and angular grade transitions beyond these planted areas.

## Rough, slopes and imported species · 18 December 2026

Compare against `eb3d95a4`. The local gallery `CourseCraft-terrain.html` contains 39 matched views. Start with **Desert → Hillside**. The bright staircase across the bunker came from a missing strip of the unowned-land tint. The darker steps elsewhere were double coverage. Independently raised diamonds left gaps or overlapped. The overlay now shares projected corners across each pair of cells, including the selected parcel and survey strokes. Ownership, tint strengths, playable elevations and collision are unchanged.

* For wild terrain, create sandbox courses with seed 424242. Center the view on Desert (184.5, 93.5), Links (83.5, 105.5) and Parkland (29.5, 71.5). Check at 1.27× and 0.72× zoom. The gallery also shows an artificial hill with deep rough, rough, striped fairway, a bunker and water. Parkland is the grass reference.
* In Medium and High with standard colors and patterns off, Links has wind-bent stems and more exposed seed heads. Desert has shorter straw and olive fans with open ground between clumps. One textured mesh covers both cuts. Roots come from the actual grass cells, so a path's backing does not get seeded. Low retains its cheaper terrain material. All tiers get the parcel fix. Check all four bearings for clipped tips and seams.
* In Design, compare an imported oak and white pine on Desert. Previously both could appear as saguaros. Named imported trees, shrubs and specimen ornaments now use the illustrated species in the palette, placement ghost and planted view. The import plots are controlled arrangements of all non-native catalogue choices. They include beds and planters for context. Generic trees with no saved species still use the local selection rules. No migration, pricing or horticultural rules changed.
* `Terrain-at-1x.mp4` compares the same 18-hole Stone Meadows study save at the entrance, first Links then Desert. It uses separate 25 fps recordings aligned to the switch to 1×. The Pixi ticker averaged 59.55 fps and 60.02 fps on the revised build over roughly 13 seconds each. Peak gaps were 44.8 and 39.0 ms. These are short playback checks with capture running. See [live edit measurements](LIVE_EDIT_PERFORMANCE.md) for the slower cases.

## Cars and walkers at 1× · 19 December 2026

In `Terrain-at-1x.mp4` around 3.3 s a party appears beside the Links tee while the incoming car is still maneuvering. The two systems used the same operating clock with very different distances per second. Walking consumed 0.15 game minutes per tile, or 18.67 tiles per second at 2.8 game minutes per second. Even a car on an open road was limited to 2.1 tiles per second. Slowing the foot animation alone left the golfer sliding.

The comparison uses the Relaxed profile. Its 1× operating clock now advances 0.35 game minutes per second. A 14-hour day takes 40 real minutes without interruptions, up from five. The 2× and 4× settings give 20 and 10 minutes respectively. Focused shots, pauses, time skips and end-of-day processing can change elapsed wall time. The Classic clock and parking speeds stay as they were. The change preserves the game-minute schedule, segment durations, fee rules, scoring, daylight and save format. It reduces the pace of income per real minute in Relaxed play.

| Travel on level ground | Relaxed 1× tiles per second | Relative to a walker |
| --- | ---: | ---: |
| Ordinary walk | 2.33 | 1.0 |
| Approach road | 5.13 | 2.2 |
| Aisle before braking | 2.80 | 1.2 |
| Parking turn, rear axle | 1.05 | 0.45 |

These are animation targets in course coordinates. The sprite center travels a little farther than the rear axle through a turn. A bend, a slope, the camera bearing, a queue or a short walk can also change the apparent speed. Vehicles brake on the drive and again before steering. Backing out includes the existing 0.45-second gear change.

The operating day still advances in fixed 0.05-minute steps. Between steps a temporary golfer view samples the unconsumed time on the same clock as parking. It can follow adjacent segments around a walk corner. Only a real simulation step can commit purchases, strikes or scores. Waiting parties remain held. A paused save restores the fractional position. Focused shots retain their separate playback timing.

### Reproduce the two clips

Use disposable copies of the Stone Meadows 18-hole departure at minute 92.05 with 28 golfers, High graphics, Design mode and camera (113.8, 71.5) at 1.04 zoom. Both MP4s are 25 fps. Frame measurements use the Pixi ticker.

* `Cars-and-walkers-1x.mp4` starts both Links copies at 1×. Compare `235d8568` on the left with the revised branch on the right. Both run for the same real time. The illustrative parking schedule has different lead times, so individual cars can occupy different stalls. The earlier and revised medians were 18.34 and 2.33 tiles per second across roughly 200 ms of continuous, on-foot movement per sample. The revised run averaged 60 fps with a 19.3 ms p95 and 29.2 ms peak frame interval.
* `Clubhouse-arrival-1x.mp4` starts 25.8 seconds into the revised Desert run from the same departure. Watch the incoming car on the right alongside the golfers on the left. The median road speed was 5.13 tiles per second and the turning car center measured 1.12. The sample grew to 32 golfers, averaged 60 fps and had an 18.8 ms p95 and 36.2 ms peak interval.

These checks cover short arrival and departure windows. The day lengths above are calculated from the configured rates. The clips do not time an entire day or an edit during a reroute.
