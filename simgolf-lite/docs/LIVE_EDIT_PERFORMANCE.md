# Editing during live golf at 1×

Follow-up to [the grounds review](GROUNDS_REVIEW.md) and [ZK-1708](https://linear.app/zkutty/issue/ZK-1708). The comparison starts at local commit `6702e977`. It uses a disposable Stone Meadows save on this Mac in Chromium, High graphics, a 1360 × 840 viewport and a local development server. The numbers describe this course and machine.

## Editing during a watched 7-iron

The same first golfer starts each run. In Design, choose Watch first group at 1×. The ball launches at about minute 36.1. Place objects about 0.6 seconds into the flight and remove them 1.65 seconds later. The test sets cash to $500,000 and reputation to 100 to avoid progression and funding limits. All placements were accepted and the original counts returned after removal.

Each FPS figure is the mean number of Pixi ticks in the first second after dispatch across two independent page loads. The frame columns give the longest interval ending in that second across both runs, including the frame spanning the edit. A no-edit check on each version gave about 60 FPS with a peak of 26.1 ms or less. Tick timings measure the game update loop. Video recording and CPU profiling were off during these measurements.

| Edit | Place FPS before → after | Remove FPS before → after | Longest placement frame in ms | Longest removal frame in ms |
| --- | ---: | ---: | ---: | ---: |
| Bench | 58 → 58 | 59 → 59 | 54.2 → 48.9 | 51.3 → 53.7 |
| Oak | 25.5 → 55.5 | 38 → 56.5 | 570.6 → 98.5 | 379.3 → 96.0 |
| 20 oaks | 23 → 55 | 33 → 56 | 678.1 → 96.0 | 493.9 → 90.9 |
| Snack bar | 18.5 → 49.5 | 24.5 → 51.5 | 644.9 → 158.0 | 544.0 → 146.9 |
| 34 mixed objects | 18.5 → 48 | 24 → 50 | 639.8 → 189.6 | 542.9 → 153.7 |

The single sites are oak (105,84), bench (103,84) and snack bar (100,82). The grove covers x 99–103, y 78–81. The mixed stress test adds 12 benches at x 97–102, y 86–87 and snack bars at (99,83) and (107,82). Each burst dispatches the ordinary commands in one browser turn, then reverses their order for removal. This measures a concentrated edit with one React update. Repeated individual clicks can each incur a separate render.

The original tree, building, grove and mixed tests each showed three launches, one at the start and one after each edit. Every revised run produced one launch, an airborne phase, rollout and rest. Every rendered airborne position was distinct and visible. The no-edit run had 240 positions across 3.97 seconds. Tree and grove runs had 231–232 across about 3.98 seconds. Buildings and mixed runs had 227–228 across 4.06–4.16 seconds. The normal watch camera holds the simulation clock during a shot. Hitches still stretch the presentation.

## Ordinary play

A separate run for each scenario kept the camera on the plot and the clock advancing at 1×. Eight in-game minutes elapsed across each edit pair. The golfer played unattended. These one-off checks use the same commands, with no attempt to target the exact impact frame.

| Object | Place / remove FPS | Longest frame in ms, place / remove |
| --- | ---: | ---: |
| Oak | 56 / 57 | 83.8 / 83.1 |
| 20 oaks | 56 / 57 | 87.0 / 80.3 |
| Snack bar | 52 / 53 | 126.5 / 112.9 |
| Mixed group | 50 / 52 | 164.7 / 149.8 |

## Mouse controls and the arrival hitch

A Playwright pointer selected the oak in the Design dock and clicked the plot. A separate run used the Shops shortcut, clicked the ground and chose **Keep level site** for demolition. Both runs verified the object counts and dispatched actions through the real editor, with one golfer playing at 1×. Timing starts at the dispatched action so that time spent deciding in a dialog is excluded.

| Mouse action | Place / remove FPS | Longest frame in ms, place / remove |
| --- | ---: | ---: |
| Oak before the next group arrived | 56 / 57 | 78 / 75 |
| Snack bar before the next group arrived | 53 / 54 | 119.7 / 104.6 |
| Oak with two arrivals inside the removal window | 57 / 39 | 94 / 330.9 |
| Snack bar with two arrivals inside the removal window | 53 / 34 | 118.4 / 337.2 |

The later runs have two separate delays. The first removal frames took 73 and 106 ms. The longer pauses ended 625 and 648 ms after removal. A no-edit control recorded a single 327 ms frame spanning the same two-person arrival at simulation minute 46.05. Moving the mouse actions earlier moved the hitch outside the measurement window. It recurred about 1.8 seconds after removal. Treat the synchronous group arrival as a separate performance problem. Profile round construction before changing play speed, demand or tee spacing.

## What changed

1. Edits used to discard every active itinerary and the watched shot. The simulation now clears cached walking routes and checks the remaining shots, walks, deck crossings and unpaid stops before rebuilding a round. A ball already struck keeps its trajectory for unrelated edits. A new golfer sees the current course.
2. The editor reuses scores across furniture and level building changes, avoids redrawing unchanged minimap terrain, shares the camera and scene plans, and delays diagnostics until someone reads them. Tree grouping and root-bed rendering work on nearby cells.
3. Buildings still update their level pads. On a stable Parkland grid, the renderer reuses the previous turf and meadow mesh data and reprojects the changed area, including adjacent curved edges. Tests compare the resulting positions with a fresh build through placement and removal at all four rotations.

## 18 December follow-up on the 18-hole course

The previous build for this pass was `62f4a8ee`. The test restored the same Stone Meadows 18 snapshot with 28 golfers, seven foursomes, High graphics, 1.45× zoom and 1× play. The watched golfer was Drew N. on hole 4. The test applied an oak edit on another hole after 25 airborne samples, then removed it. It used the game action dispatcher. Timings below measure the largest Pixi tick interval around each edit, excluding mouse input and video recording. Each busy case is a single local run.

| Oak site and build | Golfers replanned on placement / removal | Placement / removal in ms | Watched shot |
| --- | ---: | ---: | --- |
| Off line at (91, 73), previous | 28 / 28 | 7,562 / 6,875 | Returned from shot two to shot one |
| Same site, revised | 0 / 0 | 91 / 88 | Continued through shot two into shot three |
| Near the route at (105, 73), revised | 4 / 0 | 1,427 / 85 | Stayed on shot two through both edits |

The original rectangular bounds included a distant corner of a diagonal shot. The revised check also measures distance across the shot, including its curve, deflections, roll and a two-tile margin. When an edit intersects an upcoming route, only the affected party restarts its current hole. At (105, 73), golfers 25–28 received new itineraries. Those new routes cleared the removal site. The other 24 retained their plans. Broad grading, pin changes and edits to the hole layout still require full reconciliation. Regression tests cover turn order, completed scores, save and reload, and the playback position of the unaffected golfer.

A separate 29-second Watch run without edits rose from 28 to 32 golfers. Entry averaged 60.0 FPS with a 26.1 ms longest frame. Subsequent play averaged 60.0 FPS, p95 20.9 ms, maximum 38.0 ms. All ten swing poses appeared and all 757 visible airborne positions were distinct. The separate video runs illustrate play. The unrecorded runs supply the timing data.

### Repeated clear-site edits during a watched 7-iron

Two fresh loads per build, same three sites and dispatch protocol as above. Each cell reports the range of the two longest frame intervals in milliseconds, rounded. These small samples show variability, especially on placement.

| Edit | Placement before | Placement revised | Removal before | Removal revised |
| --- | ---: | ---: | ---: | ---: |
| Oak | 83–98 | 76–88 | 82–84 | 76–78 |
| Snack bar | 137–146 | 143–156 | 120–123 | 113–117 |
| 34 mixed objects | 158–165 | 157–183 | 145–150 | 125–138 |

All six revised runs restored the original object counts. The ball remained visible with a distinct position at every airborne sample. Removal times improved in these trials. Building and mixed placement still hitch and showed no consistent gain. The final refinement to the shot bounds was checked separately on the 18-hole fixture.

The compact editor now reads par and practice eligibility from the overview. Opening the details panel still solves the selected hole. Eligible rating projections check each shared grid descriptor once in the synchronous scoring call. The renderer keeps large unchanged ground buffers through teardown, updates graded positions and rejects retained selection views. Hazard backing stays on its original grid. A comparison of 84 heightfields across three biomes produced identical vertex bytes. Screenshot crops after removing an oak from rough and fairway and a snack bar from rough matched their originals exactly, including after panning away and switching Medium → High.

## Rerouting a foursome during another golfer’s shot

The next comparison starts at `a1e2de97`. Repeat the Stone Meadows 18 test above at (105, 73) on hole 1. Start timing when the oak is dispatched during Drew’s second shot on hole 4. The longest interval includes the frame spanning dispatch, even when it takes over a second. The last column measures when all four new itineraries became visible to a browser poll. Video capture was off for these measurements.

| Run | Longest placement frame | Pixi ticks in the first second | Four routes ready |
| --- | ---: | ---: | ---: |
| Previous build | 1,396 ms | 0 | 1,415 ms |
| Background planning, first load | 122 ms | 50 | 1,278 ms |
| Background planning, repeat | 89 ms | 55 | 1,047 ms |

Both revised runs replaced golfers 25–28 together. The other 24 retained their itineraries. The watched shot kept moving through the edit in a separate side-by-side recording. In a third run, removing the oak about 175 ms after dispatch cancelled the work. The original object count returned, no itinerary changed and the simulation’s edit counter stayed at zero.

In a separate 29-second 1× Watch run, the population grew from 28 to 32. The opening second averaged 51.7 FPS and peaked at 35.1 ms. Subsequent play averaged 59.5 FPS with a 26.1 ms p95 and 41.0 ms maximum. All ten swing poses appeared. The 758 visible airborne samples had distinct positions within their respective shots. These are local samples. Entry and edit frames still vary with machine load.

### What changed during planning

On courses with at least nine holes, ordinary object edits can send just the affected players to a worker. The simulation holds its clock until the whole group is ready. An unaffected watched shot can continue to rest during that wait. Outside Watch, golfers can still pause. A new edit cancels the job and checks the full change since the last accepted plan. Saves and training settle pending work synchronously, so either can still hitch. Tournament rounds, smaller courses, worker failures and timeouts retain synchronous planning.

The worker shares walking routes between players and returns the original walk timing metadata. Installation preserves group order, scored holes, receipts and wallets. A replacement strategic itinerary discards purchase indexes from its old segments. Round planning also reuses a validated, immutable copy of the penalty map. Comparing all four serialized replacement plans before and after map reuse gave identical SHA-256 hashes. Loaded or mutable maps still go through validation.

### Buildings and larger edits

The renderer now updates nearby relief vertices and retains matching terrain buffers. The editor skips hidden route scoring while watching. In the earlier 7-iron test, the previous build measured 119 / 99 ms for snack bar placement / removal and 137 / 113 ms for the 34-object group. Two fresh loads of the revised build measured 121–154 / 102–120 ms for the snack bar and 150–189 / 112–152 ms for the group. These tests show no consistent improvement in total frame time. Ground crops after removal, a camera round trip and a graphics quality switch still matched the originals pixel for pixel for a snack bar on rough and an oak on both rough and fairway.

The next profiling target is the full building redraw, including the time between dispatch and the first visible frame. Test with and without an active watched shot. Keep the time to publish new routes separate from the longest frame. This pass leaves shot speed, fees and construction rules unchanged.

## Links and Desert on the busy 18 · 18 December 2026

Compared with `eb3d95a4` in local Chromium. Restore Stone Meadows at the same departure with 28 active golfers and the themed planting around the entrance. Use Design, High graphics, 1× speed and a fixed camera at (128, 105), zoom 1.28. Plant a tree at (126, 107), place a snack bar at (126, 108), plant a block of 24 trees and bushes from (124, 108), then place 24 plants from (123, 101) with the snack bar. Remove each set before the next one. The burst of actions for a set runs in one browser task. Check the object counts and wait for actual game time to advance between trials. Both runs ended with 36 golfers. Video recording was off.

Each pair below gives **placement / removal**. Peak Pixi intervals include the frame spanning dispatch and the next 1.2 seconds. Frame rates cover the same windows. These are single observations under local load.

| Theme and action | Earlier peak ms | Revised peak ms | Revised mean fps |
| --- | ---: | ---: | ---: |
| Links tree | 416 / 398 | 167 / 150 | 51.8 / 53.0 |
| Links snack bar | 480 / 448 | 304 / 240 | 40.7 / 45.4 |
| Links 24 plants | 399 / 393 | 127 / 133 | 54.6 / 54.0 |
| Links mixed 25 | 510 / 521 | 271 / 275 | 42.2 / 42.5 |
| Desert tree | 411 / 412 | 187 / 151 | 49.8 / 52.8 |
| Desert snack bar | 540 / 525 | 304 / 252 | 39.3 / 44.5 |
| Desert 24 plants | 430 / 399 | 137 / 119 | 53.5 / 54.1 |
| Desert mixed 25 | 476 / 472 | 217 / 233 | 46.4 / 45.5 |

A separate CPU profile attributed roughly 310–330 ms per Links edit to habitat composition. The earlier implementation flood-filled each patch again for every possible anchor. The revised planner visits each patch once, looks up eligible species per role and cut, and stops planning after the display cap. Every grove still competes for the nearest eligible tile. Regression cases compare the full placement sequence against the earlier output on both themes at Medium and High.

### When the clock stops

The 1× indicator can stay lit while the game waits for replacement routes. For each edit we separately recorded the operating minute, edit worker state, completed planning epochs and golfer sprite changes. A worker job now shares identical ordered course views and prepared penalty rules for a single tee and pin setup. An isolated 28-player replay produced identical serialized plans and 1,369 walking cache entries before and after. Player histories, wallets, arrival rules and save formats are unchanged.

For edits requiring replacements, first clock progress took 2.61–4.02 s before and 2.94–3.84 s after. Links was slower on several trials. This remains a visible pause. Repeating the sequence on Links every 1.4 s superseded six planning jobs and held the clock continuously for 10.05 s, previously 10.88 s. The revised jobs finished 13–16 players before cancellation, previously 5–8. Only the final complete group of plans took effect. Beyond the initial measurement window a simulation tick also stalled for 528 ms on Links and 411 ms on Desert during mixed placement.

For a location check, repeat the sequence on Links 40 tiles west and 35 north. Tree and 24-plant edits here caused zero planning waits on either build. All placement and removal counts matched. The snack bar and mixed set could still intersect planned walks, so distance from a tee alone cannot determine which edits are safe to skip.

The next performance work should isolate the late simulation tick, reuse unaffected route work across rapid edits, and reduce the cost of building redraws. Keep stale geometry, partial parties, duplicated fees and replayed strokes out of the live state. Include a rapid sequence, a save during planning, and a watched shot in the next acceptance run.
