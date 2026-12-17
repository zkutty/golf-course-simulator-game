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

## Remaining work

These edits can still miss several frames. Bench results are essentially unchanged. Sites that interfere with an upcoming shot, block a walk or eliminate an unpaid stop still use the full replanning path and can interrupt play. The figures above cover clear sites on one course. Test crowded courses and disruptive edits separately before extrapolating. Prioritize replanning only affected groups, then profile building mesh buffer uploads and rating work during repeated single edits. The clock, ball flight model, fees and construction rules are unchanged.
