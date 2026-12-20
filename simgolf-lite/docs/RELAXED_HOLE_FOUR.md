# When Chris catches the foursome

19 December 2026 · Operations · [Daily results](relaxed-hole-four.json) · [Previous pass](RELAXED_OPERATIONS.md) · [Follow-up on Riley’s wait](RELAXED_QUEUE_WATCH.md)

Follow Chris J. from the third green. In the old booking he stands still while another group finishes four. With automatic spacing he shares a start and plays through four. The partners take turns. He spends less time blocked but takes longer to play his own round.

## Replay

Local branch `codex/watch-detail-1218`, base `19a1bf3e`, tee sheet and preview `85151807`. The branch includes the earlier unmerged pricing, forecast, public start, large-save and final-green work. Integrate those in order. No shot, camera, art or movement changes. The controls follow-up edits just the fleet reservation read in the live hook and App. Check those lines during integration with other work on those files.

Local evidence on zk-mini

```
/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four
```

Start with `hole-four.mp4`. The two continuous 76-second clips begin at equivalent points before four, at 09:29 and 08:34 on day two. They use different game times because the booking changed. Full viewport recordings and state samples are in `before/` and `after/`. Import `baseline.coursecraft` or `watch.coursecraft`, select Chris J. from Live overview and resume at 1×. Loading the old sheet correctly keeps his original time. To see a different assignment the game needs a new booking day.

* Apple silicon, Vite e2e, Chromium 1360 × 840, default Design camera then named follow, normal 1×, no optional analysis aids or skipped shots. Mouse and keyboard automation, no human panel. Uncut comparison decoded at playback speed and inspected via frame samples. Browser animation intervals are separate from the video frame rate.
* Parkland, wooded, Challenge, seed 995463. Experience profile Relaxed. Economic pressure Friendly. Price book club-v1. Save schema 31, live snapshot 6. Balanced automatic Pace. The two public 18s were built with actions in the local `probe.ts` and simulated through settlement in 0.05 game-minute steps. Use `build.sh` and `run.sh` in this directory with Q set here, P its parent and D its grandparent. The probe uses the earlier local cost study. Normal speed projects 21 game minutes per minute, 40 minutes per day. Focused shots can change the observed clock advance. The 76 wall seconds advanced 25.1 and 22.75 game minutes.
* Original SimGolf, `/private/tmp/sg-guest-1217/field.mkv` at 01:09–01:15 shows comments beside play. At 09:18.5–09:24 the Association grades Time to Play. See also `simgolf2002 images/REFERENCE.md` lines 80–82 for comments about pace and drinks. This suggests surfacing the consequence where the player can see it. It supplies no evidence for a packing rule or wait threshold. Keep CourseCraft's named follower, explicit reason for waiting and distinction between booked and collected fees.

## Decisions from replay

1. **Affordability.** In a fresh ordinary game, place the first tee at (105,88) and flag at (105,75). Buy North Ridge, then place a snack bar at (100,83). Cash moved from $7,250 to $7,240.44, $6,240.44 and $6,190.44. The first recorded purchase of the stand was 7.72 wall seconds from script start. No forced wait. It persisted with the $4,500 second quote. This proves access to both choices. The service benefit was measured separately on operating courses.
2. **A service purchase does not free the fourth hole.** At 09:30 Chris was behind four players. The trailing golfer was still completing four. Chris had no hospitality delay. The old sheet with a $50 stand near green two at (100,58) still produced the 21.55 game-minute stop. The two days with and without the stand each finished 93/95. Fixed 15-minute starts finished just 68/95. Adding slack specifically before smaller groups reduced Chris's stop to 12.25 but raised three-day mean wait to 21.77 and downstream waiting to 2,539 player-minutes. Reject both spacing changes.
3. **Keep the guest and party intact.** Reassigning anonymous seats originally changed who appeared. Evenly rebuilding groups gave a flattering 11.36 mean but split parties and increased day-three downstream waits. Discard both variants. Keep adjacent packing. Only on a crowded, automatic, single-route public 18 may a remaining solo join a group of two or more with a vacancy within two starts, before publishing. Keep the original draw for guest identity, personality and shot planning. The sets of guest names with multiplicity matched each day on both routes. Named and assigned sheets, multi-route guest order, tournaments, shorter routes, Classic and manual spacing keep their prior paths.
4. **Measure redistribution.** The previous day-two booking at minute 172 reached four at 210.4 and waited 210.45–232, about 62 seconds projected. In total Chris saw 16 stops and 144.55 game minutes of waiting. Booking at 96, his group reached four at 155.55 without a queue. Three later holds on 13, 15 and 17 totaled 9.4 minutes. Chris finished at 471.30 instead of 519.40, but elapsed time from his own start rose from 347.4 to 375.25 game minutes, about 80 extra seconds projected. The trio at start 11 on day two waited about seven game minutes more.
5. **Challenge the routing.** Seed 671334 had no applicable vacancy on day one. Both versions finished 50/50 with 17.91 mean wait. On the held-out routing shorten four through six, move nine and swap 15 and 17. Finishes rose from 139 to 140. The long 15th still accounted for 1,019 player-minutes of waiting after the change. No tuning used this layout. Identical final simulations reproduced all six candidate day traces byte for byte.

## Did the queue move?

| Matched three days | Earlier automatic | Revised automatic | Reroute earlier | Reroute revised |
|---|---:|---:|---:|---:|
| Completed / paid | 138/140 | 140/140 | 139/140 | 140/140 |
| Congestion withdrawals | 2 | 0 | 1 | 0 |
| Mean wait per starter, game minutes | 18.58 | 14.33 | 22.07 | 16.39 |
| Longest stop, game minutes | 21.55 | 15.70 | 39.85 | 39.85 |
| Blocked player-minutes on four | 235.85 | 142.25 | 28.20 | 9.00 |
| Blocked player-minutes on five through eighteen | 2,325.35 | 1,847.50 | 3,022.00 | 2,270.15 |
| Of those, on eighteen | 268.95 | 214.65 | 34.55 | 15.70 |
| Cash after three settlements | $6,013.91 | $6,064.31 | $6,163.03 | $6,187.43 |

The standard route saw 190 group holds fall to 140. No individual hole accumulated more waiting over three days. The third day was unchanged. The longest remaining standard stop was Dana N. on four on day one, minute 269.4–285.1, about 45 seconds at 1×. The final day-one group finished 33 game minutes later with everyone completing. No extra daylight or marshal pickups. The last actual start was minute 461 each day on both routes. Both standard runs collected $8,740. Starting cash was $1,696.93. Settled profit rose from $4,316.98 to $4,367.38 through avoided credits. The revised close estimates exceeded settlements by $4.83, $15.21 and $0. Player-minutes are sampled on live group ticks. A final tick can differ from the individual wait ledger.

The $50 stand earned $315 from 35 sales over two days on the revised 18. See `finalSnack18-1-0.json` for Dana E. starting at minute 20, spending $9 at 180.85 and reaching hole ten at 184.85. These are simulated transactions. Both options finished 95/95. Day-two mean waiting rose from 17.88 to 19.71 with the stand. It left $4,903.65 after two closes versus $4,724.49, including the permit. A five-tile-wide nine finished 35/36 without service and 36/36 with it. The stand raised closing cash from $4,499.85 to $4,574.06 but added 1.73 game minutes of mean waiting.

The wide nine crossed $4,500 in gross cash after 12.29 projected minutes. The standard 18 now needs 20.29 instead of 19 on day one and 8.19 instead of 9.24 on day two. The final 18.05 minutes have no further receipts without service. These balances precede upkeep. No actual second stand was bought. A regular 10–15 minute upgrade cadence remains unproven. Keep the current price book and movement settings.

## Making the choice usable

On the old 42-golfer save, for the next 45 players the automatic preview shows 13 times and zero solo starts. Fixed ten shows 18 times and five solos. It warns that finishing time is uncertain when the fixed schedule is overloaded. An earlier preview on the next day had advertised a precise 16:35 finish alongside a queue warning. The new wording deliberately avoids that degree of precision. No existing arrivals change on preview.

While checking this choice, the overview repeatedly serialized the full save to read rented cart IDs. `423eda50` reads the active and reserved IDs directly for display and again when selling. Saving still takes a full snapshot. See `overview.mp4` for the recorded clicks. Timing below comes from separate unrecorded Chromium profiler runs, one sample per action, including automation and two animation frames. Use `measure.cjs` with the parent directory's `busy.coursecraft`, follow Alex J. for 14 seconds and pause. CPU samples in cloneSerializableState dropped from 8,515/9,121 to 0/160. Production latency remains unmeasured.

| Action | 85151807 | 423eda50 | Fresh routing, 423eda50 |
|---|---:|---:|---:|
| Open overview | 4,366 ms | 151 ms | 97 ms |
| Select Pace | 11,401 ms | 150 ms | 116 ms |
| Preview fixed | 11,395 ms | 132 ms | 133 ms |
| Cancel | 11,186 ms | 67 ms | 66 ms |
| Close | 7,126 ms | 100 ms | 82 ms |

## Verification and limits

* The 243,344,721-byte schema 31 import had 42 on course. After following Alex, opening both previews, saving and loading through the UI, 38 were on course at minute 426.75 with $4,621.93. All exposed simulation fields except follow selection, and all exposed economy fields, matched. Camera center and zoom reset too. Check the separate camera restore work at integration. The initial import and explicit save still take seconds.
* Chris's 76-second follow sampled 4,560 and 4,561 browser frame intervals at about 60 fps, longest 33.4 and 16.8 ms. The final busy 14-second follow gave 839 intervals at 59.91 fps, maximum 33.3 ms. Replaying Casey S. from the parent `exit.coursecraft` cleared the wait by 17:30 as before, 1,236 intervals at 59.98 fps over 20.6 seconds. These follow runs exclude menus and file operations. The final ordinary opening reached the purchase at 6.73 wall seconds and reloaded at 11.27 seconds with the same price and cash.
* 197 tests in 17 files with one worker, including original pricing and legacy loads, permit removal, repurchase and resale, paid arrivals, cart protections, restored sheets, shorter layouts, Classic, tournaments, final-green clearance and forecasts. Production build and i18n guards passed. Changed-file ESLint reported three existing effect-dependency warnings in App. Build reported a chunk size warning. No independent human review, production integration or full three-day real-time playthrough.

## Next experiment

Import `tail.coursecraft` at 16:05 on day three. Select Riley F. in Live overview, follow at 1× and watch through 16:48. At 16:08 the inspector says the group ahead must clear while a drink comment is visible. The pair is still beside the previous green. The observed hold spans minutes 607.25–647.10, about 114 seconds projected. The save shows Riley has 10.89 game minutes of walking scheduled to tee 15 via (69,14) then (61,6). No empty solo seat is available to fix this wait.

Test whether a cleared pair can walk toward a safe waiting point before the occupied tee while the group ahead plays. Expect some of the stop to become useful travel. Keep the first stroke locked until safe, maintain party order, and reject any increase in downstream waits or loss of the 140/140 finishes, minute 461 limit, final-green exit, cart safeguards or menu responsiveness. Reserve another routing before tuning.
