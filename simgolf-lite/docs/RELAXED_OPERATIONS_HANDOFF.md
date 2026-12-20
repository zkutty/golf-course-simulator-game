# Operations handoff · 20 December 2026

Pace now shows the day that will actually use a spacing change. In the Stone Meadows recovery, day 3 was already booked. Day 4 was the first adaptive opening. [Dated bookings, browser replays and the remaining day-end hitch](RELAXED_SPACING_DATES.md). Open `effective/compare.html` in the evidence directory below to compare both days on the same clock.

Riley takes about six fewer seconds to finish at 1×. The course keeps the continuous approach on 13 and the matched 28-day sample has no extra wait on 18. At the club level, a missed sale now points to an actual hire. The next opening estimate and the last close show the difference between an operating choice and its outcome.

## Production Agent

Local branch `codex/watch-detail-1218` in `/private/tmp/watch-detail-1218/simgolf-lite`. Continue from the existing walk on 13 at `94bcfe10` / `f8f278af`. The dated-spacing changes follow `ddd72fd1` at `c937ce00` and `27c9a846`. No outside branch dependency was introduced. Review the local work in order. No push, merge, deployment, release gate, scheduling or unrelated worktree changes. The concurrent integration candidate was not tested here.

- `38e039b2` and `78470498` cover Riley's last two holes. [Video timestamps, reference and clearance](RELAXED_CLOSING_QUEUES.md).
- `9126abdb`, `cd823b4b`, `6f4d6977` and `ba7391dd` cover staff assignment, upgrade retention, closing cash and the initial tee warning.
- `a78e660a` protects split parties on full Relaxed nines. [Jordan, the 55 paired days and rejected alternatives](RELAXED_NINE_CLEARANCE.md).
- `d44af758`, `e47dc07a` and `03e4d8a6` show actual compensation policy, last settled results and the uncertainty after a day of heavy queues. [Browser runs, prices and recovery](RELAXED_CART_STAFFING.md). `3231e2f4` records the findings.
- `c937ce00` dates the preview and Apply action and separates actual tee times. `27c9a846` keeps the date visible under input focus and clarifies which bookings are locked.
- Check shared files during integration, especially `simulation.ts`, `teeClearance.ts`, the Live overview, translation catalogs and staff commands. Preserve other lanes' work. No new save fields, price books, movement rates, swing timings, hole deadlines, margins or day length. No changes to shot planning or drawing.

## Review locally

Evidence root on zk-mini

`/Users/zbkutlow/.codex/visualizations/2026/12/17/01a2852f-a0e2-7b13-b111-bb17a32c9f6a/studies/watch18/operations-1219/four/fifteen/split/clearance/through/release/staging/seventeen`

| Evidence relative to root | What to look for |
| --- | --- |
| `closing.mp4` | 00:22–00:29, then 02:30–02:36. Riley walks sooner on the right and the round ends sooner. |
| `confirmed-final.log` | The 28 matched days plus both Riley inputs still matched the accepted closing traces after the nine-hole change. |
| `drinks/jordan7.mp4` | 00:17–00:20 and 00:50. The wait moves before the drive. |
| `drinks/seedFull/`, `drinks/service.mp4`, `drinks/clubFinal/` | Fresh nine, identical hiring decision on 18, final reload and fast settlement. |
| `drinks/quote.png`, `drinks/decision.png`, `drinks/history.png` | Per-person estimate, two actual next-day outcomes, then returning to adaptive. |
| `drinks/predictable/` | Four browser closes, day-four export and reload, recovery from five and then fourteen withdrawals. |
| `drinks/largeFinal/summary.json` | Full-state diagnostics can introduce very large hitches. Keep them out of frame samples. |

The earlier one-worker regression on `03e4d8a6` passed 361 tests in 37 files. Localization, changed-source lint and production build succeeded. Existing hook, localStorage and chunk-size warnings remain. A test initially indexed an optional hole ID. Using the published hole IDs fixed the build and the full checks were rerun. See `drinks/releasecheck-tests.log`, `drinks/releasecheck-build.log`, `drinks/loc.log` and `drinks/lint.log`. Generated asset reports excluded. No mobile, outside human, continuous collision, full-repository or production verification. The unaccelerated full day used the rejected shared cart stop. Final code used ordinary 1× segments plus the visible Finish day control and separate long simulations. Do not integrate changes from local experiment bundles.

## Dated spacing replay

The 363-test run, changed-file lint, localization checks and local build passed. No booking, pricing, movement or clearance rule changed. The paired browser closes matched the old economy. At 1× the two 40-minute days finished 22/36 then 36/36. All 32 parties paid at the booked times. Four long frames occurred at the two day boundaries. Reproduce from `effective/stagingClose/almostClosed.coursecraft`. The UI fix and remaining renderer investigation are independent. Riley waited 13.044 seconds on 17 and had no visible hold on 18. The 243 MB save reloaded with the same cash, selection, 42 golfers and tee times.

One independent reload caveat remains. In `effective/seedFinal/`, saving between shots at minute 89.35 left Jamie selected on hole 8 but dropped camera Follow. The existing load path restores Follow only with a focused shot. The large save and `seedRepeat/` both retained it during a shot. See `effective/follow-end.jpg`. No Follow code changed here.

## Previous replay

The last 1× browser run on `03e4d8a6` is in `lastFollow/`. Fast shots off. The visible hold lasted 13.048 seconds, scorecard through 18 at 149.783 seconds after Follow, zero waiting messages on 18. The original matched baseline was 18.784 and 155.565 seconds respectively. Frame callbacks averaged 60.00 fps over 9,787 intervals, p99 16.8 ms and maximum 33.3 ms. Use `recap.py` for the three runs.

In `drinks/originalPolicy/` a staged schema-31 copy with the price book absent and refund selected instead of credit showed $24.40 **refund**, then returned to adaptive without moving the live day. The original construction and salvage rules were checked separately by the pricing tests. This staged case is not an independently sourced legacy save.

## Highest-value next test

Import `effective/stagingClose/almostClosed.coursecraft`, open Pace at 7:57 PM and select 1×. At the rain-to-clear rollover, trace the terrain updates for surface care and weather. Compare a single coherent refresh with a dry-to-dry control. Protect the day-3 close, the new day-4 sheet and the time labels. The first day-4 bookings should be 6:20 AM, 6:53 AM and 7:33 AM with 36/36 finished at close. For the next operations review, check whether a player can explain the 14 incomplete rounds as soon as the course empties at 3:46 PM, before the 12-minute quiet tail.
