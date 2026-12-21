# When the clock skips a queue

20 December 2026 · Operations · [Prior pass](RELAXED_QUEUE_WATCH.md) · [Day ledger](relaxed-split-groups.json)

Follow Jordan H. on 13. Once the drive lands you see the wait, with a button to watch Alex J. The old day skipped roughly 15 minutes while resolving one shot. No movement speed, day length, shot physics, shot playback, price or daylight setting changed.

## Replay

Branch `codex/watch-detail-1218` from `0ed7c18e`, including the local Riley follow controls, shared starts and live overview fixes. Preserve those commits at integration. The pace gate change is `be80814f`. The group scheduling change is `e9d0b0c3`. Check live simulation, the live hook, edit planner and group turns when combining comparison branches. No dependency on another branch's shot or rendering changes.

Local evidence on zk-mini

```
/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split
```

* `clock.mp4` compares the same day-one `worst.coursecraft` at 15:13. Import, open Live overview, choose Jordan H., press 1× and watch the time after the first drive on 13 at about 00:15. The inspector offers Alex on the right while the left jumps ahead. The captures start at minute 553.00. After 36 wall seconds plus the end capture, game time was 578.60 before and 563.50 after. The latter is consistent with 21 game minutes per wall minute and separate focused shot playback. The real queue still takes time.
* `nine.mp4` follows Pat T. from 13:46 on day one. `pair.coursecraft` and `latest.coursecraft` were staged at minute 466 from each build's matched day. Pat drives slightly later. The clearer difference in the ledger is Alex J. driving at 477.50 instead of 471.60, after Dana T.'s final stroke at 477.10. Pat still plays close to Dana. Prior saves keep their booked itineraries. New admissions and replanned rounds use the new tee order.
* Parkland wooded Challenge, terrain 995463, Relaxed, Friendly pressure, club-v1 prices, save 31, live 6. Local Chromium on Apple silicon, Vite e2e, 1360 × 840, standard camera then named Follow. All videos used automated ordinary controls with analysis off and normal shots. Saved cases were staged with the game simulation. No injected wait flags. The multi-day tests below used 0.05 game-minute steps and settled every day. They were not wall-time playthroughs.

## What changed the decision

1. In the original SimGolf `/private/tmp/sg-guest-1217/field.mkv` at 03:44–03:56, adjacent golfers move past the green and comments stay local. The view gives a sense of continuity. It does not expose an exact release distance. Keep CourseCraft's named follow and explicit way back from a queue.
2. Avery E. playing four while Morgan was still putting looked suspicious. On replay Avery's drive ended about 270 yards short of Morgan. Occupying one hole together is a poor test by itself. On seven, Morgan F. and Chris G. were much closer, and on nine two drives finished near Dana T. while Chris M. was still on eight.
3. In the measured standard three days, 27 shots stopped in flight when the last partner crossed onto a held hole. Jordan's flight was frozen from minute 555.60 to 571.15. Resolving the selected shot advances fixed steps until the segment changes, so following Jordan consumed the queue too. Delay the group hold until the flight completes, keeping partners on the same clock. A targeted playback regression consumed 39.75 game minutes before the fix and now lands within two, then charges the wait. The gate change applies to Relaxed public rounds, including shorter layouts.
4. Requiring everyone to leave the prior hole before the first address removed the measured close approaches. It increased standard mean waiting from 14.33 to 20.51 minutes and cost two finishes on Riley's layout. Reject it. Instead use idle gaps between drives to start the sequence later, preserving the earliest possible shared departure. Keep this scheduling change to Relaxed 18s after hole one. The scheduling change leaves Classic, tournaments, shorter schedules and existing in-progress itineraries intact.
5. Check physical separation independently of the straight-line screen. On the standard layout, the gate fix alone left 32 of 33 close approaches by that screen. Grouping the tee slots brought it down to 20. Recheck the actual retained ball path and the new routing below. This narrowed the claim to fewer close shots. No minimum distance is guaranteed.

## Three-day simulation results

Each row compares 140 paid starts with 140 finishes per build, zero abandonments, last start minute 461 and $8,740 in fees. The last column shows cash after three closes. Mean waiting is per starter in game minutes. Later waiting sums player-minutes on 16–18.

| Routing | Mean before → after | Later waiting | Longest hold after | Closing cash |
|---|---:|---:|---:|---:|
| Standard | 14.33 → 14.19 | 518.60 → 513.20 | 15.70 | $6,064.31 |
| Riley | 16.39 → 16.39 | 367.55 → 367.55 | 39.85 | $6,187.43 |
| Swap 10 and 12 | 14.76 → 14.64 | 347.30 → 334.55 | 27.10 | $6,064.31 |
| Reserved swap 7 and 8 | 13.43 → 13.25 | 504.75 → 491.65 | 15.70 | $6,064.31 |

Some waiting moved. On the standard course, 17 gained 12 player-minutes and 18 lost 17.4. On Riley's course, 15 gained 5.85. The longest stop is still about 114 projected wall seconds without shot playback.

The initial screen counted unique shots with another golfer within 20 yards of a straight line from start to rest at launch. It fell from 33 to 20, 9 to 4, 24 to 12 and 33 to 21 in table order. The follow-up sampled the retained ball position including height against the preceding group's ground positions on the same hole, once per simulation step. Count a shot once, using the closest sampled distance. The 20-yard threshold is diagnostic. Neither screen proves a collision or measures rendered body clearance.

| Matched sample | Shots held mid-flight | Sampled under 20 yd | Sampled under 10 yd |
|---|---:|---:|---:|
| Standard, 2,520 player-holes | 27 → 0 | 28 → 15 | 5 → 0 |
| Reserved, 2,520 player-holes | 25 → 0 | 27 → 15 | 11 → 2 |

## Operations and verification

* Through visible controls the opening on terrain seeds 995463 and 995458 went from $7,250 to $7,240.44 after the first hole, $6,240.44 after North Ridge and $6,190.44 after placing the $50 snack bar at (100,83). Both reloaded at that balance. The purchase took 7.58 and 7.03 wall seconds from script start. Neither required waiting for receipts. The wider nine reached $4,500 before upkeep after 12.29 projected minutes and the standard 18 after 20.29. A regular 10–15 minute upgrade cadence remains unproven. The standard close forecasts were high by $4.83, $15.21 and $0.
* In the separate operating-day simulation, Dana E. started at minute 20, paid $9 at the stand on (100,58) at 180.85 and reached ten at 184.85. Across two closes the stand earned $315 from 35 purchases, leaving $4,903.65 versus $4,724.49 including construction. Both finished 95/95. Day-two mean waiting rose from 17.82 to 19.59 game minutes with service. On the five-tile wide nine, without and with the stand, the club closed with $4,499.85 and $4,574.06, 35/36 and 36/36 finishes and 8.14 and 9.95 mean wait. On that nine with service the straight-line count rose from zero to two. The sampled path check found zero within 20 yards in both runs.
* The separate 995462 guest draw on 995463 land finished 50/51 in both builds, with one abandonment and a $26 credit. Import `jamie.coursecraft` at 15:36 on day one. Follow Jamie K. (#34) through the transition to 15. The party began at minute 303 and accrued 98.6 group wait minutes by the end of Pat W.'s round. That total includes time after Jamie left.
* Riley's named handoff and return worked on the earlier `minute641.coursecraft`. Save and reload after both Pace previews preserved economics and all exposed simulation fields except follow selection. The earlier 243,344,721-byte import with 42 on course also reloaded at minute 426.80 with 38 on course and $4,621.93. Automatic showed 13 starts, no solos for 45 golfers. Fixed ten showed 18 starts, five solos. Camera center and zoom still reset. Casey S. was moving again by 17:30 on 18.
* Browser animation frames during follow exclude file operations and menus. Jordan before and after averaged 59.97 and 59.99 fps across 2,173 and 2,168 intervals, with maximum 33.4 ms. The final Riley, Casey and busy-save samples were 59.98, 59.95 and 59.93 fps across 2,375, 1,245 and 845 intervals. All five p99 intervals were 16.8 ms. No production performance, independent human review, mobile or real-time three-day test.
* 256 tests in 26 files passed with one worker, including pricing, permit resale, rebuys, edit replanning, persisted rounds, forecasts and the watched shot regression. Changed TypeScript lint, i18n and production build passed. The large chunk warning remains.

## When the golfer leaves

`departure.mp4` uses the same save on both sides. Watch the news bar at 00:10. Jamie's inspector used to disappear with an unrelated record in the feed. A notice now reports 79 minutes of accumulated waiting and the $26 credit when Jamie leaves. The first attempt lasted about a second before Robin's course record displaced it. The revised ticker keeps this notice up for ten seconds and records subsequent events in order. The normal camera reset still takes the view back to the course when the selected golfer leaves.

The notice in `8759fc46` applies to the selected guest and the original guest while watching a group ahead. It uses the amount recorded by the live step and distinguishes credits, refunds, vouchers and free rounds. It creates no new charge. Like the rest of the ticker it can be hidden. Reloading does not issue another notice. `jamieCheck/` predates this notification, `jamieFinal/` is the short-lived prototype and `notice/` is the final replay. Simulation comparisons above were measured on the scheduling commit before this reporting-only change. In the final replay the ticker showed Jamie for 10.04 seconds before Robin’s record returned. The 1,517 frame intervals averaged 59.88 fps. After both tee previews and a reload, the game still had 25 on course at 583.65 and $5,011.93 in cash with no repeat charge.

## Next experiment

Import `sam.coursecraft` from the reserved layout at minute 645.05, 16:45 on day one. Choose Sam K. (#39) in Live overview at 1× and watch through the drive on 18. See `sam.mp4` around 00:15–00:23. Sam plays before Alex J. clears, then the inspector offers to watch Alex. The closest sample was 4.90 yards. The camera alone cannot establish that distance. Check the location of the group ahead against the intended landing area before offering the lead player the tee. Expect the hold before the drive, with the remaining players free to finish 17. Preserve the prior final-green release for Casey, 140/140 finishes, the latest start, no increase in total waiting on 16–18, Jordan's continuous clock and the return to Riley. Reserve a different short approach for review.
