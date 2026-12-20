# Following Jordan through a split tee

[Closing queues and Riley](RELAXED_CLOSING_QUEUES.md) · [Staffing and spending](RELAXED_CART_STAFFING.md) · [Matched results](relaxed-nine-clearance.json)

## Why a change was needed

The minimum hole of a party can still be six when its lead player is already driving on seven. On a full Relaxed nine that bypassed the clearance check. In the starting save Jordan N. #35 finished six and played straight into the party ahead. The drive passed within a sampled 7.55 yards of Riley P. The queue then stopped Jordan **after** that shot. The new behavior reserves the tee while a partner finishes. The group waits to drive until the other party has room. The wait in this example is necessary.

Stone Meadows, Parkland challenge seed 995463, Relaxed, Friendly, club-v1, schema 31 and live 6. The nine has five-wide fairways on the extension, guest draw 995432, a snack bar and a named attendant. Use day one at minute 672.05. Import the same staged file on both builds. Open Live overview, choose Jordan N., press 1× and leave Shots 2× off. Chromium at 1360×840, camera follow near (72.51,67.06), zoom 2, no overlays. Baseline `ba7391dd` on `codex/watch-detail-1218`.

Local files on zk-mini

`/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through/release/staging/seventeen/drinks`

The input is `jordan-original.coursecraft`. The paired raw directories are `jordanOld/` and `jordanNew/`. The staged simulation entered seven at minute 675.65. First contact moved from 677.35 to 688.85. The group held from 678.05 to 688.85 in both runs. Reloading the candidate at 676, 677.35, 680 and 688 reproduced the guest trace through 720. The SimGolf reference in the previous handoff shows neighboring play at 03:44–03:56. It cannot settle when a shot should be safe. Keep CourseCraft’s ability to select the group ahead during a hold.

## What the corrective passes changed

1. Protecting a split party only at the current locations left two drives under 10 yards when a player walked into the lane after contact. For nine holes, add the maximum scheduled walking distance during contact, carry and rollout to the 35-yard margin. Include successive legs. Do not extend a partner's putt or change the speed of any shot.
2. Waiting through the entire return to the clubhouse produced repeated holds. Use the same last-green exit window as on eighteen, including one minute to clear. The last tee can also release on a clear lane. An early version had 163 repeated holds on nine across 44 adaptive days. Of these, 108 came after at least one stroke and 55 had no stroke in between. Nineteen of those restarts lasted less than a minute.
3. Waiting for the full approach to clear reduced the last count to eight but lost four completions against early release. On a held final tee, check a walker's reach for up to a minute before resuming. This left two short repeats without a stroke. It completed 1,549 of 1,568 against 1,552 for early release. Prefer fewer interrupted walks. The release check is specific to the last tee on nine. Classic, tournaments and short courses keep their rules.

## Paired simulations

| Days and treatment | Completed before → after | Player-minutes waiting | Flights under 20 yd |
| --- | --- | --- | --- |
| 44 adaptive days, 638 groups | 1,540 → 1,549 of 1,568 | 16,332.55 → 10,521.95 | 76 → 0 |
| 3 fixed ten-minute days | 54 → 59 of 82 | 9,710.05 → 9,647.85 | 2 → 0 |
| 4 fresh guest days, 995482 | 139 → 141 of 144 | 1,435.05 → 1,153.05 | 6 → 0 |
| 4 fresh 7/9 exchanges, 995488 | 142 → 143 of 144 | 1,444.55 → 1,117.00 | 3 → 0 |

The first reserved draw exchanged unbuilt holes. Count it only as a new draw. The second exchanged route entries 3 and 5 after the first three holes. These are the actual seventh and ninth. Each paired schedule matched. No tee-time, speed, fee, staffing duration or latest-start change. The latest nine-hole start was minute 599.

Across 1,938 starts, 1,875 → 1,892 completions. Compensation $1,569.20 → $1,151.20. Of 91,572 / 91,627 recorded shot starts, 345 / 1,198 flights had a sample with the preceding party on the same hole. Zero blocked flight samples, closest 5.31 → 37.04 yards. The probe uses retained ball height and horizontal distance every 0.05 game minutes. It cannot certify continuous clearance, other holes or other parties. The input scripts and measurements include `probe.ts`, `measure.py`, `guard.sh`, `empirical.py`, `starts.py`, `holdback.sh` and `exchange.sh`.

Adaptive individual holds fell from 8.05 / 18.50 / 22.10 / 66.35 to 4.80 / 13.65 / 17.20 / 30.90 game minutes at median / p90 / p95 / max. Total holds rose from 1,204 to 1,231. Queue time on eight rose from 1,496 to 1,501.95 player-minutes. It also rose 30.75 on the fresh draw and 6.85 on the fresh exchange. The 10-minute fixed sheet is still punishing. Its worst single hold was 251.45 minutes either way and it still lost 23 of 82 starters.

## Matched browser review at a78e660a

Open `jordan7.mp4`. At 00:12 both turn onto seven. Around 00:17–00:20 the earlier build plays toward the party ahead. In the candidate the tee remains occupied by Jordan until roughly 00:50. The watched camera and inspector make the difference visible. The exact clearance is from the trace. A one-third-second HUD poll reported 30.76 and 30.74 wall seconds waiting. There was no meaningful time saving here. Across 5,478 and 5,474 frame intervals both ran at 60.0 fps, p99 and max 16.8 ms. The fast-shot toggle was off. The candidate restored minute 700.65 paused, seven playing and $5,556.99.

On the final nine-hole implementation the complete 28-day, 1,323-start eighteen-hole rerun exactly reproduced the accepted per-group histories, shots, waits, clearance samples and both Riley traces. See `../confirmed-final.log`. All 352 focused tests across 36 files passed with one worker. Changed-source lint reported three existing App hook warnings. Localization and the production build passed with a bundle-size warning. No generated asset audit changes are included.

## Remaining counterexample

Guest draw 995449, five-wide, snack bar, hire at 105.25 day one. Simulate through day five. Jordan T. #15, solo at minute 192 behind a group of three, withdrew on eight at 341.20 after reaching 60 cumulative minutes of waiting. The old version lost nobody that day and the new one lost one. Across seven days with this draw 243 → 248 of 252 completed. An offline trial permitting a later approach after the group ahead had driven gained Jordan nothing and increased waiting on nine that day from 12.50 to 12.75 player-minutes. Reject that change.

Two subsequent scheduling trials stayed in the local evidence folder. Neither is a production change. Details are in `eighth.md`, `solo-summary.txt` and `local-summary.txt`.

- Spare daylight reserved for a solo golfer behind a three or four recovered Jordan T. and five other rounds over the 44 adaptive days. It moved 315 of 638 party finishes later. Player waiting on nine grew from 1,502.85 to 1,519.00 minutes. Across the 628 parties reaching nine in both versions, seven had longer waits, including 5.4 extra minutes in the worst case. Reject.
- Taking the gap back before the next larger party saved five rounds but caused a new first-tee queue. Wait there grew from 7.9 to 289.15 player-minutes. Reject. Both trials changed the isolated measured bundle only. Neither changes the matched baseline or the final booking code.
