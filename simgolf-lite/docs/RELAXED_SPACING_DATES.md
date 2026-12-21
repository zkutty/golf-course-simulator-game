# Which day will use the new spacing?

On the old screen a manager could see the last start move from 9 AM to 3:18 PM while all 36 guests were still booked on the old sheet. Pace now shows the last close, today's actual bookings and the dated next opening together. Apply names the week and day. A spacing change cannot rescue a sheet already issued.

## Local checkpoints

- Baseline `ddd72fd1` on `codex/watch-detail-1218`, in `/private/tmp/watch-detail-1218/simgolf-lite`.
- `c937ce00` reads booked tee times from the active course's saved arrivals, including groups that already started. It uses the same date for the next forecast and the action. Escape stays in the preview when its trigger disappears.
- `27c9a846` keeps the numeric field's visible and accessible labels and removes a duplicate tooltip that covered the date. “Bookings locked” describes today's sheet without implying that it repeats yesterday. An empty or tournament sheet doesn't promise a starting time. The action there is “Save for public play”.
- No new persistence fields or changes to prices, admission, spacing policy, day length, movements, shots or rendering. No cross-branch dependency. Review the two code commits in order.

Evidence on zk-mini, relative to the following directory

`/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through/release/staging/seventeen/effective`

Open `compare.html` locally to scrub both days at the same club time. The viewer uses the last HUD observation in each game minute. All videos are local. Use `spacing-review.mp4` for the normal speed click and readable paused comparisons. `spacing.png` shows the draft and `locked.png` shows the committed choice. `interval.png` shows the covered date and the retest. `rollover.png` shows the local build at the day boundary. `second-start.mp4` pairs the actual 1× payments. The WebMs in the run directories are uncut. These are automated browser observations, with no human comprehension study.

## Reproduction through Live overview → Pace

Use the Stone Meadows Parkland challenge, course seed 995463, guest draw 995432. Experience is Relaxed, pressure is Friendly, price book is club-v1. Save schema 31, live snapshot 6. Five-wide extension on a busy nine, one snack bar and a staffed beverage cart. Chromium at 1360 × 840, default saved camera, analysis aids off. Import `../drinks/jordan-original.coursecraft` through Load. Preview manual spacing, use ten minutes and apply. Finish day twice. Or import `base/crowded.coursecraft` at 6 AM on day 3 for precisely that decision.

1. The previous close is 31/36 with 136.2 minutes of average waiting and $122 of credits. Preview adaptive spacing. The day-3 starts are 6:20, 6:30 and 6:40 AM, last booking 9 AM. Day 4 shows 6:20, 6:53 and 7:33 AM, last projected start 3:18 PM. The prior long queues still make the finish uncertain.
2. Escape must return to fixed without pausing the game or accepting the draft. Preview again and apply for week 1, day 4. Save and reload. The layout now requests adaptive spacing. The entire saved live state for day 3 is identical to the state before applying, including manual operations.
3. Let the club close twice. Day 4 opens with the 16 promised slots. The morning of day 5 shows day 4's settled results. `base/` and `final/` used the visible Finish day control, which is accelerated. Both runs matched on economy and pace reports at all four closes. Their exported openings also matched on arrivals, groups, operations, booked prices, calendar, pace history and cash. See `paired-final.txt` and `verify-final.py`.

| Week 1 | Booked policy | Finished | Average wait in game minutes | Compensation | Cash after upkeep |
| --- | --- | ---: | ---: | ---: | ---: |
| Day 1 | Adaptive | 35/36 | 5.5 | $26.00 | $4,075.11 |
| Day 2 | Fixed | 31/36 | 136.2 | $122.00 | $5,412.36 |
| Day 3 | Fixed | 22/36 | 139.0 | $341.60 | $6,490.73 |
| Day 4 | Adaptive | 36/36 | 7.3 | $0.00 | $8,016.87 |

The 14 departures on day 3 cost exactly 14 × $24.40. These are successive days with different party draws. The UI change itself produced zero extra finishes, and there is no inference of a universal adaptive benefit. The control for a same-day spacing choice is in [the previous staffing study](RELAXED_CART_STAFFING.md).

## Natural clock and first spending decision

The uncut `continuous/` session runs on `c937ce00`. The final label and tooltip changes received a separate four-close replay, week rollover and compiled UI tests on `27c9a846`. No Finish day, Next event, fast forward or diagnostic snapshots during the timed natural days. Save, reload and management review between days are outside the timers. The HUD was sampled about every 1.2 seconds. Browser animation callbacks measure scheduling and do not prove that every frame reached a physical monitor.

The two days had 16 parties each. The paid-start changes for all 32 matched both the scheduled minute and the booked party size. See `continuous-check.py`, `continuous/rows`, `natural.log` and `last-finish.mp4`. Cash on the HUD before bills differs from settled cash.

| Observed at 1× | Day 3 | Day 4 |
| --- | ---: | ---: |
| Wall time to second party paying | 1:26 | 2:32 |
| Last party paid | 9:00 AM | 3:18 PM |
| First round finished | 8:48 AM | 8:57 AM |
| Last golfer finished | 3:46 PM | 5:46 PM |
| Longest flat paid and finished counters before last finish | 4:41 | 2:56 |
| Quiet time from last finish to rollover | 12:06 | 6:21 |
| Wall time to next morning | 40:01 | 40:01 |

The longest flat counters are an observation of the HUD. Guests still moved and bought things in those intervals. The quiet tail is optional. The player can build or press Finish day. Neither is a measured mandatory wait. The notably weaker part of the 1× experience is waiting for a result after the course has emptied.

The timers were 2,400.769 and 2,400.523 wall seconds from the visible 1× click to the first HUD sample on the following day. Across 144,016 and 144,001 frame intervals, both days averaged 59.99 fps, p99 16.8 ms. All four gaps over 33.4 ms occurred at the two rollovers. They measured 383.3 and 199.9 ms, then 350.0 and 183.3 ms. Local serial tests and some short UI replays ran during this observation, so it measures this machine under shared load. The two days ended with the same cash, completion counts, one-decimal average waits and compensation as the accelerated pair. See `payments.log` for the export checks.

In `seedRepeat/` a fresh Parkland challenge at 1× used 995458, Relaxed and Friendly with club-v1. The opening $7,250 fell to $7,197.09 after one hole, $7,047.91 after three and $6,684.54 after nine narrow holes. Nine cost $565.46. The attendant was already affordable. Jamie C. missed a drink on hole 3 at 03:32 from browser start, 187 seconds after Follow. Review cart staffing led to a $900 hire at 03:35, leaving $5,914.54. At 06:01 the inspector showed Jamie's $9 purchase on hole 7 and a return to play on 8. Her receipt reopened the right guest at 06:18. Four paid starts, $6,062.54 and minute 100.05 survived reload. One purchase proves service and does not establish repayment. This single early decision does not validate a repeating 10–15 minute cadence.

On the final code, `seedFinal/` repeated seed 995458 from New Game. With no close yet, the first sheet listed 6:02 AM, 6:46 AM, 7:13 AM and last 3:58 PM. The next opening listed 6:20 AM, 7:06 AM, 7:39 AM and last 3:18 PM. Jamie's request again led to the hire at 6:52 AM. The hole-7 receipt was visible at 06:02 from browser start. At minute 89.35, the first four guests had paid. Cash was $6,053.54 before and after save. Both sheets were unchanged on reload.

This second run exposed a camera caveat. Select Jamie through the drink receipt, pause while walking between shots on 8, then Save → new slot → Load. The inspector still shows Jamie, but Follow is off. Compare `follow-end.jpg`, `seedFinal/end.json` and `seedFinal/reloaded.json`. The earlier run saved during a focused shot on 9 and retained Follow. Both `ddd72fd1` and the current `src/App.tsx` at line 3353 restore Follow only when the save contains a focused shot. The two saves are at different moments, so they do not establish a revision regression. This behavior remains outside the spacing changes.

The original reference is `/private/tmp/sg-guest-1217/field.mkv`, 03:44–03:56, sampled in `simgolf.jpg`. The calendar and cash remain visible around guest comments and a hole-recognition message. The footage does not demonstrate spacing rules. Keep CourseCraft's dated forecast, credits and actual completion counts.

## Counterexamples and controls

- The first draft lost keyboard focus when the initiating button disappeared. Escape opened the pause menu over an active draft. Compare `layoutA/cancelled.jpg` with `layoutFinal/cancelled.jpg`. At 390 × 844 the final panel required vertical scrolling. There was no horizontal overflow, and both the date and Apply were visible at the decision.
- `calendar/` advanced an actual week through the controls. From the Sunday save in `lastWeek/`, fixed 12-minute spacing left Sunday's last booking at 2:38 PM. The week report and reload led to week 2, day 1 with starts at 6:20, 6:32 and 6:44 AM and last at 9:32 AM. All 16 matched. `oldPrice/` imported a staged schema-31/live-6 save with the price book absent and refund selected. The fixed warning quoted a $24.40 refund and the return to adaptive kept the date. Classic, tournament exclusion, an empty sheet, course scoping, original pricing, undo and salvage are automated checks. There was no full live tournament or Classic campaign.
- The one-worker suite passed 363 tests in 37 files, changed-file lint, localization checks and the local build. Existing Node storage and build chunk warnings remain. Generated asset audit changes were excluded. No release commands were run.
- Matched simulation traces are in `guards.log`, `eighteen.log` and `nine-check.log`. All 28 eighteen-hole days matched the accepted reference, 1,323/1,323 finishes across 390 groups and 108,247 shot starts. The matched three days were 140/140. Latest start was game minute 461. Group waits at the median, 95th percentile and maximum were 0.45/88.05/112 minutes. Hole 18 stayed at 1,037.7 total waiting minutes. Both Riley traces and replay saves at minutes 651, 655.5 and 668 matched.
- The 55 nine-hole days matched across 794 groups, 1,892/1,938 finishes and 91,627 shot starts. Group waits at the median, 95th percentile and maximum were 0/63.1/264.4 minutes. Fixed ten-minute starts on draw 995439 were the weakest case. Quinn C. waited continuously on hole 1 from minute 170.10 to 421.55. That day finished 25/36. See `worst.log`. The adaptive cases still lost 23 of 1,856 rounds.
- The flight check samples motion against members of the immediately preceding group on the same hole. Of 1,682 comparable shots on eighteen and 1,198 on nine, zero were blocked mid-flight and zero fell below 20 yards. Minima were 36.34 and 37.04 yards. It is not an all-player collision proof.

## Final 1× golfer and save checks

In `Riley/`, follow Riley C. with fast shots off from the staged 16:48 approach. The waiting message on 17 lasted 13.044 seconds, compared with 13.048 in the previous accepted replay and 18.784 before that improvement. Riley reached the scorecard 149.857 seconds after Follow, compared with 149.783 and 155.565. No waiting message appeared on 18. The difference from the accepted run is below the inspector polling interval. Across 9,790 browser frame intervals, the mean was 59.99 fps, p99 16.8 ms and maximum 33.4 ms. Compare `riley-pair.mp4` and the raw WebM. Matched traces checked the continuous walk to 13. There is no new hole-13 browser recording.

In `large/`, import the 243 MB `operations-1219/busy.coursecraft`, follow Alex J. for 68 seconds, pause, preview manual spacing, close without applying, save to a new slot and reload. The save reopened paused at minute 441.20 with the same 42 golfers, guest 34 selected, $4,881.93 cash and all 15 booked tee times. Frame sampling during Follow recorded 4,080 intervals, 59.94 fps, p99 16.8 ms and maximum 33.4 ms. Full-state diagnostics were outside this measurement. No claim about load or export frame rate.

Open `compare.html` on the same computer with the evidence folders intact. The local viewer was checked at widths 1140 and 390. It includes all 840 game minutes per day, three short videos and links to the uncut captures. `viewer-final.log` records the checks.

## Day-end hitch for the rendering owner

Import `stagingClose/almostClosed.coursecraft`, a test-clock setup at 7:57 PM with 36 paid, 22 finished and nobody on course. Play the last 2.3 game minutes at 1×. Keep the camera still. Repeat with Pace visible. `cross/` alternates baseline and candidate, three clean Chromium visits per version per panel state. The control tab used exact baseline versions of the six changed runtime modules, served locally from the isolated checkout. `old-hashes` and `old-verified` match. `built/` repeats on the compiled local game with service workers blocked and no reporting backend.

| Median longest frame interval at close | Pace closed | Pace open |
| --- | ---: | ---: |
| Baseline development build | 366.6 ms | 383.4 ms |
| Final development build | 366.7 ms | 383.4 ms |
| Final local release build | 366.6 ms | 383.4 ms |

The worst single candidate result was 449.9 ms open, versus 400.0 ms on the old build. The small sample does not rule out a regression in the tail. All 18 observations had two long frames. `instrumented/` and `changeTrace/` are separate diagnostic runs. The latter timed about 32 ms for settlement, 25 ms for opening the new day and 0.2 ms for Pace status. Scene inputs first changed for property assets, surface care and effective tiles, then again 259 ms later for seasonal visuals alone. Weather crossed from rain to clear. `sampleA/all` contains two terrain/water rebuild paths in a separate CPU sample. Profiling added overhead and is excluded from the table. The traces identify an experiment. No saving has been measured. No renderer files changed.

## Next experiment

Start from the 7:57 PM save, keep Pace open, and trace both terrain refreshes. Test a single coherent update across this rain-to-clear close and a dry-to-dry control. Expect fewer long frames while retaining correct turf wear, weather and the 22/36 close, $6,490.73 balance, 16 day-4 times and 36/36 recovery. Separately test whether owners notice they can finish an empty afternoon from the existing button once paid and finished counts diverge. Preserve the choice to stay and build.
