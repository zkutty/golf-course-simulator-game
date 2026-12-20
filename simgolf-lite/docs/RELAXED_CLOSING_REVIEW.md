# Turn a stalled shot into a closing decision

[Prior tee and receipt work](RELAXED_THROUGH_TEES.md) · [Measured results](relaxed-closing-review.json)

Follow Sam K. on 18 and choose Watch Alex J. After Alex hits a rock and the ball stays put, the inspector offers **Review rock at close**. It works from the queue too. Set one reminder, return to Sam, then at closing choose whether to clear the rock for $1.70. Paying improved the next day's average wait by 0.63 game minutes per golfer. The current group still waits until the drive lane clears.

Local branch `codex/watch-detail-1218` from `91c630a9`, implementation `353f230d`. Keep the earlier tee and watch work on this branch. No dependency on other unmerged branches. Coordinate App.tsx, the live hook, inspector and catalog at integration. No push or external update.

## Replays

Local artifacts on zk-mini

```
/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through/release
```

- `review.mp4` compares baseline and candidate from the same staged save `../downstream.coursecraft`. Open Live overview, follow Sam K. (#39), start 1×, use Watch Alex J. (#34), then return when Sam is clear. Look around 00:24 for the new decision. Sides align at Follow. The candidate adds one click. Watch camera, Chromium 1360×840, Vite e2e, default shot presentation, optional analysis aids off. The video crops out the construction dock. Original recordings are in `watchBefore` and `paidFinal`.
- `closing.mp4` shows the full interface through the reminder, return, save, reload, Finish day, quote around 01:14 and confirmation. Follow runs at 1×. Finish day uses the existing explicit advance command. The original recording in `paidFinal` includes a second save, reload and Finish day. `paidCancel` uses the same initial save with the reminder staged, then cancels the quote. The two rendered game state exports at the quote were identical. These are automated browser runs, not a human playtest.
- `played.mp4` is a separate what-if. Left retains the rock. Right clears it **before opening day one**, with the same guest draw and 7/8 routing. Both begin at minute 642.05. At 00:31 Sam is driving on the right and still waiting on the left. Shot presentation holds the clock during watched flights. This staging illustrates the location's effect and does not represent the timing of a closing purchase.
- Original SimGolf `/private/tmp/sg-guest-1217/field.mkv`, 03:44–03:56, sampled in `reference.jpg`. Comments appear near active players as play continues around the green. I took that as a reason to explain a hold while watching. The clip establishes no clearance distance, maintenance system or price. CourseCraft keeps its named Watch and Back links and an optional priced review.

## Why this change

1. On the unedited 7/8 layout, Alex's second and third shots struck the rock at (115,2) at launch. Sam waited from 646.25 to 654.25. Alex was about four yards from the carry line. The lane really was occupied. Five golfers had 34 contacts within one yard of launch with this rock that day. The baseline inspector offered only a generic wait and a watch link. I kept the 35-yard margin.
2. The first browser experiment opened the normal editor immediately. Clearing while Alex played restarted unfinished holes through the existing geometry reconciliation path. Sam was still waiting at 16:59, past the control release at 16:54. Discarded. No changes to shots, turn order, walk speed, day length, fees or the editor's ordinary live edit policy.
3. The accepted prompt uses only the most recent completed flight on this hole with a retained obstacle at zero distance, unchanged physical rest and no relief. A future shot cannot trigger it. The quote is deferred until a public opening with no rounds started. A player may cancel or explicitly replace the single reminder. It survives reload. A removed, changed-type or unowned site is dropped. The dialog uses current terrain, protection, cash and ordinary removal costs. Nothing is charged automatically. Sites use the existing type and tile identity. A same-type replacement on the same tile is indistinguishable.
4. Both browser choices closed the first day at $3,384.64 with 50 complete and 8.935 game minutes of waiting per golfer. Confirming left $3,382.94 before new play. Saving and loading preserved both balances. The next 45 golfers yielded the following results from the change in the two cumulative pace reports, weighted by rounds. Zero incomplete rounds, credits, refunds and pickups in both runs. Reports do not separately count pre-start abandonment.

| Day two in the playable build | Cancel | Clear |
| --- | ---: | ---: |
| Mean wait, game minutes | 19.03 | 18.39 |
| Mean round duration, game minutes | 380.16 | 379.15 |
| Cash after upkeep | $4,724.49 | $4,722.79 |
| Total rounds over two days | 95/95 | 95/95 |

5. The gain is modest. No additional green fees. In the separate clean-start simulation the same routing gave 16.59 vs 15.50 on day two. That experiment changes the course before the first day and does not match the imported game's day-two history. Use the browser result for the actual maintenance decision.

## Challenge runs

Relaxed experience, Friendly pressure, club-v1 pricing, save schema 31, live snapshot 6. Terrain seed 995463, Parkland, challenge mode. Each simulation steps 0.05 game minutes. No clock changes. Std is the reference 18. Fresh exchanges 7/8, Reserve 11/12, Extra 6/7, Try 8/9. Draw and Seed change the guest draw to 995460 and 995451. New exchanges 10/12. Guest uses 995448. The latter two were held out for the obstacle decision.

- In the 17 matched unedited days, 801/801 finished across 236 parties, including 140/140 on the standard three days. Last start 461. No change in starts, holds, arrivals by hole, shot timestamps, transactions or finish times. 65,548 shots tracked. Zero sampled under 20 yards from the immediately preceding group on the same hole, including ball height, and zero blocked in flight. Sampling cannot certify continuous separation. The simulation bundle preceded the UI-only reminder revisions. The final tests include settlement and reload with and without the reminder.
- Separate pre-opening trials each way covered 470 starts across ten days. All finished, last start 461. On 7/8, queue time on 18 fell from 167.65 to 20.20 player-minutes over three days, with 235.70 fewer player-minutes from first party arrival on 15 to finish. Sam's group finished at 669.80 vs 680.15 on day one. The last group still finished 0.55 minutes later. The unseen 10/12 route dropped from 102.95 to 60.30 player-minutes on 18. The independent guest draw fell from 78.15 to 19.75. The worst counterexample was standard day three. Queue time on 18 rose from 6.20 to 11.20 and elapsed time from 15 rose by 7.40 player-minutes. New day three also added 3.50 waiting on 18. Clearing a particular rock cannot promise a faster round.
- The rough-side rock at (115,2) looks like a stump under Alex at this zoom. Check `flag.jpg` against the retained obstacle type. The farther object at (119,2) also records rock. The repeated zero-distance strokes and appearance warrant separate shot and art review. No changes to either here.

## Player choices and checks

- Fresh clubs through ordinary controls on 995463 and 995458 started at $7,250. Tee (105,88) or (105,101), pin (105,75), then $7,240.44. Buying North Ridge for $1,000 and placing the $50 stand at (100,83) left $6,190.44 after reload. The stand was bought at 7.54 and 7.10 wall seconds from browser script start. Both choices were affordable without waiting for revenue.
- In a separate operating 18, Dana E. started at minute 20. Replaying the turn from minute 177 at 1× showed the $9 receipt at 09:01 and hole ten 12.74 and 24.14 wall seconds after Follow. Spent rose from $65 to $74, wallet fell from $92 to $83. The receipt survived reload. Arrival to purchase uses the simulated history plus the turn replay, not a continuous 1× recording.
- Standard 18 with a stand at (100,58) earned $315 over two days. After purchase and upkeep cash was $4,903.65 vs $4,724.49. Both finished 95/95. Service raised day-two wait from 16.49 to 18.01. The five-tile-wide nine closed at $4,499.85 with 35/36, or $4,574.06 with service and 36/36. Mean wait rose from 8.14 to 9.95. Fixed ten-minute spacing on 18 finished 34/50 with $416 compensation vs automatic 50/50. The difficult 995462 guest draw still lost one of 51 and issued $26.
- At 21 game minutes per wall minute, projected time to $4,500 before upkeep was 20.29 minutes on the standard 18 and 12.29 on the wide nine. Longest standard gap between opening and receipts or successive receipts while collecting them was 2.05 projected minutes. This is not a forced wait to build. The 10–15 minute cadence remains unproved. Standard forecasts at minute 210 exceeded settled profit by $4.83, $15.21 and $0. No wall-time multi-day or human cadence test.
- The 243,344,721-byte import opened with 42 on course. Pause, save and reload restored 38 at 426.75 and $4,621.93. Follow and camera reset. Final paired watch runs averaged 60.00 fps over 3,596 and 3,593 animation intervals. The large import averaged 59.85 over 845. All three p99 intervals were 16.8 ms, maximum 33.4 ms. A pilot with a synchronous full state export at the flag hit 316.6 ms. The final run omitted the export at that instant. Browser frame timings exclude loading, overnight advance and file operations.
- 274 tests in 27 files with one worker passed, including original prices, resale and repurchase, Classic, queue and closing review persistence. Build and i18n passed. Three existing App hook warnings and large bundle warnings remain. No mobile, production, independent reviewer or human test.

## Next experiment — walk from 12 to 13

Import `riley.coursecraft` from the 10/12 exchange at 15:29 on day one. Follow Riley C. (#37) at 1× in Live overview. Watch the handoff from two groups ahead to Alex and Jordan. The panel says hole 13 while the camera stays on the 12th green. The blocked label lasted 68.81 wall seconds in the recording in `riley/` (5,413 frame intervals, 60.00 fps, p99 16.8 ms). The trace shows a 24.00 game-minute hold from 569.95 to 593.95 before a long transfer from (69,29) to (122,22).

Two offline variants were discarded. Releasing only during stationary pauses up ahead interrupted the walk twice. Distance from the tee alone also let the group start and stop because approaching players can still be far from the tee. On the new day-one routing that second trial cut the queue on 13 from 249.35 to 72.70 player-minutes but raised 18 from 21.20 to 32.00. Total waiting fell by only 43.45, with 41 stops instead of 36. On the 7/8 route total waiting was unchanged.

Test one continuous walk to a safe staging point based on whether the preceding party has already driven and left the tee. Keep the normal pre-contact gate. Expect less stationary time at the previous green and a shorter elapsed finish from 12 with no new pauses in transit. Test a different routing before keeping it. Preserve the closing review, 801/801 completions, last start at 461, uninterrupted shots and zero sampled close drives.
