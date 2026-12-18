# Watch at 1× on a busy 18-hole course

The revised build sustained **60.0 FPS** while following Drew N. from a group of 28 into a field of 32. The first swing showed all ten poses. The same save on `123fbe77` showed eight poses and ran at 6.5 FPS after entry. The largest improvement came from removing a diagnostic copy of every planned shot from normal play.

## Paired measurements

Each cell with an arrow compares the same starting save before and after the changes. Entry covers the first second, including the interval spanning selection. The inspector time measures when the panel appeared in the DOM. Sustained play begins after that first second.

| Start at 1× | Longest entry gap | Inspector visible | Sustained FPS | Longest sustained gap |
| --- | ---: | ---: | ---: | ---: |
| Earlier small course, one golfer | 42.7 → 34.3 ms | 233 → 212 ms | 60.0 → 59.9 | 26.0 → 34.1 ms |
| 18 holes, eight golfers | 98.3 → 33.7 ms | 535 → 246 ms | 51.7 → 60.0 | 80.6 → 25.0 ms |
| 18 holes, 28 golfers | 299.9 → 31.2 ms | 1,670 → 148 ms | 6.5 → 60.0 | 327.6 → 24.7 ms |

Both shorter samples cover 8.5 seconds. The 28-golfer comparison covers 12 seconds. The first two used the Watch group button. The busy save was past the invitation, so the harness invoked the golfer selection and Follow camera actions together with 1× speed. The busy result measures that transition separately from the button.

## What changed across runs

1. Compute the detached shot report only when the text reader asks for it. Select an existing golfer, set speed and follow in the same click. Warm the inspector on invitation and defer its secondary difficulty label. The first 12-second retry reached 60.0 FPS after entry.
2. Extend the test through the next tee time. A foursome arriving around 15 seconds into the run froze the first revision for **1,566.3 ms** while it planned four entire rounds. Prepare the next public group in a worker and return one round at a time. Keep fees, carts, turn order and the clock in the live admission step.
3. Skip redundant visibility writes when a camera move leaves the ground cover tier unchanged. Walkers keep their existing routes without computing cart geometry. The 29-second verification reached 32 golfers at game minute 112.55. The worker supplied all four arrivals at 15.41 seconds. Across the 28 seconds after entry, the 95th percentile was 21.9 ms, the maximum was **40.7 ms** and there were no gaps over 50 ms.
4. Test the empty morning separately. An immediate click could reach the first tee before the worker finished. The opening next-event advance now keeps the existing cancel control available while it waits for that group. The wait is bounded at 2.5 seconds and cannot delay an active round.
5. Share the clearance calculation for golfers on the same opening walk. The cache checks the exact route, party width and course collections, and excludes cart steering. On an immediate click the original synchronous fallback blocked a frame for 1,295.5 ms. Waiting for the worker reduced the longest interval to 52.2 ms, then sharing the walk reduced it to 46.7 ms. No interval exceeded 50 ms in the last 8.5-second cold test. The inspector still took 1.33 seconds to appear while the first group was prepared. With the course already loaded the panel appeared in 128 ms and the largest entry gap was 42.6 ms.

## Golfer motion and replay

The baseline skipped two early backswing poses. On the revised first swing, the renderer visited atlas columns 0, 1, 2, 3, 4, 5, 6, 8, 9 and 7 in order, ending on the finish. The 29-second run recorded 101 frame changes for the followed golfer, changes from 14 golfers in view, and 757 distinct visible airborne position samples across his shots. The camera only shows part of the course. No animation rates, shot durations or sprites were changed.

A separate replay advanced both versions 250 fixed steps from the same save. The prepared path supplied four golfers. The serialized live state and walking cache matched by SHA-256. Both admitted golfer IDs 29–32 at minute 104.05, with planned scores of 91, 83, 87 and 81, a cash increase of 244 and total green fees of 1,952. Tests also exercise stale bookings, course replacement, cancellations, worker failures and walking metadata.

## Scope and reproduction

The stress fixture has 18 valid holes on a 220 × 140 Stone Meadows layout with 303 obstacles. Forty scheduled public golfers start in foursomes every 12 simulated minutes from minute 20. The tee sheet is synthetic. Round planning, scoring, movement, payments and clock advancement use the game simulation.

The local evidence package includes the paired movie, timing traces, saves and harness. Use its REPLAY.md for commands. Measurements use the Pixi ticker in local Chromium with a 1360 × 840 viewport, high graphics and 1.45× camera zoom. Recording was off for timings. The separate 25 FPS movie illustrates the relative pace of the walk, swing, flight and next arrival. These samples measure one machine and camera path. They do not establish a minimum frame rate across devices.

Planning is opportunistic for grouped public arrivals on courses with at least nine hole slots. A stale, late, unavailable or timed-out worker falls back to the normal calculation, which can still cause a long frame. Tournament planning stays on the original path. A manual text report can still be expensive. Neither the worker nor its speculative results are saved.
