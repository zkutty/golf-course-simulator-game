# A continuous walk to the next tee

[Closing review checkpoint](RELAXED_CLOSING_REVIEW.md) · [Matched measurements](relaxed-tee-transfer.json)

Riley starts walking about 11 seconds sooner at 1×. The trio walks to the tee without another queue stop. Riley still finishes at the same time. The party behind finishes four game minutes sooner. Keep this narrow improvement for the worst hold and the six earlier finishes across three days. There is no evidence of a general throughput gain.

Local branch `codex/watch-detail-1218`, baseline `81444305`, implementation `94bcfe10`. Keep the earlier operations commits on this branch. No new dependency on another chat. The only persistent addition is an optional tee index on the party. Older saves can omit it. A save already mid-queue after the first drive ahead can miss this earlier walk once.

## Replay

Local evidence root on zk-mini (outside Git)

`/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through/release/staging`

- Play `staging.mp4` at 1×, especially 01:01–01:14. Both views start at Follow. At 01:07 both clocks show 3:51 PM. On the left Riley stands behind the flag and on the right the walk is already underway. The labels use game minutes. The full browser originals, HUD samples and frame intervals are in `before/` and `after/`. The export is 25 fps.
- Load `../riley.coursecraft` at 15:29 on day one. Open Live overview, follow Riley C. (#37), then choose 1×. Local Chromium, 1360×840, test build through ordinary controls, analysis overlays off. This is a staged save. Stone Meadows, Parkland challenge, terrain seed 995463, holes 10 and 12 exchanged. Relaxed profile, Friendly pressure, club-v1 price book, save schema 31 and live version 6.
- The SimGolf study `/private/tmp/sg-guest-1217/field.mkv` at 03:44–03:56 shows comments and nearby play continuing around the green. It does not reveal queue timing or a clearance formula. Keep CourseCraft’s Watch ahead and return controls. Even the shorter wait leaves almost a minute looking at the flag.
- `intent.md` records the prediction and rejection criteria before editing. `probe.ts`, `measure.py`, `retest.sh`, `outcome.py`, `play.cjs` and `final.cjs` retain the local runs. From simgolf-lite, export C as the evidence root and use retest.sh for the simulations. Run the browser scripts from that evidence root using new output directory names. The browser captures used the local test server on port 53829. Baseline engine outputs in the parent directory predate the UI-only closing review. The matched browser baseline and the replay from minute 569 were rechecked for this pass.

## What changed the decision

1. Fresh building and the snack receipt still worked. Focus on the 24-minute stop between 12 and 13, then check where the waiting went. No reason to change prices, clock, walking speeds, shot behavior or rendering here.
2. In simulations, releasing every transfer saved 176.15 player-minutes on 13 on day one but added 10.80 on 18 and 11.80 elapsed from 12 to finish. A long-walk threshold added 9.60 and 9.00 on 18 on days one and two. Requiring just one remaining drive ahead still added 8.85 on day two. Reject those variants.
3. Use the early walk only for assembled groups already queued before anyone ahead has teed off, on through holes in non-tournament Relaxed 18-hole play. Require completed strokes ahead, clearance beyond 35 yards from the tee and enough time to leave the hole before the first walker arrives. Only contiguous walking counts toward that time. Keep the ordinary drive clearance check for contact. A synthetic two-leg test caught a one-tick stop at the end. Checking the time to contact fixed the last step while preserving the safety gate.
4. The waiting message lasted 68.54 vs 57.33 wall seconds in one matched pair, sampled about every 330 ms. The simulated hold began at 569.95 and ended at 593.95 vs 589.95. Sam, Quinn and Riley reached the tee at 594.90, 596.00 and 598.30. Riley drove at 599.30. No second stop after release. Two partners had already walked partway before Riley finished 12. The change does not prevent that initial regrouping stop.
5. Day one, Riley’s wait on 17 rose from 2.50 to 6.50 game minutes. Both finishes were at 697.55. Day three, Dana H. picked up 1.10 minutes on 15 and another 4.75 on 17. The following groups led by Robin N. and Jamie C. finished 4.00 and 5.55 minutes sooner respectively. No one finished later. Keep testing downstream, including 15 and 17.

## Matched simulation

All times in game minutes. Per-player percentiles weight each party by its size. Holds count individual party stops. Elapsed from 12 uses each party’s first arrival at 12 through its finish, weighted by party size.

| 10/12 exchange, three days | Before | After |
| --- | ---: | ---: |
| Rounds completed | 140/140 | 140/140 |
| Mean wait per golfer | 13.130 | 12.925 |
| Median / p90 / p95 wait | 0 / 46.60 / 85.45 | 0 / 46.60 / 85.45 |
| Holds / p90 / longest | 129 / 12.45 / 24.00 | 129 / 12.25 / 20.00 |
| Player-minutes waiting on 13 | 615.80 | 557.60 |
| On 17 | 163.45 | 189.70 |
| On 18 | 102.95 | 102.95 |
| All waits | 1,838.15 | 1,809.50 |
| Elapsed from 12 | 21,076.25 | 21,047.60 |
| Day-three closing cash | $6,064.31 | $6,064.31 |

The control set was unchanged over 17 days, 801/801 finished. This covers standard and exchanges 7/8, 11/12, 6/7 and 8/9 for three days each, plus one day each on independent draws 995460 and 995451. The reserved 10/11 exchange (three days) and guest draw 995441 (one day) also stayed unchanged, 191/191. The holdout supports non-regression only.

Together with the 10/12 exchange, each build completed 1,132/1,132 rounds in 334 groups across 24 days. Last start minute 461. Zero abandonments, pickups or compensation. Tee sheets, starts, transactions and every recorded 18th-hole hold matched. On the candidate, 92,592 shot starts, 1,421 flights with a same-hole preceding party sampled, 36.34 yards minimum across those observations, zero under 20 and zero flights blocked. The 0.05 game-minute samples include ball height. They cannot establish continuous separation, safety between crossing holes or persistence of the walk through live course edits.

## Other player decisions

- Ordinary new games on 995463 and 995458, Relaxed and Friendly. Build tee (105,88) or (105,101) to pin (105,75). Cash fell from $7,250 to $7,240.44. Buy North Ridge for $1,000 and place a $50 snack bar at (100,83). Both retained $6,190.44 on reload. The stand was built at 7.68 and 7.75 wall seconds from script start. Neither purchase required waiting for receipts. Buying land alone does not establish the return on another hole.
- Separate operating 18 with a stand at (100,58). Dana E. started at minute 20, spent $9 at 180.85 and continued to 10. Replaying from 177 showed the receipt and next hole 12.79 and 24.22 wall seconds after Follow. The wallet fell from $92 to $83. The earlier arrival is simulated. No continuous arrival-to-turn capture.
- Standard 18 over two days with service vs without, $315 in sales, $4,903.65 vs $4,724.49 after purchase and upkeep, both 95/95. Day-two wait rose from 16.49 to 18.01 minutes. The five-tile-wide nine with service finished 36/36 with $4,574.06 vs 35/36 with $4,499.85, one abandonment. Wait rose from 8.14 to 9.95. Fixed ten-minute spacing on 18 lost 16 of 50 and paid $416 compensation vs automatic 50/50. Harder draw 995462 still lost one of 51 and paid $26.
- At 21 game minutes per wall minute, projected time to $4,500 before upkeep was 20.29 minutes on standard 18 vs 12.29 on the wider nine. Longest standard receipt gap through the last receipt was 2.05 projected minutes. No evidence for a dependable 10–15 minute spending cadence. Standard minute-210 forecasts exceeded settled profit by $4.83, $15.21 and $0. With service they understated it by $126.13 and $76.45. No human or multi-day wall-time test.
- Follow Sam on 18, Watch Alex, request the rock review, return, save, reload and settle. The $1.70 purchase lowered cash from $3,384.64 to $3,382.94. Another reload retained it and day two closed at $4,722.79. The 243 MB import opened with 42 playing, saved and restored 38 at 426.75 and $4,621.93. Camera and Follow reset. Riley’s browser save restored 25 at 606.25. Separate queued and walking snapshot round trips at 580 and 592 yielded identical position, segment and blocking traces through minute 710.
- Browser animation intervals before and after for Riley averaged 59.99 and 60.00 fps over 6,728 and 6,735 intervals, p99 16.8 ms, worst 33.3 and 33.4 ms. The large import ran at 59.79 fps over 849 intervals. The 17 and closing replays averaged 59.92 fps with individual gaps up to 50.1 ms. These measure browser frame callbacks during Follow, excluding loading and file operations. No independent human, mobile or production review.

## Verification and next experiment

276 tests passed in 27 files, one worker. Includes original prices, resale safeguards, Classic, live queues, save persistence and the two new transfer cases. Changed-file ESLint, i18n and production build passed. Node emitted localStorage warnings and Vite flagged large chunks. The build audit output stays in the evidence directory, outside the branch.

Import `seventeen.coursecraft` at 16:48 on day one. In Live overview follow Riley at 1× through the wait on 17, then track the same group through 18. In `seventeenReview/` the message lasts 18.46 wall seconds, switching from Watch Alex J. to Watch Jordan R. Check whether an already vacated 17th tee gives enough time to stage the group once without delaying the next party. Require a finish before 697.55 and no longer wait for anyone on 18. Preserve the uninterrupted transfer at 589.95, the 461 latest start, all matched completions and the existing shot clearance rule. Keep the closing obstacle review working.
