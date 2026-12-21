# The wait on eighteen

19 December 2026 · Operations · [Day-by-day figures](relaxed-shared-starts.json) · [Pricing and earlier controls](RELAXED_ECONOMY.md)

[Next pass on Chris J., solo starts and the live overview](RELAXED_HOLE_FOUR.md)

Alex can play alongside Dana instead of standing at the entrance. If the previous group still occupies the hole, the guest list marks the wait and the inspector explains it. The label disappears when the group is free. The Pace preview shows both golfers and tee times. Players can compare manual spacing before changing the next opening.

## Reproduce locally

Use the installed coursecraft-iterate skill in operations mode. The local branch is `codex/watch-detail-1218`. Start at `0555e803` for the previous spacing and forecast. The three code checkpoints are `53ecf58f` (shared starts and waiting guests), `3af91666` (large browser saves) and `44629f4a` (final green). They build on the unpromoted work in this branch. There is no dependency on the separate camera restore in `9c79864d` or the other walking branch. Check the integration build with both, especially the end of a round.

Local evidence directory on zk-mini

```
/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219
```

Use the raw WebM recordings in each run directory for the full inputs, the MP4 comparisons for matched events, and the JSON snapshots for individual checks. These are local assets. No original game assets ship in CourseCraft.

* Original SimGolf, `/private/tmp/sg-guest-1217/field.mkv`, 01:44–01:56. Named chatter about snacks appears beside the club as people pass. At 09:19 the association report includes Time to Play. See also the guest comments in `simgolf2002 images/REFERENCE.md`. A player can connect conversation with a place. This gives no evidence for a queue formula. Keep CourseCraft's named follow camera and its distinction between cash received and fees still booked.
* CourseCraft on Apple silicon, local Vite e2e build, Chromium 1360 × 840, default Design camera then Live overview → select golfer, 1×, no overlays for analysis, shot acceleration or clock skipping. The tests used mouse and keyboard automation. No independent human playtest. The uncut clips were decoded at playback speed and reviewed through sampled frames. Browser animation frames and the 25 fps video encode are separate measurements.
* Profile Relaxed. Economic pressure Friendly. Price book club-v1. Mode Challenge. Parkland with woodland, land seed 995463. Save schema 31, live version 6. The course builder in `clubPricing.test.ts` gives the exact hole coordinates. The external `probe.ts` uses the same shape and real actions, including the parcel, bunkers, markers and painting. The busy saves are staged separately from the ordinary first hole. The simulated days step by 0.05 game minutes and settle with commitDay. At 1×, 21 game minutes pass per real minute. A full 840-minute day is 40 minutes before overtime.

## What changed the decision

1. **Buy something.** In ordinary play, put the tee at (105,88) and flag at (105,75). Cash fell from $7,250 to $7,240.44. Buy North Ridge for $1,000, then use Shops to build the $50 snack bar at (100,83). The next counter quotes $4,500. The saved game reopened with $6,190.44. The recorded automated run reached the purchase in about seven wall seconds. Both options were affordable immediately. The fresh landscape 995458 needed a different tee at (105,101) to complete a 260-yard hole. It also reloaded with the stand and $6,190.44. Do not treat a permit purchase as proof of sales.
2. **Check the worst queue.** The previous sheet repeated 116 completed rounds from 140 paid starts. On day three, Avery P.'s pair waited from game minute 461.05 to 601.80 on the first hole. That is 6m42s of continuous waiting at 1×. The first overview showed Alex and Jamie in good moods with no reason for standing still. Address the tee sheet before adding another service building or weakening the withdrawal rule.
3. **Keep parties together.** A three-player cap improved completion to 136 but lengthened the first day's worst hold from 60.95 to 62.95 game minutes. Reuse the existing maximum instead. When projected clearance exceeds the available start window, adjacent parties can share an unassigned public start on an automatic 18. Keep the order and never split a party. The sheet uses the original slots, starter breaks and daylight reserve. Existing arrival records are never regrouped. Classic, explicit manual spacing, shorter routes and tournament draws retain their booking paths. In `comparison.mp4`, start both day-one saves at 06:38, select Alex G. and compare the first 14 seconds. On the new sheet he reaches the second hole while the earlier Alex is still approaching the first.
4. **Check the tail.** After sharing, the longest day-one delay was still 38.4 game minutes on 18. The scorecard retained hole 18 during the entire walk to the clubhouse. In Relaxed public play only, let the next party go once every remaining member has scored 18 and spent one game minute on the exit walk. This preserves the full clearing and regrouping window. Keep walking and counting round completion as before. `green-exit.mp4` follows Casey S. in the identical 17:23 save (`stagepreExit.json`). At 17:30 Casey is moving only in the revised build. Both clips cover 1,236 frame intervals in 20.6 wall seconds, averaging 60 fps with a maximum gap of 33.3 ms.
5. **Challenge the result.** On the same land with draw seed 731029, shared starts alone took the longest wait from 19.15 to 20.15 game minutes despite improving completions from 41 to 45 of 45. The exit fix brought it down to 14.2. An additional unseen draw, 671334, finished all 50 in both versions of the exit test. Its longest wait fell from 17.55 to 13.55. These are varied guest draws on one course. They do not establish results on other routings.
6. **Resume a crowded club.** Import `busy.coursecraft` in a fresh profile. Chromium rejected a 243,344,051-byte inline value against a 133,169,152-byte limit. Large IndexedDB payloads now use a Blob with the same exported JSON. Existing strings remain readable. The manifest and revision still commit together. Future large slots need the updated reader. Keep an exported file if rolling the browser build back. No change to native storage. In `crowded.mp4` load at 13:02 with 42 golfers, find Alex J. beyond the former 24-player cutoff, follow through the hold and save at 13:06. Reload kept 38 active, 45 paid starts, five arrivals, one held group and $4,621.93. The follow camera disengaged. The 9.5 seconds between checkpoint and resumed screen includes scripted waits and menu actions. The large file remains expensive to serialize.

## Measured outcomes

Three successive simulated days on the standard 18. Wait is cumulative per starter, in game minutes. The longest hold is one uninterrupted stop projected at 1×. All versions admitted 140 golfers, collected $8,740 in fees and recorded zero marshal pickups.

| Version | Completed | Left in queue | Mean wait | Longest hold | Compensation | Net after costs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous adaptive | 116 | 24 | 67.67 | 6m42s | $596.80 | $3,770.58 |
| Three-player trial | 136 | 4 | 38.29 | 3m00s | $99.20 | $4,268.18 |
| Configured group limit | 138 | 2 | 23.39 | 1m50s | $50.40 | $4,316.98 |
| Plus green clearance | 138 | 2 | 18.58 | 1m02s | $50.40 | $4,316.98 |

Starting cash after construction was $1,696.93. Final cash was $6,013.91 versus $5,467.51. The improvement equals avoided compensation. Fees and upkeep rules did not change. All three days closed within 40 minutes at the original speed. Day-one projected profit at 10 minutes was $1,692.54, then $1,666.54 at close and $1,661.71 after settlement. The three final close estimates ran $4.83, $15.21 and $0 above actuals. Forecasts remain estimates.

The wider nine was identical before and after this change. From $3,401.99 after construction, the control finished 35/36 with $4,499.85 after upkeep. Buying a $50 stand by green two at (100,58) produced the first sale after 5.97 projected minutes, $135 total sales and 36/36 finishes. Closing cash reached $4,574.06, a $74.21 advantage including construction. Average wait rose from 8.22 to 9.95 game minutes. A stand earns money but can slow the round. Tests also published the wide 18 after one nine-hole operating day and verified original pricing and zero resale through removal, repurchase and removal again.

The wider nine reached $4,500 gross cash at 12.29 projected minutes with the stand. The standard 18 took 19 minutes to reach the same cash balance on day one. That is a comparison threshold, not an actual second purchase or money free of closing costs. No forced wait for the opening choices. The 18 received no more fees after minute 21.95, leaving 18.05 minutes to close without new receipts. A universal 10–15 minute improvement cadence remains unproven.

## Handoff and next test

In `arrival.mp4`, import the earlier public sheet at game minute 36.2. One golfer had paid and 49 remained. Follow Alex G. as he appears. The pair moves $130 from booked fees to cash, the wait ends and Alex heads to play. The round has three paid starts and $1,891.93 cash afterward. This run averaged 60 fps over 1,020 frame intervals with a maximum gap of 16.8 ms. This is the old schedule running on the final build. The fresh first-hole sequences are separate (`purchase.mp4` and `finalStart`). No 40-minute day was filmed end to end.

The crowded follow measured 59.85 fps over 838 browser frame intervals in 14 seconds, p95 16.8 ms, maximum 33.4 ms. The morning follow was weaker. With three active golfers, a 300 ms gap near selection repeated at 266.6 ms in a second run without mid-play screenshots (846 intervals, 58.88 fps). Reproduce in living-course mode by loading `stagefinal.json`, selecting 1× and immediately following Alex G. from Live overview at 06:38. Also check camera reacquisition after loading the 13:06 checkpoint. Process priority adjustment was unavailable in the sandbox. The simulations, browser runs and production builds were scheduled serially within this pass.

Production build including TypeScript and asset audits passed. The build reported a chunk-size advisory. Changed-file ESLint and i18n checks passed. The first operations run passed 70 tests and the save and persistence run passed 78. The final clearance rerun passed 88 across six files, including overlapping tests. No full-suite, native-client or cross-browser claim.

**Next operations experiment.** Replay the standard 18 through day one, then follow Chris J. (guest 16) on day two at minute 210.45, 09:30. The group waits for hole four until minute 232. Log the group's approach, the preceding group's last stroke and whether an attendant is present. Preview the fixed and automatic next sheets before buying anything. Test whether adjusting the gap at this transition beats spending on service. A useful improvement shortens this 21.55-game-minute hold without displacing it downstream, losing the 138 finishes, shifting the final start later than minute 461 or accelerating play. Retest the extra draw 671334 and reserve a new route.
