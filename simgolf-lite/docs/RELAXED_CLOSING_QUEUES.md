# Following Riley through 17 and 18

[Walk from 12 to 13](RELAXED_TEE_TRANSFER.md) · [Matched route measurements](relaxed-closing-queues.json)

Riley leaves the flag sooner, walks continuously to the tee, then finishes 5.8 wall seconds earlier at 1×. No measured increase in anyone’s 18th-hole wait. This improves a specific late-round delay. Median wait across the field stays at zero and the longest individual wait over a whole round is unchanged.

Branch `codex/watch-detail-1218` from `f8f278af`, implementation `38e039b2`. Depends on this branch’s earlier tee clearance and watch work. No new cross-branch dependency. The diff is limited to live queue logic and tests. Preserve other edits in simulation.ts when integrating.

## Reproduce

Local evidence directory on zk-mini

`/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through/release/staging/seventeen`

Play `closing.mp4`, 164 seconds uncut after Follow, side by side. From 00:22 to 00:29 the right-hand party moves while Riley on the left is still behind the flag. Check both scorecards around 02:30–02:36. Originals are in `before/` and `accepted/`, and `after/` is an intermediate run. `intent.md` records the prediction. Both builds used local Chromium at 1360×840, Vite e2e on loopback 53829, ordinary controls, aids off, speed 1×. Staged Stone Meadows save `../seventeen.coursecraft`, 16:48 day one. Load, open Live overview, follow Riley C. #37 and start 1×. Profile Relaxed, pressure Friendly, price book club-v1, Parkland challenge seed 995463, exchange holes 10 and 12, schema 31, live 6.

The original study at `/private/tmp/sg-guest-1217/field.mkv` 03:44–03:56 shows conversation and play continuing near a green as other groups are visible. No inference about hidden time or spacing rules. CourseCraft should retain its Watch ahead and return controls.

## Decisions

- In the ordinary new game, the $1,000 North Ridge purchase and $50 stand took cash from $7,240.44 after the first hole to $6,190.44 after reload. The stand was built in 7.55 wall seconds from automation start. No blocked spending choice here. Replay the 6.50 game-minute hold on 17 first.
- A clear drive lane alone released Riley early. On the full matched first day it added 14.10 player-minutes on 18, including a party that stopped twice on 17. Even a limited overlap with a party already split across 17 and 18 added 2.60 on 18.
- A tee can be free while a party two places ahead still blocks the finish. Project the end of the first drive on 17 and require the usual one-minute separation by then. Check the remaining playing schedule on 18 for both consecutive pairs. The group ahead must be clear of the planned drives, with time to leave the green. This only permits a little more overlap on 17. The live clearance gate still owns each shot.
- The first version passing the 10/12 route moved 0.35 minutes to 18 for group 12 on day one of the 8/9 exchange. Jordan H. was walking home through the lane as the last partner arrived at 675.00. `trouble.log` records that crossing. Reject even though the overall average improved. Check the moment the party assembles as well as first contact, and protect the one-minute exit window. The corrected case kept the original 0.45-minute hold on 17 with none on 18.
- The reserved 5/6 exchange improved nine finishes by 1.35 player-minutes in aggregate across three days. The fresh draw 995431 was unchanged. These support a limited, uneven gain.

## Results

One matched final browser pair. Inspector samples approximately every 330 ms. Waiting message 18.784 vs 13.025 wall seconds, scorecard through 18 at 155.565 vs 149.768 seconds after Follow. The simulation hold at 650.65 ends at 655.20 instead of 657.15. Party finish 697.55 → 695.60. Riley still loses 2.05 game minutes of the earlier four-minute gain from 13 to extra waiting on 17. The active watch clock and the return walk make the scorecard and party finish different events.

- Frame callbacks averaged 60.0 fps on both builds, 9,914 and 9,908 intervals, p99 16.8 ms and worst 33.4 ms. The video export is 25 fps. Frame samples exclude save and file operations.
- On 13 the prior browser wait was 57.14 vs 57.24 seconds. The corrected simulation matched the prior trace through minute 650. No new stop during the walk. Snapshots at 651, 655.5 and 668 reproduced the same trace through minute 705. Browser save/reload at 694.10 restored 13 playing and $4,946.93. Follow and camera reset.
- Simulation across 28 paired days, 390 parties and 1,323/1,323 completed rounds each way. Includes the 1,132 earlier rounds plus four reserved days. No abandonments, latest start 461, same tee sheets and transactions. 107 finished earlier, 1,216 unchanged and zero later. Player-minutes from 12 to finish fell by 92.30. Nobody gained an extra or longer hold on 18, even where existing holds began sooner.
- Total wait 17,223.45 → 17,131.15 player-minutes. On 17, 2,258.15 → 2,170.80. On 18, 1,042.65 → 1,037.70. Round wait median/p90/p95 0/47.30/79.80 → 0/46.65/79.55, max 112.00 both ways. Across 149 vs 147 holds on 17, p90 11.05 → 10.70 and max 16.15 → 14.70. Across 90 holds on 18 each way, p90 9.80 and max 12.35 unchanged.
- 108,247 shots per build, 1,668 vs 1,682 flights sampled with a preceding party on the same hole. Minimum observed 3D distance 36.34 yards, zero under 20, zero blocked flights. The 0.05-minute samples do not prove continuous or cross-hole safety. Unexpected course edits can invalidate a forecast.
- Scripts in the local folder include `sweep.sh`, `reserve.sh`, `check.py`, `stats.py`, `timewatch.py` and `play.cjs`. Use the evidence directory as C and the ancestor watch18 as D. The baseline matrix is from the previous handoff. No mobile, production or independent human test.
- 279 tests passed in 27 files with one worker. Changed-file lint, i18n and production build passed. The build warned about bundle size and Node reported a localStorage warning. The generated audit diff is outside the branch.

## Next review

From this same save, open Live overview and expand Refreshment stops. Inspect Staff, then Legacy → People → Staff. The most recent 48 entries describe requests rather than a count of sales. No cart attendant appears in the list of available hires. Test whether a player can address a missed drink request and confirm a sale before the next round, without changing movement, existing hire prices or previously settled records.
