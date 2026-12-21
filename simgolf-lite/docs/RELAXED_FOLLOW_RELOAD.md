# Follow across a save and a traced closing pause

**Maple Pines, hole 8.** Load the save after Jamie buys a drink on 7. The old game shows Jamie's name over a wide shot of a different part of the course. The new game puts the camera back on Jamie and follows the next stroke. Inspection without Follow still opens with the camera free.

## Production Agent

Local branch `codex/watch-detail-1218` in `/private/tmp/watch-detail-1218/simgolf-lite`. Base `5dad71028ac3d0c7bad4602d4172b00a83a005cf` contains the previous handoff. Its last gameplay change was `27c9a846`. The only new gameplay commit is `aead8140faf0dc89e074b7a6b78ca9ec89ca940b`. There is no dependency on another comparison branch. The checkpoint changes save and reload behavior only. No integration or promotion was performed.

The local evidence folder is

```
/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through/release/staging/seventeen/effective/rollover
```

Open [the offline comparison and time slider](/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through/release/staging/seventeen/effective/rollover/compare.html) or start with [the 32-second comparison](/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through/release/staging/seventeen/effective/rollover/follow-comparison.mp4). Load occurs at 00:05 and both players press 1× at about 00:09. The videos run at normal speed, aligned to Load. The named folders contain the full recordings, screenshots, saves, scripts and logs. Key file hashes are in `evidence.sha`. Do not publish private recordings. These replays used Chromium 158.0.8127.18 through Playwright 1.65.0 on macOS 27.0.1 at 1360 × 840, device scale 1, graphics at their normal setting, no extra analytical overlays. Local Vite in e2e mode uses port 53829. Paired packaged runs used local browser routes to the matching compiled static files, with service workers off. The optional bug-report configuration endpoint had no local service. There was no networked game test.

## Follow and selection

A selected golfer does not mean the player wants to follow. We now record the explicit on/off choice for a selection. Load accepts a boolean in live version 6 only when that golfer is present. Malformed flags and orphaned selections cannot enable the camera. Save schema 31 and live version 6 are unchanged. Old saves with a valid watched shot retain the previous behavior. An old save made between shots cannot reveal whether the owner had selected Follow. It still loads in inspection mode.

1. In `seedBase/` use New Game, Parkland challenge 995458, Relaxed profile, Friendly pressure, club-v1. Place nine narrow holes using the route in `fresh.cjs`. Cash goes from $7,250 to $7,197.09 after one and $6,684.54 after nine. Building all nine cost $565.46. A cart attendant cost $900 plus wages. Construction costs depend on layout width.
2. Open Live overview and follow Jamie C. on arrival. After the missed drink on 3, review staffing and hire the attendant. At 214.39 wall seconds from browser setup cash dropped from $6,814.54 to $5,914.54. The cart receipt at 360.33 seconds showed a $9 sale to Jamie on 7. Select See Jamie C., then pause on the way to 8 at 7:29 AM. The receipt is evidence of one benefit. It does not establish that the hire paid for itself or support a general upgrade interval.
3. Save and load through the normal slot screen. The original run lost Follow with Jamie selected and the clock paused. `seedBase/walk.coursecraft` records Jamie at segment 117, walking, day minute 89.55. Jamie had spent $74 including the drink, with $77 left and $6,053.54 in club cash. There were four live golfers.
4. In the compiled A/B (`walk-before`, `walk-after`), import that exact older file, explicitly turn Follow on, save, export and load. The two course, world and live payloads agree after removing the one new flag. The candidate showed Jamie on the course, with the same score, wallet and clock. Replaying with Follow off gives 7:38 AM after about 26 wall seconds. Replaying with Follow on gives 7:35 AM, because the existing watched shots hold the clock. In `walk-manual`, turning Follow on manually in the old build before resuming also gave 7:35 AM and identical recorded inspector text. That control is important when comparing pacing.
5. `firstFollow/` also checks explicit off, paused flight and reopening the old walk. In `oldShot/`, the candidate read a pre-change shot, preserved its pause, then followed flight, roll, rest, walking and the next flight. The applied camera center moved from about (86.43, 55.50) to (97.96, 60.05). No shot engine or camera interpolation changed.

In the full candidate replay from New Game, `seedFinal/`, hiring happened at 215.249 seconds and the first $9 receipt was visible at 361.39 seconds. The club still had $6,053.54 after reload, four live guests and Follow on with no focused shot at minute 89.60 on hole 8. There was a single concession transaction for $9. Both runs reached a service decision sooner than 10–15 minutes on this narrow layout. Those wall times include scripted building and interface actions. They do not estimate a human player's construction speed.

## Closing transition remains open

The closest original sequence I reviewed was `/private/tmp/sg-guest-1217/field.mkv` at 03:44–03:56, sampled in `original.jpg`. Reactions, calendar and the changing balance are easy to see against a stable course. It does not show a matching daily close or establish any hidden timing rule. Keep the visible dated bookings and settled numbers in CourseCraft.

Use Quick Start → Load → import `../stagingClose/almostClosed.coursecraft` relative to the evidence folder. Open Live overview → Pace. Leave it open or dismiss it, then press 1×. The file is a staged 7:57 PM checkpoint. The final 2.3 game minutes play normally. There are 36 paid, 22 finished and no golfers still playing. After about 6.6 wall seconds the next morning opens.

The first development run without the scene probe had stalls of 350 and 166.6 ms, with one short interval in between. `trace0` logged assets, surface care and effective tiles changing, followed 238 ms later by seasonal inputs alone. The second probe in `diagnostic.cjs` distinguished requested inputs from activated ones. These are response-only diagnostics in the browser. Timing includes probe overhead. The probe records render inputs and cannot measure screen exposure.

| Probe | Requested and still active at the first change | Time to activated input | Long frames in ms |
| --- | --- | ---: | ---: |
| naturalOpen | clear while rain still active | 359 ms | 416.7 / 200 |
| naturalClosed | clear while rain still active | 309 ms | 366.7 / 200 |
| naturalDry | cloudy while clear still active | 338 ms | 399.9 / 183.3 |
| syncOpen, rejected | clear while rain still active | 323 ms | 383.4 / 183.3 |

All four kept High quality, activated generation 2 and spring. Wear passed from 0.1434 to 0.1469 and then to 0.1378. Course condition changed from 0.8566 to 0.8531 to 0.8622. The course, care and settled values matched the full runs. An isolated React fixture could not reproduce a stale calendar. The browser-only synchronous clock trial still produced two terrain refreshes and was rejected. None of that experiment is in the branch.

The application already requests the correct weather with the settled course. In `src/ui/PixiStage.tsx`, read the props composition near the start of PixiStage and the subsequent activation effect around `identityMatchesRendered && activeMatchesRendered`. Course inputs can reach the stage while the previous activated seasonal state is still used. Changing that path touches the same activation boundary as the visuals work. Ownership stays with the renderer owner. No quality downgrade was observed in this case.

## Two full days at 1×

Use Stone Meadows Parkland challenge 995463, guest seed 995432, Relaxed profile, Friendly pressure, club-v1, schema 31/live 6. Import `../base/crowded.coursecraft`, preview and apply adaptive spacing, save and reload, play day 3, save and reload again, play day 4 and inspect day 5. No Finish day, time injection, fast-forward or selected golfer. `club.cjs`, `priorDays/` and `finalDays/` hold the complete recordings and HUD reads roughly every 1.2 seconds. Each duration ends at the first sample of the next day and excludes setup, save and reload. Both days were run separately on each compiled build, totaling about 160 minutes of real playback.

| Day | Paid / finished | Average wait, game minutes | Credits | After upkeep | Wall seconds, prior / candidate |
| --- | --- | ---: | ---: | ---: | ---: |
| 3, locked | 36 / 22 | 139.0 | $341.60 | $6,490.73 | 2,401.205 / 2,401.083 |
| 4, adaptive | 36 / 36 | 7.3 | $0 | $8,016.87 | 2,400.037 / 2,400.211 |

All 32 party starts matched each build's booked times. The last bookings were 9 AM and 3:18 PM. Each build had the same course, world, ledger, arrivals and groups at all three save points. The first adaptive morning was sampled at minute 0.20 versus 0.15. The final live states matched. These are successive days with different draws. Completion counts matched the baseline on each day. After the final counts changed, 725.73 and 380.34 seconds of the candidate days remained. Owners could build or finish the day, so this quiet time was optional.

| Build and day | Frame intervals | Mean fps | p99 | Closing intervals over 100 ms |
| --- | ---: | ---: | ---: | --- |
| Prior 3 | 144,046 | 59.989 | 16.8 ms | 349.9 / 183.3 ms |
| Candidate 3 | 144,036 | 59.988 | 16.8 ms | 383.4 / 200 ms |
| Prior 4 | 143,976 | 59.989 | 16.8 ms | 333.4 / 183.4 ms |
| Candidate 4 | 143,985 | 59.989 | 16.8 ms | 350 / 183.5 ms |

The candidate also had a 66.6 ms frame at 764.036 seconds on day 4. No other interval outside closing exceeded 33.4 ms on either build. These measure browser animation callbacks under recording. GPU frame delivery was not measured. The long frames in both candidate full runs were worse than the matching prior closes.

In twelve additional packaged closes without the scene probe from the same 7:57 PM file, I varied build order and left Pace open in half. Each build had six trials. Every trial had two long frames. The median worst frame was 350.0 ms on both builds. Median combined duration for the two frames over 100 ms was 516.7 ms before and 516.5 ms after. The full runs were worse on the candidate, but the repeated sample did not show a consistent penalty. This is too small a sample to exclude a tail regression. There is no evidence the Follow change fixed closing.

## Checks on the accepted revision

- `routes.sh`, `Riley/` and `riley.log` record the imported eighteen at 1× without fast shots. The hold on 17 appeared 9.427 seconds after the Follow click and cleared at 22.136 seconds. It lasted 12.709 s versus 13.044 s before. The 330 ms polling interval limits the comparison. No wait message appeared on 18. The final scorecard arrived at 149.611 s versus 149.857 s. Across 9,780 frame intervals the candidate averaged 59.995 fps, p99 16.8 ms, worst 33.4 ms.
- `large/` used the existing 243,344,721-byte save. Follow Alex J., pause after 68 wall seconds, preview spacing without applying it, save and reload. Both states had 42 golfers, day minute 441.2, $4,881.93, selected/followed guest 34 and the same 15 starts. The watched stroke was at rest. The 4,080 intervals during play averaged 59.944 fps, p99 16.8 ms, worst 33.4 ms.
- `check18.sh`, `check9.sh`, `safety.py` and `clearance.log` are simulation evidence. The runs were serialized. The raw replay prefixes are `twilight` in the earlier `seventeen` and `seventeen/drinks` folders. These compare against accepted route data, separately from the real-time browser runs. All 28 eighteen-hole days reproduced individual group waits and traces exactly. 1,323 of 1,323 rounds finished, including 140 of 140 on the three standard days. The latest actual start was minute 461 and the latest finish 833.6. The walk on 13 and Riley's transfer and reload traces matched. Total hold on 18 remained 1,037.7 game minutes. Group waits across 390 parties had median 0.45, p95 88.05 and maximum 112 minutes.
- On 55 nine-hole days 1,892 of 1,938 finished. Group wait across 794 parties had median 0, p95 63.1 and maximum 264.4 minutes. The hardest uninterrupted block was Quinn C. on the tightly spaced manual nine, minute 170.10 to 421.55, 251.45 game minutes. Reproduce with `twilightmanual9-1-0.json`, draw 995439, width 3, shop enabled, hire at 105.24, spacing fixed at 10. Just 25 of 36 finished on that day. This is a real weakness of bunched starts and survived the patch unchanged.
- Across 108,247 eighteen-hole and 91,627 nine-hole simulated shots, 1,682 and 1,198 respectively had comparable preceding-group distance samples. None were under 20 yards. The minima were 36.337 and 37.035 yards. This sample cannot establish clearance for every shot.
- Five new tests failed on the original code. All 36 focused tests passed after the change. `verify.sh` passed 368 tests in 37 files, both localization checks and the build. This includes legacy pricing, the first parcel, paint and salvage, snack bar and pro shop removal/undo, three- and five-tile layouts, and save normalization. The local ESLint run reported three warnings about hook dependencies at unrelated App effects and zero errors. The build's generated asset audit was excluded. Tests used one worker. Process listing was unavailable. Load averages and memory pressure were checked between runs. No independent human playtest, full release suite, desktop packaging or GPU trace was performed.
- The reserved Sunday run used `../calendar/manualWeek.coursecraft`, staged the afternoon, saved at 7:57 PM and crossed the close at 1×. `weeklyHoldout/` is the candidate. `sundayControl/` is the older packaged app importing the same late file. Both paused at Monday's report. After Continue, pause, save and reload, all 16 starts matched from 6:20 AM to 9:32 AM at the promised 12-minute minimum. Both had clear weather and $12,571.19. An earlier Finish day comparison had only 15 of 23 regulars with backgrounds and rival profiles. With the same additional reload, both builds had 23 of 23 and identical course, world, ledger and live state. This does not establish why the extra information is populated on reload.
- Automatic review declined the unbounded combined weather and Sunday command given the time limit. The full-day compiled replays and pre-change input probes cover the weather transition. The individual Sunday replays ran with explicit time limits. The combined command did not run. There is no post-change instrumented renderer probe.

## Additional queue save

In `queueReload/` open the same 123,979,499-byte Riley replay, follow Riley C. and press 1×. Pause as soon as the inspector says to wait for the group ahead on 17. Use Save → new slot → Load and return to 1×. Both states show guest 37, no watched shot, time 650.75, 21 golfers, $4,946.93, the same 14 booked starts and the same hold. The slot interaction took 10.014 real seconds. With that pause excluded, the observed hold lasted 12.818 seconds and the scorecard appeared after 149.706 seconds of play. No wait appeared on 18. The result matches the uninterrupted run within the sampling interval. Follow retained its target through a real queue.

## Next handoff

The remaining pause is noticeable even when nobody is playing. Have the renderer owner compare `naturalOpen` and `naturalDry`, starting from the two 7:57 PM saves in `../stagingClose` and `dry`. In the specific case where the same season, biome, quality and atlas generation are already active, test whether the new course and its seasonal state can be presented together. Expect one terrain refresh with lower total stall time. Reject stale weather, missing surface wear or a mixed atlas during a genuine quality switch. Preserve the locked and adaptive sheets, Riley's clear 18th and the restored camera. Forcing the simulation to publish synchronously already failed this test.
