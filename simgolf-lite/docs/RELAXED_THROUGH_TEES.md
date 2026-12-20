# Watch the group ahead before the drive

[Previous pass](RELAXED_LAST_TEE.md) · [Matched days and operating choices](relaxed-through-tees.json)

Follow Alex J. on hole 15. The queue now appears on the tee, with a button to watch the group ahead. Chris M. finishes putting on 14. Alex waits before swinging. At the turn, the inspector shows a paid snack purchase in place of an earlier missed drink.

## Replay and scope

`codex/watch-detail-1218` from `6cb0f03b`, tee clearance in `b9161ae7`. Keep the prior closing tee, live queue, watched shot and arrival work. The new helper replaces lastTee.ts. Coordinate simulation.ts and the live hook at integration. No dependency on other branches. Only public Relaxed rounds of 18 use the new timing rule, on holes 2–17. The inspector uses recorded snack transactions in any profile. Movement, playback, day length, prices, the first tee, latest start and save versions are unchanged.

Local evidence on zk-mini

```
/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through
```

* `through.mp4` compares the same imported `../alex.coursecraft` on both sides. Day one 15:29, open Live overview, select Alex J. (#34), play 1×. Watch at 00:13–00:22 and 00:45–00:54. The fairway camera used to follow a shot before the wait. It now stays at the tee until release. `watch/` follows the other group and returns to Alex after the all-clear.
* `service.mp4` uses `../dana.coursecraft` at 08:57. Follow Dana E. (#1) from nine to ten. Compare the inspector at 00:13 and 00:25. The early missed opportunity on hole five still exists in the cart history. A later purchase now occupies the service line until a newer stop takes precedence.
* Parkland wooded Challenge, seed 995463 unless specified. Relaxed experience, Friendly economic pressure, club-v1 prices, save 31 and live 6. Apple silicon Chromium, Vite e2e, 1360 × 840, default camera then Follow, normal shots, optional aids off. Automated ordinary controls for new clubs and imported play. The imported situations were staged with 0.05 game-minute steps. Simulations and actual browser time are separate.
* Original SimGolf `/private/tmp/sg-guest-1217/field.mkv` at 03:44–03:56 shows activity continuing around the green with local comments. It supports keeping partners moving during a wait. No exact release or sales rule can be inferred. Keep CourseCraft's named handoff and its explicit purchase amount.

## What changed the decision

1. All 37 close samples in the existing 610-start comparison were drives. Fourteen came on seven, eight on 15. This suggested a shared tee rule. The ordinary opening still allowed a service choice immediately.
2. Reusing the full closing-hole release everywhere removed the close samples in the first two routings but brought Sam's party to a longer queue. Its stop on 18 grew from 5.95 to 18.30 game minutes. Rejected. Using the number of remaining strokes or the projected time to the next drive's rest also had longer peaks on Alex's layout.
3. For an occupied lane, preserve the shared tee order until the last partner can leave the preceding hole. For an assembled party on an intermediate hole, overlap only the last scheduled game minute of the preceding group, with the same 35-yard lane margin. This minute is a design choice. The final hole keeps the previous release. Missing shot data falls back to ordinary spacing.
4. The actual old save and new starts give different timelines. On the imported day Alex's drive moved from minute 572.90 to 584.40 and the closest retained sample from 5.43 to 201.17 yards. Chris M. crossed onto 15 at 574.15 in both. Alex's party waited 11.20 → 10.20 on 15, 7.65 → 5.30 on 17 and 7.85 → 8.85 on 18. A serialization round trip at 573.50 reproduced the trace through minute 698. The visible queue began 21.16 → 16.42 wall seconds after Follow and lasted 31.84 → 29.12 seconds, sampled about every third of a second.
5. The held-out 8/9 exchange and guest draw 995451 added 191 starts and 16 previously close shots. Both passed the proximity screen. Some time moved to 18. The 11/12 exchange is the clearest counterexample to a faster finish from 15.
6. Dana's wallet showed the charge, but the inspector still described a missed drink. Use the most recent actual snack sale for this golfer, including the payment time. Avoid showing a planned visit, another golfer's payment or the first sale for the entire building. This is presentation only.

## Matched simulations

| Route | Finishes | Within 20 yd | Mean queue | Added setup | Change from 15 | Change from 18 | Longest hold |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| standard | 140/140 | 13 → 0 | 13.05 → 12.16 | 66.25 | -16.15 | +19.15 | 15.7 → 14.7 |
| swap 7/8 | 140/140 | 9 → 0 | 12.40 → 11.76 | 56.45 | -19.30 | +29.30 | 15.7 → 14.85 |
| swap 11/12 | 140/140 | 10 → 0 | 13.29 → 12.59 | 38.45 | +40.55 | +12.50 | 15.7 → 14.7 |
| swap 6/7 | 140/140 | 4 → 0 | 11.49 → 10.72 | 23.50 | -11.30 | +7.40 | 15.7 → 14.7 |
| 995460 guest draw | 50/50 | 1 → 0 | 12.28 → 11.76 | 10.40 | +6.55 | -0.25 | 15.2 → 15.4 |
| swap 8/9 | 140/140 | 10 → 0 | 12.93 → 12.34 | 33.15 | -5.05 | +23.50 | 16.05 → 16.15 |
| 995451 guest draw | 51/51 | 6 → 0 | 24.51 → 23.70 | 23.85 | +7.75 | +4.40 | 18.5 → 18.3 |

The first five rows repeat the previous 610 starts. The new cases are the last two rows. Each route uses three days and each guest draw uses one. The ledger reuses the baseline for the first five rows from the accepted closing-tee run. The two additional baseline runs used that same logic. The use of identical parties and draws makes this a paired comparison, not 801 independent players. Local scripts are `probe.ts`, `measure.py`, `matrix.sh`, `net.py` and `ledger.py`.

* All 801 starts finished on both builds, with the same booked parties, last start at minute 461, no compensation and identical net at each close. No flight was sampled in a blocked party. For 65,548 shots per build, the screen samples retained ball position and height against the preceding booked group on the same hole. Shots below 20 yards fell from 53 to zero, below 10 from five to zero. This is a proximity diagnostic, not a collision guarantee. Other holes, other parties and crossings between samples are outside it.
* Times are game minutes. Mean queue is per guest. Added setup counts the change in group duration less the change in recorded wait, weighted by party size. Recorded wait fell from 10,706.70 to 10,135.90 player-minutes. Added setup consumed 252.05 of the savings, leaving 318.75 fewer player-minutes from start to group finish. Of 236 groups, 94 finished earlier, 133 at the same time and nine later, at most 1.20 minutes.
* The last two change columns sum elapsed time from the first group member entering the indicated hole to group finish, weighted by party size, including any added setup. Positive means longer. Across all starts, 15 through finish took 3.05 more player-minutes and 18 took 96 more. Recorded queues on 18 rose from 461.85 to 560.15 player-minutes. Earlier holes explain the net saving. Keep the change for the close drives and overall time gain. It does not solve congestion on the final stretch.

## Spending and service

* The two new clubs on terrain seeds 995463 and 995458 started at $7,250. After tee (105,88) or (105,101) and pin (105,75), they held $7,240.44. North Ridge cost $1,000, then the stand at (100,83) cost $50, leaving $6,190.44 after reload. The two automated purchases took 7.87 and 7.44 wall seconds from script start. Neither required waiting for receipts.
* In a separate operating club the stand at (100,58) earned $315 from 35 sales in two days. After construction and upkeep the club had $4,903.65 versus $4,724.49 without service. Both finished 95/95. Day-two mean wait rose from 16.49 to 18.01. Dana E. started at game minute 20, paid at 180.85 and reached ten at 184.85. After Follow the $9 payment appeared at 13.08 wall seconds and ten at 24.46. The later Dana G. purchase at 263.15 showed 10:23 AM. Both correct receipts and balances survived reload. The presentation change is in `a8981e40`.
* The standard 18 projected 20.29 minutes to $4,500 before upkeep. The five-tile-wide nine took 12.29 and closed with $4,499.85 and 35/36 finishes. Service raised that to $4,574.06 and 36/36 but average wait went from 8.14 to 9.95. The 18's forecasts at game minute 210 exceeded settled profit by $4.83, $15.21 and $0 on the three days. These are projections at 21 game minutes per wall minute. A recurring 10–15 minute cadence remains unproven.
* Stress cases are separate. Fixed ten-minute spacing reached the balance threshold at projected minute 10 but finished 34/50 versus 33/50 before. It cost $416 in credits with a 255.55 game-minute hold. The 995462 draw finished 50/51 and credited $26. The 45-guest next-opening preview on the large save offered 13 automatic starts without solos or 18 fixed starts with five solos.

## Verification and limits

* At 1× Sam's imported closing tee still waited for Alex before driving. Jordan's 32-second replay on 13 ended at 563.80 from 553.00, with the hold before contact. Watching the group ahead returned to Alex J. (#34). Alex before/after averaged 60.02/60.02 fps over 3,724/3,736 intervals. The handoff and return averaged 59.96 over 4,215. The busy import averaged 59.91 over 844. All four p99 intervals were 16.8 ms, maximum 33.4 ms. These are browser animation intervals during follow, excluding menus and file operations.
* The 243,344,721-byte busy import opened with 42 on course. At 426.70 it restored 38 and $4,621.93. Camera and follow can reset. On the second snack sale, three other golfers had different displayed coordinates after reload. For rendering review, import `second.coursecraft`, follow Dana G., pause at 267.30, save and load. Compare IDs 7, 17 and 19 in `otherSale/checkpoint.json` and `otherSale/resumed.json`. Cash, time and count agreed. Cause unverified. No rendering changes.
* 271 tests in 27 files passed with one worker, including original pricing, resale and rebuy, Classic, short layouts, saved rounds, queue behavior and service receipts. Changed TypeScript lint, i18n and production build passed. Existing large bundle warnings remain. No independent human review, mobile or production performance measurements or wall-time multi-day run.

## Next experiment

Import `downstream.coursecraft` from the new 7/8 routing at day one 16:42. Follow Sam K. (#39) through the blocked start on 18, from 646.25 to 654.25. Compare against `../../sam.coursecraft` from the earlier run. The party now reaches the queue sooner. Its wait grew from 5.95 to 8.00 game minutes even though the group finished earlier. Test whether the delay comes from a player still in the drive lane, a departing walker, or a partner preparing the next shot. Seek a shorter actual finish from 15, measuring setup and waits together. Preserve all 801 finishes, the 461 cutoff, zero sampled close drives, uninterrupted flights and the paid snack receipt.
