# Operations handoff · 20 December 2026

Riley takes about six fewer seconds to finish at 1×. The course keeps the continuous approach on 13 and the matched 28-day sample has no extra wait on 18. At the club level, a missed sale now points to an actual hire. The next opening estimate and the last close show the difference between an operating choice and its outcome.

## Production Agent

Local branch `codex/watch-detail-1218` in `/private/tmp/watch-detail-1218/simgolf-lite`. Continue from the existing walk on 13 at `94bcfe10` / `f8f278af`. The last gameplay change is `03e4d8a6`. No outside branch dependency was introduced. Review the local work in order. No push, merge, deployment, release gate, scheduling or unrelated worktree changes. The concurrent integration candidate was not tested here.

- `38e039b2` and `78470498` cover Riley's last two holes. [Video timestamps, reference and clearance](RELAXED_CLOSING_QUEUES.md).
- `9126abdb`, `cd823b4b`, `6f4d6977` and `ba7391dd` cover staff assignment, upgrade retention, closing cash and the initial tee warning.
- `a78e660a` protects split parties on full Relaxed nines. [Jordan, the 55 paired days and rejected alternatives](RELAXED_NINE_CLEARANCE.md).
- `d44af758`, `e47dc07a` and `03e4d8a6` show actual compensation policy, last settled results and the uncertainty after a day of heavy queues. [Browser runs, prices and recovery](RELAXED_CART_STAFFING.md). `3231e2f4` records the findings.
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

One-worker regression on the last code passed 361 tests in 37 files. Localization, changed-source lint and production build succeeded. Existing hook, localStorage and chunk-size warnings remain. A test initially indexed an optional hole ID. Using the published hole IDs fixed the build and the full checks were rerun. See `drinks/releasecheck-tests.log`, `drinks/releasecheck-build.log`, `drinks/loc.log` and `drinks/lint.log`. Generated asset reports excluded. No mobile, outside human, continuous collision, full-repository or production verification. The unaccelerated full day used the rejected shared cart stop. Final code used ordinary 1× segments plus the visible Finish day control and separate long simulations. Do not integrate changes from local experiment bundles.

## Final replay

The last 1× browser run on `03e4d8a6` is in `lastFollow/`. Fast shots off. The visible hold lasted 13.048 seconds, scorecard through 18 at 149.783 seconds after Follow, zero waiting messages on 18. The original matched baseline was 18.784 and 155.565 seconds respectively. Frame callbacks averaged 60.00 fps over 9,787 intervals, p99 16.8 ms and maximum 33.3 ms. Use `recap.py` for the three runs.

In `drinks/originalPolicy/` a staged schema-31 copy with the price book absent and refund selected instead of credit showed $24.40 **refund**, then returned to adaptive without moving the live day. The original construction and salvage rules were checked separately by the pricing tests. This staged case is not an independently sourced legacy save.

## Highest-value next test

Import `drinks/jordan-original.coursecraft`. On the first day, set Pace to fixed ten minutes. Use Finish day twice and read the 31/36 result. Switch back to adaptive at day-three opening. The third day already on the books still finishes 22/36. Day four finishes 36/36. Test showing the actual effective day beside Apply spacing, especially around Sunday and a tournament. A player should know which opening to watch. Keep existing bookings, the $24.40 credit estimate, the last settled result and Riley's confirmed timing. Separately check the cash advisor warning against a week with no history using `drinks/clubFinal/settled.jpg`.
