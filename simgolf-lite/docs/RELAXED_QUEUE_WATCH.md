# Following the hold on fifteen

19 December 2026 · Operations · [Daily comparison](relaxed-queue-watch.json) · [Previous handoff](RELAXED_HOLE_FOUR.md) · [Follow-up on split groups](RELAXED_SPLIT_GROUPS.md)

Riley F. is stuck near the previous cup, and the party immediately ahead is stuck too. The inspector now says how many groups are holding up play. Choose **Watch Drew T. on hole 15** to see the first party playing. When that group clears, choose **Watch Drew A. on hole 15** or return to Riley. The return button stays available and the status changes when Riley can play. There is no automatic change of golfer while the player being watched remains on the course.

There were eight group holds on 15 on the third day alone. The same wait still exists in the simulation. The improvement is that a player can see what's happening and get back to their guest without searching the roster. Choosing to follow more shots can add wall time.

## Reproduce

Branch `codex/watch-detail-1218` from `30e4a8c1`, with the queue controls in `7efd9fba`. Keep the earlier operations work on this branch, including `85151807` for shared starts and `423eda50` for the live overview. No dependency on unmerged shot or camera work. Check App and the live hook when combining branches. The link is temporary. Selecting another guest normally or loading a save clears the return link. Finishing a day clears it too. If the player being visited leaves, the inspector falls back to the original guest if still present.

Evidence on zk-mini

```
/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen
```

Use the parent folder's `tail.coursecraft`. Open Live overview at 16:05 on day three, select Riley F., and resume at 1×. Leave analysis aids and fast shots off. Use the named buttons above. See `before/` and `visible/` for full browser captures. The 170-second comparison `watch-queue.mp4` starts at the same game time, aligned to pressing 1×. The player makes different watch choices, so the two game clocks diverge. Use `watch-preview.mp4` to see the first switch and `watch-return.mp4` for the clear notice. The separate `minute616.coursecraft` and `minute641.coursecraft` saves start closer to the handoff and the release. They were staged by stepping the original save forward. No queue flags were injected.

Apple silicon, local Chromium, Vite e2e, 1360 × 840, standard camera then named follow. Browser runs used ordinary controls through automation. No independent human playtest. Long-run measurements used 0.05 game-minute simulation steps and actual day settlement, with no changes to the fixed clock. The Relaxed projection is 21 game minutes per wall minute and 40 minutes per day before focused shot playback. All three-day comparisons are simulations.

## What changed the decision

1. **Compare the original.** In the local SimGolf `/private/tmp/sg-guest-1217/field.mkv` at 01:44–01:52 and 03:45–03:56, players move beside other groups and comments appear in place. The guide `simgolf2002 images/REFERENCE.md` line 80 also records a pace complaint. The scene offers other play to watch. It gives no evidence for a specific release rule. Keep CourseCraft's named follow and explicit queue information.
2. **Observe the blocked player.** At minute 607.25 Riley has just finished 14. His next walk from about (125,14) via (69,14) to (61,6) lasts 10.89 game minutes. The display labels hole 15 and mentions a drink, but service did not cause the stop. The group ahead cannot move until another group clears. Riley remains held until 647.1, about 114 seconds projected.
3. **Try earlier walking.** Let a walking party begin approaching only after the preceding group has hit its opening shots. Keep the final stretch and strokes gated. Then try a more conservative release after one member ahead has finished the hole. Both approaches made the wait look better on 15 while adding delay downstream. A separate layout experiment reversed 15 and left its length unchanged. Its approach shortened and the final three holes suffered even more. Discard all three changes.
4. **Show live play.** Skipping the first held group got the player to Drew T. A quick return worked, but his party left the hole while Riley remained queued. Keep a return action for Riley and offer a handoff to the next playing party. Early prototypes offered a switch for each partner putting out and moved the follow button under the pointer. Limit handoffs to different parties, name each golfer, keep both choices on one row and suppress redundant generic hover hints.
5. **Retest the original cost and pacing choices.** The earlier three-day traces on the original route and reroute matched the candidate byte for byte, including starts, group outcomes, timed hole transitions, sampled shots, pace metrics and transactions. Repeat on a held-out layout exchanging the order of 10 and 12, and a different guest draw on day one. Browser measurements below cover user inputs and playback separately.

## Queue comparison

Three days of Riley's routing, 140 paid starts and 140 completions in each run. Columns for 15 and 16–18 count player-minutes with a blocked group. The mean comes from the individual wait ledger. Maximum is a single continuous group hold.

| Trial | 15 | 16–18 | Mean wait | Maximum |
|---|---:|---:|---:|---:|
| Starting and accepted builds | 1,019.00 | 367.55 | 16.39 | 39.85 |
| After the tee shots | 262.05 | 593.90 | 12.60 | 17.00 |
| After the first player finishes | 602.40 | 406.10 | 13.69 | 22.20 |
| Reverse hole 15 | 372.40 | 1,068.70 | 16.78 | 38.80 |

The conservative release cut cumulative waiting by about 16% but increased the last three holes' waiting by about 10%. That fails the agreed downstream check. With the first release attempt alone, waiting on 18 rose from about 16 to 311 player-minutes. The experiments are retained only in local evidence, outside the playable branch.

## Club operations

Parkland wooded Challenge, experience Relaxed, pressure Friendly, price book club-v1, schema 31 and live version 6. The standard layout, Riley's routing and the held-out layout used terrain seed 995463. Each finished 140/140 with no abandonments, $8,740 in fees and the last booking at 461. Their post-upkeep balances were $6,064.31, $6,187.43 and $6,064.31. Mean waits were 14.33, 16.39 and 14.76 game minutes. Chris J. still had no hold on four on the standard route. The held-out layout's worst stop was 27.1 game minutes. Guest draw 671334 on the standard terrain gave 50/50 on day one. Using 671334 for the terrain itself blocked the fourth tee at (89,86), so it was excluded from the matched comparison.

* Ordinary control runs on seeds 995463 and 995458 used the tee at (105,88) and (105,101) respectively and the same pin at (105,75). Cash went from $7,250 to $7,240.44, then $6,240.44 after buying North Ridge and $6,190.44 after placing the $50 snack bar at (100,83). The stand was built 7.70 and 7.19 wall seconds from script start. Neither opening choice required waiting. Both saved and reloaded. These purchases demonstrate access and cost.
* On the operating standard 18, a separate simulated purchase at (100,58) produced $315 from 35 sales and $179.16 extra cash after two closes, including construction. Dana E. started at minute 20, reached nine at 158.90, paid $9 at 180.85 and moved on to ten at 184.85 in `snack18-1-0.json`. Both options finished 95/95. Day-two mean waiting increased from 17.88 to 19.71. The five-tile-wide nine closed with $4,499.85 and 35/36 finishes without service, $4,574.06 and 36/36 with it. Mean waiting increased from 8.22 to 9.95.
* The standard club reached a $4,500 balance on day one after 20.29 projected minutes. The wide nine took 12.29. The last 18.05 minutes on the standard 18 brought no further receipts without service. These are gross cash thresholds before upkeep. Neither proves another purchase every 10–15 minutes. Standard close forecasts exceeded settlements by $4.83, $15.21 and $0. No change to prices, refund policy or original pricing support.

## Checking the controls and playback

In the side-by-side, look at 00:10 for two groups ahead, 01:00 for the second party and 02:37 for the clear notice. The old inspector showed a hold from about 00:09 until 02:03, roughly 114 seconds. In the new run the first recorded waiting state and the clear notice were 146.6 wall seconds apart. The script sampled status about every 1.8 seconds. Riley was back in view 1.75 seconds after the notice. Following the two Drews adds focused shot playback time, so it is still faster in wall time to stay with Riley. This is a choice of what to watch. It does not accelerate the round.

* The 243,344,721-byte save loaded with 42 golfers on the course. The test followed Alex, opened Pace, previewed the fixed schedule, saved and reloaded. Automatic still offered 13 starts for 45 players with no solos. Fixed ten offered 18 starts with five solos and warned about the uncertain finish. The reload preserved all exposed economy and simulation fields except follow selection at minute 426.75 with 38 on course. The camera center and zoom reset. Selecting a guest after loading is still necessary to resume following.
* That busy follow measured 59.99 fps over 840 frame intervals, maximum 33.3 ms. Casey S. on 18 was walking at 17:30, with 1,236 intervals at 59.99 fps and a maximum of 33.4 ms. The samples exclude menus and file operations. Open the parent of `four/` for `busy.coursecraft` and `exit.coursecraft`.
* The first complete replay in `final/` had six gaps above 50 ms, peaking at 500 ms. Each coincided with a scripted game-state read. A separate Chromium profile on the staged 16:41 save found the four 217–233 ms pauses inside `render_game_to_text` while collecting current shot evidence. The first preceded the click. See `profile/cpu.json` and `reportcpu.py`. Keep those diagnostics outside the measured window. No shot evidence or rendering code was changed.
* The final 1× run used ordinary controls and omitted game-state reads during play. With recording on, the three switches and subsequent walk gave 11,177 browser frame intervals over 186.3 seconds at 59.99 fps, p99 16.8 ms, maximum 33.4 ms and none over 50 ms. These are browser animation frames, independent of the video encoding rate. After the return, both Pace previews and a save and reload, all exposed simulation and economy fields except follow selection matched at minute 658.25 with 16 on course. The view also reset as on the busy save.
* Final one-worker verification passed 208 tests in 20 files including permit removal and repurchase, undo, resale, original prices, legacy loads, Classic, mobility, pace, forecasts and selection after a stale click or reload. Production build and both i18n guards passed. Three existing effect dependency warnings in App and a build chunk warning remain. No production integration, mobile replay or three-day real-time run.

## Next experiment

Watch a group that splits across two holes. Import `overlap.coursecraft` on the standard route at minute 173.05, day one. Follow Avery E. (#12) from three at 1× through minute 182. Repeat with Morgan F. (#9) and Alex S. (#15). In the fixed-step trace Avery starts a 61-yard shot on four at 175.85. Morgan still has a putt there at 176.00 and Alex, in Avery's group, starts the walk to four around 181.3. The tee and pin are about 330 yards apart. This example shows the order of play. It does not show a near miss.

The pace gate compares each party's lowest current hole. A partner still on three can keep the lead player on four from registering as held. To reproduce the counts, run `python3 split.py` in the evidence directory. For each course there are 684 adjacent-party and hole comparisons over three days. Count each pair once if the following party's first sampled shot occurs before the previous party's last sampled shot. In the last column at least one partner in the following party reaches that hole after the first shot. This is an association, and playing a long hole in parallel can be reasonable.

| Routing | Overlapping play | Partner still behind |
|---|---:|---:|
| Standard | 88 | 87 |
| Riley | 31 | 30 |
| Exchange 10 and 12 | 57 | 56 |

Compare the current gate with one that checks the player about to start a hole while letting trailing partners finish. First log the distances from the new shot's path to the group ahead, especially on short holes. Expect more consistent decisions for the same occupied ground whether the fourth partner has arrived or not. Do not pause the entire group across both holes. Reject a deadlock, extra downstream waiting, any loss of the 140/140 finishes, a start past minute 461, loss of Casey's exit on 18 or a broken return to Riley. Keep pricing, movement, shot outcomes and the day clock fixed. Reserve another routing before tuning.
